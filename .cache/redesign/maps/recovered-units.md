# Recovered units: what the lost round built, decided and learned

Read-only digest for the 28 Oct rebuild. Repo at HEAD e26b58f; nothing in the repo was edited.

**Sources.**
- `.cache/orchestrator/recovered-raw.md` (1,743 lines), read in full. It holds the orchestrator's tool
  calls, checker verdicts, commit-prep results and check-in notes from 23 Oct 10:16 to the weekly-limit stop
  at about 16:30 UTC.
- The same session transcript, used only to fill gaps the extract's keyword filter dropped. It holds the
  compaction summary at its head, and the exact edit commands the orchestrator ran for the U13, U7 and U6
  truth fixes and for the cosmic-foundation split. Quotes below are copied from those commands.
- Several workflow results were already cut short in the transcript itself (each "truncated N chars, full
  result in tasks/*.output"; those files are gone). So the U9, U10, U11, U12 and U17 designs are known only in
  outline. Each section says what is unknown.

**Where every unit stood when the work was lost.** Nothing past e26b58f was ever committed.
- Verified and waiting on PIN-LAZY: U13 and U7.
- Verified, but in a truth or commit-prep loop: U6 and U16.
- In repair or re-verify: U8, U9, U10, U11, U12 and U17.
- PIN-LAZY was a draft, never verified.
- U18 and U19 were never started.

Several dates in this digest come from the 23 Oct transcript, not from HEAD. They are marked "(at the time)".
Line numbers marked "HEAD" were re-read at e26b58f today.

---

## 0. Rules and lessons that apply to every unit

### 0.1 Rulings that are still in force
- **The budget is never raised, and a test timeout is never raised.**
  - A slower page than HEAD is a unit failure. U8, U11 and U16 were all sent back for this after passing
    their checkers.
  - Splitting a test per view or per action is allowed. The orchestrator split cosmic-foundation (§2.6).
  - A checker suggested adding `test.setTimeout(90_000)` to the pinned cosmic-foundation test. That was
    explicitly refused: fix arrival cost instead.
- **An every-page CSS overage that comes only from eager view sheets is "waiting on the lazy pin", not a
  unit failure** (ruling of 23 Oct 10:30). Units must not cut the restyle to fit the old number. Trims of
  plain dead code are fine. Units must not add CSS they do not need.
- **Commit gate.**
  - An independent checker's clean verdict.
  - A clean-copy check on the current HEAD.
  - A commit message fact-checked against the code.
  - A truth audit of the words on screen (`truth_problems_on_screen` must be empty).
- **How a unit is reopened.** The orchestrator writes the problems as `failures` into
  `.cache/redesign/build/verdict-<U>.json` and relaunches the build workflow at `start: repair`. The repair
  must fix exactly those, add tests that pin the corrected words, and change nothing else.
- **Who owns what.**
  - Only U10 edits `src/App.tsx`; other units send pin requests.
  - `src/lib/motion.ts` belongs to U1/U19.
  - `scripts/check-budgets.mjs` belongs to U0/U19.
  - `tests/e2e/cosmic-foundation.spec.ts` was orchestrator-owned once split.
  - The untouchable list is off limits to everyone except U18: `public/continuum/**`, `docs/DESIGN.md`,
    `docs/PULSE_REFERENCE_INTEGRATION.md`, `scripts/pulse-session-hooks.py`, the untracked Pulse test files,
    `src/polish.css` §1, `src/components/evidence/evidence.css` and `src/lib/cohort.ts`.

### 0.2 Truth slips the checkers missed and the commit audit caught (all with fixes below)
| Unit | What the page said | Why it was wrong | Fix |
|---|---|---|---|
| U13 | "20 of 42 listed **docs** sources are enabled" | 19 of the 22 sources not enabled are third-party pages: forums, news, gateways, a GitHub issue | "listed sources" (§4.3) |
| U13 | "Models UniBench never scored are included; they open in Model releases." | 22 of 102 unavailable entries (20 Tinker, 2 Vertex AI) have no link | §4.3 |
| U13 | `API PRICING :: ${n ?? 0} MODEL CONFIGURATIONS` and tab badge `|| 0` | would print 0 with no pricing snapshot | "API PRICING :: NO SNAPSHOT"; no badge |
| U16 | status line called the history import day a check ("version dates checked through …") | 21 Oct 2026 is an import date | "Catalog snapshot · sourced version history imported 21 Oct 2026" |
| U16 | chart 3 counted record nodes as "benchmarks" | they are catalog records | "catalog records" |
| U16 | list-view domain heading showed two bare numbers | no units | "50 families · 103 records" |
| U6 | "Rank among N models in this report" | the cohort is configurations | "model configurations" |
| U6 | "All models [75]" | 75 configurations | "[75 configs]" (sr: "75 model configurations") |
| U6 | "Historical scores — no longer served on the API" | present tense for statuses the monitor never read | "Historical scores — marked unavailable on the API" |
| U7 | cover frame "SNAPSHOT 12 Sep 2026" | a hard-coded pricing baseline literal, shown as the card's snapshot | no date on the cover frame |
| U7 | "API STATUS :: <provider> :: NOT CHECKED" above an "Available" pill | a missing date is not a missing check | no date named |

### 0.3 Performance method that counted as proof
- **Metrics.** CDP metrics (`TaskDuration`, `LayoutCount`, `RecalcStyleCount`), longest task, TBT, and time
  from navigation to the first heading and to an enabled first action.
- **Comparison.** Interleaved A/B against a HEAD-only clean copy on the same machine, alternating runs (U8
  used 6 per copy). Report medians and maxima.
- **Load.** Run timing tests alone with `nice -n -15`. U16's keyboard race was also to be proved under 6x
  CDP CPU throttling.

### 0.4 Failures that also failed at HEAD under load (A/B'd on 23 Oct; load 30-55 on 4 CPUs)
The BRIEF's 28 Oct baseline passed the whole smoke set (131/131) at load under 8. So these were load, not
code. From now on, a failure in this list belongs to the unit unless a HEAD copy under the same conditions also
fails.
- **vitest** (5 s per-test budget or a timing assertion; each passed alone):
  - `tests/benchmarkReviews.test.ts:32` "retains all 190 original research records …"
  - `tests/ontology-regressions.test.ts:150` "every nonzero report-domain count …"
  - `tests/pixel-dither.test.ts:173` "leaves in reading order …" ("exit compile-out")
  - `tests/model-card.test.ts:130` "builds all 81 cards in under a second" (took 1269-1877 ms; HEAD failed
    it too)
- **e2e:**
  - `live-backend.spec.ts:5`: the summary click at line 38 times out.
  - `audit-helpers.spec.ts:626`: "frames are sampled every frame" saw 7 frames where more than 8 are expected.
  - `readability.spec.ts:69`: the galaxy-scene `data-count` 527 is not found, at all 5 widths.
  - `readability.spec.ts:95`: the secondary workspaces' font floors at 375 and 1440 hit the 30 s timeout.
  - `shell-navigation.spec.ts:34`: Fetch & pricing; Observatory was flake.
  - `shell-navigation.spec.ts:92`, `:120` (the comparison tray at 1440 and 375) and `:148` (global search to
    an exact catalog record).
  - `cosmic-foundation.spec.ts:108` (HEAD's stub version): once it failed at HEAD at line 117 (an empty crumb,
    slow page); another time it passed 2/2 at HEAD in 26.2 s and 29.6 s, close to the 30 s default.
  - `model-card.spec.ts:693` (HEAD numbering): the GPT-5.6 Sol card at 1920 hit its 120 s budget.
  - `ops-motion:84`: flaky at HEAD.

### 0.5 Budget arithmetic measured in the lost round (kB; CSS raw, JS gz)
| Copy | Entry JS | Initial JS | CSS every page | Lazy CSS | Notes |
|---|---|---|---|---|---|
| HEAD 3fde6c7 | — | — | 738.8 | — | before U14 |
| HEAD e26b58f | 449.7 | 612.1 | 745.2 | — | 0.5 kB left |
| U13 on 3fde6c7 | **454.5** | 616.9 | 742.6 | — | about 3 kB over once on e26b58f |
| U7 on 3fde6c7 | **454.4** | 616.7 | 745.2 | — | cosmic CSS lines 1882 of 2400 |
| U16 on 3fde6c7 / e26b58f | 449.4 / 449.8 | 611.8 / 612.3 | 738.9 / 745.3 | lineage 14.4 of 20 | lineage chunk 34.0 of 70 gz; no every-page CSS from U16 |
| U6 (e26b58f, round 3) | — | — | 751.6 → **741.4** | — | after making SourceProfiles lazy |
| U12 on 3fde6c7 | — | — | **752.9** | — | adds 14.1 kB |

- Entry JS is tight too: 455.6 kB is the cap, and U13 and U7 each left about 1.1 kB. PIN-LAZY helps JS
  as well as CSS.
- `families.json` is 178.8 of 180 kB, so U16 cannot precompute much layout into it.

Raw source sizes of the eager view sheets at HEAD (unminified bytes, for choosing what PIN-LAZY moves):

| Sheet | Bytes |
|---|---|
| journal.css | 83,422 |
| monitor.css | 68,057 |
| frontier.css | 53,514 |
| models.css | 52,365 |
| reviews.css | 47,553 |
| modelcard.css | 45,569 |
| live.css | 44,399 |
| release-matrix.css | 37,981 |
| reference.css | 37,808 |
| mc-diagrams.css | 37,068 |
| observatory.css | 36,691 |
| comparison.css | 35,462 |
| mc-results.css | 30,733 |
| strata.css | 22,891 |
| profiles.css | 16,788 |

---

## 1. PIN-LAZY: secondary views behind React.lazy, with late-mounted blocks choreographed

**Status when lost:** a draft in a scratch worktree, never verified. The build ran from 10:18 to the
container restart at about 14:42, still doing A/B re-runs (a task named "A/B rerun of the 78 failures on HEAD
then pin"). It was relaunched at 14:45 and died at the weekly limit. The notes file was never written. The
draft patch was dated 11:31 and was 33,144 bytes.

### 1.1 Why it exists (U12 pin request §1 and §1a, quoted in recovered-raw.md lines 248-298)
- **Every page carries every view's CSS.** `src/App.tsx` imports almost every view statically, so each
  view's sheet loads on every page.
  - HEAD lines 77-121: ReferenceViews (Ontology, Sources, Evidence at 78-82), ComparisonView 83,
    ReleaseMatrix 84, ModelWorkspace 87, Journal 89, KineticObservatory 90, EvidenceStrata 91,
    AgentMonitor 108, FrontierLab 109, LiveSources 119, ReviewWorkspace 120 and ModelCard 121.
  - Only BenchmarkGraphView and ModelReleasesView are lazy: HEAD lines 145-150, rendered in one Suspense at
    HEAD 2414-2427 with the fallback `p.cs-loading[role=status]` "Loading <label>".
- **The three U12 sheets alone are about 81 kB minified.** Moving them off every page takes every-page CSS
  to about 672 kB.
- **§1a, the blocker:** `useScrollReveal` (HEAD `src/lib/motion.ts:432`, called at HEAD `App.tsx:916`
  with `placeKey`) is a `useLayoutEffect` that runs once per place.
  - It queries `CHOREOGRAPHY` (HEAD :346) in `main` on the commit that changes the place.
  - A lazy view commits its Suspense fallback first, so its blocks mount after that query and are never
    choreographed on a first visit. A revisit is fine.
  - Specs that pin first-visit arrivals:
    - reference-upgrade "the chain arrives" and "the card's bars grow as it arrives";
    - report-coverage-upgrade: `.release-chart-panel.reveal-in` count 1, and the bars' grow;
    - compare-lab-upgrade `arriveAll`, which waits for `.reveal-pending` to clear.
  - At HEAD, `reveal-pending`/`reveal-in`/`arriveAll` appear in 8 specs: compare-lab-upgrade (12 matches),
    reveal-revisit (15), motion (10), live-upgrade (2), monitor-upgrade (2), timeline-upgrade (2),
    model-card (1) and report-coverage-upgrade (1).
- **Other units asked for the same.** U14 asked for AgentMonitor lazy. U6 asked for Model scores lazy
  ("about 70 kB of CSS off every page"); it later withdrew that request after making only its profiles lazy.

### 1.2 The job as specified (orchestrator's pin-lazy-views workflow, 10:18)
1. **Lazy views in `src/App.tsx`.** Use `React.lazy` with named exports via
   `.then(m => ({ default: m.X }))`, inside Suspense boundaries that reuse the existing loading treatment.
   - **Keep eager:** the shell, the landing Overview, the inline Benchmark catalog, Inspector,
     CommandPalette, CompareTray, and anything on screen at first paint.
   - **ModelCard** opens as an overlay from many places. Make it lazy only if its open path stays correct
     (a loading state and focus handled); otherwise leave it eager and say why.
   - **Diff scope:** the import region and the render sites only, so the patch applies on top of U10's App.tsx
     edits. `lazy` and `Suspense` are already imported.
2. **`useScrollReveal` choreographs late-mounted blocks exactly as if they had mounted synchronously.**
   - Same reveals, order and stagger.
   - The same reduced-motion behaviour: the system setting AND `:root.motion-reduced`.
   - The same kept-view/revisit rules and the same `SKIP` (HEAD :383 `.frontier-lab, .continuum-host`).
   - No double choreography, and no leak: disconnect on cleanup or place change, bounded in time.
   - Either a MutationObserver on `root` for a bounded window or an explicit "view ready" signal from the
     lazy boundary is acceptable. Pick the more robust one and explain why in a comment.
3. **`scripts/check-budgets.mjs`.** Add one `lazyCss` cap per new CSS-carrying chunk, set at the measured
   size plus about 25%, rounded up to a whole kB.
   - Key it by the lazy entry's source file (the manifest has it), not by new manual chunks:
     `vite.config.ts` has `onlyExplicitManualChunks: true`.
   - Leave `BUDGET.initialCssBytes` exactly as it is (HEAD :63). Today's caps are lineage 20 and launches 20
     (HEAD :66-69).
4. **Docs.** One paragraph in `docs/COSMIC.md` (the budgets section): which views load on first visit and
   why, and that late-mounted blocks are choreographed.

**Checks a clean pin must pass:**
- tsc, vitest, test:python, check:data, build and check-budgets. Every-page CSS must be "well under" 745.7 kB;
  report the numbers.
- Playwright: shell-navigation, page-header, readability, audit-helpers and cosmic-foundation.
- Every spec matching `reference*`, `report-coverage*`, `compare-lab*`, `model*`, `journal*`,
  `observatory*`, `monitor*`, `frontier*`, `live*` or `review*`.
- Every spec that greps for `reveal-pending`, `reveal-in`, `CHOREOGRAPHY` or `useScrollReveal`.

**What the checker was to prove:**
- (c) Open `?view=reference`, `sources`, `compare`, `models`, `journal` and `observatory` directly by URL.
  The blocks get `reveal-pending` then `reveal-in`, or rest under reduced motion, both via `emulateMedia`
  and via `:root.motion-reduced`. A revisit still rests, nothing is choreographed twice, and the observer
  is torn down.
- (f) Keyboard: the skip link to `#main-content`, command palette navigation, and the model card's open and
  close if it was made lazy.

### 1.3 What the draft contained (diff stat of the worktree at 12:10 and 14:44)
| File | Change |
|---|---|
| `src/App.tsx` | 191 lines |
| `src/lib/motion.ts` | 173 lines |
| `src/components/LazyView.tsx` | **new**, 101 lines |
| `scripts/check-budgets.mjs` | 37 lines |
| `tests/e2e/reveal-revisit.spec.ts` | +49 lines (the file exists at HEAD, 529 lines) |
| `docs/COSMIC.md` | +2 lines |
| `src/components/monitor/monitor.css` | 6 lines (a U14 file; not explained) |
| `vite.config.ts` | +2 lines (the harness `cacheDir`/`fs.allow`; must not ship) |

- Total: 7 files in src/scripts/docs/tests, 447 insertions and 112 deletions. A new `LazyView` component
  suggests the "view ready" signal route was chosen, but the design text is lost.
- **Open orchestrator question:** why `monitor.css` and `vite.config.ts` changed. The ruling was to revert
  them unless the notes justified them.

### 1.4 What follows once the pin lands
- Re-run the clean-copy budget check for U6, U7, U8, U9, U10, U11, U12 and U13 on the new HEAD.
- U13 and U7 commit right after that.

---

## 2. U16 Benchmark graph (view=lineage)

**Status when lost:**
- Round 4 passed its checker after the truth fixes.
- Commit prep on e26b58f (14:36) was **not clean**: three tests failed 3/3 alone at load about 41, all while
  the lazy view arrived. Every other check passed.
- It was sent to an arrival-performance repair, which died at the limit.

### 2.1 Files (25 owned, plus the orchestrator's pin file)
- `src/components/lineage/` (18 new files): BoardSvg.tsx, Counts.tsx, Dossier.tsx, FamilySvg.tsx,
  FamilyTable.tsx, FindBenchmark.tsx, Key.tsx, LaneChart.tsx, Lineages.tsx, OutlineList.tsx, Universe.tsx,
  UniverseSvg.tsx, VersionFamilies.tsx, lineage-view.css, lineageState.ts, matter.ts, paint.ts, words.ts.
- Modified: BenchmarkGraphView.tsx (the 52-line stub at HEAD).
- `src/lib/benchmarkGraph.ts` and `src/lib/lineageLayout.ts` (both exist at HEAD from U3, 1,040 and 557
  lines); `src/cosmic/pages/lineage.css` (a 6-line stub at HEAD).
- Tests: `tests/benchmark-graph.test.ts`, `tests/lineage-layout.test.ts` and the new
  `tests/e2e/benchmark-graph.spec.ts` (42 tests).
- Pin file: `tests/e2e/cosmic-foundation.spec.ts` (§2.6).
- Not U16's: `src/lib/benchmarkReviews.ts` (U11). U16 only imports `benchmarkReviewDataset`, which exists at
  HEAD.

### 2.2 What was on screen (words and structure recovered)
- **First heading** (h2): "Universe". The h1 stays "Benchmark graph".
- **Header actions:**
  - "Export families (CSV)" downloads `unibench-benchmark-families.csv`, dispatches
    `window` CustomEvent `unibench:export` with detail `"lineage"`, and writes
    `Exported N families as CSV` into `.lineage [role=status]`.
  - A destination button, "Benchmark catalog", goes to `view=explore`.
- **Levels.** L0 Universe (`.lg-universe`). L1 is a domain, e.g. "Agentic execution". L2 is a family, e.g.
  "Terminal-Bench". The keyboard path: Tab into the graph, step down a level, Back restores.
- **Table equivalent.** `#lg-every`, with rows `tbody tr[data-family]`.
- **Status line** (12px, 8.43:1 contrast): "Catalog snapshot · sourced version history imported 21 Oct 2026".
  - The helper `snapshotWords` returns `Catalog snapshot · sourced version history imported <d Mon yyyy>`.
  - No "checked", "as of" or "now" wording anywhere on the page.
- **Chapter 02:** version lanes plus a "ladder".
  - Unverified dates get a hollow glyph.
  - There is a month span under the rule, and leader lines from the labels below the rule.
  - "R plate" markers.
  - The lanes repeat the ladder for 18 of 32 families; §4.6 of the old SPEC required them.
- **Chart 3:** title "Catalog records first named in a model report, by month".
  - A tally: "+ 354 catalog records never named in an imported report".
  - A note: "· a count, not a ranking".
  - The column aria-labels and the month-list header say "catalog record(s)".
  - The count is `node.kind === 'record'`.
- **List view (OutlineList):** 15 domain headings.
  - Each reads "N families · M records" (e.g. "50 families · 103 records"), or "No primary records".
  - These come from the helper `domainCountWords`; the text is 12px at 8.23:1.

### 2.3 Truth problems and fixes (round 4; all verified on a clean copy)
1. **Status line.**
   - Old: it printed the history import day as "version dates checked through <date>". SPEC §4, around line
     949, asked for "Version dates checked through <manifest date>".
   - New: "Catalog snapshot · sourced version history imported 21 Oct 2026".
   - The graph field `checkedThrough` was renamed `historyImportedAt`, so it cannot be mistaken for a check
     date. **At HEAD the old name is still there:** `benchmarkGraph.ts:334, :788, :883, :899`, and
     `tests/benchmark-graph.test.ts:136` pins `coverage.checkedThrough`. Redo the rename.
   - `families.json` `historyImportedAt` and the history file's `importedAt` are both 2026-10-21.
   - **Ruling:** the SPEC wording itself must change so that no later unit brings the phrase back. A true
     "checked through" date would need `build-benchmark-families.py` to carry the latest
     `verification.checkedOn` into `families.json`, which is outside U16.
2. **Chart 3.** Old: the record nodes were called "benchmarks". New: "catalog records" in the title, column
   aria-labels, tally and month list. A unit test checks that the monthly counts plus "never named" equal all
   record nodes.
3. **List-view domain headings.** Old: two bare numbers. New: "50 families · 103 records", or "No primary
   records".

**Tests added in round 4:** three unit tests and one e2e words test.
- The e2e test compares the page to `snapshotWords` and `domainCountWords`, so a wrong helper would pass
  both; it also pins literal phrases.
- `tests/benchmark-graph.test.ts` + `lineage-layout.test.ts` passed 40/40 with U16. At HEAD they have 28
  `it(`/`test(` lines (18 + 10), so U16 added about 12 unit tests.

### 2.4 Performance: the reason it was not committed
- **One arrival task of 1.65-1.76 s** on the preview build at load about 30. It is the derivation plus
  `layoutUniverse` (HEAD `lineageLayout.ts:146`) in one synchronous run.
  - Preview timing at load 45: lineage 13-16 s, explore 15-22 s, dashboard 6-9 s.
- **Failing 3/3 alone** at load about 41 (`--workers=1`, `nice -n -15`). The cosmic-foundation line numbers
  here are the pinned, split version's, not HEAD's:
  - `cosmic-foundation.spec.ts:108` "registered" runs out at the lazy "Universe" heading wait (:130) or the
    rail `evaluateAll` (:136). HEAD's stub passes in 26-30 s.
  - `cosmic-foundation.spec.ts:169` "the Benchmark graph's export action" runs out at the click/download
    (:187-188) or the empty status (:195).
  - `benchmark-graph.spec.ts:192` keyboard: it stays at L1 "Agentic execution" when :261 expects
    "Terminal-Bench", at its 120 s budget.
- **Earlier flakes:**
  - `benchmark-graph.spec.ts:856` and `:192` passed only on a third alone run. The failed runs still showed
    "Loading Benchmark graph" after the 7 s wait.
  - `:911` (reduced motion) has a 7 s wait for `.lg-universe` at :917.
  - Also flaky under load: :95, :422, :498, :796, :945 and :961.
- **The repair as specified (14:30):**
  - Paint the page header, the "Universe" heading, the header actions (export must work as soon as its
    button shows) and the table/list first.
  - Then derive and lay out the universe in chunks that yield (`scheduler.yield` / `setTimeout(0)` /
    `requestIdleCallback` with a deadline), or precompute at build time if it fits the 180 kB
    `families.json` budget (it is at 178.8 kB, so little fits).
  - No visible jump.
  - Measure longest task, TBT, navigation to the "Universe" h2 and navigation to an enabled
    "Export families (CSV)", interleaved A/B. The longest task must be **well under 200 ms**.
  - **Keyboard race:** find whether a key event is lost or applied to stale state while arrival work runs (a
    handler bound before layout, a focus target re-created after layout, a stale closure). Fix the code, not
    the test. Prove it 3/3 alone at load, plus under 6x CPU throttling.
- The BRIEF's lesson stands: build U16 to arrive cheaply from the start.

### 2.5 Open quality notes (checker rounds 3-4, not failures)
- **Dropped labels in chapter 02:** at 1440, Terminal-Bench 4.0 has no label (3.0 takes the row above, the R
  plate the row below). At 320, 3.0 is unlabelled in the lane. The ladder keeps both, and the names stay in
  the accessible name and tooltip.
- **Labels below the rule overlap leader boxes by 1 px:** 10 cases at 320 and 5 at 1440 (BFCL,
  Terminal-Bench, SkillsBench, AA-II v4.1.1, OSWorld).
- **Phone leaders:** a crowded family's leaders fan into a knot about 20-30 px wide (Terminal-Bench at 320).
- **Unverified dates under the rule** use the same solid span as confirmed ones (AA-LCR v1.1, SimpleQA
  Verified). A dashed span would match the hollow glyph.
- **Chart 3 at 320:** the frame label is cut ("…FIRST NAMED IN A REF+"), and the note wraps after "· A".
- **Header trace** still reads `SOURCE::DATA/RAW/ATLAS.JSON`. This is pin #1 to App.tsx: HEAD `viewSources`
  at App.tsx:363-378 maps `lineage: "data/raw/atlas.json"`. It should become `data/benchmarks/families.json`
  (the comment at HEAD 358-362 says so).

### 2.6 Pins and test changes
- U16 pins #1-#3 are App.tsx changes for U10 or U19; #1 is the trace source above.
- #4 (vite `onlyExplicitManualChunks`) and #5 were already in HEAD.
- **#7 is cosmic-foundation**, which the orchestrator rewrote and owned. Against HEAD's
  `tests/e2e/cosmic-foundation.spec.ts`, the changes were:
  - **"registered" (HEAD :108):** uses
    `const firstHeading = { lineage: "Universe", launches: "Arriving in this build" }[view]` with
    `toBeVisible({ timeout: 30_000 })`. HEAD :124 looks for the h2 "Arriving in this build" for both views.
    U17's own pin 1 later sets launches to "The release ledger".
  - **HEAD :163**, the combined "the new views' header actions: export events and their destinations", was
    split into one test per view and action:
    - "the Benchmark graph's export action: event, download and status": `open(page, "lineage")`, then wait
      for `#lg-every tbody tr[data-family]` with a 20 s timeout, the export event `"lineage"`, the download
      name, and the status `/Exported \d+ families as CSV/`.
    - "the Benchmark graph's destination action opens the Benchmark catalog": `open(page, "lineage")`, then
      click "Benchmark catalog" and expect `view=explore`.
    - "the Model releases header actions: export event and destination": "Export ledger (CSV)" gives
      `"launches"`; then "API availability" goes to `view=live` with the h1 "Fetch & pricing".
  - No `test.setTimeout` anywhere.

---

## 3. U17 Model releases (view=launches)

**Status when lost:**
- Repair round 2 finished at about 11:48.
- The re-verify at about 14:16 found **one failure, whose text is lost**.
- The relaunched repair died at the limit.

**Known files:** `src/components/launches/ModelReleasesView.tsx` (the 51-line stub at HEAD), plus new
`src/components/launches/shared.ts` and `src/components/launches/Controls.tsx`. The rest of the list is
truncated. It owned its lib, CSS and tests.

**Known words and behaviour:**
- First heading (U17 pin 1, applied in cosmic-foundation's "registered" test with U17's commit): **"The
  release ledger"**.
- Header actions: "Export ledger (CSV)" dispatches `unibench:export` with detail `"launches"`.
- A destination button, "API availability", opens Fetch & pricing. U13 pins `liveTab=availability`, so it
  lands on the availability tab.
- The launches chunk is 0.6 kB gz at HEAD (the stub) against a 60 kB cap. The lazy CSS cap is 20 kB; the stub
  has no own sheet, so the check is skipped.

**Pins** (recorded at the end of `pin-requests/U17.md`, now lost):
- Pin 1 (the cosmic-foundation launches heading) goes with U17's commit.
- Pin 2 (App.tsx) was deferred to U10/U19. It is probably the trace source: HEAD `viewSources.launches` is
  `"data/frontier/registry.json"`. The HEAD comment at App.tsx:358-362 says it should follow to
  `data/releases/ledger.json`.
- Pin 3 was applied in the tree; its content is lost.
- No CSS budget raise.

**Unknown:** the view's structure, charts, words and tests, and the open failure. Rebuild from
`.cache/redesign/maps/data-timeline.md`.

---

## 4. U13 Fetch & pricing restyle + the API availability tab (view=live)

**Status when lost:**
- Verified on a clean copy at 3fde6c7, with no unit failures.
- The commit audit found three truth problems; the orchestrator fixed them in place.
- It waited on PIN-LAZY: 742.6 kB plus U14's CSS is over 745.7 on e26b58f.
- Its message (`U13-msg.txt`) still needed a refresh for the three fixes.

### 4.1 Files (13)
- Modified: `src/components/live/LiveSources.tsx`, `src/components/live/live.css`, `src/lib/liveSources.ts`
  (622 lines at HEAD) and `src/cosmic/pages/live.css` (a 6-line stub at HEAD).
- New: `src/components/live/AvailabilityTab.tsx`, `RetirementAxis.tsx`, `ChangeFeed.tsx`,
  `AvailabilityCells.tsx` and `availability-tab.css`.
- Tests:
  - modified: `tests/e2e/live-sources.spec.ts`, `tests/e2e/live-upgrade.spec.ts`,
    `tests/live-sources.test.ts`;
  - new: `tests/e2e/api-availability.spec.ts`.

### 4.2 What was on screen
- **Three tabs** (SPEC B4): "API pricing", "Source ledger", "API availability".
  - Pinned by `api-availability.spec:81` `toHaveText([/API pricing/, /Source ledger/, /API availability/])`,
    `live-sources.spec.ts:281`, and `live-upgrade.spec.ts:1400` and `:1410`.
  - `liveTab=availability` in the URL opens the third tab.
- **Coverage line** (`p.av-fresh-line[data-coverage]`, as fixed):
  > {enabled} of {listed} listed sources are enabled, covering {providersEnabled} of
  > {AVAILABILITY_PROVIDERS.length} providers. {awaitingReview} more await review by a person before the
  > monitor reads them. Sources listed, none enabled yet: {…}. (then providers with none listed)
  - On screen: 20 of 42 sources, 11 of 13 providers. Meta and Moonshot AI have none. Re-measured at HEAD in
    `data/availability/sources.json`: 42 sources, 20 `enabled`, 11 enabled providers, 13 listed.
- **Local overlay line** (`data-overlay="local"`): "Local service connected: source health includes this
  machine's own checks. Local checks never change a status; the scheduled job decides those."
  - **Check this in the rebuild:** "the scheduled job decides those" is present tense. The BRIEF says never
    to imply the scheduled monitor runs until `ci/api-availability.yml` is installed.
- **Unavailable deck** (`.av-section-deck`): "Retired or no longer listed, according to the source in each
  row." Optionally followed by "{n} of these {N} entries rest on a page other than the provider's API docs;
  their rows name it." Then the fixed sentence in §4.3.
- **ModelCell** (`AvailabilityCells.tsx:36`):
  - It is a `ModelCardLink` when `row.catalogModelId && identityName(...)`.
  - Otherwise, for a first-party `ledger:` row, it is an `a.av-link` to `releaseHref`, with sr-only
    " in Model releases".
  - Otherwise it is plain text, with `code.av-api-id` when the API id differs.
  - `EvidenceLink` shows "No source recorded" (`.cs-missing`) or the source host.
- **Tables and timeline:**
  - The retirement and Unavailable tables show 12 rows plus "Show all N".
  - Status chips; the source note sits under the status tag in the Status cell.
  - A Discovered table whose "first seen" date carries a note, not a source.
  - Provider tiles with platform sub-rows: 23 entries, 20 Tinker and 3 Vertex AI at HEAD.
  - RetirementAxis: exact dates are hollow marks when only another page gives them. There are not-before
    bands, undated plates, and a "Date not announced" row with one "?" plate per provider and a model count.
- **Pricing:**
  - A retired model's listed rates are struck through, but not when the row has a price gap instead
    (`struck = gone && !gap`).
  - The frame label reads "API PRICING :: 75 MODEL CONFIGURATIONS". There are 75 configurations in
    `data/pricing/models.json`, `verifiedAt` 2026-09-12.
  - "SNAPSHOT MODE" shows in `.live-connection`.
- **Counts:** availability counts are entries, not distinct models. At HEAD, `status.json` has 252 rows:
  102 retired (80 first-party, 20 Tinker, 2 Vertex AI), 66 unknown, 46 deprecated, 25 available and 13
  not-applicable.

### 4.3 Truth problems and the orchestrator's exact fixes
1. **`AvailabilityTab.tsx:402`.** `listed docs sources are enabled` → `listed sources are enabled`.
   `tests/e2e/api-availability.spec.ts:148` followed:
   `` `${enabled.length} of ${entries.length} listed sources are enabled` ``.
2. **`AvailabilityTab.tsx:490`.** Old: "Models UniBench never scored are included; they open in Model
   releases." New: "Models UniBench never scored are included. A linked name opens its model card or its
   Model releases entry; a name without a page there is plain text."
   - Reason: 22 of the 102 unavailable entries (20 Tinker, 2 Vertex AI) are not in the catalog and have no
     link.
3. **`LiveSources.tsx`.**
   - The tab badge `API pricing<span>{pricing?.models.length || 0}</span>` became
     `API pricing{pricing ? <span>{pricing.models.length}</span> : null}`.
   - The frame label `` `API PRICING :: ${pricing?.models.length ?? 0} MODEL CONFIGURATIONS` `` became
     ``pricing ? `API PRICING :: ${pricing.models.length} MODEL CONFIGURATIONS` : "API PRICING :: NO SNAPSHOT"``,
     with the comment "No snapshot is not zero configurations: say there is none."
   - **At HEAD the same pattern is still at `LiveSources.tsx:1323`** (the badge) and at **:1487**
     (`{prices.length} of {pricing?.models.length || 0} model`). Fix both in the rebuild.

**Commit-message claims the fact-check corrected** (they describe what the UI really does):
- "a retired model's rates are struck through" → "its listed rates are struck through".
- "the provider tiles add up to the tab's entry count" → "the provider tiles, with their platform rows, add
  up".
- "each date has its source under it" → "each row of the retirement and unavailable tables names the source
  of its date under its status".
- "a date only another page gives gets a hollow mark" → "a retirement date … is drawn hollow". Only exact
  dates are drawn hollow; the MiniMax M2.5 pair is the example.

### 4.4 Checks, timing and quality
- **Clean copy (3fde6c7):**
  - vitest 800/802 (two load timeouts that passed alone, 35/35);
  - Python 356 OK; build and budgets OK;
  - e2e 174 passed and 10 failed, every one A/B'd at HEAD (§0.4). api-availability, live-sources,
    live-upgrade, ops-motion and page-header were fully green.
- **Timing:** `live-upgrade:1389` runs `targets()` over the large availability tab at two widths. Alone, at
  load 33, it took 54.7 s of its 60 s budget, and it timed out with 2 workers (17.5 s and 47.8 s earlier).
  Audit a smaller region, or one width only.
- **Quality notes:**
  - "12 rows + Show all N" is a loose reading of "its table lists the same rows".
  - At 320 the retirement table scrolls sideways inside its focusable frame, and chips are cut until the
    reader scrolls. A stacked row layout would read better.
  - The "?" plate is per provider, not per model.
  - Entry JS headroom is thin: 454.1-454.5 of 455.6 kB.
  - Not U13's: at 320 the freshness FrameLine truncates its date (U1), and the shell trace "VIEW[13]::LIVE"
    matches the T-6 `/LIVE/` deny-list (App.tsx).
- **Pins:** items for U4 (seed evidence `verification.url` for corrected dates in
  `scripts/check-api-availability.py` / `import-history.py`) and the CSS budget. Neither was applied to U13.
- **Ledger item for U19:** an `AvailabilityTag` "provider's docs" wording audit.

---

## 5. U6 Model scores (view=models)

**Status when lost:**
- The round-3 re-verify was clean: no failures.
- The orchestrator then applied two more truth fixes and U6's pin to a U7 spec.
- Commit prep was relaunched, and died at the limit.

### 5.1 Files
- `src/components/models/`: ModelWorkspace.tsx, SourceProfiles.tsx, ScoreStage.tsx, models.css,
  profiles.css and README.md.
- `src/cosmic/pages/models.css`: only the mono alias and the frame ground.
- Tests: `tests/e2e/models.spec.ts`, `timeline-upgrade.spec.ts` and `visual-recovery.spec.ts`.
- Pin file: `tests/e2e/model-card-surfaces.spec.ts` (one line, §5.3).

### 5.2 Structure and words
- **Tabs** (`.model-workspace-tabs`): "Bars", "All models", "Every score", "Compare". The counts are badges
  whose brackets are CSS glyphs: `content: "[" / ""` and `"]" / ""` on `.model-workspace-tabs > button >
  span::before/::after`. This was in U6's models.css at about lines 112-120; it is not at HEAD.
- **Rank caption** in `.score-theater`: "Rank among N model configurations in this report · = marks a tie".
  At HEAD, `ModelWorkspace.tsx:852` reads `Rank among ${cohortSize} models in this report`.
- **Compare tray:** "n / 6 configurations".
- **Labels:** the scope strip and the registry heading say "75 model configurations".
- **Retired rows** show the glyph `⊘` (retired) or `◌` (no longer listed) in `.cs-availability__glyph`,
  "Unavailable", and the note in §5.3.
- **Profiles:** SourceProfiles and profiles.css became a **lazy chunk behind `VisualPanelBoundary`**. There is
  an honest wait and a "Use score bars" recovery. The workspace-wide rules moved unchanged to the end of
  models.css.
  - Every-page CSS went from 751.6 to 741.4 kB.
  - Computed styles were unchanged in 54 state/width dumps.

### 5.3 Truth problems and fixes
1. **Rank caption:** "models" → "model configurations". The pin in `model-card-surfaces.spec.ts:417` (HEAD
   still has the old text) changes "Rank among 9 models in this report · = marks a tie" to "Rank among 9
   model configurations in this report · = marks a tie".
2. **Compare tray:** now "n / 6 configurations".
3. **Tab badge** (orchestrator, 13:43). HEAD `ModelWorkspace.tsx:660`:
   ```tsx
   <Columns3 size={17} /> All models{" "}
   <span>{frontierModels.length}</span>
   ```
   became:
   ```tsx
   {/* The rows are model configurations, so the count says so:
       "All models" (SPEC B6) stays the tab's name. */}
   <Columns3 size={17} /> All models{" "}
   <span>
     {frontierModels.length}
     <span aria-hidden="true"> configs</span>
     <span className="sr-only"> model configurations</span>
   </span>
   ```
   - On screen: "All models [75 configs]".
   - The tests address the tab by `getByRole("button", { name: /^All models/ })` (`models.spec.ts:55`,
     `model-card-surfaces.spec.ts:112`) and by `.model-workspace-tabs button` with
     `filter({ hasText: "All models" })` (`readability.spec.ts:269`). All still match.
   - The commit prep had to confirm there is no overflow or clipping at 320, 375, 768 and 1440.
4. **Retired-row note:** "Historical scores — no longer served on the API" became "Historical scores — marked
   unavailable on the API". `models.spec.ts:701` (U6's version) followed.

**Tests U6 added:**
- A models.spec test that works the 8-configuration DeepSeek cohort out from the data; it fails on the
  pre-fix code.
- A visual-recovery test: the bars fallback works when the profiles chunk fails to load.

### 5.4 Open quality notes
- The bar values touch the bracketed theater's right border at 1440 ("57.9%" ends at x=1096; the frame is
  at 1097). HEAD is the same, but the new frame makes it look cramped.
- The registry is correct but plain. Rows are about 80 px tall with empty middle space; ASCII and frame
  density appear only in the frame line and the meters.
- The search placeholder truncates at 390 and 320 ("Find a model or pr"); the input is 158 px at 320.
- `profiles.css:290` has a raw `#000` box-shadow (off-token).
- Preloading the profiles chunk at idle, or on hover or focus of the Profiles button, would remove the cold
  wait.
