# Workspace design revision — September 20–21, 2026

## Observed problem

Computer Use inspected the running production pages at a 1600 × 900 viewport before changes. The review directory began around y=650, while the source controls occupied almost the full first screen and the Frontier page emphasized an empty observation reactor for an unscored release. Repeated introductory headings, large panels and small metadata competed with the actual tasks.

## Design decisions

The dashboard is a working reading desk, connected to the editorial homepage. Context is compact; exact identity, source status and the next action receive the visual emphasis. Olive surfaces, warm white text, a lime accent and fine rules connect the three workspaces to the rest of UniBench.

- Review workspace: shortened context, compact inventory, actual verdict counts, a denser directory, readable metadata and distinct selected/related evidence states. All research records and source proofs remain available.
- Frontier workspace: compact hero, chapter controls and release cards. An unscored release receives a clear release preview with its exact date, provider and missing-evidence state. Scored releases retain the animated observation field. Hiding the data field restores full-width reading mode.
- Source operations: compact connection and acquisition controls; aligned, alternating ledger rows; separate provider and rate-availability filters with an explicit result count and reset action. Price currency, tiers, missingness and freshness remain attached to each record.
- Small screens: fluid typography, stacked reading panes and filters, bounded list scrolling, larger form text and visible focus rings.

## Files

```text
src/components/
  reviews/ReviewWorkspace.tsx
  reviews/reviews.css
  frontier/FrontierLab.tsx
  frontier/frontier.css
  live/LiveSources.tsx
  live/live.css
  models/models.css
  models/profiles.css
tests/e2e/
  reviews.spec.ts
  frontier-quality.spec.ts
  live-sources.spec.ts
```

## Verification

- Frontend type check passed after the changes.
- 33 focused logic tests passed across frontier, live-source and benchmark-review modules.
- A pricing filter regression test now exercises provider, published-rate and missing-rate states, exact identity, empty result copy and reset.
- Frontier animation qualification now explicitly selects a scored release before examining its observation field. The unscored release check also verifies the dedicated evidence-gap preview.

The focused production browser run covered 46 tests across Reviews, Frontier and Live Sources. The first run exposed shared-shell metadata and mobile control typography regressions; those were corrected by the shell owner. The subsequent full-suite run reported all tests in these three workspaces passing. That full suite also exposed a real 320px Profiles first-data regression, addressed in the bounded Models CSS changes below.

## Actual Computer Use inspection

The following states were exercised in the running browser, with rendered screenshots inspected before and after meaningful state changes. This is a record of distinct manual states; the 190 research records and repeated configuration permutations were exercised by automation, not individually clicked by hand.

| Workspace | Manual interactions and observed result |
| --- | --- |
| Reviews, desktop | Selected WeirdML v2 and v3; confirmed exact versus related review presentation; visited Review scope, Identity & sources and Local review plan; inspected the primary capture; submitted the local review plan and an exact-version check and inspected their real returned states. |
| Source operations, desktop | Selected OpenAI and published-rate filters; inspected four matching exact identities; selected Sol Batch short-context billing; expanded source conditions; visited the source ledger and expanded a source mapping. Source paths, retrieval metadata and missing/stale states remain visible. |
| Frontier, desktop | Inspected the unscored release preview, used the Explore releases chapter control, expanded all 26 release cards, selected DeepSeek V4.1 Flash, entered Protocol Scanner and compared Terminal-Bench 2.1 harnesses with the recorded 84.1 and 88.0 values. |
| Source operations, 375px | Repeated provider and rate filters, selected the Batch tier, expanded conditions, inspected wrapped official URLs and confirmed no document overflow. |
| Models, 320px and 375px | Entered Profiles and measured the first actual observation. At 320px, wrapped navigation and a forced header row pushed data below the target; the narrow layout now places all three workspace tabs on one row and allows the title to wrap within its own column. |
| Reviews, mobile | Found that selecting a featured record changed the content below the directory without revealing it. Selection now scrolls to and focuses the inspector; a dedicated test checks exact identity, focus and an unobscured heading. |

## Bugs caught through rendered inspection

- Expanded pricing evidence originally occupied a narrow third column with unused space beside it. The expanded proof now spans the ledger width while preserving aligned identity, rates and tier controls above it. A regression requires the expanded proof to use over 90% of the row width on desktop.
- The compact Frontier heading had no text-space at its hidden line break. A literal space preserves accessible text when the desktop title becomes a single line.
- Source hashes ran directly into the preceding metadata label. Their block layout now separates the immutable source digest.
- Mobile record selection did not expose the selected inspector. The focus and scroll behavior now makes the resulting state visible without an additional search down the page.
- The 320px Profiles tab and header wrapping delayed the first observation. Layout changes retain every control and the original first-data acceptance threshold.

## Evidence limits

This pass verifies the UI and its existing source-backed data behavior. It does not establish that every external publisher was independently re-audited during the design work. Automated fixtures exercise acquisition, monitor start/stop, offline/error states, tier arithmetic and repeated record coverage; those fixture runs are separate from the real local-service states observed through Computer Use. No claim of manual inspection of every external URL, all 190 records or every possible configuration combination is made.
