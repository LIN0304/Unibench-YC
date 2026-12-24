# Frontier / Continuum Lab

`FrontierLab` integrates release discovery, exact benchmark observations, a protocol inspector, a hypothetical workload sandbox, and the retained report archive. Its visual language uses editorial typography, the selected release as its dateline plate, square release planes, the A/B dimension line and a report stack. Every displayed count is derived from imported records.

```text
src/
  components/frontier/
    FrontierLab.tsx          Release directory, registry dossier, archive, navigation
    ReleaseEvidence.tsx      The selected release as its dateline plate (the Model Card's own dateline) and the swap-in hook
    ProtocolWorkbench.tsx   Report/evaluation selection, harnesses, pinned A/B
    ScenarioStudio.tsx      Directional evidence filtering and transparent arithmetic
    frontier.css            Scoped, responsive theme-token styling and motion
  lib/frontierLab.ts        Typed pure data and calculation functions
tests/frontier-lab.test.ts  Identity, missingness, protocol, and scenario contracts
```

## Integration

```tsx
<FrontierLab
  onOpenModel={(modelId) => openModelWorkspace(modelId)}
  onOpenSource={(sourceId) => openReportWorkspace(sourceId)}
/>
```

Both callbacks are optional. The component imports the retained score dataset and `data/frontier/registry.json`. It does not call external APIs. The app may keep it mounted with an ancestor `hidden` attribute to preserve pinned observations and scenario baselines when navigating to another workspace.

## Evidence boundaries

- The official release registry is independent of score ingestion. Only `scoreModelIds` reconcile release entries to observations; names, prefixes, and current API aliases do not rewrite historical benchmark identities.
- A release without imported observations shows zero retained evidence. Selecting it clears the scanner context and blocks the scenario instead of leaving a previous model's evidence selected. Its plate points to the newest release whose own identity has numbers. A release whose report was retrieved without a score table names that report in Report coverage's words ("No benchmark table on the retrieved page"), with no cell mark.
- Counts describe retained observations, not a one-to-one count of raw table cells. For example, DeepSeek's 209 original source cells yield 210 observations because one HLE cell contains full-set and text-only values that retain separate evaluation identities.
- The hero plate shows the selected release's primary identity: its own count and dateline. Other configurations are counted apart ("16 more across 8 harness configurations"), never added in. Release cards count the same way: the release's own identity, then "16 more across 8 harness configurations". A release without cells says so in words and plots nothing, and a retrieved report without a score table is named.
- Harness controls are derived from exact imported model configuration IDs. DeepSeek's eight harness configurations remain separate from its main instruct model and base checkpoints.
- The scanner compares recorded identity and text. `SAME` does not imply fully controlled experimental equivalence. Missing recorded values produce `UNKNOWN`. Two source-specific evaluation IDs remain different even when their display names match.
- A raw `B − A` delta requires numeric finite values, the same report, and the same evaluation ID. Percent values produce percentage-point deltas. Conditions can still differ and remain visibly disclosed. No ratio, overall model score, or causal interpretation is inferred.
- Pinning B as A stores the exact observation. Until another B is chosen, A and B are one cell: no delta is computed, the words say "Same cell", and the seam holds "=". Later release/report/evaluation changes affect B while A remains fixed; unpinning returns A to a second retained observation in the current cohort.
- Scenario candidates come from the selected report and evaluation. Threshold direction follows the metric; missing values never become zero. Requiring conditions checks for recorded text, not completeness of experimental detail.
- Call slots follow `workItems × (min(requestedFanOut, distinctCandidates) + validationCallsPerItem)`. The maximum applies the retry limit to every call. No candidates means no allocation. Validation-model assignment, success probability, real traffic, provider prices, and measured latency are not inferred.
- Cost and serial time are user assumptions multiplied by call slots. Scenario exports contain assumptions, formulas, all qualifying retained observations with their reported source values, and any pinned baseline. A baseline from another evidence context is explicitly distinguished.

## Motion and accessibility

Nothing in the lab loops or moves with the scroll. Sections fade in once, opacity only. A different release or observation crossfades in, keyed by its id, and the source value is always the exact display string. B glides along the fixed cohort scale, drawn as one band under both plates where A and B each keep their own rail above the cohort's ticks, and the delta bracket swaps in once B settles, never stretching. Protocol rows whose status changed acknowledge once, and open disclosures keep their state. Harness rows glide and regrow when the evaluation changes. Reduced motion (the OS setting or the dashboard's Motion switch, `src/lib/motion.ts`) removes all of it, and data-motion on the lab mirrors it.

Semantic labels, native disclosure controls, keyboard-operable buttons, explicit selected states, and visible focus rings are retained. Chapter navigation moves keyboard focus to the selected section, so the next Tab reaches that section's controls. Mobile uses a single release column, vertically stacked observations and full-width selection controls; the hero plate bleeds through the page gutter, so the dateline and its table are whole at 320px. Below 420px, the workload diagram uses two columns to keep five-digit work-item counts readable. Source text can wrap without clipping. The SVG's small decorative annotations are hidden from assistive technology; semantic metadata uses a 12px floor.

## Validation

Run `npx vitest run tests/frontier-lab.test.ts` and `npm run typecheck` after changes. The focused suite covers exact identity joins, verified releases without scores, null versus zero, source-specific evaluation identities, unknown fields, finite deltas, DeepSeek's retained 84.1/88.0 comparison, directional thresholds, candidate deduplication, condition presence, bounded assumptions, and blocked scenarios.

The app's browser workflows are in `tests/e2e/frontier.spec.ts`; use the development/preview setup documented in the project root. `tests/e2e/frontier-quality.spec.ts` covers the release evidence plate at 1024/1920, keyboard section navigation and report disclosure, an unscored release after pinning A, the lab still at idle and under reduced motion, and expanded source details with maximum workload values at 320px. Browser and Computer Use findings are reported by the integrating task and are not implied by the unit suite.

`tests/e2e/frontier-upgrade.spec.ts` covers the upgrade's truth, laws, amber, motion and accessibility rules.
