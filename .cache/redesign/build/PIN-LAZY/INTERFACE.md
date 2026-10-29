# PIN-LAZY interface

**FROZEN 28 Oct 2026** (drafted on HEAD 970660e). U16, U17 and U13 build on this from now on and
re-verify on the real PIN-LAZY commit before their own (SPEC §5.2). A view unit that needs a change
writes `.cache/redesign/pin-requests/<unit>.md`; it never edits these files. If the orchestrator
changes the interface it re-issues this file with a new date and new checksums.

SPEC references: §3.1 Work 2-6 (this draft), C-11, C-12, R-18, R-20, §5.2.

---

## 1. The frozen files

Snapshot (copy these, not the main tree's: PIN-LAZY's build step keeps editing the main tree):
`/home/user/Unibench-YC/.cache/redesign/build/PIN-LAZY/draft/` (same paths as the repo).
The same change as one patch: `.../PIN-LAZY/draft.patch` (applies to HEAD 970660e with `git apply`).
Checksums (repo-relative paths, check them inside your copy): `.../PIN-LAZY/draft.sha256`, and
`.../PIN-LAZY/draft-stubs.sha256` for the two harness stubs.

| File | What it carries |
|---|---|
| `src/components/LazyView.tsx` (new) | `LazyModule<P>`, `lazyView()`, `<LazyView>`, the `Window.__unibenchLazy` type |
| `src/components/lazy-view.css` (new) | the loading line's reserved height; `cursor: progress` on an inert export action |
| `src/lib/motion.ts` | `revealLate()`, `useRevealLate()`, the session registry, the dev probe `__unibenchReveal` |
| `src/App.tsx` | the `lazyViews` registry, `window.__unibenchLazy`, `readyViews`/`exportReady`, `main[data-view-ready]`, the export-ready listener, the gated export actions, lineage/launches through `<LazyView>` |
| `src/main.tsx` | no longer imports `cosmic/pages/lineage.css` / `launches.css` (U16/U17 import their page sheet from their view) |
| `tests/lazy-view.test.ts` (new) | 6 vitest cases for `lazyView` (vitest goes 786 → 792) |

Harness-only stub copies (not interface, never committed by a view unit):
`.../PIN-LAZY/draft-stubs/src/components/{lineage/BenchmarkGraphView,launches/ModelReleasesView}.tsx`
= the HEAD U0 stubs plus the export-ready signal (pin request P-LAZY-4,
`.cache/redesign/pin-requests/PIN-LAZY.md`). Needed because the draft gates the export actions: with a
HEAD stub, that view's export action never enables and `cosmic-foundation.spec.ts` "the new views'
header actions" times out on an aria-disabled button.

## 2. Building on the draft (clean copy)

