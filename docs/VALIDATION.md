# Validation record

The sections below record the earlier Atlas baseline. For the Kinetic Atlas upgrade, use [the current validation record](KINETIC_VALIDATION_2026-09-09.md) and [visual artifact guide](KINETIC_DESIGN.md).

This record describes checks actually executed on **2026-09-07**. It separates source/data verification, production compilation, and browser behavior. Source recovery and importer checks below were performed during the earlier data implementation. The subsequent interface redesign and 3D galaxy upgrade preserved those source artifacts. The latest checks include 116 application/layout tests, TypeScript compilation, the production build, and the expanded browser suite.

## Source recovery — passed

`python3 scripts/recover-catalog.py` parsed the original HTML's inert `atlas-data` JSON and validated:

- All 527 original records, with exactly the IDs `B0001` through `B0527` and no duplicates.
- All 288 crosswalk rows, 15 release/report groups, 27 source hubs, and 12 original limitations.
- Every crosswalk catalog ID resolves to an original record.
- All nonempty reference/evidence URLs use HTTP or HTTPS.
- Exactly 446 distinct benchmark-reference URLs and 66 report-only records.

The preserved HTML SHA-256 is `3fe7a49908535190f4f386889671f31351eddcbce9d3508b35c09f669f6e6edc`. The machine-readable proof is `data/raw/source-recovery-verification.json`. The temporary loopback recovery receiver was stopped; port 4318 had no listening process when checked.

An additional in-memory corruption check verified that the extractor rejects a missing benchmark, a duplicate ID, a truncated crosswalk, an unresolved catalog ID, and a `javascript:` evidence URL. The complete original object also passed a JSON round-trip. These checks did not execute the original HTML's JavaScript.

## Catalog, ontology, scores and galaxy layout — 116 passed

Command: `npm test`.

The final run used Vitest 3.2.7 and completed with **4 test files, 116 tests passed**, in **600 ms**. The catalog suite contributes 52 cases, the ontology regression suite 22, the score suite 37, and the galaxy layout suite 5.

Coverage includes:

- Galaxy layout parity for all 527 identities, exact primary memberships, unresolved/report-only preservation, finite unique coordinates, deterministic ordering, equal base radii, and empty/unknown-domain handling.
- Exact equality between the embedded original JSON and the app's imported original object, plus artifact hash verification.
- Preservation of every original field while adding ontology annotations.
- Complete identity and release-crosswalk resolution, source conditions, and qualification strings.
- Distinction between report mentions and distinct reports, including HLE's 11 mentions across 7 reports; all original `release_appearances` values agree with crosswalk row counts.
- Report-only missing references, empty values, inherited snapshot dates, and unchanged original catalog fields alongside the separate score layer.
- Unique ontology IDs, registered capability/facet values, primary membership consistency, and single-valued facet constraints across all 527 records.
- Representative AIME mathematics, repository issue-solving, terminal agents, frontend/fullstack design, and non-coding image/video classifications.
- Explicit unresolved identities and unknown input/output, environment, horizon, evaluation, metric, and knowledge-access conditions.
- Case-insensitive multi-term search; composed domain, leaf, source, type, evidence, release, facet, and watchlist filters.
- Deduplicated report coverage, primary-domain partitions, and overlapping multi-domain counts.
- Exact cohort preservation when a chart drill-down replaces earlier domain/report filters, explicit empty cohorts, and intersection with saved/query/evidence filters.
- HTTP(S)-only links, filtered JSON provenance, and CSV round-trip behavior for quotes, commas, Unicode, newlines, and absent references.
- Spreadsheet formula prefixes, including whitespace and control characters preceding `=`, `+`, `-`, or `@`.

The first run exposed five CSV export failures for whitespace/control-prefixed formulas. The shared catalog export was corrected, and all five regression cases passed on the recorded rerun.

## Score collection and importer checks — passed

The model observatory contains **60 model/configuration identities, 274 evaluation variants, 17 source reports and 1,812 observations**: **1,485 numeric values and 327 missing or unlabeled cells**. All 527 original catalog records remain unchanged. These are coverage counts for imported reports, not claims of complete worldwide model or leaderboard coverage.

- OpenAI import: 542 cells, 388 numeric values and 154 missing cells from two primary reports.
- Other frontier import: 1,270 cells, 1,097 numeric values and 173 missing/unlabeled cells across 15 sources. One retrieved Qwen product page has no score table.
- Source snapshots, chart transcriptions, hashes, extraction gaps, dates and protocol caveats are documented in `SCORE_SOURCES.md` and `FRONTIER_SCORE_SOURCES.md`.

`python3 scripts/import-openai-scores.py --check` and `python3 scripts/import-frontier-scores.py --check` passed. The latter now explicitly implements a read-only comparison rather than ignoring the flag: it validates before writing, rejects unsupported arguments, and detects any serialized artifact drift.

`python3 -m unittest discover -s tests -p 'test_frontier_importer.py' -v` passed **8 tests**. These exercise unchanged bytes and modification time, missing output, value and formatting drift, invalid generated relationships before writes, strict arguments, real CLI checks and byte-identical reconstruction to a temporary output.

Score integration tests verify all raw numeric/null/display values and relationships, source-specific metric identities, conflicting-ID rejection, release-date preservation when another report supplies null, exact UTC date windows and CSV provenance. Finite negative numeric values remain numeric in exports, while formula-like text is escaped. No scores from different units are averaged.

## TypeScript and production build — passed

Command: `npm run build`, which runs the TypeScript build check followed by Vite.

The redesigned source passed the standalone TypeScript check and Vite 6.4.3 production compilation: **1,645 modules transformed**, with the final Vite build finishing in **1.32 s**. The generated JavaScript chunks were:

