# Kinetic Atlas validation — 2026-09-09

Validated on macOS 27.0 with Node.js 25.2.1, installed Google Chrome and the repository's locked dependencies. The final production build was served at `http://127.0.0.1:4318`; tests used that build, not the Vite development client. Nothing was deployed or pushed.

## Executed checks

| Check | Final result |
| --- | --- |
| `npm run build` | Passed TypeScript project compilation and Vite production build. |
| `npm test` | **150 tests passed across 7 files.** |
| `python3 -m unittest discover -s tests -p 'test_frontier_importer.py' -v` | **8 tests passed.** |
| `python3 scripts/import-openai-scores.py --check` | Passed; 542 cells, 388 numeric, 154 missing. |
| `python3 scripts/import-frontier-scores.py --check` | Passed; 1,270 cells, 1,097 numeric. |
| `ATLAS_TEST_BASE_URL=http://127.0.0.1:4318 ATLAS_EXPECT_PRODUCTION=1 npx playwright test` | **117 tests passed in 44.5 seconds; zero retries.** |
| Original local data manifest comparison | **122/122 files match SHA-256; no added, changed or missing data files.** |
| Company artwork manifest | **13/13 SVG hashes and sizes match**, all pinned acquisition revisions present; MIT and CC0 license files retained. |
| Local documentation links | 16 reviewed links resolved; this newly created validation target and release instructions were then checked separately. |

See [the saved logs](../artifacts/kinetic/validation/) and [per-file data comparison](../artifacts/kinetic/data-integrity.json). The integrity check compares the local data manifest captured during this implementation pass with the final checkout. It does not establish byte parity with unavailable ChatGPT attachments.

## Browser and interaction coverage

- All 527 records survive Atlas/Helix/Matrix morphs, domain and text filtering, full ledger access and exports. Selection persists across layouts; keyboard navigation and slow pointer drags are exercised. Opening a record is a deliberate catalog action.
- All 1,812 publication voxels and 327 hollow missing cells are present. Source selection, chronological replay, expanded layers, CSV export and exact score navigation work. Unknown publication dates remain separate.
- Profiles expose all 240 Astra source cells across evaluation pages. Native missing labels, including `Not numerically labeled` and `N/A (max 256K)`, remain visible and match the original-value inspector.
- Model directory, evidence dialogs, exact bars, profile ranks, source/date filters, comparison and URL restoration are exercised. The score stage's auto-orbit changes the camera while retaining exact values.
- The existing Three.js galaxy produces a nonblank WebGL2 frame and supports picking, camera movement, context loss/restoration and accessible fallback. This verifies browser rendering; it does not establish hardware-GPU acceleration or cross-browser performance. The new Observatory instead uses Canvas 2D projection of 3D coordinates; publication strata use SVG.
- Monitor templates, source-scoped model ranking, unpriced and Value states, dependency execution, pause, injected failure, blocked descendants, retry and export are exercised. Attempted cost excludes future steps. Original nonnumeric source labels remain intact.
- Monitor configuration survives switching to model evidence and back. Keyboard navigation focuses the destination heading without initial autofocus or stealing search input.
- Real paint counters and state transitions verify pause, hidden-tab and offscreen behavior. Reduced-motion preferences suppress autoplay and decorative task packets while preserving manual controls.
- Responsive checks cover 320, 375, 768, 1024, 1440 and 1920px where applicable, readable type, bounded page width, internal chart/table scrolling and light/dark themes. Automated checks complement visual review; they do not prove every visual combination is flawless.

## Actual rendered images

- [Observatory, desktop](../artifacts/kinetic/observatory-1440.png) and [mobile](../artifacts/kinetic/observatory-375.png)
- [Publication strata](../artifacts/kinetic/strata-1440.png)
- [Model profiles](../artifacts/kinetic/profiles-preview.png)
- [Agent monitor](../artifacts/kinetic/monitor-preview.png)

The screenshots come from the application. Several use reduced motion to hold a stable inspection frame. Continuous animation is separately covered by browser tests and the interactive preview.

## Reference and product scope

The five supplied X posts were opened in the authorized browser and their videos played; multiple frames were inspected. Graphify was reviewed through its authenticated repository source. This is documented design research, not a claim to have watched every second, run Graphify's UI, or inspected every external link. See [the motion study](../research/MOTION_REFERENCE_STUDY_2026-09-08.md) and [Graphify review](../research/GRAPHIFY_DESIGN_REVIEW_2026-09-08.md).

The project exposes the acquired local catalog and score data. The referenced v4 attachments and 421 additional records were not available. No exhaustive source-site scrape or current pricing refresh was performed. Reported benchmark scores were not independently reproduced.

The monitor uses three versioned local templates and eight steps per plan. It is a deterministic planner and simulation, without a connected agent executor or persistent scheduler. Capability ranks are comparative evidence heuristics; Value mode uses user-entered input/output prices and token assumptions. Neither is a calibrated prediction of real task success.
