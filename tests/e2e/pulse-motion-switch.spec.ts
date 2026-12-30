import { expect, test, type Frame, type Page } from "@playwright/test";

// Frontier Pulse follows the dashboard's Motion switch as it follows a system
// request for reduced motion: the story's own scripts, its CSS and the
// integration layer all go still, live, and the story names the switch as
// the reason. The chapter guide beside it leaves the way it came. Where the
// story does move, it stays truthful: only counts roll, and reordered rows
// carry on from where they are.

async function frameOf(page: Page): Promise<Frame> {
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
const storyReduced = (frame: Frame) =>
  frame.evaluate(() => (window as any).__CONTINUUM__.stats().reduced);
async function go(frame: Frame, act: number) {
  await frame.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
}
// Scripted (not CSS) animations still to play in the story.
const scripted = (frame: Frame) =>
  frame.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (run) =>
            !(run instanceof CSSAnimation) &&
            !(run instanceof CSSTransition) &&
            run.playState !== "finished",
        ).length,
  );

test("the Motion switch keeps the story as still as a system request", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
  await page.goto("/pulse/studio");
  const frame = await frameOf(page);
  await expect(frame.locator("html")).toHaveAttribute("data-motion", "reduced");
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "off");
  expect(await storyReduced(frame)).toBe(true);
  // The story's own reduced-motion rules apply: headline letters stay put.
  await expect(frame.locator(".kinetic-letter").first()).toHaveCSS(
    "transform",
    "none",
  );
  for (const act of [1, 3]) {
    await frame.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);
    await expect(frame.locator("body")).toHaveAttribute(
      "data-act",
      String(act),
    );
    const names = await frame.evaluate(
      (a) =>
        document
          .querySelectorAll(".panel")
          [a].getAnimations({ subtree: true })
          .filter((run) => run.playState === "running")
          .map((run) => (run as CSSAnimation).animationName),
      act,
    );
    expect(names, `chapter ${act}`).toEqual([]);
  }
});

test("switched in the studio, the story goes still at once and names the switch", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=continuum");
  const frame = await frameOf(page);
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "on");
  expect(await storyReduced(frame)).toBe(false);

  // Hold the radar's arrival part-way, so its scripted motion is under way
  // when the switch turns on.
  await go(frame, 1);
  await go(frame, 0);
  const held = await frame.evaluate(
    () =>
      new Promise<number>((done) => {
        const hold = () => {
          const runs = document
            .getAnimations()
            .filter(
              (run) =>
                !(run instanceof CSSAnimation) &&
                !(run instanceof CSSTransition) &&
                run.playState !== "finished",
            );
          if (!runs.length) return void requestAnimationFrame(hold);
          runs.forEach((run) => run.pause());
          done(runs.length);
        };
        hold();
      }),
  );
  expect(held).toBeGreaterThan(0);

  const toggle = page.getByRole("button", { name: "Reduce motion" });
  await toggle.click();
  // Motion under way lands where it was going.
  await expect.poll(() => scripted(frame)).toBe(0);
  await expect(frame.locator("html")).toHaveAttribute("data-motion", "reduced");
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "off");
  expect(await storyReduced(frame)).toBe(true);
  // The story's motion menu gives the switch, not the system, as the reason.
  await frame.evaluate(() => (window as any).__CONTINUUM__.open("motion"));
  await expect(frame.locator("#tool-content .motion-row small").first()).toHaveText(
    "The dashboard’s Reduce motion switch is on; that preference takes priority.",
  );
  await expect(frame.locator("#motion-toggle")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await frame.evaluate(() => (window as any).__CONTINUUM__.close());

  await toggle.click();
  await expect(frame.locator("html")).not.toHaveAttribute("data-motion", /./);
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "on");
  expect(await storyReduced(frame)).toBe(false);
});

