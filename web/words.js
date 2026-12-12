// What the numbers say. Every section opens with a figure and what it is measured
// against, then the sentences that go beside its evidence. Each is a plain
// summary of rows the tools return (insights.js) and names what it rests on; with too
// few days it isn't said. They describe. None of them claims a cause.

import { CHECKS } from "./charts.js";
import { allDaily, allHrv, allJournal, allSessions, allSleep, data, limits, source, vendor } from "./data.js";
import {
  activityName, dateBrief, dateLong, dateShort, daysEnding, esc, hm, hmBig, listJoin, plural, signed, thousands, today, upper,
} from "./format.js";
import * as insights from "./insights.js";
import { checkNames, entryLabel, flagReason, NO_BASELINE } from "./tracks.js";

const moreOrLess = (diff, [more, less, same], unit, digits = 0) => {
  const size = Math.abs(diff).toFixed(digits);
  return Number(size) === 0 ? same : `${size}${unit} ${diff > 0 ? more : less}`;
};
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const ORDINAL = { 1: "", 2: "second ", 3: "third ", 4: "fourth ", 5: "fifth " };

// ---------------------------------------------------------------- readiness

// One action per colour (SPEC §8: train hard / easy / rest), no more.
const ACTION = {
  green: "Train hard.",
  amber: "An easy session only.",
  red: "Rest, or a gentle walk.",
  insufficient_data: "Sync the watch, then check again.",
};
export const SPOKEN = { green: "Green", amber: "Amber", red: "Red", insufficient_data: "No call" };
// In the past tense once the day has gone.
const VERDICT = {
  green: ["Ready for a hard session", "Was ready for a hard session"],
  amber: ["Keep it easy", "Called for an easy day"],
  red: ["Make it a rest day", "Called for rest"],
  insufficient_data: ["Not enough data to call it", "Not enough data to call it"],
};

function checkPhrase(name, r) {
  const { sleep, hrv, resting_hr: rhr, last_hard_session: hard } = r;
  switch (name) {
    case "sleep":
      return sleep.trustworthy ? `sleep scored ${sleep.score} against a minimum of ${limits.sleep}` : `the night's sleep can't be trusted: ${flagReason(sleep.validation)}`;
    case "hrv":
      return `HRV is ${hrv.vs_baseline} its baseline (${hrv.last_night_avg} ms against ${hrv.baseline_low}⁠–⁠${hrv.baseline_high})`;
    case "resting_hr":
      return `resting heart rate is ${signed(rhr.delta)} bpm on its 30-day mean`;
    case "recovery":
      return `${hard.recovery_remaining_hours} h of recovery remain from ${activityName(hard.type).toLowerCase()}`;
    default:
      return name;
  }
}

/** Why the day was called as it was, with the figure behind every failed check. */
function verdictSentence(r) {
  const { failed, missing, colour } = r.verdict;
  const sentences = [];
  if (failed.length) {
    sentences.push(`${upper(listJoin(failed.map((name) => checkPhrase(name, r))))}.`);
  } else if (colour !== "insufficient_data") {
    const passed = CHECKS.filter((n) => !missing.includes(n)).map((n) => checkNames[n]);
    sentences.push(missing.length ? `${upper(listJoin(passed))} all check out.` : "All four checks passed.");
  }
  if (missing.length) {
    // A reading without a band to judge it by is not the same as no reading.
    const noun = (n) => (n === "hrv" && r.hrv.last_night_avg != null ? "HRV baseline" : checkNames[n]);
    const names = listJoin(missing.map(noun), "or");
    sentences.push(colour === "insufficient_data"
      ? `There's no ${names} to go on, so the rubric won't make a call.`
      : `No ${names} to go on, so the call rests on the other checks.`);
  }
  if (insights.competingSignals(r).some((s) => s.kind === "short_but_passed")) {
    sentences.push(`The night was short, though, at ${hm(r.sleep.total_min)}: the check reads the score, not the length.`);
  }
  return sentences.join(" ");
}

export function verdictWords(day) {
  const b = data.ready.get(day);
  if (!b) return { title: data.errors.ready ? "Couldn't load readiness" : "Reading the day", why: data.errors.ready ?? "" };
  const { colour } = b.verdict;
  return { verdict: b.verdict, title: VERDICT[colour][day === today() ? 0 : 1], colour: SPOKEN[colour],
    why: `${verdictSentence(b)} ${day === today() ? ACTION[colour] : ""}` };
}

