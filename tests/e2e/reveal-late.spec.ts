import { expect, test, type Page } from "@playwright/test";
import { reducedMotionPass } from "./helpers/audit";

// Views that load on first visit (SPEC §3.1, PIN-LAZY): Benchmark
// intelligence, Frontier lab, Fetch & pricing and the Agent monitor, as
// Benchmark graph and Model releases do (src/App.tsx lazyViews,
// src/components/LazyView.tsx). Their blocks mount after the place has
// committed, once the chunk is in, and still arrive exactly as blocks that
// mounted with the place do (revealLate in src/lib/motion.ts): once each,
// the ones below the fold as they scroll in, none under reduced motion.
// <main> names the view in data-view-ready once its content has committed,
// and the two new views' export actions work only once the view listens.

const rail = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name, exact: true });

/** Waits for the view's content to commit: never a delay, never "Loading". */
const ready = (page: Page, view: string) =>
  page
    .locator(`main[data-view-ready="${view}"]`)
    .waitFor({ state: "attached" });

/** Waits until the view's chunk is in (a preload from hover or focus). */
const loaded = (page: Page, view: string) =>
  page.waitForFunction(
    (v) =>
      (
        window as unknown as {
          __unibenchLazy?: { loaded: (view: string) => boolean };
        }
      ).__unibenchLazy?.loaded(v) === true,
    view,
  );

/** The dev probe of the live choreography sessions (src/lib/motion.ts). */
const probe = (page: Page) =>
  page.evaluate(() => {
    const reveal = (
      window as unknown as {
        __unibenchReveal?: { sessions: () => number; observing: () => number };
      }
    ).__unibenchReveal;
    return {
      sessions: reveal?.sessions(),
      observing: reveal?.observing(),
      pending: document.querySelectorAll(".reveal-pending").length,
    };
  });

/** A lazy view's module: its source path on the dev server, its chunk in a build. */
const chunk = (source: string, name: string) =>
  new RegExp(
    `/src/components/${source.replace(".", "\\.")}(\\?|$)|/assets/${name}-[^/]*\\.js$`,
  );
const MONITOR = chunk("monitor/AgentMonitor.tsx", "AgentMonitor");
const LIVE = chunk("live/LiveSources.tsx", "LiveSources");
const REVIEWS = chunk("reviews/ReviewWorkspace.tsx", "ReviewWorkspace");
const FRONTIER = chunk("frontier/FrontierLab.tsx", "FrontierLab");

/** Holds every request for `pattern` until the returned function is called. */
async function hold(page: Page, pattern: RegExp) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

type Rec = {
  /** Loading lines that attached. */
  loading: number;
  /** Place changes: a new data-workspace on <main>. */
  place: number;
  /** Elements given data-reveal more than once on one place. */
  twice: string[];
  /** "workspace|data-view-ready|loading" on each change to <main>. */
  pairs: string[];
  /** Kept views as they attach: "<root class> on <workspace>". */
  mounts: string[];
  /** Arrivals: "<place> <block class> <keyframes> <block path>". */
  arrivals: string[];
};

/**
 * Records the page from its first frame (see Rec). Frontier lab runs its
 * own section reveals on its own data-reveal values, so nothing inside it
 * is counted here.
 */
