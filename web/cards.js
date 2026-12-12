// The page: seven sections in the order they are read. Readiness, training, heart,
// sleep, then the rest of the day, the usual week and the journal.
//
// Each is composed for what it holds, not poured into one template. What they share is
// a lead (a figure, and what it is measured against), sentences set beside the evidence
// they are about, and, on anything longer than a day, the same axis and cursor.

import { chart, domain, hatch, label, n1, rect, reference, rule, scale, status, verdictMark, CHECKS } from "./charts.js";
import { allDaily, allJournal, allSessions, allSleep, checkOf, data, effortFor, limits, post, reloadJournal } from "./data.js";
import {
  activityName, addDays, ago, clock, dateBrief, dateShort, daysEnding, esc, hm, hmBig, plural, signed, thousands, today, upper, weekdayOf,
  words,
} from "./format.js";
import * as insights from "./insights.js";
import { timeline } from "./timeline.js";
import * as track from "./tracks.js";
import { activeDay, refresh, view } from "./view.js";
import { DAY_READINGS, lastValues, notesList, say, SPOKEN, standing, stillCounting, verdictWords } from "./words.js";

const recent = (rows, days, key, back = 0) => insights.within(rows, view.selected, days, back, key);
const facts = (rows, cls = "") => `<dl class="facts ${cls}">${rows.filter(Boolean).map(([k, v, more]) => `<div><dt>${k}</dt><dd>${v}${more ? `<span>${more}</span>` : ""}</dd></div>`).join("")}</dl>`;
const empty = (text) => `<p class="none-yet">${text}</p>`;

const speak = (day) => {
  const v = data.ready.get(day)?.verdict;
  return v ? `${SPOKEN[v.colour]}${v.failed.length ? `, ${track.namesOf(v.failed)} failed` : ""}` : "No readiness loaded";
};
speak.column = "Readiness";
speak.cell = (day) => speak(day);

// The key names only the marks that are on the axis.
const VERDICT_KEY = '<span><svg width="10" height="20" aria-hidden="true"><rect width="10" height="4" class="k-pass"/><rect x=".6" y="6.6" width="8.8" height="2.8" class="k-fail"/><path d="M0 14h10" class="k-missing"/></svg>Sleep, HRV, resting HR, recovery: filled passed, open failed, dotted missing</span>';
const LOAD_KEY = '<span><i class="k-hard"></i>Hard</span><span><i class="k-easy"></i>Easy</span>';
const gapKey = (days) => {
  const seen = days.filter((d) => d <= data.latest);
  return `${seen.some((d) => !data.sleep.get(d)?.total_min || data.hrv.get(d)?.last_night_avg == null) ? '<span><i class="k-absent"></i>No reading</span>' : ""}${
    seen.some((d) => data.sleep.get(d) && !data.sleep.get(d).trustworthy) ? '<span><i class="k-hatch"></i>Flagged by the watch</span>' : ""}`;
};
const checksKey = (days) => VERDICT_KEY + gapKey(days);

// ---------------------------------------------------------------- sessions

let expanded = null; // activity_id of the open session

const LABELLED = [["te_label", "Main benefit"], ["aerobic_te_message", "Aerobic"], ["anaerobic_te_message", "Anaerobic"]];
function sessionDetail(s) {
  const effort = effortFor(s);
  const pace = s.type.includes("running") && s.distance_km > 0.2 ? s.duration_min / s.distance_km : null;
  const day = s.start_time.slice(0, 10);
  const measured = facts([
    ["Heart rate", s.avg_hr != null ? `${s.avg_hr} bpm` : "–", s.max_hr != null ? `highest ${s.max_hr}` : ""],
    s.hard_minutes != null && ["At or above zone 4", `${Math.round(s.hard_minutes)} min`],
    pace ? ["Pace", `${Math.floor(pace)}:${String(Math.floor((pace % 1) * 60)).padStart(2, "0")} a km`]
      : s.distance_km > 0.2 && s.avg_speed_kmh && ["Speed", `${s.avg_speed_kmh.toFixed(1)} km/h`],
    s.elevation_gain_m > 0 && ["Climbed", `${Math.round(s.elevation_gain_m)} m`],
    s.calories != null && ["Calories", thousands(s.calories)],
    s.aerobic_te != null && ["Training effect", s.aerobic_te.toFixed(1), s.anaerobic_te != null ? `anaerobic ${s.anaerobic_te.toFixed(1)}` : "aerobic"],
    s.recovery_time_hours != null && ["Recovery asked for", `${s.recovery_time_hours} h`],
    s.body_battery_impact != null && ["Body Battery", signed(s.body_battery_impact)],
    ...LABELLED.map(([key, name]) => s[key] && [name, esc(words(s[key]))]),
    s.parts?.length > 1 && ["Saved in parts", s.parts.length, `${s.gap_min} min apart, counted as one`],
    ["Effort", effort ? `${effort.value}/10` : "Not logged", effort?.session_load ? `load ${effort.session_load}` : ""],
  ]);
  return `${measured}${effort?.note ? `<q>${esc(effort.note)}</q>` : ""}<div class="acts">
    ${effort ? "" : `<button class="text" type="button" data-log="${day}" data-kind="rpe" data-session="${s.activity_id}">Log effort</button>`}
    <button class="text" type="button" data-day="${day}" data-ask="${esc(`Explain my ${activityName(s.type).toLowerCase()} session on ${dateShort(day)} at ${clock(s.start_time)}.`)}">Ask about this session</button></div>`;
}

function sessionTable(rows, { compact = false } = {}) {
  const columns = [
    ["Time", (s) => hm(s.duration_min), ""],
    !compact && ["Distance", (s) => (s.distance_km > 0.2 ? `${s.distance_km.toFixed(1)} km` : ""), "wide"],
    ["Avg HR", (s) => s.avg_hr ?? "", ""],
    !compact && ["Effect", (s) => (s.aerobic_te != null ? s.aerobic_te.toFixed(1) : ""), "wide"],
    !compact && ["Recovery", (s) => (s.recovery_time_hours != null ? `${s.recovery_time_hours} h` : ""), "wide"],
    ["Effort", track.sessionEffort, compact ? "wide" : ""],
  ].filter((c) => c && rows.some((s) => c[1](s) !== "")); // a column nothing fills isn't shown
  return `<table class="sessions"><thead><tr><th scope="col">Session</th>${columns.map(([name, , cls]) => `<th scope="col" class="${cls}">${name}</th>`).join("")}</tr></thead><tbody>${
    rows.map((s) => {
      const on = expanded === s.activity_id;
      const day = s.start_time.slice(0, 10);
      return `<tr class="${on ? "on" : ""} ${day === view.selected ? "today" : ""}"><th scope="row"><button type="button" data-session-open="${s.activity_id}" aria-expanded="${on}"><i class="${s.hard_session ? "k-hard" : "k-easy"}"></i><span>${esc(activityName(s.type))}${s.hard_session ? " <em>hard</em>" : ""}<small>${dateShort(day)}, ${clock(s.start_time)}${s.parts?.length > 1 ? `, saved in ${s.parts.length} parts` : ""}</small></span></button></th>${
        columns.map(([, read, cls]) => `<td class="${cls}">${read(s) === "" ? "–" : read(s)}</td>`).join("")}</tr>${
        on ? `<tr class="detail"><td colspan="${columns.length + 1}">${sessionDetail(s)}</td></tr>` : ""}`;
    }).join("")}</tbody></table>`;
}

