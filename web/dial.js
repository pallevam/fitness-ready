// The control surface: a tuning dial for the day, and how much time to show.
//
// The needle stays still and the days run under it, as on a radio. Drag the scale,
// click a day on it, or use the arrow keys; every section below follows.

import { data } from "./data.js";
import { addDays, ago, dateLong, dayNumber, daysBetween, isoDay, today, upper, weekdayOf } from "./format.js";
import { timelineKey } from "./timeline.js";
import { activeDay, atEnd, atStart, inspect, RANGES, select, setRange, shiftWindow, toggleTable, view } from "./view.js";

const STEP = 11;   // pixels a day
const REACH = 46;  // days drawn either side of the needle
const ARROW = { back: "M9.5 3 4.5 8l5 5", on: "M6.5 3l5 5-5 5" };
const arrow = (d) => `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;

/** Which day this is, in relation to now and to the last sync. */
const relation = (day) => {
  if (day === data.latest) return daysBetween(day, today()) === 0 ? "Today" : `Latest reading, ${ago(day)}`;
  return upper(ago(day));
};

export function dial(host) {
  host.innerHTML = `<div class="dial">
      <button class="icon" type="button" data-step="-1" aria-label="Previous day">${arrow(ARROW.back)}</button>
      <div class="tuner"><p class="day" aria-live="polite"><b></b><span></span></p>
        <div class="scale-window" role="slider" tabindex="0" aria-label="Day"><svg height="18" aria-hidden="true"></svg><i></i></div></div>
      <button class="icon" type="button" data-step="1" aria-label="Next day">${arrow(ARROW.on)}</button>
    </div>
    <div class="tools">
      <button class="text latest" type="button" aria-label="Back to the latest day">Latest</button>
      <button class="text" type="button" data-table aria-pressed="false">Table</button>
      <div class="pager"><button class="icon" type="button" data-shift="-1" aria-label="Earlier">${arrow(ARROW.back)}</button><button class="icon" type="button" data-shift="1" aria-label="Later">${arrow(ARROW.on)}</button></div>
      <div class="ranges" role="group" aria-label="Days shown">${RANGES.map((r) => `<button type="button" data-range="${r}" aria-label="${r} ${r === 1 ? "day" : "days"}">${r}</button>`).join("")}<span aria-hidden="true"></span></div>
    </div>`;
  const $ = (sel) => host.querySelector(sel);
  const [name, when] = host.querySelectorAll(".day > *");
  const tuner = $(".scale-window"), scale = $(".scale-window svg");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let drawn = null;

  function paintScale(day) {
    if (drawn === day) return;
    const from = drawn;
    drawn = day;
    const width = (REACH * 2 + 1) * STEP;
    scale.setAttribute("width", width);
    scale.innerHTML = Array.from({ length: REACH * 2 + 1 }, (_, i) => {
      const d = isoDay(dayNumber(day) + i - REACH);
      const x = (i + 0.5) * STEP;
      if (d > data.latest || d < data.earliest) return `<path class="beyond" d="M${x} 13v2"/>`;
      return `<path ${weekdayOf(d) === 0 ? 'class="week"' : ""} d="M${x} ${weekdayOf(d) === 0 ? 4 : 9}V15"/>`;
    }).join("");
    // The scale starts where it was and slides to where it is.
    const moved = from ? daysBetween(from, day) : 0;
    if (moved && Math.abs(moved) < REACH / 2 && !still.matches) {
      scale.animate([{ transform: `translateX(${moved * STEP}px)` }, { transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,0,.1,1)" });
    }
  }

  host.addEventListener("click", (event) => {
    const hit = (sel) => event.target.closest(sel);
    if (hit("[data-step]")) select(addDays(view.selected, Number(hit("[data-step]").dataset.step)));
    else if (hit(".latest")) select(data.latest);
    else if (hit("[data-range]")) setRange(Number(hit("[data-range]").dataset.range));
    else if (hit("[data-shift]")) shiftWindow(Number(hit("[data-shift]").dataset.shift) * { 7: 7, 28: 14, 90: 45 }[view.range]);
    else if (hit("[data-table]")) toggleTable();
  });

  let drag = null;
  tuner.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    drag = { x: event.clientX, day: view.selected, moved: false };
    tuner.setPointerCapture(event.pointerId);
  });
  const clampDay = (day) => (day > data.latest ? data.latest : day < data.earliest ? data.earliest : day);
  const under = (event) => clampDay(addDays(drag.day, -Math.round((event.clientX - drag.x) / STEP)));
  tuner.addEventListener("pointermove", (event) => {
    if (!drag) return;
    if (Math.abs(event.clientX - drag.x) > 4) drag.moved = true;
    if (drag.moved) inspect(under(event));
  });
  tuner.addEventListener("pointerup", (event) => {
    if (!drag) return;
    const box = tuner.getBoundingClientRect();
    const day = drag.moved ? under(event) : clampDay(addDays(drag.day, Math.round((event.clientX - box.left - box.width / 2) / STEP)));
    drag = null;
    select(day);
  });
  tuner.addEventListener("pointercancel", () => { drag = null; inspect(null); });
  tuner.addEventListener("keydown", (event) => { if (timelineKey(event)) event.stopPropagation(); });

  return () => {
    const day = activeDay();
    name.textContent = dateLong(day);
    when.textContent = view.inspect ? "Release or click to keep" : relation(day);
    $(".dial").classList.toggle("past", day !== today());
    $(".dial").classList.toggle("inspecting", view.inspect != null);
    paintScale(day);
    tuner.setAttribute("aria-valuemin", dayNumber(data.earliest));
    tuner.setAttribute("aria-valuemax", dayNumber(data.latest));
    tuner.setAttribute("aria-valuenow", dayNumber(view.selected));
    tuner.setAttribute("aria-valuetext", `${dateLong(view.selected)}. ${relation(view.selected)}`);
    $('[data-step="1"]').disabled = view.selected >= data.latest;
    $('[data-step="-1"]').disabled = view.selected <= data.earliest;
    $(".latest").hidden = view.selected === data.latest;
    host.querySelectorAll("[data-range]").forEach((b, i) => {
      const on = Number(b.dataset.range) === view.range;
      b.setAttribute("aria-pressed", String(on));
      if (on) $(".ranges").style.setProperty("--at", i);
    });
    $(".pager").hidden = $("[data-table]").hidden = view.range === 1;
    $('[data-shift="-1"]').disabled = atStart();
    $('[data-shift="1"]').disabled = atEnd();
    $("[data-table]").setAttribute("aria-pressed", String(view.table));
  };
}
