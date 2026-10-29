import { expect, test, type Page } from "@playwright/test";

// Block arrivals (useScrollReveal in src/lib/motion.ts) play once per
// element. App keeps the Agent monitor and the Frontier lab mounted while
// hidden, so a revisit brings back the same elements: they rest, and no
// frame after the switch shows them below full opacity or moving. That
// holds for the entrances a view runs itself as well (showing a hidden view
// restarts them), and a block of a revisited view stays at rest when motion
// comes back on from either source. A view that App actually remounts
// brings new elements, and those still arrive. Under reduced motion (the
// system setting or the Motion switch) every visit shows everything at once.
//
// Everything here checks what motion.ts decides, on the committed
// stylesheets: the views' own guards and reveals may change, and the checks
// hold either way.

const rail = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name, exact: true });

type Frame = { t: number; blocks: { opacity: number; running: string[] }[] };

/** A rail button, as a selector the page can click itself. */
const railButton = (label: string) => `.rail-button[aria-label="${label}"]`;
/** The Motion switch in the header. */
const motionSwitch = ".motion-toggle";
const monitorBlocks = ".mission-command, .mission-flight";

/**
 * Starts sampling every animation frame in the page, after clicking
 * `control` there when one is given (a rail button, the Motion switch). The
 * sampled span starts at the first frame where the blocks are shown (the
 * view transition applies a switch of view a frame or two later) and, for
 * `until: "motion"`, where neither source reduces motion any more; it ends
 * 600ms later. For each block: its effective opacity (its own times every
 * ancestor's up to <main>) and the finite animations running on it, so a
 * replayed arrival shows up however it fades or moves. `blocks` is a
 * selector, or "$name" for elements the test kept on window.name. The
 * frames are collected with collectSamples.
 */
async function startSampling(
  page: Page,
  blocks: string,
  { control = "", until = "shown" }: { control?: string; until?: string } = {},
) {
  await page.evaluate(
    ([control, source, until]) => {
      (window as unknown as { __samples: Promise<Frame[]> }).__samples =
        new Promise<Frame[]>((resolve) => {
          const find = (): Element[] =>
            source.startsWith("$")
              ? ((window as unknown as Record<string, Element[]>)[
                  source.slice(1)
                ] ?? [])
              : [...document.querySelectorAll(source)];
          const main = document.querySelector(".main-content");
          const effective = (el: Element) => {
            let opacity = 1;
            for (let a: Element | null = el; a; a = a.parentElement) {
              opacity *= Number(getComputedStyle(a).opacity);
              if (a === main) break;
            }
            return opacity;
          };
          const motionOn = () =>
            !matchMedia("(prefers-reduced-motion: reduce)").matches &&
            !document.documentElement.classList.contains("motion-reduced");
          const frames: Frame[] = [];
          const start = performance.now();
          let shownAt = -1;
          const tick = (now: number) => {
            const els = find();
            const ready =
              els.length > 0 &&
              els.every((el) => !el.closest("[hidden]")) &&
              (until !== "motion" || motionOn());
            if (ready) {
              if (shownAt < 0) shownAt = now;
              frames.push({
                t: now - shownAt,
                blocks: els.map((el) => ({
                  opacity: effective(el),
                  running: el
                    .getAnimations()
                    .filter(
                      (a) =>
                        a.playState === "running" &&
                        a.effect?.getComputedTiming().endTime !== Infinity,
                    )
                    .map((a) => (a as CSSAnimation).animationName ?? "web"),
                })),
              });
              if (now - shownAt >= 600) return resolve(frames);
            } else if (now - start > 20_000) return resolve(frames);
            requestAnimationFrame(tick);
          };
          if (control) document.querySelector<HTMLElement>(control)!.click();
          requestAnimationFrame(tick);
        });
    },
    [control, blocks, until] as const,
  );
}
const collectSamples = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __samples: Promise<Frame[]> }).__samples,
  );

/** Clicks `control` in the page and samples the blocks after it. */
async function sampleAfter(page: Page, control: string, blocks: string) {
  await startSampling(page, blocks, { control });
  return collectSamples(page);
}

