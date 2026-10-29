# Critique of SPEC.md: accessibility, performance, testability (HEAD e26b58f, 28 Oct 2026)

I read SPEC.md as an independent judge, through one lens: keyboard paths, focus, reduced motion, contrast,
table and list equivalents, how much each lazy view costs on arrival, budgets, the PIN-LAZY design against
`useScrollReveal` and the specs that pin arrivals, and whether each acceptance criterion can be tested
without timing races. I checked the claims against the code, the data and fresh measurements. Nothing in
`/home/user/Unibench-YC` was edited, built or run. `git status` was clean before and after.

**Count: 2 blocker, 12 major, 9 minor (23 findings).**

## How the numbers were measured

All scratch evidence is in
`/tmp/claude-0/-home-user-Unibench-YC/206da187-6d34-5b69-bd09-cb2078c277f4/scratchpad/a11yperf/`.

**Copies.** Each copy was taken with `git archive HEAD`, so the repository's `.git` was not touched.
- `head/`: HEAD itself.
- `lazy4/`: HEAD with AgentMonitor, FrontierLab, LiveSources and ReviewWorkspace behind `React.lazy` and
  `<Suspense>`, the way §3.1 specifies.
- `lazy4p/`: like `lazy4`, but `main.tsx` waits for the first view's chunk before the first render.
- `lazy4s/`: the same chunks with no Suspense. The fallback is replaced by a `setState` once the import
  resolves.

**Method.**
- Each copy was built with `vite build` (harness config) and served by `vite preview` with its own backend
  on ports 4517/4518, 4527/4528, 4537/4538 and 4547/4548. All of them have been stopped.
- Scripts: `measure.mjs` (CDP metrics, long tasks, CLS, whether a fallback appeared), `arrival.mjs`
  (manifest closure per lazy entry), `svgfocus.mjs`, `hiddenmount.mjs`, `strict.mjs`.
- Results: `deep.jsonl`, `deep3.jsonl`, `deep4.jsonl`, `click.jsonl`, `explore2.jsonl`; `summ.py`
  summarises them.
- Conditions: 1440 × 1000, a fresh browser per run, copies interleaved, `nice -n -10`/`-15`, machine load
  0.1-2.1 on 4 CPUs.

**Budget numbers (check-budgets on each build).**

| | HEAD | lazy4 (4 views lazy) |
|---|---|---|
| Entry JS gz | 449.7 kB | 390.3 kB (−59.4) |
| Initial JS gz | 612.1 kB | 552.6 kB |
| CSS on every page | 745.2 kB | 609.3 kB |
| Lazy CSS of live / reviews / frontier / monitor | on every page | 29,211 / 29,835 / 35,768 / 41,054 B |

**Arrival cost per lazy view.** JS is the gzip of the dynamic entry's own chunk plus its static imports
that are not already loaded. CSS is raw.

| View | JS gz | CSS raw |
|---|---|---|
| LiveSources | 12.4 kB | 29.2 kB |
| ReviewWorkspace | 13.1 kB | 29.8 kB |
| FrontierLab | 15.5 kB | 35.8 kB |
| AgentMonitor | 22.6 kB | 41.1 kB |
| lineage stub | 0.6 kB | none |
| launches stub | 0.6 kB | none |

- **After U16, lineage also pulls** `families.json`, which is 178,839 B raw and 32,114 B gzip, in its own
  `families` chunk.
- **After U17, launches also pulls** the `releases` chunk (4.7 kB gz), `release-ledger` (49.9 kB gz) and
  `release-index` (8.4 kB gz).

**Cold deep link, at HEAD.**
Medians of 5 runs, in ms. "Content" means the time until the view's root element is attached. "Longest"
is the longest main-thread task.

| Page | h1 | Content | Longest task |
|---|---|---|---|
| lineage stub | 431 | 691 | 171 [155-191] |
| launches stub | 447 | 662 | 176 [155-226] |
| monitor | 502 | 560 | 173 |
| reviews | 458 | 490 | 157 |
| frontier | 578 | 616 | 217 |
| live | 686 | 766 | 299 |
| dashboard | 687 | 777 | 311 |
| explore | 525 | 563 | 535 |

---

## Findings

### 1. [blocker] §3.1 Work 2, 3 and 6; A-LAZY-5, -8, -10, -11; R-20. The ready signal and late choreography break when a kept view mounts hidden, and on every revisit

**Problem.** Two parts of the spec do not fit together:
- `LazyView`'s `Ready` layout effect sets `main.dataset.viewReady = view` and calls `revealLate(main)`
  unconditionally.
- Item 3 says the attribute "is removed when the place changes", and App sets it only for eager views.

