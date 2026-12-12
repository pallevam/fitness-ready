// Days are ISO strings, and arithmetic on them is in UTC day numbers, so neither a
// clock change nor the browser's time zone can move a reading to another date.

const DAY_MS = 86400000;
export const dayNumber = (iso) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const isoDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoDay(dayNumber(iso) + n);
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
export const weekdayOf = (iso) => (dayNumber(iso) + 3) % 7; // 0 is Monday
export const daysEnding = (end, count) => Array.from({ length: count }, (_, i) => addDays(end, i - count + 1));
export const today = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

const formatters = new Map();
const fmt = (iso, key, options) => {
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }));
  return formatters.get(key).format(new Date(dayNumber(iso) * DAY_MS)).replace(",", "");
};
export const dateLong = (iso) => fmt(iso, "long", { weekday: "long", day: "numeric", month: "long" });
export const dateShort = (iso) => fmt(iso, "short", { weekday: "short", day: "numeric", month: "short" });
export const dateBrief = (iso) => fmt(iso, "brief", { day: "numeric", month: "short" });
export const weekdayShort = (iso) => fmt(iso, "weekday", { weekday: "short" });
export const monthShort = (iso) => fmt(iso, "month", { month: "short" });
export const dayOfMonth = (iso) => Number(iso.slice(8, 10));
export const clock = (stamp) => (stamp ? stamp.slice(11, 16) : "");

/** "Today", "Yesterday", "12 days ago". */
export const ago = (iso, from = today()) => {
  const n = daysBetween(iso, from);
  return n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
};

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const hm = (minutes) => {
  if (minutes == null) return "–";
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  return h ? `${h}h\u00a0${String(total % 60).padStart(2, "0")}m` : `${total}m`;
};
/** The same, with its units set small: for a measurement, not a sentence. */
export const hmBig = (minutes) => {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  return `${h ? `${h}<small>h</small>` : ""}${h ? String(total % 60).padStart(2, "0") : total}<small>m</small>`;
};
export const signed = (n, digits) => {
  const text = digits == null ? `${Math.abs(n)}` : Math.abs(n).toFixed(digits);
  return Number(text) === 0 ? text : `${n > 0 ? "+" : "−"}${text}`;
};
export const thousands = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-GB"));
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const upper = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const listJoin = (items, word = "and") =>
  (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`);
/** A vendor's own code, e.g. IMPROVING_VO2_MAX, as words. */
export const words = (code) => upper(String(code ?? "").replaceAll("_", " ").toLowerCase())
  .replace(/\bvo2\s?max\b/i, "VO2 max");
export const activityName = (type) => upper((type || "activity").replaceAll("_", " "));
