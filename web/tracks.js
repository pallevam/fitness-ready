// What can be loaded into the timeline. Each track is one measure: how it reads on
// a day, how it draws over time, and where the number comes from.

import { absent, diamond, domain, hatch, label, linePath, n1, offScale, rect, reference, rule, scale, ticks } from "./charts.js";
import { allSessions, allSleep, checkOf, coverage, data, effortFor, limits, source, vendor } from "./data.js";
import {
  activityName, addDays, clock, dateBrief, dateShort, daysBetween, esc, hm, listJoin, plural, signed, thousands, today, upper,
} from "./format.js";
import * as insights from "./insights.js";
import { contextDays } from "./view.js";

const FLAGGED = { OFF_WRIST: "the watch was off your wrist", MANUAL: "it was entered or edited by hand" };
export const flagReason = (code) => FLAGGED[code] ?? `flagged ${code ?? "without a reason"}`;
export const NO_BASELINE = {
  garmin: "Garmin needs about three weeks of consecutive nights before it reports a baseline. Until then readiness treats this check as missing, not failed.",
  samsung: "Samsung's export carries no baseline band, so readiness treats this check as missing, not failed, and rests on the other three.",
};

export const KINDS = {
  rpe: { label: "Effort", max: 10, min: 1, ends: ["very easy", "maximal"] },
  soreness: { label: "Soreness", max: 10, min: 0, ends: ["none", "worst"] },
  energy: { label: "Energy", max: 10, min: 1, ends: ["exhausted", "excellent"] },
  stress: { label: "Stress", max: 10, min: 0, ends: ["none", "extreme"] },
  alcohol: { label: "Alcohol", unit: ["drink", "drinks"], max: 30 },
  caffeine: { label: "Caffeine", unit: ["cup", "cups"], max: 20 },
  illness: { label: "Illness" },
  injury: { label: "Injury", needsNote: true },
  note: { label: "Note", needsNote: true },
};
export const entryAmount = (e) => {
  const kind = KINDS[e.kind] ?? KINDS.note;
  if (e.value == null) return "";
  return kind.unit ? `${e.value} ${kind.unit[e.value === 1 ? 0 : 1]}` : kind.max ? `${e.value}/${kind.max}` : `${e.value}`;
};
export const entryLabel = (e) => `${(KINDS[e.kind] ?? KINDS.note).label}${e.value != null ? ` ${entryAmount(e)}` : ""}`;

const bundle = (day) => data.ready.get(day);
const result = (day, name) => checkOf(bundle(day), name)?.result ?? "missing";
const signalsOn = (day, check) => (bundle(day) ? insights.competingSignals(bundle(day)).filter((s) => s.check === check) : []);
const failedToLoad = (name) => data.errors[name] && `Couldn't load this: ${esc(data.errors[name])}`;
const windowCover = () => coverage(contextDays().filter((d) => d <= data.latest));

const MEASURED = "Measured on the wrist";
const ESTIMATE = () => `${vendor()} estimate`;
const DERIVED = "Worked out here from the watch's readings";

// ------------------------------------------------------------------- sleep

// Deepest first. The database keeps a night's totals, not the order they came in.
export const STAGES = [
  ["deep_min", "Deep", "s-deep"], ["rem_min", "REM", "s-rem"], ["light_min", "Light", "s-light"], ["awake_min", "Awake", "s-awake"],
];

/** A bar for one night: filled passed its check, open failed it, hatched isn't trusted. */
function nightBar(g, i, y0, y1, night, day, pattern) {
  const left = g.x(i) - g.bar / 2;
  if (!night.trustworthy) return rect(left, Math.min(y0, y1 - 8), g.bar, Math.max(8, y1 - y0), `fill="${pattern.fill}" class="edge-flagged"`);
  if (result(day, "sleep") !== "fail") return rect(left, y0, g.bar, y1 - y0, 'class="sleep"');
  return rect(left, y0, g.bar, y1 - y0, 'class="sleep-open"') + rect(left, y0, g.bar, 2, 'class="sleep"');
}

const sleepSub = (night) => (!night ? "No night recorded"
  : !night.trustworthy ? `Flagged: ${esc(flagReason(night.validation))}` : `${hm(night.total_min)} asleep`);

export const sleep = {
  id: "sleep", name: "Sleep", height: 72,
  read(day) {
    const night = data.sleep.get(day);
    const score = night?.trustworthy ? night.sleep_score : null;
    const r = result(day, "sleep");
    return {
      value: score, unit: "/100", status: [r],
      ref: score != null ? reference({ min: 0, max: 100, ok: [limits.sleep, 100], at: score, result: r, marks: [limits.sleep] }) : "",
      sub: failedToLoad("sleep") || sleepSub(night),
    };
  },
  draw(g) {
    const rows = g.days.map((d) => data.sleep.get(d));
    const top = Math.max(540, ...rows.map((r) => r?.total_min ?? 0));
    const floor = g.h - 7;
    const y = scale(0, top, floor, 4);
    const pattern = hatch();
    return pattern.defs + rule(0, g.w, floor, "floor")
      + rows.map((r, i) => (r ? nightBar(g, i, y(r.total_min ?? 0), floor, r, g.days[i], pattern) : g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot))).join("")
      + rule(0, g.w, y(420), "mark-line") + label(g.w + 6, y(420) + 4, "7h");
  },
  cell(day) {
    const n = data.sleep.get(day);
    return n ? (n.trustworthy ? `${hm(n.total_min)}, score ${n.sleep_score ?? "none"}` : "Flagged") : "–";
  },
  about(day) {
    const c = windowCover();
    return {
      text: `The check passes when the night is trusted and scores ${limits.sleep} or more. Bars show time asleep: filled nights passed, open ones failed, hatched ones were flagged by the watch. The line is 7 hours, the least recommended for adults (Watson et al., 2015); it isn't part of the check.`,
      source: `${ESTIMATE()}, from movement and heart rate`,
      basis: `${c.sleep} of ${c.days} nights recorded${c.flagged ? `, ${c.flagged} flagged` : ""}`,
      page: "sleep", ask: `How did I sleep on the night into ${dateShort(day)}?`,
    };
  },
};

