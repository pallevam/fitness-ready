// Chart primitives. Everything is drawn at its real pixel width, so strokes and
// text never stretch, and redrawn when that width changes.

import { esc } from "./format.js";

export const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
export const n1 = (n) => Math.round(n * 10) / 10;

export function ticks(lo, hi, count = 3, steps = [1, 2, 5, 10, 20, 25, 50, 100]) {
  const step = steps.find((s) => (hi - lo) / s <= count) ?? steps.at(-1);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}

/**
 * The stretch of values worth a scale. One reading far outside the rest would
 * flatten every other, so anything beyond three times the middle spread is left off
 * the scale, and drawn at its edge with its figure (see `offScale`).
 */
export function domain(values, { floor = 3, include = [] } = {}) {
  const sorted = values.slice().sort((a, b) => a - b);
  const q = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
  const spread = Math.max(floor, q(0.75) - q(0.25)) * 3;
  const inside = sorted.filter((v) => v >= q(0.25) - spread && v <= q(0.75) + spread);
  const all = [...inside, ...include.filter((v) => v != null)];
  return [Math.min(...all), Math.max(...all)];
}
/** A reading off the scale: an arrow at the edge it left by, and what it was. */
export function offScale(x, v, { lo, hi, top, floor, w, text = v }) {
  if (v >= lo && v <= hi) return "";
  const up = v > hi;
  const y = up ? top : floor - 2;
  const right = x > w - 48;
  return `<path class="off" d="M${n1(x - 4.5)} ${n1(y + (up ? 7 : -7))}h9l-4.5 ${up ? -7 : 7}Z"/>`
    + label(x + (right ? -8 : 8), y + (up ? 9 : 0), text, { cls: "off-text", anchor: right ? "end" : "start" });
}

/** A line through `points`; null breaks it, so a missed night is never bridged. */
export function linePath(points) {
  let d = "", pen = false;
  for (const p of points) {
    if (p == null) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${n1(p[0])} ${n1(p[1])}`;
    pen = true;
  }
  return d;
}

let patternId = 0;
/** Hatching means the watch recorded it badly, or not at all. */
export function hatch(ink = "var(--ink-3)") {
  const id = `hatch${++patternId}`;
  return {
    fill: `url(#${id})`,
    defs: `<defs><pattern id="${id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V4" stroke="${ink}" stroke-width="1.5"/></pattern></defs>`,
  };
}

export const rect = (x, y, w, h, attrs) =>
  `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0.5, w))}" height="${n1(Math.max(0, h))}" ${attrs}/>`;
export const rule = (x0, x1, y, cls) => `<path class="${cls}" d="M${n1(x0)} ${Math.round(y) + 0.5}H${n1(x1)}"/>`;
export const label = (x, y, text, { cls = "", anchor = "start" } = {}) =>
  `<text class="ax ${cls}" x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}">${esc(text)}</text>`;
/** No reading: a dash on the floor of the track. */
export const absent = (x, y, slot) => {
  const half = Math.min(4, slot * 0.28);
  return `<path class="absent" d="M${n1(x - half)} ${n1(y)}H${n1(x + half)}"/>`;
};
export const diamond = (x, y, r = 4.5) => `M${n1(x)} ${n1(y - r)}l${r} ${r}-${r} ${r}-${r}-${r}Z`;

// ------------------------------------------------------- charts of their own

const draws = new WeakMap();
const resizer = new ResizeObserver((entries) => entries.forEach((e) => paint(e.target)));

/** `draw(width)` returns { svg, height, points: [{ x, y, tip }] }. */
export function chart(host, draw) {
  if (!host) return;
  draws.set(host, draw);
  delete host.dataset.width;
  resizer.observe(host);
  paint(host); // a host with no width yet, such as a hidden panel, waits for the observer
}

function paint(host) {
  const draw = draws.get(host);
  if (!draw || !host.isConnected) { resizer.unobserve(host); return; }
  const width = Math.floor(host.clientWidth);
  if (!width || host.dataset.width === String(width)) return;
  host.dataset.width = width;
  const { svg, points } = draw(width);
  host.innerHTML = svg;
  if (points?.length) bindTips(host, points);
}

function bindTips(host, points) {
  let at = -1;
  const show = (i) => {
    at = i;
    const box = host.getBoundingClientRect();
    showTip(points[i].tip, box.left + points[i].x, box.top + points[i].y);
    host.querySelectorAll("[data-i]").forEach((el) => el.classList.toggle("lit", Number(el.dataset.i) === i));
  };
  const clear = () => { at = -1; hideTip(); host.querySelectorAll(".lit").forEach((el) => el.classList.remove("lit")); };
  const nearest = (event) => {
    const x = event.clientX - host.getBoundingClientRect().left;
    return points.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best), 0);
  };
  host.onpointermove = (event) => show(nearest(event));
  host.onpointerdown = host.onpointermove;
  host.onpointerleave = clear;
  host.onblur = clear;
  host.onfocus = () => { if (host.matches(":focus-visible")) show(points.length - 1); };
  host.onkeydown = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    show(Math.min(points.length - 1, Math.max(0, (at < 0 ? points.length : at) + step)));
  };
}