const historyTo = (day) => daysEnding(day, 28).filter((d) => data.ready.has(d)).map((d) => ({ date: d, ...data.ready.get(d).verdict }));

function readiness(day) {
  const history = historyTo(day);
  const s = insights.readinessSummary(history);
  if (s.called < 14) return { notes: [["Fewer than 14 of the last 28 days could be called, too few to see a pattern."]] };
  const alone = insights.aloneInTheWay(history);
  const usual = alone && alone.dates.length * 2 > alone.ambers;
  const near = usual && alone.name === "sleep" ? alone.dates.filter((d) => data.sleep.get(d)?.trustworthy && data.sleep.get(d).sleep_score >= limits.sleep - 5).length : 0;
  const run = insights.verdictRun(history);
  const most = s.failsMost;
  return { notes: [
    usual ? [`${upper(checkNames[alone.name])} is usually all that stands between you and a green day: on ${alone.dates.length} of ${alone.ambers} amber days it was the only check to fail.${
      near ? ` ${`${COUNT[near] ?? near} of those nights`} missed by five points or fewer.` : ""}`, "last 28 days"]
      : most && [`${upper(listJoin(most.names.map((n) => checkNames[n])))} ${most.names.length > 1 ? "have" : "has"} held you back most, failing on ${plural(most.days, "day")}${most.names.length > 1 ? " each" : ""}.`, "last 28 days"],
    [`The last four weeks held ${plural(s.green, "green day")}, ${s.amber} amber and ${s.red} red.${
      run.days > 1 && run.colour !== "insufficient_data" ? ` This is the ${ORDINAL[run.days] ?? `${run.days}th `}${SPOKEN[run.colour].toLowerCase()} day in a row.` : ""}`, s.called < s.days ? `${s.called} of ${s.days} days called` : ""],
    s.lastGreen ? s.lastGreen !== day && [`The last green day was ${dateLong(s.lastGreen)}.`] : ["There hasn't been a green day in that time."],
  ] };
}

// ----------------------------------------------------------------- sessions

function training(day) {
  const sessions = allSessions();
  const load = insights.weeklyLoad(sessions, allDaily(), day);
  const week = insights.weekAgainstUsual(load);
  const rank = insights.weekRank(load);
  const now = load.at(-1);
  const total = now.hard + now.easy;
  const ratio = week?.usual ? total / week.usual : null;
  const place = rank?.rank === 1 ? `The most in ${rank.weeks} weeks` : rank && rank.rank === rank.weeks ? `The least in ${rank.weeks} weeks` : ratio >= 1.25 ? "A big week" : ratio <= 0.75 ? "A light week" : ratio ? "A typical week" : "";
  const lead = {
    figure: total ? hmBig(total) : "None", label: "Trained in the last seven days",
    against: [week && `Usual ${hm(week.usual)}`, total && place].filter(Boolean),
    now: total, usual: week?.usual ?? null,
  };

  const before = load.slice(-5, -1).filter((w) => w.known);
  const share = (weeks) => { const all = weeks.reduce((t, w) => t + w.hard + w.easy, 0); return all ? weeks.reduce((t, w) => t + w.hard, 0) / all : null; };
  const [hardNow, hardBefore] = [share([now]), share(before)];
  const percent = (v) => `${Math.round(v * 100)}%`;
  const recent = insights.within(sessions, day, 56, 0, "start_time");
  const early = insights.earlyHardSessions(recent);
  const spacing = insights.hardSpacing(recent, day);
  const sports = insights.bySport(insights.within(sessions, day, 28, 0, "start_time"));
  const time = sports.reduce((sum, s) => sum + s.minutes, 0);
  const hard = sports.reduce((sum, s) => sum + s.hard, 0);
  const [main] = sports;
  const hardest = sports.slice().sort((a, b) => b.hard - a.hard)[0];
  return { lead, notes: [
    hardNow != null && hardBefore != null && [`${percent(hardNow)} of the week was in hard sessions. In the four weeks before it was ${percent(hardBefore)}.`],
    early && [`${early.early ? `${COUNT[early.early] ?? early.early} of your last ${early.hard} hard sessions` : `None of your last ${early.hard} hard sessions`} began before recovery from the one before had run out.`, early.assumed ? "on an assumed 24 h where the watch gave no figure" : "8 weeks"],
    main && sports.length > 1 && [hard && hardest.type !== main.type
      ? `${esc(activityName(main.type))} takes ${percent(main.minutes / time)} of the time, but ${esc(activityName(hardest.type).toLowerCase())} brought ${hardest.hard} of the ${plural(hard, "hard session")}.`
      : `${esc(activityName(main.type))} takes ${percent(main.minutes / time)} of the time${hard ? ` and brought ${hardest.hard} of the ${plural(hard, "hard session")}` : ""}.`, "28 days"],
    spacing?.hardDays >= 3 && [`Hard days fell ${spacing.shortest === spacing.longest ? spacing.shortest : `${spacing.shortest} to ${spacing.longest}`} days apart${spacing.backToBack ? `, ${spacing.backToBack === 1 ? "once" : `${spacing.backToBack} times`} back to back` : ""}. The last was ${spacing.sinceLast === 0 ? "this day" : `${plural(spacing.sinceLast, "day")} before`}.`, "8 weeks"],
  ] };
}

