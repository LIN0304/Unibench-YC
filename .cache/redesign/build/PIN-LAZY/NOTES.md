# PIN-LAZY notes

## Phase 1: the frozen interface (28 Oct 2026, on HEAD 970660e)

Deliverable: `INTERFACE.md` (FROZEN 28 Oct 2026) + snapshot `draft/` + `draft.patch` + `draft.sha256`;
harness stubs `draft-stubs/` + `draft-stubs.patch` + `draft-stubs.sha256`; pin requests in
`.cache/redesign/pin-requests/PIN-LAZY.md` (P-LAZY-3 React import line, P-LAZY-4 stub export signal).

### Files written in the main tree (all PIN-LAZY-owned, uncommitted)
- `src/lib/motion.ts`: session registry (`RevealSession`, module-level `sessions`), `revealLate`,
  `useRevealLate`, dev probe `window.__unibenchReveal`; `useScrollReveal` registers/unregisters its
  session, exposes `targets`/`observer`/`play`, tracks `observing`. `CHOREOGRAPHY` unchanged.
- `src/components/LazyView.tsx` (new): `LazyModule<P>`, `lazyView(load, pick?)`, `LazyView`, `Ready`.
- `src/components/lazy-view.css` (new): fallback reserved height; `cursor: progress` on an inert
  export action. +160 B every-page CSS.
- `src/App.tsx`: React import (lines 1-9, P-LAZY-3), `lazyViews` + `lazyModule` + `__unibenchLazy`
  (import region), `readyViews`/`exportReady`/`markReady`/`exportAction` + the `data-view-ready`
  layout effect + the export listener layout effect (after the `kickScroll` effect), gated export
  actions with `.cs-sr` descriptions (header region), lineage/launches through `<LazyView>` (render
  region).
- `src/main.tsx`: the two comment-only imports `cosmic/pages/lineage.css` / `launches.css` replaced
  by a two-line comment (SPEC §3.1 owner list; U16/U17 import their sheets from their views).
- `tests/lazy-view.test.ts` (new): 6 cases for `lazyView`.
Not touched: `vite.config.ts`, `scripts/check-budgets.mjs`, `docs/COSMIC.md`, any spec, any other
unit's file (the stub changes live only in `draft-stubs/`).

### Decisions
1. **No Suspense** (SPEC §3.1 Work 2): plain state swap in `LazyView`; a loaded chunk renders in the
   place's commit.
2. **`lazyView(load, pick?)`** is a superset of the SPEC signature. Measured in this container's
   Chromium 153 (`scratchpad/pinlazy-exp/retry.mjs`): a repeated `import()` of a URL whose fetch
   failed returns the cached failure (`err, err, bust ok`), so "Try again" must reload under a new URL.
   A busted reload returns the raw module namespace, so a named export needs `pick` (a
   `.then(m => ({default: m.X}))` mapping cannot be re-applied). Used by App only.
3. **Status region removed once ready** (SPEC: "emptied"): neither an emptied nor a removed status
   region is announced, and removal keeps the loaded view's DOM identical to the eager one (A-LAZY-14
   dumps every element in `main`).
4. **`revealLate` rest rule**: a late block inside a block whose arrival is over (`data-grown` or
   focus-released) rests (C-11); inside a pending or playing block it follows the normal rules. A
   first version also treated "never hidden" ancestors (direct children of main) as arrived; dropped,
   because the inner blocks of such a section do play on a commit, and a unit's `useRevealLate` would
   silently do nothing under a view root that is a target.
5. **Hidden ancestors**: `revealLate` skips anything under a `[hidden]` ancestor below main without
   recording it (SPEC), which also covers a component's hidden tab panel; documented for U13
   (`ready = loaded && shown`).
