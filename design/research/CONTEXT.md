# Research context: read before any product, design or eval work

The running summary of what we know about users of fitness wearables and AI
coaches. Read it before proposing features, writing evals or making design calls,
and cite its findings rather than intuition.

- **Decisions** live in `design/eval-product-redesign.md`. **Evidence** lives here.
- **Raw tagged items** are in `design/research/<source>.jsonl`; per-source write-ups
  in `design/research/<source>.md`.

**Last updated:** 12 Dec 2026. **Evidence base:** 939 tagged public complaints, plus
one founder's 10 weeks of daily use.

## Findings

Confidence is **High** when several independent sources agree, **Medium** when one
source is strong, **Low** when it is suggestive.

| # | Finding | Confidence | Evidence |
|---|---|---|---|
| F1 | **Builders' top pain is data access.** Unofficial APIs break in waves (2023, 2024, 2026), and each wave breaks every Garmin library at once. | High | 70% of GitHub issues, 24% of HN |
| F2 | **Mainstream users' pain is broken basics:** sync, app redesigns, accuracy. Data access barely registers. | High | App Store: 30% sync and app, 16% accuracy; data access 6–7% |
| F3 | **Generic, black-box insights frustrate engaged users most.** "Your readiness is 62" with no reason or action. | Medium | Reddit 20%, highest upvotes |
| F4 | **The vendors' AI coaches are seen as shallow or wrong.** Connect+ "rephrases existing data"; Whoop Coach uses stale data and pushes plans nobody asked for; Fitbit's Gemini coach invents things; Oura Advisor is generic. | High | Reddit 15%, power-user forums 23%, HN |
| F5 | **People already pipe wearable data into general LLMs themselves:** FIT files to CSV to Gemini, Oura to SQLite to Claude, ChatGPT projects, Garmin MCP servers. | High | 40 items mention ChatGPT, Claude, Gemini or MCP, across all four sources |
| F6 | **Their failures are about meaning, not transport:** a 1–4 sleep score read as out of 10, km read as metres, timezone and date shifts, outputs too large. | Medium | GitHub issues on MCP servers; matches the founder's bugs (F10) |
| F7 | **The most-wanted data is the device's derived scores** (Body Battery, training status, HRV status, recovery), not raw signals. | Medium | GitHub feature requests |
| F8 | **Privacy is a split.** A vocal group will not send health data to OpenAI or Anthropic and wants analysis done locally. | Medium | HN (7% privacy, strongly worded) |
| F9 | **What people love is changed behaviour**, not data: quitting alcohol, getting sleep apnoea diagnosed. Behaviour change is rarely complained about, but heavily upvoted when it is. | Medium | App Store five-star reviews; Reddit 5% |
| F10 | **Founder, 6 weeks:** used a general AI tool with raw data access 26 times against 4 uses of the purpose-built coach. Bugs surfaced when a number contradicted memory. Advice did not change behaviour. | Low (one user) | `exports/context-2026-11-06.md` (gitignored) |
| F11 | **Users want to edit wrong data** (sleep segments, phantom workouts), because one error skews every downstream score. | Low | Garmin forums |
| F12 | **Founder, 7 Nov–8 Dec: the cause of a bad night is usually something the watch can't see,** such as late food, a late movie with a soft drink, a child waking, late work or binge-watching. The cause came out only when the coach asked. The best-supported lever was the **gap between last food and sleep onset**: about 3 hours or more held resting HR and HRV, while dessert or a soft drink within about 1 hour of sleep gave the worst mornings. The user asked to log food in chat. Unlike F10, advice did change behaviour this time: dinner timing, rest days, and stopping a late-night series. | Low (one user) | coaching chat; journal entries (gitignored) |
| F13 | **The coach's own errors were meaning errors** (as in F6), on the reasoning side: it read a local start time as UTC, assumed the time of day without checking, and twice attributed a dip to the wrong cause (illness, then an early dinner) before asking what happened. Garmin's `lastNightAvg` HRV can still be missing hours after waking. | Medium | coaching chat; matches F6 |

## External facts

