# Kinetic Atlas design and artifact guide

A local evidence instrument in the Midnight Pro system: graphite surfaces, cool-white type, amber actions, attributed company marks, tabular labels, restrained depth and persistent evidence inspectors. The point field and publication strata live on the Observatory page (`?view=observatory`); the Overview summarises them. Exact records stay stable while presentation changes.

## Visual artifact index

| Visual | Question and interaction | Data and interpretation |
| --- | --- | --- |
| Atlas projection | Which records belong to each capability? Orbit, zoom, select and filter clusters. | 527 actual catalog records. Stable taxonomy layout; distance is not semantic similarity or model quality. |
| Helix | How does catalog order traverse domains? Morph the selected record into a spiral. | Primary domain then stable ID. The spine is a navigation guide. |
| Matrix | Where are record counts concentrated? Switch to domain rows or the exact ledger. | One dot per record, including unresolved identities. |
| Evidence Layers | What kind of source acquisition supports each record? Morph the same identities into four separated planes. | 375 page-retrieved, 80 search-indexed primary, 6 source-linked and 66 report-only records. Categories are not confidence estimates. |
| Publication strata | How much evidence is acquired per source? Replay, expand voxel layers, select a tower and export its source. | 2,022 individual score cells; 358 missing cells are hollow. Height means cell count. Spacing is ordinal; unknown dates follow known dates. |
| Score bars and 3D stage | How do configurations compare under a selected evaluation? Inspect the exact native value. | Native units and improvement direction. The 3D stage uses Three.js/WebGL, with exact values available without WebGL. |
| Capability profiles | How does a model's rank vary across one report's evaluations? Follow a path, inspect a cell and page through evaluations. | Separate tied ranks per evaluation; gaps represent missing cells. No universal score or fabricated time trend. |
| Timeline and directory | Which dates and observations exist? Filter, replay, search and inspect configurations. | 30 known model release dates and 45 unknown. Publication and retrieval dates remain independent. |
| Mission map | Who works now, what failed and who took over? Select steps, rehearse, stop, make a step fail, give it to another model, approve and export. | The job's own steps. A rehearsal is called one; a real run is drawn from what really happened. |

All visualized catalog/model records have detail, table and export paths. The company artwork manifest in `public/company-marks/` preserves pinned acquisition sources, hashes and licenses. Unsupported marks use labeled text identifiers.

Atlas, Helix and Matrix render three-dimensional coordinates through a **Canvas 2D perspective projection**; Evidence Layers uses an orthographic projection to keep its category planes readable. Publication strata use SVG isometric geometry. The separate model score stage and the existing benchmark galaxy use Three.js/WebGL. These renderer choices are independent; the new point field is not described as a GPU-rendered scene.

## Interaction rules

Point and keyboard selection updates the adjacent inspector. Opening the catalog is a separate action. Filtering never regenerates record coordinates. Slow drags orbit without selecting points. Pause halts automatic scene painting; offscreen and hidden-tab states suspend animation work. Reduced motion preserves manual navigation and exact data.

The Taste refinement moves filters above the field, keeps mobile selection compact, and adds bounded camera focus. Report selection reveals its publication column without moving the page vertically. Previous/Next controls retain all 18 reports, including the source with no acquired score cells.

Profiles begins with the entire source matrix. Each cell links the model, evaluation, six-axis detail weave, exact table and evidence dossier. The row-name rail stays fixed while evaluation columns scroll; selected columns are revealed horizontally. Missing observations and absent model/evaluation combinations remain distinct.

Mission control keeps the map and the opened step side by side on a wide screen; on a phone the step is a keyboard-accessible sheet. The card follows the work until the reader selects a step, and *Follow the work* takes it back.

The job survives switching to the Score router and back during the same application session. Pictures rest out of view. Reloading starts the rehearsal again, and finds a real run that is still going; exported JSON preserves the plan. What runs models is described in [LOCAL.md](LOCAL.md).

## Implementation map

```text
src/
  App.tsx                       navigation and mission lifetime
  design-v2.css                 shared theme and shell
  components/
    CompanyMark.tsx             artwork and labeled fallbacks
    overview/ journal/          Overview bento, Journal and report digests
    observatory/                point field, morphs, inspector, ledger
    models/                     exact scores, profiles, dates, 3D stage
    monitor/                    one job live: map, tools, room, lanes, step
  lib/
    observatory.ts              layouts and keyboard selection
    taskPlan.ts                 ranking, costs and state machine
tests/
  observatory.test.ts           identity/layout/export integrity
  task-plan.test.ts             ranking/cost/dependency semantics
  model-profiles.test.ts        ranks and artwork provenance
  e2e/                         integrated browser checks
public/company-marks/          SVGs, source manifest and licenses
research/                     Graphify and X motion studies
artifacts/kinetic/             actual application screenshots
```

## Scope

This upgrades the local React/Vite project using the latest conversation as context. It does not claim to recover the unprovided v4 attachments, their 421 additional records, or an exhaustive crawl of external benchmark sites. All 122 original data files are retained byte-for-byte. No score is inferred from a video, logo or visual layout.

See [motion research](../research/MOTION_REFERENCE_STUDY_2026-09-08.md), [Graphify research](../research/GRAPHIFY_DESIGN_REVIEW_2026-09-08.md), and component READMEs for exact methods and attribution.