function weeksChart(host) {
  const load = insights.weeklyLoad(allSessions(), allDaily(), view.selected);
  const usual = insights.weekAgainstUsual(load)?.usual;
  chart(host, (w) => {
    const h = 188, top = 22, floor = h - 24, gut = 76;
    const plot = w - gut;
    const max = Math.max(120, usual ?? 0, ...load.map((k) => k.hard + k.easy));
    const y = scale(0, max, floor, top);
    const slot = plot / load.length;
    const bar = Math.min(44, slot * 0.58);
    const pattern = hatch();
    const bars = load.map((k, i) => {
      const left = slot * i + (slot - bar) / 2;
      const mid = left + bar / 2;
      const now = i === load.length - 1;
      const name = label(mid, h - 6, slot > 50 ? dateBrief(k.end) : k.end.slice(8), { cls: now ? "strong" : "", anchor: "middle" });
      if (!k.known) return rect(left, floor - 12, bar, 12, `fill="${pattern.fill}"`) + name;
      const total = k.hard + k.easy;
      return `<g data-i="${i}" class="week">${k.hard ? rect(left, y(k.hard), bar, floor - y(k.hard), 'class="hard"') : ""}${
        k.easy ? rect(left, y(total), bar, Math.max(1, y(k.hard) - y(total) - (k.hard ? 2 : 0)), 'class="easy"') : ""}${
        label(mid, y(total) - 6, slot > 58 ? hm(total) : `${Math.floor(Math.round(total) / 60)}h${String(Math.round(total) % 60).padStart(2, "0")}`, { cls: now ? "strong" : "", anchor: "middle" })}</g>${name}`;
    }).join("");
    return {
      points: load.map((k, i) => ({
        x: slot * (i + 0.5), y: y(k.known ? k.hard + k.easy : 0),
        tip: `<b>${k.known ? hm(k.hard + k.easy) : "Not synced"}</b><span>${dateBrief(k.start)} to ${dateBrief(k.end)}</span>${k.known ? `<span>${plural(k.sessions, "session")}, ${hm(k.hard)} hard</span>` : ""}`,
      })),
      svg: `<svg width="${w}" height="${h}" role="img" aria-label="Time trained in each of eight seven-day spans: ${load.map((k) => `to ${dateBrief(k.end)}, ${k.known ? hm(k.hard + k.easy) : "not synced"}`).join("; ")}">${pattern.defs}${rule(0, plot, floor, "floor")}${bars}${
        usual ? rule(0, plot, y(usual), "mark-line") + label(plot + 8, y(usual) - 2, "Usual") + label(plot + 8, y(usual) + 13, hm(usual), { cls: "strong" }) : ""}</svg>`,
    };
  });
}

function sportsTable() {
  const sports = insights.bySport(recent(allSessions(), 28, "start_time"));
  if (!sports.length) return empty("No sessions in these four weeks.");
  const most = sports.reduce((m, s) => Math.max(m, s.minutes), 0);
  const total = sports.reduce((sum, s) => sum + s.minutes, 0);
  const cost = sports.some((s) => s.energyCost != null);
  const hardMinutes = (type) => recent(allSessions(), 28, "start_time").filter((s) => s.type === type && s.hard_session).reduce((sum, s) => sum + s.duration_min, 0);
  return `<table class="bars sports"><thead><tr><th scope="col">Activity</th><th scope="col" class="bar"><span class="sr">Share of time</span></th><th scope="col">Time</th><th scope="col" class="wide">Share</th><th scope="col">Sessions</th><th scope="col">Hard</th><th scope="col" class="wide">Avg HR</th>${cost ? '<th scope="col" class="wide">Body Battery</th>' : ""}</tr></thead><tbody>${
    sports.map((s) => {
      const hard = hardMinutes(s.type);
      return `<tr><th scope="row">${esc(activityName(s.type))}</th><td class="bar"><i class="k-hard" style="width:${(hard / most) * 100}%"></i><i class="k-easy" style="width:${((s.minutes - hard) / most) * 100}%"></i></td><td>${hm(s.minutes)}</td><td class="wide">${Math.round((s.minutes / total) * 100)}%</td><td>${s.sessions}</td><td>${s.hard || "–"}</td><td class="wide">${s.avgHr ?? "–"}</td>${cost ? `<td class="wide">${s.energyCost != null ? signed(s.energyCost) : "–"}</td>` : ""}</tr>`;
    }).join("")}</tbody></table>`;
}

// --------------------------------------------------------------- the week

// Each measure keeps its own scale: magnitudes as bars from zero, the rest as
// positions on a labelled stretch. Ticks are the single days behind each average.
const SHAPE = [
  { key: "training", says: "You train most on", name: "Training", show: hm, bars: true, min: 0, ticks: [60, 120], tick: (v) => `${v / 60}h`, most: "Most", least: "Least" },
  { key: "sleep", says: "You sleep longest the night before", then: "shortest the night before", name: "Sleep, night before", show: hm, ticks: [240, 300, 360, 420, 480, 540], tick: (v) => `${v / 60}h`, pad: 20, most: "Longest", least: "Shortest" },
  { key: "stress", says: "Stress runs highest on", name: "Stress", show: (v) => `${Math.round(v)}`, ticks: [20, 40, 60, 80], tick: (v) => `${v}`, pad: 4, most: "Highest", least: "Lowest" },
  { key: "steps", says: "You walk most on", then: "least", noun: " steps", name: "Steps", show: thousands, bars: true, min: 0, ticks: [5000, 10000, 15000], tick: (v) => `${v / 1000}k`, most: "Most", least: "Fewest" },
];