- `monitorRead` keys on origin. This was carried over and not acted on.
- U19's amberScan sweep must allow the LOCK edges of `.timeline-v2-selection`, as timeline-upgrade does.

---

## 6. U7 Model Card (overlay)

**Status when lost:**
- Verified on a clean copy at 3fde6c7.
- The commit audit found two truth problems; the orchestrator fixed them.
- It waited on PIN-LAZY (every-page CSS was 745.2 at 3fde6c7).
- `U7-msg.txt` did not mention either frame line, so it stood.

### 6.1 Files (23)
- `src/components/modelcard/`:
  - new: McAvailability.tsx and McFrames.tsx;
  - modified: McCover.tsx, ModelCard.tsx, McChapters.tsx, McHeadline.tsx, McCoverage.tsx, McEndmatter.tsx,
    McFamily.tsx, McInspector.tsx, McRateCard.tsx, McScopeNotes.tsx, modelcard.css, mc-results.css,
    mc-diagrams.css and model-card-link.css.
- `src/cosmic/pages/modelcard.css`.
- `src/lib/modelCard.ts`, `modelCard.types.ts`, `modelCardData.ts` and `modelCardLayout.ts`.
- Tests: `tests/e2e/model-card.spec.ts` and `tests/model-card.test.ts`.

### 6.2 Structure and words (from the fact-checked commit message)
- **Sections:** each opens with a numbered frame line carrying one fact. That fact is a count of results,
  reports, identities or reviews, or, on the Price frame, the rate's status ("VERIFIED RATE" /
  "LAST PUBLISHED RATE" …).
