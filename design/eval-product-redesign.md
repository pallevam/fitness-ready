# Eval and product redesign

The living record of the redesign. Each decision is one commit, so `git log -p
design/eval-product-redesign.md` shows how the design evolved. Research inputs
live in `design/research/`.

**Goal:** build something people, tech folks first, find useful and love.
Usability before monetisation; resources are not the constraint.

**Started:** 6 Nov 2026, from the personal Garmin coach in this repo.

## Segments

| # | Segment | Decision it settles | Status |
|---|---|---|---|
| 1 | User and job | Which tech person, which recurring pain, how often | **Decided 13 Nov**: persona B |
| 2 | Wedge | The one thing we do that Garmin, Whoop and Oura's AI coaches can't | **Decided 13 Nov**: W1, correct answers |
| 3 | Product shape | App, chat bot, CLI, or a plug-in for the AI tools people already use | **Decided 13 Nov**: a remote connector inside Claude and ChatGPT, phone first; scheduled briefs (D1, email fallback) |
| 4 | Data access | Garmin Health API, Apple Health, Health Connect, FIT uploads: legal and scalable | **In progress**: Garmin declined to review (13 Nov); self-service portal application not yet made |
| 5 | Trust layer | Evals: LLM-coach benchmark (a) or device accuracy (b) | Open |
| 6 | First version and build plan | What ships in 4–6 weeks, what is kept from today, what is dropped | **In progress 25 Nov**: founder's own coach on the engine first (order logged) |

## Decision log

Newest first. One line per decision: date, decision, why, what it rules out.

- **12 Dec:** **Ready's identity is four bars cut by one line, on a canvas that behaves
  like a material.** The logo at full size is the readiness display; a failed check is an
  open bar. Why: the structure worked but could have belonged to a finance app. Three
  directions were rendered and scored (`design/ready-interface.md`, Identity). Also:
  "usual" now has one meaning everywhere, the middle four days in five of 28, after the
  page contradicted itself. Rules out white cards on grey, dark mode for now, and colour
  as the only sign of a verdict.
- **12 Dec:** **the dashboard is one timeline with the four checks as its readout.**
  Every daily measure shares one axis and one cursor, opening on a single day drawn
  on the clock. Why: the old page had six charts on six time axes, so seeing sleep
  around a hard session meant remembering one while scrolling to another. Three
  concepts were scored (instrument, timeline, training ledger); the first two are
  combined. A passing check now shows evidence that disagrees with it, such as a
  short night that scored well. Plain-language summaries stay in full view (F3: a
  number with no reason frustrates). Rules out a numeric readiness score, causal
  claims on the page, and a permanent chat column. Reasons and rules:
  `design/ready-interface.md`. Revised the same day after use: one page of cards in
  reading order (readiness, sessions, heart, sleep, the rest), each opening with a
  summary that says something its numbers don't. Rules out separate pages.
- **25 Nov:** **the first real build is the founder's own coach on `engine/`, in
  this order:** (1) apply for Garmin's Personal API key; (2) move the engine's Garmin
  adapter to the official API and deploy it as a custom connector in the founder's
  own Claude, which covers browser and phone with no UI of ours; (3) add a
  `get_patterns(start, end)` tool; (4) retire the Python/n8n coach. Why: it is the
  chosen product shape with one user, used daily, and it needs no one's approval.
  Own data under one's own key into one's own Claude is low risk under §5.2(o),
  though §15.10 still applies. Other users (Starter or Enterprise, backfill,
  §5.2(o)) wait until this works.