| Chunk                           | Raw KB | Estimated gzip KB |
| ------------------------------- | -----: | ----------------: |
| Application                     | 166.95 |             48.02 |
| Vendor                          | 217.53 |             66.40 |
| Catalog                         | 514.20 |             40.51 |
| OpenAI score data               | 382.06 |             16.69 |
| Other frontier score data       | 708.79 |             37.28 |
| Three.js, loaded with a 3D view | 555.73 |            138.73 |
| Score stage                     |   7.18 |              3.19 |
| Benchmark galaxy                |  24.71 |              9.07 |

The galaxy stylesheet adds 11.64 KB raw / 3.08 KB gzip and is loaded with its component. These are build-reported sizes, not measured network-transfer timings. The production preview was started at `http://127.0.0.1:4317` for the final browser checks.

## Production browser checks — 78 passed

Command: `ATLAS_EXPECT_PRODUCTION=1 npm run test:e2e`.

The final Playwright run against the redesigned production preview completed with **78 tests passed in 27.3 s**, exit status 0. The production assertion verified the served application asset `assets/index-C7C1rnrN.js` and absence of the development client `@vite/client`.

The suite comprises 25 catalog workflows, 16 model-score workflows, 19 readability checks, and 18 galaxy workflows. The lazy galaxy asset is `assets/BenchmarkGalaxy-BJma7kQc.js`. Browser coverage included:

- All 527 catalog records, locally served application assets, and no browser page errors during the tested flows.
- Layouts at widths 320, 375, 768, 1024, 1440, and 1920 pixels, including every mobile workspace and the vertical inspector drawer.
- Keyboard navigation, roving map focus, watchlist persistence, dialog Escape and question-mark shortcuts, and focus restoration.
- Empty treemap results and all 122 capability drill-downs.
- Benchmark comparison and CSV download; report selection across all 15 groups with a four-report comparison limit, matrix/bar modes, unresolved records, and export.
- Source/evidence views, composed filtering, sorting, pagination, and filtered JSON download.
- Exact report-chart cohort preservation, including zero-record results through reload; inspector closure persistence and the outside-filter selection action.
- Dark theme and reduced-motion behavior.
- Exact source/evaluation values, configuration substitutions and one-click source evidence.
- Every imported model across directory pages, exact model-ID ledger filters, six-model comparison limits, missing cells and provenance-bearing CSV downloads.
- Pointer dragging of both timeline handles, keyboard stepping, inclusive 30-day preset, replay/reset, URL restoration, and explicit undated-source recovery.
- Signed negative score bars and their zero baseline, preserving genuine zero and missingness.
- Real WebGL2 contexts at 320, 375, 768, 1440 and 1920px; camera orbit/reset and separated projected labels. The camera geometry regression uses reduced motion to remove arrival-animation timing from the comparison.
- Modal focus return and isolation from global `?`, `/`, and Ctrl-K shortcuts.
- Computed minimum font sizes and physical SVG text size, readable model/ledger controls, internal horizontal scrolling and bounded document widths.
- The redesigned 1440×900 initial viewport: dark default, source/evaluation selectors, first exact score, and the selected model's 57.9% result are visible; unrelated taxonomy navigation is absent from the desktop model workspace.
- Mobile global navigation at 375px: opening the drawer, moving from models to Ontology and back, and closing the drawer after navigation.

The galaxy adds 18 browser cases covering:

- A nonblank WebGL2 frame, all 527 real planet identities, and parity with catalog filtering and empty-cohort recovery.
- Exact selection, single-result search activation, primary/secondary domain semantics, five unresolved identities, and galaxy/constellation/treemap URL restoration.
- Real raycasting and drag gestures, accidental-click suppression, camera focus/orbit/zoom/reset, and camera recovery after a domain change.
- Native fullscreen exit followed by inspector scrolling and keyboard focus.
- Actual projected planet/ring bounds at 320, 375, 768, 1024, 1440 and 1920px, with all 527 centers inside the overview frame.
- Reduced-motion idling, keyboard camera controls, user-started auto-orbit pausing offscreen and resuming, unavailable WebGL, and real context-loss/restoration through `WEBGL_lose_context`.

The first production attempt exposed a timing assumption in an existing signed-score test: it measured the negative bar before the entrance animation had advanced from zero width. The test now waits for rendered bar geometry before checking its sign, baseline, and evidence. No product data or score logic changed for this correction.

The generated browser report is `playwright-report/index.html`. Browser-test screenshots are stored in `test-results/`: `atlas-desktop-1440.png`, `atlas-375.png`, `atlas-1920.png`, `atlas-dark.png`, `atlas-comparison.png`, and `atlas-report-coverage.png`. Model screenshots include `models-stage-1440.png`, `models-stage-375.png`, `models-overview-1440.png`, and `models-overview-375.png`. These generated artifacts can be recreated with the browser test command; Playwright clears the output directory at the start of a new run.

The redesign also received manual visual inspection of the dark desktop and mobile compositions and their light-theme equivalents. The desktop comparison exposes all six default source scores within a 1440×900 viewport. The compact timeline preserves both date handles and all controls across the checked widths. Optional 3D remains available and reads the active theme; it no longer displaces exact bars as the initial view.

Stable galaxy screenshots are retained separately from Playwright cleanup in `artifacts/galaxy/desktop.png`, `mobile.png`, `desktop-focused.png`, and `mobile-focused.png`. They show the overview and a real report-only evaluation in focus, with matching evidence labels. Desktop and mobile framing received visual inspection; only the active 3D or 2D renderer is mounted.

Source URLs were not live-reverified by these tests. No benchmark was executed, no model score reproduced, and no deployment or publication performed as part of this validation.