- **Section rail:** lists the same sections in the same order. The e2e checks one numbered frame per rail
  link.
- **API aliases:** each route is labelled with where requests now go.
  - A retired alias reads "API alias → <target>".
  - A continued-service alias reads, as the fact-check recorded it in ASCII, 'Reroute announced -> target -
    still served'.
- **"Why?" snippet:** the verbatim passage the status rests on. That is not always the provider's page.
- **Inspector rail:** lists report, rank, unit and direction. The phone sheet does not.
- **Cover:** a FrameLine `DISCOVER :: MODEL CARD :: <provider>`, a CompanyMark registration plate, the
  provider, the role and ReleaseWords.
- **Status pill:** "Through 12 Sep 2026", from the newest score-source `retrievedAt`.

### 6.3 Truth problems and the orchestrator's exact fixes
1. **`McCover.tsx:369`.**
   - Old: `` label={`DISCOVER :: MODEL CARD :: ${identity.provider} :: SNAPSHOT ${formatDay(card.pricing.snapshotDate)}`} ``
   - New: `` label={`DISCOVER :: MODEL CARD :: ${identity.provider}`} ``, and the unused `formatDay` import
     was dropped.
   - New comment: "Pseudo-content only: the provider and the words "Model card" in the breadcrumb say the
     same things in text. No date here: the status pill carries the card's dates, each named for what it
     is."
   - Reason: `snapshotDate` is the hard-coded literal `"2026-09-12"` (HEAD `src/lib/modelCard.ts:713` and
     `:749`, typed as a literal at `modelCard.types.ts:243`). It is the pricing baseline, never read from
     data, and will go stale.
   - Still at HEAD and not flagged: `McRateCard.tsx:232` "Baseline snapshot {formatDay(pricing.snapshotDate)}"
     (named as a baseline, which is true) and `:277` `checked = formatDay(pricing.verifiedAt ??
     pricing.snapshotDate)`.