| Fact | Status | Source |
|---|---|---|
| Garmin reopened its Connect developer API on 21 Oct 2026: free Personal tier (own data) and free Startup tier (up to 1,000 users); paid Enterprise from Apr 2027. JSON summaries and FIT files, with some proprietary fields stripped. | Verified (article) | DC Rainmaker, 2026-10 |
| Garmin's tiers are **Personal** (own data only, pull, read-only, 26 endpoints, "not intended for commercial applications serving multiple end users"), **Starter** (organizations, push/webhooks only, **no historical data**, limited users) and **Enterprise** (paid, "1 month +" history, unlimited users). | Verified (Garmin pages) | `garmin_api_terms.md` |
| Garmin data coverage includes sleep, HRV, Body Battery, stress, resting HR, activities, original FIT files, training effect and per-activity VO2 max. **Not** training status or recovery time. | Verified (API spec) | same |
| The "AI knowledge base" ban is **not in the public agreement** (Rev. B, Mar 2026). §15.10 instead requires an AI Transparency Statement and explicit, revocable consent from each user. | Verified; the ban may sit in the Personal terms behind login | same |
| **§5.2(o) bars building an API that provides end-user data to third-party platforms not approved by Garmin in writing. A connector into Claude or ChatGPT closely matches this.** | **Verified text; critical: written approval from Garmin needed for the connector** | same |
| Claude: scheduled tasks can use connectors (paid plans); custom remote connectors work on mobile (one on the free plan); OAuth 2.0. ChatGPT: Tasks exist with push and email, but calling third-party connectors from a task is unclear; full connector support appears limited to business plans. | Verified (Claude); Unclear (ChatGPT) | `ai_app_connectors.md` |
| **OpenAI's app guidelines: "Do not collect, solicit, or process… Protected health information (PHI)".** Anthropic treats healthcare as a high-risk use. | Verified text; whether wearable data counts as PHI needs counsel | same |
| **Claude and ChatGPT read wearable data natively, in the US.** Claude's Apple Health and Android Health Connect integrations launched in beta in Jan 2026 for US Pro and Max users on iOS and Android, alongside HealthEx (records) and Function Health (labs). They are opt-in, health chats aren't used for training, and access is revocable. ChatGPT Health launched the same week. A US Garmin user can already route Garmin → Apple Health → Claude with no third party. | Verified (Anthropic announcement, press); no non-US availability found | [Anthropic](https://www.anthropic.com/news/healthcare-life-sciences), [NBC](https://www.nbcnews.com/tech/tech-news/anthropic-health-care-rcna252872), `research_notes/Wearable user discovery form/llm_privacy_consent.md` |
| **The native route gets answers wrong in the way our wedge targets.** A Washington Post columnist gave ChatGPT Health and Claude about ten years of Apple Watch data. The heart-health grade swung between F and B when he asked again, a change of watch was read as a change in his heart, and age and sex were forgotten. His doctor found no problem. | Secondary coverage only (the original is paywalled) | `research_notes/Wearable user discovery form/llm_privacy_consent.md` |
| **No published survey measures** whether wearable users want to correct wrong data, or how many insist on local-only AI. The discovery form (`discovery-form.gs`) is our only evidence for both. | Verified absence (Nov 2026 search) | `reports/Wearable user discovery form.md` |
| Free open-source MCP servers on Garmin's Personal API already exist. | Verified | `garmin_api_terms.md` |
| **There is little public sleep data for Indian adults.** The only open device dataset found is sleepdata.org's "Urban Poor in India": actigraphy from low-income adults in Chennai, 2017–19. LASI (adults 45+) and the 2024 Time Use Survey give self-reported sleep. Oura's 2026 India report gives averages only (6 h 28 min a night) and no data. Nothing turned up on Kaggle or Strava. | Verified (Nov 2026 search) | [sleepdata.org](https://sleepdata.org/datasets/urbanpoor), [IIPS LASI](https://iipsindia.ac.in/node/6702) |
| **Samsung Health's live routes leave out HRV.** Its published Health Connect mapping covers sleep with stages, heart rate, exercise, VO2 max, SpO2 and steps, with no HRV, resting HR or sleep score. The Samsung Health Data SDK (1.1.0, Mar 2026) adds the Energy score but has no HRV type; its developer mode is for testing only, and write access and distribution need a partnership. | Verified (Samsung pages) | [Health Connect mapping](https://developer.samsung.com/health/blog/en/accessing-samsung-health-data-through-health-connect), [SDK types](https://developer.samsung.com/health/data/guide/features/data-types.html), [developer mode](https://developer.samsung.com/health/data/guide/developer-mode.html) |
| **Samsung's manual export does carry overnight HRV** (RMSSD, in JSON files beside the CSVs). Samsung doesn't document the format. Accounts of it disagree on whether CSV times are UTC or local; the one that checked against the epoch times inside the JSON found UTC. | Secondary (public parsers); not yet tried on a real export here | `loader/load_samsung.py`, [samsung-sleep-analyzer](https://github.com/oleg-aristeev/samsung-sleep-analyzer/blob/main/docs/DATA_GUIDE.md) |
| The vívoactive 5's FIT files carry undocumented message 140, which holds aerobic and anaerobic TE, recovery minutes and VO2 max that the Garmin app doesn't show. | Verified on 7 activities | this repo, 21 Oct 2026 |

## Method and caveats

- **Pain taxonomy** (one primary tag per item): accuracy, data_access, insight_quality,
  subscription_cost, hardware_battery, sync_app_reliability, ai_coach_quality,
  privacy, behaviour_change, other.
- **The rankings average shares across sources**, each weighted equally, so no single
  source's volume dominates.
- **Source biases:**
  - HN and GitHub lean toward builders.
  - Reddit was read through a third-party archive, with early upvote counts.
  - Fitbit's migration to Google is 41% of the App Store low ratings.
  - The Apple feed was patchy (no COROS reviews, only 50 for Garmin).
- **Complaints aren't demand.** They show pain, not willingness to switch or pay.
  Validate with interviews or a prototype before treating a finding as a requirement.

## Open research questions

- Do persona-B users pay for, or switch to, a better answer layer, or just tolerate it?
- How large is the local-first-only group, compared with users happy to use cloud LLMs?
- ~~Will Garmin approve a connector into Claude or ChatGPT in writing (§5.2(o))?~~
  No answer is coming: at the Personal and Starter tiers Garmin doesn't review apps
  (19 Nov). Open now: does Enterprise review, and is it worth it before users exist?
- Without backfill on Starter, how does a new user get the day-one aha?
- Which Garmin data reaches Apple Health and Health Connect, and so Claude's native
  integration? Believed to exclude Body Battery, HRV status, training effect and
  recovery, but unverified. This sets how much our full-data route adds.
- Is consumer wearable data PHI under the OpenAI and Anthropic policies? Needs
  counsel.
- Apple Health and Health Connect: what is the access story for an independent app?

## Updating this file

- Add or revise a finding when new evidence arrives. Keep the ID; never renumber.
- Each row needs a confidence level and evidence a reader can trace.
- When a finding changes, update its row and add a dated line to the change log;
  git history keeps the old wording.
- Keep the file under about two pages. Detail belongs in the per-source files.

## Change log

- **12 Dec 2026:** what each Samsung Health route carries, from Samsung's developer
  pages: HRV only comes with the manual export.

- **8 Dec 2026:** F12 (context the watch can't see, and the food-to-sleep gap) and F13
  (the coach's own meaning errors), from a month of daily coaching. Added India sleep
  datasets.

- **25 Nov 2026:** Claude's and ChatGPT's native health integrations (US, Jan 2026)
  and their documented misreadings; the discovery-form research and its two gaps.

- **19 Nov 2026:** Garmin's 13 Nov reply: Personal and Starter are self-service, with
  no app reviews and no written approvals. Endpoint and credential rules confirmed.

- **13 Nov 2026:** verified Garmin's tiers and terms, and Claude and ChatGPT connector
  rules. §5.2(o) and OpenAI's PHI ban are new critical constraints.

- **13 Nov 2026:** added the open questions that segment-3 decisions depend on
  (Garmin backfill, scheduled connector calls).

- **6 Nov 2026:** created from the four-source pain-point pass (939 items) and the
  founder's usage review.