const tip = document.getElementById("tip");
export function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.classList.add("on");
  // Kept inside the window, and below the mark when there is no room above it.
  const half = tip.offsetWidth / 2 + 8;
  const above = y - tip.offsetHeight - 12 > 4;
  tip.style.left = `${Math.min(innerWidth - half, Math.max(half, x))}px`;
  tip.style.top = `${above ? y - tip.offsetHeight - 10 : y + 14}px`;
}
export const hideTip = () => tip.classList.remove("on");

// -------------------------------------------------------------- small marks

/**
 * A reading against its own reference. The heavy stretch of the rail is what the
 * rubric accepts; the needle is the reading. `fill` draws from zero to the reading,
 * for a quantity that counts down.
 */
export function reference({ min, max, ok, at, result, marks = [], fill = false, from = null, sign = false }) {
  const pos = (v) => n1(Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100)));
  const span = fill || from != null ? [Math.min(from ?? min, at), Math.max(from ?? min, at)] : null;
  return `<div class="ref ${result}" aria-hidden="true"><i class="rail"></i>${
    ok ? `<i class="ok" style="left:${pos(ok[0])}%;width:${n1(pos(ok[1]) - pos(ok[0]))}%"></i>` : ""}${
    span ? `<i class="fill" style="left:${pos(span[0])}%;width:${n1(pos(span[1]) - pos(span[0]))}%"></i>` : ""}<i class="needle" style="left:${pos(at)}%"></i>${
    marks.map((m) => `<span style="left:${pos(m)}%">${sign && m > 0 ? `+${m}` : m}</span>`).join("")}</div>`;
}

// The verdict as its four checks, top to bottom in the order of the rows: filled
// passed, open failed, dotted missing. Colour only repeats what the shape says.
export const CHECKS = ["sleep", "hrv", "resting_hr", "recovery"];
export function verdictMark(verdict, { x = 0, y = 0, w = 14, h = 32 } = {}) {
  const gap = 2;
  const each = (h - gap * 3) / 4;
  const colour = verdict ? verdict.colour : "none";
  return `<g class="verdict ${colour}">${CHECKS.map((name, i) => {
    const top = y + i * (each + gap);
    if (!verdict) return `<path class="v-none" d="M${n1(x)} ${n1(top + each / 2)}h${n1(w)}"/>`;
    const result = verdict.failed.includes(name) ? "fail" : verdict.missing.includes(name) ? "missing" : "pass";
    if (result === "pass") return rect(x, top, w, each, 'class="v-pass"');
    if (result === "missing") return `<path class="v-missing" d="M${n1(x)} ${n1(top + each / 2)}h${n1(w)}"/>`;
    return rect(x + 0.6, top + 0.6, w - 1.2, each - 1.2, 'class="v-fail"');
  }).join("")}</g>`;
}

const STATUS = {
  pass: ['<path d="M2 6.5 5 9.5 10.5 2.5"/>', "Pass"],
  fail: ['<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>', "Fail"],
  missing: ['<path d="M1.5 6h9" stroke-dasharray="2 1.6"/>', "Missing"],
};
/** A pass is only a tick: the word is kept for what needs reading. */
export const status = (result) => {
  const [path, name] = STATUS[result] ?? STATUS.missing;
  return `<span class="status ${result}"><svg viewBox="0 0 12 12" aria-hidden="true">${path}</svg><span class="${result === "pass" ? "sr" : ""}">${name}</span></span>`;
};
