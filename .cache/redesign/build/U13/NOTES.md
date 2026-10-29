# U13 notes: Fetch & pricing restyle + the API availability tab (view=live)

Builder notes for SPEC §3.4. Started 28 Oct 2026 on HEAD 970660e (e26b58f + P-AV-1). Three sittings:
cut off by usage limits at about 08:55 and 14:00 UTC (container reboots at 10:28 and about 15:20),
resumed at 10:35 and 16:36 UTC. Nothing is committed: the owned files sit in the main tree.

**Judged on (third sitting, 16:36 UTC on):** the clean copy `scratchpad/wt-u13` = HEAD 970660e +
PIN-LAZY's real build (its 12 main-tree files, live behind `LazyView`; hashes in
`scratchpad/u13/pinlazy-files.sha256`, App.tsx `09ac3fb5…`) + P-LAZY-1/2 (PIN-LAZY's pinned
`cosmic-foundation` and `shell-navigation` specs) + P-LAZY-4 (the two U0 stubs announce their export
listener) + U13's 17 files + P-U13-1 applied to PIN-LAZY's split `cosmic-foundation` spec (sha256
`50248257…`); Vite 5300, backend 5301. The copy matches the main tree file for file (`sha256sum -c`
over `scratchpad/u13/copy-files.sha256`; only the harness-rewritten `vite.config.ts` differs, by
design). The first two sittings judged on PIN-LAZY's frozen draft, where live was still eager; their
results are kept below as history where they still add something.

## What changed in the third sitting

1. **Fetch progress in counts (R-4).** While a local fetch ran, `LiveSources.tsx` printed HEAD's
   "<done> / <total> · <n>%". The earlier truth audits never saw it (the line exists only while a
   fetch runs). It now reads "<done> of <total> source(s) fetched", and stays indeterminate ("Fetching
   · total not reported yet") unless the service reports both the total and the done count (HEAD
   printed 0 for a missing done count). `live-sources.spec.ts` pins "0 of 1 source fetched" and no "%".
2. **Specs wait for the view (R-20).** Live is lazy in PIN-LAZY's build: its content commits after its
   chunk, so on the dev server under load the first content can come later than the 7 s expect
   timeout (the struck-rate fixture test failed on "Loading Fetch & pricing" at load 28).
   `live-sources.spec.ts` (`openLive`, all 9 navigations) and `live-upgrade.spec.ts` (`viewReady` in
   `open()`, the base-checkpoint landing, the reload and the Model Card link) now wait for
   `main[data-view-ready="live"]` before their checks, as P-LAZY-1/2 do for the shared specs. No
   assertion, timeout or expected sentence changed; `api-availability.spec.ts` already waited.

## What U13 owns and what changed

Owned files (SPEC §5.1), all uncommitted in the main tree:

| File | HEAD | Now | What |
|---|---|---|---|
| `src/components/live/LiveSources.tsx` | 1,826 lines | 2,110 | counted frames + real h2s, `.cs-tab` tabs (three), the availability tab host, struck rates, words, fetch progress in counts |
| `src/components/live/SourceHealth.tsx` | 150 | 150 | "Source states now" → "Source states" |
| `src/components/live/live.css` | 1,891 lines | 1,517 (35,905 B) | cosmic restyle; legacy light and dead rules removed |
| `src/cosmic/pages/live.css` | 6 / 328 B | 16 / 662 B | the D-3 mono alias for `[data-workspace="live"]` only |
| `src/components/live/RateLadder.tsx`, `src/lib/liveSources.ts` | | unchanged | restyled through `live.css` only |
| `tests/live-sources.test.ts` | 347 | 409 | + 4 cases: frames, badge, count, rates-verified words |
| `tests/e2e/live-sources.spec.ts` | 344 | 486 | readability loop over three tabs; no-snapshot, struck-rate (fixture), snapshot-words tests; progress words; `openLive` (R-20) |
| `tests/e2e/live-upgrade.spec.ts` | 1,439 | 1,472 | the key test walks three tabs (ArrowRight wraps, End → API availability); its `targets` loop stays on pricing and sources; `viewReady` (R-20) |

New files (SPEC §3.4):