const record = (page: Page) =>
  page.addInitScript(() => {
    const rec: Rec = {
      loading: 0,
      place: 0,
      twice: [],
      pairs: [],
      mounts: [],
      arrivals: [],
    };
    (window as unknown as { __rec: Rec }).__rec = rec;
    const path = (el: Element) => {
      const parts: string[] = [];
      for (
        let a: Element | null = el;
        a && a !== document.body;
        a = a.parentElement
      ) {
        const tag = a.tagName;
        const same = [...(a.parentElement?.children ?? [])].filter(
          (sibling) => sibling.tagName === tag,
        );
        parts.unshift(
          `${tag.toLowerCase()}${a.id ? `#${a.id}` : ""}:${same.indexOf(a)}`,
        );
      }
      return parts.join(">");
    };
    const own = (el: Element) => !el.closest(".frontier-lab, .continuum-host");
    const main = () => document.getElementById("main-content");
    const pair = () => {
      const m = main();
      if (m)
        rec.pairs.push(
          `${m.dataset.workspace}|${m.dataset.viewReady ?? ""}|${m.querySelector("p.cs-loading") ? "loading" : ""}`,
        );
    };
    // data-reveal writes per element, on the place on screen.
    let writes = new Map<Element, number>();
    new MutationObserver((records) => {
      for (const r of records) {
        const target = r.target as Element;
        if (r.type === "childList") {
          for (const node of r.addedNodes) {
            if (!(node instanceof Element)) continue;
            if (
              node.matches("p.cs-loading") ||
              node.querySelector("p.cs-loading")
            )
              rec.loading++;
            for (const kept of [
              ...(node.matches(".agent-monitor, .frontier-lab") ? [node] : []),
              ...node.querySelectorAll(".agent-monitor, .frontier-lab"),
            ])
              rec.mounts.push(
                `${kept.classList[0]} on ${main()?.dataset.workspace}`,
              );
          }
        } else if (r.attributeName === "data-reveal") {
          // A removal is the place's cleanup, not a write.
          if (!target.hasAttribute("data-reveal") || !own(target)) continue;
          const n = (writes.get(target) ?? 0) + 1;
          writes.set(target, n);
          if (n > 1) rec.twice.push(`place ${rec.place}: ${path(target)}`);
        } else if (target.id === "main-content") {
          if (r.attributeName === "data-workspace") {
            rec.place++;
            writes = new Map();
          }
          pair();
        }
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-reveal", "data-workspace", "data-view-ready"],
    });
    document.addEventListener(
      "animationstart",
      (event) => {
        const target = event.target as Element;
        if (target.matches("[data-reveal]") && own(target))
          rec.arrivals.push(
            `${rec.place} ${target.classList[0]} ${event.animationName} ${path(target)}`,
          );
      },
      true,
    );
  });
const recorded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __rec: Rec }).__rec);
/** Entries that occur more than once. */
const repeated = (list: string[]) =>
  list.filter((item, index) => list.indexOf(item) !== index);
/**
 * Waits until an arrival starting with each prefix has been recorded. The
 * browser sends animationstart from a rendering step, which a busy machine
 * can hold back after the class that starts the animation is set (and after
 * the 1,200 ms timer that marks the block grown).
 */
const arrivalsOf = (page: Page, prefixes: string[]) =>
  expect
    .poll(async () => {
      const { arrivals } = await recorded(page);
      return prefixes.filter(
        (prefix) => !arrivals.some((a) => a.startsWith(prefix)),
      );
    })
    .toEqual([]);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

// A-LAZY-5: a cold deep link shows the loading line, then the view's blocks
// arrive with the place's choreography. The chunk is held until the loading
// line is up, so the blocks really mount after their place committed.
for (const [view, label, module, first] of [
  ["monitor", "Agent monitor", MONITOR, ".mission-command"],
  ["live", "Fetch & pricing", LIVE, ".live-intro"],
  ["reviews", "Benchmark intelligence", REVIEWS, ".rv-intro"],
] as const)
  test(`a lazy view's blocks arrive on a cold deep link: ${label}`, async ({
    page,
  }) => {
    await record(page);
    const release = await hold(page, module);
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("main p.cs-loading")).toHaveText(
      `Loading ${label}`,
    );
    release();
    await ready(page, view);
    // The first block on screen plays its rise from its place in the
    // cascade, and its arrival ends.
    const blocks = view === "monitor" ? [first, ".mission-flight"] : [first];
    for (const selector of blocks) {
      const block = page.locator(selector);
      await expect(block).toHaveAttribute("data-reveal", "rise");
      await expect(block).toHaveClass(/reveal-in/);
      expect(
        await block.evaluate((el: HTMLElement) =>
          el.style.getPropertyValue("--reveal-delay"),
        ),
      ).toMatch(/^\d+ms$/);
      await expect(block).toHaveAttribute("data-grown", "");
    }
    // Every block it marked plays, waits below the fold, or rests as on a
    // commit (a direct child of <main>, or nothing drawn).
    const states = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main [data-reveal]")].map(
        (el) => {
          const box = el.getBoundingClientRect();
          if (el.classList.contains("reveal-in")) return "in";
          if (el.classList.contains("reveal-pending")) return "pending";
          if (el.parentElement?.id === "main-content") return "rest";
          if (!box.width && !box.height) return "rest";
          return `unarrived ${el.className}`;
        },
      ),
    );
    expect(states.length).toBeGreaterThan(0);
    expect(states.filter((s) => s.startsWith("unarrived"))).toEqual([]);
    const { twice, arrivals } = await recorded(page);
    expect(twice).toEqual([]);
    expect(repeated(arrivals)).toEqual([]);
  });

