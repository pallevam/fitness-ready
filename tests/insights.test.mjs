// The dashboard's summaries (web/insights.js), on rows whose answers are known.
//   node --test tests/insights.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import * as insights from "../web/insights.js";

const END = "2026-09-13"; // a Sunday
const day = (back) => new Date(Date.parse(`${END}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
const span = (n, row) => Array.from({ length: n }, (_, i) => ({ date: day(i), ...row(i) })).reverse();
const night = (back, extra = {}) => ({
  date: day(back), trustworthy: true, total_min: 400, deep_min: 80, rem_min: 80,
  sleep_start: `${day(back + 1)} 23:30:00`, sleep_end: `${day(back)} 06:30:00`, ...extra,
});
const session = (back, extra = {}) => ({ start_time: `${day(back)} 18:00:00`, type: "running", duration_min: 60, hard_session: false, avg_hr: 140, ...extra });

test("readiness: days without a call are left out, and ties are both named", () => {
  const s = insights.readinessSummary([
    { date: day(3), colour: "green", failed: [] },
    { date: day(2), colour: "amber", failed: ["sleep"] },
    { date: day(1), colour: "insufficient_data", failed: ["hrv"] },
    { date: day(0), colour: "amber", failed: ["recovery"] },
  ]);
  assert.deepEqual([s.days, s.called, s.green, s.amber, s.red], [4, 3, 1, 2, 0]);
  assert.deepEqual(s.failsMost, { names: ["sleep", "recovery"], days: 1 });
  assert.equal(s.lastGreen, day(3));
});

test("weekly load: spans end on the day shown, and an unsynced week is unknown, not zero", () => {
  const load = insights.weeklyLoad([session(0), session(6, { hard_session: true }), session(7)], span(14, () => ({})), END, 3);
  assert.deepEqual(load.map((w) => [w.hard, w.easy, w.known]), [[0, 0, false], [0, 60, true], [60, 60, true]]);
  assert.equal(load[2].start, day(6));
});

test("this week is compared only once four earlier weeks are known", () => {
  const week = (easy, known = true) => ({ hard: 0, easy, known });
  assert.equal(insights.weekAgainstUsual([week(1), week(2), week(3), week(9)]), null);
  assert.deepEqual(insights.weekAgainstUsual([week(500, false), week(100), week(120), week(140), week(900), week(50)]),
    { now: 50, usual: 130, weeks: 4 });
});

test("by sport: average HR is weighted by time, and a missing cost stays missing", () => {
  const [run, yoga] = insights.bySport([
    session(1, { duration_min: 90, avg_hr: 150 }), session(2, { duration_min: 30, avg_hr: 110, hard_session: true }),
    session(3, { type: "yoga", duration_min: 20, avg_hr: null, body_battery_impact: -4 }),
  ]);
  assert.deepEqual(run, { type: "running", sessions: 2, minutes: 120, hard: 1, avgHr: 140, energyCost: null });
  assert.deepEqual([yoga.avgHr, yoga.energyCost], [null, -4]);
});

test("hard spacing counts days, not sessions", () => {
  const hard = { hard_session: true };
  assert.deepEqual(insights.hardSpacing([session(9, hard), session(8, hard), session(8, hard), session(2, hard), session(1)], END),
    { hardDays: 3, sinceLast: 2, shortest: 1, longest: 6, backToBack: 1 });
  assert.equal(insights.hardSpacing([session(1)], END), null);
});

test("resting HR ignores days the watch was off overnight", () => {
  // Days 3 to 6 were daytime-only wear, which reads high.
  const daily = span(35, (i) => ({ resting_hr: i >= 3 && i <= 6 ? 70 : 58 }));
  const worn = (skip) => Array.from({ length: 35 }, (_, i) => night(i, { trustworthy: !skip.includes(i) }));
  assert.equal(insights.restingHrShift(daily, worn([3, 4, 5]), END).now, (58 * 3 + 70) / 4);
  assert.equal(insights.restingHrShift(daily, worn([3, 4, 5, 6]), END), null); // three days is too few
});

test("bedtimes either side of midnight average to midnight, not noon", () => {
  const nights = Array.from({ length: 12 }, (_, i) => night(i, i % 2
    ? { sleep_start: `${day(i + 1)} 23:30:00` } : { sleep_start: `${day(i)} 00:30:00` }));
  const t = insights.sleepTiming(nights, END);
  assert.equal(insights.clockText(t.asleep), "00:00");
  assert.equal(insights.clockText(t.awake), "06:30");
  assert.equal(insights.clockText(t.from), "23:30");
});

test("sleep summaries skip flagged nights and say nothing on too few", () => {
  const nights = Array.from({ length: 14 }, (_, i) => night(i, i < 4 ? { trustworthy: false, total_min: 60 } : {}));
  assert.deepEqual(insights.shortNights(nights, END), { nights: 10, short: 10 });
  assert.equal(insights.shortNights(nights.slice(0, 13), END), null);
});

test("a night with no REM is a staging fault, not a low share", () => {
  const nights = Array.from({ length: 12 }, (_, i) => night(i, i === 0 ? { rem_min: 0 } : {}));
  const s = insights.stageShares(nights, END);
  assert.equal(s.nights, 11);
  assert.ok(Math.abs(s.rem - 0.2) < 1e-9);
});

test("the week's shape: rest days are zeros, unsynced days are not", () => {
  // Trained on two of five synced Sundays.
  const daily = Array.from({ length: 5 }, (_, i) => ({ date: day(i * 7), steps: 5000, avg_stress: null }));
  const shape = insights.weekShape([session(0), session(7)], daily, [], END);
  const sunday = shape[6];
  assert.deepEqual([sunday.name, sunday.training, sunday.steps, sunday.stress, sunday.sleep], ["Sunday", 24, 5000, null, null]);
  assert.equal(shape[0].training, null);
});

test("weekends are nights into Saturday and Sunday", () => {
  const nights = Array.from({ length: 56 }, (_, i) => night(i, { total_min: [0, 1].includes(i % 7) ? 480 : 360 }));
  assert.deepEqual(insights.weekendSleep(nights, END), { weekend: 480, week: 360, nights: 56 });
});

test("fitness change needs two readings", () => {
  assert.equal(insights.fitnessChange([]), null);
  assert.equal(insights.fitnessChange([{ date: day(7), value: 46 }]).change, null);
  assert.equal(insights.fitnessChange([{ date: day(7), value: 46 }, { date: day(0), value: 47.5 }]).change, 1.5);
});

// ------------------------------------------------------- signals and patterns
const bundle = ({ sleep = {}, hrv = {}, hard = null, results = {} } = {}) => ({
  verdict: { checks: ["sleep", "hrv", "resting_hr", "recovery"].map((name) => ({ name, result: results[name] ?? "pass" })) },
  sleep: { score: 80, total_min: 450, trustworthy: true, ...sleep },
  hrv: { last_night_avg: 54, mean_7d: 56, baseline_low: 50, baseline_high: 65, vs_baseline: "within", ...hrv },
  last_hard_session: hard,
});
const kinds = (b) => insights.competingSignals(b).map((s) => s.kind);

test("a short night that passes on score is named, and a clean day raises nothing", () => {
  assert.deepEqual(kinds(bundle()), []);
  assert.deepEqual(insights.competingSignals(bundle({ sleep: { total_min: 351 } })), [{ check: "sleep", kind: "short_but_passed", minutes: 69 }]);
  assert.deepEqual(kinds(bundle({ sleep: { total_min: 480, score: 60 }, results: { sleep: "fail" } })), ["long_but_failed"]);
});

test("an untrusted night's length is never used as evidence", () => {
  assert.deepEqual(kinds(bundle({ sleep: { total_min: 480, trustworthy: false }, results: { sleep: "fail" } })), []);
});

test("HRV above the band is told apart from below, and a low week behind a passing night is named", () => {
  assert.deepEqual(kinds(bundle({ hrv: { vs_baseline: "above" }, results: { hrv: "fail" } })), ["above_not_below"]);
  assert.deepEqual(kinds(bundle({ hrv: { mean_7d: 48 } })), ["week_below_band"]);
});

test("an assumed recovery window is named only while it is recent", () => {
  assert.deepEqual(kinds(bundle({ hard: { recovery_basis: "assumed", hours_ago: 30 } })), ["assumed_window"]);
  assert.deepEqual(kinds(bundle({ hard: { recovery_basis: "assumed", hours_ago: 100 } })), []);
  assert.deepEqual(kinds(bundle({ hard: { recovery_basis: "watch", hours_ago: 2 } })), []);
});

test("the weekday spread holds every day behind its average, rest days included", () => {
  const daily = Array.from({ length: 5 }, (_, i) => ({ date: day(i * 7), steps: 5000, avg_stress: null }));
  const [sunday] = insights.weekShape([session(0), session(7)], daily, [], END).slice(6);
  assert.deepEqual(sunday.each.training, [60, 60, 0, 0, 0]);
  assert.deepEqual(sunday.each.stress, []);
});

test("weekdays against weekends needs enough of both", () => {
  const daily = span(56, (i) => ({ steps: [0, 1].includes(i % 7) ? 4000 : 9000, avg_stress: 30 }));
  const shape = insights.weekShape([], daily, [], END);
  assert.deepEqual(insights.weekdayAgainstWeekend(shape, "steps"), { week: 9000, weekend: 4000, days: 56 });
  assert.equal(insights.weekdayAgainstWeekend(shape, "sleep"), null);
});

test("the check record keeps failed and missing apart", () => {
  const record = insights.checkRecord([
    { date: day(1), failed: ["sleep"], missing: ["hrv"] }, { date: day(0), failed: ["sleep"], missing: [] }], ["sleep", "hrv"]);
  assert.deepEqual(record, [{ name: "sleep", failed: [day(1), day(0)], missing: [] }, { name: "hrv", failed: [], missing: [day(1)] }]);
});

// ------------------------------------------------------------- the summaries
const called = (back, colour, failed = []) => ({ date: day(back), colour, failed, missing: [] });

test("the check alone in the way is counted on single-failure ambers only", () => {
  const history = [called(5, "amber", ["sleep"]), called(4, "amber", ["recovery"]), called(3, "red", ["sleep", "hrv"]),
    called(2, "amber", ["sleep"]), called(1, "amber", ["sleep"]), called(0, "green")];
  assert.deepEqual(insights.aloneInTheWay(history), { name: "sleep", dates: [day(5), day(2), day(1)], ambers: 4 });
  assert.equal(insights.aloneInTheWay(history.slice(2)), null);
  assert.deepEqual(insights.verdictRun(history.slice(0, 5)), { colour: "amber", days: 2 });
});

test("a week is ranked against synced weeks only", () => {
  const week = (easy, known = true) => ({ hard: 0, easy, known });
  assert.deepEqual(insights.weekRank([week(900, false), week(100), week(300), week(120), week(90), week(200)]), { rank: 2, weeks: 5 });
  assert.equal(insights.weekRank([week(1), week(2), week(3)]), null);
});

test("an early hard session starts before the last one's recovery has run out", () => {
  const hard = (back, hours) => session(back, { hard_session: true, recovery_time_hours: hours });
  // 48 h from day 8 covers day 7. 20 h from day 7 has run out by day 6.
  assert.deepEqual(insights.earlyHardSessions([hard(8, 48), hard(7, 20), hard(6, 20), hard(2, 20)]), { hard: 3, early: 1, assumed: false });
  assert.deepEqual(insights.earlyHardSessions([hard(8, null), hard(7, null), hard(5, null), hard(2, null)]), { hard: 3, early: 1, assumed: true });
  assert.equal(insights.earlyHardSessions([hard(3, 20), hard(1, 20)]), null);
});

test("the typical swing skips pairs with a missing night between them", () => {
  const rows = span(20, (i) => ({ v: i === 10 ? null : i % 2 ? 50 : 54 }));
  assert.equal(insights.typicalSwing(rows, END, (r) => r.v), 4);
  assert.equal(insights.typicalSwing(rows.slice(0, 10), END, (r) => r.v), null);
});

test("sleep shortfall adds up short nights and never offsets them with long ones", () => {
  const nights = [night(0, { total_min: 360 }), night(1, { total_min: 500 }), night(2, { total_min: 400 }), night(3, { total_min: 420 }), night(4, { trustworthy: false, total_min: 60 })];
  assert.deepEqual(insights.sleepShortfall(nights, END), { nights: 4, average: 420, short: 80 });
});

test("asleep by: the usual waking time, less seven hours and the time spent awake", () => {
  const t = insights.asleepBy(Array.from({ length: 12 }, (_, i) => night(i, { awake_min: 20 })), END);
  assert.equal(insights.clockText(t.by), "23:10");
  assert.equal(t.earlier, 20);
});

test("the usual range is the middle four days in five, rounded outward", () => {
  const rising = Array.from({ length: 28 }, (_, i) => i * 100);
  assert.deepEqual(insights.usualRange(rising, 100), { low: 200, high: 2500, min: 0, max: 2700, days: 28 });
  assert.equal(insights.usualRange(rising.slice(0, 19)), null);
});

test("a reading stands out exactly when it is outside the range shown beside it", () => {
  // 12 Dec 2026: 3,388 steps were called ordinary beside "usually 4,600 to 7,100".
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let run = 0; run < 300; run += 1) {
    const unit = [1, 10, 100][run % 3];
    const values = Array.from({ length: 28 }, () => Math.round(random() ** 2 * 9000));
    const usual = insights.usualRange(values, unit), now = values.at(-1);
    const outside = now < usual.low || now > usual.high;
    assert.equal(insights.standouts([{ key: "steps", unit, values }]).length, outside ? 1 : 0);
  }
  const rising = Array.from({ length: 28 }, (_, i) => i);
  assert.deepEqual(insights.standouts([{ key: "steps", values: rising }]), [{ key: "steps", value: 27, rank: 1, end: "highest", days: 28 }]);
  assert.deepEqual(insights.standouts([{ key: "flat", values: rising.map(() => 5) }, { key: "gone", values: [...rising.slice(0, 27), null] }]), []);
});

test("weekends are contrasted on the measure that changes most", () => {
  const daily = span(56, (i) => ({ steps: [0, 1].includes(i % 7) ? 4000 : 8000, avg_stress: 30 }));
  const c = insights.weekendContrast(insights.weekShape([], daily, [], END), ["steps", "stress"]);
  assert.deepEqual([c.key, c.gap], ["steps", -0.5]);
});
