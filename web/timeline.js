// The Performance Timeline: one horizontal axis of days, any number of tracks, and
// a single cursor through all of them.
//
// Each row is a reading and its history. The left side reads whatever day the
// cursor is on; the right side draws that measure across the window. Hover to
// inspect a day, click or tap to pin it, arrow keys to step.
//
// A row is { id, name, height, read(day), draw(g), cell(day), about?(day) }:
//   read  -> { value, unit, ref, sub, alert, status } or { html }
//   draw  -> SVG, given g = { w, h, gut, slot, bar, days, x(i), rows(map) }
//   cell  -> the same reading as plain text, for the table
//   about -> { text, source, page, ask }

import { status, verdictMark } from "./charts.js";
import { data } from "./data.js";
import { addDays, dateShort, dayOfMonth, esc, monthShort, weekdayOf, weekdayShort } from "./format.js";
import { activeDay, inspect, select, view, windowDays } from "./view.js";

const AXIS = { label: 14, marks: 24, markHeight: 34 };
const stepDay = (n) => select(addDays(view.selected, n));

/** Keys that move the cursor. Returns true when it used the event. */
export function timelineKey(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  const move = {
    ArrowLeft: event.shiftKey ? -7 : -1, ArrowRight: event.shiftKey ? 7 : 1, PageUp: -7, PageDown: 7,
  }[event.key];
  if (move) stepDay(move);
  else if (event.key === "Home") select(windowDays()[0]);
  else if (event.key === "End") select(data.latest);
  else if (event.key === "Escape" && view.inspect) inspect(null);
  else return false;
  event.preventDefault();
  return true;
}