/** Every sampled frame shows every block whole and still, for 600ms. */
function expectAtRest(frames: Frame[], what: string) {
  expect(frames.length, `${what}: frames sampled`).toBeGreaterThan(0);
  expect(frames.at(-1)!.t, `${what}: sampled span`).toBeGreaterThanOrEqual(600);
  for (const frame of frames)
    for (const [i, block] of frame.blocks.entries()) {
      expect(block.opacity, `${what}: block ${i} at ${frame.t}ms`).toBe(1);
      expect(block.running, `${what}: block ${i} at ${frame.t}ms`).toEqual([]);
    }
}

/**
 * Records every keyframe animation that starts on a choreographed block,
 * from the first frame of the page. `resetArrivals` starts a fresh list.
 */
const recordArrivals = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __arrivals: string[] };
    w.__arrivals = [];
    document.addEventListener(
      "animationstart",
      (event) => {
        const target = event.target as Element;
        if (target.matches("[data-reveal]"))
          w.__arrivals.push(
            `${target.className.split(" ")[0]}:${event.animationName}`,
          );
      },
      true,
    );
  });
const resetArrivals = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __arrivals: string[] }).__arrivals = [];
  });
const arrivals = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __arrivals: string[] }).__arrivals,
  );

/**
 * A first visit, as the hook decides it: both monitor blocks are played
 * (their rise, each with its place in the cascade), and neither is marked as
 * a block the reader has already seen, whose rise is switched off.
 */
async function expectMonitorPlayed(page: Page) {
  for (const selector of [".mission-command", ".mission-flight"]) {
    const block = page.locator(selector);
    await expect(block).toHaveClass(/reveal-in/);
    await expect(block).toHaveAttribute("data-reveal", "rise");
    expect(
      await block.evaluate((el: HTMLElement) => ({
        delay: el.style.getPropertyValue("--reveal-delay"),
        animationName: el.style.animationName,
      })),
      selector,
    ).toEqual({ delay: expect.stringMatching(/^\d+ms$/), animationName: "" });
  }
}

/** The first visit's rise: both monitor blocks are choreographed and play. */
async function expectMonitorArrives(page: Page) {
  await expectMonitorPlayed(page);
  await expect
    .poll(() => arrivals(page))
    .toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^mission-command:mo-/),
        expect.stringMatching(/^mission-flight:mo-/),
      ]),
    );
  // The arrival is over once its figures are marked grown.
  for (const selector of [".mission-command", ".mission-flight"])
    await expect(page.locator(selector)).toHaveAttribute("data-grown", "", {
      timeout: 5_000,
    });
}

test.beforeEach(async ({ page }) => {
  // Each test walks between three views, two of them heavy; on a busy
  // machine the default 30s is too close.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await recordArrivals(page);
});

test("the Agent monitor arrives on its first visit and rests on every revisit", async ({
  page,
}) => {
  // First visit: the page opens on the monitor.
  await page.goto("/dashboard?view=monitor");
  await expectMonitorArrives(page);

  // Every block that arrived, and any change to its arrival state from now
  // on. The state never churns, so the check holds whatever a view's own
  // stylesheet adds on top (a rule of its own for returning readers, say).
  const arrived = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll(".agent-monitor .reveal-in")];
    const w = window as unknown as { __arrived: Element[]; __churn: string[] };
    w.__arrived = blocks;
    w.__churn = [];
    const state = (el: Element) =>
      [
        el.classList.contains("reveal-in"),
        el.classList.contains("reveal-pending"),
        el.getAttribute("data-reveal"),
      ].join("|");
    const before = new Map(blocks.map((el) => [el, state(el)]));
    new MutationObserver(() => {
      for (const el of blocks)
        if (state(el) !== before.get(el))
          w.__churn.push(`${el.className} → ${state(el)}`);
    }).observe(document.querySelector(".agent-monitor")!, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-reveal"],
    });
    return blocks.length;
  });
  expect(arrived).toBeGreaterThanOrEqual(2);

  // Two round trips: the view is hidden, never unmounted, and each return
  // shows every block at rest from the first frame.
  for (const trip of [1, 2]) {
    await rail(page, "Overview").click();
    await expect(page.locator(".agent-monitor")).toBeHidden();
    await expect(page.locator(".ov-kpi").first()).toBeVisible();
    const frames = await sampleAfter(
      page,
      railButton("Agent monitor"),
      "$__arrived",
    );
    expectAtRest(frames, `revisit ${trip}`);
    await expect(page.locator(".agent-monitor")).toBeVisible();
    expect(
      await page.evaluate(() =>
        (window as unknown as { __arrived: Element[] }).__arrived.every(
          (el) => el.isConnected,
        ),
      ),
    ).toBe(true);
  }
  expect(
    await page.evaluate(
      () => (window as unknown as { __churn: string[] }).__churn,
    ),
  ).toEqual([]);
  // Nothing in the monitor was put back to wait, either.
  await expect(page.locator(".agent-monitor .reveal-pending")).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("monitor-revisit.png"),
  });
});