function shapeRow(host, spec, shape) {
  chart(host, (w) => {
    const gut = w < 480 ? 30 : 40, h = 118, top = 34, floor = h - 8, plot = w - gut, slot = plot / 7;
    const each = shape.flatMap((d) => d.each[spec.key]);
    const [low, high] = domain(each, { floor: 1, include: shape.map((d) => d[spec.key]) });
    const lo = spec.bars ? 0 : low - spec.pad, hi = high * (spec.bars ? 1.02 : 1) + (spec.pad ?? 0);
    const y = scale(lo, hi, floor, top);
    const known = shape.filter((d) => d[spec.key] != null);
    const most = Math.max(...known.map((d) => d[spec.key]));
    const selected = weekdayOf(view.selected);
    return {
      points: shape.map((d, i) => ({ x: slot * (i + 0.5), y: top, tip: `<b>${d.name}</b><span>${d[spec.key] == null ? "Too few days" : `${spec.show(d[spec.key])} on average`}</span><span>${d.each[spec.key].length ? `${spec.show(Math.min(...d.each[spec.key]))} to ${spec.show(Math.max(...d.each[spec.key]))}, ${plural(d.each[spec.key].length, "day")}` : ""}</span>` })),
      svg: `<svg width="${w}" height="${h}" role="img" aria-label="${spec.name} by weekday: ${shape.map((d) => `${d.name} ${d[spec.key] == null ? "unknown" : spec.show(d[spec.key])}`).join(", ")}">
        <rect class="weekend-zone" x="${slot * 5}" y="0" width="${slot * 2}" height="${h}"/>
        ${spec.ticks.filter((t) => t > lo && t < hi).map((t) => rule(0, plot, y(t), "grid") + label(plot + 6, y(t) + 4, spec.tick(t))).join("")}${spec.bars ? rule(0, plot, floor, "floor") : ""}
        ${shape.map((d, i) => {
          const mid = slot * (i + 0.5), bar = Math.min(40, slot * 0.46), v = d[spec.key];
          if (v == null) return label(mid, 19, "–", { anchor: "middle" });
          const beside = mid + bar / 2 + 3, dash = Math.min(8, n1(slot * 0.12));
          const days = d.each[spec.key].map((e) => (e > hi ? `<path class="each-off" d="M${n1(beside)} ${top - 2}h${dash}l${-dash / 2} -5Z"/>`
            : e < lo ? `<path class="each-off" d="M${n1(beside)} ${floor - 4}h${dash}l${-dash / 2} 5Z"/>` : `<path class="each" d="M${n1(beside)} ${n1(y(e))}h${dash}"/>`)).join("");
          return `<g data-i="${i}">${spec.bars ? rect(mid - bar / 2, y(v), bar, floor - y(v), `class="${v === most ? "hard" : "easy"}"`)
            : `<path class="level ${v === most ? "most" : ""}" d="M${n1(mid - bar / 2)} ${n1(y(v))}h${n1(bar)}"/>`}${days}${
            label(mid, 19, w < 480 && (spec.key === "sleep" || spec.key === "training") ? hm(v).replace(/^(\d+h)\u00a0(\d+)m$/, "$1$2") : spec.show(v), { cls: `value ${v === most ? "strong" : ""} ${i === selected ? "picked" : ""}`, anchor: "middle" })}</g>`;
        }).join("")}</svg>`,
    };
  });
}

function heldBack(host) {
  const days = daysEnding(view.selected, 28);
  const history = days.map((d) => ({ date: d, failed: [], missing: [...CHECKS], ...data.ready.get(d)?.verdict }));
  const record = insights.checkRecord(history, CHECKS);
  chart(host, (w) => {
    const rowH = 30, left = w < 480 ? 92 : 136, right = 76, plot = w - left - right, slot = plot / 28, h = rowH * 4 + 24;
    return {
      points: history.map((r, i) => ({ x: left + slot * (i + 0.5), y: 4, tip: `<b>${dateShort(r.date)}</b><span>${speak(r.date)}</span>` })),
      svg: `<svg width="${w}" height="${h}" role="img" aria-label="${record.map((r) => `${track.checkNames[r.name]} failed on ${r.failed.length} of 28 days`).join("; ")}">${record.map((r, n) => {
        const y = n * rowH + rowH / 2;
        return `<text class="ax name" x="0" y="${y + 4}">${w < 480 && r.name === "resting_hr" ? "Resting HR" : upper(track.checkNames[r.name])}</text>${days.map((d, i) => {
          const mid = left + slot * (i + 0.5), size = Math.min(12, slot - 2);
          return r.failed.includes(d) ? rect(mid - size / 2, y - size / 2, size, size, 'class="failed"')
            : r.missing.includes(d) ? `<path class="absent" d="M${n1(mid - size / 2)} ${y}h${n1(size)}"/>` : `<circle class="passed" cx="${n1(mid)}" cy="${y}" r="1.5"/>`;
        }).join("")}<text class="ax strong" x="${w}" y="${y + 4}" text-anchor="end">${r.failed.length}<tspan class="soft"> of ${28 - r.missing.length}</tspan></text>`;
      }).join("")}${[0, 7, 14, 21, 27].map((i) => label(left + slot * (i + 0.5), h - 4, w < 480 && i % 14 ? "" : dateBrief(days[i]), { anchor: "middle" })).join("")}</svg>`,
    };
  });
}

// ------------------------------------------------------------- the sections

/** A figure, what it is, and what it is measured against. */
const leadHtml = ({ figure, label: name, against = [] }, cls = "") =>
  `<div class="lead ${cls} ${/^[\d+\u2212]/.test(figure) ? "" : "said-lead"}"><p class="figure">${figure}</p><p class="lead-name">${name}</p>${against.map((a) => `<p class="against">${a}</p>`).join("")}</div>`;
const more = (name, body) => `<details><summary>${name}</summary><div class="more">${body}</div></details>`;
const meanOver = (get, day, days, show) => {
  const values = daysEnding(day, days).map(get).filter((v) => v != null);
  return values.length < days / 2 ? null : show(insights.mean(values));
};

// ---- readiness: the mark at full size is the instrument

const INSTRUMENT = [track.sleep, track.hrv, track.resting, track.recovery];
const instrument = (day) => `<div class="instrument ${data.ready.get(day)?.verdict.colour ?? "none"}"><div class="bars-layer" aria-hidden="true"></div><ul>${INSTRUMENT.map((row) => {
  const r = row.read(day);
  const [result] = r.status;
  return `<li class="${result}"><div class="channel"><h3>${row.name}${status(result)}</h3>
    <p class="value ${r.value == null ? "none" : ""}">${r.value ?? "–"}${r.unit && r.value != null ? `<small>${r.unit}</small>` : ""}</p>
    <div class="rail-cell">${r.ref ?? ""}</div><p class="sub">${r.sub ?? ""}${r.alert ? `. ${r.alert}` : ""}</p></div></li>`;
}).join("")}</ul></div>`;

/**
 * The bars themselves: the Ready mark at full size. One slanting cut runs through all
 * four, with the check's own block on its left and its channel on its right. A check
 * that passed is solid; one that failed is open, and the canvas shows through it; a
 * missing one is only dashed in.
 */
