# Pin requests from PIN-LAZY (interface draft, 28 Oct 2026)

Raised while drafting the frozen interface (`.cache/redesign/build/PIN-LAZY/INTERFACE.md`).
Each is needed for PIN-LAZY's own commit; the orchestrator rules on them.

## P-LAZY-3 `src/App.tsx` lines 1-9 (the React import, outside the 72-150 import region)

Why: SPEC §3.1 Work 2 moves lineage/launches from the hand-written `<Suspense>` (HEAD 2410-2428) to
`LazyView`, and the two `lazy()` calls (HEAD 143-150) to `lazyView()`. After that nothing in App uses
`lazy` or `Suspense`, and `tsc -b` fails on them (`noUnusedLocals`). The draft already carries this
hunk (it does not compile without it).

Before:
```ts
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
```
After:
```ts
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
```

## P-LAZY-4 the two U0 stubs signal export-ready (files owned by U16 and U17)

Files: `src/components/lineage/BenchmarkGraphView.tsx` (HEAD lines 27-28) and
`src/components/launches/ModelReleasesView.tsx` (HEAD lines 26-27).

Why: SPEC §3.1 Work 5 keeps the header actions "Export families (CSV)" and "Export ledger (CSV)"
`aria-disabled` until the view announces its `unibench:export` listener with
`unibench:export-ready`. The commit order is PIN-LAZY → U17 → U16, so at PIN-LAZY's commit the HEAD
stubs are still the views; without this hunk their export actions never enable, and
`cosmic-foundation.spec.ts` "the new views' header actions" (and P-LAZY-1's split export tests) wait
forever on an aria-disabled button (Playwright's click waits for `aria-disabled` to clear). U16 and
U17 replace the stubs with views that carry the same signal, so this hunk is superseded by their
commits. Exact hunks: `.cache/redesign/build/PIN-LAZY/draft-stubs.patch` (applies to HEAD 970660e).

Before (lineage; launches is the same with `"launches"`):
```ts
    window.addEventListener("unibench:export", onExport);
    return () => window.removeEventListener("unibench:export", onExport);
  }, []);
```
After:
```ts
    window.addEventListener("unibench:export", onExport);
    // App enables the header's export action only once this listener is in
    // place (SPEC §3.1 Work 5), and disables it again when it goes.
    window.dispatchEvent(
      new CustomEvent("unibench:export-ready", { detail: "lineage" }),
    );
    return () => {
      window.removeEventListener("unibench:export", onExport);
      window.dispatchEvent(
        new CustomEvent("unibench:export-gone", { detail: "lineage" }),
      );
    };
  }, []);
```

## Note for ratification (no pin needed if the reading below is accepted)

SPEC §3.1 gives PIN-LAZY "the `readyViews`/`exportReady` state and one new layout effect". The draft
adds, right after the `kickScroll` effect (HEAD line 922), the two states, the `data-view-ready`
layout effect, and a second layout effect that is the only writer of `exportReady` (the window
listener for `unibench:export-ready` / `unibench:export-gone`, Work 5), plus two small helpers
(`markReady`, `exportAction`). The header-action region (HEAD 1660-1704) gains the enable state and
one `.cs-sr` describing span per export action. Nothing else in App.tsx outside 72-150 and 2282-2440
changed.

---

# Pins from PIN-LAZY's build step (28 Oct 2026, on HEAD 970660e)

Both are SPEC §3.1 pins, applied with PIN-LAZY's commit (the orchestrator owns both spec files). Each
strengthens its spec (R-19, R-20): neither raises a timeout, removes an assertion or changes an expected
sentence. Exact hunks as git patches that apply to HEAD 970660e (`git apply --check` clean):
`.cache/redesign/build/PIN-LAZY/P-LAZY-1.patch`, `.cache/redesign/build/PIN-LAZY/P-LAZY-2.patch`; the
pinned files whole: `.cache/redesign/build/PIN-LAZY/pins/tests/e2e/{cosmic-foundation,shell-navigation}.spec.ts`
(sha256 420c55e3…a21fd6 and 24347388…48ee46). The smoke set with both pins is 134 tests (SPEC §6.2).

## P-LAZY-1 `tests/e2e/cosmic-foundation.spec.ts`

1. The per-view test (HEAD line 71) waits for the view's content before reading the ground, fonts and
   radii. Before, a lazy view (lineage, launches, and now live, reviews, frontier, monitor) was read
   while its loading line stood in for it.
   ```ts
       await open(page, view);
   +    // A lazy view's content commits after its chunk: check the view, not
   +    // its loading line (SPEC R-20).
   +    await page
   +      .locator(`main[data-view-ready="${view.split("&")[0]}"]`)
   +      .waitFor({ state: "attached" });
       await expect(page.locator("body")).toHaveCSS(
   ```
2. The "registered" test (HEAD 108-161) reads each view's first h2 from a map written one entry per line,
   so P-U16-3 and P-U17-4 each change only their own line:
   ```ts
   -    // The stub says what is missing, in words, with one way onward.
   +    // Each view's first heading, one line per view (each view's unit
   +    // changes its own line).
   +    const firstHeading = {
   +      lineage: "Arriving in this build",
   +      launches: "Arriving in this build",
   +    }[view];
        await expect(
   -      page.getByRole("heading", { level: 2, name: "Arriving in this build" }),
   +      page.getByRole("heading", { level: 2, name: firstHeading }),
        ).toBeVisible();
   ```
3. The combined header-actions test (HEAD 163-207) is split into four tests, unchanged in substance, so
   P-U16-3, P-U17-4 and P-U13-1 each touch only their own test: "the Benchmark graph's export action",
   "the Benchmark graph's destination action opens the Benchmark catalog", "the Model releases export
   action", "the Model releases destination action opens Fetch & pricing". A shared helper `nextExport`
   replaces the two inline copies of the listener promise.
4. Each export test clicks only once the action is no longer `aria-disabled` (SPEC §3.1 Work 5):
   `await expect(action).not.toHaveAttribute("aria-disabled", "true");` before the click.
   Test count: 26 → 29.

## P-LAZY-2 `tests/e2e/shell-navigation.spec.ts`

In both loops (desktop rail HEAD 34-50, mobile drawer 52-71), before the `scrollWidth <= innerWidth`
read, the test waits for the view's content (every view but `continuum`, whose header is hidden and
whose frame is checked above). Without it the overflow checks of live, reviews, frontier and monitor at
1440 and 390 would read the loading line (R-20).
```ts
     }
+    // The overflow read is of the view's content, never its loading line (SPEC R-20).
+    if (view !== "continuum") await page.locator(`main[data-view-ready="${view}"]`).waitFor({ state: "attached" });
     expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
```
(the same two lines in both loops; the file's one-line style is kept). Test count unchanged (37).

## P-LAZY-3, P-LAZY-4 (from the interface step, above): still needed at PIN-LAZY's commit

- P-LAZY-3 (the React import line of `src/App.tsx`) is in the main tree's App.tsx, which compiles only
  with it.
- P-LAZY-4 (the two U0 stubs announce their export listener): the build step's specs rely on it at
  PIN-LAZY's commit: `reveal-late.spec.ts` "the Benchmark graph / Model releases export action waits for
  its view" and P-LAZY-1's two export tests. U16 and U17 replace the stubs with views that send the
  same events (INTERFACE.md §5), so the hunks are superseded by their commits.

---

# Pin request from PIN-LAZY's resumed build step (28 Oct 2026, on HEAD 970660e)

## P-LAZY-5 (recommended, not required) `tests/e2e/monitor-upgrade.spec.ts` lines 412-415

Why: the test "the plan draws once and never redraws when a step changes state" (HEAD line 382) records
the map's layouts in animation frames for a fixed 4 s window that starts before the rail click, and its
comment describes the preloaded path ("App mounts the monitor hidden a moment before it shows it").
With PIN-LAZY the Agent monitor's code loads on first visit; on the dev server, under heavy load, the
module fetches that a cold rail click starts can outlast the 4 s window, and the test then sees no frame
at all (`new Set(layouts).size` 0, failed once in the A-LAZY-15 list run at load 21-28). It passed
alone (1 worker, `nice -n -15`, load 12-22: 27.0 s). Pointing at the rail button first, and waiting for
the chunk, makes the test exercise exactly the path its comment describes, without a fixed delay
(SPEC §3.1 risks: "Tests that need a preload wait on `__unibenchLazy.loaded`"). It removes no
assertion and raises no timeout; the cold path's arrival is covered by `reveal-late.spec.ts`
("a cold rail click to the Agent monitor plays each block once the chunk is in").

Before:
```ts
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard");
  await expect(rail("Agent monitor")).toBeVisible();
  await recordStarts();
```
After:
```ts
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard");
  await expect(rail("Agent monitor")).toBeVisible();
  // The monitor loads on first visit: pointing at its rail button loads it,
  // so the click below mounts it hidden before showing it, as above.
  await rail("Agent monitor").hover();
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __unibenchLazy?: { loaded: (view: string) => boolean };
        }
      ).__unibenchLazy?.loaded("monitor") === true,
  );
  await recordStarts();
```

## Orchestrator rulings (28 Oct 2026, 15:50 UTC)
- Decision 4: RATIFIED. frontier.css, monitor.css and modelcard/mc-diagrams.css stay on every page,
  imported by App where the two views used to be, because a late sheet wins cascade ties it loses today
  (A-LAZY-14's two causes). Identical computed styles outrank the extra 77 kB; every-page CSS 686.3 kB
  is within 745.7 kB. The all-lazy alternative needs edits by the sheets' owners (U8 frontier.css:48,
  U14 monitor.css:2084) and is logged for U8/U19.
- Decision 5: RATIFIED. The galaxy lazy-CSS cap (22 kB) is a new cap on HEAD's own lazy sheet, needed so
  the "uncapped lazy CSS" rule does not fail HEAD's code; no existing budget changes.
- A-LAZY-16 (deep:frontier, deep:explore): NOT settled by the build. The independent checker runs the
  §6.4 quiet A/B FIRST, while the machine is idle (the orchestrator holds the other builders ~25 min).
  If deep:frontier is confirmed slower than HEAD under R-17, Frontier lab stays eager (its sheet already
  is) and that change is part of PIN-LAZY's repair. deep:explore: PIN-LAZY changes no explore code; if
  it is over threshold on a quiet machine, establish the cause before ruling.
- P-LAZY-1..4: applied with PIN-LAZY's commit (P-LAZY-3: App's React import line; P-LAZY-4: the U0
  stubs announce their export listener until U16/U17 replace them).
- P-LAZY-5 (monitor-upgrade.spec.ts:382 preloads before its 4 s frame window): accepted only if the
  checker confirms the test still measures what it was written for (steady-state frame pacing, not chunk
  load), and the change is called out in the commit message.
- cosmic-shell.spec.ts:267 and :498 fail on HEAD too (wheel scroll starts over the rail): logged for U19.

---

# From PIN-LAZY's repair round 1 (28 Oct 2026, on HEAD 970660e)

No new pin; P-LAZY-1..5 are unchanged (P-LAZY-3's React import line still holds: the repair uses no
new hook). Two notes for the orchestrator:

1. **The "Note for ratification" above is simpler now.** ProductApp gains exactly one new layout effect
   (`data-view-ready`). The export-ready listener left ProductApp: it is a module-level `window`
   listener in App.tsx's import region (registered when the module runs, so earlier than at
   ProductApp's mount) that writes a module-level `exportReady` set, and the two header export actions
   are a small `ExportAction` component (same region) that subscribes to it, so an announcement
   re-renders that action only, never the whole shell (verdict round 0, quality notes 5 and 7). Events,
   attributes, words and the timing guarantee in INTERFACE.md §3-§4 are unchanged.
2. **`src/components/lazy-view.css`, a file of the frozen draft, changes after the freeze (updated
   29 Oct, resumed repair; for ratification).** The loading line no longer reserves the view's height;
   instead the footer waits with it: `.main-content > p.cs-loading ~ .workspace-footer,
   .main-content > div:not([hidden]):has(> p.cs-loading) ~ .workspace-footer { display: none }`.
   SPEC §3.1 Work 2 names the mechanism (`min-height: calc(100dvh - var(--topbar-h))` on the line) and
   its aim (the footer does not jump). The aim holds (nothing stands below a loading line, so nothing
   can jump; the footer arrives with the view as new content). The mechanism is what failed R-17: on a
   quiet machine (load 0.3-1.0, CPU busy <= 0.05, 12 interleaved runs, 29 Oct 05:47) the cold deep link
   `?view=lineage` read TaskDuration HEAD 451.0 -> 514.4 ms with the reserved height (+63.4, limit 30;
   main-thread CPU +24.6 ms, first contentful paint +32 ms) and 451.0 -> 447.9 ms without it (-3.1;
   CPU -13.7 ms), in the same round; the earlier 12-run round at load 0.9-2.4 had +102.7 with it. The
   viewport-tall placeholder made the page taller than the screen while the chunk loaded. Also fixes
   the verdict's regression outright: the stub views' CLS with classic scrollbars no longer has a
   scrollbar coming or going. INTERFACE.md (frozen) line 97 still describes the reserved height; no
   interface name, event or attribute changes, and no other unit's spec reads the line's height (grep
   of every spec for `cs-loading`: only PIN-LAZY's own). LazyView.tsx's doc comment says the same
   (a comment-only edit).