test("the Agent monitor is played on a first visit from the rail too", async ({
  page,
}) => {
  // App mounts the monitor (hidden) as the rail is pressed, a moment before
  // the view switches to it. That early mount is still a first visit, and
  // the hook plays both blocks as it does when the page opens on the
  // monitor (the test above watches that rise itself). The rise is then the
  // stylesheets' to draw, which the monitor's own rules may change.
  await page.goto("/dashboard?view=dashboard");
  // The collection modules sit under the Overview's hero band, below the
  // fold: they arrive when the reader reaches them.
  await page.locator(".ov-kpi").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".ov-kpi.reveal-in").first()).toBeVisible();
  await rail(page, "Agent monitor").click();
  await expectMonitorPlayed(page);
  for (const selector of [".mission-command", ".mission-flight"])
    await expect(page.locator(selector)).toHaveAttribute("data-grown", "", {
      timeout: 5_000,
    });
});

/**
 * Keeps the elements matching `selector` that are on screen now on
 * window[name], once none of them has a finite animation still running.
 */
const keepOnScreen = (page: Page, selector: string, name: string) =>
  expect
    .poll(
      () =>
        page.evaluate(
          ([selector, name]) => {
            const els = [...document.querySelectorAll(selector)].filter(
              (el) => {
                const box = el.getBoundingClientRect();
                return box.height > 0 && box.top < innerHeight;
              },
            );
            (window as unknown as Record<string, Element[]>)[name] = els;
            return (
              els.length > 0 &&
              els.every((el) =>
                el
                  .getAnimations()
                  .every(
                    (a) =>
                      a.playState !== "running" ||
                      a.effect?.getComputedTiming().endTime === Infinity,
                  ),
              )
            );
          },
          [selector, name] as const,
        ),
      { timeout: 20_000 },
    )
    .toBe(true);

test("entrances the kept views run themselves rest on a revisit too", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // An entrance keyed on a lasting state, the kind a view's own stylesheet
  // gives its sections (the committed lab keys one on data-entered="true"):
  // showing the hidden view again would restart it. One is added here, so
  // the check holds whatever the lab's and the monitor's own stylesheets
  // do; an entrance of theirs that wins over it counts the same.
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator(".ov-kpi").first()).toBeVisible();
  await page.addStyleTag({
    content: `
      .frontier-lab .fl-section, .agent-monitor .mission-command > * {
        animation: rr-enter 600ms cubic-bezier(0.2, 0.75, 0.25, 1) both;
      }
      @keyframes rr-enter {
        from { opacity: 0; transform: translateY(12px); }
      }`,
  });
  await page.evaluate(() => {
    const w = window as unknown as { __own: string[] };
    w.__own = [];
    document.addEventListener("animationstart", (event) => {
      const target = event.target as Element;
      if (
        target.matches(
          ".frontier-lab .fl-section, .agent-monitor .mission-command > *",
        )
      )
        w.__own.push(target.className.split(" ")[0]);
    });
  });
  const own = () =>
    page.evaluate(() => (window as unknown as { __own: string[] }).__own);

  // First visits: an entrance plays.
  await rail(page, "Frontier lab").click();
  const lab = page.getByTestId("frontier-lab");
  await expect(lab).toBeVisible({ timeout: 20_000 });
  // The choreography leaves the lab to its own section reveals.
  await expect(lab.locator(".reveal-in, .reveal-pending")).toHaveCount(0);
  await expect
    .poll(own)
    .toEqual(expect.arrayContaining([expect.stringMatching(/^fl-section/)]));
  await keepOnScreen(page, "[data-testid='frontier-lab'] .fl-section", "__lab");
  await rail(page, "Agent monitor").click();
  await expect(page.locator(".agent-monitor")).toBeVisible();
  await expect
    .poll(own)
    .toEqual(
      expect.arrayContaining([expect.stringMatching(/^mission-command-/)]),
    );
  await keepOnScreen(page, ".agent-monitor .mission-command > *", "__monitor");

  // Revisits, each from Overview: nothing restarts.
  await rail(page, "Overview").click();
  await expect(lab).toBeHidden();
  expectAtRest(
    await sampleAfter(page, railButton("Frontier lab"), "$__lab"),
    "frontier revisit",
  );
  await expect(lab.locator(".reveal-in, .reveal-pending")).toHaveCount(0);
  await rail(page, "Overview").click();
  await expect(page.locator(".agent-monitor")).toBeHidden();
  expectAtRest(
    await sampleAfter(page, railButton("Agent monitor"), "$__monitor"),
    "monitor revisit",
  );
});