// -------------------------------------------------------------------- heart

function heart(day) {
  const hrv = data.ready.get(day)?.hrv;
  const rhr = insights.restingHrShift(allDaily(), allSleep(), day);
  const swing = {
    hrv: insights.typicalSwing(allHrv(), day, (r) => r.last_night_avg),
    rhr: insights.typicalSwing(allDaily(), day, (r) => r.resting_hr),
  };
  const move = {
    hrv: hrv?.mean_7d != null && hrv.mean_60d != null ? hrv.mean_7d - hrv.mean_60d : null,
    rhr: rhr ? rhr.now - rhr.before : null,
  };
  // A week's mean that has moved less than one night usually does is not news.
  const beyond = (key, least) => (move[key] == null || swing[key] == null ? null : Math.abs(move[key]) > Math.max(least, swing[key]));
  const [hrvMoved, rhrMoved] = [beyond("hrv", 1), beyond("rhr", 1)];
  const way = (v) => (v > 0 ? "up" : "down");
  const lead = hrvMoved == null && rhrMoved == null ? { figure: "Too soon", label: "Too few nights yet to tell a trend from noise" }
    : hrvMoved && rhrMoved ? { figure: way(move.hrv) === way(move.rhr) ? `Both ${way(move.hrv)}` : "Both moved", label: `HRV is ${way(move.hrv)} and resting heart rate ${way(move.rhr)} this week, each by more than its usual daily swing` }
      : hrvMoved ? { figure: `HRV ${way(move.hrv)}`, label: "By more than its usual nightly swing. Resting heart rate hasn't moved with it" }
        : rhrMoved ? { figure: `Resting HR ${way(move.rhr)}`, label: "By more than its usual daily swing. HRV hasn't moved with it" }
          : { figure: "Steady", label: "Neither HRV nor resting heart rate has moved beyond its usual daily swing" };

  const band = insights.bandSummary(insights.within(allHrv(), day, 30));
  const outside = band && [band.below && `${band.below} below`, band.above && `${band.above} above`].filter(Boolean);
  const half = (rows) => insights.fitnessChange(insights.within(rows, day, 182));
  const vo2 = half(data.vo2max), age = half(data.fitness_age);
  // Each note goes beside the trace it is about.
  return { lead, hrv: [
    move.hrv != null && [`HRV's seven-day mean is ${hrv.mean_7d} ms, ${moreOrLess(move.hrv, ["above", "below", "level with"], " ms", 1)} the 60-day mean.${swing.hrv != null ? ` From one night to the next it typically moves ${Math.round(swing.hrv)} ms.` : ""}`],
    band ? [`HRV sat inside its baseline on ${band.inside} of ${band.nights} nights${outside.length ? `, with ${listJoin(outside)}` : ""}.`, "30 days"]
      : hrv?.baseline_low == null && [NO_BASELINE[source()] ?? NO_BASELINE.garmin],
  ], resting: [
    rhr && [`Resting heart rate averaged ${rhr.now.toFixed(1)} bpm this week, ${moreOrLess(move.rhr, ["higher than", "lower than", "the same as"], " bpm", 1)} the four weeks before.`, `${rhr.nowDays} and ${rhr.beforeDays} days worn overnight`],
  ], notes: [
    vo2 && [`VO2 max reads ${vo2.value.toFixed(1)}${vo2.change != null ? `, ${moreOrLess(vo2.change, ["up", "down", "unchanged"], "", 1)} since ${dateBrief(vo2.since)}` : ""}.${age ? ` ${vendor()} puts your fitness age at ${age.value.toFixed(0)}.` : ""}`, "estimates"],
  ] };
}