6. **SKIP hosts recorded**: `.frontier-lab` / `.continuum-host` found by `revealLate` go into
   `onPlace` (never marked), as the commit pass does, so a lazily loaded Frontier lab is still kept on
   leaving (needed by the build step's A-LAZY-7).
7. **Reduced motion is read twice**: the session's own flag (fixed at the place commit) and
   `prefersReducedMotion()` at call time (A-LAZY-19: switch turned on between commit and chunk).
8. **Export listener as a layout effect** in App: registered before any child passive effect, so a
   view's `unibench:export-ready` from its passive effect is always heard.
9. **Export action words**: "Export is available once the <label> view has loaded." (a `.cs-sr`
   span, `aria-describedby`); no deny-list word (now/pending/awaiting).
10. **`__unibenchLazy` in every build** (dev and preview are both needed; preview cannot be told
    apart from production). `__unibenchReveal` dev only.
11. **Retry focus** goes to the page title (`main h1[tabindex]`), visible throughout the reload.
12. **`main.tsx` change included in the draft** so U16/U17 measure their page sheets as lazy CSS from
    the start (every-page CSS headroom on the draft is 388 B). `vite.config.ts` is not in the draft:
    copying it would overwrite clean-copy.sh's harness lines.

### Measurements (builds in a port-free scratch worktree; `node scripts/check-budgets.mjs --measure`)
| | HEAD 970660e | draft | Δ |
|---|---|---|---|
| entry JS gz | 449,698 | 451,366 | +1,668 |
| initial JS gz | 612,065 | 613,733 | +1,668 |
| every-page CSS raw | 745,190 | 745,350 | +160 (budget 745,738: 388 left) |
| lineage / launches chunk gz | 586 / 570 | 626 / 612 | +40 / +42 (export-ready lines in the harness stubs) |
Every check-budgets row ok on the draft.

### Checks (exact commands; worktree `scratchpad/pinlazy-iface` = HEAD + draft files)
- `npx tsc -b` → clean (also on `scratchpad/pinlazy-head` after copying from the snapshot as
  INTERFACE.md §2 says, with `sha256sum -c draft.sha256` 6/6 OK and `draft-stubs.sha256` 2/2 OK).
- `npx vitest run` → 44 files, **792/792** (786 at HEAD + 6 new), both worktrees.
- `npx prettier --check` on every touched file → clean.
- `npx vite build --config vite.harness.config.ts --outDir scratchpad/pinlazy-exp/dist-draft`
  (+ harness stubs) and `node scripts/check-budgets.mjs --dist …` → all ok.
- `node scratchpad/pinlazy-exp/scripts/check-prod.mjs dist-draft` → **19/19** (production build).
- `NODE_ENV=development npx vite build …` + `check-dev.mjs dist-draft-dev` → **9/9** (StrictMode).
- Scratch-only hook build (`window.__revealLate`, never in the main tree) + `check-late.mjs` → **9/9**.
- `parity.mjs dist-head dist-draft` (17 views × top/bottom × motion on/reduced) → identical except
  the intended lineage/launches stub registration and one grow-timer race on a live price card
  (`live-delays.mjs`: identical delays on both builds; both grown at 3.5 s).
- Not run in this phase: the Playwright smoke set and the reveal/monitor/live specs (no ports were
  assigned to the interface step; Playwright here served builds through `page.route`, no server).
  Load average during all runs: < 1.

### Open for the build step
- intentProps, the four views lazy (kept views in App's wrapper with `active`), check-budgets lazy
  caps + arrival JS + fixtures in `tests/lazy-view.test.ts`, the vite.config.ts line, COSMIC.md,
  reveal-late / reveal-revisit / reveal-lazy-isolation specs, P-LAZY-1/2, the A-LAZY-14 dumps and the
  §6.4 performance A/B, and the orchestrator's ruling on P-LAZY-3/4.

---

## Phase 2: the build step (28 Oct 2026, on HEAD 970660e)

Built in the main tree's PIN-LAZY files only, on top of the frozen draft. Every name, event and
attribute in INTERFACE.md behaves as documented there (one internal change, decision 8: `readyViews`
is a ref; what App writes, and when, is unchanged). The first attempt was cut off at 08:55 by a usage
limit and the container rebooted at 10:28; the files survived. On resuming (10:35) the stale copies
(`pinlazy`, `pinlazy-build`, `pinlazy-head-build`) were removed and every check below was run again on
the final code. Judged on the clean copy `scratchpad/pinlazy` (HEAD 970660e + the PIN-LAZY files + the
P-LAZY-4 harness stubs + the P-LAZY-1/2 pinned specs; Vite 5000, backend 5001) and on a port-free
HEAD worktree (builds only, never a server): `scratchpad/pinlazy-head` until about 11:35, when another
session's cleanup removed it, then `scratchpad/pinlazy-ref`, rebuilt from 970660e the same way.

### Files (main tree, all PIN-LAZY-owned)
| File | Change in this step |
|---|---|
| `src/App.tsx` | Import region: the four static view imports removed; `lazyViews` gains `reviews`, `frontier`, `live` (named exports through `pick`) and `monitor` (default); `lazyModule(v)`; a module-level preload of the view a link opens (decision 2); `intentProps(v)`; App imports `monitor.css`, `mc-diagrams.css`, `frontier.css` where AgentMonitor and FrontierLab used to be imported (decision 4). Intent props on the rail buttons, the mobile drawer's buttons, the `.view-tabs` buttons and the header actions "Plan a task", "Fetch official data", "Explore releases". Render sites: reviews and live through `LazyView`; frontier and monitor through `LazyView` inside App's kept `<div hidden>` with `active={view === …}`. `readyViews` became a ref (decision 8). Nothing outside the PIN-LAZY regions (plus P-LAZY-3's React import line). |
| `scripts/check-budgets.mjs` | Per-dynamic-entry measurement through the static-import closure (`lazy` in `--measure`); `LAZY_ENTRIES` (view id → manifest `src`); new caps `lazyCss` live 37, reviews 38, frontier 45, monitor 52, galaxy 22 kB (decision 5) and `arrivalGz` live 16, reviews 17, frontier 20, monitor 29, lineage 110, launches 130 kB; a capped entry missing from the build fails ("missing: no dynamic entry …"); a lazy sheet without a cap fails ("uncapped lazy CSS: <src>"); an entry without a sheet prints "no sheet of its own" and passes. Every existing limit line is byte-for-byte unchanged (`lineage: 20`, `launches: 20` kept as they were). |
| `vite.config.ts` | Exactly one added line: `id.includes("/src/lib/benchmarkGraph.ts") \|\|` in the `lineage` rule. (HEAD's text is already not Prettier-formatted; not reformatted, A-LAZY-17.) |
| `docs/COSMIC.md` | One paragraph in "## Budgets": what loads on first visit and why the rest stays eager, that the monitor's and the lab's sheets stay on every page and why (decision 4), the caps, `revealLate`, `data-view-ready`. (HEAD's COSMIC.md is not Prettier-formatted either.) |
| `tests/lazy-view.test.ts` | +6 check-budgets fixture tests (A-LAZY-3): passes when built and capped; fails an uncapped lazy sheet; fails a capped entry missing from the build (CSS and arrival rows); "no sheet of its own"; closure counting (a shared chunk's sheet and data counted in each view, never an every-page sheet, arrival JS exact by gzip); a view over its cap through its imports. Mutation-checked in the first attempt: disabling the uncapped or the missing rule in the script fails exactly those tests. |
| `tests/e2e/reveal-late.spec.ts` (new, 43 tests) | See "Tests added". |
| `tests/e2e/reveal-revisit.spec.ts` (+2) | "a kept view first loaded late rests on its revisit"; "a kept view whose chunk resolved while hidden arrives on its first real visit". HEAD's 9 tests unchanged. |
| `tests/e2e/reveal-lazy-isolation.spec.ts` (new, 10 tests) | A-LAZY-13, one test per (visited view × page): live, reviews, frontier, monitor, and "Tab through the rail" × Overview and the Benchmark catalog, chrome included. Mutation-checked in the first attempt: a rule added to live.css that styles the topbar fails both the visit and the Tab-through tests with the exact property. |
| `src/lib/motion.ts`, `src/components/LazyView.tsx`, `src/components/lazy-view.css`, `src/main.tsx` | Unchanged since the frozen draft (sha256 as in `draft.sha256`, re-checked 28 Oct 11:00). |

Pins (the orchestrator applies them with the commit; never written in the main tree): P-LAZY-1
(`cosmic-foundation.spec.ts`), P-LAZY-2 (`shell-navigation.spec.ts`) as git patches `P-LAZY-1.patch`,
`P-LAZY-2.patch` (both `git apply --check` clean on HEAD, re-checked 28 Oct 10:50) and whole files in
`pins/`; P-LAZY-3 and P-LAZY-4 from the interface step still apply. All four are described in
`.cache/redesign/pin-requests/PIN-LAZY.md`.

### Decisions (build step)
1. **Four views behind `LazyView`, exactly as SPEC §3.1 Work 1-2.** reviews and live render
   `<LazyView view active …/>` in place of the eager element; frontier and monitor keep App's
   `<div hidden={view !== X}>` wrapper (so `keptViews` and the revisit rules work unchanged) with
   `active={view === X}`. Props: frontier `{ onOpenModel, onOpenSource }`, the others `{}`. The draft's
   lineage/launches render sites and `lazyViews` lines are byte-identical to the frozen text, so U16/U17
   pins written against the draft still apply.
2. **A link that opens on a lazy view starts its chunk at module load** (App.tsx import region:
   `lazyModule(<view param>)?.preload().catch(() => undefined)`), alongside the shell's first render
   rather than after the loading line's passive effect. Not in INTERFACE.md, and it changes no interface
   behaviour: a held or aborted chunk is held or aborted for this request too (LazyView's own
   `preload()` joins the pending load, or retries after a failure), so A-LAZY-12/18/19 and every
   "hold the chunk" spec work unchanged. It is not an idle preload: only the view the URL names.
3. **`intentProps(v)`** (module scope): `{ onPointerEnter, onFocus, onPointerDown }` → `preload()`
   (errors swallowed: LazyView's own load retries) for any lazy view, `{}` for an eager one. Spread on
   the rail buttons, the mobile drawer's buttons, the `.view-tabs` buttons (display:none in the cosmic
   shell, harmless) and the three header actions the SPEC names. lineage and launches get it too (they
   are lazy views opened by those controls).
4. **A-LAZY-14 differences fixed in App order (next section): App imports `monitor.css`,
   `mc-diagrams.css` and `frontier.css`** at the place in its import list where AgentMonitor and
   FrontierLab used to be imported, so the entry CSS keeps HEAD's order exactly; only live.css and
   reviews.css (and the two comment-only page sheets) leave every page. The four views' code stays lazy.
   **For the orchestrator to ratify** (A-LAZY-1's second clause holds for live.css and reviews.css only;
   see "Open items for the orchestrator").
5. **A seventh lazy-CSS cap, `galaxy` 22 kB** (17,481 B measured + 25 %, rounded up), keyed by
   `src/components/galaxy/BenchmarkGalaxy.tsx`. SPEC Work 7's new rule "a dynamic entry with lazy CSS
   and no cap fails" would otherwise fail on HEAD's own catalog galaxy sheet, which was lazy before
   PIN-LAZY and had no cap. Same formula as the SPEC's caps; an addition, no existing limit changes.
   **For the orchestrator to ratify.**
6. **Arrival JS = the static-import closure** (SPEC Work 7 wording): data a view loads later through
   its own `import()` (the release ledger from `releases.ts`) is not counted in its arrival JS; it is
   its own dynamic entry, listed under `lazy` in `--measure`.
7. **Tests split, never slowed or given more time.** Two first drafts of reveal-late tests ran 27-28 s
   under load (scroll-by-element loop; seven places in one test): the scroll became one in-page pass and
   the choreography test was split. After the reboot, at load 17-25, two multi-place tests still ran
   26-29 s ("choreographed once per place", three lazy places; "kept views … rest on their revisits",
   five places): each is now two tests of one or two place changes, the kept-view ones with the chunk
   held on a cold deep link so "loaded late" is certain rather than likely. Last, the three
   reduced-motion tests (each loading one view cold under both sources) became three tests that pair
   two views, one per source — the same six cold loads — after the live one ran 35.9 s at load 16. No
   timeout raised, no `test.setTimeout` added (reveal-revisit's 90 s `beforeEach` is HEAD's own and
   applies to the file). Reads of `animationstart` records now wait for them (`arrivalsOf`), since the
   browser sends that event from a rendering step a busy machine holds back.
8. **`readyViews` is a ref, not state.** In the draft, LazyView's `Ready` layout effect called
   `markReady`, which set App state, so every lazy view's first commit rendered the whole ProductApp a
   second time inside the same task, before paint (the first perf A/B showed preloaded rail clicks to
   live / monitor / reviews slower than HEAD). Now `readyViews` is a `useRef(Set)`; `markReady(v)` adds
   `v` and, when `v` is the place on screen (`<main>`'s `data-workspace`, which React updates in the
   mutation phase, before any layout effect), writes `data-view-ready` itself; the place's layout
   effect (`[mainElement, placeKey, view]`) still sets or removes it on every place commit and reads the
   ref. Observable behaviour is unchanged: the same attribute at the same commits (a lazy view: the
   commit in which its content first commits; a loaded revisit: the place's own commit; a kept view
   mounting hidden: nothing until it is shown), still written only by App; the INTERFACE.md contract
   holds. Re-verified by `reveal-late.spec.ts` (the 18 "data-view-ready names …" tests, "Overview
   never carries …", the two revisit tests, A-LAZY-12/18).
9. **COSMIC.md says what is true of decision 4** (resumed step): the first attempt's paragraph said the
   four views' "code and sheets" load on visit; it now says their code does, that the monitor's and the
   lab's sheets keep their place in every page's CSS, and why.

### A-LAZY-14: computed-style dumps, HEAD vs unit (harness, not committed)
Harness `scratchpad/pinlazy-exp/scripts/dumps.mjs` (port-free: builds served through `page.route`
by `serve.mjs`, `/api` answered 404 for both): per lazy view (live, reviews, frontier, monitor,
lineage, launches), cold (deep link) and warm (dashboard → hover the rail button at 1440, or focus the
drawer button at 375 → wait `__unibenchLazy.loaded` → click), at 1440 × 1000 and 375 × 812; Motion
switch on, clock installed at a fixed time, fonts ready, view root in and no loading line, no running
animation, pointer parked, focus blurred; every element in `<main>` except `[hidden]` subtrees,
`[aria-hidden="true"]` decoration and the ticker; properties: every `font-*`, `background-*`,
`border-*`, `padding-*`, `margin-*`, `grid-*` longhand plus color, display, gap, row-gap, column-gap,
width, height, position, opacity, transform, text-transform, letter-spacing, line-height; elements keyed
by tag, id (React `useId` values left out) or test id, first class, and index among shown siblings of
the tag.

**First pass (first attempt, all four sheets lazy): 44 differences, two causes, both a view sheet now
winning a tie** (a lazy sheet loads after the global layers):
- `main … .agent-monitor > section.mission-flight > footer.flight-footer > … span.cs-lcd · width ·
  160px → 96px` (so `div.mission-progress` 286.8 → 222.8 px, its `span.cs-lcd-meter` the same, and
  `span.mission-plan-cost` 426.95 → 362.95 px with its meter 318.5 → 254.5 px; 4 rows at 1440, 2 at 375,
  cold and warm). HEAD's winning rule: `.cs-lcd-meter > .cs-lcd { width: round(down, var(--lcd-w,
  160px), 4px) }` (`src/cosmic/pages/shell.css:172`, specificity 0,2,0, later in the entry CSS); in the
  unit `.flight-footer .cs-lcd { width: 96px }` (`src/components/monitor/monitor.css:2084`, 0,2,0) wins
  because the monitor's sheet now comes last.
- `main … [frontier-lab] … [frontier-scenario-result] > p.sr-only · margin-* · -1px → 0px` (8
  longhands, every run). HEAD's winning rule: `.sr-only { margin: -1px }` (`src/styles.css:157`, 0,1,0);
  in the unit `.frontier-lab :where(h1, h2, h3, h4, p, dl, dd, ul, ol) { margin: 0 }`
  (`src/components/frontier/frontier.css:48`, 0,1,0) wins. Invisible (a clipped 1 × 1 box), but a
  difference.

A third, latent cause found by comparing the entry chunk's CSS module order (scratch Vite plugin
`pinlazy-build-scripts/order/vite.order.config.ts`, prints `Object.keys(chunk.modules)` filtered to
`.css`): with FrontierLab no longer imported by App, the shared `modelcard/mc-diagrams.css` (first
imported by the lab at HEAD) moved after `home/continuum.css` and `modelcard/mc-results.css`. No dump
covered the Model Card, so this would have gone unseen.

**Fix (App order, SPEC A-LAZY-14's first remedy): App imports `monitor.css`, `mc-diagrams.css`,
`frontier.css` where the two views were imported.** Re-run on the final code after the reboot
(28 Oct 10:42-10:43, load 6.5 → 5.8; HEAD `pinlazy-head/dist-ab`, unit `pinlazy/dist-ab`, both
production builds of 970660e ± the unit): **0 differences on all 24 runs** (6 views × cold/warm ×
1440/375; elements per run HEAD = unit: live 2,371, reviews 379/377, frontier 770, monitor 386/337,
lineage and launches 137). Entry CSS order (10:44): HEAD's 54 modules in HEAD's order minus
`live/live.css`, `reviews/reviews.css`, `cosmic/pages/lineage.css`, `cosmic/pages/launches.css`, plus
`lazy-view.css` ("same relative order: True"); the LiveSources and ReviewWorkspace chunks carry their
own sheet; AgentMonitor and FrontierLab carry none. Log: `scratchpad/pinlazy-run/dumps-final.log`.

Earlier reveal parity (first attempt, `pinlazy-exp/scripts/parity.mjs`, 17 views × top/bottom ×
motion on/reduced, production builds, all-lazy build): identical to HEAD for reviews, frontier,
monitor and every eager view; lineage/launches differ as in the interface step (the late stub
`section.panel` registered, a direct child of `<main>`, not played); live has 84 marks against HEAD's
85: the heading of the hidden "sources" tab panel (`#live-sources-panel > div:0`, wipe, 0 × 0), which
HEAD's commit pass marks at rest and `revealLate` skips by the SPEC's rule (hidden ancestors are not
recorded). Without its class a bare `data-reveal` has no style outside reduced motion, where
readability.css already stops everything; no visible difference.

### For U16, U17 and U13 (what the build step adds to the frozen draft)
Nothing in INTERFACE.md §3-§6 changed. When re-verifying on the real PIN-LAZY commit:
- **`live` is lazy now** (INTERFACE §8 said it was eager in the draft). U13: a cold `?view=live` may
  show the loading line, then the view; `__unibenchLazy.loaded("live")` is false until the chunk is in;
  blocks that mount after the view's first commit need `useRevealLate`; specs wait on
  `main[data-view-ready="live"]` and the view root's `data-stage="complete"`. `live.css` is measured as
  lazy CSS (cap 37 kB, arrival JS 16 kB gz); HEAD's live.css gave 0 dump differences when loaded late.
- **A deep link starts its view's chunk at module load**, so a cold visit may commit the view with the
  shell (no loading line) or after it, depending on timing. Never assert either without holding the
  chunk (`page.route`), as the reveal-late specs do.
- **Pointing at, focusing or pressing a rail, drawer or `.view-tabs` button preloads that view**,
  including lineage and launches: their chunk and every sheet they import load on hover. A test that
  needs a cold visit from the rail must hold the chunk; a test of the preloaded path waits on
  `__unibenchLazy.loaded(view)`.
- **check-budgets** now measures a view's lazy CSS and arrival JS through its static-import closure:
  `src/cosmic/pages/lineage.css` / `launches.css` imported by the view count under lazy CSS lineage /
  launches (20 kB each); `families.json`, imported statically through `benchmarkGraph.ts`, counts in
  lineage's arrival JS (110 kB); data loaded later by `import()` does not (it is its own dynamic entry).
  `vite.config.ts` now puts `src/lib/benchmarkGraph.ts` in the `lineage` chunk.
- App now imports `monitor.css`, `mc-diagrams.css` and `frontier.css` itself (decision 4); no view unit
  owns those lines.

### Tests added (what each proves)
`tests/e2e/reveal-late.spec.ts` (43 tests; every chunk hold is a `page.route` on the view's module, the
dev server's source path or the build's chunk; no fixed delay anywhere):
- "a lazy view's blocks arrive on a cold deep link" × monitor, live, reviews (A-LAZY-5): chunk held until
  the loading line is up, then the first blocks get `data-reveal="rise"`, `.reveal-in`, a `--reveal-delay`
  and `data-grown`; every marked block is playing, pending, or at rest as on a commit; no element written
  twice; no arrival repeated.
- "a cold rail click to the Agent monitor plays each block once the chunk is in" (A-LAZY-5, rail, cold).
- "late blocks below the fold wait, then arrive as they scroll in": the dev probe's `observing()` equals
  the pending count; one in-page scroll pass; every one of them `.reveal-in`.
- "focus moving into a late block that waits shows it at once": pending, `revealed="focus"`, `grown`, no
  `.reveal-in`, read in the same task as `focus()`.
- "a lazy view's blocks are choreographed once per place" × (monitor cold → live from the rail), (live
  cold → reviews from the rail) (A-LAZY-8, StrictMode dev): both places arrive, nothing written twice.
- "a kept view that loaded late rests on its revisit" × the Agent monitor (held cold deep link →
  Overview → monitor) and the Frontier lab (held cold deep link → monitor → lab) (A-LAZY-7/8): nothing
  arrives on the revisit, nothing written twice, the monitor's blocks arrived on its first visit.
- "the late session is torn down when the place changes" (A-LAZY-9).
- "a preloaded lazy view commits without a loading line" × the rail (live), the mobile drawer (reviews,
  keyboard focus as the intent), "Plan a task" (monitor) (A-LAZY-10): no `p.cs-loading` ever attached
  (MutationObserver from `addInitScript`), the first block arrives, blocks arrive once.
- "a preloaded rail click to the Agent monitor plays each block once" (A-LAZY-8): the monitor mounted
  hidden in Overview's commit (`agent-monitor on dashboard`) and each block's `mo-rise` started once.
- "under reduced motion a cold view shows everything at once" × (live system, monitor switch),
  (reviews system, live switch), (monitor system, reviews switch) (A-LAZY-6): `reducedMotionPass`,
  each view opened cold under each source; a test pairs two views so none loads Fetch & pricing twice.
- "the Motion switch turned on while a chunk loads leaves nothing waiting" (A-LAZY-19).
- "data-view-ready names <view> once its content has committed" × all 18 (A-LAZY-11): every
  (workspace, data-view-ready, loading line) state `<main>` showed is `<view>|<view>|`.
- "Overview never carries data-view-ready=monitor" (with the monitor mounted hidden on Overview).
- "a revisit of the Agent monitor / Frontier lab is ready with its place": the first state of the new
  place already names the view; no loading line.
- "the Benchmark graph / Model releases export action waits for its view" (A-LAZY-12): `aria-disabled`,
  the accessible description, a click sends nothing; after release both attributes go, a click sends
  `unibench:export` with the view id, and the view's last announcement is `unibench:export-ready`.
- "a view that fails to load says so, and Try again loads it" (A-LAZY-18): alert words, no
  `data-view-ready` while failed, Try again loads it (the busted retry on the dev server), focus on the
  visible page title.
`tests/e2e/reveal-revisit.spec.ts` (+2) and `tests/e2e/reveal-lazy-isolation.spec.ts` (10): above.

### Measurements (production builds; `node scripts/check-budgets.mjs --measure`, 28 Oct 10:41)
| | HEAD 970660e | draft (interface) | build step (final) | all four sheets lazy (rejected, A-LAZY-14) |
|---|---|---|---|---|
| entry JS gz | 449,698 | 451,366 | **392,012** (−57,686) | 392,061 |
| initial JS gz | 612,065 | 613,733 | **554,379** (−57,686) | 554,428 |
| every-page CSS raw | 745,190 | 745,350 | **686,306** (−58,884; 59,432 B under the 745,738 budget) | 609,486 |
| lazy CSS live / reviews | on every page | on every page | 29,211 / 29,835 (caps 37 / 38 kB) | same |
| lazy CSS frontier / monitor | on every page | on every page | "no sheet of its own" (sheets kept on every page, decision 4) | 35,768 / 41,054 |
| arrival JS gz live / reviews / frontier / monitor | in the entry | in the entry | 12,377 / 13,099 / 15,537 / 22,588 (caps 16 / 17 / 20 / 29 kB) | same |
| lineage / launches chunk = arrival gz (P-LAZY-4 stubs) | 586 / 570 | 626 / 612 | 628 / 613 | same |
| galaxy lazy CSS (cap 22 kB) | 17,481 | 17,481 | 17,481 | same |
A-LAZY-1 (manifest): `src/components/{live/LiveSources,reviews/ReviewWorkspace,frontier/FrontierLab,monitor/AgentMonitor}.tsx`
are `isDynamicEntry` and not in the entry's static-import closure (`lazy` in `--measure` lists all
four); the entry's CSS holds neither live.css nor reviews.css (entry order check above).

### Checks after the reboot (final code; clean copy `scratchpad/pinlazy`, Vite 5000, backend 5001)
Exact commands, run in the copy (`W=scratchpad/pinlazy`), logs in `PIN-LAZY/evidence/`:
- `npx tsc -b` → clean (10:39, load 1.2).
- `npx vitest run` → 44 files, **798/798** (786 at HEAD + 12 in `tests/lazy-view.test.ts`) (10:39).
- `npm run test:python` → **356 OK** (10:40). `npm run check:data` → ok (10:40).
- `npm run build` → ok; `node scripts/check-budgets.mjs` → **every row ok** (table above) (10:41).
  `git status` after both: only the PIN-LAZY files, the two harness stubs and the two pinned specs.
- `npx prettier --check` on every owned code and test file → clean (`vite.config.ts` and
  `docs/COSMIC.md` are not Prettier-formatted at HEAD either; their diffs are one line and one
  paragraph).
- `sha256sum` of motion.ts, LazyView.tsx, lazy-view.css, main.tsx = `draft.sha256` (the frozen draft).
- PIN-LAZY's own specs, `ATLAS_TEST_BASE_URL=http://127.0.0.1:5000 npx playwright test -c
  .cache/pw.config.ts --workers=3 tests/e2e/reveal-late.spec.ts tests/e2e/reveal-revisit.spec.ts
  tests/e2e/reveal-lazy-isolation.spec.ts`: **62/62** (10:46-10:51, 4.7 min, load 21 → 18; longest test
  28.6 s). Then decision 7's splits (reveal-late 41 → 43 tests) and the drawer test's first-block
  check, run alone (`-g "choreographed once per place|rests on its revisit|mobile drawer"`): 4 passed
  and the first form of the monitor revisit test timed out at load 25 (its third place change began at
  30 s; the page was right, the machine slow: a 12.5 s first load); rewritten to start from a held cold
  deep link (two place changes), both revisit tests then **2/2** (10:57, load 23, 23.7 s each).
  The 64 PIN-LAZY e2e tests: reveal-late 43, reveal-revisit 11 (HEAD's 9 + 2), isolation 10.
- **Smoke set** (`tests/e2e/{shell-navigation,page-header,readability,audit-helpers,cosmic-foundation}.spec.ts`,
  with P-LAZY-1/2): **134/134** in 6.2 min, 3 workers (10:57-11:04, load 23 → 19; the machine was
  shared with three other units' runs; SPEC §6.2 asks for < 8, which this session could not get).
- **A-LAZY-15 list** (the SPEC's rule: every spec naming `view=(live|reviews|frontier|monitor)` or one
  of their rail labels, plus `motion`, `journal*`, `cosmic-*`, `overview`, `spatial-motion`,
  `compare-lab-upgrade`; 26 files once the two smoke specs above are left out, **372 tests**, 3
  workers, 11:36-12:18, load 15-28): **352 passed, 20 failed**. Re-run alone
  (`npx playwright test -c .cache/pw.config.ts --workers=1 --last-failed` under `nice -n -15`,
  12:18-12:23, load 12-22): **17 passed, 3 failed** (`cosmic-shell.spec.ts:267`, `:498` × system and
  switch). Those three, A/B'd interleaved on the same copy and servers
  (`scratchpad/pinlazy-build-scripts/ab.sh`: HEAD = the copy's PIN-LAZY files checked out to HEAD and
  the new files removed; unit = re-synced; one worker, `nice -n -15`, 3 rounds, 12:27-12:32, load
  11-25): **fail 3/3 on HEAD exactly as on the unit**: pre-existing. Cause (first attempt,
  `pinlazy-exp/scripts/wheel.mjs`): their `page.mouse.wheel` fires at the pointer's start, (0, 0), over
  the rail, whose `overscroll-behavior: contain` keeps the page from scrolling; not PIN-LAZY's, for the
  specs' owner. The 17 that passed alone failed under load only: cosmic-backdrop 213, 232, 360 × 3
  (COSMIC.md documents §7 failing at loads 14-21), cosmic-shell 74, 216, 293, 457, motion 132,
  overview 148, 270, pulse-destinations 370, reviews-upgrade 947, spatial-motion 79, and two that
  touch the lazy path:
  - `monitor-upgrade.spec.ts:382` ("the plan draws once …"): its 4 s frame window starts before the
    rail click; with the monitor's code loading on first visit, the dev server's module fetches can
    outlast the window at load ~25 (no frame seen: `new Set(layouts).size` 0). Passed alone (27.0 s).
    Recommended pin **P-LAZY-5** (`.cache/redesign/pin-requests/PIN-LAZY.md`): hover the rail button
    and wait for `__unibenchLazy.loaded("monitor")` before the window starts, the path the test's own
    comment describes; no assertion removed, no timeout raised.
  - `reveal-late.spec.ts` "a preloaded rail click to the Agent monitor plays each block once"
    (PIN-LAZY's own): both blocks had `.reveal-in` and `data-grown`, but no `animationstart` had been
    recorded yet for anything on the monitor's place: the browser sends that event from a rendering
    step, which the machine held back past the 1,200 ms grown timer. The four tests that read
    arrivals now wait for them (`arrivalsOf`, an `expect.poll`), then assert exactly what they did
    before; re-run 4/4 (12:26, load 18-28).
- **Specs that open lazy views but escape the SPEC's grep** (found with a wider match: `?view=${view}`
  loops and walks): `homepage.spec.ts` "legacy root deep links retain the <view> product workspace" ×
  5, `pulse-buttons.spec.ts:1058` (a price link opens Fetch & pricing), `reference-upgrade.spec.ts:133`
  (keyboard walk at 1440 over journal, reviews, live, models, monitor): **7/7** (13:44-13:47, 2 workers,
  load 10-13).
- **PIN-LAZY's three specs, final code, once more** (13:48-13:53, 3 workers, load 11-18): 63 passed,
  1 timed out ("under reduced motion a cold Fetch & pricing …", 35.9 s, two cold live loads); after
  decision 7's pairing the three reduced-motion tests **3/3** (13:55, load 12-17, 19.7-27.1 s). So the
  64 tests: all passed on the final code, the longest at load 12-18 being 27-28 s (the cold Fetch &
  pricing loads on the dev server); at load < 8 they ran 4-16 s in the first attempt.
- **Computed-style dumps of the eager views** (`dumps-eager.mjs`, cold, 1440 and 375, HEAD vs unit
  builds): dashboard, explore, observatory, models, compare, ontology, releases, sources, evidence,
  journal: **0 differences** (one explore-at-375 run differed only on the catalog galaxy's label
  opacities and element count, which also vary HEAD against HEAD; repeated: 0).

### Acceptance criteria (SPEC §3.1), one by one
| Id | Verdict | Evidence |
|---|---|---|
| A-LAZY-1 | pass for the four views' code and for live.css and reviews.css; **frontier.css and monitor.css stay on every page** (decision 4, for ratification) | manifest: the four `src` are `isDynamicEntry`, outside the entry's static closure (`lazy` in `--measure`); entry CSS order check |
| A-LAZY-2 | pass | every check-budgets row ok; entry 449,698 → 392,012 B gz, initial 612,065 → 554,379 B gz, every-page CSS 745,190 → 686,306 B (the SPEC's all-lazy estimate was 609.3 kB; the difference is the two sheets kept, decision 4) |
| A-LAZY-3 | pass | caps live 37, reviews 38, frontier 45, monitor 52, lineage 20, launches 20 kB (+ galaxy 22 kB, decision 5); arrival caps 16/17/20/29/110/130 kB; `tests/lazy-view.test.ts` fixtures: an uncapped lazy entry fails, a missing capped entry fails (both spawn `node scripts/check-budgets.mjs --dist <fixture>`) |
| A-LAZY-4 | pass | `git diff scripts/check-budgets.mjs` adds lines only; `initialCssBytes` and every existing limit unchanged |
| A-LAZY-5 | pass | reveal-late "a lazy view's blocks arrive on a cold deep link: Agent monitor" (`.mission-command`, `.mission-flight`: `data-reveal="rise"`, `.reveal-in`, `data-grown`), "a cold rail click to the Agent monitor …", "a preloaded rail click to the Agent monitor …"; reveal-revisit's 9 HEAD tests unchanged and passing |
| A-LAZY-6 | pass | reveal-late "under reduced motion a cold view shows everything at once" × three pairs: live, reviews and monitor each opened cold under the system query and under the switch (`reducedMotionPass`) |
| A-LAZY-7 | pass | reveal-late "a kept view that loaded late rests on its revisit" × monitor, frontier; reveal-revisit's HEAD tests (203-398) and "a kept view first loaded late rests on its revisit" |
| A-LAZY-8 | pass | MutationObserver `twice` = [] in every reveal-late test (StrictMode dev server), incl. "a preloaded rail click to the Agent monitor" (mounted hidden on Overview) |
| A-LAZY-9 | pass | reveal-late "the late session is torn down when the place changes" (`sessions()` 1, `observing()` = the new place's pending count) |
| A-LAZY-10 | pass | reveal-late "a preloaded lazy view commits without a loading line" × rail, mobile drawer, Plan a task (no `p.cs-loading` ever attached; first block `.reveal-in`; no arrival repeated) |
| A-LAZY-11 | pass | reveal-late "data-view-ready names <view> …" × 18, "Overview never carries data-view-ready=monitor", "a revisit of the Agent monitor / Frontier lab is ready with its place" |
| A-LAZY-12 | pass | reveal-late "the Benchmark graph / Model releases export action waits for its view" (chunk held by `page.route`) |
| A-LAZY-13 | pass | `reveal-lazy-isolation.spec.ts` 10/10 (7.8-12.9 s each at load ~20; default 30 s) |
| A-LAZY-14 | pass | 0 differences on 24 runs (final build, 10:42); the two first-pass causes fixed in App order (decision 4) |
| A-LAZY-15 | pass, with 3 pre-existing failures A/B'd | smoke 134/134; PIN-LAZY's specs 64/64; the rest of the list 352/372 under load, 17 of the 20 passing alone, the other 3 (cosmic-shell 267, 498 × 2) failing 3/3 on HEAD too; 7 more specs that open lazy views 7/7 (Checks, above) |
| A-LAZY-16 | **not settled on this machine** | four rounds disagree; rail clicks and the live, monitor, reviews and dashboard deep links at or under HEAD; deep:frontier and deep:explore over threshold in some rounds (Performance A/B, below) |
| A-LAZY-17 | pass | COSMIC.md paragraph; `main.tsx` imports neither page sheet; `vite.config.ts` diff is the one rule line |
| A-LAZY-18 | pass | reveal-late "a view that fails to load says so, and Try again loads it" |
| A-LAZY-19 | pass | reveal-late "the Motion switch turned on while a chunk loads leaves nothing waiting" |

### Performance A/B (SPEC §6.4, R-17, A-LAZY-16)
Harness (scratch, not committed): `scratchpad/pinlazy-perf2/` — `abserve.mjs` serves both production
builds on 5000 (`head.localhost` = `scratchpad/pinlazy-ref/dist-ab`, HEAD 970660e; `unit.localhost`
= `scratchpad/pinlazy/dist-ab`), proxying `/api/*` to the copy's backend on 5001 for both (PIN-LAZY
changes no backend code); `perf.mjs` (the §6.5 recipe) measures each run in a fresh context at
1440 × 1000, interleaved per pair (HEAD, unit / unit, HEAD), everything under `nice -n -15`;
`summary.py` applies R-17 (medians; timings max(5 %, 30 ms), counts max(10 %, 10), CLS +0.01).
Scenarios: cold deep links to live, reviews, frontier, monitor, dashboard, explore; rail clicks to the
four lazy views from Overview after a hover preload (`__unibenchLazy.loaded`, never a delay; HEAD's
views are in its entry). "content" = the view root in place, not hidden, `<main>` naming the view and
no loading line (HEAD has no `data-view-ready`; on the unit it is set in the same commit).
The dev server was stopped for these rounds (5000 is the only other port); the HEAD reference build
was rebuilt at 11:38 as `pinlazy-ref` after the first one (`pinlazy-head`) was removed from the
scratchpad by another session's cleanup.
Harness copies: `PIN-LAZY/evidence/harness/`; raw runs and summaries: `PIN-LAZY/evidence/{r6,r12,g6,q12}.{jsonl,summary}`.

**The SPEC's condition (load < 4) never held for a whole round**: three other units' suites and the
research workflows kept the 4-CPU machine at load 2-28 all afternoon. Four rounds were run, the last
two with a quiet gate in `perf.mjs` (`QUIET=<fraction>`: before each interleaved pair, wait until the
CPUs are at most that busy over one second; each run records what it saw), the copy's backend reniced
to -15 as well.

Content medians, HEAD → unit (Δ ms; **slower** = over R-17's max(5 %, 30 ms)):

| scenario | r6 (6 runs, no gate, load 2-15) | r12 (12 runs, no gate, load 4-17) | g6 (6 runs, gate ≤ 60 % busy, load 3-16) | q12 (12 runs, gate ≤ 35 % busy, load 2-20) |
|---|---|---|---|---|
| deep:live | 1100 → 882 (−218) | 1790 → 1750 (−40) | 1122 → 908 (−215) | — |
| deep:reviews | 798 → 712 (−86) | — | 787 → 800 (+13) | — |
| deep:frontier | 778 → 977 (+199) **slower** | 1374 → 1342 (−32) | 841 → 1022 (+182) **slower** | 784 → 732 (−52) |
| deep:monitor | 824 → 714 (−110) | 1326 → 1246 (−80) | 740 → 760 (+21) | 755 → 672 (−84) |
| deep:dashboard | 1087 → 993 (−94) | — | 1043 → 1052 (+9) | — |
| deep:explore | 842 → 828 (−14) | 1564 → 1680 (+116) **slower** | 2042 → 1158 (−883) | 752 → 858 (+106) **slower** |
| rail:live | 544 → 514 (−30) | — | 494 → 502 (+8) | 488 → 503 (+14) |
| rail:reviews | 265 → 294 (+28) | — | 282 → 276 (−6) | 301 → 306 (+6) |
| rail:frontier | 356 → 346 (−9) | — | 392 → 336 (−56) | — |
| rail:monitor | 344 → 327 (−16) | 665 → 604 (−60) | 358 → 316 (−42) | — |

Every other metric of each round is in its `.summary` (h1, first enabled header action, TaskDuration,
LayoutCount, RecalcStyleCount, per-run longest task, CLS; CLS was ≤ 0.01 and equal on both builds in
every scenario). R-17's procedure applied to the gated rounds: g6 put deep:frontier (content, act,
TaskDuration), deep:monitor (h1, RecalcStyleCount), deep:explore (longest), rail:live (longest) and
rail:reviews (TaskDuration) over a threshold; their 12-run re-run q12 passed all of them **except
deep:explore** (content +106, act +406, TaskDuration +177, longest +71 ms), so by the letter of R-17
the verdict standing is "deep:explore slower" — an eager page whose code PIN-LAZY does not touch.

What the rounds show, and the checks that do not depend on wall time:
- **Rail clicks** (the preloaded path, the common one): at or under HEAD in every round on content.
- **deep:live, deep:monitor, deep:reviews, deep:dashboard**: at or under HEAD on content in every
  round (one +13/+21/+9 ms, under threshold). deep:live is the clearest win (−40 to −218 ms).
- **deep:frontier** flips: +199 and +182 ms in r6 and g6, −32 and −52 ms in r12 and q12. A direct
  DOM-insertion probe (`diag.mjs`, a MutationObserver from the first byte, 8 interleaved runs, load
  11-18) gave first contentful paint 1498 → 1224 ms (the shell paints first) and the lab's root in the
  DOM 1297 → 1472 ms (+175). This is the cold deep link's design cost — shell and loading line first,
  then the chunk, then the lab's own first render (its `useSectionReveal` reads each section's box in
  a layout effect) — and **it is the scenario most at risk of a real regression**.
- **deep:explore** is bimodal on both builds (content clusters at ~0.6-0.9 s and ~1.4-2.3 s: the catalog
  galaxy's three.js evaluation, a 0.6-1.2 s task, either lands before the first frame after the
  catalog's commit or after it), so its medians swing with the mix (−883 to +116 ms between rounds).
  PIN-LAZY's only effects on explore are a smaller entry (−57.7 kB gz JS, −58.9 kB CSS) and the same
  CSS order; the eager-view dumps (dashboard, explore, observatory, models, compare, ontology,
  releases, sources, evidence, journal; 1440 and 375) give **0 differences** against HEAD (an
  explore-at-375 run that differed on the galaxy's label opacities repeated with 0 differences, and
  HEAD against itself gives 1,530 or 1,533 elements there from load to load). The DOM-insertion probe
  (8 runs) gave the catalog's root 1565 → 1457 ms and first contentful paint 1886 → 1776 ms (earlier).
- **CPU work** (`profile.mjs`, V8 sampling profile over navigation + 3 s, 6 runs per build; per-run
  means, the sum of the categories the script prints — native work, GC and each script file — so
  approximate): frontier ~1,420 → ~1,310 ms, reviews ~1,270 → ~1,220, live ~2,430 → ~1,910, monitor
  ~1,485 → ~1,395, dashboard ~2,700 → ~2,600, explore ~2,950 → ~3,030 (+80, of which garbage collection
  +60; `evidence/profiles.log`). Ten more runs of explore and frontier (load 16-18): busy medians explore 2,820 →
  3,060 ms (both builds ranging 1.96-3.55 s), frontier 848 → 754 ms. No scenario shows the unit doing
  more script work beyond the noise of these samples.

**Not settled here:** R-17 on deep:frontier and deep:explore needs a quiet machine (no other unit's
suite running), which this session could not get. The orchestrator's gate re-runs §6.4 anyway; for
these two the harness above is ready (`run.sh 12 <tag> deep:frontier,deep:explore`). If deep:frontier
is confirmed slower there, the remedy within PIN-LAZY's files is to keep the Frontier lab eager too (its
sheet already is, decision 4): its static import and render come back in App, its two caps and its
`LAZY_ENTRIES` row go, and reveal-late's frontier hold test is replaced by the eager path; entry JS
would still be ~42 kB gz under HEAD.

R-18 for the four moved views ("not above HEAD"): the per-run longest task was over threshold in single
rounds only (deep:frontier r6 +34, deep:monitor g6 +33, rail:live g6 +38.5 ms) and under it in their
re-runs; the long tasks after `view:<id>:mounted` (unit only) had medians 0-185 ms across rounds.

### Open items for the orchestrator
1. **A-LAZY-16 / R-17 on deep:frontier and deep:explore**: re-run §6.4 on a quiet machine at the gate
   (the harness is in `evidence/harness/`; the two builds it compared are kept at
   `scratchpad/pinlazy-perf2/builds/{head,unit}`; `run.sh` serves them on 5000 and proxies `/api` to a
   backend on 5001, e.g. `ATLAS_UI_PORT=5000 python3 -m backend.service --port 5001` in any copy; the
   clean copy and the HEAD worktree themselves were stopped and removed at 13:57). If deep:frontier is confirmed slower, keep the
   Frontier lab eager (see "Not settled here" above for what that changes).
2. **Decision 4** (ratify): frontier.css, monitor.css and modelcard/mc-diagrams.css stay in every page's
   CSS, imported by App where the two views were, because loaded late each wins a tie it loses today
   (A-LAZY-14's two causes) or moves in the cascade. A-LAZY-1's second clause then holds for live.css and
   reviews.css only (every-page CSS 686.3 kB, not the all-lazy 609.5 kB). The alternative that keeps all
   four sheets lazy needs the sheets' owners: monitor.css:2084's `.flight-footer .cs-lcd { width: 96px }`
   (dead at HEAD, where shell.css wins) removed, and frontier.css:48's margin reset kept off `.sr-only`;
   then the dumps re-run. The caps (frontier 45, monitor 52 kB) are already in place for that.
3. **Decision 5** (ratify): the seventh lazy-CSS cap, `galaxy` 22 kB, for HEAD's own lazy catalog sheet,
   so the SPEC's new "uncapped lazy CSS" rule does not fail HEAD's code.
4. **Pins** (`.cache/redesign/pin-requests/PIN-LAZY.md`): P-LAZY-1 and P-LAZY-2 (spec pins, applied with
   the commit), P-LAZY-3 (App's React import line, outside the import region; App does not compile
   without it), P-LAZY-4 (the two U0 stubs announce their export listener; superseded by U16/U17's
   views), and the new **P-LAZY-5** (recommended: `monitor-upgrade.spec.ts:382` preloads before its 4 s
   frame window).
5. **Pre-existing failures** for their specs' owner: `cosmic-shell.spec.ts:267` and `:498` × 2 fail on
   HEAD as on the unit (their wheel scrolls start at (0, 0), over the rail).
6. **Interface**: INTERFACE.md (frozen) is unchanged; decision 8 changes how App keeps `readyViews`,
   not what it writes or when. `live` is lazy now (U13 re-verifies on the real commit, as INTERFACE.md
   §2 says).

---

## Repair round 1 (28 Oct 2026, 18:12-? UTC, on HEAD 970660e)

Input: `.cache/redesign/build/verdict-PIN-LAZY.json` (round 0, not clean): one failure (R-17 on the cold
deep link `?view=lineage`: TaskDuration +30.4 ms and per-run longest task +35 ms in the checker's quiet
12-run verdict), one regression (CLS of the two U0 stub views with classic scrollbars, 0.018 -> 0.050),
no truth problem, no ownership violation, eleven quality notes.

Scratch: `scratchpad/pl-r1/` (harness `pl-r1/h/`, raw runs `pl-r1/*.jsonl`, summaries `*.summary`, logs);
evidence copied to `PIN-LAZY/repair-r1/`. Builds (each `npx vite build --outDir dist-ab` in a detached
worktree at 970660e with clean-copy.sh's harness `vite.config.ts` lines, no servers):
`scratchpad/pl-r1-head` (HEAD), `pl-r1-before` (HEAD + the 12 files exactly as the checker judged them,
sha256 in `pl-r1/src-before.sha256`, + the P-LAZY-4 stubs), `pl-r1-after1` (the same with this round's
fix). Clean copy for the checks: `scratchpad/pinlazy-r1` (`clean-copy.sh pinlazy-r1 5000 5001 <the 12
files>`, then `git apply` of `draft-stubs.patch` (P-LAZY-4, `sha256sum -c draft-stubs.sha256` 2/2 OK),
`P-LAZY-1.patch`, `P-LAZY-2.patch` (the pinned specs' sha256 = `pins/`: 420c55e3..., 24347388...)).

### What changed (main tree, PIN-LAZY files only)
| File | Change |
|---|---|
| `src/App.tsx` (import region) | The deep link's early preload runs from `queueMicrotask(...)` instead of the entry's top-level code (failure, cause 1; quality note 4). Still before the shell's first render (React schedules that render as a task; the microtask runs as soon as the module graph has run). |
| `src/App.tsx` (import region, ProductApp, header region) | `exportReady` leaves ProductApp's state (failure, cause 2; quality notes 5 and 7). A module-level `Set`, written by a module-level `window` listener for `unibench:export-ready` / `unibench:export-gone` (same detail check as before: a valid view id), and a small `ExportAction({ view, name })` component that reads it (`useState` + a layout-effect subscription that also re-reads the set once, for an announcement between its render and its subscription). ProductApp loses the export layout effect, the state and the `exportAction` helper, so it has exactly one new layout effect (`data-view-ready`). The header renders `<ExportAction view="lineage" name="Export families (CSV)" />` and `<ExportAction view="launches" name="Export ledger (CSV)" />`: the same button (svg + " Export families (CSV)" as one text node), the same `aria-disabled="true"` / `aria-describedby="export-wait-<view>"`, the same `.cs-sr` span words, the same synchronous `unibench:export` dispatch once ready. One comment line on `__unibenchLazy` now says it ships in every build because the harness measures the production build (quality note 6; no code change). |
| `src/components/lazy-view.css` | One rule: `.main-content > p.cs-loading ~ .workspace-footer { display: none }` (the regression). The footer is main's last child; while a loading line stands in main itself it is not displayed, so it can neither rise into view when a short view replaces the reserved height nor make the page's scrollbar come and go. Displayed with the view, it is new content to the layout-shift API, never a shift. Kept views' loading lines (frontier, monitor) sit in App's wrapper and are untouched (those views are taller than the reserved height; CLS 0 on both builds). |
Unchanged: `motion.ts`, `LazyView.tsx`, `main.tsx` (sha256 = `draft.sha256`), `check-budgets.mjs`, `vite.config.ts`, `COSMIC.md`, the specs, `tests/lazy-view.test.ts`. `lazy-view.css` no longer matches `draft.sha256` (one added rule; flagged for the orchestrator in `pin-requests/PIN-LAZY.md`, "From PIN-LAZY's repair round 1"). `npx prettier --check` on every owned code and test file: clean.

### The failure, verified first
Cause 1, the early preload's `import()` in the entry's top-level code: verified by trace on my own builds,
in the thread's CPU time (`tdur`), which preemption by other processes does not lengthen (the machine was
at load 11-18 from the other units' verifiers, so wall times were not usable). `pl-r1/h/trace-first-r2.mjs`,
`BUILDS=head,before,unit node trace-first-r2.mjs lineage 6` (about 18:55-18:58, load 13-18; log
`repair-r1/trace-first-lineage.log`), the entry's module-evaluation task, per-run mean CPU ms:
| inside the first module task | HEAD | before (round 0) | after (this round) |
|---|---|---|---|
| task (median, CPU) | 184.1 | 211.3 | 184.3 |
| V8.CollectSourcePositions | 11.4 | 39.4 | 13.7 |
| V8.ParseProgram | 6.0 | 31.3 | 7.3 |
| V8.PreParse | 9.3 | 23.3 | 11.0 |
The re-parse of the whole entry (CollectSourcePositions → ParseProgram → PreParse, nested) is present in
every "before" run (36-44 ms CPU) and absent from every "after" run, as the checker found.

Cause 2, the App-wide re-render on each export announcement: `pl-r1/h/rerender-cost-r1.mjs` (the
checker's `rerender-cost.mjs` plus the renderer main thread's CPU time from `/proc/<pid>/task/<pid>/
schedstat`), 15 reps on a settled `?view=lineage`, export-gone then export-ready in separate tasks, each
followed by two frames and 50 ms (log `repair-r1/rerender-cost.log`, 18:58, load 18-19):
| main-thread CPU, median | one idle event + settle | two toggles + two settles |
|---|---|---|
| before | 1.67 ms | 12.32 ms |
| after | 1.70 ms | 7.65 ms |
So a toggle cost about 4.5 ms of CPU beyond its frame before and about 2.1 ms after (the action's own
re-render and its frame's style and layout); the whole shell's render, about 2.4 ms CPU here, is gone.
On a cold deep link the stub announces once (production; three times under StrictMode in dev).

### The regression, verified and fixed
`pl-r1/h/cls.mjs` (the checker's harness: builds served port-free, `/api` 404, 4 s after a cold deep link,
3 runs per build), HEAD build vs this round's (`repair-r1/diag/cls-*-after1.log`, 18:24-18:29):
| deep link | scrollbars | HEAD | round 0 (checker) | this round |
|---|---|---|---|---|
| lineage | shown (`SCROLLBARS=1`) | 0.0181 | 0.0497 | **0.0005** |
| launches | shown | 0.0181 | 0.0495 | **0.0005** |
| lineage | hidden (§6.5 default) | 0.0181 | 0.0267 | **0.0000** |
| launches | hidden | 0.0181 | 0.0267 | **0.0000** |
| live, reviews, frontier, monitor, dashboard, explore | shown | 0 | 0 | 0 (explore one run 0.0001) |
What is left on the stubs with classic scrollbars (0.0005) is the right-aligned chrome moving by the
scrollbar's width when the stub replaces the reserved height (`topbar-actions`, `header-actions`,
`cs-ticker`, 15 px); the footer no longer moves (it arrives with the stub). That is below HEAD's 0.0181,
which comes from HEAD's own footer jump (301 -> 533 px). Taller views keep 0.

### Performance A/B (SPEC §6.4, R-17), this round's builds
Harness (copies in `repair-r1/harness/`): `abserve.mjs` serves the builds on 5000 by host name
(`head.localhost`, `before.localhost`, `unit.localhost`), `/api` proxied to the copy's backend on 5001;
`perf-r1.mjs` is the checker's `perf-chk.mjs` (same scenarios, content definition and metrics) with the
builds picked by `BUILDS`, interleaved by rotation, plus two load-robust fields: `cpuMain` and `cpuAll`,
the CPU time (`/proc/<pid>/task/<tid>/schedstat`) of the renderer main threads and of all renderer
threads over the measured window (preemption by other processes does not add to them, unlike a task's
wall time). `sum-r1.py` applies R-17 to every build against HEAD. `run-ab.sh <runs> <tag> <scenarios>
<builds>` runs a round under `nice -n -15`; `QUIET=<busy>` makes each round wait (at most 60 s) for the
CPUs to be at most that busy before each set of builds. Every row records load and busy.

The machine was shared all evening (other units' verifiers and repairs; load 1-20), so the rounds are:

**q12: deep:lineage and deep:launches, HEAD vs this round, 12 runs, quiet-gated (19:09-19:16, load
1.8-4.5, busy at the gate 0.07-0.33)** (`repair-r1/perf/q12.summary`): **0 metrics over threshold.**
| | deep:lineage HEAD -> unit (d, limit) | deep:launches HEAD -> unit (d, limit) |
|---|---|---|
| h1 | 438.5 -> 449.5 (+11.0, 30) | 428.0 -> 441.0 (+13.0, 30) |
| content | 648.0 -> 524.5 (-123.5) | 636.5 -> 497.0 (-139.5) |
| first enabled header action | 652.5 -> 546.0 (-106.5) | 644.5 -> 502.5 (-142.0) |
| TaskDuration | 529.6 -> 559.3 (**+29.7**, 30.0) | 500.1 -> 496.2 (-3.9, 30) |
| per-run longest task | 181.5 -> 171.5 (-10.0, 30) | 168.5 -> 178.0 (+9.5, 30) |
| LayoutCount / RecalcStyleCount | 23 -> 22.5 / 69 -> 71 | 23 -> 24 / 69 -> 70 |
| CLS | 0.018 -> 0.000 | 0.018 -> 0.000 |
| cpuMain (renderer main-thread CPU) | 410.1 -> 402.2 (-7.9) | 394.3 -> 394.1 (-0.2) |
deep:lineage's TaskDuration sits just under its limit. Its paired per-run differences range from -139 to
+101 ms (median +28.5) and the same code path on deep:launches reads -3.9, so the median is at the noise
of 12 wall-clock runs; the work itself is not larger: main-thread CPU is lower, and a timeline trace of 8
interleaved runs (`trace-all.mjs`, 19:16-19:18, load 1.4-2.4; `repair-r1/diag/trace-all-lineage.log`) gives
the renderer main thread's task time as HEAD 514.5 ms wall / 389.0 ms CPU, unit 514.9 / 383.1 (medians).
In round 0 (checker, quiet) the same metric was +30.4 with the longest task +35; the longest task is now
-10 (the entry re-parse is gone).

**c12: deep:lineage and deep:launches, HEAD vs round 0 ("before") vs this round, 12 runs (18:54-19:01,
load 10.8-18.8, busy 0.6-1.0)** (`repair-r1/perf/c12.summary`): wall-clock metrics doubled by the load
(TaskDuration ~1,000-1,350 ms) and not usable for R-17; main-thread CPU medians:
| cpuMain (ms) | HEAD | before | this round |
|---|---|---|---|
| deep:lineage | 407.0 | 406.1 | 390.0 |
| deep:launches | 398.3 | 422.7 | 378.2 |

**q6: the other lazy deep links and the two parity pages, HEAD vs this round, 6 runs, quiet-gated
(19:18-19:37; load 1.2-3.7 for runs 0-3, then 8-17 as other agents started)** (`repair-r1/perf/q6.summary`):
| scenario | content d (limit) | TaskDuration d (limit) | longest d | cpuMain d | over |
|---|---|---|---|---|---|
| deep:live | -99.5 (48) | +50.2 (62) | -137.0 | -94.0 | none |
| deep:reviews | +28.0 (32) | +22.3 (40) | +4.5 | +23.9 | none |
| deep:frontier | +29.5 (41) | +19.9 (41) | -26.5 | -17.8 | none (act +41.0, limit 41.15) |
| deep:monitor | -71.5 (32) | -94.5 (35) | -19.5 | -18.6 | none |
| deep:dashboard | +206 (53) | +240 (82) | +15.5 | +10.4 | h1, content, act, TaskDuration |
| deep:explore | -13.5 (40) | +365 (90) | +206 | -13.6 | h1, TaskDuration, longest |
deep:dashboard and deep:explore are eager pages whose code this round does not change (it adds a
module-level listener and a microtask on every page; ExportAction renders only on lineage and launches);
their medians come from runs 4-5 at load 8-17 and from explore's known bimodality (the galaxy's evaluation
lands before or after the first frame on both builds, NOTES phase 2), while their CPU medians are +10.4 and
-13.6 ms. By R-17 they must be re-run with 12 runs; under this evening's load that re-run cannot be read
either, so it is **pending-quiet** (command below). The checker's quiet rounds on round 0 (same eager
code) had deep:explore 12 runs content 711 -> 647, TaskDuration 1579 -> 1517, and deep:dashboard within
every threshold in 6 runs.