```bash
R=/home/user/Unibench-YC; D=$R/.cache/redesign/build/PIN-LAZY
$R/.cache/orchestrator/clean-copy.sh <name> <vite-port> <backend-port> <your own files...>
W=/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/<name>
cp -a "$D/draft/." "$W/"                       # every unit: the interface files
# the stub you do NOT replace (both for U13):
cp -a "$D/draft-stubs/src/components/launches/ModelReleasesView.tsx" "$W/src/components/launches/"   # U16, U13
cp -a "$D/draft-stubs/src/components/lineage/BenchmarkGraphView.tsx" "$W/src/components/lineage/"    # U17, U13
( cd "$W" && sha256sum -c "$D/draft.sha256" )                     # 6 x OK: the copy holds the frozen draft
```
- `draft/` holds none of your owned files, so copying it after clean-copy.sh never overwrites your
  work; it does not touch `vite.config.ts` (the copy's harness lines stay).
- Vite in the copy picks the files up on the next page load (no restart needed; no new dependency).
- Then apply your own App.tsx text pins (P-U16-1/2, P-U17-x, P-U13-1) on top of the draft App.tsx.
- A/B rule for failures: if a failure might come from the draft, A/B against a `<name>-head` copy
  built the same way (HEAD + `draft/` + both draft stubs, no unit files). A failure there too is
  PIN-LAZY's (report it to the orchestrator), not yours. Smoke-set counts on HEAD + draft + both
  stubs are unchanged from HEAD (P-LAZY-1/2 are not in the draft).
- U16 only (optional, for chunk measurement): PIN-LAZY's build step adds `/src/lib/benchmarkGraph.ts`
  to the `lineage` manualChunks rule in `vite.config.ts` (SPEC §3.1 owner list). The draft does not
  ship `vite.config.ts` (it would overwrite the copy's harness lines); add that one condition by hand
  in your copy if you want the final chunk numbers.

## 3. Exported names and their semantics

### `src/components/LazyView.tsx`

```ts
export type LazyModule<P> = {
  preload(): Promise<void>;
  loaded(): boolean;
  module(): ComponentType<P> | null;
};
export function lazyView<P>(load: () => Promise<{ default: ComponentType<P> }>): LazyModule<P>;
export function lazyView<M, P>(load: () => Promise<M>, pick: (module: M) => ComponentType<P>): LazyModule<P>;
export function LazyView<V extends string, P extends object>(props: {
  view: V; label: string; active: boolean; loader: LazyModule<P>; props: P; onReady: (view: V) => void;
}): JSX.Element;
declare global { interface Window { __unibenchLazy?: { loaded: (view: string) => boolean } } }
```

`lazyView(load, pick?)` (used by App only):
- `preload()` loads the chunk once; a call while it loads returns the same promise; resolves at once
  when loaded. It **rejects** with the load error (callers that fire and forget must `.catch`); the
  next `preload()` after a failure tries again.
- A retry first re-runs `load()`. If that fails again and the error message names a module URL
  (Chromium 153 answers a repeated import of a failed URL with the cached failure: measured), it
  imports that URL once more with `?lazy-retry=<n>` and reads the component with `pick`. So a named
  export must use the two-argument form, `lazyView(() => import("./x"), (m) => m.X)`, not a
  `.then((m) => ({ default: m.X }))` mapping (a busted reload returns the raw module).
- `loaded()` is true once the component is in; `module()` returns it (the same component every time),
  else null. A module whose `pick` finds nothing rejects ("no such export"), never renders nothing.

`<LazyView view label active loader props onReady />` (rendered by App only):
- Renders **no wrapper element**: loaded, the DOM in `<main>` is exactly the eager view's.
- Not loaded at mount: renders `<p class="cs-loading"><span class="cs-spinner" aria-hidden="true"/>
  Loading <label></p>` (no role) and `<span class="cs-sr" role="status">`, empty at mount and set to
  `Loading <label>` after mount; a passive effect calls `loader.preload()` and swaps in the view with a
  plain state update (no Suspense, no 300 ms throttle). The status span is removed when the view is in.
  `lazy-view.css` gives the loading line `min-height: calc(100dvh - var(--topbar-h))` (938 px at
  1440 × 1000) when it is a child of `main` or of App's kept-view wrapper `div`.
- Loaded at mount (a preload finished, or a revisit): the view renders in the same commit as the
  place, exactly as an eager view; no fallback ever attaches.
- On the view's first commit a `Ready` layout effect (before paint, after the view's own layout
  effects) does, in order: `performance.clearMarks` + `performance.mark("view:<view>:mounted")`
  (one entry per view; a remount replaces it); if `active`: `revealLate(main#main-content)` and
  `kickScroll()`; then `onReady(view)`. It re-runs only when `view` or `active` changes (a kept view
  becoming active), never per render (`onReady` is read through a ref).
- Import failure: `EmptyPanel` with `role="alert"`, frame `<label> :: NOT LOADED`, reason
  `<label> could not be loaded.`, one action "Try again". Try again shows the loading line again,
  moves focus to the page title (`main h1[tabindex]`, the place's own focus target, visible
  throughout) and calls `preload()` (the retry above). No `data-view-ready` while failed.

`window.__unibenchLazy.loaded(view)` (installed by App at module load, in every build, dev and
preview included): true when the view's chunk is in or the view is eager; false for a lazy view not
yet loaded and for an unknown view id.

### `src/lib/motion.ts`

```ts
export function revealLate(within: Element): void;
export function useRevealLate(ref: RefObject<Element | null>, ready: boolean): void;
declare global { interface Window { __unibenchReveal?: {
  sessions: () => number; registered: () => number; observing: () => number } } }
```
Unchanged: every existing export, `CHOREOGRAPHY`, `SKIP`, `STILL`, `useScrollReveal(root, key)` and
its behaviour (reveal marks identical to HEAD on all 17 views, both motion settings, top and bottom
of page: see §7).

Session registry (module-internal, not exported): each `useScrollReveal` layout effect registers one
session `{root, key, seen, targets, onPlace, observer, observing, play, reduced}` and removes it in its
cleanup. `reduced` is fixed when the place commits; a reduced session only records `onPlace`. Late
targets join `targets`, so the session's cleanup strips them, or keeps them arrived in a view the
reader just left, exactly like the place's own.

`revealLate(within)`:
- Finds the live session whose root (`<main>`) contains `within`; **no-op** when there is none. That
  is the case in the commit that changes the place (the old session's cleanup has run, the new one
  starts after its children's layout effects): the new place's own pass takes the blocks.
- Queries `CHOREOGRAPHY` within `within` (itself included), first row wins, and skips without
  marking: elements already taken by this place (`seen`), elements under any `[hidden]` ancestor below
  `<main>` (a kept view mounting hidden, a hidden tab panel: not recorded, so a later call or the
  view's own place takes them once shown), elements inside `.frontier-lab, .continuum-host`, and
  elements of a kept view. Hosts of `.frontier-lab, .continuum-host` found inside are recorded in
  `onPlace` (so a self-revealing view first shown late is kept on leaving).
- Every new element joins `seen` and `onPlace`. Under reduced motion (the session's, or the system
  query / Motion switch now) it stops there: nothing marked, nothing pending.
- Otherwise: a `fade` block inside any taken block is dropped (the nested-fade rule); a block inside
  a block whose arrival is over (`data-grown`, i.e. 1,200 ms after it played, or released by focus)
  **rests** (C-11: content that mounts after its block revealed appears at rest); a block holding a
  slider fades (`STILL`). It reads every box first, then writes: `data-reveal`; below
  `0.92 × innerHeight` → `.reveal-pending`, observed by the session's observer (plays on scroll in,
  focus releases it at once); on screen and not a direct child of `<main>` → plays with
  `90 + min(n,10) × 55` ms from a fresh count; on screen and a direct child of `<main>` → marked, not
  played (as on a commit: those arrive with the view transition); 0 × 0 → marked, at rest.
- Synchronous (call it from a layout effect); idempotent (StrictMode's double effects take nothing
  twice; measured: every element gets `data-reveal` at most once per place).

`useRevealLate(ref, ready)`: a layout effect on `[ref, ready]` that calls `revealLate(ref.current)`
when `ready` is true and the element exists.

`window.__unibenchReveal` (dev builds only, `import.meta.env.DEV`): `sessions()` = live sessions (1 on
any settled place); `registered()` = blocks given `data-reveal` across live sessions; `observing()` =
pending blocks observed across live sessions (equals `document.querySelectorAll(".reveal-pending")
.length` on a settled place; 0 for a session that was left).

### `src/App.tsx` (PIN-LAZY regions only)

- `lazyViews` (module scope, draft lines 141-144): `{ lineage, launches }`, each
  `lazyView(() => import("./components/<folder>/<View>"))`: **default exports**. PIN-LAZY's build step
  adds `live`, `reviews`, `frontier`, `monitor` (named exports via `pick`; monitor default).
- Render sites (draft 2468-2489):
  `{view === "lineage" && <LazyView view={view} label={views.find((item) => item.id === view)!.label}
  active loader={lazyViews.lineage} props={{ onNavigate: (target) => go(target) }}
  onReady={markReady} />}` and the same for `launches` (labels "Benchmark graph", "Model releases"). The view component's props are exactly
  `{ onNavigate }`: U16/U17 may widen the views their `onNavigate` accepts (App's `go` takes any view)
  without an App change; any other new prop is a pin request on this render site.
- `readyViews: ReadonlySet<View>`; `markReady(view)` adds to it (LazyView's `onReady`).
- **`main#main-content[data-view-ready]`**: one App layout effect on
  `[mainElement, placeKey, view, readyViews]` sets it to the current view id when the view is eager or
  in `readyViews`, and removes it otherwise. So: every eager view (U13's `live` in the draft, `model`,
  `journal`, …) carries it from its place commit; a lazy view from the commit in which its content
  first commits; a revisit of a loaded lazy view at once; never a stale id (Overview never carries
  `monitor`). Views never write it.
- `exportReady: ReadonlySet<View>`; a layout effect (registered at ProductApp mount, before any view's
  passive effects) listens on `window` for `unibench:export-ready` and `unibench:export-gone`
  (detail = a valid view id string) and adds/removes.
- Header actions "Export families (CSV)" (lineage) and "Export ledger (CSV)" (launches): until
  `exportReady` has the view the button is focusable with `aria-disabled="true"` and
  `aria-describedby="export-wait-<view>"` pointing to a `.cs-sr` span "Export is available once the
  Benchmark graph view has loaded." / "… the Model releases view has loaded.", and a click does
  nothing. Once ready, both attributes and the span are gone and a click dispatches
  `unibench:export` (detail = view) synchronously. "API availability" and "Benchmark catalog" are
  unchanged.
- `window.__unibenchLazy` (module scope, draft 152-154): see LazyView above.

## 4. Events

| Event (on `window`) | From → to | `detail` | When |
|---|---|---|---|
| `unibench:export` (existing) | App header action → view | view id (`"lineage"`, `"launches"`) | click on an enabled export action |
| `unibench:export-ready` (new) | view → App | the view's id | right after the view adds its `unibench:export` listener |
| `unibench:export-gone` (new) | view → App | the view's id | in the cleanup that removes that listener |

Both new events are idempotent toggles; a view may also send `-gone` and later `-ready` itself if it
loses and regains the ability to export. Under StrictMode (dev) a mount sends ready, gone, ready;
the end state is ready.

## 5. How a view signals (U16, U17; U13 for late blocks)

**Ready (data-view-ready): nothing to do.** LazyView reports the view's first commit. Render your
first paint (C-12.1: h2, actions, table or its first rows, reserved graph box) in that commit.

**Stage: your own root.** Put `data-stage="complete"` on the view root (`.lineage`, `.launches`, the
live panel) once every deferred slice has run (C-12.6). Only the value `complete` is interface; use
any other neutral value before it (for example `staging`), never a word from the truth deny list.

**Export-ready: the same effect that adds the listener.**
```ts
useEffect(() => {
  const onExport = (event: Event) => {
    if ((event as CustomEvent<string>).detail !== "lineage") return;
    void exportFamilies(); // may await data; never assume slice A has run
  };
  window.addEventListener("unibench:export", onExport);
  window.dispatchEvent(new CustomEvent("unibench:export-ready", { detail: "lineage" }));
  return () => {
    window.removeEventListener("unibench:export", onExport);
    window.dispatchEvent(new CustomEvent("unibench:export-gone", { detail: "lineage" }));
  };
}, [/* stable deps: re-running sends gone + ready */]);
```

**Late blocks: `useRevealLate`.** Blocks present in the view's first commit need nothing (LazyView's
`Ready` hands them to the place, or the place's own pass takes them on a preloaded visit). A block
that mounts **later** (after data or an idle slice) and matches `CHOREOGRAPHY` (e.g. a
`section.cs-dither` chapter, a `.panel`):
```tsx
const ref = useRef<HTMLElement>(null);
useRevealLate(ref, derived);               // derived flips true in the commit that mounts the block
return derived ? <section ref={ref} className="lg-chapter cs-dither">…</section> : <Shell />;
```
- Pass `ready = false` until the block is really in the DOM; do not wrap content that was in the
  first commit (a second call restarts the stagger count; harmless but not identical).
- Content mounting **inside** a block that has already arrived rests by design (C-11); inside a block
  still waiting or playing it arrives with the normal rules. Marks inside a block grow on the block's
  own arrival (`.reveal-in:not([data-grown])`), unchanged.
- A block under a `hidden` ancestor (an inactive tab panel) is skipped and not recorded: include
  visibility in `ready` (`ready = loaded && shown`) so the call runs when it is shown.
- Call it from render-time state, never from a timer: it is synchronous and must run in the commit
  that mounts the block.
- New `[data-cs-heading]` / `[data-cs-scene]` mounted late without a page-height change: call
  `kickScroll()` (from `src/cosmic`) once. LazyView already kicks on the view's first commit.

## 6. What specs wait on (R-20)

1. `page.locator('main[data-view-ready="<view>"]').waitFor({ state: "attached" })` before any enable
   or arrival check.
2. The view root's `[data-stage="complete"]` before audits, `reducedMotionPass`, `sampleFrames`,
   keyboard paths and table counts.
3. Export: click the action normally; Playwright's actionability treats `aria-disabled="true"` as not
   enabled and waits. To assert the gate, read `aria-disabled` / `aria-describedby`.
4. Performance: `performance.getEntriesByName("view:<id>:mounted")[0].startTime` (R-18).
5. Preload: `window.__unibenchLazy.loaded("<view>")` (hover-to-preload arrives with the build step,
   see §8; in the draft only a visit loads a chunk).
6. Never a fixed delay; never `role=status` text "Loading …" as a readiness signal (it is removed
   when the view is in).

## 7. Verified on the draft (28 Oct 2026, load < 1)

All in a port-free scratch worktree at HEAD 970660e + the draft files (no servers; Playwright served
the builds through `page.route`). Scripts:
`/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/pinlazy-exp/scripts/`.
- `npx tsc -b`: clean. `npx vitest run`: 44 files, 792/792 (786 at HEAD + 6 new).
- `npx vite build` + `node scripts/check-budgets.mjs`: every row ok. Entry JS 451,366 B gz (HEAD
  449,698; +1,668), initial 613,733 (HEAD 612,065), every-page CSS 745,350 B (HEAD 745,190; +160;
  **388 B headroom** to 745,738), lineage / launches chunks 626 / 612 B gz.
- Production build, `check-prod.mjs` 19/19: cold `?view=lineage` with the chunk held: no
  `data-view-ready`, loading line without role reserving 938 px, status "Loading Benchmark graph",
  `__unibenchLazy.loaded` false / eager true / unknown false, export action aria-disabled + described,
  a click dispatches nothing; on release: `data-view-ready="lineage"`, status removed, one mount mark,
  export enabled and heard by the view; dashboard ready at once; rail to launches and back, revisit
  commits with the place (no fallback); aborted chunk → alert + Try again → view renders, focus on the
  visible h1; reduced (switch) cold lineage marks nothing.
- Development build (React StrictMode), `check-dev.mjs` 9/9: one session per place, every element
  written `data-reveal` at most once per place (cold lineage, cold launches by rail, loaded revisit,
  Agent monitor), `observing()` = pending count after leaving lineage, Overview never
  `data-view-ready="monitor"`, monitor revisit rests, Try again reloads under `?lazy-retry=1`.
- Late blocks (dev build with a scratch-only `window.__revealLate` hook, never in the main tree),
  `check-late.mjs` 9/9: on-screen late block plays at 90 ms; below the fold waits and is observed,
  arrives on scroll; idempotent; nested late panel registers; inside an arrived block rests; focus
  releases a late pending block; the place's cleanup strips late blocks; Motion switch turned on after
  the commit marks nothing.
- Reveal parity HEAD build vs draft build (`parity.mjs`), 17 views × top/bottom × motion on/reduced:
  identical except lineage/launches, where the draft now registers the late-mounted stub
  `section.panel` (`data-reveal="rise"`, a direct child of `<main>`, not played: as a synchronous
  commit would), and one live price card whose grow timer (280 + 1,200 ms) straddles the 1,500 ms
  sample on both builds (identical delays, both grown at 3.5 s).
- Not run here (no ports were assigned to this step): the Playwright smoke set and the reveal specs.
  They run in PIN-LAZY's build step and in each view unit's clean copy.

## 8. Not in the draft (PIN-LAZY's build step; do not depend on it yet)

- `intentProps(view)` preload on rail buttons, the mobile drawer, `.view-tabs` and the header actions
  "Plan a task", "Fetch official data", "Explore releases".
- live, reviews, frontier, monitor behind `LazyView` (kept views in App's `<div hidden>` with
  `active={view === …}`); until then `live` is eager and ready at its place commit.
- `scripts/check-budgets.mjs` lazy CSS caps per dynamic entry and arrival-JS caps; the
  `vite.config.ts` rule line; the `docs/COSMIC.md` paragraph; `reveal-*.spec.ts`; P-LAZY-1 / P-LAZY-2.
- Budget consequence: in the draft every-page CSS has 388 B of headroom, so an eager restyle (U13's
  `live.css`) cannot pass the every-page CSS budget on the draft alone; per the 23 Oct ruling it waits
  for PIN-LAZY's commit (live.css leaves every page). U16/U17 sheets are lazy already (import your page
  sheet and component sheets from your view; `main.tsx` no longer imports them).

## 9. Known limits

- The cache-busting retry needs the error to name the module URL (Chromium and Firefox do; Safari
  says only "Importing a module script failed.", so there a retry is a plain re-import). A failed
  dependency chunk (not the view's own) cannot be busted from the top.
- `__unibenchLazy` ships in production too (a read-only function on `window`; a preview build cannot
  be told apart from production).
- A view whose own root element matches `CHOREOGRAPHY` and is a direct child of `<main>` (the U0
  stubs' `section.panel`) is marked and not played, as on any commit; give the view a plain root if it
  should arrive (put `.cs-dither` on its chapters, not on the root).
