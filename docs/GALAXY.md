# Benchmark galaxy

The benchmark universe is a schematic 3D view of the existing ontology. The user requested galaxies and planets as an interactive way to explore the catalog. It is a navigation surface over real records, not an astronomical simulation or a model-performance chart.

## Data and visual encoding

The canonical catalog is `src/lib/catalog.ts`, which classifies the unchanged imported records using `src/data/classify.ts` and `src/data/ontology.ts`. The complete catalog contains 527 record identities, 14 registered domains, and five records with unresolved primary identities. Benchmark families, versions, tracks, datasets, and report-only evaluations remain distinct records.

| Visual element                                  | Meaning                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| Planet                                          | One catalog record, identified by its existing `B…` ID           |
| Galaxy/system                                   | A record's primary ontology domain                               |
| Unresolved region                               | Records without a supported primary-domain assignment            |
| Domain color                                    | Domain identity, with a matching text label                      |
| System count                                    | Primary assignments in the current filtered cohort               |
| Selected-record connection                      | A secondary capability-domain membership                         |
| Central cores, guide curves, and spatial layout | Ontology structure and navigation; no additional catalog records |

Base planet radii are equal. The selected planet is enlarged by 1.4× and marked with a ring/glow to show selection. Planet size, camera depth, orbital distance, brightness, and apparent proximity do not encode model scores, benchmark quality, confidence, or measured similarity. A system's layout radius accommodates its full-catalog membership; it is not a performance value. Report-only records use wireframe planets and an additional ring; this preserves a source-evidence distinction without implying an independent quality rating.

`src/lib/galaxyLayout.ts` derives positions deterministically from the complete catalog, fixed domain ordering, sorted record IDs, and a stable hash. Filtering selects from this layout instead of rebuilding positions from the filtered array. A record therefore keeps its coordinates when the query or domain changes. The five unresolved IDs are `B0068`, `B0511`, `B0517`, `B0520`, and `B0525`; no capability leaves are invented for them.

## Shared selection and filters

`CapabilityMap` keeps its original data props: `items`, `selected`, `domain`, `onSelect`, and `onDomain`. The renderer accepts an optional `onInspect(id)` action for opening the existing inspector. `App` owns the filtered cohort and selected record. The galaxy does not maintain a competing catalog, selection, or filter store.

A planet opens the existing record inspector through `onSelect(id)`. A domain action uses `onDomain(id)`, which preserves other filters, clears the leaf selection, resets catalog pagination, and opens Explore. Domain filtering includes secondary assignments, while spatial placement uses primary assignments. Consequently, filtering Coding can retain a record located in the Agents system when that record also assesses coding.

The selected inspector record can remain outside the current cohort. The map must tolerate its absent planet without inventing a point or clearing the inspector. The existing table, search, provenance links, watchlist, and comparison features remain available.

## Modes and links

`CapabilityMap` lazy-loads `src/components/galaxy/BenchmarkGalaxy.tsx`. The default mode is **Galaxy 3D**; **Constellation** and **Treemap** remain explicit alternatives.

| Query parameter | View                                                 |
| --------------- | ---------------------------------------------------- |
| `map=galaxy`    | 3D galaxy; also used when `map` is absent or invalid |
| `map=network`   | Existing 2D constellation                            |
| `map=treemap`   | Existing primary-membership treemap                  |

Mode changes use the existing URL without dropping the selected record, active filters, or fragment. Record selection continues to use `selected`; domain selection continues to use `domain`. The `#benchmark-universe` fragment links directly to the map. Camera transforms are temporary view state and are not benchmark data. URL behavior is reloadable state; browser history behavior must be checked separately rather than inferred from query serialization.

## Renderer and interaction contract

`BenchmarkGalaxy.tsx` owns the React toolbar, native record/domain selectors, local search, selected-record details, fullscreen state, and renderer status. Its complete layout is built once from `benchmarks`; filtered props update the scene without rebuilding coordinates. Local planet search narrows selector choices within the current cohort and does not silently change the catalog filter or selected record.