// --------------------------------------------------------------------- hrv

const POSITION = { within: "Within", below: "Below", above: "Above" };
const outside = (r) => r?.last_night_avg != null && r.baseline_low != null
  && (r.last_night_avg < r.baseline_low || r.last_night_avg > r.baseline_high);

function hrvTrack(g, { mean = false, axis = false } = {}) {
  const rows = g.days.map((d) => data.hrv.get(d));
  const values = rows.map((r) => r?.last_night_avg).filter((v) => v != null);
  if (!values.length) return label(0, g.h / 2, "No HRV in this window", { cls: "empty" });
  const floor = g.h - 7;
  const bounds = domain(values, { floor: 5, include: rows.flatMap((r) => [r?.baseline_low, r?.baseline_high]) });
  const [lo, hi] = [bounds[0] - 3, bounds[1] + 3];
  const y = scale(lo, hi, floor, 5);
  const fits = (v) => v != null && v >= lo && v <= hi;
  // The band follows the baseline night by night, stepping where it moves.
  let band = "", run = [];
  const flush = () => {
    if (run.length) {
      const edge = (key) => run.flatMap(([i, r]) => [`${n1(g.slot * i)},${n1(y(r[key]))}`, `${n1(g.slot * (i + 1))},${n1(y(r[key]))}`]);
      band += `<polygon class="band" points="${[...edge("baseline_high"), ...edge("baseline_low").reverse()].join(" ")}"/>`;
    }
    run = [];
  };
  let held = null; // carried over a missed night, as the readiness tool does
  rows.forEach((r, i) => {
    if (r?.baseline_low != null) held = r;
    if (held && g.days[i] <= data.latest) run.push([i, held]); else flush();
  });
  flush();
  const at = rows.map((r, i) => (fits(r?.last_night_avg) ? [g.x(i), y(r.last_night_avg)] : null));
  const dots = rows.map((r, i) => {
    if (r?.last_night_avg != null && !at[i]) return offScale(g.x(i), r.last_night_avg, { lo, hi, top: 3, floor, w: g.w });
    if (!at[i]) return g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot);
    if (outside(r)) return `<path class="out" d="${diamond(at[i][0], at[i][1], Math.min(4.5, Math.max(3, g.slot / 2)))}"/>`;
    // A lone night between two gaps has no line to sit on.
    const lone = !at[i - 1] && !at[i + 1];
    return lone || g.slot > 60 ? `<circle class="dot" cx="${n1(at[i][0])}" cy="${n1(at[i][1])}" r="2.5"/>` : "";
  }).join("");
  const last = held;
  const marks = axis
    ? ticks(lo, hi, 4).map((v) => rule(0, g.w, y(v), "grid") + label(g.w + 6, y(v) + 4, v)).join("")
    : last ? label(g.w + 6, y(last.baseline_high) + 8, last.baseline_high) + label(g.w + 6, y(last.baseline_low) + 1, last.baseline_low) : "";
  return band + marks
    + (mean ? `<path class="mean" d="${linePath(rows.map((r, i) => (r?.weekly_avg != null ? [g.x(i), y(r.weekly_avg)] : null)))}"/>` : "")
    + `<path class="line" d="${linePath(at)}"/>${dots}`;
}

function hrvRead(day) {
  const r = bundle(day)?.hrv ?? {};
  const { last_night_avg: ms, baseline_low: low, baseline_high: high } = r;
  const res = result(day, "hrv");
  const [signal] = signalsOn(day, "hrv");
  return {
    value: ms, unit: "ms", status: [res],
    ref: ms != null && low != null
      ? reference({ min: Math.min(low - 15, ms - 3), max: Math.max(high + 15, ms + 3), ok: [low, high], at: ms, result: res, marks: [low, high] }) : "",
    sub: failedToLoad("hrv") || (ms == null ? "No overnight reading" : low == null ? "No baseline to judge it by" : `${POSITION[r.vs_baseline]} baseline`),
    alert: signal?.kind === "above_not_below" ? "High, not low; either side fails"
      : signal?.kind === "week_below_band" ? `7-day mean is ${signal.mean}, under the band` : "",
  };
}

export const hrv = {
  id: "hrv", name: "HRV", height: 72,
  read: hrvRead,
  draw: (g) => hrvTrack(g),
  cell(day) {
    const r = data.hrv.get(day);
    return r?.last_night_avg != null ? `${r.last_night_avg} ms${outside(r) ? `, ${r.last_night_avg < r.baseline_low ? "below" : "above"}` : ""}` : "–";
  },
  about(day) {
    const c = windowCover();
    const low = data.hrv.get(day)?.baseline_low ?? bundle(day)?.hrv.baseline_low;
    return {
      text: `The average overnight heart rate variability. The check passes inside the shaded band, which is ${vendor()}'s baseline for you. Diamonds are nights outside it.${low == null ? ` ${NO_BASELINE[source()] ?? NO_BASELINE.garmin}` : ""}`,
      source: `${MEASURED}; the band is a ${ESTIMATE()}`, basis: `${c.hrv} of ${c.days} nights recorded`,
      page: "heart", ask: `Explain my HRV reading for ${dateShort(day)}.`,
    };
  },
};