test("late blocks below the fold wait, then arrive as they scroll in", async ({
  page,
}) => {
  const release = await hold(page, LIVE);
  await page.goto("/dashboard?view=live");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  await ready(page, "live");
  const pending = page.locator("main .reveal-pending[data-reveal]");
  const waiting = await pending.evaluateAll((els) => {
    els.forEach((el, i) => el.setAttribute("data-late", String(i)));
    return els.length;
  });
  expect(waiting).toBeGreaterThan(0);
  // The place's own observer watches every one of them (dev probe).
  expect(await probe(page)).toMatchObject({
    sessions: 1,
    observing: waiting,
    pending: waiting,
  });
  // Each arrives once it scrolls in: the page is read down to its end, a
  // little over half a screen at a time, two frames per stop.
  await page.evaluate(async () => {
    const frame = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    for (
      let y = 0;
      y < document.documentElement.scrollHeight;
      y += innerHeight * 0.6
    ) {
      scrollTo(0, y);
      await frame();
    }
    scrollTo(0, document.documentElement.scrollHeight);
    await frame();
  });
  await expect(pending).toHaveCount(0);
  await expect(page.locator("[data-late].reveal-in")).toHaveCount(waiting);
});

test("focus moving into a late block that waits shows it at once", async ({
  page,
}) => {
  const release = await hold(page, LIVE);
  await page.goto("/dashboard?view=live");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  await ready(page, "live");
  // A block below the fold, waiting, with a control inside.
  const control = "button, a[href], input, select, [tabindex='0']";
  await page
    .locator("main .reveal-pending[data-reveal]")
    .filter({ has: page.locator(control) })
    .first()
    .evaluate((el) => el.setAttribute("data-focus-test", ""));
  const block = page.locator("[data-focus-test]");
  const state = await block.evaluate((el: HTMLElement, control) => {
    el.querySelector<HTMLElement>(control)!.focus({ preventScroll: true });
    // Read in the same task: the release does not wait for a frame.
    return {
      pending: el.classList.contains("reveal-pending"),
      playing: el.classList.contains("reveal-in"),
      revealed: el.dataset.revealed,
      grown: el.dataset.grown,
    };
  }, control);
  expect(state).toEqual({
    pending: false,
    playing: false,
    revealed: "focus",
    grown: "",
  });
  await expect(block).toHaveCSS("opacity", "1");
});

