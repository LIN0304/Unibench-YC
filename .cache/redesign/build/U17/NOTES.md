# U17 Model releases (view=launches): build notes

Built in the main tree's owned files only (SPEC §5.1: `src/components/launches/**`,
`src/cosmic/pages/launches.css`, `data/releases/survey-gaps.json`, `tests/launches.test.ts`,
`tests/e2e/model-releases.spec.ts`). Pins P-U17-1..4 are requests (`.cache/redesign/pin-requests/U17.md`,
patches in this folder); they were applied only inside clean copies.

History of this build:
- 28 Oct, first attempt: built on HEAD 970660e + PIN-LAZY's frozen interface draft; cut off by the
  usage limit at about 08:55 UTC, container rebooted 10:28.
- 10:35-14:00, second attempt: verification on a draft-based copy (fixes found there are in the code:
  see decision 3); cut off by the second usage limit at 14:00 before these notes and the report.
- 16:36, this run: the files were verified again on a clean copy of **HEAD 970660e + PIN-LAZY's real
  build** (the main tree's PIN-LAZY files, identical to the copy PIN-LAZY's checker uses,
  `chk-pinlazy`), P-LAZY-1/2's pinned specs, the P-LAZY-4 lineage stub, U17's files and P-U17-1..4:
  what HEAD will be when U17 commits after PIN-LAZY (SPEC §5.2). Two changes to
  `ModelReleasesView.tsx` came out of the measurements (decision 3: a sort reorders the complete table
  in one commit; decision 18: the view is memoised against App's re-renders), and one out of the truth
  self-audit (decision 19: `dataStartOf`'s fallback comes from the data, with a new vitest case); all
  were re-verified. Results below.

## What was built

| File | Role |
|---|---|
| `data/releases/survey-gaps.json` (8,335 B) | Survey state per provider from `data/history/coverage.json`: a decision for all 15, verbatim quotes, gap spans, scope sentences, the batches run without web search. |
| `src/components/launches/ledgerModel.ts` | Pure helpers (ride the `launches` chunk): survey state per provider and period, period tables, the same-period comparison, placed marks, cadence, table rows, the API status join, every sentence the page prints. |
| `src/components/launches/layout.ts` | Timeline layout: lanes, up to 4 tiers, "+n" plates, survey spans, axis, data-end rule, ≥ 24 px hit boxes. Pure. |
| `src/components/launches/tween.ts` | SVG data-space tween (C-11): steps(6) ≤ 340 ms glide, steps(3) fade-in, > 100 moving marks swap, nothing under reduced motion. Removed marks fade out as ghosts (Timeline). |
| `src/components/launches/ModelReleasesView.tsx` | The view (replaces the 51-line stub): status line, intro band, chapters 01-05, export listener (export-ready/-gone), `rlRelease` deep link, arrival slices, deferred re-renders. |
| `Intro.tsx`, `Timeline.tsx`, `SamePeriod.tsx`, `QuarterGrid.tsx`, `Cadence.tsx`, `ReleaseTable.tsx`, `Controls.tsx`, `ApiStatus.tsx`, `Rail.tsx`, `hooks.ts` | The chapters, the controls, the API status cell, the chapter rail, small hooks. |
| `src/components/launches/launches.css`, `src/cosmic/pages/launches.css` | The view's skin (lazy, with the chunk) and the mono alias (the page sheet is imported by the view, as PIN-LAZY's `main.tsx` expects). |
| `tests/launches.test.ts` (41 tests), `tests/e2e/model-releases.spec.ts` (34 tests) | The SPEC's two test files. |

## Survey-gap decisions (`survey-gaps.json`; the truth audit reviews this file)

Every `quote` is a verbatim substring of that provider's notes in `coverage.json` (the vitest checks each
one), every provider has a decision, and the "none-stated" providers' named items are all found in the
ledger by name (vitest). The SPEC's minimum list is met; where the notes say more, the file says more:

- **Anthropic, Meta: none-stated** (Anthropic names claude-1.1/1.2/1.3, Claude Instant 1.1, Claude 3.5
  Sonnet; Meta six items; every one is in the ledger).
- **OpenAI: gaps**, partly surveyed Dec 2024 ("gpt-4o-mini-realtime/-audio (Dec 2024)"): the note names a
  release missing for want of a date, so the SPEC's rule marks the month; the "Not recorded as releases"
  list stays a classification, not a gap. OpenAI stays compared in Q3 2026 vs Q3 2025.
- **Google**: partly surveyed Dec 2024, Jan 2025, Mar 2025, Jun 2025 (four named experimental/preview
  releases without a date), plus the scope sentence.
- **DeepSeek**: not surveyed 2023-01-01..2024-07-24 and 2026-09-13..2026-10-21, partly surveyed Sep 2025
  (the V3.1 "Update" checkpoint name not in the sources read).
- **Mistral AI**: also partly surveyed May 2026 ("physics-AI models announced 2026-05-27 (no model named)").
- **NVIDIA, Tencent, Xiaomi, Thinking Machines Lab, Moonshot AI, MiniMax, Alibaba, Z.ai, SpaceXAI**: as the
  SPEC's minimum list. Alibaba and Z.ai share one scope sentence ("one batch").