test("a closed guide leaves without taking input, and one reopened mid-exit stays open", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.addInitScript(() =>
    localStorage.setItem("unibench.pulse.guide.v1", "open"),
  );
  await page.goto("/dashboard?view=continuum");
  const frame = await frameOf(page);
  const dock = page.locator(".pg-dock");
  await expect(dock).toHaveAttribute("data-state", "open");

  // Closed from the first moment: the story takes its width back, and the
  // leaving drawer is inert until it is gone.
  const leaving = await page.evaluate(async () => {
    document.querySelector<HTMLElement>(".pg-close")!.click();
    // React applies the click's update after the event; read it then, well
    // within the exit.
    await new Promise((done) => setTimeout(done, 0));
    const node = document.querySelector<HTMLElement>(".pg-dock")!;
    return { state: node.dataset.state, inert: node.inert };
  });
  expect(leaving).toEqual({ state: "closing", inert: true });
  await expect(dock).toHaveCount(0);
  await expect(frame.locator("#pj-guide")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Open, close and open again faster than the exit: one guide, open.
  await frame.locator("#pj-guide").click();
  await expect(dock).toHaveAttribute("data-state", "open");
  await frame.evaluate(() => {
    window.parent.document.querySelector<HTMLElement>(".pg-close")!.click();
    document.querySelector<HTMLElement>("#pj-guide")!.click();
  });
  await expect(dock).toHaveAttribute("data-state", "open");
  await expect(dock).toHaveCount(1);
  await expect(page.locator(".pg-scrim")).toHaveCount(1);
  expect(await dock.evaluate((node) => (node as HTMLElement).inert)).toBe(
    false,
  );
  await expect(frame.locator("#pj-guide")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the scenario's estimates change exactly, never through figures no policy produced", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pulse/studio");
  const frame = await frameOf(page);
  await go(frame, 7);
  const seen = await frame.evaluate(async () => {
    const studio = document.querySelector("#scenario-studio")!;
    const estimates = () =>
      [
        ...studio.querySelectorAll(
          "[data-scenario-output] .scenario-estimates b",
        ),
      ]
        .map((figure) => figure.textContent)
        .join(" | ");
    const values = new Set([estimates()]);
    const watch = new MutationObserver(() => values.add(estimates()));
    watch.observe(studio, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const items = studio.querySelector<HTMLInputElement>("#inline-items")!;
    items.value = "60";
    items.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((done) => setTimeout(done, 900));
    watch.disconnect();
    return { values: [...values], final: estimates() };
  });
  // The time and cost envelopes before the change and after it; nothing
  // in between. (The counts beside them roll: pulse-motion.spec.ts.)
  expect(seen.values[0]).toMatch(/\$/);
  expect(seen.values).toEqual([seen.values[0], seen.final]);
});

test("a second order mid-glide carries on from where the rows are, without overshooting", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pulse/studio");
  const frame = await frameOf(page);
  await go(frame, 4);
  // The chapter's arrival has drawn the bars.
  await expect
    .poll(
      () =>
        frame.evaluate(
          () =>
            document
              .getElementById("comparison-chart")!
              .getAnimations({ subtree: true })
              .filter((run) => run.playState === "running").length,
        ),
      { timeout: 8000 },
    )
    .toBe(0);
  const result = await frame.evaluate(async () => {
    const chart = document.getElementById("comparison-chart")!;
    const sort = document.getElementById("sort-button")!;
    const scripted = () =>
      chart
        .getAnimations({ subtree: true })
        .filter(
          (run) =>
            !(run instanceof CSSAnimation) && !(run instanceof CSSTransition),
        );
    const tops = () =>
      Object.fromEntries(
        [...chart.querySelectorAll<HTMLElement>("[data-ob]")].map((row) => [
          row.dataset.ob!,
          row.getBoundingClientRect().top,
        ]),
      );
    const hold = (runs: Animation[], ms: number) => {
      for (const run of runs) {
        run.pause();
        run.currentTime = ms;
      }
      return tops();
    };
    // The first order, held half-way through its glide.
    sort.click();
    await Promise.resolve();
    const first = scripted();
    const before = hold(first, 310);
    // A second order now: the rows start from where they are on screen.
    sort.click();
    await Promise.resolve();
    const after = tops();
    const second = scripted();
    // And every row stays between where it was and where it goes.
    const start = hold(second, 0);
    const end = hold(second, 620);
    let outside = 0;
    for (let ms = 0; ms <= 620; ms += 31) {
      const now = hold(second, ms);
      for (const id of Object.keys(now)) {
        const low = Math.min(start[id], end[id]);
        const high = Math.max(start[id], end[id]);
        outside = Math.max(outside, low - now[id], now[id] - high);
      }
    }
    return {
      first: first.length,
      second: second.length,
      jump: Math.max(
        ...Object.keys(before).map((id) => Math.abs(before[id] - after[id])),
      ),
      outside,
    };
  });
  expect(result.first).toBeGreaterThan(0);
  expect(result.second).toBeGreaterThan(0);
  expect(result.jump).toBeLessThan(1);
  expect(result.outside).toBeLessThan(0.5);
});