// A-LAZY-8: StrictMode runs every effect twice on the dev server, and each
// element is still written once per place, whether its view arrives cold or
// from the rail. One test per pair of places, so each stays short on a busy
// machine.
for (const [from, to, label] of [
  ["monitor", "live", "Fetch & pricing"],
  ["live", "reviews", "Benchmark intelligence"],
] as const)
  test(`a lazy view's blocks are choreographed once per place: ${from} cold, then ${to} from the rail`, async ({
    page,
  }) => {
    await record(page);
    await page.goto(`/dashboard?view=${from}`);
    await ready(page, from);
    await rail(page, label).click();
    await ready(page, to);
    // Both places have blocks that arrive (an arrival starts after its
    // block's place in the cascade, so the second's may still be on its way).
    for (const at of ["0", "1"])
      await expect
        .poll(
          async () =>
            (await recorded(page)).arrivals.some((a) => a.startsWith(`${at} `)),
          { message: `place ${at}` },
        )
        .toBe(true);
    const { twice, arrivals, place } = await recorded(page);
    expect(place).toBe(1);
    expect(twice).toEqual([]);
    expect(repeated(arrivals)).toEqual([]);
  });

// A-LAZY-7 and A-LAZY-8: a kept view that loaded late is choreographed once,
// and its revisit plays nothing. One test per kept view, each with its chunk
// held on a cold deep link, so each stays short on a busy machine: the Agent
// monitor revisited after Overview, and the Frontier lab revisited after the
// monitor (each kept while the other arrives). The revisit, the last place,
// brings nothing back to arrive.
test("a kept view that loaded late rests on its revisit: the Agent monitor", async ({
  page,
}) => {
  await record(page);
  const release = await hold(page, MONITOR);
  await page.goto("/dashboard?view=monitor");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  await ready(page, "monitor");
  for (const [label, view] of [
    ["Overview", "dashboard"],
    ["Agent monitor", "monitor"],
  ] as const) {
    await rail(page, label).click();
    await ready(page, view);
  }
  // Its blocks arrived late, on its first visit (place 0).
  await arrivalsOf(page, ["0 mission-command "]);
  const { twice, arrivals, place } = await recorded(page);
  expect(place).toBe(2);
  expect(twice).toEqual([]);
  expect(repeated(arrivals)).toEqual([]);
  expect(arrivals.filter((a) => a.startsWith("2 "))).toEqual([]);
});

test("a kept view that loaded late rests on its revisit: the Frontier lab", async ({
  page,
}) => {
  await record(page);
  const release = await hold(page, FRONTIER);
  await page.goto("/dashboard?view=frontier");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  await ready(page, "frontier");
  for (const [label, view] of [
    ["Agent monitor", "monitor"],
    ["Frontier lab", "frontier"],
  ] as const) {
    await rail(page, label).click();
    await ready(page, view);
  }
  // The monitor's blocks arrived on its own first visit (place 1).
  await arrivalsOf(page, ["1 mission-command "]);
  const { twice, arrivals, place } = await recorded(page);
  expect(place).toBe(2);
  expect(twice).toEqual([]);
  expect(repeated(arrivals)).toEqual([]);
  expect(arrivals.filter((a) => a.startsWith("2 "))).toEqual([]);
});

// A-LAZY-9.
test("the late session is torn down when the place changes", async ({
  page,
}) => {
  const release = await hold(page, LIVE);
  await page.goto("/dashboard?view=live");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  await ready(page, "live");
  await expect(page.locator("main .reveal-pending").first()).toBeAttached();
  expect((await probe(page)).sessions).toBe(1);
  await rail(page, "Overview").click();
  await ready(page, "dashboard");
  // One session, the new place's, observing only the new place's blocks.
  const now = await probe(page);
  expect(now.sessions).toBe(1);
  expect(now.pending).toBeGreaterThan(0);
  expect(now.observing).toBe(now.pending);
});

// A-LAZY-10: intent preloads the view, so the visit commits like an eager
// one: no loading line ever attaches, and its blocks arrive once each.
test("a preloaded lazy view commits without a loading line: the rail", async ({
  page,
}) => {
  await record(page);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  await rail(page, "Fetch & pricing").hover();
  await loaded(page, "live");
  await rail(page, "Fetch & pricing").click();
  await ready(page, "live");
  await expect(page.locator(".live-intro")).toHaveClass(/reveal-in/);
  const { loading, twice, arrivals } = await recorded(page);
  expect(loading).toBe(0);
  expect(twice).toEqual([]);
  expect(repeated(arrivals)).toEqual([]);
});

