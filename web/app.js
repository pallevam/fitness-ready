// Ready. Boots the data, then hands it to one page under one dial.
//
//   format.js    days, durations, names
//   data.js      rows from the tools, kept by date
//   insights.js  plain summaries of those rows
//   words.js     what the numbers say, in sentences
//   view.js      which day, and which stretch of time
//   charts.js    drawing primitives
//   mark.js      the Ready mark
//   dial.js      the day, tuned like a radio, and how much time to show
//   timeline.js  tracks of days with one cursor through them
//   tracks.js    what can be loaded into a timeline
//   cards.js     the seven sections
//   coach.js     the panel that talks to the agent

import { wireCoach } from "./coach.js";
import { boot, coverage, data, reloadJournal, vendor } from "./data.js";
import { ago, dateShort, daysBetween, esc, today } from "./format.js";
import { mountPage, toggleSession } from "./cards.js";
import { dial } from "./dial.js";
import { mark } from "./mark.js";
import { timelineKey } from "./timeline.js";
import { contextDays, onView, readAddress, refresh, select, view } from "./view.js";

const $ = (sel) => document.querySelector(sel);
$(".brand").innerHTML = `${mark(22)}<span>Ready</span>`;
const host = $("#page"), bar = $("#bar"), sync = $("#sync"), facts = $("#syncFacts");
let page = null, paintBar = null;

// How old the data is, in a line; the five dates that can be confused, on demand.
function paintSync() {
  const age = daysBetween(data.latest, today());
  const night = data.sleep.get(data.latest)?.total_min != null;
  const beat = data.hrv.get(data.latest)?.last_night_avg != null;
  const partial = !night || !beat;
  sync.className = `sync ${age > 1 ? "stale" : partial ? "partial" : ""}`;
  sync.innerHTML = `<i aria-hidden="true"></i><span><span class="long">${vendor()} data</span><span class="short">Data</span></span> <b>${age === 0 ? "to today" : age === 1 ? "to yesterday" : `${age} days behind`}${partial && age <= 1 ? ", part synced" : ""}</b>`;
  const days = contextDays().filter((d) => d >= data.earliest && d <= data.latest);
  const c = coverage(days);
  const has = (ok) => (ok ? "Recorded" : "Not yet");
  facts.innerHTML = `<h2>What this page is reading</h2><dl class="facts">
    <div><dt>Today</dt><dd>${dateShort(today())}</dd></div>
    <div><dt>Latest day recorded</dt><dd>${dateShort(data.latest)}<span>${ago(data.latest)}</span></dd></div>
    <div><dt>Day shown</dt><dd>${dateShort(view.selected)}</dd></div>
    <div><dt>Last loaded here</dt><dd>${data.health.loaded_at ? `${dateShort(data.health.loaded_at)}, ${data.health.loaded_at.slice(11, 16)}` : "Unknown"}<span>The watch syncs to ${esc(vendor())} on its own schedule</span></dd></div>
    <div><dt>Latest night</dt><dd>Sleep ${has(night).toLowerCase()}, HRV ${has(beat).toLowerCase()}</dd></div></dl>
    <h3>${view.range === 1 ? "The four weeks to this day" : "Days on the axis"}</h3><dl class="facts">
    <div><dt>Daily readings</dt><dd>${c.daily} of ${c.days}</dd></div>
    <div><dt>Nights</dt><dd>${c.sleep} of ${c.days}${c.flagged ? `<span>${c.flagged} flagged by the watch</span>` : ""}</dd></div>
    <div><dt>HRV</dt><dd>${c.hrv} of ${c.days}</dd></div></dl>`;
}

// The canvas takes a trace of the pinned day's verdict. It waits for the day to settle,
// so running along the dial doesn't flicker, and it can be turned off at the foot of the
// page. The words and the mark always say the same thing.
const AIR = "ready.air";
const airOn = () => { try { return localStorage.getItem(AIR) !== "off"; } catch { return true; } };
let airTimer = null;
function paintAir(now = false) {
  clearTimeout(airTimer);
  const set = () => { document.documentElement.dataset.air = (airOn() && data.ready.get(view.selected)?.verdict.colour) || "neutral"; };
  if (now) set(); else airTimer = setTimeout(set, 240);
}
function offerAir() {
  page.foot.insertAdjacentHTML("beforeend", `<label class="air-choice"><input type="checkbox" ${airOn() ? "checked" : ""}> Let the background follow the day's readiness</label>`);
  page.foot.querySelector(".air-choice input").addEventListener("change", (event) => {
    try { localStorage.setItem(AIR, event.target.checked ? "on" : "off"); } catch { /* private mode: it holds for this visit */ }
    paintAir(true);
  });
}

function paint(change) {
  paintBar();
  if (change !== "inspect") { paintSync(); paintAir(!document.documentElement.dataset.air); }
  page.update(change);
}

function fatal(title, message, remedy) {
  host.innerHTML = `<div class="fatal"><h1>${title}</h1><p>${esc(message)}</p><p>${remedy}</p></div>`;
}

host.addEventListener("click", (event) => {
  const session = event.target.closest("[data-session-open]");
  if (session) {
    const id = Number(session.dataset.sessionOpen);
    toggleSession(id);
    host.querySelector(`[data-session-open="${id}"]`)?.focus();
    return;
  }
  const log = event.target.closest("[data-log]");
  if (log) {
    page.log({ day: log.dataset.log, kind: log.dataset.kind, session: log.dataset.session ? Number(log.dataset.session) : null });
    return;
  }
  const pick = event.target.closest("[data-pick-day]");
  if (pick) select(pick.dataset.pickDay);
});

// The arrow keys move the cursor from anywhere that isn't already using them.
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || !data.latest) return;
  if (event.target.closest("input, textarea, select, [role=slider], [popover], .coach") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) return;
  timelineKey(event);
});
window.addEventListener("hashchange", () => readAddress());
window.addEventListener("popstate", () => readAddress());

async function start() {
  try {
    await boot();
  } catch (error) {
    fatal("The data isn't reachable", error.message, "Start the tools server with <code>make serve</code> (or <code>docker compose up -d</code>), then reload.");
    return;
  }
  if (!data.latest) {
    fatal("Nothing recorded yet", "The server is running, but its database has no days in it.", "Load an export with <code>make load</code>, or pull from Garmin with <code>make load-api</code>, then reload.");
    return;
  }
  bar.hidden = false;
  paintBar = dial(bar);
  page = mountPage(host);
  offerAir();
  onView(paint);
  wireCoach({ onReply: () => reloadJournal().then(refresh, () => { /* the page keeps what it had */ }) });
  await readAddress();
}
start();
