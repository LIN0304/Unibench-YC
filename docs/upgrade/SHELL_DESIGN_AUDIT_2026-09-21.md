# Navigation and shell design audit — 21 September 2026

## Scope and design decisions

This pass covers the application shell in `src/App.tsx` and `src/design-v2.css`. Homepage rendering, individual workspace tools, benchmark content and backend behavior have separate owners and verification reports.

The shell now uses the journal's olive-black, warm paper and lime palette. Navigation is organized into Discover, Research and Operations; labels remain visible on desktop, with a complete menu on smaller screens. Help stays available at the bottom while the navigation list scrolls independently. All 13 destinations remain available.

The main toolbar has one workspace breadcrumb, a journal return, theme control and catalog search. View-specific actions remain available on mobile. Secondary labels are at least 12px; action controls retain a 14px label. The main title and descriptive text share a consistent scale.

Redundant horizontal workspace tabs were removed from the presentation. Catalog-wide totals are shown in the catalog, rather than above unrelated reference pages. The comparison workspace now offers **Add benchmarks**, which returns to the catalog, instead of a button that merely reselected the current comparison view.

## Issues found through Computer Use and corrected

- Changing workspaces retained the previous page's deep scroll position, hiding the new heading and controls. Explicit view navigation now returns to the top and preserves within-view state.
- General header styling overrode the embedded journal's hidden parent header, pushing its frame down and clipping the masthead. A scoped Continuum rule restores a frame from the 62px toolbar to the bottom of the viewport.
- The catalog displayed the same 13 destinations in both a sidebar and a horizontal strip. The grouped navigation/menu now supplies this function once.
- The comparison tray retained an old centering transform while newer CSS also positioned both horizontal edges. Its left content could fall offscreen. It now uses explicit insets without the old transform, and restores readable foreground color.
- The observatory search showed the browser's native clear icon beside its labelled custom clear button. The native decoration is suppressed only for that specific search.
- Small-screen styling hid the journal return at 320–375px. The labelled home icon remains available.
- The drawer's close control was only 34px high. It is now 40px, and the drawer traps focus, closes with Escape, restores its trigger and releases body scrolling.

## Computer Use observations

A separate temporary browser tab was used; the user's original tab was not navigated. At 1600×900, every desktop destination was clicked and the resulting screen was visually inspected: Continuum studio, Frontier lab, Observatory, Model scores, Benchmark intelligence, Benchmark catalog, Comparison lab, Ontology, Report coverage, Fetch & pricing, Agent monitor, Sources and Evidence.

Help was opened and dismissed, and the light theme was visually inspected before restoring dark mode. After the next production build, the corrected Continuum viewport, removed duplicate catalog navigation and **Add benchmarks** route were inspected again. The comparison tray regression was discovered during this later visual pass with a populated comparison.

These observations establish shell navigation and visible layout behavior. They do not claim that every possible internal workspace state was manually exercised in this bounded shell pass.

## Tests actually completed

- `npm run typecheck`: passed after shell changes.
- `shell-navigation.spec.ts`: 29 tests passed in 12.0 seconds against production build `index-CHo34wS3.js`. Includes all 13 routes on desktop and mobile, pre-click visibility and hit testing, menu focus/Escape behavior, light theme, scroll reset, preserved model state and embedded journal dimensions.
- Existing `models.spec.ts` mobile navigation case: passed in 2.5 seconds after adapting the return route to the visible drawer. The original route, selected model controls and drawer-close assertions remain intact.
- Two further comparison-tray regressions were added at 1440px and 375px after the Computer Use finding. Their final results are recorded in the overall redesign validation run.

Test logs: `/tmp/unibench-shell-final.log` and `/tmp/unibench-mobile-shell-adaptation.log`.