test("a preloaded lazy view commits without a loading line: the mobile drawer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await record(page);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  const item = page
    .getByRole("dialog", { name: "Workspace menu" })
    .getByRole("navigation", { name: "Mobile workspaces" })
    .getByRole("button", { name: "Benchmark intelligence", exact: true });
  // Keyboard focus is intent too.
  await item.focus();
  await loaded(page, "reviews");
  await item.click();
  await ready(page, "reviews");
  await expect(page.locator(".rv-intro")).toHaveClass(/reveal-in/);
  const { loading, twice, arrivals } = await recorded(page);
  expect(loading).toBe(0);
  expect(twice).toEqual([]);
  expect(repeated(arrivals)).toEqual([]);
});

test("a preloaded lazy view commits without a loading line: Plan a task", async ({
  page,
}) => {
  await record(page);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  const plan = page.getByRole("button", { name: "Plan a task", exact: true });
  await plan.hover();
  await loaded(page, "monitor");
  await plan.click();
  await ready(page, "monitor");
  await expect(page.locator(".mission-command")).toHaveClass(/reveal-in/);
  const { loading, twice, arrivals } = await recorded(page);
  expect(loading).toBe(0);
  expect(twice).toEqual([]);
  expect(repeated(arrivals)).toEqual([]);
});

test("a preloaded rail click to the Agent monitor plays each block once", async ({
  page,
}) => {
  await record(page);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  await rail(page, "Agent monitor").hover();
  await loaded(page, "monitor");
  await rail(page, "Agent monitor").click();
  await ready(page, "monitor");
  for (const selector of [".mission-command", ".mission-flight"]) {
    await expect(page.locator(selector)).toHaveAttribute("data-reveal", "rise");
    await expect(page.locator(selector)).toHaveClass(/reveal-in/);
    await expect(page.locator(selector)).toHaveAttribute("data-grown", "");
  }
  await arrivalsOf(page, [
    "1 mission-command mo-rise ",
    "1 mission-flight mo-rise ",
  ]);
  const { loading, twice, arrivals, mounts } = await recorded(page);
  expect(loading).toBe(0);
  // The monitor mounted hidden, in the commit before the switch...
  expect(mounts).toEqual(["agent-monitor on dashboard"]);
  // ...and each of its blocks was marked and played once, on its own place.
  expect(twice).toEqual([]);
  for (const block of ["mission-command", "mission-flight"])
    expect(
      arrivals.filter((a) => a.startsWith(`1 ${block} mo-rise `)),
      block,
    ).toHaveLength(1);
});

// A-LAZY-5 from the rail, cold: the chunk is held past the click, so the
// monitor's place commits with its loading line and the blocks come late.
test("a cold rail click to the Agent monitor plays each block once the chunk is in", async ({
  page,
}) => {
  await record(page);
  const release = await hold(page, MONITOR);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  await rail(page, "Agent monitor").click();
  await expect(page.locator("main p.cs-loading")).toHaveText(
    "Loading Agent monitor",
  );
  await expect(page.locator("main")).not.toHaveAttribute("data-view-ready");
  release();
  await ready(page, "monitor");
  for (const selector of [".mission-command", ".mission-flight"]) {
    await expect(page.locator(selector)).toHaveAttribute("data-reveal", "rise");
    await expect(page.locator(selector)).toHaveClass(/reveal-in/);
    await expect(page.locator(selector)).toHaveAttribute("data-grown", "");
  }
  await arrivalsOf(page, [
    "1 mission-command mo-rise ",
    "1 mission-flight mo-rise ",
  ]);
  const { twice, arrivals } = await recorded(page);
  expect(twice).toEqual([]);
  for (const block of ["mission-command", "mission-flight"])
    expect(
      arrivals.filter((a) => a.startsWith(`1 ${block} mo-rise `)),
      block,
    ).toHaveLength(1);
});

