// The coach: opened when wanted, about the day on the cursor, closed again after.
// It is the n8n agent behind /chat, which reads the same tools as the page.

import { post } from "./data.js";
import { dateShort, esc, today } from "./format.js";
import { asks } from "./cards.js";
import { onView, view } from "./view.js";
import { data } from "./data.js";

const $ = (sel) => document.querySelector(sel);
const panel = $("#coach"), thread = $("#thread"), input = $("#input"), sendBtn = $("#send"), about = $("#about");

const store = {
  get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
// Not crypto.randomUUID: it is missing over plain HTTP on anything but localhost.
const newSessionId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

const coach = {
  sessionId: store.get("coach.session") ?? newSessionId(),
  messages: store.get("coach.messages") ?? [],
  busy: false,
  latest: false, // the user chose to ask about the latest day while an earlier one is pinned
};
let opener = null;
let afterReply = () => {};
const save = () => { store.set("coach.session", coach.sessionId); store.set("coach.messages", coach.messages); };

/** The day a typed message is about. Undefined means now, which is the workflow's own default. */
const asOf = () => (view.selected === data.latest || coach.latest ? undefined : view.selected);

function md(source) {
  const inline = (s) => s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>");
  const lines = esc(source).split(/\r?\n/);
  let html = "";
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { html += `<p>${inline(para.join("<br>"))}</p>`; para = []; } };
  const flushList = () => {
    if (list) { html += `<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`; list = null; }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    let m;
    if (!line) { flushPara(); flushList(); continue; }
    if (line.startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      flushPara(); flushList();
      const rows = [line];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(lines[i++].trim());
      i--;
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      html += `<table><thead><tr>${cells(rows[0]).map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>`
        + rows.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") + "</tbody></table>";
      continue;
    }
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) { flushPara(); flushList(); html += `<h4>${inline(m[1])}</h4>`; continue; }
    if ((m = line.match(/^[-*•]\s+(.*)$/))) {
      flushPara();
      if (list?.tag !== "ul") { flushList(); list = { tag: "ul", items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (list?.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; }
      list.items.push(m[1]);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flushPara(); flushList(); continue; }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return html;
}

const suggestions = () => `<ul class="suggest">${asks(view.selected)
  .filter((q) => !coach.messages.some((m) => m.text === q))
  .map((q) => `<li><button type="button" data-ask="${esc(q)}" data-day="${view.selected}">${esc(q)}</button></li>`).join("")}
  <li><button type="button" data-prefill="That session was a ">Log how hard a session felt</button></li></ul>`;

function render() {
  const talk = coach.messages.map((m, i) => {
    if (m.role === "user") return `<div class="q"><p>${esc(m.text)}</p>${m.asOf && m.asOf !== today() ? `<small>About ${dateShort(m.asOf)}</small>` : ""}</div>`;
    if (m.error) return `<div class="a error"><p>${esc(m.error)}</p><button class="text" type="button" data-retry="${i}">Try again</button></div>`;
    return `<div class="a">${md(m.text)}</div>`;
  }).join("");
  thread.innerHTML = (talk || '<p class="intro">Reads the same numbers as this page, cites them, and says when the watch didn\'t record something.</p>')
    + (coach.busy ? "" : suggestions());
  if (talk) thread.scrollTop = thread.scrollHeight;
  $("#newChat").hidden = !coach.messages.length;
}

function renderAbout() {
  const pinned = view.selected !== data.latest;
  about.innerHTML = `About <b>${dateShort(pinned && coach.latest ? data.latest : view.selected)}</b>${
    pinned ? `<button class="text" type="button" data-about-day>${coach.latest ? `Use ${dateShort(view.selected)}` : "Use the latest day"}</button>` : ""}`;
}

async function send(text, day) {
  text = text.trim();
  if (!text || coach.busy) return;
  coach.busy = true;
  coach.messages.push({ role: "user", text, asOf: day });
  save();
  render();
  input.value = "";
  fit();

  const started = Date.now();
  const pending = document.createElement("div");
  pending.className = "a waiting";
  pending.innerHTML = "Reading your data, <time>0</time> s";
  thread.append(pending);
  thread.scrollTop = thread.scrollHeight;
  const timer = setInterval(() => { pending.querySelector("time").textContent = Math.round((Date.now() - started) / 1000); }, 1000);
  try {
    const { reply } = await post("chat", { session_id: coach.sessionId, message: text, as_of: day });
    coach.messages.push({ role: "bot", text: reply });
  } catch (error) {
    coach.messages.push({ role: "bot", error: error.message, retry: text, asOf: day });
  } finally {
    clearInterval(timer);
    coach.busy = false;
    save();
    render();
    fit();
  }
  afterReply(); // the coach may have logged a journal entry
}

function fit() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  sendBtn.disabled = coach.busy || !input.value.trim();
}

const isOpen = () => document.body.classList.contains("coach-open");
export function openCoach(from) {
  opener = from ?? opener;
  document.body.classList.add("coach-open");
  panel.hidden = false;
  $("#coachOpen").setAttribute("aria-expanded", "true");
  renderAbout();
  render();
}
function closeCoach() {
  if (!isOpen()) return;
  document.body.classList.remove("coach-open");
  panel.hidden = true;
  $("#coachOpen").setAttribute("aria-expanded", "false");
  (opener?.isConnected ? opener : $("#coachOpen")).focus({ preventScroll: true });
}

export function wireCoach({ onReply }) {
  afterReply = onReply;
  $("#coachOpen").addEventListener("click", (event) => {
    if (isOpen()) { closeCoach(); return; }
    openCoach(event.currentTarget);
    input.focus({ preventScroll: true });
  });
  $("#coachClose").addEventListener("click", closeCoach);
  $("#composer").addEventListener("submit", (event) => { event.preventDefault(); send(input.value, asOf()); });
  input.addEventListener("input", fit);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(input.value, asOf()); }
  });
  $("#newChat").addEventListener("click", () => {
    if (coach.busy) return;
    Object.assign(coach, { messages: [], sessionId: newSessionId() });
    save();
    render();
    input.focus({ preventScroll: true });
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !event.defaultPrevented) closeCoach(); });
  document.addEventListener("click", (event) => {
    const ask = event.target.closest("[data-ask]");
    if (ask) { openCoach(ask); send(ask.dataset.ask, ask.dataset.day); return; }
    const prefill = event.target.closest("[data-prefill]");
    if (prefill) {
      openCoach();
      input.value = prefill.dataset.prefill;
      fit();
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if (event.target.closest("[data-about-day]")) { coach.latest = !coach.latest; renderAbout(); return; }
    const retry = event.target.closest("[data-retry]");
    if (retry) {
      const index = Number(retry.dataset.retry);
      const lost = coach.messages[index];
      // Drop the failed reply and the question it answered, then ask again.
      coach.messages.splice(index - 1, 2);
      save();
      send(lost.retry, lost.asOf);
    }
  });
  onView((change) => {
    if (change === "inspect" || !isOpen()) return;
    if (change === "day") coach.latest = false;
    renderAbout();
    if (!coach.busy && change !== "data") render();
  });
}