// -------------------------------------------------------------------- sleep

function sleep(day) {
  const nights = allSleep();
  const at = insights.clockText;
  const gap = insights.sleepShortfall(nights, day);
  const aim = insights.asleepBy(nights, day);
  const apart = insights.passedAgainstFailed(nights, day, limits.sleep);
  const timing = insights.sleepTiming(nights, day);
  const shift = insights.sleepShift(nights, day);
  const weekend = insights.weekendSleep(nights, day);
  const stages = insights.stageShares(nights, day);
  const diff = apart && apart.passed - apart.failed;
  return {
    lead: gap ? { figure: hmBig(gap.short), label: "Seven-night shortfall", against: ["Against 7h per night", gap.nights < 7 && `${gap.nights} trusted nights`].filter(Boolean) }
      : { figure: "Too soon", label: "Too few trusted nights this week to add up" },
    aim: aim && aim.earlier >= 10 ? aim : null,
    notes: [
      aim && aim.earlier >= 10 && [`To get seven hours by your usual ${at(aim.wake)}, you'd need to be asleep by ${at(aim.by)}. That's ${hm(aim.earlier)} earlier than usual.`, "allows for time awake"],
      shift && [`You averaged ${hm(shift.now)}, ${moreOrLess(shift.now - shift.before, ["more than", "less than", "the same as"], " minutes")} the four weeks before.`],
      apart && [Math.abs(diff) < 20
        ? `Length isn't what separates your good scores from your poor ones: nights that passed ran ${hm(apart.passed)}, nights that failed ${hm(apart.failed)}.`
        : `Nights that passed on score ran ${hm(Math.abs(diff))} ${diff > 0 ? "longer" : "shorter"} than nights that failed, ${hm(apart.passed)} against ${hm(apart.failed)}.`, `medians, ${apart.nights} nights`],
      timing && [`Half your nights begin between ${at(timing.from)} and ${at(timing.to)}, and end between ${at(timing.wakeFrom)} and ${at(timing.wakeTo)}.`, `${timing.nights} nights`],
      (weekend || stages) && [[weekend && `Weekend nights run ${moreOrLess(weekend.weekend - weekend.week, ["longer than", "shorter than", "level with"], " minutes")} weeknights.`,
        stages && `Deep sleep makes up ${Math.round(stages.deep * 100)}% and REM ${Math.round(stages.rem * 100)}%.`].filter(Boolean).join(" "), stages ? "stages from the wrist are rough" : ""],
    ],
  };
}

// ----------------------------------------------------------------- the rest

/** The day's readings that can be ranked against the 28 behind them. */
export const DAY_READINGS = [
  { key: "body_battery_high", name: "Body Battery peak", show: (v) => `${v}`, unit: 1 }, { key: "avg_stress", name: "Stress", show: (v) => `${v}`, unit: 1 },
  { key: "steps", name: "Steps", show: thousands, unit: 100, counts: true }, { key: "intensity_minutes", name: "Intensity minutes", show: (v) => `${v}`, unit: 1, counts: true },
  { key: "active_calories", name: "Active calories", show: thousands, unit: 10, counts: true },
];
/** A count isn't finished until the day is, so it can't yet be high or low. */
export const stillCounting = (reading, day) => Boolean(reading.counts) && day === today();
export const lastValues = (key, day, days = 28) => daysEnding(day, days).map((d) => data.daily.get(d)?.[key] ?? null);