The Frontier lab and the Agent monitor do not mount the way the spec assumes:
- On a rail click, App mounts the view inside its `<div hidden>` while the place is still the old one. Only
  after that does the view transition switch places.
- On a revisit, nothing mounts at all, so `Ready` never runs again.

**Evidence.**
- `src/App.tsx:655-656` sets `setFrontierVisited` / `setMonitorVisited` in `go()` before
  `withViewTransition` (681). The `startViewTransition` callback runs a frame later.
- Measured at HEAD (`hiddenmount.mjs`, 2/2 runs): on a rail click to Agent monitor, `.mission-command`
  attaches while `main[data-workspace="dashboard"]` is set, inside a `[hidden]` ancestor, with
  `html[data-vt="forward"]`. The existing test comment at `tests/e2e/reveal-revisit.spec.ts:276-280` says
  the same.
- What happens with a preloaded LazyView, which is the path A-LAZY-10 asks for: the view's content and its
  `Ready` effect commit in that dashboard commit.
  1. `main.dataset.viewReady = "monitor"` is written while the place is the dashboard.
  2. `revealLate(main)` finds the dashboard's session. Following HEAD's code, it sets `data-reveal` on all
     targets (`src/lib/motion.ts:489`) before reading boxes (515). It then skips the hidden 0×0 boxes
     (520) and appends them to that session's `targets`.
  3. At the place change, the dashboard's cleanup deletes the attribute (`motion.ts:684-688`).
  4. The monitor's own session writes it again. So A-LAZY-8 ("data-reveal at most once") fails on exactly
     the path A-LAZY-10 tests.
  5. Item 3 then deletes the ready attribute, App does not set it for a lazy view, and `Ready` does not
     re-run. `main[data-view-ready="monitor"]` never appears on that visit.
- Revisits are the same, every time. Item 3 deletes the attribute and nothing re-sets it, so every spec
  that waits on R-20's signal after a revisit hangs. `reveal-revisit.spec.ts:203-269` does two round trips;
  `overview.spec.ts:335-360` does one.
- An ordering trap: in a synchronous (preloaded) commit, the child `Ready` layout effect runs before App's
  parent layout effect. An App effect written as "set it for eager views, else delete it" erases what
  `Ready` just set.

**Change.**
- App owns the attribute. Keep a `readyViews: Set<View>` state that `onReady(view)` adds to. One layout
  effect on `[placeKey, readyViews]` sets `main.dataset.viewReady = view` only when the view is eager or
  `readyViews.has(view)`, and deletes it otherwise.
- `LazyView` receives `active = (view === currentView)` and calls `revealLate` only while active.
- `revealLate` skips every element for which `hiddenViewOf(el, root)` is not null. It does not mark it,
  record it in `onPlace`, or add it to `seen`. The place's own `useScrollReveal` takes those blocks when
  the view is shown, exactly as at HEAD.
- New tests:
  - "a preloaded rail click to Agent monitor plays each block once": one `animationstart` per block, using
    the `recordArrivals` pattern at `reveal-revisit.spec.ts:128-146`.
  - "Overview never carries `data-view-ready="monitor"`".
  - "revisits of monitor and frontier set `data-view-ready`".

### 2. [blocker] §3.1 Work 2; A-LAZY-16; R-17; §6.5. With Suspense, content arrives 100-240 ms later than HEAD, and the parity gate cannot see it

**Problem.** React 19.2.8 holds back the commit of a Suspense boundary's content for at least 300 ms after
its fallback was shown. Every cold visit to a lazy view therefore shows content later than HEAD's eager
render. R-17's metrics are h1, the first enabled header action, TaskDuration, LayoutCount,
RecalcStyleCount and the longest task. All of them hold or improve with a smaller entry, so A-LAZY-16
passes the regression. CLS also rises, and CLS is not measured either.

**Evidence.**
- `node_modules/react-dom/cjs/react-dom-client.production.js:10791-10794`:
  `globalMostRecentFallbackTime + 300 - now()`. Also `react-dom-client.development.js:27346`:
  `FALLBACK_THROTTLE_MS = 300`.
- Cold deep link, medians of 5 (`deep4.jsonl`): time to content in ms, then CLS.

  | View | HEAD | Suspense (lazy4) | State swap (lazy4s) | CLS: HEAD / lazy4 / lazy4s |
  |---|---|---|---|---|
  | frontier | 604 | 710 | 605 | 0 / 0.056 / 0.056 |
  | live | 832 | 751 | 584 | 0.006 / 0.086 / 0.086 |
  | monitor | 591 | 688 | 536 | 0 / 0.057 / 0.057 |
  | reviews | 544 | 719 | 485 | 0 / 0.045 / 0.045 |

  h1 arrives earlier in both lazy builds (412-519 ms against 512-766 ms at HEAD).