- Ten batches ran without web search; their `noSearch` sentence is quoted.
With this file the default comparison is the SPEC's: "Total, 4 providers: 33 vs 16 models, +17 vs Q3 2025"
(Anthropic 5/2, Google 9/6, Meta 7/0, OpenAI 12/8), the other 11 named with their reason.

The file is kept one gap per line (8,335 B; the vitest caps it at 10,000 B). `prettier --check` flags it;
`data/**` is outside the repo's `npm run format` (`prettier --write src tests *.ts *.json`) and 63 data
files at HEAD are not prettier-formatted either, so it is left in the compact form the truth audit reads.
Every owned code, CSS and test file is prettier-clean.

## Decisions and where the build reads the SPEC narrowly

1. **Static ledger import.** The view imports `data/releases/ledger.json` statically (its own
   `release-ledger` chunk loads beside the view's chunk, as PIN-LAZY's lazy entry pulls it in) and decodes
   it at module evaluation, with the default placements and the lane order. The first commit therefore
   already holds every count and sentence, so no `loadLedgerIndex()` fallback and no `useRevealLate` are
   needed: the chapters exist from the first commit, and what mounts in them later (timeline, charts,
   gaps, table) is gated by the arrival CSS on `.reveal-in:not([data-grown])`, so it appears at rest.
   Export reads the decoded ledger synchronously, so no promise is awaited on click.
2. **Arrival.** The first commit (the one App marks `data-view-ready`) holds the status line, the
   intro's words, all five chapters with their headings, frame lines and words, the controls and the
   export action. The timeline, the charts, the gaps and the table each hold a placeholder with a
   `role=status` line, filled two frames after mount so it is announced (C-12.6; the table's says
   "Preparing the table of 415 models"). For the first 250 ms (`QUIET_MS`) nothing else runs: the first
   screen is whole in the first commit, so those frames belong to its arrival and to a first click.
   Then the intro's backdrop mounts, the table mounts with its first 50 rows and the rest follow 50 per
   task (`setTimeout` + `startTransition`), and the timeline, the charts and the gaps each render in an
   idle slice of their own (`requestIdleCallback`, 16 ms timeout). `.launches` says
   `data-stage="complete"` once the three slices have run, every row is in and no deferred render is
   pending. The table's FLIP is armed only once the arrival is over and the page has been idle
   (`useIdleAfter`), so the arrival never measures 400 rows; the chapter rail subscribes to the scroll
   engine a frame after mount (the engine calls a new subscriber at once, which read layout inside the
   mounting task). Heights: the timeline's placeholder takes the layout's exact height (the layout is
   pure and costs a few ms, so it runs as soon as the frame has a width); the charts' and the gaps'
   take container-query heights measured on this ledger at 13 widths (320-1920). Every entry's heading
   does not move between first paint and `data-stage="complete"` (≤ 2 px; the e2e asserts it at 1440).
   **Rows per slice: 50, not the 100 of the SPEC's arrival plan.** A row is about twenty elements, so a
   slice is the style and layout of about a thousand new elements plus the table's reflow; the smaller
   slice halves the longest table task the arrival can have (R-18) and costs no completion time: an
   interleaved A/B of the two builds today (`ROWS_CHUNK` 50 vs 100, 6 runs each, load 18-27, production
   builds) gave `data-stage` − `data-view-ready` medians of 3,491 vs 3,414 ms and longest task after the
   mount mark 746 vs 657 ms, both within run-to-run noise at that load (`run3/chunk-ab.jsonl`).
3. **Interactions.** The controls answer at once; the timeline, the charts and the table follow
   `useDeferredValue` copies in a background render; the heavy children are memoised; a row's cells
   (check words, source hosts, API status) are filled the first time it renders and cached per unit set,
   so later slices and filters reuse them. A filter or a search keeps the rows already shown and adds a
   slice; other units restart from the first slice (every row is a new one); the rest follow a slice
   per task. **A sort of the whole table keeps every row** (changed in this run, 17:30): they are the
   same rows, each keeps its memo, and React only moves them in one commit. Starting again from the
   first slice, as the earlier build did, removed and rebuilt ~365 rows: on production builds at load
   27-33 (`run3/sortprobe.mjs`, the two builds alternately, two rounds each) a sort under reduced motion
   took 1.5-2.2 s to complete with long tasks of 330-520 ms, and the reorder 0.44-0.62 s; with motion
   on, 0.9-1.9 s with long tasks of 250-510 ms against 1.1-2.6 s for the reorder, whose 8 sorts had no
   task over 50 ms at all. A sort while rows are still arriving still starts again. The slice effect also depends on
   the rows themselves: a slice that lands in the same render as a new set of rows is undone by their
   reset, so without that dependency the limit could commit at its old value with no slice left to
   come, and the table stopped at 50 rows (found by the e2e under load; a rapid-input stress on
   production builds, `scratchpad/u17/run2/rapid.mjs`, stalled in 9 of 16 rounds before the fix and 0
   of 16 after; the e2e "controls pressed in quick succession still bring every row in" guards it).
   While a deferred render or a slice is pending, `.launches` says `data-stage="staging"`, and
   "complete" again once it has run.