// -------------------------------------------------------------- resting hr

export const resting = {
  id: "resting_hr", name: "Resting HR", height: 72,
  read(day) {
    const { today: bpm, mean_30d: mean, delta } = bundle(day)?.resting_hr ?? {};
    const r = result(day, "resting_hr");
    const lo = Math.min(-6, (delta ?? 0) - 1);
    return {
      value: bpm, unit: "bpm", status: [r],
      ref: delta != null ? reference({ min: lo, max: Math.max(9, delta + 1), ok: [lo, limits.resting_hr], at: delta, result: r, marks: [0, limits.resting_hr], sign: true }) : "",
      sub: failedToLoad("daily") || (bpm == null ? "No reading" : delta == null ? "No 30-day mean yet" : `${signed(delta)} on a mean of ${mean}`),
    };
  },
  draw(g) {
    const floor = g.h - 7;
    const deltas = g.days.map((d) => bundle(d)?.resting_hr.delta ?? null);
    const present = deltas.filter((v) => v != null);
    if (!present.length) return label(0, g.h / 2, data.errors.ready ? "Couldn't load this" : "No resting heart rate in this window", { cls: "empty" });
    const [lo, hi] = domain(present, { floor: 2.5, include: [-5, limits.resting_hr + 3] });
    const y = scale(lo, hi, floor, 5);
    const width = Math.min(g.bar, 6);
    return deltas.map((v, i) => {
      if (g.days[i] > data.latest) return "";
      if (v == null) return absent(g.x(i), floor, g.slot);
      const shown = Math.min(hi, Math.max(lo, v));
      const [a, b] = [y(Math.max(shown, 0)) + (v > hi ? 8 : 0), y(Math.min(shown, 0))];
      return rect(g.x(i) - width / 2, b - a < 1.5 ? y(0) - 1 : a, width, Math.max(1.5, b - a), `class="${v > limits.resting_hr ? "over" : "stem"}"`)
        + offScale(g.x(i), v, { lo, hi, top: 2, floor, w: g.w, text: signed(Math.round(v)) });
    }).join("") + rule(0, g.w, y(0), "zero") + rule(0, g.w, y(limits.resting_hr), "limit")
      + label(g.w + 6, y(0) + 4, "0") + label(g.w + 6, y(limits.resting_hr) + 4, `+${limits.resting_hr}`);
  },
  cell: (day) => { const r = bundle(day)?.resting_hr; return r?.today != null ? `${r.today} bpm${r.delta != null ? `, ${signed(r.delta)}` : ""}` : "–"; },
  about(day) {
    const c = windowCover();
    const gap = bundle(day)?.data_gaps.find((g) => g.startsWith("resting HR baseline"));
    return {
      text: `Each day against the mean of the 30 days before it. The check passes up to ${signed(limits.resting_hr)} bpm. A watch worn only in the daytime reads about 10 bpm high, so check the nights were recorded before reading a jump.`,
      source: `${MEASURED}; the mean is worked out here`,
      basis: `${c.resting} of ${c.days} days recorded${gap ? `. ${upper(gap.replace("resting HR baseline", "Mean"))}` : ""}`,
      page: "heart", ask: `Explain my resting heart rate on ${dateShort(day)}.`,
    };
  },
};

// ---------------------------------------------------------------- recovery

const recoveryOf = (day) => bundle(day)?.last_hard_session ?? null;

export const recovery = {
  id: "recovery", name: "Recovery", height: 60,
  read(day) {
    const b = bundle(day);
    const hard = recoveryOf(day);
    const r = result(day, "recovery");
    const left = hard?.recovery_remaining_hours ?? 0;
    return {
      value: b ? left : null, unit: "h left", status: [r],
      ref: b ? reference({ min: 0, max: Math.max(24, hard?.recovery_time_hours ?? 0), at: left, result: r, fill: left > 0, marks: [0] }) : "",
      sub: !b ? failedToLoad("ready") || "" : hard ? `${esc(activityName(hard.type))}, ${hard.hours_ago < 48 ? `${Math.round(hard.hours_ago)} h` : plural(Math.round(hard.hours_ago / 24), "day")} before` : "No hard session on record",
      alert: signalsOn(day, "recovery").length ? "On an assumed 24 h" : "",
    };
  },
  draw(g) {
    const floor = g.h - 7;
    const rows = g.days.map(recoveryOf);
    const top = Math.max(48, ...rows.map((r) => r?.recovery_remaining_hours ?? 0));
    const y = scale(0, top, floor, 4);
    return rule(0, g.w, y(24), "grid") + label(g.w + 6, y(24) + 4, "24h") + rule(0, g.w, floor, "floor")
      + rows.map((r, i) => (r?.recovery_remaining_hours
        ? rect(g.x(i) - g.bar / 2, y(r.recovery_remaining_hours), g.bar, floor - y(r.recovery_remaining_hours), `class="${r.recovery_basis === "assumed" ? "quiet-open" : "quiet"}"`) : "")).join("");
  },
  cell: (day) => (bundle(day) ? `${recoveryOf(day)?.recovery_remaining_hours ?? 0} h` : "–"),
  about(day) {
    const hard = recoveryOf(day);
    return {
      text: `Hours of recovery left from the last hard session, counted to the end of each day (to now, for today). The check passes at zero.${hard ? ` On ${dateShort(day)} it counts from ${activityName(hard.type).toLowerCase()} on ${dateShort(hard.start_time)}.` : ""}`,
      source: hard?.recovery_basis === "assumed" ? "Assumed: 24 h after any hard session, because the watch gave no figure" : ESTIMATE(),
      page: "training", ask: `How is my recovery between hard sessions, as of ${dateShort(day)}?`,
    };
  },
};

