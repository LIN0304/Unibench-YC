# Taste refinement validation — 2026-09-09

The refinement has passing coverage for **131 distinct browser tests across the full run, recovery, and final targeted run**. The full run finished with 127 passes and three `browserContext.close: ENOSPC` write failures. Those three tests then passed in a serial recovery run with tracing disabled. After the final light-theme chart contrast fix and rebuild, 13 affected Profiles tests passed, including one new regression. This was **not one uninterrupted, clean 131-test run**, and the entire suite was not repeated after the narrow CSS fix. The original failure log and its screenshots/traces were retained locally.

## Recorded execution

| Check | Result | Evidence |
| --- | --- | --- |
| TypeScript compilation and Vite production build | Passed after the final contrast fix; production build completed in 1.48 seconds | [Build log](../artifacts/taste/validation/build.log) |
| Vitest | 163 tests passed across eight files | [Unit log](../artifacts/taste/validation/unit.log) |
| Python importer tests | Eight tests passed | [Python log](../artifacts/taste/validation/python.log) |
| Production browser suite | 127 passed; three failed while closing browser contexts because the disk could not accept writes; 57.5 seconds | [Full browser log](../artifacts/taste/validation/production-browser-final.log) |
| Serial production recovery | All three affected tests passed; tracing disabled; 3.3 seconds | [Recovery log](../artifacts/taste/validation/production-browser-recovery.log) |
| Final production Profiles check | All 13 affected tests passed after rebuilding, including the new 14-provider light-theme contrast regression; 11.3 seconds | [Profiles log](../artifacts/taste/validation/profiles-final.log) |
| Original local data | All 122 SHA-256 hashes match; no added, changed, or missing data files | [Data and asset integrity](../artifacts/taste/data-integrity.json) |
| Company artwork | All 13 SVG hashes and byte lengths match the pinned acquisition manifest; source licenses retained | [Artwork provenance](../public/company-marks/provenance.json) |
| Local documentation links | All 56 local file and directory destinations resolve at the recorded snapshot time; remote URLs and heading fragments excluded | [Link audit](../artifacts/taste/data-integrity.json) |

Browser verification targeted the production build at `http://127.0.0.1:4318`. The recovered cases cover all 527 identities across layouts, destination keyboard focus, and evidence-category identity/count preservation. Their successful reruns supplement the other 127 passing cases. No application-code change was needed for the disk-related teardown failures. Cleanup removed only a verified duplicate task-specific release extraction and recreatable agent test-output folders.

The final CSS change darkens source-profile strokes, markers, and matrix glyphs in light theme while retaining their provider identity. The regression checks 14 provider selections against the chart's actual light backgrounds and requires at least 3:1 contrast for those graphical marks. The [refreshed light-theme screenshot](../artifacts/taste/final-models-profiles-light-1440.png) was captured from the rebuilt production preview and visually reviewed.

## Data preserved

The catalog contains **527 records**: 375 page-retrieved, 80 search-indexed-primary, six source-linked, and 66 report-only. These labels describe evidence acquisition, not confidence, quality, or measured model ability. All four layouts retain the same record identities.

The separate score layer contains **60 unique model/configuration identities, 274 evaluation variants, 17 source reports, and 1,812 observations**. Of those observations, 1,485 are numeric and 327 are explicitly missing. The Qwen source remains present with zero acquired score cells. Model and source identities are counted after merging matching IDs across the two imported collections.

The hash baseline is the local manifest captured before this refinement, `/tmp/unibench-data-before-20260908.json`. Its expected hashes are included in the integrity artifact so later verification does not depend on that temporary file. Matching this baseline establishes local byte preservation; it does not establish parity with unavailable ChatGPT attachments or completeness of external websites. The unavailable Thinking Machines artwork remains an explicitly labeled text fallback.

## Interaction and motion boundaries

The passing browser cases exercise catalog search, four layouts, stable selection, keyboard controls, full exports, mobile inspector access, camera focus/recenter, publication navigation, model-source linking, exact source matrices, monitor transitions, and responsive layouts. Publication selection scrolls only its horizontal chart container; all 17 sources remain reachable, including the empty source.

The Observatory is a **Canvas 2D projection of 3D coordinates**. Publication strata and source profiles use SVG. The optional model score stage and existing galaxy use Three.js/WebGL. Browser rendering and context recovery were tested; these checks do not establish physical GPU acceleration, every browser/device combination, or universal performance.

The score-stage regression counts actual animation-frame callbacks. It checks resting, paused, hidden, offscreen, reduced-motion, restored-context, and unmounted states, together with interaction-driven wake-up. The previous idle loop produced 13 unnecessary callbacks in 220 milliseconds; the resting counter remains stable after the fix. Observatory paint counters and monitor state/CSS checks separately cover their pause and visibility behavior. Explicit timeline and monitor simulation controls remain functional with reduced motion.

## Snapshot scope

[The source/build manifest](../artifacts/taste/final-build-source-sha256.json) records per-file SHA-256 hashes and byte lengths for source, tests, scripts, local assets, data, build inputs, and the complete `dist/` output. This application manifest excludes Markdown, screenshots, validation logs, dependency directories, caches, and release archives. The ZIP's separate `RELEASE_MANIFEST.json` hashes all packaged files, including the final README, documentation, research notes, screenshots, and logs; it excludes only itself to avoid a circular hash.

The manifest is a point-in-time artifact. Rebuild and refresh it after changing application source or build inputs. The linked logs describe checks actually executed; the manifest does not replace runtime tests or an independent reproduction of reported benchmark scores.

The [Taste reference study](../research/TASTE_REFERENCE_STUDY_2026-09-09.md) records 45 identifiable saved posts and 49 video references, with explicit distinctions between primary and quoted clips, sampled playback, and unavailable material. Its review limits remain separate from application validation.