`createGalaxyScene.ts` owns the canvas, OrbitControls, local glow texture, projected DOM labels, instanced planets, selection ring, and secondary-domain curves. Separate linked-record and report-only instance lists preserve a direct mapping from raycast instance index to canonical record ID. Updates mark instance matrices/colors dirty and recompute bounding spheres, following the [Three.js InstancedMesh contract](https://threejs.org/docs/pages/InstancedMesh.html). Secondary domains are also named in the selected-record details, including when their systems have no primary records in the cohort.

The overview camera fits the canonical planet bounds to the actual viewport, including report rings. Domain changes return to overview so a previous close-up cannot hide the newly filtered cohort. Pure selection changes preserve the camera unless the user explicitly focuses a planet. The scene uses OrbitControls for pointer orbiting. Explicit controls provide zoom, overview reset, and selected-planet focus. Wheel zoom and gesture dolly are disabled, so zoom uses buttons or keyboard controls. Damping and manual camera changes use the control update loop described in the [official OrbitControls documentation](https://threejs.org/docs/pages/OrbitControls.html).

| Accessible control                                    | Behavior                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| `Galaxy camera controls`                              | Arrow keys orbit; `+` / `−` zoom; Home restores overview   |
| `Focus selected planet`                               | Moves the camera to the selected visible record            |
| `Reset galaxy view`                                   | Restores the camera overview without changing data filters |
| `Zoom into galaxy` / `Zoom out of galaxy`             | Adjust camera distance within defined bounds               |
| `Choose a benchmark planet`                           | Selects and focuses a named catalog record                 |
| `Choose a star system`                                | Applies the existing domain filter                         |
| `Start auto-orbit` / `Pause auto-orbit`               | Explicitly controls continuous camera rotation             |
| `Expand galaxy fullscreen` / `Exit galaxy fullscreen` | Uses native fullscreen when the browser exposes it         |

Pointer tracking suppresses activation after multitouch, travel beyond the drag threshold, cancellation, or a secondary mouse button. Hover previews and keyboard camera movement do not select a different record. Native selectors and the table preserve access without precise picking. Mobile controls wrap, use larger touch targets, and keep readable DOM labels; the canvas does not inherit the SVG minimum drawing width.

Motion is idle by default. User-started auto-orbit pauses rendering while hidden/offscreen; reduced motion disables it and removes camera interpolation and damping. Render work is scheduled on changes and while motion remains active. The renderer does not contain decorative star particles or a simulated live-data stream.

WebGL initialization failure or context loss displays a fallback message while retaining the selectors and 2D modes. Context restoration marks the scene ready only after a restored render. Unmount cancels animation, disconnects observers, removes document/pointer/control listeners, removes owned DOM, and disposes instanced meshes, shared geometry/materials, the local texture, controls, and renderer resources. The scene requires no remote textures, fonts, or icons.

## Readiness and QA

The root uses `data-testid="galaxy-scene"` with `data-state="loading|ready|fallback"`. Initial and restored readiness follow an actual renderer call. It also exposes `data-count`, `data-report-count`, `data-selected`, `data-reduced-motion`, `data-auto-orbit`, `data-camera`, `data-camera-position`, and `data-render-count` for verification. Projected selection coordinates and `data-last-picked` support actual hit-testing checks. `data-planet-bounds` and `data-planets-in-view` expose the projected scene extents for responsive framing checks. A count attribute or mounted canvas alone is insufficient evidence; browser tests must also inspect pixels and exercise picking.

The targeted verification plan is:

1. Check 527 unique planets and primary counts summing to the cohort, including unresolved records; confirm stable coordinates across filters and input order.
2. Verify default 3D mode, each explicit alternative, mode reload, inspector selection, source/query/domain filter preservation, and empty-cohort recovery.
3. Exercise actual planet picking, drag suppression, zoom/orbit/reset, keyboard selection, and domain navigation; keep legacy constellation and treemap keyboard tests by selecting their modes explicitly.
4. Check 320, 375, 768, 1024, 1440, and 1920px layouts, readable labels, internal scrolling, light/dark themes, reduced motion, and a simulated WebGL failure.
5. Check browser errors, external requests, context cleanup across mode changes, paused rendering offscreen/hidden, and the served production build.

Tests and screenshots belong in the shared validation report. This document describes scope and semantics; it does not claim that the verification plan has already passed.