test("a view App remounts brings new blocks, and they still arrive", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  const kpi = page.locator(".ov-kpi").first();
  // Under the hero band, below the fold: it arrives when it is reached.
  await kpi.scrollIntoViewIfNeeded();
  await expect(kpi).toHaveClass(/reveal-in/);
  await expect(kpi).toHaveAttribute("data-grown", "", { timeout: 5_000 });
  const first = await kpi.elementHandle();

  await rail(page, "Agent monitor").click();
  await expect(page.locator(".agent-monitor")).toBeVisible();
  await expect(page.locator(".mission-command")).toHaveAttribute(
    "data-grown",
    "",
    { timeout: 5_000 },
  );
  await resetArrivals(page);
  await rail(page, "Overview").click();
  // Overview unmounts when left: its blocks now are new elements.
  await expect(kpi).toBeVisible();
  expect(await first!.evaluate((el) => el.isConnected)).toBe(false);
  await kpi.scrollIntoViewIfNeeded();
  await expect(kpi).toHaveClass(/reveal-in/);
  // The cosmic arrival: a collection module comes in through the 16
  // ordered-dither levels (cs-dither, SPEC §2.4.3).
  await expect(kpi).toHaveAttribute("data-reveal", "dither");
  await expect
    .poll(() => arrivals(page))
    .toEqual(
      expect.arrayContaining([expect.stringMatching(/^ov-kpi:cs-dither-in$/)]),
    );
  // They arrive once, and their figures grow once.
  await expect(kpi).toHaveAttribute("data-grown", "", { timeout: 5_000 });
  await expect(kpi).toHaveCSS("opacity", "1");
});

for (const source of ["system", "switch"] as const)
  test(`under reduced motion (${source}) every visit shows everything at once`, async ({
    page,
  }) => {
    if (source === "system")
      await page.emulateMedia({ reducedMotion: "reduce" });
    else {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.addInitScript(() =>
        localStorage.setItem("unibench-motion", "reduced"),
      );
    }
    await page.goto("/dashboard?view=dashboard");
    await expect(page.locator(".ov-kpi").first()).toBeVisible();
    if (source === "switch")
      await expect(page.locator("html")).toHaveClass(/motion-reduced/);
    for (const visit of ["first visit", "revisit"]) {
      if (visit === "revisit") {
        await rail(page, "Overview").click();
        await expect(page.locator(".agent-monitor")).toBeHidden();
      }
      const frames = await sampleAfter(
        page,
        railButton("Agent monitor"),
        monitorBlocks,
      );
      expectAtRest(frames, `${source}, ${visit}`);
      await expect(page.locator(".main-content [data-reveal]")).toHaveCount(0);
      await expect(page.locator(".reveal-pending, .reveal-in")).toHaveCount(0);
    }
  });

for (const source of ["switch", "system"] as const)
  test(`a revisit under reduced motion (${source}) stays at rest when motion comes back on`, async ({
    page,
  }) => {
    await page.goto("/dashboard?view=monitor");
    await expectMonitorArrives(page);
    await rail(page, "Overview").click();
    await expect(page.locator(".agent-monitor")).toBeHidden();
    if (source === "switch") {
      await page.locator(motionSwitch).click();
      await expect(page.locator("html")).toHaveClass(/motion-reduced/);
    } else await page.emulateMedia({ reducedMotion: "reduce" });
    expectAtRest(
      await sampleAfter(page, railButton("Agent monitor"), monitorBlocks),
      "revisit under reduced motion",
    );
    await expect(page.locator(".reveal-pending")).toHaveCount(0);
    // Motion back on while the reader is on the revisited monitor. The kill
    // rules lift, and a rise still keyed on the blocks would start again
    // from nothing; it never does.
    await startSampling(page, monitorBlocks, {
      control: source === "switch" ? motionSwitch : "",
      until: "motion",
    });
    if (source === "system")
      await page.emulateMedia({ reducedMotion: "no-preference" });
    expectAtRest(
      await collectSamples(page),
      "motion back on during the revisit",
    );
    await expect(page.locator("html")).not.toHaveClass(/motion-reduced/);
  });