function drawBars(host) {
  chart(host, (w) => {
    const rows = [...host.nextElementSibling.children];
    const height = host.clientHeight, narrow = w < 640;
    const block = narrow ? 40 : 124, slope = narrow ? 0.045 : 0.165, gap = narrow ? 6 : 9, r = narrow ? 6 : 9;
    const cut = (y) => block - y * slope;
    const bars = rows.map((li) => {
      const result = li.className, inset = result === "pass" ? 0 : 1;
      const y0 = li.offsetTop + inset, y1 = li.offsetTop + li.offsetHeight - inset;
      const [a0, a1] = [cut(y0) - inset, cut(y1) - inset], [b0, b1] = [cut(y0) + gap + inset, cut(y1) + gap + inset], right = w - inset;
      const seg = `M${n1(a0)} ${y0}L${n1(a1)} ${y1}H${r + inset}a${r} ${r} 0 0 1-${r}-${r}V${y0 + r}a${r} ${r} 0 0 1 ${r}-${r}Z`;
      const channel = `M${n1(b0)} ${y0}H${right - r}a${r} ${r} 0 0 1 ${r} ${r}V${y1 - r}a${r} ${r} 0 0 1-${r} ${r}H${n1(b1)}Z`;
      return `<g class="${result}"><path class="channel-bar" d="${channel}"/><path class="segment" d="${seg}"/></g>`;
    }).join("");
    return { svg: `<svg width="${w}" height="${height}">${bars}</svg>` };
  });
}

/** Four weeks of verdicts, each a small version of the instrument above them. */
const month = (day) => `<div class="month" role="group" aria-label="The last 28 days">${daysEnding(day, 28).map((d) => {
  const v = data.ready.get(d)?.verdict;
  return `<button type="button" data-pick-day="${d}" title="${dateShort(d)}: ${speak(d)}" aria-label="${dateShort(d)}. ${speak(d)}" ${d < data.earliest ? "disabled" : ""}>
    <svg width="14" height="26" aria-hidden="true">${verdictMark(v, { w: 14, h: 26 })}</svg>${(weekdayOf(d) === 0 && d < addDays(day, -2)) || d === day ? `<span>${d === day ? dateBrief(d) : Number(d.slice(8))}</span>` : ""}</button>`;
}).join("")}</div>`;

const readiness = {
  id: "readiness", name: "Readiness", title: "Readiness",
  html: '<div class="hero"></div><div class="one"></div><div class="many surface"></div><div class="history"></div><div class="fold"></div>',
  tracks: INSTRUMENT, key: checksKey, marks: true,
  hero(day) {
    const w = verdictWords(day);
    const [first] = say("readiness", view.selected).notes;
    return `<div><h1>${w.title}</h1><p class="why">${w.colour ? `<b>${w.colour}.</b> ` : ""}${esc(w.why)}</p></div>${first ? `<p class="observation">${first[0]}${first[1] ? ` <small>${first[1]}</small>` : ""}</p>` : ""}`;
  },
  paint($, day, single) {
    $(".hero").innerHTML = this.hero(day);
    $(".one").innerHTML = single ? instrument(day) : "";
    if (single) drawBars($(".bars-layer"));
    const rest = say("readiness", day).notes.slice(1);
    $(".history").innerHTML = `${single ? month(day) : ""}${notesList(rest, "line")}`;
  },
  inspect($) { $(".hero").innerHTML = this.hero(activeDay()); },
  fold: { name: "Which check failed, day by day", html: () => '<div class="chart" data-held tabindex="0"></div><p class="basis">28 days. A square is a failed check, a dot a passed one, a dash a missing one.</p>', draw: (host) => heldBack(host.querySelector("[data-held]")) },
};

// ---- training: volume first, then what it was made of

const training = {
  id: "training", name: "Training", title: "Fitness sessions",
  html: '<div class="top-row"><div class="lead-cell"></div><div class="chart" data-weeks tabindex="0"></div></div><div class="many"></div><div class="split"><div class="latest-sessions"></div><div class="aside"></div></div><div class="fold"></div>',
  tracks: [{ ...track.training, height: 110 }, track.spans, track.hardSpacing], key: LOAD_KEY,
  paint($, day, single) {
    const said = say("training", day);
    const { now, usual } = said.lead;
    const top = Math.max(now, usual ?? 0) * 1.12;
    $(".lead-cell").innerHTML = leadHtml(said.lead) + (usual && now ? `<div class="against-usual" aria-hidden="true"><i style="width:${(now / top) * 100}%"></i><b style="left:${(usual / top) * 100}%"></b><span style="left:${(usual / top) * 100}%">Usual</span></div>` : "");
    weeksChart($("[data-weeks]"));
    const rows = recent(allSessions(), 14, "start_time").reverse().slice(0, 4);
    $(".latest-sessions").innerHTML = `<h3>Latest sessions</h3>${rows.length ? sessionTable(rows, { compact: true }) : empty(data.errors.sessions ? esc(data.errors.sessions) : "No session in the last 14 days.")}${
      rows.length && !track.sessionsOn(day).length && data.daily.has(day) ? `<p class="basis">${day < today() ? "Nothing recorded this day" : "Nothing yet today"}</p>` : ""}`;
    $(".aside").innerHTML = notesList(said.notes, "margin");
  },
  fold: {
    name: "By activity, and every session in 28 days",
    html() {
      const rows = recent(allSessions(), 28, "start_time").reverse();
      return `<h3>By activity</h3>${sportsTable()}${rows.length ? `<h3>Every session</h3>${sessionTable(rows)}` : ""}`;
    },
  },
};

// ---- heart: each signal against its own baseline, with its own history