- **25 Nov:** **`get_patterns` lives in the engine's meaning layer only; no new rules
  go into `tools/derived.py`.** It returns period comparisons and pairwise
  correlations with n, plus flags and how_built. It is built on seven checks, each
  from a mistake nearly made on the founder's data (28 Sep–25 Nov):
  1. detect wear-pattern changes (daytime-only wear before 28 Sep reads resting HR
     about 10 bpm high);
  2. treat off-wrist nights as gaps, not zeros;
  3. pair daily stress with nights by the wake-day rule;
  4. make no claim below about 30 paired nights;
  5. name confounders (stress and late sleep onset rose together);
  6. flag implausible stage data (REM of 0);
  7. flag circular pairs: Garmin's stress score is derived from HRV, and overnight
     HRV and resting HR both track the same recovery state, so their correlations
     are expected, not findings.
  Why: these checks are W1 ("flag what it doesn't trust") made concrete. Rules out a
  Python/DuckDB version (option B) and correlations reported without the checks.
- **19 Nov:** **Garmin will not give a written answer; we self-assess and apply
  through the portal.** Their 13 Nov reply (found 19 Nov) was a standard response:
  Personal and Starter are self-service, with no review of individual apps and no
  guidance; data goes only to endpoints the licensee owns or controls; credentials
  can't be shared; the licensee carries full responsibility for compliance. None of
  our four questions was answered. Consequences: §5.2(o) written approval is not
  available at these tiers, so X (the remote connector into Claude and ChatGPT)
  stays unapproved. Its legal footing is now our own reading of the agreement, not
  Garmin's. Backfill on Starter and the §15.10 consent format are still unverified.
  Program communications are confidential, so this entry summarises rather than
  quotes. What it rules out: waiting on Garmin as a gate.
- **13 Nov:** **build a device-agnostic engine (v0) in TypeScript under `engine/`.**
  Layers: vendor adapters (Garmin first) → canonical model (units in field names,
  scores carry their scale, nights dated by wake day, flags and provenance on every
  record) → meaning layer ported from `tools/derived.py` → MCP tools that return
  `{data, flags, how_built}` → stateless remote and local stdio transports. Why:
  one codebase serves both X (remote) and Y (local); Garmin's official JS FIT SDK
  and mature MCP tooling are available; stateless serverless hosting fits "stores
  nothing". Scope: no public deployment until Garmin replies. Development data:
  recorded snapshots of the founder's own data (gitignored); tests use synthetic
  fixtures only. The current Python coach keeps running untouched.
- **13 Nov:** **asked Garmin for written approval** through the Developer Contact Us
  form (garmin.com/en-IN/forms/developercontactus/), as an independent developer
  under the working name fitness-ready. Asked about §5.2(o) approval for the
  connector, Starter vs Enterprise given the need for history, the §15.10 AI
  transparency and consent format, and Personal-tier prototyping. X (the remote
  connector) is gated on the answer. Awaiting reply.
- **13 Nov:** **proactive delivery: D1, the AI app's own scheduled tasks** (ChatGPT
  Tasks, Claude scheduled prompts) calling our connector, **with D2, an email brief,
  as the fallback.** D1 depends on scheduled runs being able to call third-party
  connectors, which is unverified.
- **13 Nov:** **the privacy promise is refined to "no health data stored; an
  encrypted access token you can revoke anytime".** A scheduled brief needs the
  server to reach Garmin while the user is away. Segment 3 is closed.
- **13 Nov:** **the aha moment is A2, with A1 as its proof:** on day one, an answer
  that connects training, sleep and health and shows why, with sources, and in the
  same answer flags any data it doesn't trust (an unsynced night, a sensor spike, a
  run saved in parts). Consequence for segment 4: A2 needs 1–2 weeks of history on
  day one, so historical backfill is a requirement; DC Rainmaker lists backfill as
  Garmin Enterprise-only, which must be verified.
- **13 Nov:** **engine placement: X, a remote connector that stores nothing,**
  inside Claude and ChatGPT and reachable from the phone with zero install. Data is
  fetched and interpreted in flight; no health data at rest on our servers. **Y**, a
  local desktop plug-in, comes later for privacy-strict users (F8). Rules out Z (our
  own phone app as the engine) for the first version. Trade-off accepted: users
  must trust "processed, never stored".
- **13 Nov:** **medical boundary: educate with citations, flag, refer; never
  diagnose.** The product explains how fitness, sleep and health connect, cites
  sources, and flags patterns worth taking to a doctor. Diagnosis and treatment stay
  with medical professionals. Why: it serves the "instructor plus medical
  encyclopedia" north star without becoming a regulated medical device.