- Rail click from Overview, not preloaded, medians of 4 (`click.jsonl`): time from click to content in ms.

  | View | HEAD | Suspense (lazy4) | State swap (lazy4s) |
  |---|---|---|---|
  | frontier | 306 | 460 | 329 |
  | live | 379 | 592 | 324 |
  | monitor | 285 | 416 | 276 |
  | reviews | 242 | 484 | 248 |

  In the same runs the longest task and TaskDuration fall, so R-17 reports an improvement.
- Waiting for the chunk before the first render (`lazy4p`) gives content parity and CLS 0. But reviews'
  h1 then moves 475 → 535 ms, which fails R-17's h1 rule. So the rule as written rewards the slower design.
- The CLS comes from the one-line fallback. When the view replaces it, the footer jumps
  (`App.tsx:2441`).

**Change.**
1. The top-level `LazyView` does not use Suspense:
   - `const [Mod, setMod] = useState(() => loaded() ? mod : null)`.
   - While it is null, render the existing fallback.
   - `useEffect(() => { if (!Mod) preload().then(() => setMod(() => mod), setError) })`.
   - The error state renders the `EmptyPanel`. The `Ready` layout effect lives in the loaded branch.

   A plain state update is not a Suspense retry, so React does not hold it back. The `lazy4s` numbers above
   show the result.
2. Add to R-17 and §6.5:
   - "navigation → `main[data-view-ready="<view>"]`" and "click → `data-view-ready`" as parity metrics;
   - CLS (sum of `layout-shift` entries without recent input), allowed up to HEAD + 0.01.
3. The fallback reserves the view's height, so the footer does not jump. For example
   `.main-content > .cs-loading { min-height: calc(100dvh - var(--topbar-h)) }`, in a PIN-LAZY sheet.
4. A-U16-11 and A-U17-13's "HEAD stub + 100 ms" bound is taken on the PIN-LAZY HEAD. The e26b58f stub's
   time to h2 includes the hold: lineage h1 431 → h2 691 ms.

### 3. [major] R-17; §6.4. The parity rule has no statistic, so the same build passes or fails by noise, and PIN-LAZY fails its own count rule

**Problem.** Four things are undefined: the statistic, the tolerance for "its longest task is above HEAD's
longest", the number of rounds, and how counts are compared.

**Evidence.**
- explore is unchanged by lazy4 apart from the entry split. Two rounds gave opposite verdicts:
  - Round 1, n=5: TaskDuration median 1470 → 1560 ms (+6.1 %, +90 ms), longest 535 → 575 ms. That fails
    R-17.
  - Round 2, n=6 (`explore2.jsonl`): TaskDuration 1487.5 → 1458 ms, which passes. Longest median
    544.5 → 562, but max 584 → 593, which fails if maxima are compared.
- Monitor cold deep link, RecalcStyleCount over three rounds: 82 → 90, 85 → 88, 81 → 88. Under "more than
  5 % and more than 5 counts" that fails 2 of 3 rounds.
- Frontier rail click, RecalcStyleCount: 78.5 → 89.5.

**Change.** Define the rule:
- Each metric is the median of at least 6 interleaved runs per copy.
- A timing regresses only when the unit's median is above HEAD's median by more than max(5 %, 30 ms) and
  also above HEAD's maximum, that is, outside HEAD's own spread.
- Counts use max(10 %, 10 counts) under the same "and above HEAD's maximum" condition.
- The longest task is compared the same way, median of per-run longest, never maximum against maximum.
- A borderline result is re-run once with 12 runs per copy.
- Report maxima and the load average for information.

### 4. [major] R-18; C-12.3; A-U16-11, A-U17-13, A-U13-12. On a cold deep link, "longest task < 200 ms, max of 6 runs" measures App's boot

**Problem.** On a cold deep link, the longest task is mostly the entry evaluating and the shell's first
render, before the view's own work. The view does not own that cost.

**Evidence.**
- At HEAD, the 51-line launches stub already reaches 226 ms in 1 of 5 runs (median 176). The lineage stub's
  median is 171, which leaves U16 25-45 ms it does not control.
- At HEAD, frontier (217), live (299), dashboard (311) and explore (535) are all above 200 ms.
- After PIN-LAZY, the four views fall under R-18. Their lazy medians are 155-172 ms, but their maxima reach
  213-215 (monitor, reviews), so "max < 200" fails because of render code PIN-LAZY does not own.