/** Four weeks of one measure, drawn with its track but without the axis machinery. */
function trace(host, row, day) {
  const days = daysEnding(day, 28);
  chart(host, (w) => {
    const h = 118, gut = 34, plot = w - gut, slot = plot / 28, x = (i) => slot * (i + 0.5);
    const g = { w: plot, gut, slot, bar: Math.max(2, slot * 0.6), days, x, h: h - 18, selected: () => day };
    return {
      points: days.map((d, i) => ({ x: x(i), y: 8, tip: `<b>${row.cell(d)}</b><span>${dateShort(d)}</span>` })),
      svg: `<svg width="${w}" height="${h}" role="img" aria-label="${row.name} over the last 28 days">${row.draw(g)}<path class="now-line" d="M${n1(x(27))} 0v${h - 18}"/>${
        [0, 7, 14, 21].map((i) => label(x(i) - slot / 2, h - 2, dateBrief(days[i]))).join("")}${label(plot, h - 2, dateBrief(day), { cls: "strong", anchor: "end" })}</svg>`,
    };
  });
}
function signal(row, full, name, beside, notes, day) {
  const r = row.read(day);
  return `<div class="signal ${row.id}"><div class="reading"><h3>${name}${status(r.status[0])}</h3>
      <p class="value ${r.value == null ? "none" : ""}">${r.value ?? "–"}${r.unit && r.value != null ? `<small>${r.unit}</small>` : ""}</p>${r.ref || ""}<p class="sub">${r.sub ?? ""}</p></div>
    <div class="trace"><div class="chart" data-trace="${full}" tabindex="0"></div></div>
    <div class="beside-trace"><dl class="beside">${beside.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ?? "–"}</dd></div>`).join("")}</dl>${notesList(notes, "margin")}</div></div>`;
}

const heart = {
  id: "heart", name: "Heart", title: "Heart",
  html: '<div class="lead-cell"></div><div class="one"></div><div class="many"></div><div class="aside"></div><div class="fold"></div>',
  tracks: [track.hrvFull, track.restingFull, track.vo2, track.fitnessAge],
  key: () => `<span><i class="k-band"></i>Baseline band</span><span><i class="k-mean"></i>7-day HRV mean, 30-day resting mean</span><span><i class="k-limit"></i>Resting limit, +${limits.resting_hr}</span><span><i class="k-out"></i>Outside</span>`,
  paint($, day, single) {
    const said = say("heart", day);
    $(".lead-cell").innerHTML = leadHtml(said.lead, "inline");
    const b = data.ready.get(day), before = addDays(day, -1);
    $(".one").innerHTML = !single ? "" : signal(track.hrv, "hrv", "Overnight HRV", [["Night before", data.hrv.get(before)?.last_night_avg], ["7-day mean", b?.hrv.mean_7d], ["60-day mean", b?.hrv.mean_60d]], said.hrv, day)
      + signal(track.resting, "resting", "Resting heart rate", [["Day before", data.daily.get(before)?.resting_hr], ["7-day mean", meanOver((d) => data.daily.get(d)?.resting_hr, day, 7, (v) => v.toFixed(1))], ["30-day mean", b?.resting_hr.mean_30d]], said.resting, day);
    if (single) {
      trace($('[data-trace="hrv"]'), track.hrvFull, day);
      trace($('[data-trace="resting"]'), track.restingFull, day);
    }
    $(".aside").innerHTML = notesList(single ? said.notes : [...said.hrv, ...said.resting, ...said.notes], "line");
  },
  fold: {
    name: "More heart readings",
    html() {
      const day = view.selected, night = data.hrv.get(day), row = data.daily.get(day);
      const at = (key) => data[key].filter((r) => r.date <= day).at(-1);
      const reading = (key, digits) => { const r = at(key); return r && [r.value.toFixed(digits), `read ${dateBrief(r.date)}, an estimate`]; };
      const vo2 = reading("vo2max", 1), age = reading("fitness_age", 0);
      return facts([
        night?.last_night_5min_high != null && ["Highest five minutes of HRV", `${night.last_night_5min_high} ms`],
        night?.status && night.status !== "NONE" && ["The watch calls your HRV", upper(night.status.toLowerCase())],
        row?.min_hr != null && ["Heart rate over the day", `${row.min_hr} to ${row.max_hr} bpm`],
        vo2 && ["VO2 max", ...vo2], age && ["Fitness age", ...age],
      ], "cols");
    },
  },
};

// ---- sleep: the night itself, then the week it belongs to

/** The night on the clock, the hours you usually keep, and when seven hours would begin. */
function nightStrip(host, day, aim) {
  const n = data.sleep.get(day);
  const usual = insights.sleepTiming(allSleep(), day);
  const slept = n?.total_min && n.sleep_start;
  if (!slept && !usual) { host.innerHTML = ""; return; }
  chart(host, (w) => {
    // insights counts minutes from noon the day before, so a night never crosses a seam.
    const night = slept ? [insights.clockMinutes(n.sleep_start, day), insights.clockMinutes(n.sleep_end, day)] : null;
    const span = [...(night ?? []), ...(usual ? [usual.asleep, usual.awake] : []), ...(aim ? [aim.by] : [])];
    const lo = Math.floor((Math.min(...span) - 25) / 60) * 60, hi = Math.ceil((Math.max(...span) + 25) / 60) * 60;
    const at = (t) => ((t - lo) / (hi - lo)) * w;
    const pattern = hatch();
    const every = (hi - lo) / 60 > 12 || w < 480 ? 180 : 60;
    const hours = []; for (let t = Math.ceil(lo / every) * every; t <= hi; t += every) hours.push(t);
    const text = slept ? `${clock(n.sleep_start)} to ${clock(n.sleep_end)}` : "No night recorded";
    const top = aim ? 24 : 0, lane = 38, h = top + lane + 52;
    const aimText = aim ? `Asleep by ${insights.clockText(aim.by)} for 7h` : "";
    return { svg: `<svg width="${w}" height="${h}" role="img" aria-label="${text}${usual ? `. Usually ${insights.clockText(usual.asleep)} to ${insights.clockText(usual.awake)}` : ""}${aim ? `. ${aimText}` : ""}">${pattern.defs}
      ${hours.map((t) => `<path class="hour" d="M${n1(at(t))} ${top}v${lane + 16}"/>`).join("")}${rect(0, top, w, lane, 'class="lane" rx="3"')}
      ${night ? rect(at(night[0]), top, at(night[1]) - at(night[0]), lane, `rx="3" ${n.trustworthy ? 'class="sleep"' : `fill="${pattern.fill}" class="edge-flagged"`}`) : ""}
      ${label(night ? at(night[0]) + 12 : at(usual.asleep) + 12, top + 24, text, { cls: `said ${night && n.trustworthy ? "on-dark" : "on-light"}` })}
      ${aim ? `<path class="aim" d="M${n1(at(aim.by))} 6V${top + lane + 4}"/>${label(at(aim.by) + 7, 14, aimText, { cls: "said strong" })}` : ""}
      ${usual ? `${rect(at(usual.asleep), top + lane + 8, at(usual.awake) - at(usual.asleep), 4, 'class="usual-night"')}${label(at(usual.asleep), top + lane + 28, `Usually ${insights.clockText(usual.asleep)} to ${insights.clockText(usual.awake)}`, { cls: "said" })}` : ""}
      ${hours.filter((t) => at(t) > 16 && at(t) < w - 16).map((t) => label(at(t), h - 2, insights.clockText(t), { anchor: "middle" })).join("")}</svg>` };
  });
}

/** Seven nights against seven hours: what the shortfall is made of. */
function weekOfNights(host, day) {
  const nights = daysEnding(day, 7).map((d) => ({ d, n: data.sleep.get(d) }));
  chart(host, (w) => {
    const h = 132, floor = h - 20, slot = w / 7, bar = Math.min(34, slot * 0.6);
    const y = scale(0, Math.max(450, ...nights.map(({ n }) => n?.total_min ?? 0)), floor, 8);
    const pattern = hatch();
    return {
      points: nights.map(({ d, n }, i) => ({ x: slot * (i + 0.5), y: 10, tip: `<b>${n?.total_min ? hm(n.total_min) : "No reading"}</b><span>Night into ${dateShort(d)}</span>${n && !n.trustworthy ? "<span>Flagged: left out of the sum</span>" : n?.total_min < 420 ? `<span>${hm(420 - n.total_min)} short</span>` : ""}` })),
      svg: `<svg width="${w}" height="${h}" role="img" aria-label="${nights.map(({ d, n }) => `${dateShort(d)} ${n?.total_min ? hm(n.total_min) : "none"}`).join(", ")}">${pattern.defs}${nights.map(({ d, n }, i) => {
        const left = slot * (i + 0.5) - bar / 2, v = n?.total_min ?? 0;
        return `<g data-i="${i}">${!v ? `<path class="absent" d="M${n1(left + bar / 2 - 5)} ${floor}h10"/>` : !n.trustworthy ? rect(left, y(v), bar, floor - y(v), `fill="${pattern.fill}" class="edge-flagged"`)
          : `${v < 420 ? rect(left + 0.5, y(420), bar - 1, y(v) - y(420), 'class="owed"') : ""}${rect(left, y(v), bar, floor - y(v), 'class="sleep"')}`}</g>${label(left + bar / 2, h - 4, dateShort(d).slice(0, 2), { anchor: "middle", cls: d === day ? "strong" : "" })}`;
      }).join("")}${rule(0, w, y(420), "mark-line")}${label(w, y(420) - 5, "7h", { anchor: "end" })}</svg>`,
    };
  });
}

const sleep = {
  id: "sleep", name: "Sleep", title: "Sleep",
  html: '<div class="one"></div><div class="many"></div><div class="split"><div class="shortfall"></div><div class="aside"></div></div><div class="fold"></div>',
  tracks: [track.timing, track.stages, track.score], key: gapKey,
  paint($, day, single) {
    const said = say("sleep", day);
    const n = data.sleep.get(day);
    const total = track.STAGES.reduce((sum, [key]) => sum + (n?.[key] ?? 0), 0);
    const result = checkOf(data.ready.get(day), "sleep")?.result ?? "missing";
    $(".one").innerHTML = !single ? "" : `<div class="night">${leadHtml({
      figure: n?.total_min ? hmBig(n.total_min) : "No reading", label: n?.total_min ? "Asleep last night" : n ? `${upper(esc(track.flagReason(n.validation)))}. Readiness counts it as a fail rather than trusting it` : "Nothing recorded for this night",
      against: n?.total_min ? [n.trustworthy ? `Score ${n.sleep_score ?? "none"} ${status(result)}` : `Not trusted: ${esc(track.flagReason(n.validation))}`] : [],
    }).replace("Asleep last night", day === today() ? "Asleep last night" : `Asleep, the night into ${dateShort(day)}`)}
      ${total && n.deep_min != null ? `<div class="stage-figure">${track.STAGES.filter(([key]) => n[key]).map(([key, name, cls]) => `<div style="flex:${n[key]} 1 0"><i class="${cls}"></i><p>${name}</p><p><b>${hm(n[key])}</b> ${Math.round((n[key] / total) * 100)}%</p></div>`).join("")}</div>${n.rem_min === 0 ? '<p class="alert">No REM at all is a staging fault, not a reading</p>' : ""}` : "<div></div>"}</div>
      <div class="chart" data-night></div>`;
    if (single) nightStrip($("[data-night]"), day, said.aim);
    $(".shortfall").innerHTML = `${leadHtml(said.lead, "second")}<div class="chart" data-nights tabindex="0"></div>`;
    weekOfNights($("[data-nights]"), day);
    $(".aside").innerHTML = notesList(said.notes, "margin");
  },
  fold: {
    name: "Breathing and blood oxygen",
    show: () => track.filled([track.oxygen, track.breathing]).length > 0,
    html() {
      const day = view.selected;
      const trusted = (d) => (data.sleep.get(d)?.trustworthy ? data.sleep.get(d) : null);
      const line = (key, unit) => { const get = (d) => trusted(d)?.[key]; return [get(day) != null ? `${get(day)}${unit}` : "–", `28-night mean ${meanOver(get, day, 28, (v) => v.toFixed(1)) ?? "–"}`]; };
      const has = (id) => track.filled([track.oxygen, track.breathing]).some((r) => r.id === id);
      return facts([has("spo2") && ["Blood oxygen", ...line("avg_spo2", "%")], has("breathing") && ["Breaths a minute", ...line("avg_respiration", "")]], "cols");
    },
  },
};

// ---- the rest of the day: five readings, each on its own rail

const theDay = {
  id: "day", name: "The day", title: "The rest of the day",
  html: '<div class="lead-cell"></div><div class="one"></div><div class="many surface"></div>',
  tracks: () => track.filled([track.battery, track.stressLevel, track.steps, track.intensity, track.calories]),
  paint($, day, single) {
    const said = say("day", day);
    $(".lead-cell").innerHTML = leadHtml(said.lead, "inline");
    $(".one").innerHTML = !single ? "" : `<ul class="readings">${DAY_READINGS.flatMap((reading) => {
      const { key, name, show, unit } = reading;
      const values = lastValues(key, day), now = values.at(-1);
      if (values.every((v) => v == null)) return []; // this watch never gives it
      const usual = insights.usualRange(values, unit);
      const low = key === "body_battery_high" ? data.daily.get(day)?.body_battery_low : null;
      const out = said.found?.find((f) => f.key === key);
      return `<li class="${out ? "outside" : ""}"><h3>${name}</h3><p class="value ${now == null ? "none" : ""}">${now == null ? "–" : show(now)}${key === "active_calories" && now != null ? "<small>kcal</small>" : ""}</p>
        ${usual && now != null && usual.max > usual.min ? reference({ min: Math.min(usual.min, usual.low), max: Math.max(usual.max, usual.high), ok: [usual.low, usual.high], at: now, result: out ? "out" : "pass" }) : '<div class="ref empty"></div>'}
        <p class="sub">${usual ? `Usually ${show(usual.low)} to ${show(usual.high)}` : "Too few days for a usual range"}</p>${out ? `<p class="standing">${standing(out)}</p>` : low != null ? `<p class="standing plain">Lowest ${low}</p>` : stillCounting(reading, day) ? '<p class="standing plain">So far today</p>' : ""}</li>`;
    }).join("")}</ul><p class="basis">Usual is the middle four days in five of the last 28. Each rail runs from the lowest of them to the highest.</p>`;
  },
};

// ---- the usual week: seven columns, compared

const week = {
  id: "week", name: "The week", title: "Your usual week",
  html: '<div class="top-row"><div class="lead-cell"></div><div class="aside"></div></div><div class="shape"></div>',
  paint($, day) {
    const said = say("week", day);
    $(".lead-cell").innerHTML = leadHtml(said.lead);
    $(".aside").innerHTML = notesList(said.notes, "margin");
    const shape = insights.weekShape(allSessions(), allDaily(), allSleep(), day);
    const specs = SHAPE.filter((s) => shape.some((d) => d[s.key] != null));
    const rows = $(".shape");
    rows.innerHTML = specs.length ? `<div class="weekdays" aria-hidden="true"><span></span><div>${insights.WEEKDAYS.map((d) => `<b>${d.slice(0, 3)}</b>`).join("")}</div></div>
      ${specs.map((s) => `<div class="row"><p class="row-name">${s.name}</p><div class="track chart" data-shape="${s.key}" tabindex="0"></div></div>`).join("")}
      <p class="key"><span><i class="k-top"></i>Highest of the week</span><span><i class="k-each"></i>One day behind the average</span></p>` : "";
    for (const s of specs) shapeRow(rows.querySelector(`[data-shape="${s.key}"]`), s, shape);
  },
};

// ---- the journal: the form first

const draft = { kind: "soreness", value: null, note: "", day: null, session: null };
function startEntry({ day, kind, session } = {}) {
  Object.assign(draft, { kind: kind ?? draft.kind, value: null, note: "", day: day ?? null, session: session ?? null });
}



const journal = {
  id: "journal", name: "Journal", title: "Journal",
  html: '<form class="entry" novalidate></form><div class="kept"><div class="lead-cell"></div><div class="list"></div><div class="aside"></div></div><div class="many surface"></div>',
  tracks: [{ ...track.journal, log: false }],
  wire($) {
    const form = $("form");
    let message = null;
    const paintForm = () => {
      const day = draft.day ?? view.selected;
      const kind = track.KINDS[draft.kind];
      const list = track.sessionsOn(day);
      const session = draft.session ?? (list.length === 1 ? list[0].activity_id : null);
      const scaled = kind.ends;
      form.innerHTML = `<fieldset class="kinds"><legend class="sr">What</legend>${Object.entries(track.KINDS).map(([key, k]) => `<label><input type="radio" name="kind" value="${key}" ${key === draft.kind ? "checked" : ""}><span>${k.label}</span></label>`).join("")}</fieldset>
        <div class="when"><label for="entryDay">Day</label><input id="entryDay" type="date" value="${day}" max="${today()}"><span>${day === today() ? "Today" : upper(ago(day))}</span></div>
        ${draft.kind === "rpe" ? `<fieldset class="pick"><legend>Session</legend>${list.length ? list.map((s) => `<label><input type="radio" name="session" value="${s.activity_id}" ${s.activity_id === session ? "checked" : ""}><span>${esc(activityName(s.type))}<small>${clock(s.start_time)}, ${hm(s.duration_min)}</small></span></label>`).join("")
          : '<p class="none-yet">The watch has no session this day. The effort will be kept on its own.</p>'}</fieldset>` : ""}
        ${scaled ? `<fieldset class="scale"><legend>${kind.label}, ${kind.min} to ${kind.max}</legend><div>${Array.from({ length: kind.max - kind.min + 1 }, (_, i) => i + kind.min).map((v) => `<label><input type="radio" name="value" value="${v}" ${draft.value === v ? "checked" : ""}><span>${v}</span></label>`).join("")}</div><p><span>${upper(kind.ends[0])}</span><span>${upper(kind.ends[1])}</span></p></fieldset>`
          : kind.unit ? `<div class="when"><label for="entryValue">${upper(kind.unit[1])}</label><input id="entryValue" name="value" type="number" inputmode="decimal" min="0" max="${kind.max}" step="0.5" value="${draft.value ?? ""}"></div>` : ""}
        <div class="note"><label for="entryNote">${kind.needsNote ? "What happened" : "In your words, if you like"}</label><textarea id="entryNote" rows="2" maxlength="280">${esc(draft.note)}</textarea></div>
        <div class="send"><button class="solid" type="submit">Save to ${dateShort(day)}</button><p role="status" class="${message?.ok === false ? "bad" : ""}">${esc(message?.text ?? "")}</p></div>`;
    };

    let all = false;
    const paintList = (list) => {
      const every = allJournal().reverse();
      const rows = every.slice(0, all ? 200 : 5);
      const byDate = Map.groupBy ? Map.groupBy(rows, (e) => e.date) : rows.reduce((m, e) => m.set(e.date, [...(m.get(e.date) ?? []), e]), new Map());
      list.innerHTML = (rows.length ? `<ol class="entries">${[...byDate].map(([day, entries]) => `<li class="${day === view.selected ? "today" : ""}"><button type="button" data-pick-day="${day}">${dateShort(day)}</button><ul>${entries.map((e) => {
        const s = e.activity_id != null && track.sessionsOn(day).find((x) => (x.parts ?? [x.activity_id]).includes(e.activity_id));
        return `<li><b>${(track.KINDS[e.kind] ?? track.KINDS.note).label}</b> <span>${track.entryAmount(e)}</span>${s ? `<small>${esc(activityName(s.type))}, ${hm(s.duration_min)}${e.session_load ? `, load ${e.session_load}` : ""}</small>` : ""}${e.note ? `<q>${esc(e.note)}</q>` : ""}</li>`;
      }).join("")}</ul></li>`).join("")}</ol>`
        : `<p class="none-yet">${data.errors.journal ? esc(data.errors.journal) : "Nothing logged in the past year. Start with this morning's soreness, or how hard the last session felt."}</p>`)
        + (every.length > 5 ? `<button class="text" type="button" data-all-entries>${all ? "Show the latest" : `Show all ${every.length}`}</button>` : "");
    };


    const focusBack = (sel) => form.querySelector(sel)?.focus();
    form.addEventListener("change", (event) => {
      const { name, id, value } = event.target;
      message = null;
      if (name === "kind") { Object.assign(draft, { kind: value, value: null }); paintForm(); focusBack(`[name=kind][value=${value}]`); }
      else if (id === "entryDay" && value) { Object.assign(draft, { day: value, session: null }); paintForm(); focusBack("#entryDay"); }
      else if (name === "session") draft.session = Number(value);
      else if (name === "value") draft.value = value === "" ? null : Number(value);
    });
    form.addEventListener("input", (event) => { if (event.target.id === "entryNote") draft.note = event.target.value; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const day = draft.day ?? view.selected;
      const kind = track.KINDS[draft.kind];
      const list = track.sessionsOn(day);
      const session = draft.kind === "rpe" ? draft.session ?? (list.length === 1 ? list[0].activity_id : null) : null;
      const wants = (kind.max && draft.value == null) ? `Pick a number for ${kind.label.toLowerCase()} first.`
        : draft.kind === "rpe" && list.length > 1 && session == null ? "Pick which session this effort is for."
          : kind.needsNote && !draft.note.trim() ? "Say what happened first." : null;
      if (wants) { message = { ok: false, text: wants }; paintForm(); return; }
      form.querySelector(".solid").disabled = true;
      try {
        const saved = await post("tools/log_note", { date: day, kind: draft.kind, value: draft.value, note: draft.note.trim() || null, activity_id: session, source: "form" });
        message = { ok: true, text: saved.status === "already_logged" ? "That was already logged." : `Saved ${track.entryLabel(saved.entry).toLowerCase()}.` };
        Object.assign(draft, { value: null, note: "", session: null });
        paintForm();
        focusBack(".solid");
        await reloadJournal();
        refresh();
      } catch (error) {
        message = { ok: false, text: error.message };
        paintForm();
      }
    });
    $(".list").addEventListener("click", (event) => { if (event.target.closest("[data-all-entries]")) { all = !all; paintList($(".list")); } });
    return { form, paintForm, paintList, quiet() { message = null; } };
  },
  paint($, day, single, change, wired) {
    if (change === "day") { draft.day = null; wired.quiet(); } // the form follows the cursor
    // Rows arriving late must not take the cursor out of a half-written note.
    if (change !== "data" || !wired.form.contains(document.activeElement)) wired.paintForm();
    const said = say("journal", day);
    $(".lead-cell").innerHTML = leadHtml(said.lead, "second");
    wired.paintList($(".list"));
    $(".aside").innerHTML = notesList(said.notes, "margin");
  },
};

// ----------------------------------------------------------------- the page

// What lies on the canvas, and what is gathered on a shared surface.
const LAYOUT = [[readiness], [training, heart, sleep], [theDay], [week], [journal]];

function section(spec) {
  const el = document.createElement("section");
  el.className = "section";
  el.id = spec.id;
  el.setAttribute("aria-labelledby", `${spec.id}Title`);
  el.innerHTML = `<h2 id="${spec.id}Title">${spec.title}</h2>${spec.html}`;
  const $ = (sel) => el.querySelector(sel);
  const tracks = typeof spec.tracks === "function" ? spec.tracks() : spec.tracks && track.filled(spec.tracks);
  const line = tracks?.length && $(".many") ? timeline($(".many"), { label: spec.title, rows: tracks, key: spec.key, speak, marks: spec.marks }) : null;
  const wired = spec.wire?.($);
  const fold = $(".fold");
  if (fold) {
    fold.innerHTML = more(spec.fold.name, "");
    fold.firstElementChild.addEventListener("toggle", () => paintFold());
  }
  const paintFold = () => {
    if (!fold) return;
    fold.hidden = spec.fold.show ? !spec.fold.show() : false;
    if (fold.hidden || !fold.firstElementChild.open) return;
    fold.querySelector(".more").innerHTML = spec.fold.html();
    spec.fold.draw?.(fold);
  };
  return {
    el, wired,
    update(change) {
      const single = view.range === 1;
      if (change === "inspect") { spec.inspect?.($); if (!single) line?.update(change); return; }
      el.classList.toggle("over-time", !single);
      if ($(".many")) $(".many").hidden = single || !line;
      spec.paint($, view.selected, single, change, wired);
      if (!single) line?.update(change);
      paintFold();
    },
  };
}

const METHOD = () => {
  const gap = (data.ready.get(view.selected)?.data_gaps ?? []).find((g) => g.startsWith("resting HR baseline"));
  return `<h2>How readiness is worked out</h2><p>It's a rule you can check, not a score. It asks for a trusted night scoring ${limits.sleep} or more, HRV inside its baseline band, resting heart rate no more than ${limits.resting_hr} bpm over its 30-day mean, and no recovery time left. One failed check is amber, two is red. One missing check leaves the call to the other three; two missing and there is no call.${gap ? ` ${upper(gap)}.` : ""} Not medical advice. Wrist readings are approximate.</p>`;
};