- **13 Nov:** **the phone is the primary surface.** The founder used the laptop only
  because no phone setup existed (fetch from Garmin, feed to an LLM, get insights).
  Also settled at segment 3: inside Claude or ChatGPT first (not our own chat
  window); both scheduled briefs and on-demand answers; Garmin first behind a
  vendor adapter; setup as close to zero-install as possible.
- **13 Nov:** **the wedge is W1, correct answers:** a meaning layer that interprets
  wearable data correctly (units, scales, which night, runs saved in parts, sensor
  artefacts) and shows how each answer was built. W3 (follow-through) is the later
  reason to pay. W2 (hidden data) and W4 (memory across devices) are features.
  Why: what fails today is meaning, not access (F5, F6, F10); it is hard to copy;
  and evals become the proof behind it, which points segment 5 at option (a).
- **13 Nov:** **local-first is a firm constraint:** user data stays with the user,
  never on our servers. Its form (desktop app, phone app, a plug-in for the user's
  own AI tool) is decided at segment 3. Why: privacy is a differentiator (F8), but
  fixing the form now would pre-empt segment 3.
- **13 Nov:** **beachhead user is B, the AI-native athlete.** Why: the strongest
  evidence (F4–F6, F10), the founder is one, and they can afford to pay. Rules out
  designing first for mainstream users (C, D), coaches (E) or tinkerers (A, who
  are a channel). Caveat: B's free alternative is ChatGPT plus copy-paste, so paid
  features must do what that can't (see segment 2).
- **6 Nov:** keep one doc. Evals move to their own file at segment 5, once rubrics
  and cases exist.
- **6 Nov:** research done: 939 complaints from HN, GitHub, Reddit and app stores
  plus forums. Results are in segment 1.
- **6 Nov:** start with segment 1, grounded in public complaints, not our intuition.
  Research is a quick pass over four source groups (Hacker News, GitHub issues,
  Reddit, app-store reviews with power-user forums). Why: the current product was
  shaped for a demo and then for one user; neither is evidence of what others need.

## Starting evidence: one user, 6 weeks (the founder)

What using the current coach showed (details in the gitignored context brief):

- **The n8n coach lost to a general AI tool with raw data access.** 26 "sync"
  requests to Claude Code against 4 uses of the built coach. What won: any field on
  demand, no word cap, fixes in the same conversation.
- **Bugs were found by memory contradicting a number**, not by evals: a 14 km run
  saved in two parts, a night labelled with the wrong date, recovery that never
  failed, an HR spike. Synthetic evals missed all of them.
- **The device hides useful data.** Recovery time, training effect and VO2 max are
  computed on the watch but exposed only inside the FIT file.
- **Advice did not change behaviour.** Race pacing, easy-run limits and bedtime were
  all exceeded.
- **The founder exports data to other LLMs for a second opinion** about once a week.

## Segment 1: user and job

### Research (6 Nov): 939 complaints from four source groups

| Source | Items | Coverage | Caveat |
|---|---|---|---|
| Hacker News | 245 | 2024 – Nov 2026 | Comment score is the thread's score |
| GitHub issues | 233 | 2023+, about 60 repos | Tags from keywords, about 100 corrected by hand |
| Reddit | 196 | Dec 2025 – Sep 2026 | Reddit blocks direct reads; read through a third-party archive, with early upvote counts |
| App Store and forums | 265 | 2024–26 | Apple feed patchy (no COROS, only 50 Garmin); Fitbit migration is 41% of the low ratings |

Shares within each source, then averaged with each source weighted equally:

| Pain | Avg | HN | GitHub | Reddit | App Store+ |
|---|---|---|---|---|---|
| Data access, lock-in | 27% | 24% | 70% | 7% | 6% |
| Accuracy | 15% | 12% | 9% | 22% | 16% |
| Sync, app reliability | 13% | 10% | 3% | 8% | 30% |
| Insight quality (generic, black box) | 9% | 10% | 2% | 20% | 4% |
| AI coach quality | 7% | 2% | 3% | 15% | 8% |
| Subscription cost | 7% | 12% | 0% | 4% | 11% |
| Hardware, battery | 6% | 10% | 0% | 10% | 3% |
| Privacy | 3% | 7% | 1% | 2% | 2% |
| Behaviour change | 2% | 3% | 0% | 5% | 0% |

("Other", mostly redesign and UX complaints, averages 13%.) Per-source detail is in
`design/research/*.md`; the raw tagged items are in `*.jsonl`.

### Hypotheses, checked

- **H1: data access hurts tech users most. Confirmed for builders.** It is 70% of
  GitHub and the top pain on HN. Unofficial Garmin libraries break in waves
  (2023, 2024, 2026). Mainstream users barely mention it (6–7%).
- **H2: generic insights frustrate. Confirmed among engaged users.** On Reddit it is
  20% of complaints and draws the most upvotes.
- **H3: the vendor AI coaches are seen as shallow. Confirmed.** Connect+ is
  "rephrasing existing data"; Whoop Coach uses stale data and pushes plans nobody
  asked for; Fitbit's Gemini coach invents things; Oura Advisor is generic.
- **H4: behaviour change is the unspoken pain. Partly.** It is rarely complained
  about (2%) but heavily upvoted when it is, and five-star reviews praise
  *changed habits*, not data.

### Signals for persona B (AI-native athlete)

- **40 items mention ChatGPT, Claude, Gemini or MCP.** People already pipe wearable
  data into LLMs: FIT files to CSV to Gemini (said to beat Connect+), Oura to SQLite
  to Claude, ChatGPT projects holding health data, and Garmin MCP servers that keep
  breaking.
- **Developer bugs in those pipelines are about meaning, not transport.** A 1–4 sleep
  score is read as out of 10, km is read as metres, timezones shift, outputs are too
  large. These are the same failures this repo's derived layer already fixed: night
  labels, split runs, wake-day dating.
- **The counter-signal is privacy.** A vocal HN group will not send health data to
  OpenAI or Anthropic and wants analysis "done locally". Local-first is a design
  constraint, not a feature.

### External change: Garmin's official API (21 Oct 2026, DC Rainmaker)

The Garmin Connect developer programme reopened with a free **Personal** tier and a
free **Startup** tier (up to 1,000 users). It provides JSON summaries plus full FIT
files, with some proprietary fields stripped. **Unverified, and must be checked before
segment 4:** commenters say the Personal key is read-only, and quote a terms clause
barring use to "create or maintain any AI model, AI system or AI generated knowledge
base".

### Decision (13 Nov)

**Beachhead: B, the AI-native athlete.** They already use an assistant daily and
already try to pipe their wearable data into it; their pain is broken pipes and
misread data, and the vendors' own AI coaches disappoint them. A, the tinkerer, is
the distribution channel. C (goal-driven) and D (sleep and stress) follow once the
engine is trusted.

## Open questions

- Segment 5: (a) LLM-coach benchmark or (b) device accuracy?
- Segments 2–3, reopened 25 Nov: Claude and ChatGPT now read Apple Health and Health
  Connect natively (US, Jan 2026). Does a connector still add enough, given full
  Garmin data, correct meaning and flags, and markets outside the US? See CONTEXT.md.
- Segment 4: verify the Garmin API terms (the AI clause, read-only).
- Segment 4: with no written approval available, is X still the first version, or
  does the first version have to avoid §5.2(o)?
- Journal (raised 8 Dec, CONTEXT F12): should food be a typed kind with a time of
  last food and simple tags (dessert, fried, soft drink), so `get_patterns` can test
  the food-to-sleep gap? Today it is free-text `note` entries. Decide before
  `get_patterns` is built.
- Coach rules (CONTEXT F13): before attributing a dip to a cause, ask what happened.
  Read the time of day from the clock, and timestamps with their offset.