export function timeline(host, { label, rows, key = "", speak, marks = false }) {
  const axisHeight = marks ? 66 : 24; // the verdict of each day, where the card is about it
  let open = null;
  let geometry = null;

  host.innerHTML = `<section class="timeline" aria-label="${esc(label)}">
    <div class="head"><span></span><div class="axis" tabindex="0" role="slider" aria-label="Day, ${esc(label.toLowerCase())}" aria-orientation="horizontal"></div></div>
    <div class="rows">${rows.map((row) => `<div class="row ${row.kind ?? ""} ${row.height > 100 ? "deep" : ""}" data-row="${row.id}">
      <div class="read"></div><div class="track" style="height:${row.height}px"></div><div class="about" hidden></div></div>`).join("")}</div>
    <div class="table" hidden></div>
    <div class="plane" aria-hidden="true"><i class="ghost"></i><i class="cursor"></i><span class="flag"></span></div>
    <p class="key"></p>
  </section>`;

  const root = host.firstElementChild;
  const $ = (sel) => root.querySelector(sel);
  const axis = $(".axis"), plane = $(".plane"), cursor = $(".cursor"), ghost = $(".ghost"), flag = $(".flag");
  const rowEl = new Map([...root.querySelectorAll(".row")].map((el) => [el.dataset.row, el]));

  // -------------------------------------------------------------- readouts

  function readRow(row) {
    const day = activeDay();
    const el = rowEl.get(row.id).firstElementChild;
    const r = row.read(day) ?? {};
    const expanded = open === row.id;
    const name = row.about
      ? `<button class="row-name" type="button" data-about="${row.id}" aria-expanded="${expanded}">${esc(row.name)}</button>`
      : `<span class="row-name">${esc(row.name)}</span>`;
    el.className = `read ${r.html ? "free" : ""}`;
    el.innerHTML = `<div class="r-name">${name}${r.status ? status(r.status[0]) : ""}</div>${
      r.html ?? `<p class="r-value ${r.value == null ? "none" : ""}">${r.value ?? "–"}${r.unit && r.value != null ? `<small>${r.unit}</small>` : ""}</p>
      <div class="r-more">${r.sub ? `<p>${r.sub}</p>` : ""}${r.alert ? `<p class="alert">${r.alert}</p>` : ""}</div>`}`;
  }

  function readAll() {
    rows.forEach(readRow);
    const days = windowDays();
    axis.setAttribute("aria-valuemin", 0);
    axis.setAttribute("aria-valuemax", days.length - 1);
    axis.setAttribute("aria-valuenow", Math.max(0, days.indexOf(view.selected)));
    axis.setAttribute("aria-valuetext", `${dateShort(view.selected)}. ${speak(view.selected)}`);
  }

  function paintAbout() {
    for (const row of rows) {
      const el = rowEl.get(row.id).querySelector(".about");
      el.hidden = open !== row.id;
      if (el.hidden) { el.innerHTML = ""; continue; }
      const a = row.about(view.selected);
      el.innerHTML = `<p>${a.text}</p><dl><div><dt>Source</dt><dd>${a.source}</dd></div>${a.basis ? `<div><dt>Coverage</dt><dd>${a.basis}</dd></div>` : ""}</dl>
        <div class="acts">${a.ask ? `<button class="text" type="button" data-ask="${esc(a.ask)}" data-day="${view.selected}">Ask about this reading</button>` : ""}</div>`;
    }
  }

  // ---------------------------------------------------------------- tracks

  function paintTracks(change) {
    const width = Math.floor(axis.clientWidth);
    if (view.range === 1) return; // a single day has no axis of days
    if (!width || view.table) { placeCursor(change); return; }
    const days = windowDays();
    const gut = width < 480 ? 30 : 40;
    const w = width - gut;
    const slot = w / days.length;
    const x = (i) => slot * (i + 0.5);
    const bar = Math.max(2, Math.min(22, slot * (slot > 20 ? 0.5 : 0.66)));
    geometry = { width, w, gut, slot, bar, days, x };

    // Mondays rule the axis; days the watch hasn't reached are left blank and named.
    const mondays = days.length > 7 ? days.flatMap((d, i) => (weekdayOf(d) === 0 && i ? [slot * i] : [])) : [];
    const firstUnsynced = days.findIndex((d) => d > data.latest);
    const grid = (h) => mondays.map((mx) => `<path class="monday" d="M${Math.round(mx) + 0.5} 0V${h}"/>`).join("")
      + (firstUnsynced > 0 ? `<rect class="unsynced" x="${slot * firstUnsynced}" y="0" width="${w - slot * firstUnsynced}" height="${h}"/>` : "");

    axis.innerHTML = `<svg width="${width}" height="${axisHeight}" aria-hidden="true">${grid(axisHeight)}${axisLabels(days, slot, x)}${
      days.map((d, i) => {
        if (!marks || d > data.latest) return "";
        const markWidth = Math.max(2.5, Math.min(16, slot * 0.64));
        return verdictMark(data.ready.get(d)?.verdict, { x: x(i) - markWidth / 2, y: AXIS.marks, w: markWidth, h: AXIS.markHeight });
      }).join("")}${firstUnsynced > 0 ? `<text class="ax" x="${slot * firstUnsynced + (w - slot * firstUnsynced) / 2}" y="${marks ? AXIS.marks + 21 : AXIS.label}" text-anchor="middle">${(w - slot * firstUnsynced) > 64 ? "Not synced" : ""}</text>` : ""}</svg>`;

    for (const row of rows) {
      const track = rowEl.get(row.id).children[1];
      const g = { ...geometry, h: row.height, selected: () => view.selected };
      track.innerHTML = `<svg width="${width}" height="${row.height}" role="img" aria-label="${esc(row.name)} over ${days.length} days">${grid(row.height)}${row.draw(g)}</svg>`;
    }
    placeCursor(change);
  }

  function axisLabels(days, slot, x) {
    const daily = slot >= 22;
    return days.map((d, i) => {
      const first = i === 0 || dayOfMonth(d) === 1;
      if (days.length === 7) return `<text class="ax" x="${x(i)}" y="${AXIS.label}" text-anchor="middle">${weekdayShort(d)} ${dayOfMonth(d)}</text>`;
      if (daily) {
        const text = first && slot >= 40 ? `${dayOfMonth(d)} ${monthShort(d)}` : `${dayOfMonth(d)}`;
        return `<text class="ax ${weekdayOf(d) > 4 ? "weekend" : ""}" x="${x(i)}" y="${AXIS.label}" text-anchor="middle">${text}</text>`;
      }
      const every = slot * 7 >= 44 ? 7 : 14;
      const week = Math.floor((Date.parse(`${d}T00:00:00Z`) / 86400000 + 3) / 7);
      return weekdayOf(d) === 0 && (every === 7 || week % 2 === 0) && slot * (days.length - i) > 34
        ? `<text class="ax" x="${slot * i + 3}" y="${AXIS.label}">${dayOfMonth(d)} ${monthShort(d)}</text>` : "";
    }).join("");
  }

  // It glides only from one pinned day to the next; on a resize it is simply there.
  function placeCursor(change) {
    plane.classList.toggle("glide", change === "day");
    plane.hidden = view.table || !geometry;
    if (plane.hidden) return;
    const box = root.getBoundingClientRect();
    const at = axis.getBoundingClientRect();
    const end = $(".rows").getBoundingClientRect().bottom;
    Object.assign(plane.style, {
      left: `${at.left - box.left - root.clientLeft}px`, top: `${at.top - box.top - root.clientTop}px`, width: `${geometry.w}px`, height: `${end - at.top}px`,
    });
    const put = (el, day) => {
      const i = geometry.days.indexOf(day);
      el.hidden = i < 0;
      if (i >= 0) { el.style.setProperty("--x", `${geometry.x(i)}px`); el.style.setProperty("--slot", `${Math.max(6, geometry.slot)}px`); }
      return i;
    };
    put(cursor, view.selected);
    put(ghost, view.inspect);
    const shown = activeDay();
    const i = put(flag, shown);
    // Where every day is numbered the flag is one of those numbers, lit; elsewhere it names the date.
    flag.textContent = geometry.days.length === 7 ? `${weekdayShort(shown)} ${dayOfMonth(shown)}`
      : geometry.slot >= 22 ? `${dayOfMonth(shown)}` : `${dayOfMonth(shown)} ${monthShort(shown)}`;
    flag.classList.toggle("ghosted", view.inspect != null);
    if (i >= 0) clearUnderFlag(geometry.x(i));
  }

  /** Set the flag at `x`. A label half under it reads as a different one, so it steps aside. */
  function clearUnderFlag(x) {
    const half = flag.offsetWidth / 2;
    const middle = Math.min(geometry.w + geometry.gut - half, Math.max(half, x));
    flag.style.setProperty("--x", `${middle}px`);
    for (const text of axis.querySelectorAll("text")) {
      const start = Number(text.getAttribute("x")) - (text.getAttribute("text-anchor") === "middle" ? text.textContent.length * 3.6 : 0);
      const clash = Number(text.getAttribute("y")) === AXIS.label && start < middle + half + 2 && start + text.textContent.length * 7.2 > middle - half - 2;
      text.setAttribute("visibility", clash ? "hidden" : "visible");
    }
  }

  // ----------------------------------------------------------------- table

  function paintTable() {
    $(".table").hidden = !view.table;
    $(".rows").hidden = view.table;
    if (!view.table) return;
    const cells = rows.filter((r) => r.cell);
    const days = windowDays().filter((d) => d <= data.latest).reverse();
    $(".table").innerHTML = `<table><thead><tr><th scope="col">Day</th>${speak.column ? `<th scope="col">${speak.column}</th>` : ""}${cells.map((r) => `<th scope="col">${esc(r.name)}</th>`).join("")}</tr></thead><tbody>${
      days.map((d) => `<tr ${d === view.selected ? 'aria-current="date"' : ""}><th scope="row"><button class="text" type="button" data-pick="${d}">${dateShort(d)}</button></th>${speak.column ? `<td>${esc(speak.cell(d))}</td>` : ""}${cells.map((r) => `<td>${r.cell(d)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }

  function paintKey() {
    $(".key").innerHTML = view.table ? "" : typeof key === "function" ? key(windowDays()) : key;
    $(".key").hidden = !$(".key").innerHTML;
    root.classList.toggle("tabular", view.table);
  }

  // ----------------------------------------------------------------- input

  root.addEventListener("click", (event) => {
    const hit = (sel) => event.target.closest(sel);
    let el;
    if ((el = hit("[data-pick]"))) select(el.dataset.pick);
    else if ((el = hit("[data-about]"))) {
      const id = el.dataset.about;
      open = open === id ? null : id;
      paintAbout();
      root.querySelectorAll("[data-about]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.about === open)));
      placeCursor();
    }
  });

  const dayAt = (event) => {
    if (!geometry) return null;
    const i = Math.floor((event.clientX - axis.getBoundingClientRect().left) / geometry.slot);
    const day = geometry.days[Math.min(geometry.days.length - 1, Math.max(0, i))];
    return day > data.latest || day < data.earliest ? null : day;
  };
  const onTrack = (event) => event.target.closest(".track, .axis");
  let pressed = false;
  root.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" && !pressed) return;
    inspect(onTrack(event) || pressed ? dayAt(event) : null);
  });
  root.addEventListener("pointerdown", (event) => {
    if (!onTrack(event) || event.button) return;
    pressed = true;
    inspect(dayAt(event));
  });
  root.addEventListener("pointerup", (event) => {
    if (!pressed) return;
    pressed = false;
    const day = dayAt(event);
    if (day) select(day);
  });
  // A vertical swipe is a scroll: the browser takes it back, and nothing is pinned.
  root.addEventListener("pointercancel", () => { pressed = false; inspect(null); });
  root.addEventListener("pointerleave", () => { if (!pressed) inspect(null); });
  axis.addEventListener("keydown", (event) => { if (timelineKey(event)) event.stopPropagation(); });

  const observer = new ResizeObserver(() => paintTracks());
  observer.observe(axis);
  observer.observe($(".rows"));

  return {
    update(change) {
      if (change === "inspect") { readAll(); placeCursor(); return; }
      readAll();
      paintKey();
      paintAbout();
      paintTable();
      paintTracks(change);
    },
    destroy: () => observer.disconnect(),
  };
}