// A-LAZY-6: under reduced motion nothing is marked or waits, from either
// source, on a cold deep link. Each view opens cold under each source; a
// test pairs two views, one per source, so no test loads Fetch & pricing
// (the heaviest) twice.
for (const [system, sw] of [
  ["live", "monitor"],
  ["reviews", "live"],
  ["monitor", "reviews"],
] as const)
  test(`under reduced motion a cold view shows everything at once: ${system} (system), ${sw} (switch)`, async ({
    page,
  }) => {
    // Any page of the origin will do for setting the two paths; the views
    // load inside the pass.
    await page.goto("/favicon.svg");
    await reducedMotionPass(page, async (checkpoint, mode) => {
      const view = mode === "os" ? system : sw;
      await page.goto(`/dashboard?view=${view}`);
      await ready(page, view);
      await expect(page.locator("main [data-reveal]"), mode).toHaveCount(0);
      await expect(
        page.locator(".reveal-pending, .reveal-in"),
        mode,
      ).toHaveCount(0);
      await checkpoint(`cold ${view}`);
    });
  });

// A-LAZY-19: the switch turned on while the chunk loads leaves nothing
// waiting and nothing below full opacity.
test("the Motion switch turned on while a chunk loads leaves nothing waiting", async ({
  page,
}) => {
  const release = await hold(page, MONITOR);
  await page.goto("/dashboard?view=monitor");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  await page.locator(".motion-toggle").click();
  await expect(page.locator("html")).toHaveClass(/motion-reduced/);
  release();
  await ready(page, "monitor");
  await expect(page.locator(".mission-flight")).toBeVisible();
  await expect(page.locator(".reveal-pending, .reveal-in")).toHaveCount(0);
  await expect(page.locator("main [data-reveal]")).toHaveCount(0);
  for (const selector of [".mission-command", ".mission-flight"])
    expect(
      await page.locator(selector).evaluate((el) => {
        let opacity = 1;
        for (let a: Element | null = el; a; a = a.parentElement)
          opacity *= Number(getComputedStyle(a).opacity);
        return opacity;
      }),
      selector,
    ).toBe(1);
});

// A-LAZY-11: every view, eager or lazy, names itself once its content has
// committed, and never while its loading line is up.
for (const view of [
  "dashboard",
  "continuum",
  "frontier",
  "launches",
  "observatory",
  "models",
  "reviews",
  "explore",
  "lineage",
  "compare",
  "ontology",
  "releases",
  "live",
  "monitor",
  "sources",
  "evidence",
  "journal",
  "model&model=gpt-5-6-sol",
])
  test(`data-view-ready names ${view.split("&")[0]} once its content has committed`, async ({
    page,
  }) => {
    const id = view.split("&")[0];
    await record(page);
    await page.goto(`/dashboard?view=${view}`);
    await ready(page, id);
    const { pairs } = await recorded(page);
    expect(pairs.length).toBeGreaterThan(0);
    expect([...new Set(pairs)]).toEqual([`${id}|${id}|`]);
  });

test("Overview never carries data-view-ready=monitor", async ({ page }) => {
  await record(page);
  await page.goto("/dashboard?view=dashboard");
  await ready(page, "dashboard");
  await rail(page, "Agent monitor").hover();
  await loaded(page, "monitor");
  await rail(page, "Agent monitor").click();
  await ready(page, "monitor");
  await rail(page, "Overview").click();
  await ready(page, "dashboard");
  const { pairs, mounts } = await recorded(page);
  // The monitor was in the DOM on Overview (hidden), before and after.
  expect(mounts).toEqual(["agent-monitor on dashboard"]);
  expect([...new Set(pairs.filter((p) => p.startsWith("dashboard|")))]).toEqual(
    ["dashboard|dashboard|"],
  );
});