4. **Announcements.** `countedReleases()` groups an announcement as confirmed when any member is; a member
   whose own date is unverified is not carried by that check, so the timeline leaves it out of a confirmed
   announcement unless "Unverified dates" is on, and then names it "(unverified)". R-15 holds in both
   states, checked in vitest and e2e.
5. **Plates.** A "+n" plate cannot draw a member's halo, so its tip and accessible name carry
   ", confirmed from secondary sources only" for each such member.
6. **Provider filter dim** is opacity .58, not .55: at .55 Tencent's #6aa5e0 falls to 2.97:1; at .58 every
   ink keeps 3:1 on every surface (the contrast test runs with the Tencent filter on).
7. **Chapter rail.** `Rail.tsx` is the kit's SectionRail markup and classes with reads batched before
   writes, as the SPEC asks ("6 cells; reads batched before writes"); its cells keep their drawn size but
   take a 24 px target, as the Journal's rail does (the kit's 20 × 5 / 7 × 34 cells fail `targets`).
8. **Labels.** Selects are labelled with for/id beside them, never wrapped, so a select's name is its label
   alone ("Provider", not "Provider All providers OpenAI …").
9. **"No average is drawn."** stays under the gaps (SPEC §3.3, 5, quotes it). A-U17-6 bans the word in
   labels; the e2e checks every word of the view against the ban except this one sentence.
10. **Frame line 01** is the SPEC's literal `01 :: RELEASE LEDGER :: 415 MODELS :: 502 ENTRIES`; for the
   §6.6 deny-list ("models" within 3 words of 502): "MODELS" belongs to 415, and 502 reads "ENTRIES".
11. **Intro wording.** The band's sentences carry the SPEC's facts (n, the window named as the import
    date, the providers surveyed through it, those not surveyed after 12 or 20 Sep 2026, Z.ai partly, 4 of
    10 secondary-only), split into four sentences; the deck likewise.
12. **Deep link.** `rlRelease` switches on the unit's toggle (fresh mount: no filter, full year range),
    renders rows until the linked one is in, focuses it with the LOCK edge, and scrolls it to the middle
    once the page is complete, so nothing above it moves after the scroll. An unknown id says so
    ("No entry in the ledger has the id …").
