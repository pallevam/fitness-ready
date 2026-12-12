// Which day is pinned, and which stretch of time is on screen. Every card reads it,
// and the address holds it, so a day survives a reload and can be shared.

import { data, ensureReady, ensureRows } from "./data.js";
import { addDays, daysBetween, daysEnding, today } from "./format.js";

export const RANGES = [1, 7, 28, 90]; // one day is drawn on the clock, the rest on the calendar

export const view = {
  selected: null,  // the pinned day
  inspect: null,   // the day under the pointer, if any
  range: 1,
  end: null,       // last day on the axis
  table: false,    // the tracks as rows of text
};

/** The day the readouts show: the one being inspected, else the pinned one. */
export const activeDay = () => view.inspect ?? view.selected;
export const windowDays = () => daysEnding(view.end, view.range);
/** The days a median or a coverage count speaks for: the axis, or four weeks behind a single day. */
export const contextDays = () => (view.range === 1 ? daysEnding(activeDay(), 28) : windowDays());

/** When the watch is a few days behind, the axis runs on to today and shows the hole. */
export function axisEnd() {
  const behind = daysBetween(data.latest, today());
  return behind > 0 && behind <= 7 ? today() : data.latest;
}

const listeners = new Set();
export const onView = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = (change) => listeners.forEach((listener) => listener(change));

const clamp = (day) => (day > data.latest ? data.latest : day < data.earliest ? data.earliest : day);

function reveal(day) {
  if (view.end == null || view.end > axisEnd()) view.end = axisEnd();
  if (day > view.end) view.end = day;
  if (daysBetween(day, view.end) >= view.range) view.end = addDays(day, view.range - 1);
  // A window that holds the latest day sits at the end of the axis.
  if (view.end >= data.latest) view.end = axisEnd();
  if (daysBetween(day, view.end) >= view.range) view.end = day;
}

let token = 0;
async function settle(change) {
  writeAddress();
  notify(change);
  const mine = ++token;
  // The axis, and the four weeks behind the pinned day that the summaries count.
  const days = [...new Set([...windowDays(), ...daysEnding(view.selected, 28)])].sort();
  const first = addDays(days[0], -70);
  const missing = days.some((d) => !data.ready.has(d) && d >= data.earliest && d <= data.latest)
    || (first < data.from && data.from > data.earliest);
  if (!missing) return;
  await Promise.all([ensureRows(days[0]), ensureReady(days)]);
  if (mine === token) notify("data");
}

export function select(day) {
  view.selected = clamp(day);
  view.inspect = null;
  reveal(view.selected);
  return settle("day");
}
export function setRange(range) {
  view.range = range;
  if (range === 1) view.table = false;
  view.end = axisEnd();
  reveal(view.selected);
  return settle("window");
}
/** Move the axis, and the pinned day with it. */
export function shiftWindow(days) {
  const end = addDays(view.end, days);
  const limit = axisEnd();
  const floor = addDays(data.earliest, view.range - 1);
  const next = end > limit ? limit : end < floor ? (floor > limit ? limit : floor) : end;
  const moved = daysBetween(view.end, next);
  view.end = next;
  view.selected = clamp(addDays(view.selected, moved));
  if (daysBetween(view.selected, view.end) >= view.range) view.selected = addDays(view.end, 1 - view.range);
  return settle("window");
}
export const atStart = () => daysBetween(data.earliest, view.end) < view.range;
export const atEnd = () => view.end >= axisEnd();

export function inspect(day) {
  if (day != null) day = clamp(day);
  if (day === view.inspect) return;
  view.inspect = day === view.selected ? null : day;
  notify("inspect");
}
export const refresh = () => notify("data");
export function toggleTable() {
  view.table = !view.table;
  notify("window");
}

// ----------------------------------------------------------------- address

export function address(day = view.selected) {
  const query = new URLSearchParams();
  // The latest day is left out, so a bookmark opens on whatever is latest then.
  if (day && day !== data.latest) query.set("day", day);
  if (view.range !== 1) query.set("range", view.range);
  return query.size ? `#/?${query}` : "#/";
}
function writeAddress() {
  if (location.hash !== address()) history.replaceState(null, "", address());
}
export function readAddress() {
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const day = params.get("day");
  const range = Number(params.get("range"));
  view.range = RANGES.includes(range) ? range : 1;
  view.selected = clamp(/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ? day : data.latest);
  view.end = axisEnd();
  reveal(view.selected);
  return settle("window");
}
