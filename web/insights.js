// Plain summaries of rows the tools already return: counts, medians and means,
// each with how many days it rests on. No correlations and no causes: those belong
// to the engine's meaning layer (design/eval-product-redesign.md, 25 Nov), which
// checks for confounders first. What is kept from that list of checks here:
//   - a night the watch missed, or that the vendor flagged, is a gap, not a zero;
//   - resting HR counts only on days with a trusted night, because a watch worn
//     only in the daytime reads it about 10 bpm high;
//   - a night with no REM at all is a staging fault, so its stages are left out;
//   - too few days means no sentence, not a weak one.

import { dayNumber, isoDay, weekdayOf } from "./format.js";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// The least the AASM recommends for adults (Watson et al., 2015).
export const SLEEP_FLOOR_MIN = 7 * 60;

const present = (values) => values.filter((v) => v != null);
export const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
export function quantile(values, q) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low);
}
const median = (values) => quantile(values, 0.5);

/** Rows dated in the `days` days ending `back` days before `end`. */
export function within(rows, end, days, back = 0, key = "date") {
  const last = dayNumber(end) - back;
  return rows.filter((r) => { const n = dayNumber(r[key]); return n <= last && n > last - days; });
}

// ---------------------------------------------------------------- readiness

export function readinessSummary(history) {
  const called = history.filter((r) => r.colour !== "insufficient_data");
  const count = (colour) => called.filter((r) => r.colour === colour).length;
  const fails = new Map();
  for (const row of called) for (const name of row.failed) fails.set(name, (fails.get(name) ?? 0) + 1);
  const top = Math.max(0, ...fails.values());
  return {
    days: history.length,
    called: called.length,
    green: count("green"), amber: count("amber"), red: count("red"),
    failsMost: top ? { names: [...fails].filter(([, n]) => n === top).map(([name]) => name), days: top } : null,
    lastGreen: called.filter((r) => r.colour === "green").at(-1)?.date ?? null,
  };
}

/**
 * Where a day's evidence disagrees with its checks, or a check rests on less than
 * it seems to. The verdict itself is never touched: this is what to read beside it.
 * Takes a get_readiness_inputs bundle.
 */
export function competingSignals({ verdict, sleep, hrv, last_hard_session: hard }) {
  const result = Object.fromEntries(verdict.checks.map((c) => [c.name, c.result]));
  const signals = [];
  const short = sleep.trustworthy && sleep.total_min != null ? SLEEP_FLOOR_MIN - sleep.total_min : null;
  if (result.sleep === "pass" && short > 0) signals.push({ check: "sleep", kind: "short_but_passed", minutes: short });
  if (result.sleep === "fail" && short != null && short <= 0) signals.push({ check: "sleep", kind: "long_but_failed", minutes: -short });
  if (result.hrv === "fail" && hrv.vs_baseline === "above") signals.push({ check: "hrv", kind: "above_not_below" });
  if (result.hrv === "pass" && hrv.mean_7d != null && hrv.mean_7d < hrv.baseline_low) signals.push({ check: "hrv", kind: "week_below_band", mean: hrv.mean_7d });
  // Only while the assumed window decides the answer; past it, the watch's figure would rarely change it.
  if (hard?.recovery_basis === "assumed" && hard.hours_ago < 72) signals.push({ check: "recovery", kind: "assumed_window" });
  return signals;
}

// ----------------------------------------------------------------- sessions

/** Minutes trained in each of the last `weeks` seven-day spans, oldest first. */
export function weeklyLoad(sessions, daily, end, weeks = 8) {
  return Array.from({ length: weeks }, (_, i) => {
    const back = (weeks - 1 - i) * 7;
    const rows = within(sessions, end, 7, back, "start_time");
    const minutes = (hard) => rows.filter((s) => Boolean(s.hard_session) === hard).reduce((sum, s) => sum + s.duration_min, 0);
    const last = dayNumber(end) - back;
    return {
      start: isoDay(last - 6), end: isoDay(last),
      hard: minutes(true), easy: minutes(false),
      sessions: rows.length, hardSessions: rows.filter((s) => s.hard_session).length,
      // Without daily rows the watch wasn't synced: an unknown week, not a lazy one.
      known: within(daily, end, 7, back).length >= 4 || rows.length > 0,
    };
  });
}

/** This week against the usual one: the median of the known weeks before it. */
export function weekAgainstUsual(load) {
  const total = (w) => w.hard + w.easy;
  const before = load.slice(0, -1).filter((w) => w.known);
  if (before.length < 4) return null;
  return { now: total(load.at(-1)), usual: median(before.map(total)), weeks: before.length };
}