test("a view first seen under reduced motion returns at rest once motion is back on", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
  await page.goto("/dashboard?view=monitor");
  await expect(page.locator("html")).toHaveClass(/motion-reduced/);
  await expect(page.locator(".mission-flight")).toBeVisible();
  await expect(page.locator(".reveal-pending, .reveal-in")).toHaveCount(0);
  // Motion back on while the reader is there: nothing was choreographed,
  // so nothing moves.
  expectAtRest(
    await sampleAfter(page, motionSwitch, monitorBlocks),
    "motion back on during the first visit",
  );
  await expect(page.locator("html")).not.toHaveClass(/motion-reduced/);
  // The reader has seen the monitor: coming back shows it as it was.
  await rail(page, "Overview").click();
  await expect(page.locator(".agent-monitor")).toBeHidden();
  await page.locator(".ov-kpi").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".ov-kpi.reveal-in").first()).toBeVisible();
  expectAtRest(
    await sampleAfter(page, railButton("Agent monitor"), monitorBlocks),
    "revisit with motion",
  );
  await expect(page.locator(".agent-monitor .reveal-in")).toHaveCount(0);
});

// The Agent monitor loads on first visit (SPEC §3.1, PIN-LAZY). Its chunk
// is held here until the loading line is up, so its blocks mount after
// their place has committed and are handed to the place late (revealLate).
const monitorChunk =
  /\/src\/components\/monitor\/AgentMonitor\.tsx(\?|$)|\/assets\/AgentMonitor-[^/]*\.js$/;
/** Holds the monitor's chunk until the returned function is called. */
async function holdMonitor(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(monitorChunk, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

test("a kept view first loaded late rests on its revisit", async ({ page }) => {
  const release = await holdMonitor(page);
  await page.goto("/dashboard?view=monitor");
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  release();
  // Late, it arrives as a first visit does...
  await expectMonitorArrives(page);
  const arrived = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll(".agent-monitor .reveal-in")];
    (window as unknown as { __arrived: Element[] }).__arrived = blocks;
    return blocks.length;
  });
  expect(arrived).toBeGreaterThanOrEqual(2);
  // ...and the revisit shows the same elements at rest from the first frame.
  await rail(page, "Overview").click();
  await expect(page.locator(".agent-monitor")).toBeHidden();
  await expect(page.locator(".ov-kpi").first()).toBeVisible();
  expectAtRest(
    await sampleAfter(page, railButton("Agent monitor"), "$__arrived"),
    "revisit after a late first visit",
  );
  await expect(page.locator(".agent-monitor .reveal-pending")).toHaveCount(0);
});

test("a kept view whose chunk resolved while hidden arrives on its first real visit", async ({
  page,
}) => {
  const release = await holdMonitor(page);
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator(".ov-kpi").first()).toBeVisible();
  // The reader opens the monitor and leaves before its chunk is in: the
  // monitor stays mounted, hidden, holding its loading line.
  await rail(page, "Agent monitor").click();
  await expect(page.locator("main p.cs-loading")).toBeVisible();
  await rail(page, "Overview").click();
  await expect(
    page.locator('main[data-view-ready="dashboard"]'),
  ).toBeAttached();
  release();
  // The chunk lands while the monitor is hidden: it renders there, and
  // nothing in it is choreographed yet.
  await expect(page.locator(".agent-monitor")).toBeAttached();
  await expect(page.locator(".agent-monitor")).toBeHidden();
  await expect(page.locator(".agent-monitor [data-reveal]")).toHaveCount(0);
  // The reader never saw it, so the first visit that shows it plays it.
  await resetArrivals(page);
  await rail(page, "Agent monitor").click();
  await expectMonitorArrives(page);
});