**Change.**
- LazyView marks `performance.mark("view:<id>:mounted")`. R-18 counts only long tasks that start after it.
  Rail-click arrival can be measured as well (HEAD's longest there is 88-196 ms).
- The statistic is the median of per-run longest < 200 ms, with the maximum reported (or a maximum below
  250 ms).
- For the four PIN-LAZY views, R-18 becomes "not above HEAD" (R-17), not an absolute 200 ms.

### 5. [major] R-13, C-6; A-U16-8/10, A-U17-12, A-U13-11. Focus rings are not painted on SVG targets, and the audit cannot tell

**Problem.** The shared ring is drawn with `box-shadow`, which SVG content never paints. `focusAudit`
still reports a ring, because it only checks the computed style. This affects the graph (U16), the
timeline (U17) and the retirement axis (U13).

**Evidence.**
- `src/polish.css:295-300`:
  `.design-v2 :is(button, a, [role="button"], select, input, summary):focus-visible { outline: none; box-shadow: var(--focus-ring); }`.
- `svgfocus.mjs`, in the test Chromium, on a focused `<g tabindex="0" role="button">`:
  - With that rule: the computed box-shadow is the ring
    (`rgb(14, 8, 4) 0 0 0 2px, rgb(255, 208, 138) 0 0 0 4px`), and **0** cream pixels are painted.
  - With `outline: 2px solid #ffd08a; outline-offset: 2px`: **368** cream pixels.
- `focusState().ring` (`tests/e2e/helpers/audit.ts:1127-1129`) is true whenever the computed box-shadow is
  not `none`.

**Change.**
- Add a recipe C-6a: a focusable SVG target shows focus with
  `outline: 2px solid var(--lock); outline-offset: 2px` on the target (or a visible TargetLock reticle drawn
  around it), never with box-shadow.
- Each view sheet that has SVG targets carries `.<view> svg :focus-visible { outline: …; box-shadow: none }`
  at higher specificity, with no `!important`.
- Each unit's e2e proves the ring by pixels: `amberPixels` over the focused target's box, 0 before focus and
  more than 0 after. Or: the reticle's box contains the target's box, and the reticle is visible.
  `focusAudit().ring` alone is not proof.

### 6. [major] C-14 against R-12; A-U16-10, A-U17-12. Marks dimmed to .35 fall below 3:1

**Problem.** C-14 dims filtered-out marks to opacity .35 or more. R-12 requires 3:1 for informative marks,
and `contrastOf` composites opacity (`audit.ts:1416`). With any filter on, the audit either fails, or is run
only unfiltered, which is a vacuous pass.

**Evidence.** Measured against `--bg #0e0804` (`tokens.css:50`), for the 14 ontology inks plus unresolved
`#bcc9d8`:

| Opacity | Contrast range |
|---|---|
| .35 | 1.88-2.32 : 1 |
| .50 | 2.72-3.56 : 1 |

The lowest opacity at which all 15 stay at 3:1 or more is **.55**. Filters that would trigger this include
"Only families with versions", the domain chips, U17's provider filter and U13's filters.

**Change.** Choose one:
- Dim to opacity .55 or more, and write that number into C-14.
- Or declare dimmed marks non-informative while they are dimmed: they carry `data-dimmed`, lose their tab
  stop and tip, and the words line names what is dimmed. The spec then writes `:not([data-dimmed])` into
  the contrast scope itself, so the exemption is the spec's decision, not a builder's weakening.

Either way, the e2e audits the unfiltered state and one filtered state.

### 7. [major] R-20, A-LAZY-11; A-U16-10, A-U17-12; C-12. The ready signal fires before staged work finishes, so audits read a partial view

**Problem.** `data-view-ready` is set at the first commit, and U16 and U17 stage the rest of their work
after it. An audit that waits only on that signal reads a half-built view. That is the vacuous pass R-20
forbids.

**Evidence.**
- U16's first paint (§3.2 arrival plan) has 40 of 363 rows and "Preparing the graph". The other rows come
  in chunks of 80, the SVG after idle slices, and chapters 02-04 "within 1.5 viewports or at idle". §3.3
  does the same for the ledger.
- `reducedCheck` (`audit.ts:1156-1204`) also fails when a probe changes over three frames, and staged rows
  do change.

**Change.**
- The view root carries `data-stage="complete"` once every deferred slice has run: the graph laid out and
  focusable, every table row rendered, chapters derived. Idle work gets a deadline, for example at most 2 s
  after ready.
- The graph carries `data-graph-ready` when it becomes focusable (C-12.4).
- Specs wait on `data-view-ready` for enable and arrival tests only. Audits, `reducedMotionPass`,
  `sampleFrames`, keyboard paths and table counts wait on `data-stage="complete"`.
- A-U16-11's "full table within 2 s" becomes navigation → `data-stage="complete"`.

### 8. [major] A-LAZY-10; §3.1 Work 4; §6.5. The preload test is a race

**Problem.** Nothing tells the test that the preload has finished, so whether the fallback appears depends
on timing.

**Evidence.**
- Playwright's `click()` hovers and presses within milliseconds.
- e2e runs on the dev server (`playwright.config.ts` webServer is `npm run dev`). There, a lazy module graph
  is transformed on its first request.
- §6.5's "hover the rail button 200 ms first" assumes the chunk arrives within 200 ms.

**Change.**
- A probe in dev and preview: `window.__unibenchLazy.loaded(view)`, or `data-preloaded` on the rail button
  once the import has resolved.
- The test hovers or focuses, waits for `loaded("monitor")`, clicks, then asserts that no `p.cs-loading`
  ever attached, using a MutationObserver installed by `addInitScript`.
- §6.5 waits on the same probe instead of a fixed 200 ms.

### 9. [major] A-LAZY-13, A-LAZY-14. The computed-style dumps are not deterministic as specified

**Problem.** The listed properties include `opacity`, `transform`, `width` and `height`. A fresh load and a
return differ for reasons that have nothing to do with stylesheet order.

**Evidence.**
- On a fresh load the title decodes on the first visit only (`useDecode`, `App.tsx:927`). The rail
  indicator slides. The nav scan and `TitleCursor` replay per place. Reveals run, the Ticker moves, and
  LiveSources polls.
- After a visit, frontier and monitor stay mounted inside `main` under `<div hidden>`
  (`App.tsx:2291-2298`, `2335-2339`). So "every element in dashboard main" is a different set on the return.
- A-LAZY-13 is a committed spec. It must fit the default 30 s with no `test.setTimeout` (R-19).

**Change.**
- Run under the Motion switch, after `document.fonts.ready`, after `data-view-ready` /
  `data-stage="complete"`, and once `document.getAnimations().length === 0`.
- Mock `/api/**` and freeze the clock with `page.clock.install`.
- Exclude `[hidden]` subtrees, `[aria-hidden="true"]` decoration and the ticker.
- Key elements by a stable path (tag, id or testid, nth-of-type).
- LazyView renders no wrapper element, so paths match HEAD.
- Split A-LAZY-13 into one test per visited view.
- A-LAZY-14 writes `selector · property · HEAD → unit · winning rule` into the unit's notes.

### 10. [major] §3.1 P-LAZY-1 only; A-LAZY-15; R-20. Smoke tests become vacuous on the four lazy views, and some specs that reach them are not listed

**Problem.** The smoke set's overflow checks will read the fallback line instead of the view, and
A-LAZY-15 misses specs that open these views.

**Evidence.**
- `tests/e2e/shell-navigation.spec.ts:34-50` and `52-71` read `scrollWidth <= innerWidth` as soon as the
  title is in view. After PIN-LAZY, for live, reviews, frontier and monitor, that is the one-line fallback.
  So 8 overflow checks (1440 and 390) audit nothing, which R-20 counts as weakening.
- Missing from A-LAZY-15:
  - `overview.spec.ts:99-104`: Overview's primary "Plan a task" → monitor;
  - `overview.spec.ts:335-360`: a mission round trip through monitor;
  - `spatial-motion.spec.ts:69-76`: frontier under reduced motion;
  - `compare-lab-upgrade.spec.ts:2017`: the tray on reviews.

**Change.**
- Add pin P-LAZY-2 to shell-navigation (the orchestrator applies it): wait for
  `main[data-view-ready="<view>"]` to be attached before the overflow read, in both loops.
- Add overview, spatial-motion and compare-lab-upgrade to A-LAZY-15.
- State the rule that defines the list: every spec that matches `view=(live|reviews|frontier|monitor)` or
  the four rail labels.

### 11. [major] §3.2 tests: "each sector step < 30 ms in Node" adds a wall-clock bound to vitest

**Problem.** A 30 ms bound per step will fail at random under load.

**Evidence.**
- Wall-clock asserts already exist:
  - `tests/benchmark-graph.test.ts:221-223` (< 500 ms);
  - `tests/lineage-layout.test.ts:112-114` (< 200 ms);
  - `tests/model-card.test.ts:132-134` (< 1000 ms). This one failed at HEAD under load: 1269-1877 ms
    (recovered-units §0.4).
- `vitest.config.ts` runs files in parallel with no pool limit.
- The layout is about 82 ms over 15 sectors in Node. The first step also pays cold JIT. A 30 ms bound per
  step will flake in the gate's full vitest run.

**Change.**
- The unit test asserts structure only:
  - the steps cover the sectors exactly once;
  - joining the steps gives the same digest as the one-shot layout;
  - no step lays out more than one sector.
- Timing lives in the §6.5 harness: browser, preview build, median of 6.
- No new wall-clock assertion in vitest.

### 12. [major] A-U16-8. The 6× CPU-throttle proof would run as a committed e2e on the dev server

**Problem.** At 6× throttle on the dev server, the staged arrival can outlast the 7 s expect timeout. The
only fix inside the spec would be raising timeouts, which R-19 forbids.

**Evidence.**
- e2e runs on development React with StrictMode (`src/main.tsx:12-16`). The expect timeout is 7 s.
- The lost round's view had a 1.7 s task at 1×.
- At 6×, a staged arrival of several seconds will outlast 7 s expects.

**Change.**
- The committed e2e runs at 1× and waits on `data-graph-ready` (finding 7), with no fixed sleeps.
- The 6× proof is a harness run on the preview build (§6.5 with `rate = 6`, 3/3), recorded in the unit's
  notes.
- Replace "alone at load" with "alone, machine load < 4, `nice -n -15`".

### 13. [major] §3.2 keyboard path; R-13. The graph has no ARIA pattern, and the Tab path lists items that are not focusable

**Problem.** The Tab path names items that are not, and must not become, tab stops. The nodes have no role,
so `getByRole` cannot find them and a screen reader has nothing useful to announce.

**Evidence.**
- "Tab: header actions → status → h2 Universe → controls → the graph": the status line (`role=note`) and
  the h2 are not tab stops, and must not become ones.
- With 15 domain chips and 2 toggles, the graph is the 20th Tab stop after the header.
- No role is given for nodes. A `<g tabindex>` has no role, so `getByRole` cannot reach it (A-U16-8), and a
  screen reader announces it badly or not at all.
- "Escape or Backspace" makes Backspace go up a level. Backspace means "go back" in browsers, and it
  collides with typing in any field that gains focus.

**Change.**
- The SVG is `role="group"` with an `aria-label` naming the level.
- Each node is `role="button"`, using the SVG focus rule from finding 5, with `aria-describedby` pointing to
  the Key. Alternatively, use a tree pattern: `tree` / `treeitem` with `aria-level` and `aria-expanded`.
- The domain chips are one `role="toolbar"` Tab stop with roving focus.
- The written Tab order lists interactive stops only.
- Escape goes up a level; drop Backspace.
- Every `aria-live` line, including the level announcer, is rendered empty at mount and filled later.

### 14. [major] R-11 targets; A-U16-9, A-U17-12, A-U13-11. Graph and timeline marks against the 24 px target rule

**Problem.** The spec never says which element is the focus target, so the targets audit will measure the
small drawn mark.

**Evidence.**
- `targets()` (`audit.ts:1049-1102`) measures `button`, `[role=button]` and
  `[tabindex]:not([tabindex='-1'])` by their own box.
- `nodeRadius = 3 + 2.2·√members` (`src/lib/lineageLayout.ts:137`), so a one-record family is a 10.4-unit
  dot. The layout already reserves spacing `HIT = ceil(24·VIEW/MIN_GRAPH_PX)` (lines 26, 32). But the spec
  never says the focusable element is that hit shape.
- U17's "Charts' bars are buttons" includes the "two short bars" per provider. Nothing says what activating
  a bar does.

**Change.**
- Each focusable mark is a transparent hit shape of at least HIT (24 px at the minimum width). The hit
  shape carries the role, `tabindex` and name. The drawn mark is a child with `pointer-events: none`.
- A bar that is a button is at least 24 × 24 and does something, for example filter the table to that
  period. Otherwise it is not a button, and the `dl` or table carries its value.
- No `exempt` selector is used in these audits.

### 15. [minor] §3.1 Work 5. Disabling the header actions

**Problem.** A natively disabled button leaves the Tab order, and its `title` is not reliably announced
(and touch users never see it). The view also adds its export listener in a passive `useEffect`
(`src/components/lineage/BenchmarkGraphView.tsx:20-29`), while `Ready` reports from a layout effect.
Enabling on `Ready` therefore relies on React flushing passive effects before the re-render.

**Change.**
- Keep the button focusable with `aria-disabled="true"` and an `aria-describedby` pointing to the
  fallback's status words, and ignore clicks while not ready.
- Enable it when the view calls `registerExport(view, fn)` from the same effect that adds its listener.
- §6.5 then checks `aria-disabled`, not `disabled`.

### 16. [minor] R-11. "Data cells ≥ 14px; body ≥ 15px" is checked by no helper

**Problem.** No helper checks these numbers, and some recipes use smaller text.

**Evidence.**
- `textFloor` checks 12 px (`audit.ts:1462`).
- `readability.spec.ts` flags labelled controls under 14 px (45) and requires body ≥ 14 (82, 242).
- `.cs-table td` is `--type-data` 14px (`primitives.css:368`, `tokens.css:155`), but `th` is
  `--type-label` 12px.
- C-16's tips and the status lines are 12px.

**Change.**
- Define "data cell" as `.cs-table td`. Each unit's e2e asserts a computed font-size of at least 14 for
  `td` in its own tables.
- Say that body 15 is the design token (`--type-body`, `tokens.css:153`) and that the test floor stays
  readability's 14.

### 17. [minor] R-15. "Same items and words" cannot be checked as written

**Change.** Write a check per unit, run after `data-stage="complete"`:
- **U16.** The `[data-family]` ids of the graph targets (or of OutlineList) equal the
  `#lg-every tbody tr[data-family]` ids (363). Precedes order shows in each row's Versions words.
- **U17.** The `data-release` ids of the timeline marks equal the table rows that have a placed date under
  the same toggles.
- **U13.** The ids of the axis marks equal the dated rows of the "Retirement dates" table.

### 18. [minor] Budgets. The real arrival cost of a lazy view is not reported

**Problem.** The per-view chunk budgets leave out the data chunks each view pulls in, so the real arrival
cost is never reported or capped.

**Evidence.**
- `chunks[name]` (`scripts/check-budgets.mjs:110-114`) counts only the named chunk. Data files go to their
  own manual chunks (`vite.config.ts:43-48`).
- Real arrival cost:
  - lineage: its chunk plus about 32 kB gz of `families`;
  - launches: its chunk plus about 63 kB gz (releases 4.7, release-ledger 49.9, release-index 8.4).
- R-22 says `src/lib/releases.ts` is "in the entry through Overview/Hero.tsx". It is not: it is a dynamic
  import (`src/components/overview/Hero.tsx:63`) and its own `releases` chunk (`isDynamicEntry` in the HEAD
  manifest).

**Change.**
- check-budgets prints "arrival JS per lazy view": the gzip of the dynamic entry's static-import closure
  minus the initial set (the same closure as lazy CSS).
- Cap it:
  - for the four views: measured + 25 % (12.4 / 13.1 / 15.5 / 22.6 kB gz today);
  - lineage: for example ≤ 110 kB gz;
  - launches: for example ≤ 130 kB gz.
- Correct R-22.

### 19. [minor] A-LAZY-2's expected numbers

**Evidence.**
- Entry gz falls by **59.4 kB** (449.7 → 390.3), not "≈ 64". Initial JS falls 612.1 → 552.6.
- Every-page CSS: 609.3 kB, which matches the spec's "≈ 609".
- Lazy CSS: 29,211 / 29,835 / 35,768 / 41,054 B. The caps (+25 %, rounded up to a whole kB) are therefore
  37 / 38 / 45 / 52 kB.

**Change.** Correct "≈ 64" to "≈ 59", and print the four caps in the spec so checkers can compare.

### 20. [minor] A-LAZY-9, A-LAZY-12, error boundary. Three things the tests cannot observe

**Change.**
- **A-LAZY-9.** "Observer disconnected" cannot be seen through `sessions()` / `registered()`. Add
  `observing()`: the number of pending targets observed across sessions, 0 for a session that was left.
- **A-LAZY-12.** The disabled window can be shorter than one frame. Hold the chunk with `page.route` until
  the disabled assertion passes, then release it.
- **Error boundary.** It has no criterion. Add A-LAZY-18:
  1. Abort the chunk once.
  2. Expect `role=alert` with "<label> could not be loaded." and "Try again".
  3. Restore the route and press Try again.
  4. Expect the view to render, `data-view-ready` to be set, and focus to stay on a visible element.

  Prove that a failed `import()` really retries. If the engine caches the failure, retry with a
  cache-busting query.

### 21. [minor] §3.1 Work 4. Preload on intent covers only the rail

**Problem.** Lazy views are also reached from other controls:
- the mobile drawer (`App.tsx:1396`), the only workspace navigation at 390 px;
- `.view-tabs` (1784);
- "Plan a task" (1648, Overview's primary action) → monitor;
- "Fetch official data" (1631) → live;
- "Explore releases" (1636) → frontier;
- Journal figures, through `unibench:open-destination` → live.

Also, preload on focus means a keyboard user who Tabs through the rail loads all four sheets (136 kB) and
64 kB gz of JS. After that, A-LAZY-13's "after visiting" is the same state as "after Tabbing through the
rail".

**Change.**
- One `intentProps(view)` helper, spread on every control that opens a lazy view.
- A-LAZY-10 covers the rail, the drawer and "Plan a task".
- A-LAZY-13 adds an "after Tab through the rail" case.

### 22. [minor] §3.1 Work 6. Which reduced-motion state a late block follows

**Problem.** At HEAD, a session under reduced motion returns before it creates its observer and focus
listeners (`motion.ts:476-477`). If the Motion switch changes between the place commit and the chunk's
arrival, `revealLate` has no observer or `play` to use.

**Change.**
- `revealLate` follows the session's `reduced` flag, captured when the session was created. A reduced
  session only records `onPlace`.
- Add a test: hold the chunk, toggle the switch, release the chunk. Expect nothing pending and nothing at
  opacity below 1.

### 23. [minor] Loading words are not reliably announced

**Problem.** The fallback `p.cs-loading[role=status]` is inserted already holding its text. Screen readers
usually announce only changes inside a live region that already exists. Nothing announces that the view
has arrived.

**Change.**
- Use one persistent `role=status` region, empty at mount. It receives "Loading <label>" after mount, and
  "<label> loaded" (or nothing) once the view is ready.
- Apply the same rule to U16's "Preparing the graph" and to the level announcer.

---

## Appendix A. Testability sweep of the criteria in this lens

| Criterion | Verdict | Finding |
|---|---|---|
| A-LAZY-1, -3, -4, -17 | Testable as written (A-LAZY-3 by spawning `node scripts/check-budgets.mjs --dist <fixture>`) | — |
| A-LAZY-2 | Testable; expected entry delta is wrong | 19 |
| A-LAZY-5, -10 | Testable on cold paths; the preloaded rail path breaks by design and is a race | 1, 8 |
| A-LAZY-6, -7 | Testable (existing reveal-revisit 437-529 pattern) | 22 |
| A-LAZY-8 | Testable. StrictMode is not a problem: measured on the dev server, the 24 Overview blocks and 2 monitor blocks each get `data-reveal` once, because `main` is null at StrictMode's mount. It fails on the hidden-mount path. | 1 |
| A-LAZY-9, -12 | Need a probe or a held chunk | 20 |
| A-LAZY-11 | Fails on revisits and hidden mounts as designed | 1 |
| A-LAZY-13, -14 | Not deterministic as written | 9 |
| A-LAZY-15 | Incomplete; smoke checks become vacuous | 10 |
| A-LAZY-16 | Blind to content time and CLS; statistic undefined | 2, 3 |
| A-U16-8 | Needs an ARIA pattern and a ready signal; the 6× proof belongs in the harness | 12, 13 |
| A-U16-9, A-U17-12, A-U13-11 | Targets, SVG focus, dimmed contrast and staging must be specified first | 5, 6, 7, 14 |
| A-U16-10 | Same, plus `reducedMotionPass` probes during staging | 5, 6, 7 |
| A-U16-11, A-U17-13 | Longest-task scope and baseline undefined | 2, 4 |
| A-U16-12, A-U17-14 | Testable; the chunk caps leave out the data the view pulls | 18 |
| A-U13-12 | Testable once R-17 is defined | 3 |

## Appendix B. Spec claims verified as correct

- **Budget table.** Every-page CSS 745,190 B. Lineage / launches chunks 586 / 570 B gz. cosmic-field /
  cosmic-forge 8,774 / 3,206 B. `src/cosmic/**` CSS lines 1,735. families.json 178,839 B.
- **Manifest keys.** The lazy entries' manifest records carry `src`: `src/components/lineage/BenchmarkGraphView.tsx`
  (name `lineage`), `src/components/launches/ModelReleasesView.tsx` (`launches`), and the four views'
  paths. The cosmic-field record's key is `_cosmic-field-*.js` and it has no `src`. So "caps keyed by src,
  falling back to the chunk name" works.
- **Sheets.** A sheet imported by a lazy view stays out of the every-page set. The four views' sheets leave
  every page, as claimed (every-page CSS 609.3 kB).
- **Keyboard shortcuts.** App's global keys (`App.tsx:1058-1086`) do not collide with the graph's arrows,
  Home, End and Enter. Escape only closes dialogs and the drawer.
- **Colour tokens.** Against `--bg`: `--missing` 5.47:1, `--line-mark` 3.83:1, `--muted` 8.43:1,
  `--lock` 13.88:1. R-12's line-mark choice holds.