// ---------------------------------------------------------------- training

export const sessionsOn = (day) => data.sessions.get(day) ?? [];
const minutesOn = (day) => sessionsOn(day).reduce((sum, s) => sum + s.duration_min, 0);

function trainingTrack(g) {
  const floor = g.h - 7;
  const top = Math.max(90, ...g.days.map(minutesOn));
  const y = scale(0, top, floor, 5);
  const step = top > 240 ? 120 : 60;
  const hours = Array.from({ length: Math.floor(top / step) }, (_, i) => (i + 1) * step).slice(0, 3);
  return hours.map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + 4, `${t / 60}h`)).join("") + rule(0, g.w, floor, "floor")
    + g.days.map((d, i) => {
      if (d > data.latest) return "";
      // No daily row and no session: the watch wasn't synced, so a rest day isn't known.
      if (!sessionsOn(d).length) return data.daily.has(d) ? "" : absent(g.x(i), floor, g.slot);
      let base = floor;
      return sessionsOn(d).slice().sort((a, b) => Number(b.hard_session) - Number(a.hard_session)).map((s) => {
        const height = floor - y(s.duration_min);
        base -= height;
        return rect(g.x(i) - g.bar / 2, base, g.bar, Math.max(1, height - 1.5), `class="${s.hard_session ? "hard" : "easy"}"`);
      }).join("");
    }).join("");
}

function trainingRead(day) {
  const list = sessionsOn(day);
  const names = list.map((s) => `${esc(activityName(s.type))}${s.hard_session ? " <em>hard</em>" : ""}`);
  const over = day < today(); // a day still running isn't a rest day yet
  return {
    value: list.length ? hm(minutesOn(day)) : data.daily.has(day) && over ? "Rest" : null,
    sub: failedToLoad("sessions") || (list.length ? names.join(", ") : !data.daily.has(day) ? "Not synced" : over ? "No session recorded" : "No session yet"),
    alert: "",
  };
}

export const training = {
  id: "training", name: "Training", height: 72, kind: "second",
  read: trainingRead,
  draw: trainingTrack,
  cell: (day) => (sessionsOn(day).length ? `${hm(minutesOn(day))}${sessionsOn(day).some((s) => s.hard_session) ? ", hard" : ""}` : data.daily.has(day) ? "Rest" : "–"),
  about: (day) => ({
    text: "Time in each day's sessions. Dark is hard, light is easy. Hard means a training effect of 3 or more, 24 h or more of recovery, 20 minutes at or above heart-rate zone 4, or a strength session over 50 minutes averaging 115 bpm.",
    source: `${MEASURED}; hard or easy is worked out here`, page: "training",
    ask: `How did my training in the seven days to ${dateShort(day)} compare with the seven before?`,
  }),
};

/** A length with its figure in the middle, as on an engineering drawing. */
function dimension(x0, x1, y, text, cls = "") {
  const room = x1 - x0;
  const size = text.length * 7.2 + 10;
  const fits = room > size + 10;
  const mid = (x0 + x1) / 2;
  return `<path class="dim ${cls}" d="M${n1(x0)} ${y - 4}v8M${n1(x1)} ${y - 4}v8M${n1(x0)} ${y}H${n1(fits ? mid - size / 2 : x1)}${fits ? `M${n1(mid + size / 2)} ${y}H${n1(x1)}` : ""}"/>${
    fits ? label(mid, y + 4, text, { cls: `dim-text ${cls}`, anchor: "middle" }) : ""}`;
}

export const spans = {
  id: "spans", name: "Seven days", height: 44, kind: "second",
  read(day) {
    const load = insights.weeklyLoad(allSessions(), [...data.daily.values()], day);
    const week = insights.weekAgainstUsual(load);
    return { html: `<p class="r-wide">${week ? `<b>${signedHm0(week.now - week.usual)}</b> on your usual week` : "Not enough earlier weeks to compare"}<span>to ${dateShort(day)}</span></p>` };
  },
  draw(g) {
    const pinned = g.days.includes(g.selected()) ? g.selected() : g.days.at(-1);
    const last = g.days.indexOf(pinned) + 1;
    const load = insights.sevenDaySpans(allSessions(), [...data.daily.values()], pinned, last);
    const y = g.h / 2 + 2;
    return load.map((k, i) => {
      const from = last - (load.length - i) * 7;
      const total = k.hard + k.easy;
      const text = !k.known ? "–" : g.slot * 7 > 64 ? hm(total) : `${n1(total / 60)}h`;
      return dimension(g.slot * from + 2, g.slot * (from + 7) - 2, y, text, i === load.length - 1 ? "now" : "");
    }).join("");
  },
  about: (day) => ({
    text: `Time trained in each seven days, counted back from ${dateShort(day)}. The usual week is the median of the seven-day spans before it, up to seven of them. Weeks the watch wasn't synced are left out, not counted as zero.`,
    source: DERIVED, ask: `Compare my training in the seven days to ${dateShort(day)} with the seven days before.`,
  }),
};
const signedHm0 = (m) => `${m >= 0 ? "+" : "−"}${hm(Math.abs(m))}`;