| File | Lines | What |
|---|---|---|
| `src/components/live/availabilityModel.ts` | 1,045 | pure helpers: every count, grouping and sentence the tab prints |
| `src/components/live/AvailabilityTab.tsx` | 1,475 | sections 1-7, the three tables, slices, `data-stage` |
| `src/components/live/RetirementAxis.tsx` | 810 | the SVG axis: pure layout, one Tab stop, plates, keys, reticle and tip |
| `src/components/live/ChangeFeed.tsx` | 122 | the change record and the unmapped ids |
| `src/components/live/AvailabilityCells.tsx` | 141 | `ModelCell`, `EvidenceLink`, `CellText` |
| `src/components/live/availability-tab.css` | 545 | the tab's skin (imported by the view, so the tab's chunk has no sheet) |
| `tests/live-availability.test.ts` | 555 | 19 vitest cases |
| `tests/e2e/api-availability.spec.ts` | 1,333 | 48 Playwright tests (3 skip on the U0 launches stub) |

Pin requests: `.cache/redesign/pin-requests/U13.md` (P-U13-1 required; P-U13-2 and P-U13-3
recommended). P-U13-1 as patches here: `P-U13-1.HEAD-shape.cosmic-foundation.patch` (HEAD's combined
test) and `P-U13-1.cosmic-foundation.patch` (PIN-LAZY's split, `pins/tests/e2e/cosmic-foundation.spec.ts`);
both `git apply --check` clean again at 16:55 UTC, and the split result is byte-identical to the copy's spec.

## Decisions

1. **The tab is its own chunk inside the view.** `LiveSources` loads `AvailabilityTab` through
   PIN-LAZY's `lazyView(load, pick)` on intent (pointer enter, focus or press on the tab) or when a link
   or a click shows it; `AvailabilityHost` (memoised, so the 3 s service polls never re-render the
   tab) shows the loading line (one `role=status`, empty at mount), the tab, or an `EmptyPanel`
   alert with "Try again". The tab's sheet (`availability-tab.css`) is imported by the view, so the
   tab chunk carries no CSS (PIN-LAZY's check: "no sheet of its own") and the tab is styled the
   moment it renders. The per-entry record (`models.json`, the `availability-detail` chunk) loads with
   the tab through `loadAvailabilityDetail()`.
2. **Arrival.** The first commit holds the head, the monitor's state, the coverage line and table,
   the glyph rows and the axis frame (eager data); the three tables wait for the record (names and
   read modes come from it), then fill in slices (30 rows, then 50 per idle callback with a 120 ms
   timeout, each under `startTransition`). The tab root carries `data-stage="staging"` until the record
   is in and every row rendered, then `complete` (R-20, C-12.6). Sections use
   `content-visibility: auto` with intrinsic-size estimates, so the first show does not lay out ~500
   rows nobody sees yet; every row is in the DOM from the start (R-15, find in page).
   `useRevealLate(root, shown)` hands the late sections to the place's choreography (C-11); the panel
   is hidden, not unmounted, on a tab change.
3. **Hollow and filled (R-2, C-17).** A date is filled only when its first evidence is the provider's
   own documentation or announcement and was read from the page; a forum, an independent page or a
   provider page known only through a search summary draws hollow, and its row says which. Host kinds
   cover all 20 hosts of the 27 first-evidence URLs (an unknown host reads "page of unrecorded kind"
   and fails the unit test); read modes come from the history batch notes (`SUMMARY_BATCHES`, each
   quote checked against `data/history/coverage.json`).
4. **Last supported (owner default, BRIEF 28 Oct 04:00, overrides SPEC A-U13-5's "no 'Last supported'
   date anywhere").** A last-supported date its source prints is its own mark ("last supported"); a
   retirement date read first-hand on the provider's documentation or announcement is shown as the
   last-supported date with the page named: "Last supported <date>" once passed, "Supported until
   <date>" while ahead. Never from a forum, an independent page, a search summary, a not-before date
   or no date. At HEAD the axis still says "None of the 252 entries has a separate last-supported
   date. Retired entries show the retirement date their source gives." and adds how many entries
   have a provider-page date (counted once the record is in). With a fixture `lastSupportedDate` the
   separate mark and table line appear (e2e).
5. **Words kept off the deny list (§6.6).** The coverage sentence says "1 provider page without a
   reviewed adapter (MiniMax release notes) and 19 pages cited by the sourced history that no person
   has reviewed yet" where the SPEC example says "awaiting" ("awaiting" is on the deny list and A-U13-2
   forbids it on the tab). The open-items sentence (§0.2) is computed from the data and drops each
   clause once the data closes it; it says "the scheduled monitor has not run", never "installed".
6. **Counts that are not known yet are not printed** (R-3): the retirement frame counts dated and
   not-announced entries from the eager rows (not from the record), and the table's count line stays
   empty until its rows are known; the pricing badge, frame and result line print nothing (or "No
   pricing snapshot", "NO SNAPSHOT") without a snapshot; the ledger frame says "SOURCE COUNT UNKNOWN"
   without the service; the events summary drops its "(0)" when the service was never reached; the
   fetch progress is indeterminate without a reported total and done count (third sitting).
7. **The axis keeps its width while hidden.** A hidden panel measures 0; the axis keeps its last
   width and re-reads it on each show (an observer hears nothing from a section the page is not drawing
   yet), so a return to the tab finds the axis drawn (found by the reduced-motion "return" test).
8. **Today rule.** "as of <date> (build date)" in a build (`countdownToday()`), "(this browser's
   date)" in dev; passed scheduled dates use P-AV-1's "retirement date passed · not confirmed by a docs
   check".
9. **A link that lands on the tab** (`?view=live&liveTab=availability`, the Journal's figures, the
   Model releases header) selects and focuses the tab and scrolls the tab list to the top one frame
   after the view first paints; the tab's loading line holds a screen of room
   (`calc(100dvh - var(--topbar-h))`, LazyView's recipe). Measured on a lazy-live production build: a
   scroll in the view's first frame moved the footer and the activity log out from under the reader
   (CLS 0.117 with a 240 px loading line, 0.032 with the screen-tall line); both together give no
   layout shift (CLS 0 in all 24 deep-link runs of the third sitting). The pricing and source landings
   (HEAD's, `priceModel`/`liveSource`) are unchanged.
10. **Local words.** The local poller is never the monitor: `.live-note` adds "This polls the fixed
   source registry while the local service runs. It is not the scheduled API-docs monitor."; "Live
   fetching needs the local backend" → "Fetching needs the local service"; "All 527 benchmark records"
   → "All 527 catalog records" (R-1); aria-labels "Live data views" → "Fetch & pricing views", "Live
   source audit counts" → "Local service counts".
11. **Only counts count in the fetch progress (R-4, third sitting):** "<done> of <total> source(s)
   fetched", no percentage; `refresh.total` is the number of source ids in the fetch's scope and
   `refresh.completed` the sources checked so far (`backend/service.py:315, :479`), so "sources" is the
   counted thing.
12. **Specs wait on `main[data-view-ready="live"]` after every navigation into the view (R-20, third
   sitting)**, never on a fixed delay and never with a raised timeout.

## Tests (what each new or changed test proves)

- `tests/live-availability.test.ts` (19): coverage sentence exact and recomputed from a mutated
  registry; per-provider table; open items; host kinds 158/3/10/15 + 66 none over all 27 URLs; read
  modes against the batch notes (67 summary); hollow rule 44/44 retired and 3/29 scheduled; plates;
  sub-row packing; not-announced 18; last-supported (owner rule + printed fixture); unavailable links
  (3 cards, 77 release entries, 22 plain) and the Tinker 20; change-record and discovered words;
  freshness through the library incl. a local read newer than the scheduled run; "Not checked"/"–".
- `tests/live-sources.test.ts` (+4): the pricing frame's counted words; no count, badge or zero
  without a snapshot; the pricing date named as a verification of the snapshot or the service; the
  ledger counted only when the service gave a count.
- `tests/e2e/api-availability.spec.ts` (48): tab order, deep link, focus, one dashed underline;
  every section's words as literal phrases (§6.6 item 10); the scheduled-run fixture (fresh words, the
  run's date in the frame, not a later local read); 17 glyph rows = 252, totals, mix words, "Not
  checked"/"–" in every date cell; R-15 id sets (axis marks = dated rows; with the not-announced plates
  = all table rows); per-kind entry counts 88/32/29/76/18; the named same-day plates; no hit box over
  another; year ticks; C-17 geometry per `data-mark`; keyboard (one Tab stop, arrows, Home/End,
  Enter on a mark focuses its row, Enter on a plate filters and says so, Escape clears, a provider
  filter dims lanes to .55 and removes none); focus ring by pixels (C-6a); the last-supported
  fixture; Unavailable (102 rows, links by kind, deck counts) and the `rlRelease` landings (skip on the
  U0 stub; need U17); change record (seed words, no "0", discovered words both ways, a confirmed
  change and an unmapped id by fixture); the local overlay; audits per section at 390 and 1440 (one
  test each); contrast unfiltered and filtered to OpenAI (text 4.5:1, marks 3:1); overlaps; reduced
  motion under both triggers (first show by tab and by link, a return, a plate's filter); still 14 s
  after the last input; 320 px without sideways scroll and every table stacked.
- `tests/e2e/live-sources.spec.ts`: the readability loop over three tabs; no snapshot (frame, no
  badge, "No pricing snapshot"); the struck-rate fixture; the snapshot's counted words and date; the
  fetch progress as "0 of 1 source fetched" with no "%" (third sitting).
- `tests/e2e/live-upgrade.spec.ts`: the key test over three tabs (ArrowRight wraps, End → API
  availability, Home → API pricing, ArrowLeft wraps back).

## Measurements

### Budgets (A-U13-13), on PIN-LAZY's real build

Production builds in the build-only worktree `scratchpad/u13-build` (`scripts/build-ab-pl.sh`):
HEAD 970660e + PIN-LAZY's 12 main-tree files + the P-LAZY-4 stubs, without U13's files (base) and with
them (probe); sizes by `measure-entry.mjs` (SPEC §3.1 Work 7 definitions) and by PIN-LAZY's own
`scripts/check-budgets.mjs --dist` (read-only use). Every check-budgets row is "ok" in all four builds.

| | base | U13 | Δ | cap |
|---|---|---|---|---|
| entry JS (gz) | 392,012 | 393,988 | **+1,976** | 455,572 |
| initial JS (gz) | 554,379 | 556,355 | +1,976 | 637,807 |
| every-page CSS (raw) | 686,306 | 686,352 | +46 | 745,738 |
| live lazy CSS (raw) | 29,211 | 36,054 | +6,843 | 37,000 |
| live arrival JS (gz) | 12,377 | 14,075 | +1,698 | 16,000 |
| `AvailabilityTab` chunk (gz; its own dynamic entry, no CSS) | – | 19,341 | | none (a tab, not a view) |
| `status.json` / `models.json` (raw) | 45.9 / 240.5 kB | unchanged | 0 | 60 / 300 kB |
| `src/cosmic/**` CSS lines | 1,735 | 1,745 | +10 (the page sheet) | 2,400 |

With U17's current main-tree files in both builds (U17 commits first; its files unchanged since 13:57
UTC; `WITH_U17=1`): entry 393,698 → 394,189 (**+491** gz); every-page CSS +46; live lazy CSS
36,055 B (AvailabilityTag's 4,096 B sheet is then shared with launches); live arrival 14,384 B gz.

- A-U13-13's "entry JS unchanged (±0.1 kB)" is **not met** from U13's files: `src/lib/journalFigures.ts`
  loads `src/lib/availability.ts` eagerly, so every export a lazy chunk uses is emitted in the entry.
  The SPEC requires U13 to use those exports (AvailabilityTag in the pricing rows and tables,
  `freshness()` for A-U13-2, `loadAvailabilityDetail()`); the three only U13 uses (`staleFor`,
  `unverifiedNote`, `loadAvailabilityDetail`) are the library's own semantics, so copying them into
  U13's files would duplicate the truth logic. Pin request P-U13-3 moves the presentation helpers into
  `src/lib/availabilityWords.ts` (orchestrator's file). The growth is inside the entry budget either
  way (394,189 of 455,572 B with U17).
- Every-page CSS +46 B is the D-3 alias rule, folded into the shared alias (PIN-LAZY's `main.tsx`
  still imports `cosmic/pages/live.css`); P-U13-2 moves it to live's lazy CSS (about 36.1 of 37 kB).

### Performance (R-17, R-18, C-12, A-U13-12), third sitting

`scratchpad/u13/scripts/perf.mjs` (SPEC §6.5 recipe) on `dist-base3` (A) and `dist-probe3` (B), served
port-free through page routes with every `/api` request aborted (both builds in snapshot mode alike),
1440 × 1000, fresh context per run, A and B interleaved, 12 runs each, `nice -n -15`;
`scripts/summ.py` applies R-17's thresholds.

| scenario (12 + 12 runs) | load (1 min) | result |
|---|---|---|
| cold `/dashboard?view=live` (pricing) | **1.3 → 1.9** | h1 657.5 → 687 ms (+29.5, limit 32.9), content 830.5 → 781.5 (−49), first h2 865.5 → 821.5, action 889.5 → 851.5, longest 212.5 → 212, TaskDuration 0.935 → 0.873 s, LayoutCount 69 → 55.5, RecalcStyleCount 129 → 109.5, CLS 0 → 0: **not slower (R-17 settled at load < 4)** |
| deep link `?view=live&liveTab=availability` | 1.9 → 4.6 | view: content 922 → 841 ms, `view:live:mounted` 819 → 718 ms, CLS 0 → 0. **R-18:** longest task after the mount mark, median **102.5 ms**, max 207 (< 200 / ≤ 250). **C-12.6:** `data-stage="complete"` 1,311.5 ms (median) after `data-view-ready`, max 1,950 (≤ 2 s in all 12 runs) |
| tab switch pricing → API availability | **3.6 → 15** | longest task median **173 ms**, max 547 (the base's switch to Source ledger reached 258 ms in the same window); tab mounted 565 ms, complete 1,738.5 ms after the click (median). Absolute check pending-quiet |
| rail click Overview → Fetch & pricing | 24 → 32 | content (click → `data-view-ready`) 2,303 → 2,425.5 ms (+5.3 %, 7 ms over the threshold; single runs 1.5-3.7 s), TaskDuration 6.60 → 6.65 s (+0.9 %), LayoutCount 47 → 46.5, RecalcStyleCount 144.5 → 145.5, CLS 0.0071 → 0.0142 (limit +0.01; the one shift is App's page header reflowing, `p.page-description` 244 → 161 px, in 6 of 12 base runs and 7 of 12 U13 runs). Inside this load's noise, but by R-17's letter not shown: pending-quiet |

The deep link compares different pages: the base build has no availability tab and opens pricing
(8,491 nodes), U13 opens the new tab (33,898 nodes). So `first` (the shown tab's first h2, +90.5 ms),
the first enabled header action (+185.5 ms; the harness reads it after `first`, so it inherits that
delay), TaskDuration (+0.57 s) and ScriptDuration (+0.26 s) measure the new tab's content in idle
slices, not a slower view: the view's own arrival (content, mount) is not slower, and the gates for
the new content (R-18, C-12.6, CLS) hold.

Second sitting (draft builds with a lazy-live harness, load 3.2-6): tab switch longest 82.5 ms median
(max 171); deep-link CLS fixed from 0.117 to 0 (decision 9); rail click content 536.5 → 500.5 ms; the
pricing cold load disagreed in sign across rounds (+100-160 ms twice, −131-145 ms once, +10.5 ms over
20 in-page runs): settled by the round above at load < 2.

## Checks (third sitting; clean copy on PIN-LAZY's real build)

| Check | Command (in `scratchpad/wt-u13`) | Result | Load (1 min) |
|---|---|---|---|
| types | `npx tsc -b` | clean | 9.6 |
| unit | `npx vitest run` | 45 files, **821/821** (798 with PIN-LAZY + 23 U13: 19 + 4; U13's two files 39/39) | 8.1 |
| python | `npm run test:python` | 356 OK | 8.0 |
| data | `npm run check:data` | ok (every script) | 8.0 |
| format | `npx prettier --check` (U13 files) | clean | |
| U13 spec | `api-availability.spec.ts --workers=2` | 41 passed, 3 skipped, 4 timed out at load 18-25 (the three reduced-motion runs and "still 14 s"); those 4 + the link run alone (`--workers=1`, `nice -n -15`): **5/5** (14.7-24.2 s) at load 12-21. So **45 passed, 3 skipped** | 8 → 25 |
| existing live specs (A-U13-10) | `live-sources live-upgrade live-backend ops-motion pulse-destinations model-card-surfaces --workers=2` | 84/89 at load 11-31; re-run alone (`--workers=1`, `nice -n -15`): live-backend:5 ✓, live-sources struck-rate ✓ (with `openLive`), live-upgrade "a changed row keeps a still marker" ✓, ops-motion:84 ✓; pulse-destinations:370 ✗ (below) | 11 → 31 |
| pulse-destinations:370 A/B | `scripts/ab.sh tests/e2e/pulse-destinations.spec.ts:370 3` (U13's files in and out of the same copy, PIN-LAZY's build kept, interleaved, `nice -n -15`) | U13 ✘ 21.0 / 33.4 / 38.1 s; HEAD's live files ✘ 38.5 / 36.9 / 33.9 s: the same failure without U13 (a long multi-view test: reviews and live are both lazy now; it exceeds 30 s in `goForward` at load 23-29). Not U13's | 23-29 |
| my two live specs, final | `live-sources live-upgrade --workers=2` (with the R-20 waits) | **42/42** | 25-30 |
| smoke set | `shell-navigation page-header readability audit-helpers cosmic-foundation --workers=3` (P-LAZY-1/2 + P-U13-1) | 130/134 at load 28-34; the 4 failures (continuum fonts, overview typography at 768 and 1440, secondary workspaces at 1440: none is live) re-run alone 7/7 (with 3 siblings the filter caught) at load 25. So **134/134**; P-U13-1's test ✓ and every live row (cosmic-foundation live, page-header live at 768 and 1440, shell-navigation live) ✓ in the main run | 28-34 |
| live tests in other specs | reveal-lazy-isolation (Fetch & pricing ×2, Tab through the rail ×2), reveal-late (live: cold deep link, both choreography pairs, both reduced-motion pairs, data-view-ready), cosmic-shell:170 and :457, homepage:182 (live), pulse-buttons:1058, reference-upgrade:133; one `-g` filter, 15 tests, `--workers=2` | 13/15; cosmic-shell:457 (timed out in `goto` of its fifth view, launches, after live passed) and pulse-buttons:1058 (no app shell within 7 s, before its live step) re-run alone 2/2 (28.2 s, 34.2 s). So **15/15**, incl. the isolation tests: U13's sheets change nothing outside the view | 24-31 |
| `rlRelease` landings with U17's view | `scripts/swap-u17.sh on`; `api-availability.spec.ts -g "a Model releases link from Unavailable lands on its row" --workers=1`; `swap-u17.sh off` | **3/3** (preview 22.3 s, snapshot 27.5 s, variant 18.8 s); the copy restored to the P-LAZY-4 stub afterwards | 21-25 |
| build and budgets in the copy | `npm run build` (pulse, `tsc -b`, `vite build`); `node scripts/check-budgets.mjs` (PIN-LAZY's) | build ok; every row ok: entry 394.0 kB, initial 556.4 kB, every-page CSS 686.4 kB, live lazy CSS 36.1/37 kB, live arrival 14.1/16 kB, `src/cosmic/**` 1,745 lines | 21-26 |
| truth audit | `scripts/truth-full.mjs` (service unreachable and connected) | every hit justified (below) | 29 |
| rail-click parity | `perf.mjs dist-base3 dist-probe3 12 rail` (12 + 12 interleaved) | content 2,303 → 2,425.5 ms (+5.3 %: 7 ms over the 5 % threshold, with single runs from 1.5 to 3.7 s), TaskDuration +0.9 %, LayoutCount and RecalcStyleCount equal, CLS +0.007 (limit 0.01). Parity not shown at this load; pending-quiet (second sitting at load 3-6: 536.5 → 500.5 ms) | 24-32 |

`artifacts/` restored in the copy after the runs (`git checkout -- artifacts`); the main tree's
`artifacts/` untouched.

Re-runs and A/B in the second sitting (draft, live eager): `ops-motion.spec.ts:84` failed once at load 23,
alone 9/9; `pulse-destinations.spec.ts:370` timed out once at load 25, A/B U13 16.9 / 22.3 / 27.0 s vs
HEAD 23.8 / 21.7 / 27.1 s, all green. Smoke set 131/131 (draft, HEAD-shape specs + P-U13-1) at load 5-17.

## Truth audit (SPEC §6.6; third sitting, full deny list)

`scratchpad/u13/scripts/truth-full.mjs` collects `main.innerText`, every `aria-label`, `.cs-sr` text,
the page header and every `data-frame`/`data-trace` value for each tab at 1440 and 375, with the
service unreachable (`truth4/`) and connected to the copy's backend (`truth5/`), and runs the whole
§6.6 item 2 list: the word list, "benchmark(s)" within 3 words of a number, "model(s)" within 3 words
of 75/252/502, "observation(s)"/"cell(s)", "sources" next to a number, and `%|percent|share|average|
mean|median`. Every hit, reviewed one by one:

- "Fetch now": the primary action's label (HEAD's command, an imperative), not a claim of time.
- "live": App's trace row `VIEW[13]::live SOURCE::data/live/source-registry.json` (U10's, SPEC §3.4 Pins).
- "API DOCS MONITOR :: SEEDED 22 OCT 2026": `freshness().frame`, the library's words, which SPEC §3.4
  item 1 prescribes; it names the monitor, not the listed sources.
- "NOT CHECKED" (66) and "not checked": AvailabilityTag's status word (U4's component, uppercased by
  CSS) for the 66 entries no source was read for, the counts in the glyph rows ("66 not checked"), and
  the date cells of those 66, which SPEC §3.4 item 3 prescribes ("Not checked"); never for a row whose
  source was read (those read "Not stated", unit-tested).
- "75 MODEL CONFIGURATIONS", "75 of 75 model configurations", "252 entries — one model or
  configuration on one platform each": R-1's words.
- "All 75 exact model and configuration identities in the local catalog.": the pricing snapshot's own
  `scope` text (`data/pricing/models.json`), printed as HEAD prints it; it counts identities, never
  "models". Data is U-DATA's; noted for it (R-1 would say "model configurations").
- "529 REGISTERED SOURCES", "529 SOURCES", "1–20 of 529 sources", "529 registered sources, each in
  exactly one current state": the local registry, as SPEC §3.4 prescribes.
- "20 of 42 listed sources are enabled …", "COVERAGE :: 20 OF 42 LISTED SOURCES ENABLED", "2 enabled
  sources cover Tinker only", "2 of the 20 enabled sources have been read once, in a local run on 22
  Oct 2026", "18 of the 20 enabled sources have not been read": R-1's "listed sources"; the counted
  thing is sources and the date names a local read.
- No "%", "percent", "share", "average", "mean", "median", "benchmark(s)" next to a number,
  "observation(s)" or "cell(s)" anywhere; no "currently", "monitored", "every 6 hours", "installed",
  "awaiting", "pending", "no longer served", "docs sources", "fully covered", "today" or "as of today".
  The fetch progress exists only while a local fetch runs, so neither capture holds it; its words are
  pinned by `live-sources.spec.ts` instead ("0 of 1 source fetched", no "%").

Other §6.6 items: dates each say what they are (seed "Seeded from sourced history on 22 Oct 2026",
local run "in a local run on 22 Oct 2026", build "as of 28 Oct 2026 (build date)", retirement /
deprecation / last supported per row, "Rates verified 12 Sep 2026 (pricing snapshot)."); the only date
literal in new code is a comment ("2025-04"). `|| 0` / `?? 0` in new code: the lane sort key, the
per-status accumulator and `describeUnannounced`'s fallback, which runs only for a provider whose
not-announced plate the axis drew from the same record, so it can never print 0; HEAD's fetch-progress
`?? 0` is gone (decision 11). Monitor words: conditional on `lastScheduledRunAt` (e2e fixture both
ways). Links: counted by kind (unit test). Open-items sentence present (§0.2). Privacy: the only
"Taste" words in U13's files are HEAD's two "the Taste motion playbook" credits.

## Acceptance criteria (SPEC §3.4)

| | Status | Evidence |
|---|---|---|
| A-U13-1 | pass | e2e "three tabs in order…"; live-upgrade key test (three tabs, wrap, Home/End); one dashed underline |
| A-U13-2 | pass | e2e freshness words = `freshness()`; scheduled-run fixture (fresh words; frame names the run, not a later local read); deny words absent |
| A-U13-3 | pass, words differ | exact sentence in e2e and unit (mutated registry); "without a reviewed adapter" / "that no person has reviewed yet" instead of the SPEC example's "awaiting" (deny list) |
| A-U13-4 | pass | 17 glyph rows = 252; totals 25/46/102/66/13; mix 216/20/3/13; "Not checked"/"–" in every date cell of the 66 + 13 |
| A-U13-5 | pass, owner default | 88 (44/44), 32 (3/29), 29 (16 "not sooner than"), 76 ticks, 18 not announced; no hit box over another; 2024-2027 ticks; last-supported fixture; "None of the 252 entries…" sentence. Owner default: provider-page retirement dates read first-hand also show "Last supported"/"Supported until" (BRIEF 28 Oct 04:00), so "no 'Last supported' date anywhere" no longer holds by design |
| A-U13-6 | pass | 158 / 3 / 10 / 15 by kind, 67 "quoted from a search summary; page not opened", 66 "No source recorded" |
| A-U13-7 | pass with U17 | 102 rows; links 3 cards / 77 Model releases / 22 plain; Tinker 20 (and Vertex AI 2); the three `rlRelease` landings with U17's current view (skip on the U0 stub) |
| A-U13-8 | pass | seed words 171/13/2/66; discovered words both ways; no "0" |
| A-U13-9 | pass | frame and badge with and without a snapshot; "Rates verified 12 Sep 2026 (pricing snapshot)."; struck rates by fixture |
| A-U13-10 | pass | live-sources and live-upgrade 42/42; live-backend, ops-motion, model-card-surfaces green (load failures re-run green alone); pulse-destinations green but :370, which fails the same without U13 (A/B at load 23-29); the live tests of reveal-late, reveal-lazy-isolation, cosmic-shell, homepage, pulse-buttons and reference-upgrade 15/15 |
| A-U13-11 | pass | audits per section at 390 and 1440, contrast unfiltered and filtered, overlaps, targets, C-6a pixels, reducedMotionPass both, sampleFrames, C-17 geometry, `.cs-table td` ≥ 14 px |
| A-U13-12 | pass where measured at load < 4; the rest pending-quiet | cold pricing view arrival not slower at load 1.3-1.9 (12 + 12 runs); deep link R-18 and C-12.6 hold at load 1.9-4.6; tab switch longest 173 ms median at load 3.6-15 (82.5 ms at 3.2-6 in the second sitting); rail click +5.3 % at load 24-32 (faster at 3-6 in the second sitting): pending-quiet; 320 px no overflow, tables stacked |
| A-U13-13 | partly | live lazy CSS 36.1/37 kB ✓, live arrival JS 14.1/16 kB ✓, every-page CSS +46 B ✓, status/models.json unchanged ✓; entry JS +1,976 B gz (+491 B after U17) ✗ without P-U13-3 |
| A-U13-14 | pass | e2e R-15 id sets (axis entries = dated rows; with the not-announced plates = all rows) |

## Pending-quiet (for the orchestrator's quiet window, load < 4)

One command rebuilds both sides from the main tree and runs the four scenarios (12 + 12 interleaved
runs each, every scenario started only at load < 4, `nice -n -15`), then prints medians against the
thresholds:

```
/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/u13/scripts/pending-quiet.sh
```

Pass if: switch `switchLongest` B median < 200 ms (C-12.3, A-U13-12); deep `longestAfterMount` B median
< 200 ms and every run ≤ 250 ms (R-18), `stage − content` ≤ 2,000 ms in every run (C-12.6), CLS B ≤ A +
0.01; rail `content` B ≤ A + max(5 %, 30 ms) and CLS B ≤ A + 0.01 (R-17); pricing h1/content/action
within max(5 %, 30 ms), counts within max(10 %, 10). Already measured at load < 4: the pricing cold
load (not slower). The unit's e2e spec is also best judged at load < 15: its four reduced-motion runs
and "still 14 s" pass alone at load 12-21 but time out with 2 workers at load ≥ 18. The copy was
stopped at the end of this sitting; to run it again:

```
S=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad
$S/u13/scripts/mk-copy.sh > $S/u13/mk-copy.log 2>&1   # wt-u13: HEAD + PIN-LAZY's build + pins + U13 + P-U13-1; Vite 5300, backend 5301
cd $S/wt-u13 && ATLAS_TEST_BASE_URL=http://127.0.0.1:5300 npx playwright test -c .cache/pw.config.ts tests/e2e/api-availability.spec.ts --workers=2
/home/user/Unibench-YC/.cache/orchestrator/clean-copy.sh --stop wt-u13
```

(Send `mk-copy.sh`'s output to a file, never into a pipe: `clean-copy.sh`'s server-parent subshells
keep stdout open, so a pipe never closes; the servers are `setsid` and outlive the script.)

## Open items for the orchestrator

1. P-U13-1 (required) with PIN-LAZY's commit or U13's; P-U13-2 and P-U13-3 (recommended) — see
   `.cache/redesign/pin-requests/U13.md`.
2. The pending-quiet run above (tab switch, deep link, rail click).
3. The `rlRelease` landings need U17's view (commit order U17 → U13 holds).
4. Owner default applied for last-supported dates (decision 4); the SPEC's A-U13-5 sentence about
   "no Last supported date anywhere" predates it.
5. For U-DATA: the pricing snapshot's scope text says "75 exact model and configuration identities"
   (R-1 would say "model configurations").
6. Re-verify on the real PIN-LAZY commit (SPEC §5.2): this sitting used PIN-LAZY's main-tree build
   files of 16:40 UTC (hashes above); if its checker's repair changes them, re-run
   `scripts/build-ab-pl.sh` and the unit's specs.
7. `pulse-destinations.spec.ts:370` (reviews → live → reload → history, one 30 s test) fails at load
   ≥ 21 on PIN-LAZY's build with or without U13's files (A/B above): for the quiet window or U19, not
   a U13 change.

## Harness (scratchpad only, never committed)

`scratchpad/u13/scripts/`: third sitting `build-ab-pl.sh` (builds on PIN-LAZY's real build; `WITH_U17=1`,
`SKIP_BASE=1`), `mk-copy.sh` (the clean copy), `perf.mjs` + `perf-all.sh` + `summ.py` (the A/B and
R-17 thresholds), `pending-quiet.sh`, `truth-full.mjs`, `swap-u17.sh`, `ab.sh`; earlier sittings
`build-ab.sh`, `build-ab-u17.sh`, `arrival.mjs`, `cpuprof-load.mjs`, `cpuprof-switch.mjs`,
`profile-switch.mjs`, `cls-probe.mjs`, `truth.mjs`, `timing.mjs`, `action-cost.mjs`, `toggle-cost.mjs`,
`domstats.mjs`, `rowstats.mjs`, `swap.sh`, `../lazy-live.py`, `../measure-entry.mjs`. Logs: `r7/`
(third sitting), `perf4/`, `truth4/`, `truth5/`.
