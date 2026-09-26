# Graphify reference and UniBench integration review

Inspected 2026-09-08. Source inspection, not a claim that either Graphify build was rendered in this review.

## Reference access and exact versions

- [Graphify-Fable](https://github.com/LIN0304/Graphify-Fable) is private. The public 404 does not mean the repository is unavailable: authenticated `gh repo view` and GitHub contents APIs succeeded.
- Remote `main`: `8b9132aaf2e7efe988c8381a70a6dc9d31160c55`, dated 2026-07-31. Ordered layout v1 uses nonoverlapping group towers, typed floors and stable lattice cells.
- Accessible local checkout: `/Users/raylin/Documents/Codex/2026-08-20/create-graphify-upgrade-plan-chatgpt-conversation/work/Graphify-Fable`, HEAD `490e6cd68a8fd25bf124ce7fd14464d1a8255c49`. Its Evidence Observatory and runtime adapter are newer branch work, not remote-main features. Six existing uncommitted workflow/docs/browser-harness files were observed and left untouched.
- Selected remote files were read through the contents API. Local reference files inspected: `ai-platform-connectors/graphify-out/graphify-design.css`, `graphify-motion.js`, `graphify-ordered-layout.js`, `graphify-observatory.css`, `graphify-observatory.js`, `graphify-runtime.js`, and targeted universe references. This is a bounded design/source review, not an every-file audit.

## Design principles to transfer

1. **A stable analytical scene.** Ordered layout computes positions from identity and taxonomy, independent of force simulation and currently visible nodes. Give each benchmark a persistent place; filtering should reveal or hide records without changing the whole spatial map. Trace depth can be a discrete plane, but distance must not imply model quality.
2. **Distinct, independent control axes.** The runtime adapter separates renderer (2D/3D), placement (spatial/ordered), skin, and trace state. In UniBench, separate chart type, motion state and evidence filters; changing visual form must retain selected source, evaluation and model.
3. **An evidence workbench beside the scene.** Observatory chart specifications include question, marks, units, sources, capture semantics, missing policy, normalization and truncation. Put exact source observations one interaction away from each mark. Count, rank and native score are different measures and require different labels.
4. **Motion has a lifecycle.** Graphify's shared runtime has capped stagger delays, idempotent observers, cleanup handles and live reduced-motion settlement. Transfer the lifecycle principles into React hooks, not its global runtime. Avoid making quantitative text count through false intermediate scores.
5. **Legible instrument chrome.** Transfer the quiet near-black surface, mono metadata, precise dividers and high-contrast active state. Improve on Graphify's density: its 8–11px labels and many overlapping HUD layers should not be copied. Use fewer, larger scene controls and a clear primary/secondary hierarchy.
6. **Deterministic flow, truthful operation state.** Borrow trace paths for task dependencies; animate packets only while the explicit local simulation advances. A selected or persisted renderer preference must never be shown as confirmed active rendering. A planned assignment is not a provider execution.

## Verified UniBench baseline

Directly read `package.json`, `playwright.config.ts`, `src/App.tsx`, `src/lib/modelScores.ts`, model workspace/stage code and score/browser tests. React 19, Vite 6, TypeScript 5.7 and Three.js 0.185 are already present. The checkout contains untracked project files; preserve them.

Counts were recalculated from the current JSON, using the application's merge semantics (including preservation of known model release dates):

| Entity | Count |
|---|---:|
| Benchmark catalog records | 527 |
| Crosswalk rows | 288 |
| Catalog release records | 15 |
| Source platform entries | 27 |
| Score bundles | 2 |
| Model/configuration identities | 60 |
| Provider labels | 15 |
| Evaluation variants | 274 |
| Score source reports | 17 |
| Score observations | 1,812 |
| Numeric observations | 1,485 |
| Explicit missing observations | 327 |
| Known model release dates | 14 |
| Unknown model release dates | 46 |

`npm test` passed: 4 files, 116 tests, 2026-09-08 23:49 local time. Browser tests and build were not run in this research phase.

## Integration risks and required verification

- `modelScores.ts` rejects duplicate observations, conflicting source identity, conflicting benchmark protocols and release-date conflicts. New visualizations should consume this merged layer and preserve original nulls, values, conditions and model labels.
- Existing model browser tests require source/evaluation controls, exact score labels and selected source context in the first viewport. Retain this practical density while adding a larger signature scene.
- Existing 3D score columns show at most 18 models, use nonnegative height geometry and fall back to the exact score view when WebGL is unavailable. Signed scores need their existing signed representation; do not route negative values into clamped geometry. Any plot cap must be disclosed with an exhaustive table/export alternative.
- Rankings are meaningful only inside a source and evaluation protocol. Do not average native percentages, Elo and durations. Derived routing ranks need an explicit cohort, lower/higher direction handling, coverage accounting and original evidence inspection.
- Release date, report publication date and source retrieval date remain separate fields. Never fill an unknown release date with a report date.
- Existing scene lifecycle uses resize/intersection/theme observers, cleans up GPU geometry, and skips rendering offscreen. Added persistent motion should share pause/reduced-motion semantics and avoid simultaneously animating every large chart.
- Validate responsive behavior, keyboard selection, dialogs and focus return, reduced motion, empty/missing data, source filtering, negative/lower-is-better scores, JSON/CSV export and WebGL fallback. Production preview must be verified against the final build, not an unrelated existing server.

## Visual artifact index for implementation

| Proposed form | Question | Source | Essential caveat |
|---|---|---|---|
| Evidence orbit / ordered catalog | Which records belong to each capability? | All catalog records and taxonomy | Position is schematic, not performance |
| Coordinated score comparison | How do models differ in the same evaluation? | Source-scoped observations | Native protocol and units remain visible |
| Model evidence field | Where is evidence present or absent? | Model–evaluation observation membership | Missing is not zero |
| Mission dependency flow | Which planned steps can run next? | Versioned deterministic skill plan | Explicit local simulation |
| Value routing | Which candidate ranks best per scenario dollar? | Source-scoped ranks and user-entered rates | Rates are assumptions, not fetched prices |