2. **`McAvailability.tsx:212`.**
   - Old: `when` was `CHECKED <date>`, then `STATUS SINCE <date>`, else `"NOT CHECKED"`, inside
     `` `API STATUS :: ${provider} :: ${when}` ``.
   - New: `when` is `` ` :: CHECKED ${date}` `` or `` ` :: STATUS SINCE ${date}` `` or `""`, inside
     `` `API STATUS :: ${card.identity.provider}${when}` ``.
   - New comment: "With neither, the line names no date: a missing date is not a missing check (the pill
     says the status)."
   - Cases at HEAD: in `data/availability/status.json`, `deepseek-v4-pro` and `gemini-3-1-pro-preview` are
     `available`, origin `history-confirmed`, with no `lastCheckedAt` and no `statusSince`.

**Commit-message claims the fact-check corrected:**
- "every frame carries one count" → "one fact" (a count, or the rate's status).
- "the rail uses the same numbers" → "the same sections in the same order".
- "every alias route is labelled API alias →" → only retired aliases are.
- "the provider's own passage" → "the verbatim passage the status rests on".
- "the inspector" → "the inspector rail".
- Project jargon "cosmic look" → "the redesign's look (monospace type, framed sections)".

**Pins:** U7 pin #1 is an App.tsx change, deferred to U10/U19; its content is lost. U6's caption pin (§5.3)
touches U7's spec.

---

## 7. U8 Frontier lab (view=frontier)

**Status when lost:**
- The round-2 re-verify was clean on function.
- The orchestrator reopened it for performance and formatting (12:06).
- The repair died at the limit.

**Files:**
- `src/components/frontier/`: FrontierLab.tsx, ProtocolWorkbench.tsx, ScenarioStudio.tsx,
  ReleaseEvidence.tsx, **FitFrame.tsx (new)**, frontier.css and README.md.
- `src/cosmic/pages/frontier.css`.
- Test: `tests/e2e/frontier-upgrade.spec.ts`.
- Pin request: `.cache/redesign/pin-requests/U8.md` (content lost).
- Tests regenerate `artifacts/frontier/scenario-{1440,375,max-320}.png`; restore them.

**What met acceptance (round 2):**
- The B3 labels were kept.
- The SectionRail is named "Frontier lab sections".
- Registry entries show availability words.
- The view is kept mounted: the arrival dither plays once and a revisit is static. `.frontier-lab` is in
  motion.ts `SKIP`, so the lab owns its reveals.
- The frontier-observation `innerText` assertions pass unchanged.
- The CSS budget was met.

**Performance failure (reopened):**
- **Numbers.** CDP over the `button-contracts:142` loop (26 cards plus Inspect, 6 alternating runs per copy):
  TaskDuration about 37 s against 30 s at HEAD (+22-27%). LayoutCount 200 against 167; RecalcStyleCount 704
  against 577.
- **Cause.** All the extra layout comes from **ChapterRail**; hiding the rail brings the counts back to 167
  and 574.
  - Its `subscribeScroll` handler (FrontierLab.tsx, about line 550) writes
    `cell.style.setProperty('--fill')` in the same loop that reads the next section's
    `getBoundingClientRect()`.
  - That forces a style recalc and a layout per section on every scroll.
- **Fix:** read every rect first, or cache section offsets on resize, or use IntersectionObserver. Then
  write all fills in one rAF-batched pass. Show LayoutCount and RecalcStyleCount within about 5% of HEAD.
- **button-contracts 142, 230, 445 and 485** need an interleaved run on a quiet machine.
  - U8 never passed 142 alone in 5 runs at load 18-38. HEAD passed it in 1 of 4.
  - Attachments reached before the limit: U8 against HEAD was 89/109, 82/113, 79/64 and 86/74.

**Formatting failure:** `frontier.css` was no longer prettier-clean (HEAD was). There was a two-value
box-shadow at about line 262 and selectors split across lines at about lines 371 and 1705.

**Carried kit-level note (U1/U19):** the empty fuel-cell outline is `--rule-hi` on the ground, about 2.6:1,
under the 3:1 floor for marks. The rest of this note is truncated.

---

## 8. U9 Observatory (view=observatory)

**Status when lost:**
- Repair round 2 was done by about 10:00.
- The re-verify at about 13:11 found **one failure, whose text is lost**.
- The relaunched repair died at the limit.

**Known files:** `src/lib/observatory.ts` (800 lines at HEAD),
`src/components/observatory/ObservatoryCanvas.tsx` and `KineticObservatory.tsx`. The rest is truncated.
EvidenceStrata, observatory.css and strata.css are the likely remainder.

**Known context:**
- CHOREOGRAPHY at HEAD already covers `.observatory-layout > :first-child` (left),
  `.observatory-layout > :last-child` (right) and `.obs-instrument` (zoom).
- `shell-navigation:34` Observatory was load flake, passing alone in 27.7-27.9 s on both copies.
- The ledger says "observatory e2e fail at HEAD under load".
- The design, words and tests are unknown. Rebuild from SPEC-level intent and today's maps.

---

## 9. U10 Benchmark catalog and shell (App.tsx owner)

**Status when lost:**
- Repair round 2 was done at about 11:48.
- Its re-verify was mid-run at the 14:42 restart.
- The relaunched verify died at the limit.

**The uncommitted App.tsx diff, recovered verbatim** (recovered-raw.md lines 57-206; 62 insertions and 17
deletions at the time):
- Imports: add `memo` to the react import and drop `ChevronDown` from the lucide import.
- **Catalog root class:** `app-shell design-v2 … ${view === "explore" ? " cs-catalog" : ""}`. The comment
  calls it "the Benchmark catalog's cosmic root, a short hook for its many rules at the same weight as
  [data-workspace="explore"]". At HEAD this is line 1136.
- **Sortable headers:** BENCHMARK, EVIDENCE and MENTIONS `<th>` gain `scope="col"` and
  `aria-sort={sortAria(field, sort, descending)}`. `sortAria` is a new helper in the same file.
- **`Stat` is memoised:** the snapshot line's figures never change while the catalog filters, sorts or pages,
  so its pixel digits (some 470 cells) are not re-rendered.
  - An integer count renders as `<div className="stat-value" data-count="settled" data-single-series="">`,
    with an aria-hidden `<PixelNumeral value={count} minDigits={String(count).length} />` and an sr-only
    exact value. SPEC B10: a count assembles once, cell by cell, instead of counting up. Only whole counts
    become digits.
  - Anything else falls back to `CountValue`.
- **`SortButton`:**
  - `type="button"`.
  - The active class is `"sort-button cs-lock is-sorted"`. SPEC 2.6.10: the active sort is the cursor,
    LOCK arms plus an underline.
  - The glyph is `<span className="sort-glyph" aria-hidden="true">`, showing `"▼"`/`"▲"` when active and
    `"▲▼"` when idle in muted ink. It replaces the rotated ChevronDown.
  - The aria-label text is unchanged ("Sort by …, descending/ascending").

**Likely U10 files** (modified in the main tree at 10:16 with no other claimant in the recovered text;
**unconfirmed**): `src/components/Inspector.tsx`, `inspector.css`, `CapabilityMap.tsx`,
`capability-map.css`, `src/charts.css`, `src/components/galaxy/createGalaxyScene.ts` and `galaxy.css`.

**Pins waiting on U10 or U19:**
- U16 #1-#3 (including `viewSources.lineage`).
- U17 #2 (probably `viewSources.launches`).
- U7 #1.
- The lazy views (now PIN-LAZY).
- U12 §3: at 1440x900 the page header's glow band crosses the seeded Comparison lab's first h2,
  "Membership and report presence", at about y=298. It is drawn by the shell's page header.
- The shell trace "VIEW[13]::LIVE" matches the T-6 `/LIVE/` deny-list. The trace is built at HEAD
  App.tsx:1132 (`railIndex`) and :1611.
- The header trace source list is HEAD App.tsx:363-378.

---

## 10. U11 Benchmark intelligence (view=reviews)

**Status when lost:**
- After repair round 3 the checker was clean on function.
- The orchestrator reopened it for performance (12:06).
- The repair died at the limit.

**Known files:** `src/components/reviews/ReviewWorkspace.tsx`, **`ReviewDesk.tsx` (new; "the desk")** and
`VerdictLedger.tsx`. The rest is truncated. `src/lib/benchmarkReviews.ts` was modified in the tree; SPEC §8
gave it to U11.

**Performance failure** (checker's interleaved A/B):
- Deep link, from the load event to the heading "Trust has a version." (HEAD `ReviewWorkspace.tsx:1604`):
  U11 median 6.0-9.4 s, max 8.8-10.9 s; HEAD 5.4-5.9 s.
  - `ops-motion.spec.ts:339` allows 7 s for it, and failed once in a 2-worker smoke.
- ops-motion's research-records test: 22-31 s against 14-20 s.
- The `reviews.spec:540` row loop: 14.0 s against 11.8 s. Tab clicks: 2.5 s against 1.4 s (medians).
- Forced reflow costs about 2x. The view holds **905 DOM nodes against 499**.

**Fix as specified:**
- Render the heading and the first screen before the heavy below-fold parts.
- Defer, virtualise or lazily mount the off-screen record rows.
- Avoid layout reads in render loops and batch measurement.
- Drop DOM that carries no information.
- The checker also suggested a `modulepreload` hint for the desk chunk on deep links.
- The repair must not depend on PIN-LAZY making ReviewWorkspace lazy.
- BRIEF: keep the first-screen cost near HEAD.

**Unknown:** the desk's structure and words, and the tests added.

---

## 11. U12 Reference group, Report coverage, Comparison lab (views ontology/sources/evidence, releases, compare)

**Status when lost:**
- At 09:59 the verdict failure was the every-page CSS budget (752.9 kB).
- Round 3 tried to fit inside its own sheets; there were snapshot copies of that attempt.
- Repair round 2 of that batch was mid-way at the 14:42 restart. The relaunched repair died at the limit.

**Files:**
- `src/components/ReferenceViews.tsx`, `ComparisonView.tsx` and `ReleaseMatrix.tsx` (all modified in the tree
  at 10:16).
- Probably also `src/components/reference/*` (CapabilityRuler, DiscoveryPartition, EvidenceChain,
  EvidenceStatusField; all exist at HEAD). The 10:16 status listing was cut before that folder.
- Sheets: `reference/reference.css`, `src/components/comparison.css` and `release-matrix.css`. The page sheets
  `src/cosmic/pages/{reference,report-coverage,compare}.css` are probably U12's too.
- Specs: reference-upgrade, report-coverage-upgrade and compare-lab-upgrade.

**What the restyle added:** frame lines, the bracket recipe, LCD bars and a ruler, a hub ledger table,
dither masks, LOCK chips, an empty lab, a dither key and three view aliases.
- U12 adds about 13 kB minified: reference.css +7.2, release-matrix.css +4.8, comparison.css +0.7 and the
  three view aliases +0.6. That is after trims: dead longhands before shorthands, two container rules merged,
  orphan comments, and the lab's container rule dropped.
- It adds 14.1 kB to the built every-page CSS.

**Arrivals pinned by its specs** (they need PIN-LAZY's late-mount choreography if the views go lazy):
- reference-upgrade: "the chain arrives" and "the card's bars grow as it arrives";
- report-coverage-upgrade: `.release-chart-panel.reveal-in` count 1, and the bars grow;
- compare-lab-upgrade: `arriveAll`.

**Ruling on B13** (§2 of its pin request):
- SPEC §3 B13 says "`.release-bars` become domain-ink LCD bars" and "Domain ink is used for the row head
  only".
- U12 draws the grouped bars in each report's **series ink**, and the domain ink as an **8px square on each
  row's label**, for bars and matrix alike. Four bars in one ink could be told apart only by position, and
  the legend could not key them.
- **Ruled acceptable.**

**Words seen:**
- The Comparison lab's snapshot: `const snapshot = \`Source catalog · ${formatDay(snapshotDate)}\``, from
  `atlas.stats.snapshot_date` (ComparisonView.tsx about 699-700 at the time).
- The seeded lab's first h2: "Membership and report presence".

**Unknown:** the round-3 result and the remaining failures.

---

## 12. U18 Pulse (wave 3)

Never started.
- The only unit allowed to touch `public/continuum/**` and the rest of the untouchable list (§0.1).
- Carries a "thesis-in-sight" follow-up.
- `cosmic-foundation.spec.ts:209` ("an unknown view still falls back to Frontier Pulse", title
  "Frontier Pulse — UniBench") must stay green.

---

## 13. U19 Integration (wave 3)

Never started. Its work: ledger follow-ups, a full suite at low load, and the PR body update. The ledger
(`ORCHESTRATOR-PENDING.md`, lost) held these items, recovered from the transcript:

**Shell and kit**
- **U1:** ticker overlap.
- **U2:**
  - check-budgets does not measure the forge worker;
  - `harness.tsx`;
  - `MAX_RECTS`.
- **Kit:** the fuel-cell outline is about 2.6:1 (§7), and FrameLine truncates its date at 320 (§4.4).
- **App.tsx:** pins left for U19 if U10 does not take them (§9).

**Pages**
- **U5:**
  - two "snapshot" dates;
  - US date format;
  - a hard-coded "since 2023";
  - rail targets 7×34.
- **U15:** recheck the "What's new" claims.
- **U6:** `amberScan` must allow the LOCK edges of `.timeline-v2-selection` (§5.4).
- **U14** (already committed):
  - PlanList's sr-only text hardcodes "Step n of 8", and the map header hardcodes "8 steps"; use
    `plan.steps.length`.
  - At 0, the "n of 8 steps priced" LCD meter shows one lit head bar.
  - The flight panel grows as attempt-log rows arrive.
  - The lamp test uses real timers.

**Monitor and data**
- **U4:**
  - only 20 of 42 sources are enabled;
  - `persist-credentials` hardening;
  - U13's item 2: seed evidence `verification.url` for corrected dates.
- **AvailabilityTag:** a "provider's docs" wording audit.
- **SPEC §4:** the "checked through" wording must change (§2.3).

**Known flaky tests**
- `cosmic-shell` at 320 and the observatory e2e fail at HEAD under load.
- `ops-motion:84` is flaky at HEAD.