export const hardSpacing = {
  id: "hard", name: "Between hard days", height: 44, kind: "second",
  read(day) {
    const s = insights.hardSpacing(allSessions().filter((x) => { const n = daysBetween(x.start_time.slice(0, 10), day); return n >= 0 && n < 56; }), day);
    if (!s) return { html: '<p class="r-wide">No hard session in eight weeks</p>' };
    const range = s.shortest == null ? "" : s.shortest === s.longest ? `every ${s.shortest} days` : `${s.shortest} to ${s.longest} days apart`;
    return { html: `<p class="r-wide"><b>${s.sinceLast === 0 ? "Hard today" : plural(s.sinceLast, "day")}</b>${s.sinceLast === 0 ? "" : " since the last"}<span>${range}${s.backToBack ? `, back to back ${s.backToBack === 1 ? "once" : `${s.backToBack} times`}` : ""}</span></p>` };
  },
  draw(g) {
    const y = g.h / 2 + 2;
    const all = insights.hardDays(allSessions());
    const inside = all.filter((d) => d >= g.days[0] && d <= g.days.at(-1));
    const before = all.filter((d) => d < g.days[0]).at(-1);
    const at = (d) => g.x(daysBetween(g.days[0], d));
    let out = "";
    inside.forEach((d, i) => {
      const previous = i ? inside[i - 1] : before;
      if (previous) out += dimension(i ? at(previous) + 5 : 0, at(d) - 5, y, `${daysBetween(previous, d)}d`);
      out += `<path class="hard-mark" d="M${n1(at(d))} ${y - 8}v16"/>`;
    });
    return out || label(0, y + 4, "No hard session in this window", { cls: "empty" });
  },
  cell: (day) => (sessionsOn(day).some((s) => s.hard_session) ? "Hard" : ""),
  about: () => ({ text: "Days from one hard session to the next. Two on the same day count once. The figures beside the name cover eight weeks.", source: DERIVED }),
};

// ----------------------------------------------------------------- journal

export const journal = {
  id: "journal", name: "Journal", height: 44, kind: "second",
  read(day) {
    const entries = data.journal.get(day) ?? [];
    const text = entries.length
      ? `${entries.slice(0, 3).map((e) => `<b>${entryLabel(e)}</b>`).join(", ")}${entries.length > 3 ? ` and ${entries.length - 3} more` : ""}${entries.find((e) => e.note) ? `<span>${esc(entries.find((e) => e.note).note)}</span>` : ""}`
      : `${failedToLoad("journal") || "Nothing logged"}`;
    return { html: `<p class="r-wide journal-read">${text}</p>${this.log === false ? "" : `<button class="text" type="button" data-log="${day}">Log</button>`}` };
  },
  draw(g) {
    const y = g.h / 2 + 2;
    return g.days.map((d, i) => (data.journal.get(d) ?? []).slice(0, 3).map((e, n, list) =>
      `<circle class="event ${KINDS[e.kind]?.max ? "" : "open"}" cx="${n1(g.x(i))}" cy="${n1(y + (n - (list.length - 1) / 2) * 9)}" r="3"/>`).join("")).join("");
  },
  cell: (day) => (data.journal.get(day) ?? []).map((e) => esc(entryLabel(e))).join(", ") || "–",
};

// ------------------------------------------------- tracks for the other pages

function nightsTiming(g) {
  const nights = g.days.map((d) => data.sleep.get(d));
  const usable = (n) => n?.total_min && n.sleep_start && n.sleep_end;
  const at = nights.map((n, i) => (usable(n) ? [insights.clockMinutes(n.sleep_start, g.days[i]), insights.clockMinutes(n.sleep_end, g.days[i])] : null));
  const known = at.filter(Boolean);
  if (!known.length) return label(0, g.h / 2, "No nights recorded in this window", { cls: "empty" });
  // Clock time runs down the track from the evening, so midnight is a line and not a seam.
  const lo = Math.floor((Math.min(600, ...known.map((k) => k[0])) - 20) / 60) * 60;
  const hi = Math.ceil((Math.max(1140, ...known.map((k) => k[1])) + 20) / 60) * 60;
  const y = scale(lo, hi, 6, g.h - 8);
  const every = hi - lo > 840 ? 180 : 120;
  const hours = [];
  for (let t = Math.ceil(lo / every) * every; t <= hi; t += every) hours.push(t);
  const usual = insights.sleepTiming(allSleep(), g.selected());
  const pattern = hatch();
  const zone = (a, b) => (usual ? `<rect class="band" x="0" y="${n1(y(a))}" width="${n1(g.w)}" height="${n1(Math.max(2, y(b) - y(a)))}"/>` : "");
  return pattern.defs + (usual ? zone(usual.from, usual.to) + zone(usual.wakeFrom, usual.wakeTo) : "")
    + hours.map((t) => rule(0, g.w, y(t), t === 720 ? "zero" : "grid") + label(g.w + 5, y(t) + 4, insights.clockText(t).slice(0, g.gut < 36 ? 2 : 5))).join("")
    + at.map((k, i) => {
      if (g.days[i] > data.latest) return "";
      if (!k) return absent(g.x(i), g.h - 8, g.slot);
      return nightBar(g, i, y(k[0]), y(k[1]), nights[i], g.days[i], pattern);
    }).join("");
}

