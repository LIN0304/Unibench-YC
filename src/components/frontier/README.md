# Frontier / Continuum Lab

`FrontierLab` integrates release discovery, exact benchmark observations, a protocol inspector, a hypothetical workload sandbox, and the retained report archive. Its visual language uses editorial typography, a connected observation field, ordered release panels, and a report stack. Every displayed count is derived from imported records.

```text
src/
  components/frontier/
    FrontierLab.tsx          Release directory, registry dossier, archive, navigation
    EvidenceField.tsx        Semantic SVG and ASCII observation field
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
- A release without imported observations shows zero retained evidence. Selecting it clears the scanner context and blocks the scenario instead of leaving a previous model's evidence selected.
- Counts describe retained observations, not a one-to-one count of raw table cells. For example, DeepSeek's 209 original source cells yield 210 observations because one HLE cell contains full-set and text-only values that retain separate evaluation identities.
- The observation field displays up to 64 retained observations. `+` means a numeric observation and `?` means a nonnumeric observation backed by the original source value. Ring position is schematic and does not encode performance. Exact reported values appear in the scanner and exports.
- Harness controls are derived from exact imported model configuration IDs. DeepSeek's eight harness configurations remain separate from its main instruct model and base checkpoints.
- The scanner compares recorded identity and text. `SAME` does not imply fully controlled experimental equivalence. Missing recorded values produce `UNKNOWN`. Two source-specific evaluation IDs remain different even when their display names match.
- A raw `B − A` delta requires numeric finite values, the same report, and the same evaluation ID. Percent values produce percentage-point deltas. Conditions can still differ and remain visibly disclosed. No ratio, overall model score, or causal interpretation is inferred.
- Pinning B as A stores the exact observation. Later release/report/evaluation changes affect B while A remains fixed; unpinning returns A to a second retained observation in the current cohort.
- Scenario candidates come from the selected report and evaluation. Threshold direction follows the metric; missing values never become zero. Requiring conditions checks for recorded text, not completeness of experimental detail.
- Call slots follow `workItems × (min(requestedFanOut, distinctCandidates) + validationCallsPerItem)`. The maximum applies the retry limit to every call. No candidates means no allocation. Validation-model assignment, success probability, real traffic, provider prices, and measured latency are not inferred.
- Cost and serial time are user assumptions multiplied by call slots. Scenario exports contain assumptions, formulas, all qualifying retained observations with their reported source values, and any pinned baseline. A baseline from another evidence context is explicitly distinguished.

## Motion and accessibility

Native scrolling remains intact. Scroll position moves the hero type and observation field by bounded transforms and updates a progress rule. Sections enter with a short translation. CSS orbits pause offscreen through `IntersectionObserver`. Scroll updates use one scheduled animation frame, skip hidden and offscreen content, and remove listeners on cleanup.

The motion and field controls allow a calmer reading view. Hiding the field gives the hero copy its full column at every breakpoint. Reduced motion, from the operating system or the dashboard's Motion switch (`src/lib/motion.ts`), overrides visual animation, including scanner replay, and turns the lab's Scroll motion control off live. A different release or observation crossfades in, keyed by its id, and the source value is always the exact display string. Scenario presets and harness evaluations each move one indicator to the chosen chip; it moves without gliding while the lab's motion control is off. Scanner rows stagger by at most 360 ms. Semantic labels, native disclosure controls, keyboard-operable buttons, explicit selected states, and visible focus rings are retained. Chapter navigation moves keyboard focus to the selected section, so the next Tab reaches that section's controls. Mobile uses a single release column, vertically stacked observations, and full-width selection controls. Below 420px, the workload diagram uses two columns to keep five-digit work-item counts readable. Source text can wrap without clipping. The SVG's small decorative annotations are hidden from assistive technology; semantic metadata uses a 12px floor.

## Validation

Run `npx vitest run tests/frontier-lab.test.ts` and `npm run typecheck` after changes. The focused suite covers exact identity joins, verified releases without scores, null versus zero, source-specific evaluation identities, unknown fields, finite deltas, DeepSeek's retained 84.1/88.0 comparison, directional thresholds, candidate deduplication, condition presence, bounded assumptions, and blocked scenarios.

The app's browser workflows are in `tests/e2e/frontier.spec.ts`; use the development/preview setup documented in the project root. `tests/e2e/frontier-quality.spec.ts` covers reading-mode widths, keyboard section navigation and report disclosure, an unscored release after pinning A, offscreen/hidden/reduced-motion animation shutdown, and expanded source details with maximum workload values at 320px. Browser and Computer Use findings are reported by the integrating task and are not implied by the unit suite.