for (const [view, label] of [
  ["monitor", "Agent monitor"],
  ["frontier", "Frontier lab"],
] as const)
  test(`a revisit of the ${label} is ready with its place`, async ({
    page,
  }) => {
    await record(page);
    await page.goto(`/dashboard?view=${view}`);
    await ready(page, view);
    await rail(page, "Overview").click();
    await ready(page, "dashboard");
    const before = await recorded(page);
    await rail(page, label).click();
    await ready(page, view);
    const after = await recorded(page);
    expect(after.loading).toBe(before.loading);
    // From the place's first change on, <main> already names the view.
    expect([...new Set(after.pairs.slice(before.pairs.length))]).toEqual([
      `${view}|${view}|`,
    ]);
  });

// A-LAZY-12: an export action is described as waiting, and does nothing,
// until its view listens; then a click reaches the view's listener.
for (const [view, label, action, module] of [
  [
    "lineage",
    "Benchmark graph",
    "Export families (CSV)",
    chunk("lineage/BenchmarkGraphView.tsx", "lineage"),
  ],
  [
    "launches",
    "Model releases",
    "Export ledger (CSV)",
    chunk("launches/ModelReleasesView.tsx", "launches"),
  ],
] as const)
  test(`the ${label} export action waits for its view`, async ({ page }) => {
    await page.addInitScript(() => {
      // The view's announcements of its export listener, in order.
      const w = window as unknown as { __exports: string[] };
      w.__exports = [];
      for (const type of ["unibench:export-ready", "unibench:export-gone"])
        addEventListener(type, (event) =>
          w.__exports.push(`${type}:${(event as CustomEvent).detail}`),
        );
    });
    const release = await hold(page, module);
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator("main p.cs-loading")).toBeVisible();
    const button = page.getByRole("button", { name: action });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAccessibleDescription(
      `Export is available once the ${label} view has loaded.`,
    );
    // Pressed while it waits, it sends nothing.
    expect(
      await button.evaluate((el) => {
        let heard = 0;
        const count = () => heard++;
        addEventListener("unibench:export", count);
        (el as HTMLButtonElement).click();
        removeEventListener("unibench:export", count);
        return heard;
      }),
    ).toBe(0);
    release();
    await ready(page, view);
    await expect(button).not.toHaveAttribute("aria-disabled");
    await expect(button).not.toHaveAttribute("aria-describedby");
    const heard = page.evaluate(
      () =>
        new Promise<string>((resolve) =>
          addEventListener(
            "unibench:export",
            (event) => resolve(String((event as CustomEvent).detail)),
            { once: true },
          ),
        ),
    );
    await button.click();
    expect(await heard).toBe(view);
    // The view's listener was in place when the click went out: the view
    // announced it after adding it and has not taken it back.
    const announced = await page.evaluate(
      () => (window as unknown as { __exports: string[] }).__exports,
    );
    expect(announced.at(-1)).toBe(`unibench:export-ready:${view}`);
  });

// A-LAZY-18: a chunk that fails to load says so in words, and "Try again"
// loads it (the engine's cached failure is bypassed).
test("a view that fails to load says so, and Try again loads it", async ({
  page,
}) => {
  let failing = true;
  await page.route(MONITOR, (route) =>
    failing ? route.abort() : route.continue(),
  );
  await page.goto("/dashboard?view=monitor");
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "Agent monitor could not be loaded." });
  await expect(alert).toBeVisible();
  await expect(page.locator("main")).not.toHaveAttribute("data-view-ready");
  failing = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await ready(page, "monitor");
  await expect(page.locator(".mission-command")).toBeVisible();
  // Focus is on something the reader can see: the page title.
  expect(
    await page.evaluate(() => {
      const focused = document.activeElement as HTMLElement | null;
      return {
        title: focused?.matches("main h1.page-title") ?? false,
        visible: focused?.checkVisibility() ?? false,
      };
    }),
  ).toEqual({ title: true, visible: true });
});