export const timing = {
  id: "timing", name: "Times", height: 190,
  read(day) {
    const n = data.sleep.get(day);
    const usual = insights.sleepTiming(allSleep(), day);
    const has = n?.total_min && n.sleep_start;
    const at = insights.clockText;
    const shift = (stamp, ref) => {
      const diff = Math.round(insights.clockMinutes(stamp, day) - ref);
      return Math.abs(diff) < 5 ? "as usual" : `${hm(Math.abs(diff))} ${diff > 0 ? "later" : "earlier"}`;
    };
    return {
      html: `<dl class="pairs"><div><dt>Asleep</dt><dd>${has ? clock(n.sleep_start) : "–"}</dd><dd>${has && usual ? shift(n.sleep_start, usual.asleep) : ""}</dd></div>
        <div><dt>Awake</dt><dd>${has ? clock(n.sleep_end) : "–"}</dd><dd>${has && usual ? shift(n.sleep_end, usual.awake) : ""}</dd></div></dl>
        <p class="r-note">${usual ? `Usual ${at(usual.asleep)} to ${at(usual.awake)}<br>${plural(usual.nights, "trusted night")} of 28` : "Too few nights for a usual time"}</p>`,
    };
  },
  draw: nightsTiming,
  cell: (day) => { const n = data.sleep.get(day); return n?.total_min ? `${clock(n.sleep_start)} to ${clock(n.sleep_end)}` : "–"; },
  about: (day) => ({
    text: "Each bar runs from falling asleep to waking, on the clock. The shaded bands hold the middle half of your bedtimes and wake times over 28 nights. Filled nights passed the sleep check, open ones failed it, hatched ones were flagged.",
    source: ESTIMATE(), ask: `How regular has my sleep been in the four weeks to ${dateShort(day)}?`,
  }),
};

export const stageBar = (shares) => `<div class="stages" aria-hidden="true">${STAGES.map(([key, , cls]) => (shares[key] ? `<i class="${cls}" style="flex-grow:${shares[key]}"></i>` : "")).join("")}</div>`;

export const stages = {
  id: "stages", name: "Stages", height: 132,
  read(day) {
    const n = data.sleep.get(day);
    if (!n?.total_min || n.deep_min == null) return { html: '<p class="r-wide">No stages recorded</p>' };
    const total = STAGES.reduce((sum, [key]) => sum + (n[key] ?? 0), 0);
    return {
      html: `${stageBar(n)}<dl class="stage-list">${STAGES.map(([key, name, cls]) => `<div><dt><i class="${cls}"></i>${name}</dt><dd>${hm(n[key] ?? 0)}</dd><dd>${Math.round(((n[key] ?? 0) / total) * 100)}%</dd></div>`).join("")}</dl>${
        n.rem_min === 0 ? '<p class="alert">No REM at all is a staging fault, not a reading</p>' : ""}`,
    };
  },
  draw(g) {
    const rows = g.days.map((d) => data.sleep.get(d));
    const sum = (r) => STAGES.reduce((t, [key]) => t + (r?.[key] ?? 0), 0);
    const top = Math.max(540, ...rows.map(sum));
    const floor = g.h - 7;
    const y = scale(0, top, floor, 5);
    const pattern = hatch();
    return pattern.defs + [240, 480].map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + 4, `${t / 60}h`)).join("") + rule(0, g.w, floor, "floor")
      + rows.map((r, i) => {
        if (g.days[i] > data.latest) return "";
        if (!sum(r)) return absent(g.x(i), floor, g.slot);
        const left = g.x(i) - g.bar / 2;
        if (!r.trustworthy) return rect(left, y(sum(r)), g.bar, floor - y(sum(r)), `fill="${pattern.fill}" class="edge-flagged"`);
        let base = floor;
        return STAGES.map(([key, , cls]) => {
          const height = floor - y(r[key] ?? 0);
          base -= height;
          return height > 1.5 ? rect(left, base, g.bar, height - 1, `class="${cls}"`) : "";
        }).join("");
      }).join("");
  },
  cell: (day) => { const n = data.sleep.get(day); return n?.total_min ? STAGES.map(([key, name]) => `${name} ${hm(n[key] ?? 0)}`).join(", ") : "–"; },
  about: () => ({
    text: "How the night divided between stages. These are totals: the watch's data here doesn't say when each stage came, so no order is drawn.",
    source: `${ESTIMATE()}. Wrist staging is rough`, basis: `${windowCover().sleep} of ${windowCover().days} nights recorded`,
  }),
};

export const score = {
  id: "score", name: "Sleep score", height: 64,
  read(day) { const r = sleep.read(day); return { ...r, sub: r.value == null ? r.sub : `Passes at ${limits.sleep}` }; },
  draw(g) {
    const floor = g.h - 7;
    const y = scale(30, 100, floor, 5);
    const rows = g.days.map((d) => { const n = data.sleep.get(d); return n?.trustworthy ? n.sleep_score : null; });
    return rule(0, g.w, y(limits.sleep), "mark-line") + label(g.w + 6, y(limits.sleep) + 4, limits.sleep)
      + `<path class="line" d="${linePath(rows.map((v, i) => (v != null ? [g.x(i), y(Math.max(30, v))] : null)))}"/>`
      + rows.map((v, i) => (v == null ? (g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot))
        : v < limits.sleep ? `<circle class="dot-open" cx="${n1(g.x(i))}" cy="${n1(y(Math.max(30, v)))}" r="${g.slot < 9 ? 2 : 3}"/>` : `<circle class="dot" cx="${n1(g.x(i))}" cy="${n1(y(v))}" r="${g.slot < 9 ? 2 : 3}"/>`)).join("");
  },
  cell: (day) => data.sleep.get(day)?.sleep_score ?? "–",
  about: sleep.about,
};

