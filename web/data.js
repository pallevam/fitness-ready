// Everything the page knows, fetched from the tools the agent also calls.
//
// Rows come a year at a time and are kept by date, so moving the cursor never
// waits for the network. Each day's readiness is the tool's own bundle; nothing
// here recomputes the rubric.

import { addDays, daysBetween, daysEnding, today } from "./format.js";

const YEAR = 366;        // the tools' range cap
const READY_CHUNK = 60;  // readiness_history's cap

export async function api(path, params = {}, options) {
  const url = new URL(path, location.href.split("#")[0]);
  for (const [key, value] of Object.entries(params)) if (value != null) url.searchParams.set(key, value);
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error("Couldn't reach the tools server.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : `The server answered HTTP ${res.status}.`);
  return body;
}
export const post = (path, body) => api(path, {}, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export const data = {
  health: null,
  latest: null,        // last day with daily rows
  earliest: null,
  from: null,          // first day fetched so far
  daily: new Map(), sleep: new Map(), hrv: new Map(),
  ready: new Map(),    // day -> get_readiness_inputs bundle
  sessions: new Map(), // day -> sessions that started on it
  journal: new Map(),  // day -> entries
  vo2max: [], fitness_age: [],
  errors: {},
};

const VENDORS = { garmin: "Garmin", samsung: "Samsung Health" };
export const source = () => data.health?.sources?.[0] ?? "garmin";
export const vendor = () => VENDORS[source()] ?? "The watch";

/** The rubric's limits, read from the rules the tool returns with each check. */
export const limits = { sleep: 70, resting_hr: 3 };

const byDay = (rows, map, key) => {
  for (const row of rows) {
    const day = row[key].slice(0, 10);
    if (!map.has(day)) map.set(day, []);
    map.get(day).push(row);
  }
};

// The journal can run past the watch: effort logged today, last sync on Friday.
const journalEnd = () => (today() > data.latest ? today() : data.latest);
async function loadJournal(start, end) {
  const { rows } = await api("tools/get_journal", { start_date: daysBetween(start, end) < YEAR ? start : addDays(end, 1 - YEAR), end_date: end });
  for (const day of [...data.journal.keys()]) if (day >= start && day <= end) data.journal.delete(day);
  byDay(rows, data.journal, "date");
}
export const reloadJournal = () => loadJournal(addDays(data.latest, 1 - YEAR), journalEnd());

async function loadYear(end) {
  const start = addDays(end, 1 - YEAR);
  const range = { start_date: start, end_date: end };
  const jobs = {
    daily: api("tools/get_daily_metrics", range).then((r) => r.rows.forEach((x) => data.daily.set(x.date, x))),
    sleep: api("tools/get_sleep", range).then((r) => r.rows.forEach((x) => data.sleep.set(x.date, x))),
    hrv: api("tools/get_hrv_trend", { days: YEAR, as_of: end }).then((r) => r.rows.forEach((x) => data.hrv.set(x.date, x))),
    sessions: api("tools/list_activities", range).then((r) => byDay(r.rows, data.sessions, "start_time")),
    journal: loadJournal(start, end === data.latest ? journalEnd() : end),
    fitness: api("dashboard/fitness", { as_of: end, days: YEAR }).then((r) => {
      for (const metric of ["vo2max", "fitness_age"]) data[metric] = [...r[metric], ...data[metric]];
    }),
  };
  await Promise.all(Object.entries(jobs).map(([name, job]) =>
    job.then(() => { delete data.errors[name]; }, (error) => { data.errors[name] = error.message; })));
  data.from = start;
}

/** Make sure rows reach back to `day`, plus the eight weeks the summaries read. */
export async function ensureRows(day) {
  const need = addDays(day, -70);
  while (daysBetween(data.from, need) < 0 && daysBetween(data.earliest, data.from) > 0) await loadYear(addDays(data.from, -1));
}

const readyJobs = new Map(); // day -> promise, so two views never ask twice

/** Readiness bundles for `days`, skipping those already here. */
export function ensureReady(days) {
  const wanted = days.filter((d) => !data.ready.has(d) && !readyJobs.has(d) && d >= data.earliest && d <= data.latest);
  for (let i = wanted.length; i > 0;) {
    const end = wanted[i - 1];
    let start = i - 1;
    while (start > 0 && daysBetween(wanted[start - 1], end) < READY_CHUNK) start -= 1;
    const chunk = wanted.slice(start, i);
    const count = daysBetween(chunk[0], end) + 1;
    const job = api("dashboard/readiness_history", { end_date: end, days: count, inputs: true }).then((r) => {
      for (const row of r.rows) data.ready.set(row.date, row.inputs);
      readLimits(r.rows.at(-1).inputs);
      delete data.errors.ready;
    }, (error) => { data.errors.ready = error.message; })
      .finally(() => chunk.forEach((d) => readyJobs.delete(d)));
    chunk.forEach((d) => readyJobs.set(d, job));
    i = start;
  }
  return Promise.all(days.map((d) => readyJobs.get(d)));
}

function readLimits(bundle) {
  for (const check of bundle.verdict.checks) {
    const stated = check.name in limits && check.rule.match(/\d+(\.\d+)?/);
    if (stated) limits[check.name] = Number(stated[0]);
  }
}

export async function boot() {
  data.health = await api("health");
  data.latest = data.health.latest_date;
  data.earliest = data.health.earliest_date ?? data.latest;
  if (!data.latest) return;
  // Ask for the readiness on screen first; the year of rows follows it down the wire.
  const ready = ensureReady(daysEnding(data.latest, 28));
  await Promise.all([loadYear(data.latest), ready]);
}

// ------------------------------------------------------------- reading rows

export const rowsOf = (map) => [...map.values()];
export const allSessions = () => [...data.sessions.values()].flat().sort((a, b) => a.start_time.localeCompare(b.start_time));
export const allSleep = () => rowsOf(data.sleep).sort((a, b) => a.date.localeCompare(b.date));
export const allHrv = () => rowsOf(data.hrv).sort((a, b) => a.date.localeCompare(b.date));
export const allDaily = () => rowsOf(data.daily).sort((a, b) => a.date.localeCompare(b.date));
export const allJournal = () => [...data.journal.values()].flat()
  .sort((a, b) => a.date.localeCompare(b.date) || a.logged_at.localeCompare(b.logged_at));
export const checkOf = (bundle, name) => bundle?.verdict.checks.find((c) => c.name === name);

/** The effort logged for a session, whichever of its parts it was pinned to. */
export function effortFor(session) {
  const parts = new Set(session.parts ?? [session.activity_id]);
  return (data.journal.get(session.start_time.slice(0, 10)) ?? [])
    .filter((e) => e.kind === "rpe" && parts.has(e.activity_id)).at(-1) ?? null;
}

/** For each source, how many of `days` it covers. */
export function coverage(days) {
  const nights = days.map((d) => data.sleep.get(d));
  return {
    days: days.length,
    daily: days.filter((d) => data.daily.has(d)).length,
    sleep: nights.filter((n) => n?.total_min).length,
    flagged: nights.filter((n) => n && !n.trustworthy).length,
    hrv: days.filter((d) => data.hrv.get(d)?.last_night_avg != null).length,
    resting: days.filter((d) => data.daily.get(d)?.resting_hr != null).length,
  };
}