function theDay(day) {
  if (!data.daily.has(day)) return { lead: { figure: "Nothing", label: "The watch recorded nothing this day" }, notes: [] };
  const series = DAY_READINGS.map(({ key, unit }) => ({ key, unit, values: lastValues(key, day) }));
  const judged = series.filter(({ values, unit }, i) => values.at(-1) != null && insights.usualRange(values, unit) && !stillCounting(DAY_READINGS[i], day));
  const found = insights.standouts(judged);
  const partly = judged.length && DAY_READINGS.some((r) => stillCounting(r, day)) ? ". The counts run to midnight" : "";
  if (!judged.length) {
    return { lead: series.some((s) => s.values.at(-1) != null) ? day === today() ? { figure: "So far", label: "Today's counts run to midnight" } : { figure: "Too soon", label: "Too few days yet to know what's usual for you" }
      : { figure: "Part synced", label: "These readings haven't arrived for this day" }, notes: [] };
  }
  return { lead: found.length
    ? { figure: `${found.length} of ${judged.length}`, label: `${found.length === 1 ? "reading is" : "readings are"} outside your usual range${partly}` }
    : { figure: judged.length === 2 ? "Both" : `All ${judged.length}`, label: `readings are in your usual range${partly}` }, notes: [], found };
}
/** "The third lowest in 28 days", for a reading that stands out. */
export const standing = (f) => `${f.rank === 1 ? "The" : `The ${ORDINAL[f.rank] ?? `${f.rank}th `}`.trimEnd()} ${f.end} in ${f.days} days`;

const WEEKEND = {
  training: ["training", hm, " a day"], sleep: ["sleep the night before", hm], stress: ["stress", (v) => `${Math.round(v)}`], steps: ["steps", thousands, " a day"],
};
function week(day) {
  const shape = insights.weekShape(allSessions(), allDaily(), allSleep(), day);
  const c = insights.weekendContrast(shape, Object.keys(WEEKEND));
  const top = (key) => shape.filter((d) => d[key] != null).sort((a, b) => b[key] - a[key]);
  const [train, rest, strain] = [top("training"), top("sleep"), top("stress")];
  const [name, show, each = ""] = c ? WEEKEND[c.key] : [];
  return {
    lead: !c ? { figure: "Too soon", label: "Too few synced days yet to know your week" }
      : Math.abs(c.gap) < 0.1 ? { figure: "Even", label: "Your weekends look like your weekdays: nothing here differs by as much as 10%" }
        : { figure: `${c.gap > 0 ? "+" : "\u2212"}${Math.round(Math.abs(c.gap) * 100)}%`, label: `${upper(name)} at weekends, where they differ most`, against: [`${show(c.weekend)}${each}, against ${show(c.week)} on weekdays`] },
    notes: [
      train.length > 1 && [`You train most on ${train[0].name}, at ${hm(train[0].training)}, and least on ${train.at(-1).name}, at ${hm(train.at(-1).training)}.`, "averages over 8 weeks"],
      rest.length > 1 && [`You sleep longest going into ${rest[0].name}, at ${hm(rest[0].sleep)}, and shortest going into ${rest.at(-1).name}, at ${hm(rest.at(-1).sleep)}.${
        strain.length > 1 ? ` Stress peaks on ${strain[0].name}.` : ""}`],
    ],
  };
}

function journal(day) {
  const entries = allJournal().filter((e) => e.date <= day);
  const month = insights.within(entries, day, 28);
  const last = entries.at(-1);
  return {
    lead: { figure: `${month.length}`, label: `${month.length === 1 ? "entry" : "entries"} in four weeks`, against: month.length ? [`Latest: ${esc(entryLabel(last).toLowerCase())}, ${last.date === day ? "this day" : dateShort(last.date)}`] : [] },
    notes: [["What the watch can't see: how hard a session felt, soreness, illness, a late dinner. The coach reads these beside your numbers."]],
  };
}

const SECTIONS = { readiness, training, heart, sleep, day: theDay, week, journal };
/** Everything there is to say in one section, with empty notes dropped. */
export function say(section, day) {
  const said = SECTIONS[section](day);
  const kept = (notes) => (notes ?? []).filter(Boolean);
  return { ...said, notes: kept(said.notes), hrv: kept(said.hrv), resting: kept(said.resting) };
}
export const notesList = (notes, cls = "") => (notes.length
  ? `<ul class="notes ${cls}">${notes.map(([text, basis]) => `<li>${text}${basis ? ` <small>${basis}</small>` : ""}</li>`).join("")}</ul>` : "");