13. **Compared-period mark** is a ::after bar (the kit's selected-tab underline), so `cursorShape` reads it
    as a shape.
14. **"No quarter is fully surveyed for all 15 providers."** (chapter 03 deck, SPEC §3.3 4a "and the deck
    says so") is computed from the gaps file (`fullySurveyedWords`, complete quarters only), so it stays
    true when U-DATA re-runs the batches; vitest checks it and a fixture with no gaps ("15 of 15 complete
    quarters are fully surveyed for all 15 providers.").
15. **Tip's Model Card.** The tip is a hover/focus plate (`aria-hidden`, C-16), so it says "Has a model
    card: its row below links to it" rather than holding a link; Enter on the mark focuses that row, whose
    last cell is the link.
16. **Open items (§0.2).** Chapter 01 ends with the one open-items sentence: "Not done yet: the 10 batches
    that ran without web search have not been run again, so their gaps stay marked." (computed from the
    `noSearch` entries; U-DATA closes it).
17. **Entry JS (A-U17-14).** The API status column uses U4's `AvailabilityTag`, `freshness()` and
    `countdownToday()` (A-U17-8 requires their words). `src/lib/availability.ts` is an entry module
    (`journalFigures.ts` imports it eagerly), so Rollup emits every export a lazy chunk uses inside the
    entry chunk: +1,680 B gz on PIN-LAZY's real build (392,012 → 393,692 B), not the ±0.1 kB the
    criterion asks. No U17 file can avoid it without re-implementing those words. P-U13-3 (U13's pin
    request: the presentation helpers move to `src/lib/availabilityWords.ts`) removes it for both units;
    U17's side is then two import lines (pin-requests/U17.md, "Note on A-U17-14"). Every-page CSS is
    unchanged to the byte (686,306 B with and without U17).
18. **The view is memoised against App's re-renders** (added in this run, 17:47): `export default
    memo(ModelReleasesView, () => true)`. The view uses none of its props (App passes a new `onNavigate`
    closure on every render), so nothing App re-renders for can change it. The first App re-render comes
    right after the view mounts (its export-ready signal enables the header action), and it used to
    render the whole view again on the way to that enabled button. Interleaved A/B on production builds
    (`run3/memo-ab.jsonl`, 6 runs each, load 21-25, deep link): first h2 → export enabled median 990.5 →
    511.5 ms, nav → export enabled 3,677.5 → 2,621.5 ms, TaskDuration 4.80 → 4.34 s, stage − content
    2,751 → 2,354.5 ms; longest task after the mount mark unchanged (454 → 459 ms at that load).
19. **No fixed date in the code** (added in this run, 18:53, from the §6.6 date-literal grep):
    `dataStartOf()` fell back to a literal "2023-01-01" when the ledger's coverage names no
    `surveyedFrom`; it now falls back to the first day of the earliest dated event, then to the data's end
    (never reached with this ledger, whose 15 providers all have `surveyedFrom`; the new vitest case "takes
    the window's start from the data, even when the coverage names none" pins it). The one other date
    literal in the unit's code, `rowsAgree()`'s `"2000-01-01"`, is a fixed day handed to
    `availabilityWords()` only to compare two rows' labels; it is never printed.

## Verification (resumed run, 28 Oct 2026 16:36-18:50 UTC)

Clean copy `scratchpad/wt-u17` (Vite 5200, backend 5201), built by
`.cache/orchestrator/clean-copy.sh wt-u17 5200 5201 <PIN-LAZY's 12 files> <U17's 19 files>`, then
`cp` of `.cache/redesign/build/PIN-LAZY/pins/tests/e2e/{cosmic-foundation,shell-navigation}.spec.ts`
and `draft-stubs/src/components/lineage/BenchmarkGraphView.tsx`, `git apply` of
`P-U17-1-3.App.patch` (applies cleanly to PIN-LAZY's real `App.tsx`) and
`P-U17-4.cosmic-foundation.patch` (result sha256 7968e072…2f716a, as in the pin request). A HEAD copy
`scratchpad/u17-head` (port-free: HEAD + PIN-LAZY's build + both P-LAZY-4 stubs + P-LAZY-1/2) serves the
A/B. Logs: `scratchpad/u17/run3/`, copied to `evidence/run3/` here (the earlier rounds' to `evidence/run2/`).

### Static checks (`run3/static.sh`, 16:46-16:48 UTC, load 4.7-5.4)
| Check | Command (in the copy) | Result |
|---|---|---|
| Types | `npx tsc -b` | clean |
| Unit tests | `npx vitest run` | 45 files, **838/838** (PIN-LAZY's 798 + U17's 40; 839 after decision 19) |
| Python | `npm run test:python` | 356 OK |
| Data | `npm run check:data` | ok (ledger, families, availability checks clean) |
| Build | `npx vite build` | ok |
| Budgets | `node scripts/check-budgets.mjs` (PIN-LAZY's script) | every row ok |
| Format | `npx prettier --check src/components/launches tests/launches.test.ts tests/e2e/model-releases.spec.ts src/cosmic/pages/launches.css` | clean (survey-gaps.json: see above) |

**After the changes** (17:30-18:56; the code as it stands in the main tree): `npx tsc -b` clean;
`npx vitest run` **839/839** (U17's 41, with decision 19's case); production build `run3/dist-final`
(outside the copy's root, so the dev server's watcher never reloads a test page): all 30 check-budgets
rows ok, entry 393,692 B gz, every-page CSS 686,306 B, `launches` chunk 24,413 B gz, arrival JS 78,981
B gz, lazy CSS 18,089 B, `cosmic-field` 8,773 B (8,774 in HEAD's build: its source is untouched, the
byte follows the hashed names it imports); prettier clean. E2E with decisions 3 and 18 in (`dist-memo`
and the dev server): `model-releases.spec.ts` **34/34** (1 worker, load 21 → 10,
`mr3.log`; the reduced-motion sort test 15.2 s), smoke set **134/134** (3 workers, load 5 → 20,
`smoke2.log`), and 24/24 of overview:565, reveal-late's "data-view-ready names …" for all 18 views and
both "export action waits for its view" tests, and both reveal-lazy-isolation "Tabbing through the rail"
tests (`extra2.log`); `cosmic-shell.spec.ts:457` passed alone at load 14 (16.8 s, `shell320b.log`). The
truth audit re-run on this build gives the same page text, hits, frames and CSV as before, byte for byte
(`run3/truth-final/`). After decision 19 (a fallback the real ledger never takes), the four e2e tests that
read the survey window and its periods passed again (first paint, the words, the default counts, the
partial Q4 2026: 4/4, `mr4.log`).

### Budgets (production builds, `node scripts/check-budgets.mjs --measure --dist …`)
| | HEAD + PIN-LAZY | + U17 | Cap |
|---|---|---|---|
| Entry JS (gz) | 392,012 | 393,692 (+1,680; decision 17) | 455,572 |
| Initial JS (gz) | 554,379 | 556,059 (+1,680) | 637,807 |
| Every-page CSS (raw) | 686,306 | 686,306 (0) | 745,738 |
| `launches` chunk (gz) | 613 (stub) | 24,343 | 60,000 |
| Arrival JS launches (gz) | 613 | 78,911 (= launches 24,343 + release-ledger 49,902 + releases 4,666) | 130,000 |
| Lazy CSS launches (raw) | none | 18,089 (two sheets: the page sheet and launches.css) | 20,000 |
| `cosmic-field` chunk (gz) | 8,774 | 8,774 | 14,000 |
Every other row (data files, other lazy views, `src/cosmic/**` lines, fonts, Math.random) is unchanged.
These are the first build's figures (16:43); the final build's are in "After the changes" above (the three
changes add 70 B gz to the `launches` chunk; entry and every-page CSS the same).

### End-to-end (dev server, `run3/pw.sh <log> <workers> <specs>`: `nice -n -15 npx playwright test -c .cache/pw.config.ts`)
| Run | Load | Result |
|---|---|---|
| `tests/e2e/model-releases.spec.ts`, 2 workers (`mr1.log`) | 3.4 → 15 | **33/34**; "reduced motion, both triggers: a sort swaps rows at once" timed out (34.6 s) as the load reached 15 |
| that test alone, 1 worker (`mr1-rerun.log`) | 11 → 10 | passed (14.3 s); again with `--trace on` at load 8: passed (20.9 s) |
| Smoke set (shell-navigation, page-header, readability, audit-helpers, cosmic-foundation with P-LAZY-1/2 and P-U17-4), 3 workers (`smoke1.log`) | 8 → 21 | **134/134** (6.0 min) |
| A-U17-15: `overview.spec.ts:565` (Explore further opens Benchmark graph / Model releases) | 18 | 2/2 |
| A-U17-15: journal roundup link | — | model-releases "the Journal's roundup link opens the ledger in place": passed in `mr1` |
| A-U17-15: cosmic-foundation (incl. P-U17-4's two changed tests) | — | in the smoke set: passed |
| A-U17-15: `cosmic-shell.spec.ts:457` (320 px, five views incl. launches, then the drawer) | 17-31 | timed out on the unit copy (2 workers and alone). **A/B (§6.3, `abtest.sh`, dev servers swapped on 5200, 1 worker, nice -15, interleaved):** HEAD 3/3 timed out (31.7, 32.8, 34.1 s) and the unit 3/3 timed out (31.7, 32.4, 33.5 s) at load 27-31: the same failure on HEAD under the same conditions, so load, not code. With the final code it passed alone at load 14 (16.8 s, `shell320b.log`); the previous attempt's draft-based copy passed it alone at load 7 (13.9 s, `run2/a15b.log`). |
| PIN-LAZY's launches tests: reveal-late "data-view-ready names launches…", "the Model releases export action waits for its view" | 11 | 2/2 |
| PIN-LAZY's `reveal-lazy-isolation.spec.ts` (U17's lazy CSS must not change the chrome, Overview or the catalog), 2 workers | 33-37 | 9/10; "visiting Agent monitor leaves Benchmark catalog…" (no U17 code involved) timed out, then passed alone (26.3 s at load 34). Both "Tabbing through the rail, which loads every lazy view" tests (launches included) passed. |

### Truth self-audit (SPEC §6.6; `harness/truth.mjs <dist> <out>`, production build, 1440 and 375, default and with previews, snapshots/variants and unverified dates on)
- No hit of now / currently / today / still / no longer served / awaiting / pending / Last supported /
  monitored / installed / checked through / docs sources / API docs / fully covered / % / share /
  mean / median / observations / cells, at either width, in either state.
- Reviewed hits, each justified: "Not checked" (U4's tag uppercases it to NOT CHECKED) appears exactly
  55 times by default and 66 with all units: the `unknown` availability rows, as A-U17-8 requires,
  never a missing date; "NO AVAILABILITY ENTRY" 251 / 290 (rows without an entry); "Live" ×16 are model
  names (Gemini 3.8 Live, GPT-Live) and Google's verbatim scope quote ("Live/audio-native models");
  "average" is the SPEC's "No average is drawn."; "MODELS near 502" is frame line 01 (decision 10).
- Routed and passed-date rows read P-AV-1's words ("the provider's notice said requests to this id would
  be routed to …", "retirement date passed · not confirmed by a docs check").
- Header: subtitle (P-U17-1), trace `SOURCE::data/releases/ledger.json` (P-U17-2), pill "Release ledger ·
  Snapshot" (P-U17-3); status line "Ledger built 22 Oct 2026 from sourced history imported 21 Oct 2026 —
  build and import dates, not check dates."; freshness "Seeded from sourced history on 22 Oct 2026; the
  scheduled monitor has not run yet." (`freshness()`, `lastScheduledRunAt` null).
- CSV: 10 columns (`releasesCsv`), 415 data rows and "Exported 415 models as CSV" by default; 502 rows and
  "Exported 502 entries as CSV" with all units.
- Frames: `02 :: TIMELINE :: 308 MODELS PLACED` (412 ENTRIES PLACED with all units and unverified dates),
  `04 :: GAPS BETWEEN RELEASES :: 276 GAPS` (350), `05 :: EVERY ENTRY :: 415 MODELS` (502 ENTRIES).
- R-3 grep: the two `?? 0` in `ledgerModel.ts` (`gapCount`, `introFacts`) start a per-provider count at
  its first increment; no missing count is printed as 0 (a lane's tallies are built with zeros for every
  lane, so a real zero prints "0").
- Date literals in the unit's code: none printed (decision 19).

### Performance (SPEC §6.4/§6.5)
Harness (kept here, so the orchestrator can re-run it): `harness/measure.mjs` (the §6.5 CDP recipe on a
production build that Playwright serves itself through `page.route`, so no port is used and two builds
run interleaved under the same load; modes `deep` = cold `/dashboard?view=launches`, `rail` = hover the
rail's "Model releases" until `__unibenchLazy.loaded("launches")`, then click, `dash` = cold Overview;
in-page toggle clicks for the interaction tasks), `harness/verdict.py` (medians, maxima, the R-17 /
R-18 / A-U17-13 verdicts), `harness/quiet.sh` (self-contained quiet-window run), `harness/tasks.mjs`
(a Chrome trace of the arrival's main-thread tasks after the mount mark). HEAD side: `u17-head` (HEAD +
PIN-LAZY's build + both P-LAZY-4 stubs). The machine was shared all afternoon (U16, U13 and PIN-LAZY's
checker): load 4-7 at 16:44, then 18-40.

**Round ab1** (16:44-16:46 UTC, load 4.1-6.7; 6 runs each, deep link; `run3/ab1.jsonl`):
| median (max), ms | HEAD stub | U17 |
|---|---|---|
| nav → h1 | 698 (1,138) | 597 (1,278) |
| nav → `data-view-ready` | 756 (1,148) | 739 (1,635) |
| nav → first h2 | 822 (1,156) | 777 (1,682) |
| nav → export enabled | 876.5 (1,200) | 881 (2,174) |
| `data-stage="complete"` − `data-view-ready` | — | 1,355 (2,026) |
| longest task after the mount mark | 0 (98) | 129 (270) |
| CLS | 0.027 | 0 |
| TaskDuration (s) | 0.81 | 2.03 |
A-U17-13 against this round: h2 777 ≤ 822 + 100 and export 881 ≤ 876.5 + 100 pass; R-18 median 129 <
200 passes; the maxima (longest task 270 > 250, stage − content 2,026 > 2,000) both come from the one run
at load 6.7, whose `data-view-ready` itself took 1,635 ms. Absolute bounds are for load < 4: pending-quiet.

**Earlier rounds of the same arrival design** (previous attempt, draft-based copies, `run2/ab-e7.jsonl`,
`ab-e8.jsonl`): at load 2.5-3.3 (ab-e7) R-18 median 104 / max 167 ms, stage − content median 1,588 /
max 1,973 ms (the max at load 5.75), h2 +46.5 ms and export +93 ms against the stub; at load 5-6
(ab-e8) 127.5 / 176 ms, 1,222 / 1,500 ms, h2 −41 ms, export −29 ms.

**Round ab2** (17:21-17:37 UTC, load 24-40; 6 runs per side and mode; `run3/ab2.jsonl`), for parity
under the same load only: every timing is stretched 3-6×. Deep link: h1 1,804.5 vs 1,747.5 (pass),
`data-view-ready` 2,608.5 vs 2,041.5, CLS 0 vs 0.027. Rail click: `data-view-ready` 1,976.5 vs 913. Dashboard
(the entry is 1,680 B larger): h1 3,717.5 vs 3,614 and `data-view-ready` 4,056.5 vs 3,988.5 (both pass),
first h2 4,501 vs 4,090. The unit's absolute numbers at this load (R-18 884 ms, stage − content 3.7 s)
say nothing about a quiet machine. Toggle tasks (median longest task in ms, load 24-40, the build before
the sort change): year 155, quarter 38.5, announcements 224.5, models 167, unverified 95 / 160.5 (on/off),
previews 506 / 545.5, provider 78 / 396.5, sort 439.5 / 311.5.

**Round q1, the final build** (18:14-18:20 UTC, load 2.2-4.9, the closest to quiet this afternoon; 6 runs
per side and mode; HEAD `u17-head/dist-ab` vs `run3/dist-memo` with both changes; `run3/q1.jsonl`):
| median (max), ms | deep HEAD | deep U17 | rail HEAD | rail U17 |
|---|---|---|---|---|
| nav/click → h1 | 580.5 (809) | 649.5 (815) | — | — |
| → `data-view-ready` | 634 (885) | 788.5 (1,025) | 214 (296) | 255 (311) |
| → first h2 | 676.5 (1,051) | 828.5 (1,135) | 227.5 (325) | 263.5 (337) |
| → export enabled | 726.5 (1,107) | 895 (1,377) | 236 (343) | 274.5 (355) |
| `data-stage` − `data-view-ready` | — | 1,151 (1,543) | — | 1,445.5 (1,529) |
| longest task after the mount mark | 0 (99) | 99 (262) | 0 (0) | 175.5 (301) |
| CLS | 0.027 | 0 | 0 | 0 |
Verdicts (`harness/verdict.py`): pass for stage ≤ +2 s in every run (deep and rail), R-18 medians (99, 175.5 <
200), CLS, and the rail click's h2 and export bounds (stub + 100 ms). **Over:** deep h2 (828.5 > 776.5) and
deep export (895 > 826.5) by 52 and 68.5 ms; R-18 maxima 262 (deep, one run at load 4.1) and 301 (rail);
R-17 `data-view-ready` +154.5 (deep) and +41 (rail). In this round the unit's h1, which no U17 code
precedes, was itself 69 ms later than HEAD's (the two entries differ by 1.7 kB), so part of the deep gap
is round noise: measured from h1, the view adds 85.5 ms to `data-view-ready` (HEAD 53.5, U17 139), 83 to
the h2 and 99.5 to the export. Per run, `data-view-ready` − h1 ranged 26-234 ms for U17 (52-146 for HEAD):
it depends on how much of the chunk fetch App's early preload overlaps with the shell's own first render.
Earlier rounds met both bounds (ab-e7, ab-e8, ab1); this one did not. **The quiet-window run decides
(pending-quiet below), on PIN-LAZY's repaired App** (its checker's round 0 asks to defer the module-level
preload to a microtask and to confine the export-ready re-render; both move these numbers).

**What the arrival's main thread does** (`harness/cpuprofile.mjs` on a source-mapped build,
`harness/forced.mjs`, `harness/invalidations.mjs`; load 5-10): before `data-view-ready`, U17's own code is
small (the largest item is `useWidth`'s first `getBoundingClientRect`, 14-33 ms, a layout the commit
would force anyway in LazyView's `revealLate`; the ledger decode, placements and rows are under 10 ms
together); the rest is the shell's. After it, the long tasks are layouts and style recalcs of the content
each slice adds (about 1,200-1,450 elements per 50 rows), forced early by three page-level observers that
react to the page growing: App's `useScrollEdgeFades` (`src/lib/motion.ts:963`, called at `App.tsx:1039`) reads every newly
inserted `.table-scroll` frame's scroll size from its MutationObserver, inside the React task that
inserted it (forced layouts of 46-200 ms when the table's and the charts' frames arrive); the scroll
engine re-reads its targets after each growth of `body` (`scrollEngine.ts:104` `refresh()`, 22-98 ms of style
and 23-69 ms of layout per slice); and the intro's `CosmicBackdrop` field (its own async steps, 12 ms
glyph atlas). A per-row `:has()` invalidation (`body:has(dialog[open]) .cs-ticker`, `shell.css:101`) and
the view transition of a rail click add style passes. None of these is U17's code; what U17 controls is
how often and how much its content grows the page.

**Toggles at load 8** (`run3/sortprobe.mjs`, reduced motion, 3 rounds, the build before the sort change):
median longest task sort 140 / 130, provider filter 0 / 115 (on/off), previews 89 / 93; every toggle
under 200 ms. With the sort change (load 27-33): a sort has no task over 50 ms (decision 3).

**Two more rounds on the final build:**
- `v-ab` (18:35-18:37, load 2.7-5.3, 6 runs each, deep link, no HEAD side): R-18 median 82 / max 141 ms,
  stage − content median 1,080 / max 1,477 ms, nav → h2 678, nav → export 728 ms. Two variants tried in
  the same round and **not adopted**, being no better: the table's head and frame in the first commit
  (so App's edge-fade observer never meets a new `.table-scroll` in a slice; 78 / 132 ms, 1,021.5 / 1,546
  ms) and, on top, the intro's field started only once the arrival is complete (77.5 / 136 ms, 1,027.5 /
  1,396 ms).
- `q2` (18:37-18:43, HEAD vs final, deep then rail; load 2.4 rising to 11): deep h2 882 vs 808 (pass,
  ≤ +100), export 1,030 vs 848.5 (over by 81.5), R-18 median 151 / max 307 (a run at load 4.5), stage −
  content median 1,419.5 / max 2,776 (a run at load 4.9 whose h1 alone took 1,296 ms against about 600 in
  the others); the rail half ran at load 4-11 and was over on every bound (R-18 median 253 / max 560).
- A third variant, the export-ready signal sent from a layout effect (so App enables the action in the
  view's own commit, before its first paint), was measured only at load 10-22 (`vle-ab.jsonl`), where it
  showed nothing either way; not adopted, untested at low load.

## Pending-quiet (for the orchestrator's quiet window, load < 4)
1. Performance (A-U17-13, R-17, R-18), self-contained (makes two port-free worktrees from the current
   HEAD and the main tree, builds both, runs 6 interleaved runs per mode, prints medians and verdicts,
   removes the worktrees):
   `/home/user/Unibench-YC/.cache/redesign/build/U17/harness/quiet.sh 6 "deep rail dash"`
   It checks: nav → h2 and nav → enabled export within the HEAD stub + 100 ms; `data-stage="complete"`
   ≤ `data-view-ready` + 2 s in every run; R-18 (median longest task after the mount mark < 200 ms, none
   > 250 ms); every toggle's longest task median < 200 ms; h1/content and CLS against HEAD (R-17) for the
   deep link, the rail click and the dashboard (the entry is 1,680 B larger). Any OVER line → re-run with
   `quiet.sh 12` (R-17's 12-run rule).
2. E2E at low load on a clean copy with U17's files: `tests/e2e/model-releases.spec.ts` (2 workers) and
   `tests/e2e/cosmic-shell.spec.ts:457` (1 worker): the two that timed out only under load 15+. The copy
   as this run made it (PIN-LAZY's files may be dropped from the list once they are in HEAD):
   ```bash
   R=/home/user/Unibench-YC; D=$R/.cache/redesign/build/PIN-LAZY; U=$R/.cache/redesign/build/U17
   S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
   cd $R && .cache/orchestrator/clean-copy.sh u17-gate 5200 5201 src/App.tsx src/lib/motion.ts src/main.tsx \
     src/components/LazyView.tsx src/components/lazy-view.css scripts/check-budgets.mjs vite.config.ts docs/COSMIC.md \
     tests/lazy-view.test.ts tests/e2e/reveal-late.spec.ts tests/e2e/reveal-revisit.spec.ts tests/e2e/reveal-lazy-isolation.spec.ts \
     $(ls src/components/launches/*) src/cosmic/pages/launches.css data/releases/survey-gaps.json \
     tests/launches.test.ts tests/e2e/model-releases.spec.ts
   W=$S/u17-gate; cp $D/pins/tests/e2e/{cosmic-foundation,shell-navigation}.spec.ts $W/tests/e2e/
   cp $D/draft-stubs/src/components/lineage/BenchmarkGraphView.tsx $W/src/components/lineage/   # until U16 lands
   cd $W && git apply $U/P-U17-1-3.App.patch && git apply $U/P-U17-4.cosmic-foundation.patch
   mkdir -p .cache && cp $R/.cache/orchestrator/pw.config.ts .cache/
   ATLAS_TEST_BASE_URL=http://127.0.0.1:5200 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=2 tests/e2e/model-releases.spec.ts
   ATLAS_TEST_BASE_URL=http://127.0.0.1:5200 nice -n -15 npx playwright test -c .cache/pw.config.ts --workers=1 tests/e2e/cosmic-shell.spec.ts:457
   ```
   This run's copies (`wt-u17` with its servers, the port-free `u17-head`) were stopped and removed at
   18:58 UTC; their logs are in `evidence/run3/`. Do not build a production bundle inside a copy while its
   dev server runs tests: Vite reloads open pages when an `index.html` appears under the root (seen at
   17:32); build with `--outDir` outside the copy.

## Open risks

1. **A-U17-13 and R-18 are borderline and not settled on this machine.** No round had load < 2 throughout.
   At load 2.2-5.3 (q1, v-ab, the first half of q2) the medians pass (R-18 82-151 ms; stage − content
   1.08-1.42 s), but single runs went over the maxima (R-18 262 and 307 ms; stage − content 2,776 ms),
   and the deep link's export bound was over in q1 and q2 (by 68.5 and 81.5 ms; the h2 bound passed in q2
   and in ab1, ab-e7, ab-e8). The rail click is worse: in q1 R-18 175.5 / 301 ms and its h2/export within
   bounds; in q2's loaded half over on everything. Measured from h1, the real view adds about 85 ms to
   `data-view-ready` and 100 ms to the export over the 0.6 kB stub. `harness/quiet.sh` on PIN-LAZY's
   repaired App decides. If it fails there, the remaining levers in this unit's files, in the order the
   traces suggest: send export-ready from a layout effect (the action is then enabled in the view's own
   commit); keep chapters 03-05 out of the first commit; reserve the table's final height so the page
   stops growing slice by slice (each growth makes the scroll engine and App's edge-fade observer read
   layout again).
2. **R-17 against a stub.** HEAD's launches is the U0 stub (one panel, 0.6 kB); the real view's
   TaskDuration, style and layout counts and `data-view-ready` are necessarily above it. The SPEC sets the
   view's own bounds in A-U17-13 (h2 and export within the stub + 100 ms, R-18, stage ≤ 2 s); the R-17
   comparisons that do apply are the shell's: h1 (pass in q2 and ab1, +69 ms noise in q1) and the
   dashboard (pass at load 24-40, ab2).
3. **Entry JS +1,680 B gz** against A-U17-14's ±0.1 kB (decision 17): P-U13-3 or the orchestrator's
   acceptance.
4. **E2E under heavy load.** The reduced-motion tests take 16-28 s at load 10-15 with 2 workers (each
   opens the view, runs both triggers and three screenshots per trigger), so at load ≥ 15 one of them
   can pass 30 s; alone they take 14-21 s. `cosmic-shell.spec.ts:457` fails identically on HEAD at load
   27-31 (A/B above). The gate's run at load < 8 should be clean; if not, A/B it and re-run alone.
5. **Three code changes landed in this run after the first full e2e pass** (the sort reorder of decision
   3 at 17:30, the memo of decision 18 at 17:47, the data-derived fallback of decision 19 at 18:53). All
   were re-verified (tsc, vitest 839/839, every budget row, model-releases 34/34 with decisions 3 and 18
   and the window tests again after 19, smoke 134/134, the launches tests of PIN-LAZY's specs, the truth
   audit): see "After the changes" above. The independent checker should treat them as part of the
   unit.
6. **PIN-LAZY's repair round** (its checker's round 0: defer App's module-level preload to a microtask,
   confine the export-ready re-render) changes App code this view's timings depend on; re-run
   `harness/quiet.sh` on the repaired App before U17's commit.
7. P-U17-4 applies to P-LAZY-1's pinned `cosmic-foundation.spec.ts`; if P-LAZY-1 is not applied first,
   use `P-U17-4.HEAD-shape.cosmic-foundation.patch`.
8. U-DATA will change the counts this spec pins (415/502, 308, 33 vs 16, the 55/251 join, …); the view
   computes everything from data, so only the tests' literals move (SPEC §4 U-DATA).