/** A plain measured series: a line that breaks at gaps. */
function series({ id, name, unit, get, digits = 0, height = 56, text, from, pad = 1, trusted = null, kind = "second" }) {
  const show = (v) => (unit === "" ? thousands(v) : digits ? v.toFixed(digits) : thousands(v));
  const usable = (day) => (trusted && !trusted(day) ? null : get(day) ?? null);
  return {
    id, name, height, kind,
    read(day) {
      const v = usable(day);
      const past = contextDays().map(usable).filter((x) => x != null);
      return { value: v == null ? null : show(v), unit, sub: v == null ? "No reading" : past.length > 6 ? `${show(insights.quantile(past, 0.5))} median of ${past.length} days` : "" };
    },
    draw(g) {
      const values = g.days.map(usable);
      const present = values.filter((v) => v != null);
      const floor = g.h - 7;
      if (!present.length) return label(0, g.h / 2, "Nothing recorded in this window", { cls: "empty" });
      const [lo, hi] = [Math.min(...present) - pad, Math.max(...present) + pad];
      const y = scale(lo, hi, floor, 6);
      return ticks(lo, hi, 2).map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + 4, t)).join("")
        + `<path class="line soft" d="${linePath(values.map((v, i) => (v != null ? [g.x(i), y(v)] : null)))}"/>`
        + values.map((v, i) => (v != null ? (values[i - 1] == null && values[i + 1] == null ? `<circle class="dot" cx="${n1(g.x(i))}" cy="${n1(y(v))}" r="2.5"/>` : "") : g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot))).join("");
    },
    cell: (day) => { const v = usable(day); return v == null ? "–" : `${show(v)}${unit ? ` ${unit}` : ""}`; },
    about: () => ({ text, source: from() }),
  };
}

/** A quantity counted over the day: bars from zero. */
function amount({ id, name, unit, get, height = 56, text, from, tick }) {
  return {
    id, name, height, kind: "second",
    read(day) {
      const v = get(day);
      const past = contextDays().map(get).filter((x) => x != null);
      return { value: v == null ? null : thousands(v), unit, sub: v == null ? "No reading" : past.length > 6 ? `${thousands(insights.quantile(past, 0.5))} median of ${past.length} days` : "" };
    },
    draw(g) {
      const values = g.days.map(get);
      const present = values.filter((v) => v != null);
      const floor = g.h - 7;
      if (!present.length) return label(0, g.h / 2, "Nothing recorded in this window", { cls: "empty" });
      const y = scale(0, Math.max(tick, ...present), floor, 5);
      return rule(0, g.w, y(tick), "grid") + label(g.w + 6, y(tick) + 4, tick >= 1000 ? `${tick / 1000}k` : tick) + rule(0, g.w, floor, "floor")
        + values.map((v, i) => (v != null ? rect(g.x(i) - g.bar / 2, y(v), g.bar, floor - y(v), 'class="quiet"') : g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot))).join("");
    },
    cell: (day) => { const v = get(day); return v == null ? "–" : `${thousands(v)}${unit ? ` ${unit}` : ""}`; },
    about: () => ({ text, source: from() }),
  };
}

const daily = (key) => (day) => data.daily.get(day)?.[key] ?? null;
const nightly = (key) => (day) => data.sleep.get(day)?.[key] ?? null;
const trustedNight = (day) => data.sleep.get(day)?.trustworthy;

export const oxygen = series({
  id: "spo2", name: "Blood oxygen", unit: "%", digits: 1, get: nightly("avg_spo2"), trusted: trustedNight,
  text: "The night's average. Wrist readings run a few points either way, so follow the line, not one night.", from: () => MEASURED,
});
export const breathing = series({
  id: "breathing", name: "Breathing", unit: "/min", digits: 1, get: nightly("avg_respiration"), trusted: trustedNight,
  text: "Breaths a minute, averaged over the night.", from: () => `${MEASURED}, from the pulse`,
});
export const stressLevel = series({
  id: "stress", name: "Stress", unit: "/100", get: daily("avg_stress"), pad: 3,
  text: "The day's average on the watch's 0 to 100 scale. It's worked out from heart rate variability, so it isn't independent of HRV.", from: ESTIMATE,
});
export const steps = amount({ id: "steps", name: "Steps", unit: "", get: daily("steps"), tick: 5000, text: "Steps counted over the day.", from: () => MEASURED });
export const intensity = amount({ id: "intensity", name: "Intensity", unit: "min", get: daily("intensity_minutes"), tick: 60, text: "Minutes the watch counted as moderate or vigorous.", from: ESTIMATE });
export const calories = amount({ id: "calories", name: "Active calories", unit: "kcal", get: daily("active_calories"), tick: 500, text: "Energy used by moving, not counting what the body burns at rest.", from: ESTIMATE });

export const battery = {
  id: "battery", name: "Body Battery", height: 64, kind: "second",
  read(day) {
    const { body_battery_high: hi, body_battery_low: lo } = data.daily.get(day) ?? {};
    return { value: hi != null ? `${lo ?? 0}<small>to</small>${hi}` : null, sub: hi != null ? "Lowest and highest of the day" : "No reading" };
  },
  draw(g) {
    const floor = g.h - 7;
    const y = scale(0, 100, floor, 5);
    return [50, 100].map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + (t === 100 ? 8 : 4), t)).join("") + g.days.map((d, i) => {
      const r = data.daily.get(d);
      if (r?.body_battery_high == null) return d > data.latest ? "" : absent(g.x(i), floor, g.slot);
      return rect(g.x(i) - g.bar / 2, y(r.body_battery_high), g.bar, y(r.body_battery_low ?? 0) - y(r.body_battery_high), 'class="quiet"');
    }).join("");
  },
  cell: (day) => { const r = data.daily.get(day); return r?.body_battery_high != null ? `${r.body_battery_low ?? 0} to ${r.body_battery_high}` : "–"; },
  about: () => ({ text: "Each bar runs from the day's lowest to its highest, on the watch's 0 to 100 scale. Readiness doesn't use it.", source: ESTIMATE() }),
};

