# Wearable Coach

A coach that reads your wearable data, answers questions grounded in the
numbers, and is explicit that those numbers are approximations.

Consumer wearables give figures that are roughly right and occasionally wrong.
Most apps present them as exact. This one reasons over trends, respects the
device's own data-quality flags, and says what it does not know. `SPEC.md` is
the source of truth; this file is how to run it.

## Layout

```
loader/    Garmin export or API pull, or a Samsung Health export -> DuckDB
fetcher/   Garmin Connect API client and daily pull
tools/     the named HTTP tools the agent calls, and the journal it writes
web/       the dashboard and chat panel, served by the tools server at /
prompts/   system_v1 (baseline), v2, v3 (reports the tool's verdict), v4 (live: v3 + journal)
n8n/       build sheet and exported workflows
litellm/   model routing and Langfuse tracing
scripts/   daily sync, prompt switching, dataset loading
tests/     the definitions in SPEC §6.3, the loader, the tool contracts, the journal
```

## Setup

```bash
pip install -e ".[dev,api]"
make test        # builds its own synthetic data in a temp dir; touches no database
```

There is one database, `wearable-real.duckdb`, with your Garmin data. The
synthetic dataset and the evals built on it were removed on 17 Oct 2026; the
tests still generate synthetic rows in memory, because a test needs data whose
answers are known.

## With the real export

1. garmin.com → Account → Data Management → Export Your Data. The zip arrives by
   email; unzip it into `raw/`.
2. `python -m loader.inventory raw/` — check every file maps to a table and read
   the unmapped-field list. Extend `loader/discovery.py` (patterns) or
   `loader/fieldmap.py` (columns) until nothing important is unmapped.
3. `make load` — idempotent; re-running a later export converges rather
   than duplicating.

### Or via the Connect API

```bash
pip install -e ".[api]"
make probe DATE=2026-09-16   # one day of raw responses, to inspect field names
make load-api                # pull the last 30 days, load into wearable-real.duckdb
make pull START=2026-06-01 END=2026-09-16   # a specific range (at most 366 days)
```

The first login asks for your Garmin password (and an MFA code, if enabled) in
the terminal; later runs reuse the token cached in `~/.garminconnect`. Re-running
is cheap: only days not yet on disk, plus the last two, are fetched. API and
export data for the same day or activity converge on the same row.

`raw/` and `*.duckdb` are gitignored. This is personal health data; keep it that
way.

## A Samsung watch

```bash
python -m loader.load_samsung ~/Downloads/samsung-export.zip --zone4 153
WEARABLE_DB=wearable-samsung.duckdb make serve
```

On the phone: Samsung Health → ⋮ → Settings → Download personal data. The result
is in My Files → Downloads → Samsung Health; compress that folder and copy it
over. `--zone4` is where your heart-rate zone 4 starts: 20 minutes above it makes
a session hard (Samsung Health shows your zones on a workout). For Docker, set
`WEARABLE_DB_FILE=./wearable-samsung.duckdb` in `.env`.

**No real export has been through this yet.** The layout comes from public parsers
of other people's exports; the exercise and sleep-stage codes from Samsung's SDK
reference. Compare a night and a session with the app before trusting the rest.

| | From a Samsung export |
|---|---|
| Sleep, stages and score; breathing; blood oxygen | Yes |
| Overnight HRV | Yes, but no baseline band, so readiness rests on the other three checks |
| Resting HR | Worked out: the lowest half-hour average overnight |
| Sessions, and whether they were hard | Yes, from the heart-rate trace |
| Steps, stress, active calories | Yes |
| Body Battery, training effect, recovery time | No. Recovery falls back on the assumed 24 h |

Samsung data has its own database, and loading it over Garmin data is refused:
one baseline across two watches reads a change of watch as a change in you.

Why the export, when there are live routes:

| Route | Daily sync | Overnight HRV | Needs |
|---|---|---|---|
| Personal-data export (built) | No, by hand | Yes | Nothing |
| Health Connect | Yes | Not among the types Samsung says it syncs | An Android app of ours, or a third-party one |
| Samsung Health Data SDK | Yes | No such type | An Android app; Samsung's partnership to distribute it |

The coach's prompts and the loader's reminders still speak of Garmin.

## What the data can and cannot do

 Activities, resting HR and steps are good
throughout. Scored sleep and nightly HRV exist from 2026-09-28, when the watch
started being worn overnight; before that there is a gap back to 2026-03-02.
Garmin needs about three weeks of consecutive nights before it reports an HRV
baseline, so until then the readiness rubric in SPEC §8 treats the HRV check as
missing. A night the watch did not record (battery, charging, off-wrist) is a
permanent gap. The watch reports no training effect or recovery time for
strength sessions, so they count as hard on duration and average HR instead
(SPEC §6.3).

## Daily sync

`scripts/daily_sync.sh` pulls the last 30 days from the Connect API, loads
`wearable-real.duckdb`. The tools server opens the database per request, so new
rows reach the agent without a restart. A launchd agent runs it at 09:00, 11:00
and 21:00. The 09:00 run only loads, so a morning question sees last night; the
sleep and model-key checks run at 11:00 and 21:00, when the phone has had time
to upload:

```bash
launchctl kickstart gui/$(id -u)/com.fitness-ready.daily-sync   # run it now
tail ~/Library/Logs/fitness-ready-sync.log
launchctl bootout gui/$(id -u)/com.fitness-ready.daily-sync     # remove it
```

