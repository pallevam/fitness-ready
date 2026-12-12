# Ready: the interface

Why the dashboard in `web/` looks and behaves as it does. Product decisions live in
`eval-product-redesign.md`; this file covers the interface only.

**Started:** 12 Dec 2026, replacing the "field handbook" page.

## What was wrong

The old page worked and its numbers were right. Its form wasn't:

- **Six charts, six time axes.** HRV over 30 days, sleep over 14, load over 8 weeks.
  "What did my sleep do around that hard session?" meant remembering one chart while
  scrolling to another.
- **The verdict was an announcement.** A full-width coloured banner, with its evidence
  as a table below and the history of that evidence a screen further down.
- **Passing checks hid things.** A night of 5 h 51 m scoring 80 read "Pass" and said
  no more.
- **The coach took a quarter of the screen**, whether or not anyone was asking.

## Three concepts

### A. Precision instrument

The four checks are the product. Each gets a machined scale; history is a footnote.

```
 ┌────────────────────────────────────────────┐
 │ Ready for intensity            Fri 11 Dec  │
 │                                            │
 │  80       54 ms      +0.1 bpm     0 h      │
 │  ──┤══    ─╞═•═╡─    ──•┤──       •──      │
 │  sleep    HRV        resting      recovery │
 ├────────────────────────────────────────────┤
 │ ▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪ 28 days           │
 └────────────────────────────────────────────┘
```

Reading: centre out. Interaction: turn to a day, read four dials.

### B. Temporal intelligence

Time is the product. One axis, every signal a track, one cursor through all of them.

```
            16   23   30   7    │11
 readiness  ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮│▮
 sleep      ▂▅▃▅▆▂▃▅▆▃▂▅▅▃▂▃▂▂▂│▃
 HRV        ╌╌╱╲╌╱╲╱╌╌╲╱╌╌╲╱╌╌╱│╌
 resting    ╷╵╷╷╵╵╷╵╷╷╵╵╷╷╵╵╷╷│╷
 training   ▁ ▃ ▁ ▇ ▁ ▂ ▁ ▇ ▁ │▂
            └ 54 ms · 5 h 51 m ┘  (tooltip)
```

Reading: left to right. Interaction: scrub. The verdict is one mark among many.

### C. Training workspace

Work is the product. Rows are weeks, sessions are the content, the body is context.

```
         Mon  Tue  Wed  Thu  Fri  Sat  Sun │ total  hard
 7 Dec   ▂    ▂    █    ▂▂   ▂▂   ▂        │ 6h 57m   2
 30 Nov  ▂         ▂    █              ▂   │ 3h 40m   1
 23 Nov       ▂    ▂                  █    │ 4h 02m   1
 ──────────────────────────────────────────┴────────────
 session table · by sport · days between hard sessions
```

Reading: a ledger, week by week. Interaction: open a week, open a session.

### Judged

Out of 5, for the job "every morning, then sometimes for ten minutes".

| | A | B | C |
|---|---|---|---|
| Originality | 3 | 4 | 2 |
| Information density | 2 | 5 | 4 |
| Speed of comprehension | 5 | 2 | 2 |
| Analytical usefulness | 2 | 5 | 4 |
| Daily usability | 4 | 3 | 3 |
| Visual restraint | 5 | 4 | 4 |
| Accessibility | 4 | 3 | 5 |
| Responsive behaviour | 5 | 3 | 2 |
| Feasibility | 5 | 4 | 4 |
| Extensibility | 2 | 5 | 3 |
| **Total** | **37** | **38** | **33** |

A and B fail in opposite places. A answers in three seconds and then has nothing
more to say. B can answer anything, but not quickly. C is right only for people who
train to a plan, and nothing in this data holds a plan.

## Decision: B's axis, with A as its readout

**A check and its history are the same row.** The left of each row is A: value,
reference scale, result. The right is B: the same measure over time. The cursor joins
them: the left column always reads whatever day the cursor is on.

```
 ‹ Fri 11 December ›                    16    23    30    7   ┃11┃
 ▮ Ready for a hard session       ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮┃▮ ┃
 ─────────────────────────────────────────────────────────────┃──
 Sleep      80     ───────┤══•══   ▂▅▃▅▆▂▃▅▆▃▂▅▅▃▂▃▂▂▂▃▅▃▅▆▂▃┃▂
 HRV        54 ms  ──╞═•═══╡────   ╌╌╱╲╌╱╲╱╌╌╲╱╌╌╲╱╌╌╱╌╌╱╲╌╱╲┃╌
 Resting    +0.1   ─────•─┤─────   ╷╵╷╷╵╵╷╵╷╷╵╵╷╷╵╵╷╷╵╵╷╵╷╷╵╵┃╷
 Recovery   0 h    •────────────      ▇▃     ▇▃      ▇▃    ▇▃┃
```

Three seconds: the left column. Thirty: along a row. Minutes: move the cursor. C
survives as the session table and the weekly ledger in Training.

This is also the page's structure. Each card is the same instrument with other tracks
loaded, so the day, the range and the cursor carry across. (It was first built as six
pages; see the changes below.)

### The rules that follow from it

1. **One axis.** Every daily chart uses the shared one. Only weekly totals and
   weekday patterns, which aren't daily, have their own.
2. **Vermilion is position and action**, and a reading outside its usual range. Never the
   colour of a measure.
3. **The four-segment mark.** A day's verdict is drawn as its four checks, in the
   order of the rows: filled passed, open failed, dotted missing. Colour repeats the
   verdict but the shape alone says which check failed.
4. **Missing is drawn.** A dash on the track's floor, never a zero and never a line
   across the gap. A night the watch flagged is hatched.