export const hrvFull = { ...hrv, height: 140, draw: (g) => hrvTrack(g, { mean: true, axis: true }) };

export const restingFull = {
  ...resting, height: 124,
  draw(g) {
    const floor = g.h - 7;
    const rows = g.days.map((d) => data.daily.get(d)?.resting_hr ?? null);
    const means = g.days.map((d) => bundle(d)?.resting_hr.mean_30d ?? null);
    if (!rows.some((v) => v != null)) return label(0, g.h / 2, "No resting heart rate in this window", { cls: "empty" });
    const bounds = domain(rows.filter((v) => v != null), { floor: 2.5, include: means.flatMap((m) => (m != null ? [m, m + limits.resting_hr] : [])) });
    const [lo, hi] = [bounds[0] - 2, bounds[1] + 2];
    const y = scale(lo, hi, floor, 6);
    const fits = (v) => v != null && v >= lo && v <= hi;
    const over = (i) => means[i] != null && rows[i] - means[i] > limits.resting_hr;
    return ticks(lo, hi, 4).map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + 4, t)).join("")
      + `<path class="mean" d="${linePath(means.map((m, i) => (m != null ? [g.x(i), y(m)] : null)))}"/>`
      + `<path class="limit" d="${linePath(means.map((m, i) => (m != null ? [g.x(i), y(m + limits.resting_hr)] : null)))}"/>`
      + `<path class="line" d="${linePath(rows.map((v, i) => (fits(v) ? [g.x(i), y(v)] : null)))}"/>`
      + rows.map((v, i) => (v == null ? (g.days[i] > data.latest ? "" : absent(g.x(i), floor, g.slot))
        : !fits(v) ? offScale(g.x(i), v, { lo, hi, top: 3, floor, w: g.w }) : over(i) ? `<path class="out" d="${diamond(g.x(i), y(v), Math.min(4.5, Math.max(3, g.slot / 2)))}"/>`
          : rows[i - 1] == null && rows[i + 1] == null ? `<circle class="dot" cx="${n1(g.x(i))}" cy="${n1(y(v))}" r="2.5"/>` : "")).join("");
  },
};

/** Readings the watch updates now and then: steps that hold until the next one. */
function occasional({ id, name, unit, key, digits, text }) {
  const latestAt = (day) => data[key].filter((r) => r.date <= day).at(-1);
  return {
    id, name, height: 64, kind: "second",
    read(day) {
      const r = latestAt(day);
      return { value: r ? r.value.toFixed(digits) : null, unit, sub: r ? `Read ${r.date === day ? "this day" : dateBrief(r.date)}` : "No reading" };
    },
    draw(g) {
      const inside = data[key].filter((r) => r.date >= g.days[0] && r.date <= g.days.at(-1));
      const before = latestAt(addDays(g.days[0], -1));
      const all = [...(before ? [before] : []), ...inside];
      if (!all.length) return label(0, g.h / 2, "No reading in this window", { cls: "empty" });
      const values = all.map((r) => r.value);
      const [lo, hi] = [Math.min(...values) - 0.8, Math.max(...values) + 0.8];
      const y = scale(lo, hi, g.h - 7, 6);
      const at = (d) => g.x(daysBetween(g.days[0], d));
      const last = Math.min(g.w, at(data.latest));
      const path = all.map((r, i) => `${i ? `H${n1(at(r.date))}V${n1(y(r.value))}` : `M${n1(Math.max(0, r.date < g.days[0] ? 0 : at(r.date)))} ${n1(y(r.value))}`}`).join("");
      return ticks(lo, hi, 2, [0.5, 1, 2, 5]).map((t) => rule(0, g.w, y(t), "grid") + label(g.w + 6, y(t) + 4, t)).join("")
        + `<path class="line soft" d="${path}H${n1(last)}"/>${inside.map((r) => `<circle class="dot" cx="${n1(at(r.date))}" cy="${n1(y(r.value))}" r="${g.slot < 9 ? 2 : 3}"/>`).join("")}`;
    },
    cell: (day) => { const r = data[key].find((x) => x.date === day); return r ? r.value.toFixed(digits) : "–"; },
    about: () => ({ text, source: ESTIMATE(), basis: `${plural(data[key].length, "reading")} in the last year` }),
  };
}
export const vo2 = occasional({ id: "vo2max", name: "VO2 max", unit: "", key: "vo2max", digits: 1, text: "An estimate from pace against heart rate, not a lab test. The watch updates it now and then, so the line holds until the next reading." });
export const fitnessAge = occasional({ id: "fitness_age", name: "Fitness age", unit: "", key: "fitness_age", digits: 0, text: "The watch's own comparison of your fitness with other ages." });

/** Leave out a track this watch never fills, such as Body Battery on a Samsung. */
export const filled = (rows) => rows.filter((row) => {
  const some = (map, key) => [...map.values()].some((r) => r[key] != null);
  const test = {
    spo2: () => some(data.sleep, "avg_spo2"), breathing: () => some(data.sleep, "avg_respiration"),
    battery: () => some(data.daily, "body_battery_high"), stress: () => some(data.daily, "avg_stress"),
    intensity: () => some(data.daily, "intensity_minutes"), calories: () => some(data.daily, "active_calories"),
    vo2max: () => data.vo2max.length > 0, fitness_age: () => data.fitness_age.length > 0,
  }[row.id];
  return !test || test();
});

export const sessionEffort = (s) => { const e = effortFor(s); return e ? `${e.value}/10` : ""; };
export const checkNames = { sleep: "sleep", hrv: "HRV", resting_hr: "resting heart rate", recovery: "recovery" };
export const namesOf = (list) => listJoin(list.map((n) => checkNames[n]));