export function bySport(sessions) {
  const groups = new Map();
  for (const s of sessions) groups.set(s.type, [...(groups.get(s.type) ?? []), s]);
  return [...groups].map(([type, rows]) => {
    const withHr = rows.filter((s) => s.avg_hr);
    const heartMinutes = withHr.reduce((sum, s) => sum + s.duration_min, 0);
    const costs = present(rows.map((s) => s.body_battery_impact));
    return {
      type,
      sessions: rows.length,
      minutes: rows.reduce((sum, s) => sum + s.duration_min, 0),
      hard: rows.filter((s) => s.hard_session).length,
      avgHr: heartMinutes ? Math.round(withHr.reduce((sum, s) => sum + s.avg_hr * s.duration_min, 0) / heartMinutes) : null,
      energyCost: costs.length ? Math.round(mean(costs)) : null,
    };
  }).sort((a, b) => b.minutes - a.minutes);
}

/**
 * Minutes in each seven-day span that fits in `days`, the newest ending on `end`.
 * The spans slide with the day shown, so they read "the last seven days", not a
 * calendar week.
 */
export function sevenDaySpans(sessions, daily, end, days) {
  return weeklyLoad(sessions, daily, end, Math.floor(days / 7));
}

/** Days with a hard session, oldest first. */
export const hardDays = (sessions) =>
  [...new Set(sessions.filter((s) => s.hard_session).map((s) => s.start_time.slice(0, 10)))].sort();

/** How far apart the hard days fall. */
export function hardSpacing(sessions, end) {
  const days = [...new Set(sessions.filter((s) => s.hard_session).map((s) => dayNumber(s.start_time)))].sort((a, b) => a - b);
  if (!days.length) return null;
  const gaps = days.slice(1).map((d, i) => d - days[i]);
  return {
    hardDays: days.length,
    sinceLast: dayNumber(end) - days.at(-1),
    shortest: gaps.length ? Math.min(...gaps) : null,
    longest: gaps.length ? Math.max(...gaps) : null,
    backToBack: gaps.filter((g) => g === 1).length,
  };
}

// -------------------------------------------------------------------- heart

export function bandSummary(hrvRows) {
  const judged = hrvRows.filter((r) => r.last_night_avg != null && r.baseline_low != null);
  if (judged.length < 10) return null;
  const below = judged.filter((r) => r.last_night_avg < r.baseline_low).length;
  const above = judged.filter((r) => r.last_night_avg > r.baseline_high).length;
  return { nights: judged.length, inside: judged.length - below - above, below, above };
}

/** The last 7 days against the 28 before them. `needs` guards both sides. */
function recentAgainstBefore(rows, end, value, { recent = 4, before = 14 } = {}) {
  const now = present(within(rows, end, 7).map(value));
  const then = present(within(rows, end, 28, 7).map(value));
  if (now.length < recent || then.length < before) return null;
  return { now: mean(now), nowDays: now.length, before: mean(then), beforeDays: then.length };
}

export function restingHrShift(daily, sleep, end) {
  const worn = new Set(sleep.filter((n) => n.trustworthy).map((n) => n.date));
  return recentAgainstBefore(daily.filter((r) => worn.has(r.date)), end, (r) => r.resting_hr);
}

export function fitnessChange(readings) {
  if (!readings?.length) return null;
  const [first, last] = [readings[0], readings.at(-1)];
  return { value: last.value, date: last.date, since: first.date, change: readings.length > 1 ? last.value - first.value : null, readings: readings.length };
}

// -------------------------------------------------------------------- sleep