5. **A pass doesn't silence its evidence.** When a check passes and something beside
   it disagrees, the row says so (`competingSignals` in `web/insights.js`).
6. **Say where a number comes from:** measured, device estimate, or worked out here.
7. **No causes.** The axis puts things side by side; it doesn't connect them.
   Correlations belong to `get_patterns` (decision log, 25 Nov).
8. **Past days speak in the past tense**, and carry a way back to the latest.
9. **The coach opens when called**, about the day on the cursor, and says which.

### Changed after the founder used it (12 Dec)

- **It opens on one day, not a range.** The first build opened on 28. The morning
  question is about today. A calendar axis has nothing to show for one day, so at
  that range the axis becomes the clock. Only what has a real time goes on it: the
  night, the sessions, when recovery clears, now. HRV and resting HR come once a day,
  so they are set beside the day before and their means.
- **The sentences stay, in full view.** The first build cut the old page's summaries
  down to tables and put explanations behind the row names. The numbers were all
  there and their meaning wasn't. Every page now says what its numbers add up to, under
  its timeline, each sentence with its basis; the verdict gives its reasons.

- **Each thing is said once.** Still too busy, the founder said, and the count agreed:
  631 words over three screens for one day. A short night appeared in the verdict, in
  its row and in the sentences; side tables repeated the sentences beside them; small
  scales repeated the bands the tracks already drew. The 1-day Overview is now one
  sheet of about 250 words, with each subject's first sentence and the full set on its
  own page. Before adding anything, look for where the page already says it.

- **One page, not six.** The founder wanted everything in one place, in the order it
  matters: readiness, sessions, heart, sleep, then the rest. The pages are gone; one
  bar at the top sets the day and range for every card.
- **Each card opens with an answer.** A summary has to say something the numbers under
  it don't. So: which check alone keeps days from green, and how narrowly; this week
  against a usual one; whether a change is bigger than the usual day-to-day swing;
  sleep missed, added up, and the bedtime that would fix it; whether anything today is
  among the two most extreme of 28. They count and compare. They don't say why.

## Identity (12 Dec)

The structure was settled and the page still looked like anyone's: white rectangles on
grey, with the fitness data as the only clue to what it was. Three directions were built
on the app's own data and compared as screenshots.

| Out of 5 | A. Frosted mineral | B. Industrial daylight | C. Adaptive atmosphere |
|---|---|---|---|
| What it was | Porcelain on lit stone, a large four-bar symbol beside the rows | No surfaces: black rules, a ruler down the edge, vertical faders, condensed figures | The four checks as four wide bars, the canvas tinted by the verdict |
| Originality | 3 | 5 | 4 |
| Visual identity | 3 | 5 | 4 |
| Readability | 5 | 3 | 4 |
| Daily use | 5 | 3 | 4 |
| Calm | 5 | 2 | 4 |
| Information density | 4 | 4 | 3 |
| Data integrity | 5 | 5 | 5 |
| Low fatigue | 5 | 2 | 4 |
| Desktop and phone | 5 | 2 | 4 |
| **Total** | **40** | **31** | **36** |

**Chosen: A's material, with C's best idea at its centre and B's instruments at its
edges.** In A the big symbol was decoration. In B the faders didn't fit a phone and the
black rules shouted. C's bars were the discovery: a failed check drawn as an *open* bar
lets the canvas through, so a bad day is literally less solid.

- **The mark is the instrument.** The logo is four bars cut by one slanting line: four
  checks, and the cursor that runs through them. At full size the same four bars, with the
  same cut, are the readiness display: the block is the check's result and the channel it
  runs into is its measurement. The logo never changes with the day, so it is never
  mistaken for a verdict.
- **The canvas is a material.** Daylight from the upper right, colour only at the edges,
  fields larger than any window so no edge of one shows, and grain that never sits under
  a chart. It is static CSS and one 22 KB tile made in this repo.
- **Surfaces mean something.** Readiness, the day and the journal lie open on the canvas.
  Training, heart and sleep share one porcelain slab, ruled, not boxed. Only controls and
  panels are raised.
- **The day is tuned, not picked.** The needle stays still and the days run under it.
- **Figures lead, words annotate.** "A big week: 5h 15m against a usual 2h 51m" became
  5h 15m, with what it is and what it's against beneath. The sentences moved beside the
  evidence they describe; the bedtime for seven hours is drawn on the night itself.
- **Each section has its own composition**, because a night, a week of training and a
  form are not the same kind of thing.
- **The air is never the only sign.** It waits for the day to settle, changes over 450 ms,
  respects reduced motion and can be turned off. Every text colour passes AA on the
  strongest tint of every state.

Where the colours differ from the brief's starting values, and why: amber and red were
too close for a colour-blind reader; light sleep fell under 2:1 on the surface; easy
training is lighter than suggested because two dark slates couldn't be told apart in a
stacked bar; recovery is slate, not green, because its bars count hours still owed.

### One meaning for "usual"

The day once said "every reading is within its usual range" beside 3,388 steps and
"usually 4,600 to 7,100". The sentence looked for the two most extreme days in 28; the
rail drew the middle half, which an ordinary day misses half the time. Now both use one
range, the middle four days in five (`usualRange`), and a test holds them together on 300
random months. A count such as steps isn't judged until its day is over.

### Left out on purpose

- **A readiness score.** The rubric returns a category, so the page shows one.
- **A sleep-stage timeline.** The database holds a night's totals, not their order.
  The stages are drawn as shares.
- **Dark mode.** The old page followed the system. This one is light only for now;
  the tokens in `styles.css` are the place to add it.