export function mountPage(host) {
  host.innerHTML = '<nav class="index" aria-label="Sections"></nav><div class="workspace"></div>';
  const [index, workspace] = host.children;
  const sections = new Map();
  for (const group of LAYOUT) {
    const made = group.map((spec) => { const s = section(spec); sections.set(spec.id, s); return s.el; });
    const shared = document.createElement("div");
    shared.className = `group ${group.length > 1 ? "slab" : `g-${group[0].id}`}`;
    shared.append(...made);
    workspace.append(shared);
  }
  const foot = document.createElement("footer");
  foot.className = "method";
  foot.innerHTML = "<div></div>";
  workspace.append(foot);
  const all = LAYOUT.flat();
  index.innerHTML = `<i aria-hidden="true"></i>${all.map((s) => `<a href="#${s.id}" data-to="${s.id}">${s.name}</a>`).join("")}`;
  index.addEventListener("click", (event) => {
    const link = event.target.closest("[data-to]");
    if (!link) return;
    event.preventDefault(); // the address holds the day, not the place on the page
    sections.get(link.dataset.to).el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  // The needle sits at whichever section holds the upper part of the window.
  const place = () => {
    const line = innerHeight * 0.34;
    const at = all.findLastIndex((s) => sections.get(s.id).el.getBoundingClientRect().top <= line);
    const on = scrollY + innerHeight >= document.documentElement.scrollHeight - 4 ? all.length - 1 : Math.max(0, at);
    index.style.setProperty("--at", on);
    index.querySelectorAll("a").forEach((a, i) => (i === on ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
  };
  addEventListener("scroll", place, { passive: true });
  return {
    update(change) {
      sections.forEach((s) => s.update(change));
      if (change !== "inspect") { foot.firstElementChild.innerHTML = METHOD(); place(); }
    },
    foot,
    /** Bring up the journal form, about a day, a kind and perhaps a session. */
    log(entry) {
      startEntry(entry);
      const { el, wired } = sections.get("journal");
      wired.quiet();
      wired.paintForm();
      el.scrollIntoView({ block: "start" });
      el.querySelector("[name=kind]:checked")?.focus({ preventScroll: true });
    },
  };
}

/** Questions for the coach, one per card that has something to ask about. */
export function asks(day) {
  const v = data.ready.get(day)?.verdict;
  const on = day === today() ? "today" : `on ${dateShort(day)}`;
  return [
    v?.colour === "insufficient_data" ? `What's missing from my readiness ${on}?` : `Why is my readiness ${SPOKEN[v?.colour]?.toLowerCase() ?? "what it is"} ${on}?`,
    day === today() ? "Should I train hard today?" : `How did my training in the seven days to ${dateShort(day)} compare with the seven before?`,
    `Explain my HRV reading for ${dateShort(day)}.`,
    `What changed in my sleep in the four weeks to ${dateShort(day)}?`,
  ];
}

export function toggleSession(id) { expanded = expanded === id ? null : id; refresh(); }