It stays quiet when all is well. It posts a macOS notification when the sync
fails (most often an expired Garmin login: run `python -m fetcher.pull` in a
terminal) or when last night's sleep is missing or untrustworthy
(`python -m fetcher.check`), or when a model key behind LiteLLM is rejected
(`python -m fetcher.llm_check`; the Anthropic and OpenAI keys expire around
15 Jan 2027). Notifications come from Script Editor, so allow
those in System Settings → Notifications.

The plist lives at `~/Library/LaunchAgents/com.fitness-ready.daily-sync.plist`,
outside the repo. Garmin only has what the phone has uploaded: open Garmin
Connect after waking, or the night is not there to pull.

## The journal

The watch can't see effort, soreness, illness or alcohol. Tell the agent ("that
session was an 8", "three beers last night") and prompt v4 logs it with
`log_note` into `journals/wearable-real.journal.duckdb`. Entries are typed and
range-checked (SPEC §7.1), never free-form memories. `journals/` is personal
data and gitignored.

Effort (`rpe`, 1–10) rates one session: on a day with a single activity it links
itself, on a day with several the agent asks which. `get_journal` then returns
`session_load` = effort × minutes, the session-RPE load (Foster 2001) — the
best per-session load figure this watch allows, as it reports no training
effect. Soreness (0–10) is a morning, whole-body rating. Both are optional; a
day with nothing logged is unknown, never 0.

```bash
curl -s 'localhost:8000/tools/get_journal?start_date=2026-10-01&end_date=2026-10-16'
```

## The agent

`docker compose up -d` brings up the tools server, LiteLLM, n8n
(<http://localhost:5678>) and Langfuse (<http://localhost:3000>).
`n8n/workflow_agent.json` is an export of the live agent; `scripts/set_prompt.py
v4` switches its prompt. Save nothing from an n8n tab opened before a script
changed the workflow: the stale copy overwrites it (this deleted the journal
tools once).

## The dashboard

<http://localhost:8000> (or `make serve` without Docker). It is static files in
`web/`, with no build step and no library, and every number on it comes from the
same tools the agent calls. It never recomputes the rubric.

It is one page of seven sections, in the order they are read:

| Section | What it answers first |
|---|---|
| Readiness | Can I train hard today, and which check says no? |
| Fitness sessions | How much this week, against a usual one? |
| Heart | Has anything moved by more than it usually does? |
| Sleep | Last night, and how far short of seven hours the week is |
| The rest of the day | Is any reading outside my usual range? |
| Your usual week | Where do weekends differ? |
| Journal | A form to log what the watch can't see, and what I've logged |

The dial at the top tunes the day: drag the scale, click a day on it, or use the arrow
keys. The figures beside it set how much time to show. It opens on one day. At 7, 28 or
90 days each section shows its history on the same axis, with one cursor through them
all; `Table` shows the same days as text. The address holds the day and the range.

Sentences sit beside the evidence they are about. Each names what it rests on and isn't
said when there are too few days. `web/insights.js` works them out (`make test` checks it
if Node is installed) and `web/words.js` phrases them. They make no claim about causes.
Correlations belong to the engine's `get_patterns` (decision log, 25 Nov).

Reading the marks: readiness is four bars, one per check, always in the order sleep, HRV,
resting HR, recovery. Solid passed, open failed, dashed missing. In a chart, a night that
passed is a filled bar, one that failed is open, one the watch flagged is hatched. A dash
on the floor of a track is a missing reading. Nothing is drawn as zero or bridged.
"Usual" always means the middle four days in five of the last 28.

The background takes a trace of the pinned day's verdict. The words and the bars always
say the same thing, and a switch at the foot of the page turns it off.

The reasons are in `design/ready-interface.md`. The two typefaces (Instrument Sans
and IBM Plex Mono, both under the SIL Open Font License) are in `web/fonts/`, so
the page makes no outside request.

The chat box posts to `/chat` on the tools server, which forwards it to the
agent's chat trigger in n8n (`N8N_CHAT_URL`). That webhook answers only while
the trigger has **Make Chat Publicly Available** on and the workflow is
active. The export has it on, but n8n keeps its own copy, so in the canvas turn
it on and set **Allowed Origins (CORS)** to `http://localhost:5678`. Left at `*`,
any website open in your browser can read the coach's answers. The agent has no
memory node, so each message is answered on its own: put the context in the
question. A question asked from a card carries the day on screen; a typed one is
about today.

Nothing here asks for a password, so Compose publishes the tools server and n8n
on `127.0.0.1` only. Don't rebind them to open the dashboard on a phone: put
something that authenticates in front of port 8000, such as `tailscale serve
8000`, and leave n8n's port alone.

## Design decisions worth knowing

- **Named tools, no free-form SQL.** Which tool answered is visible in every
  trace, and raw data stays behind a guardrail (SPEC §7, §11).
- **The derived definitions live in one module.** `tools/derived.py` defines
  hard session, resting-HR delta, HRV vs baseline and sleep trust once, as a SQL
  fragment and as a Python predicate, and the tests assert the two agree.
- **`get_readiness_inputs` anchors to 18:00 on the as-of date.** Evals pin
  `as_of_date`, so "hours since the last hard session" must not move with the
  wall clock.
- **No Training Readiness or Training Status.** The vivoactive 5 does not
  produce them. `get_readiness_inputs` reconstructs a Green/Amber/Red verdict
  from raw inputs with a visible rubric (`tools/derived.py`), and the agent
  reports it. The model used to apply the rubric itself and got the colour
  wrong in 9 of 12 stored v2 answers.
- **A run saved in parts is one run.** Parts of the same type less than 10
  minutes apart are reported as a single session with its `parts` listed
  (`tools/derived.merge_split_sessions`).
- **Not medical advice.** Red-flag inputs are escalated, not answered.