/** Minutes after noon on the day before waking, so midnight is no seam. */
export function clockMinutes(timestamp, wakeDate) {
  const [h, m] = timestamp.slice(11, 16).split(":").map(Number);
  return (dayNumber(timestamp) - (dayNumber(wakeDate) - 1)) * 1440 + h * 60 + m - 720;
}
export function clockText(minutes) {
  const t = (Math.round(minutes) + 720) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

const trusted = (sleep) => sleep.filter((n) => n.trustworthy && n.total_min);

export function sleepTiming(sleep, end, days = 28) {
  const nights = within(trusted(sleep), end, days).filter((n) => n.sleep_start && n.sleep_end);
  if (nights.length < 10) return null;
  const starts = nights.map((n) => clockMinutes(n.sleep_start, n.date));
  const ends = nights.map((n) => clockMinutes(n.sleep_end, n.date));
  return {
    nights: nights.length,
    asleep: median(starts), awake: median(ends),
    from: quantile(starts, 0.25), to: quantile(starts, 0.75),
    wakeFrom: quantile(ends, 0.25), wakeTo: quantile(ends, 0.75),
  };
}

export const sleepShift = (sleep, end) => recentAgainstBefore(trusted(sleep), end, (n) => n.total_min);

export function shortNights(sleep, end, days = 28) {
  const nights = within(trusted(sleep), end, days);
  if (nights.length < 10) return null;
  return { nights: nights.length, short: nights.filter((n) => n.total_min < SLEEP_FLOOR_MIN).length };
}

/** Nights into Saturday and Sunday against the rest. */
export function weekendSleep(sleep, end, days = 56) {
  const nights = within(trusted(sleep), end, days);
  const weekend = nights.filter((n) => weekdayOf(n.date) >= 5).map((n) => n.total_min);
  const week = nights.filter((n) => weekdayOf(n.date) < 5).map((n) => n.total_min);
  if (weekend.length < 6 || week.length < 14) return null;
  return { weekend: mean(weekend), week: mean(week), nights: nights.length };
}

/** Deep and REM as shares of sleep. */
export function stageShares(sleep, end, days = 28) {
  const nights = within(trusted(sleep), end, days).filter((n) => n.rem_min > 0 && n.deep_min != null);
  if (nights.length < 10) return null;
  return {
    nights: nights.length,
    deep: mean(nights.map((n) => n.deep_min / n.total_min)),
    rem: mean(nights.map((n) => n.rem_min / n.total_min)),
  };
}

// --------------------------------------------------------- shape of the week

const WEEKDAY_MIN = 4; // of 8: fewer and one odd day sets the figure

export function weekShape(sessions, daily, sleep, end, weeks = 8) {
  const days = within(daily, end, weeks * 7);
  const nights = within(trusted(sleep), end, weeks * 7);
  const trained = within(sessions, end, weeks * 7, 0, "start_time");
  const average = (values) => (values.length >= WEEKDAY_MIN ? mean(values) : null);
  return WEEKDAYS.map((name, i) => {
    const on = days.filter((r) => weekdayOf(r.date) === i);
    const minutes = trained.filter((s) => weekdayOf(s.start_time) === i).reduce((sum, s) => sum + s.duration_min, 0);
    const trainedOn = (date) => trained.filter((s) => s.start_time.slice(0, 10) === date).reduce((sum, s) => sum + s.duration_min, 0);
    return {
      name,
      // Each such day on its own, so an average can be seen against its spread.
      each: {
        training: on.map((r) => trainedOn(r.date)),
        steps: present(on.map((r) => r.steps)),
        stress: present(on.map((r) => r.avg_stress)),
        sleep: nights.filter((n) => weekdayOf(n.date) === i).map((n) => n.total_min),
      },
      days: on.length,
      // Spread over every synced such day: a rest day is a true zero.
      training: on.length >= WEEKDAY_MIN ? minutes / on.length : null,
      steps: average(present(on.map((r) => r.steps))),
      stress: average(present(on.map((r) => r.avg_stress))),
      sleep: average(nights.filter((n) => weekdayOf(n.date) === i).map((n) => n.total_min)),
    };
  });
}

/** Saturday and Sunday against Monday to Friday, from the same days as the shape. */
export function weekdayAgainstWeekend(shape, key) {
  const pool = (days) => days.flatMap((d) => d.each[key]);
  const [week, weekend] = [pool(shape.slice(0, 5)), pool(shape.slice(5))];
  if (week.length < 14 || weekend.length < 6) return null;
  return { week: mean(week), weekend: mean(weekend), days: week.length + weekend.length };
}

/** How often each check failed, and on which days, over a readiness history. */
export function checkRecord(history, names) {
  return names.map((name) => ({
    name,
    failed: history.filter((r) => r.failed.includes(name)).map((r) => r.date),
    missing: history.filter((r) => r.missing.includes(name)).map((r) => r.date),
  }));
}

// ------------------------------------------------- what a summary is made of
// Each of these answers a question the charts leave to the reader. They count and
// compare; none of them says why.

/** Amber days on which one check alone kept the day from green, and the check that did it most. */
export function aloneInTheWay(history) {
  const ambers = history.filter((r) => r.colour === "amber" && r.failed.length === 1);
  if (ambers.length < 4) return null;
  const days = new Map();
  for (const r of ambers) days.set(r.failed[0], [...(days.get(r.failed[0]) ?? []), r.date]);
  const [name, dates] = [...days].sort((a, b) => b[1].length - a[1].length)[0];
  return { name, dates, ambers: ambers.length };
}

/** How many days running, up to the last, share its verdict. */
export function verdictRun(history) {
  const colour = history.at(-1)?.colour;
  let days = 0;
  while (days < history.length && history[history.length - 1 - days].colour === colour) days += 1;
  return { colour, days };
}

/** Where the latest week stands among the synced ones, 1 being the most trained. */
export function weekRank(load) {
  const total = (w) => w.hard + w.easy;
  const known = load.filter((w) => w.known);
  if (known.length < 5 || !load.at(-1).known) return null;
  return { rank: 1 + known.filter((w) => total(w) > total(load.at(-1))).length, weeks: known.length };
}

/** Hard sessions begun while the one before was still on the recovery clock. */
export function earlyHardSessions(sessions, assumedHours = 24) {
  const at = (stamp) => Date.parse(`${stamp.slice(0, 10)}T${stamp.slice(11, 19)}Z`);
  const hard = sessions.filter((s) => s.hard_session).sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (hard.length < 4) return null;
  let early = 0, assumed = false;
  hard.slice(1).forEach((s, i) => {
    const before = hard[i];
    assumed ||= before.recovery_time_hours == null;
    const clears = at(before.start_time) + (before.duration_min + (before.recovery_time_hours ?? assumedHours) * 60) * 60000;
    if (at(s.start_time) < clears) early += 1;
  });
  return { hard: hard.length - 1, early, assumed };
}

/** How far a reading moves from one day to the next, typically: the size of noise. */
export function typicalSwing(rows, end, value, days = 60) {
  const byDay = new Map(within(rows, end, days).map((r) => [dayNumber(r.date), value(r)]).filter(([, v]) => v != null));
  const moves = [...byDay].filter(([d]) => byDay.has(d - 1)).map(([d, v]) => Math.abs(v - byDay.get(d - 1)));
  return moves.length < 14 ? null : median(moves);
}

/** The last seven nights against seven hours each. Long nights don't pay back short ones. */
export function sleepShortfall(sleep, end) {
  const nights = within(trusted(sleep), end, 7);
  if (nights.length < 4) return null;
  return {
    nights: nights.length, average: mean(nights.map((n) => n.total_min)),
    short: nights.reduce((sum, n) => sum + Math.max(0, SLEEP_FLOOR_MIN - n.total_min), 0),
  };
}

/** When sleep would have to start to reach seven hours by the usual waking time. */
export function asleepBy(sleep, end) {
  const usual = sleepTiming(sleep, end);
  if (!usual) return null;
  const awake = median(within(trusted(sleep), end, 28).map((n) => n.awake_min ?? 0));
  const by = usual.awake - SLEEP_FLOOR_MIN - awake;
  return { by, wake: usual.awake, earlier: usual.asleep - by };
}

/** What separates nights that passed on score from those that didn't, over eight weeks. */
export function passedAgainstFailed(sleep, end, limit) {
  const nights = within(trusted(sleep), end, 56).filter((n) => n.sleep_score != null);
  const [passed, failed] = [nights.filter((n) => n.sleep_score >= limit), nights.filter((n) => n.sleep_score < limit)];
  if (passed.length < 6 || failed.length < 6) return null;
  const length = (list) => median(list.map((n) => n.total_min));
  return { passed: length(passed), failed: length(failed), nights: nights.length };
}

/**
 * Where a person's readings usually fall: the middle four days in five. It is rounded
 * outward to `unit`, and everything that says "usual" must judge by these same two
 * figures, so a sentence can never call a reading ordinary that its rail shows outside.
 */
export function usualRange(values, unit = 1) {
  const past = present(values);
  if (past.length < 20) return null;
  return {
    low: Math.floor(quantile(past, 0.1) / unit) * unit, high: Math.ceil(quantile(past, 0.9) / unit) * unit,
    min: Math.min(...past), max: Math.max(...past), days: past.length,
  };
}

/** Readings outside their usual range, furthest out first. `series` is [{ key, unit, values: [oldest … the day] }]. */
export function standouts(series) {
  return series.flatMap(({ key, unit, values }) => {
    const now = values.at(-1);
    const usual = usualRange(values, unit);
    if (now == null || !usual || (now >= usual.low && now <= usual.high)) return [];
    const past = present(values);
    const above = now > usual.high;
    return [{
      key, value: now, end: above ? "highest" : "lowest", days: past.length,
      rank: 1 + past.filter((v) => (above ? v > now : v < now)).length,
    }];
  }).sort((a, b) => a.rank - b.rank);
}

/** The measure on which weekends differ most from weekdays, as a share of the weekday figure. */
export function weekendContrast(shape, keys) {
  const gaps = keys.flatMap((key) => {
    const split = weekdayAgainstWeekend(shape, key);
    return split && split.week ? [{ key, ...split, gap: (split.weekend - split.week) / split.week }] : [];
  });
  return gaps.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0] ?? null;
}
