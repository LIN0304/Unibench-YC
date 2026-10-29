# Map: app shell, motion, budgets, build, test infrastructure (HEAD e26b58f)

Read-only discovery, 28 Oct 2026. Line numbers are at HEAD e26b58f. Every byte count
below was measured, not estimated, unless it says "model". Scratch evidence (all under
`/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/`):
`build-head/` (HEAD build, made with `npx vite build --outDir <scratch>`), `graph.json` (the
full Rollup module graph, 1,861 modules), `scripts/analyze.mjs`, `scripts/scenarios.mjs`,
`scripts/overlap.py`, and `exp-lazy/` + `build-lazy/` (a throwaway HEAD export with 13 views
switched to React.lazy, built only to measure; never copy it into the tree as-is: it has no
Suspense around the new lazy views). The main tree was not edited or built in (`git status`
clean before and after).

---

## 1. src/App.tsx (2,813 lines)

### 1.1 Imports (lines 1-150)
App.tsx imports **no stylesheet itself**. Every sheet arrives through `src/main.tsx` or through
a component that App imports (section 4). Static imports of view components:

| Line | Import | Renders on |
|---|---|---|
| 72-76 | `CapabilityMap, domainColor, MiniDomainBars` from `components/CapabilityMap` | explore (map, overview aside). **`domainColor` is also used by the sidebar legend dots on every page (1491, 1539) and by `CompareTray.tsx:6`**, so this module and its sheet stay eager unless `domainColor` moves out |
| 77 | `Inspector` | explore |
| 78-82 | `EvidenceView, OntologyView, SourcesView` from `components/ReferenceViews` | evidence, ontology, sources |
| 83 | `ComparisonView` | compare |
| 84 | `ReleaseMatrix` | releases |
| 85 | `CompareTray` | every page (shell) |
| 87 | `ModelWorkspace` | models |
| 88 | `Overview` | dashboard |
| 89 | `Journal` | journal |
| 90 | `KineticObservatory` (default export) | observatory |
| 91 | `EvidenceStrata` | observatory |
| 92-93 | `CommandPalette` (+ type `PaletteAction`) | every page (shell) |
| 108 | `AgentMonitor` (default export) | monitor (kept mounted, hidden, after first visit) |
| 109 | `FrontierLab` | frontier (kept mounted, hidden, after first visit) |
| 110 | `ContinuumFrame` | continuum view **and** `SiteHome` (the "/" route, 490-496) |
| 119 | `LiveSources` | live |
| 120 | `ReviewWorkspace` | reviews |
| 121 | `ModelCard` | model |
| 122 | type-only `OpenModelCardDetail` (erased; ModelCardLink's sheet does not come from here) | - |
| 124-141 | `./cosmic` kit (FrameLine, TraceRow, TitleCursor, Ticker, LoadingPanel, useDecode, useScramble, useScrollEngine, kickScroll, ...) | shell |

Shell libs: `lib/catalog` (48-64), `data/ontology` (66-71), `lib/modelCardLayout.formatDay` (86),
`lib/motion` (94-104), `CountValue` (105), `lib/resume`, `lib/pulse` (106-107), `lib/modelScores`
(111-115), `lib/journal.postBySlug` (116), `data/frontier/registry.json` (118),
`lib/modelCardData.identityName` (123).

**The two React.lazy views (143-150):**
```ts
const BenchmarkGraphView = lazy(() => import("./components/lineage/BenchmarkGraphView"));
const ModelReleasesView = lazy(() => import("./components/launches/ModelReleasesView"));
```
Both are U0 stubs (52 and 51 lines; default exports; empty-state panel "Arriving in this build",
an `unibench:export` listener that answers "Nothing to export yet ..." in a `role="status"` line).
`src/lib/benchmarkGraph.ts` (37,983 B) and `src/lib/lineageLayout.ts` (21,219 B) exist at HEAD
(with `tests/benchmark-graph.test.ts`, `tests/lineage-layout.test.ts`) but nothing imports them
yet; `data/benchmarks/families.json` is not in the module graph either.

**Suspense treatment (2410-2428):** one `<Suspense>` wraps both, rendered only when
`view === "lineage" || view === "launches"`. Fallback:
`<p className="cs-loading" role="status"><span className="cs-spinner" aria-hidden="true" /> Loading {label}</p>`
(label from `views`, e.g. "Loading Benchmark graph"). `.cs-loading` is styled in
`src/cosmic/pages/shell.css:292-295` (mono, muted). `.cs-spinner::before` is an ASCII
`| / - \` loop, `steps(1,end)` 480 ms infinite (`src/cosmic/motion.css:179-197`), stopped under
both reduced paths (`cosmic/motion.css` ~213-272: `@media (prefers-reduced-motion)` and
`:root.motion-reduced`). The kit's `LoadingPanel` (`src/cosmic/EmptyPanel.tsx:49-58`, framed
"LOADING" panel) is **not** used by App's fallback; only `CosmicKitFixture` (2723) shows it.
Existing in-view precedents: `CapabilityMap.tsx:32,789-818` (lazy BenchmarkGalaxy inside
`VisualPanelBoundary`, `.galaxy-loading` fallback) and `ModelWorkspace.tsx:72-74` (lazy ScoreStage).

### 1.2 Views, order, groups (152-253)
- `type View` (152-170): 18 members = 17 rail views + `"model"` (Model Card, no rail entry).
- `views` (172-190): 17 `{id,label,icon}` rows, in this order: dashboard Overview, continuum Pulse
  studio, reviews Benchmark intelligence, frontier Frontier lab, launches Model releases, live
  Fetch & pricing, observatory Observatory, models Model scores, monitor Agent monitor, explore
  Benchmark catalog, lineage Benchmark graph, ontology Ontology, releases Report coverage,
  sources Sources, evidence Evidence, compare Comparison lab, journal Journal. This order feeds
  the `.view-tabs` strip (1774-1798) and `CommandPalette views`.
- `navigationGroups` (191-209): Discover [dashboard, continuum, frontier, launches, observatory,
  models] (6); Research [reviews, explore, lineage, compare, ontology, releases] (6); Operations
  [live, monitor, sources, evidence] (4); Learn [journal] (1) + an `<a>` "Frontier Pulse" link
  (1205-1215).
- `navigationOrder` (211) = groups flattened: **dashboard 01, continuum 02, frontier 03,
  launches 04, observatory 05, models 06, reviews 07, explore 08, lineage 09, compare 10,
  ontology 11, releases 12, live 13, monitor 14, sources 15, evidence 16, journal 17**. Used for
  the trace row `VIEW[NN]` (`railIndex`, 1132) and travel direction. (The comment at 354 still
  says "VIEW[09]::EXPLORE"; explore is 08 now.)
- `railPosition` / `travelDirection` (213-232): model sits at models+0.5; journal post open =
  forward, close = back; same view otherwise "none".
- `instrumentViews` (234-247, 12): dashboard, observatory, journal, reviews, live, continuum,
  frontier, models, monitor, model, lineage, launches. They get `model-shell` on `.app-shell` and
  `models-page` on `<main>`, drop `selected=` from the URL, and the status pill reads
  "Snapshot · Through <latest scoreSources.retrievedAt>" unless overridden.
- `groupOf` (248-251), `validViews` (253), `initialParams` (264), `csKit` dev fixture flag (267).
- `viewTitles` (277-350): [title, description] for all 18. lineage = "Benchmark graph" /
  "Every benchmark in the catalog, grouped by capability and family, ..."; launches =
  "Model releases" / "Every sourced model release since 2023, by provider, ...".
- `viewSources` (363-378, 14 entries; none for continuum, journal, monitor, model): the trace
  row's SOURCE file. **launches and lineage still point at `data/frontier/registry.json` and
  `data/raw/atlas.json`; the comment (357-362) says U16/U17 must switch them to
  `data/benchmarks/families.json` and `data/releases/ledger.json`.**

### 1.3 Routing and state
`App` (498-503): `/dashboard` path or a valid `view=` param -> `ProductApp`, else `SiteHome`
(Frontier Pulse via `ContinuumFrame`). `ProductApp` (505-2637) holds view/post/cardModel,
`frontierVisited`/`monitorVisited` (527-533; set in `go` 655-656 and popstate 954-955),
filters, selection, watchlist/comparison in localStorage. `go()` (648-694) pushes history, runs
`withViewTransition(requestPlace(...), travelDirection(...), {shared})`; `requestPlace`
(589-601) makes the latest request win. Popstate restore 939-965. URL sync 1007-1027.
`document.title` 966-978 (`<label> — UniBench`). Window events: `unibench:open-model-card`
(979-986), `unibench:open-destination` (991-998), `unibench:open-palette` (1053-1057),
`unibench:export` (dispatched by header actions), `unibench:motion` (lib/motion).
Keyboard (1058-1086): Cmd/Ctrl+K palette, `/` catalog search, `?` help, Esc.

### 1.4 placeKey and the per-place hooks (910-938)
```ts
const placeKey = `${view}:${post}:${view === "model" ? cardModel : ""}`;   // 915
useScrollReveal(mainElement, placeKey);        // 916  (mainElement = <main> via callback ref 1578)
useScrollEdgeFades(mainElement, placeKey);     // 917
useScrollProgress(progressLine, pageHeader, placeKey); // 918
useTraceRoom(pageHeader, placeKey);            // 919  (387-407, ResizeObserver, --trace-room)
useEffect(() => kickScroll(), [placeKey]);     // 922
```
Also keyed on placeKey: `.cs-nav-scan` (1239-1244), `TitleCursor` (1605), `Ticker` (2461-2468).
`useDecode(pageTitleRef, pageTitle, view)` and `useLongWordGuard` (927-928);
`useSlidingIndicator(railNavigationRef, ..., view)` (910-914); `useScrollEngine()` (547);
`useScramble(railRef)` (570). `data-enter`/`view-enter` effect (934-938) is dead styling kept
on purpose (comment 929-933).

### 1.5 Shell layout
`.app-shell design-v2 {model-shell|catalog-shell}` `data-workspace={view}` (1135-1138): skip
link, `.cs-strain`, `.scroll-progress` (not on a journal post), `nav.icon-rail` "Workspace
navigation" (1156-1234, buttons `aria-current="page"`, compare labelled "Comparison workspace"
with badge), `header.topbar` (1236-1352: menu toggle, breadcrumb `brand-crumb` group /
`brand-crumb-current`, "Frontier Pulse" link, status pill, **Reduce motion** toggle
`aria-pressed`, disabled when the system reduces, "Search everything" Cmd K), `aside.sidebar`
(1361-1576; becomes `role=dialog` "Workspace menu" on mobile; "All benchmarks" with a
hard-coded `527` count (1437) and "527 RECORDS" (1571) - note: records labelled "benchmarks"
is a truth-rule wording for U10), `<main id="main-content">` (1577-2455), Ticker, CompareTray,
CommandPalette, help/export `<dialog>` (2482-2617, export note hard-codes "Snapshot: September
6, 2026"), toast (2618-2634).

Page header (1583-1741): rendered for every view except journal and model (continuum keeps it
in the DOM but hidden): `FrameLine.page-kicker` (`group :: place :: status`), `h1.page-title
cs-display` (tabIndex -1, focus target after navigation), `.page-description`,
`TraceRow.page-trace` (`VIEW[NN]`, view id, optional SOURCE).

Status pill words (1090-1124): reviews "Version-scoped reviews · Source-linked"; continuum
"Connected story · Local workspace"; monitor "Local simulation · No executor"; live "Official
source paths · Local fetch"; frontier and launches "Registry updated · <registry.verifiedAt>";
lineage "Catalog snapshot · <atlas snapshot_date>"; other instrument views "Snapshot · Through
<latest score retrieval>"; catalog views "Snapshot · <atlas snapshot_date>".

### 1.6 Header actions per view (1621-1739)
| View | Actions (class) -> destination |
|---|---|
| reviews | `<a class="button" href="/dashboard?view=live&sourceKind=review">` "Review source checks" (full page load) |
| frontier | "Fetch official data" -> `go("live")` |
| live | "Explore releases" -> `go("frontier")` |
| dashboard, observatory | "Compare models" -> `go("models")`; "Plan a task" (`.button.primary`) -> `go("monitor")` |
| monitor | "Inspect model evidence" -> `go("models")` |
| models | "Benchmark atlas" -> `go("explore")` |
| lineage | "Benchmark catalog" -> `go("explore")`; "Export families (CSV)" -> `window.dispatchEvent(new CustomEvent("unibench:export",{detail:"lineage"}))` |
| launches | "Export ledger (CSV)" -> `unibench:export` detail `"launches"`; "API availability" -> `openDestination({view:"live", label:"Fetch & pricing", params:{liveTab:"availability"}})` |
| compare | "Add benchmarks" (`.button.primary`) -> `go("explore")` |
| explore, ontology, releases, sources, evidence, continuum (fallback branch) | "Export data" -> export modal; "Comparison lab" / "Compare N" -> `go("compare")` |
| journal, model | no page header |

### 1.7 Render sites (2282-2440)
continuum 2282-2288 (`ContinuumFrame embedded`); reviews 2289; live 2290; **frontier 2291-2298
and monitor 2335-2339 are kept mounted inside `<div hidden={view !== X}>` once visited**;
dashboard 2299-2307; observatory 2308-2323 (`.observatory-page` with KineticObservatory +
EvidenceStrata); journal 2324-2334; models 2340 (`key={modelsRevision}`); model 2341-2350
(`key={cardModel}`); ontology 2351-2353; releases 2354-2399; sources 2400-2408; evidence 2409;
lineage/launches lazy 2410-2428; compare 2429-2440; explore inline 1743-1773 (stats strip) and
1799-2281 (map, catalog table, inspector or aside); footer 2441-2454.

---

## 2. src/lib/motion.ts (880 lines)

Exports: `MotionSetting`, `systemReducesMotion` (40), `readMotionSetting` (43), `setMotionSetting`
(65), `prefersReducedMotion` (75), `reducedMotionQuery` (105), `useReducedMotion` (123),
`useMotionSetting` (132), `motionToken` (151), `motionMs` (164, 0 under reduced motion),
`REPLAY_STEP_MS = 700` (170), `TransitionDirection`, `withViewTransition` (196-237),
`useCountUp` (249-324), `Reveal`, `CHOREOGRAPHY` (346-381), `useScrollReveal` (432-692),
`useScrollProgress` (700-737), `useScrollEdgeFades` (750-802; `EDGE_SELECTOR` 739-740),
`useSlidingIndicator` (817-880).

**Reduced motion.** Two sources, either is enough: the OS query and the dashboard switch
(`localStorage["unibench-motion"]="reduced"`, mirrored as `<html data-motion="reduced">` before
first paint by `index.html` and as the class `:root.motion-reduced`, toggled at module load
59-63 and in `applyMotionSetting` 50-55). Event `unibench:motion`; storage sync across tabs.
CSS keys on the class, never on `[data-motion]` (comment 19-26).

**withViewTransition** (196-237): applies immediately without the API, under reduced motion, or
in a hidden tab; otherwise `startViewTransition(() => flushSync(update))`, `<html data-vt>` =
direction for its duration, optional shared element takes `view-transition-name: page-title`.
Note for lazy views: the new snapshot is captured right after `flushSync`, so a lazy view not yet
loaded is captured as its Suspense fallback and the real content appears after the transition.

**CHOREOGRAPHY** (346-381): 9 rows, 89 selectors, first match wins: `.cs-dither` -> dither (1);
lift (11: `.ov-kpis > *`, `.stats-strip > *`, `.fl-evidence-totals > *`, `.live-metrics > *`,
`.evidence-metrics > *`, `.rv-inventory > *`, `.comparison-summary > *`, `.jr-points`,
`.jr-note`, `.jr-callout`, `.mc-figures > *`); wipe (14 headings); left (6) / right (5) paired
columns; zoom (4: `.obs-instrument, .comparison-empty, .mc-coverage, .mc-family`); fade (6
figures); cascade (14 collections); rise (28, including `.panel`, `.timeline-v2`,
`.mission-command`, `.mission-flight`, `.live-intro`, `.rv-intro`, `.jr-*`, `.mc-*`). Keyframes in
`src/motion.css` (pending rules 23-47 under `@media screen`, arrivals 49-90, grow rules keyed on
`.reveal-in:not([data-grown])` from 236) and `src/cosmic/motion.css` (dither).

`SKIP = ".frontier-lab, .continuum-host"` (383): views that run their own reveals.
`STILL = 'input[type="range"], [role="slider"]'` (385): such blocks only fade.

**keptViews** (398) `Map<Element, boolean>`: App's `<div hidden>` wrappers (frontier, monitor).
A view root is recorded once the reader has been on it and left (value true while hidden); a
revisit shows it at rest and `finish()`es its entrance animations before the first painted frame
(583-584). `hiddenViewOf` (405-414) = outermost hidden ancestor below main; `inKeptView`
(417-421).

**useScrollReveal(root, key)** (432-692), a `useLayoutEffect` on `[root, key]`:
1. Prune `keptViews`; collect kept views now shown (`onPlace`) and revisits (436-448).
2. One pass of `root.querySelectorAll(selector)` per CHOREOGRAPHY row, skipping seen, `SKIP`
   descendants and kept views (449-458).
3. `leave()` (468-475) records hidden views on cleanup. Under reduced motion or without
   IntersectionObserver it returns `leave` here: nothing is marked (476-477).
4. Drops "fade" figures nested in another target (482-492), sets `data-reveal` (STILL -> fade),
   sorts in document order.
5. Reads every box first (515), then: off-screen above 0x0 skipped; `top > 0.92*innerHeight` ->
   `.reveal-pending` + observed; on-screen and not a direct child of `<main>` -> `play()` with
   delay `90 + min(n,10)*55` ms (direct children of main arrive with the view transition).
6. IntersectionObserver (`rootMargin 0 0 -8% 0`) plays pending blocks, batch delay
   `min(batch,8)*70` ms. `play` sets `--reveal-delay`, swaps pending -> `.reveal-in`, and after
   `delay + 1200` ms sets `data-grown`.
7. Focus safety (540-656): focusin releases pending ancestors (`data-revealed="focus"`,
   `data-grown`), finishes fading entrances on the path; pointer presses defer the release until
   after the click; an open dialog bounds the release.
8. Cleanup (657-690): disconnects, runs `leave()`, keeps arrived state for blocks in a view just
   left (`animation-name: none`, `data-grown`), strips everything else.

**The lazy-views gap:** the effect runs once when the place commits. Any block that mounts later
(a React.lazy view resolving after its Suspense fallback, a late data load) is never queried, so
it gets no `data-reveal`, never waits and never arrives. It is never hidden either (blocks are
hidden only after JS marks them), so content is safe, but specs that expect an arrival fail
(section 6.3). PIN-LAZY must make useScrollReveal pick up blocks that mount after commit for the
same key (for example a MutationObserver on root, or a re-run when Suspense resolves) without
re-choreographing kept views.

---

## 3. vite.config.ts (63 lines) and the build

- `VITE_BUILD_DATE` defaults to today UTC (7). Dev proxy `/api` -> `127.0.0.1:${ATLAS_BACKEND_PORT||4318}`
  (11, 20-22). Watch ignores artifacts, test-results, playwright-report, research, data/**/raw,
  .cache (18).
- `build.manifest: true` (28; check-budgets needs it), `chunkSizeWarningLimit: 800` (25).
- `rollupOptions.output.onlyExplicitManualChunks: true` (35; Vite 6.4.3, Rollup 4.63.1): only
  modules whose id matches go into a named chunk; their dependencies are chunked normally (comment
  31-34: otherwise a lazy view drags Vite's preload helper into its own chunk, which the entry
  then imports on every view).
- `manualChunks(id)` (36-59), first match wins: `/data/raw/atlas.json` catalog;
  `/data/scores/openai.json` scores-openai; `/data/scores/frontier.json` scores-frontier;
  `/data/releases/ledger.json` release-ledger; `/data/releases/ledger-index.json` release-index;
  `/data/benchmarks/families.json` families; `/data/availability/models.json`
  availability-detail; `/src/cosmic/forge/` cosmic-forge; `/src/cosmic/field/` cosmic-field;
  `/src/components/lineage/` or `/src/lib/lineageLayout.ts` lineage;
  `/src/components/launches/` launches; `/node_modules/three/` three; `/node_modules/` vendor.

HEAD build (7.3 s; warns "Generated an empty chunk: availability-detail"): `index.html` links
`vendor-*.css` (5,836 B, the Inter + Plex Mono @font-face rules) and `index-*.css` (739,354 B;
128.2 kB gz) and modulepreloads `_commonjsHelpers`, `vendor`, `catalog`, `scores-frontier`,
`scores-openai`. Other CSS emitted: `BenchmarkGalaxy-*.css` 17,481 B (lazy). `lineage` and
`launches` JS chunks are 1.05 / 1.02 kB raw and have **no CSS of their own**. Total CSS emitted
762,671 B. Forge worker `assets/worker-*.js` 517.8 kB raw is not measured by the budget script.

---

## 4. Which stylesheets load on which page (HEAD)

At HEAD **every page loads the same 745,190 bytes of CSS** (`vendor` 5,836 + `index` 739,354).
The only per-view addition is explore in galaxy mode (the default map mode, `CapabilityMap.tsx:701`):
+17,481 B `BenchmarkGalaxy-*.css`. lineage and launches add nothing.

Cascade order: `main.tsx` imports fonts (3-7), then **`App` (8) and so every component sheet
App pulls in**, then the global layers `styles.css` (9), `charts.css` (10), `readability.css` (18),
`design-v2.css` (20), `polish.css` (22), `midnight.css` (23), cosmic `tokens/base/primitives/motion`
(26-29), `motion.css` (32), then the 17 `cosmic/pages/*.css` (34-50). In the bundle, component
rules therefore come first (e.g. `.model-workspace{` at byte 139,254, `.jr-masthead` at 188,230)
and the global layers after them (`.skip-link` at 542,276, `.cs-loading` at 737,204), so a
global rule beats a component rule of equal specificity.

### 4.1 Attribution of the 745,190 B (each source sheet minified alone with esbuild, Vite's CSS
minifier; the 57 files sum to 745,193 B, 3 B from the build)

Shell, loaded whatever happens (220,389 B): fontsource inter 1,967 + plex 400 1,814 + plex 700
1,814; `styles.css` 40,959; `charts.css` 28,927; `readability.css` 28,350; `design-v2.css` 24,587;
`midnight.css` 23,255; `cosmic/primitives.css` 16,176; `cosmic/motion.css` 9,946; `polish.css`
9,695; `command-palette.css` 7,701; `compare-tray.css` 7,383; `cosmic/pages/shell.css` 5,965;
`motion.css` 5,243; `cosmic/tokens.css` 3,648; `cosmic/base.css` 1,577; `cosmic/pages/overview.css`
988; `cosmic/pages/journal.css` 215; `cosmic/pages/monitor.css` 179; the other 14
`cosmic/pages/*.css` minify to 0 (comment-only).
Eager because of `domainColor` (CompareTray + sidebar): `capability-map.css` 18,482 +
`visual-panel-boundary.css` 2,518. **Shell floor = 241,389 B.**

View-attributable (503,804 B):

| View (module) | Its own sheets (minified B) | Shared sheets |
|---|---|---|
| dashboard (Overview) | overview.css 31,979 | journal.css 53,419 (with journal, via JournalCover); evidence.css 8,802; model-card-link.css 829; company-mark.css 503 |
| continuum (ContinuumFrame) | continuum.css 13,859 | evidence.css |
| reviews (ReviewWorkspace) | reviews.css 29,835 | - |
| live (LiveSources) | live.css 29,211 | evidence, model-card-link |
| frontier (FrontierLab) | frontier.css 35,770 | mc-diagrams.css 24,468 (with model), evidence, model-card-link, company-mark |
| observatory (Kinetic + Strata) | observatory.css 24,418; strata.css 13,751 | company-mark |
| journal (Journal) | none of its own | journal.css 53,419 (with dashboard), evidence, model-card-link, company-mark |
| monitor (AgentMonitor) | monitor.css 41,054 | evidence, model-card-link, company-mark |
| models (ModelWorkspace) | models.css 35,343; timeline.css 16,938; profiles.css 13,468 | evidence, model-card-link, company-mark |
| model (ModelCard) | modelcard.css 28,857; mc-results.css 17,488 | mc-diagrams.css (with frontier), evidence, model-card-link, company-mark |
| explore (Inspector) | inspector.css 14,804 | evidence |
| ontology/sources/evidence (ReferenceViews) | reference/reference.css 25,648 | evidence |
| releases (ReleaseMatrix) | release-matrix.css 22,121 | evidence |
| compare (ComparisonView) | comparison.css 21,239 | evidence |

`availability/availability.css` (6,768 B raw) is in no bundle: nothing imports AvailabilityPill
or AvailabilityTag yet.

### 4.2 Sizing the lazy-views pin

Budget: `initialCssBytes` <= 745,738 B. HEAD: 745,190 B. **Headroom 548 B**: any eager page
restyle adds to this number until the pin lands.

Saving on every page if only one view goes lazy (model; the others stay eager): models 65,749;
model 46,345; monitor 41,054; observatory 38,169; frontier 35,770; dashboard 31,979; reviews
29,835; live 29,211; ReferenceViews 25,648; releases 22,121; compare 21,239; explore/Inspector
14,804; continuum 13,859; **journal 0** (journal.css is also pulled by Overview through
JournalCover).

Scenario A, **measured** by building the scratch copy with 13 views lazy (all but dashboard and
continuum; CapabilityMap stays eager): every-page CSS **350,802 B** (model said 350,780),
budget headroom 394,936 B. Entry JS 449,698 -> **268,737 B gz**; initial JS 612,065 ->
**431,105 B gz**. What each lazy view then loads on its own visit (check-budgets `lazyCss`, by
chunk name): ModelWorkspace 65,747; ModelCard 46,344; AgentMonitor 41,054; FrontierLab 35,768;
ReviewWorkspace 29,835; LiveSources 29,211; ReferenceViews 25,648; **McDateline 24,468** (the
shared mc-diagrams.css, loaded by both FrontierLab and ModelCard); KineticObservatory 24,413;
ReleaseMatrix 22,121; ComparisonView 21,239; Inspector 14,802; EvidenceStrata 13,751;
BenchmarkGalaxy 17,481 (unchanged); Journal none. JS chunk gz: ModelCard 29,290; AgentMonitor
22,660; ModelWorkspace 20,100; KineticObservatory 17,974; Journal 15,785; FrontierLab 15,602;
ReviewWorkspace 13,114; LiveSources 12,383; ReferenceViews 7,661; ReleaseMatrix 6,849;
ComparisonView 6,710; EvidenceStrata 6,641; Inspector 6,470; shared McDateline 3,032,
releaseCoverage 3,072, liveSources 2,887, RankMark 1,570, ScaleTrack 726, UnitGlyph 707,
catalogScores 690. Scenario B (continuum lazy too): 336,921 B (model). Scenario C (every view
lazy): 241,389 B (model).

Chunk names: a lazy view without a manualChunks rule gets its file's basename (ModelWorkspace,
FrontierLab, ...); CSS shared by two lazy views lands in a shared chunk named after one module
(McDateline above), so `lazyCss` caps must name those chunks, or the pin gives views explicit
manualChunks names. Verified: a sheet imported by `BenchmarkGraphView` (e.g. moving
`import "../../cosmic/pages/lineage.css"` from main.tsx into it) or one living in
`src/components/launches/` lands in the `lineage` / `launches` chunk's `css` and is counted
under `Lazy CSS lineage/launches` (probe build `build-lazy2/`).

**Cascade risk when a component sheet goes lazy.** A lazy chunk's sheet is appended after the
entry CSS (in the build via Vite's preload `<link>`, in dev via injected `<style>`), so it now
sits after `styles.css`, `charts.css`, `readability.css`, `design-v2.css`, `polish.css`,
`midnight.css` and the cosmic layers, and wins ties it used to lose. Heuristic exposure (global
rules whose selectors name a class found only in that view's sheets): reviews 0, model 1,
live 1, frontier 1, monitor 4, observatory 11, models 54, releases 49, compare 57, reference 96,
explore/Inspector 104 (mostly styles.css, charts.css, readability.css). The entangled group is
exactly what `readability.spec` checks (ontology, releases, sources, evidence, compare: 12px
text, 14px controls). Every lazy view needs a before/after computed-style or screenshot A/B, or
the entangled ones stay eager.

---

## 5. scripts/check-budgets.mjs (258 lines)

Usage (7-9): `node scripts/check-budgets.mjs [--dist <dir>] [--measure]`; default `dist/`.
Sizes: JS gzip level 9 of the emitted file; CSS raw bytes (`statSync`).

`BASELINE` (28-35, measured at 71f1918, never moves): entryGz 415,572; initialGz 577,807;
cssBytes 695,425; initialCssBytes 677,944.

`BUDGET` (38-70):
| Key | Limit | HEAD value |
|---|---|---|
| `entryGz` | baseline + 40 kB = 455,572 (455.6 kB) | 449,698 |
| `initialGz` | baseline + 60 kB = 637,807 (637.8 kB) | 612,065 |
| `chunks` (gz) | lineage 70 kB, launches 60 kB, cosmic-field 14 kB, cosmic-forge 120 kB | 586, 570, 8,774, 3,206 |
| `data` (raw on disk) | ledger.json 400 kB, ledger-index.json 40, families.json 180, record-families.json 25, availability/status.json 60, availability/models.json 300 | 384.8, 35.6, **178.8**, 21.7, 45.9, 240.5 kB |
| `cosmicCssLines` | 2,400 lines in `src/cosmic/**/*.css` | 1,735 |
| `initialCssBytes` | `Math.round(677,944 * 1.1)` = 745,738 (745.7 kB) | **745,190** |
| `lazyCss` (raw) | lineage 20 kB, launches 20 kB | both "skipped: no sheet of its own" |
Plus: Plex Mono woff2 weights must be exactly {400, 700}; no `Math.random(` (comments
stripped) in `src/cosmic/**` or `src/lib/lineageLayout.ts`; total emitted CSS printed for
information (762,671).

`measure(dir)` (88-148), from `<dir>/.vite/manifest.json`:
- entry = first manifest record with `isEntry` (src/main.tsx).
- `seen` = the entry plus everything reachable through `imports` (static only; `dynamicImports`
  never followed).
- `initialGz` = sum of gz sizes of `.js` files in `seen`; `entryGz` = the entry file alone.
- `chunks[name]` = sum of gz of every manifest record with a `name` whose file is `.js` (records
  without a name, such as CSS-only `_lineage-*.css` keys, are skipped).
- `initialCss` = union of the `css` arrays of every record in `seen`; **`initialCssBytes`** =
  their raw sizes.
- **`lazyCss[name]`** = for every named record, the raw size of each file in its `css` array that
  is not in `initialCss`. A sheet already counted on every page is never counted again. (The
  guard `!initialCss.has(chunk.file)` compares a JS filename with CSS names and is always true.)
- Missing chunk/data/lazyCss names print "skipped" and pass.
Exit 1 if any row fails. `--measure` prints the raw JSON (chunks, lazyCss for every name).

---

## 6. Test infrastructure

### 6.1 playwright.config.ts (30 lines)
testDir `./tests/e2e`; `fullyParallel`; timeout 30 s; expect 7 s; retries 0; workers 3 (CI 2);
reporters list + html (writes `playwright-report/` in the cwd); `baseURL =
ATLAS_TEST_BASE_URL || http://127.0.0.1:4317`; viewport 1440x1000; trace retain-on-failure;
screenshot only-on-failure; `webServer: npm run dev` (scripts/dev.mjs: backend on 4318 + Vite on
4317) at the **hard-coded** url `127.0.0.1:4317`, `reuseExistingServer` outside CI, 30 s. So a
clean copy run with its own ports still makes Playwright probe 4317, and starts `npm run dev`
(binding 4317/4318) if nothing answers there. Tests run against the **dev server**, where a lazy
view is transformed on first request (slower first visit) and its CSS is injected as `<style>`.
Vitest: `vitest.config.ts` includes `tests/**/*.test.ts` only.

### 6.2 tests/e2e/helpers/audit.ts (1,627 lines; read-only for units, never weaken)
An in-page library (`auditLib`, 110-1286) serialised with `toString()` and installed once per
document as `window.__unibenchAudit`. Exports:
- `toSrgb` (1303): any CSS colour -> sRGB through a 1x1 canvas.
- `amberScan(page, root, {allow})` (1320): the cursor scan. Every element and its ::before/::after:
  colour, background and gradient stops, borders, outline, decoration, SVG fill/stroke/stop, box
  shadow. Near-cursor = within ΔE 12 (OKLab x100) of `--accent`/`--accent-dark` (both resolve to
  `--lock`, the cream cursor) and within 30° hue, chroma >= 0.05. Passes only on a state
  (`:focus-visible`, `[aria-current]`, `[aria-pressed=true]`, `[aria-selected=true]`,
  `.is-selected`, `.selected-row`, `.button.primary`, `.fl-primary`, `.live-primary`,
  `input:checked`, `[data-cursor]`; list at 225-238) or an `allow` selector. Text-clipped
  display ink is skipped.
- `chromeOnDataScan` (1345): ember family (--ember, --flare, --gold, --ember-text) on
  `[data-series]`, `[data-ink]`, `.ev-mark`, `[data-state]`, `.cs-availability`,
  `.cs-unavailable`; only marks inside `[data-single-series]` are exempt.
- `cursorShape` (1365): a state shown by colour alone fails; needs an outline/ring >= 2px, an
  edge/bar >= 2px, bracket arms, underline >= 2px, inverted fill or a `[data-cursor]` reticle.
- `weightAudit` (1377): Plex Mono only at 400 or 700.
- `amberPixels` (1389): near-cursor pixels in an element screenshot.
- `contrastOf(page, sel, {part})` (1416): text/fill/stroke/border/background against what is
  really painted behind (alpha and opacity composited); "background" waits transitions and
  finite animations out (3 s) and lifts endless ones for one read.
- `overlaps` (1441): mark∩text and text∩text rectangles (I-8) with halo/markGrow/sameControl/ground.
- `textFloor(page, root, {min=12})` (1462, impl 1008-1046): rendered size incl. SVG CTM and
  transforms; `[data-glyph-art][aria-hidden="true"]` exempt.
- `targets(page, root, {exempt, min=24})` (1476, impl 1068-1102): interactive elements under
  24x24; inline links inside a sentence exempt.
- `focusAudit(page, {tabs})` (1494): per Tab, effective opacity (product up the tree), outline,
  box shadow, `ring`, and `belowTopBar` (relative to `.topbar`).
- `reducedMotionPass(page, run, {probes})` (1543): runs `run` under the OS query (emulated) and
  then the switch (localStorage + `data-motion` + `.motion-reduced` + `unibench:motion`); at each
  checkpoint (`reducedCheck`, 1156-1204): no running animation anywhere in the document, every
  `[data-reveal], .reveal-in, .reveal-pending` at opacity 1, probes unchanged over three frames
  (screenshot probes unmasked), `closed` elements closed a frame later, no
  `dialog[open][data-leaving]`. Note: a running `.cs-spinner` would fail this only if motion were
  not reduced; it is stopped under both paths.
- `sampleFrames` (1599): samples a function every frame; finite `[data-ambient]` decoration in its
  14 s arrival window is hidden while sampling.

### 6.3 The smoke set (131 tests in 5 files; 131/131 passed on a clean copy at HEAD)
- **shell-navigation.spec.ts** (162 lines, 37 tests). `destinations` (3-19) lists **15** views
  (not lineage, launches). Per view, desktop rail (34-50) and mobile drawer at 390x844 (52-71):
  click target > 32 wide and >= 36 tall, `data-workspace` set, `aria-current="page"`,
  `.page-title` in viewport (continuum: header hidden, `.continuum-frame` top at y=62 and bottom
  at the viewport bottom), no horizontal page overflow. Mobile menu focus trap/Escape/restore at
  768 (74-90). "switching workspace returns to the start" (92-103): opens models, scrolls the
  footer into view and asserts **`scrollY > 100` once, without retry** (95): racy if
  ModelWorkspace becomes lazy and has not loaded. Dark shell on reviews at 375 (108-117).
  Compare tray inside the workspace at 1440 and 375 (119-144). Palette search reaches B0125 from
  models and explore (147-162).
- **page-header.spec.ts** (148 lines, 26 tests): 13 views (dashboard, reviews, frontier, live,
  observatory, models, monitor, explore, ontology, releases, sources, evidence, compare; not
  lineage/launches/journal/model/continuum) x widths 768 and 1440; per-test timeout floor 90 s;
  waits for the title and the first header action, `document.fonts.ready`, then polls 15 s that
  the title block is within 24px of its content height, no action overlaps title/description,
  no header overflow.
- **readability.spec.ts** (295 lines, 17 tests): `auditType` = visible text < 12px and labelled
  controls < 14px, body >= 14px, h1 >= 28/36px, no page overflow. Explore at 320/375/768/1440/1920
  waiting for `[data-testid=galaxy-scene][data-count="527"]`; ontology/releases/sources/evidence
  at 375 and 1440 (waits only for the h1, which App renders before any lazy view: would audit a
  fallback); compare with 3 selections (waits for 4 header cells); SVG map labels >= 12px at 375
  plus internal table scroll; reduced motion + `/` search; models 3D stage at 5 widths; models
  bars/All models/Every score at 375 and 1440.
- **audit-helpers.spec.ts** (967 lines, 25 tests): plants a regression and a clean case for every
  helper on `about:blank` fixtures (amber scan, pixels, overlaps, text floor, targets, contrast
  incl. settled background marks, focus audit, sampleFrames, reducedMotionPass, cosmic 1-8, glyph
  art, ambient window). App-independent.
- **cosmic-foundation.spec.ts** (270 lines, 26 tests): stored light theme ignored, no theme
  button, body `rgb(14, 8, 4)` (36-58); source read: no `data-theme="light"` in
  `src/design-v2.css` or `src/App.tsx`, main.tsx imports Plex Mono 400 and 700 and not 500
  (60-69); for 18 views (all 17 + `model&model=gpt-5-6-sol`): warm black ground, the three faces
  loaded within 8 s, zero radius on visible `.panel, .button, input, select, textarea` (71-106;
  read right after `.app-shell` is visible, so a lazy view still loading is checked vacuously);
  lineage/launches registered: h1, crumbs, title, **the stub's h2 "Arriving in this build"**, the
  Discover and Research rail orders (108-161; U16/U17 must update this when the stubs go);
  header actions of the new views: `unibench:export` details "lineage"/"launches", the stub's
  "Nothing to export yet" status, "Benchmark catalog" -> explore, "API availability" -> live
  (163-207); unknown view falls back to Frontier Pulse (209-214); nothing running on Overview
  after 1 s under both reduced paths (216-246); focus ring `0 0 0 2px #0e0804, 0 0 0 4px
  #ffd08a` (248-270).

### 6.4 Other specs that pin useScrollReveal (run them with the pin)
- `motion.spec.ts`: dashboard has `.reveal-pending[data-reveal]` blocks and > 2 kinds (8-45);
  **models: `.timeline-v2` has `data-reveal="fade"` and `.reveal-pending` on load (47-76)**;
  reduced motion: no `[data-reveal]`/`.reveal-pending` on dashboard, evidence, reviews, journal
  (78-91).
- `reveal-revisit.spec.ts`: monitor's `.mission-command`/`.mission-flight` arrive on a first visit
  (deep link and from the rail) and rest on revisits (203-327); kept views' own entrances rest
  (328-398); Overview remounts and its `.ov-kpi` arrives with `data-reveal="dither"` (399-435);
  reduced-motion variants (437-530).
- Also: `monitor-upgrade.spec.ts:455-456`, `timeline-upgrade.spec.ts:3380-3419`,
  `report-coverage-upgrade.spec.ts` (583-1109, `data-grown` on the panel),
  `compare-lab-upgrade.spec.ts` (140, 896, 968, 2147), `live-upgrade.spec.ts:957-968`,
  `model-card.spec.ts:950-951`.
With the current one-shot `useScrollReveal`, making models, monitor, compare, releases, live or
model lazy would leave their blocks unregistered and fail these specs; that is why the pin
couples React.lazy with late-mount choreography.
