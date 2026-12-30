import { expect, test, type Frame, type Page } from "@playwright/test";

// Frontier Pulse's chapter motion: each chapter's figure is read in when the
// chapter arrives; a redraw of the same evidence (a selection, a simulation
// step) stays steady instead of replaying that arrival; changes glide or roll
// to their new values; and without motion nothing moves.

async function home(page: Page, reduce = false): Promise<Frame> {
  await page.setViewportSize({ width: 1440, height: 900 });
  if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pulse/studio");
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
async function go(frame: Frame, act: number) {
  await frame.evaluate((a) => (window as any).__CONTINUUM__.go(a), act);
  await expect(frame.locator("body")).toHaveAttribute("data-act", String(act));
}
// Names of the animations running under a selector, with how many of each.
const running = (frame: Frame, selector: string) =>
  frame.evaluate((selector) => {
    const names: Record<string, number> = {};
    for (const run of document
      .querySelector(selector)!
      .getAnimations({ subtree: true })) {
      if (run.playState !== "running") continue;
      const name = (run as CSSAnimation).animationName || "script";
      names[name] = (names[name] || 0) + 1;
    }
    return names;
  }, selector);

test("Context reads its matrix in on arrival, and a new selection only locks on", async ({
  page,
}) => {
  const frame = await home(page);
  await go(frame, 3);
  const cells = await frame.locator("#matrix td button").count();
  await expect
    .poll(() => running(frame, "#matrix").then((names) => names["pj-wipe"]))
    .toBe(cells);
  expect((await running(frame, "#matrix"))["pj-lock"]).toBe(1);
  await expect
    .poll(
      () => running(frame, "#matrix").then((names) => names["pj-wipe"] || 0),
      { timeout: 5000 },
    )
    .toBe(0);

  // Selecting another cell redraws the same marks: steady, no second read.
  await frame
    .locator("#matrix td button:not(.selected):not(.nonnumeric)")
    .first()
    .click();
  await page.keyboard.press("Escape");
  await expect(frame.locator("#matrix")).toHaveAttribute("data-pj-steady", "");
  const steady = await running(frame, "#matrix");
  expect(steady["pj-wipe"] || 0).toBe(0);
  expect(steady["mp-fade"] || 0).toBe(0);

  // The next page is new evidence: it is read in.
  await frame.locator("#matrix-next").click();
  await expect(frame.locator("#matrix")).not.toHaveAttribute(
    "data-pj-steady",
    "",
  );
  expect((await running(frame, "#matrix"))["pj-wipe"]).toBeGreaterThan(0);
});

test("Compare keeps its bars drawn on a new order, and the rows glide", async ({
  page,
}) => {
  const frame = await home(page);
  await go(frame, 4);
  await expect
    .poll(
      () =>
        running(frame, "#comparison-chart").then(
          (names) =>
            (names["pj-cc-run"] || 0) +
            (names["pj-grow-x"] || 0) +
            (names["mp-grow"] || 0),
        ),
      { timeout: 5000 },
    )
    .toBe(0);
  const before = await frame
    .locator("#comparison-chart .bar-row .bar-label")
    .allTextContents();
  await frame.locator("#sort-button").click();
  await expect(frame.locator("#comparison-chart")).toHaveClass(/pj-steady/);
  const after = await frame
    .locator("#comparison-chart .bar-row .bar-label")
    .allTextContents();
  expect(after).not.toEqual(before);
  const names = await running(frame, "#comparison-chart");
  expect(names["pj-cc-run"] || 0).toBe(0);
  expect(names["pj-grow-x"] || 0).toBe(0);
  expect(names["mp-grow"] || 0).toBe(0);
  expect(names.script).toBeGreaterThan(0);
});

test("the workflow's track follows the simulation, not the stage being read", async ({
  page,
}) => {
  const frame = await home(page);
  await go(frame, 6);
  const flow = () =>
    frame.evaluate(() =>
      Number(
        getComputedStyle(
          document.querySelector("#workflow-graph")!,
        ).getPropertyValue("--pj-flow"),
      ),
    );
  expect(await flow()).toBe(0);
  // Reading about a stage moves nothing along the track.
  await frame.locator(".workflow-node").nth(3).click();
  expect(await flow()).toBe(0);
  await frame.locator("#run-play").click();
  await expect(frame.locator("#workflow-graph")).toHaveAttribute(
    "data-pj-run",
    "running",
  );
  await expect
    .poll(() =>
      running(frame, "#workflow-graph").then((names) => names["pj-beat"] || 0),
    )
    .toBe(1);
  await expect(frame.locator("#workflow-graph")).toHaveAttribute(
    "data-pj-run",
    "complete",
    { timeout: 15_000 },
  );
  expect(await flow()).toBe(1);
  // Every simulated stage carries its check.
  const checks = await frame
    .locator(".workflow-node.done")
    .evaluateAll((nodes) =>
      nodes.map(
        (node) =>
          getComputedStyle(node, "::before").maskImage ||
          getComputedStyle(node, "::before").webkitMaskImage,
      ),
    );
  expect(checks).toHaveLength(6);
  for (const check of checks) expect(check).toContain("svg");
});

test("a failed gate shakes once, and reading another stage replays nothing", async ({
  page,
}) => {
  const frame = await home(page);
  await go(frame, 6);
  await frame.locator("label:has(#run-fail)").click();
  await expect(frame.locator("#run-fail")).toBeChecked();
  await frame.locator("#run-play").click();
  await expect(frame.locator("#workflow-graph")).toHaveAttribute(
    "data-pj-run",
    "blocked",
    { timeout: 15_000 },
  );
  const motion = () =>
    frame.evaluate(() => ({
      gate: getComputedStyle(document.querySelector(".workflow-node.failed")!)
        .animationName,
      checks: [...document.querySelectorAll(".workflow-node.done")].map(
        (node) => getComputedStyle(node, "::before").animationName,
      ),
      line: getComputedStyle(
        document.querySelector("#run-events li:last-child")!,
      ).animationName,
    }));
  // The failure is news: the gate shakes and its trace line slides in.
  await expect
    .poll(motion)
    .toMatchObject({ gate: "pj-shake", line: "pj-event" });
  // Reading about another stage redraws the same run, and nothing replays.
  await frame.locator(".workflow-node").nth(1).click();
  await expect(frame.locator("#workflow-title")).toHaveText(/plan/i);
  await expect.poll(motion).toEqual({
    gate: "none",
    checks: ["none", "none", "none", "none"],
    line: "none",
  });
});

test("the scenario's figures roll to their new values", async ({ page }) => {
  const frame = await home(page);
  await go(frame, 7);
  const seen = await frame.evaluate(async () => {
    const studio = document.querySelector("#scenario-studio")!;
    const slots = () =>
      studio.querySelector(
        "[data-scenario-output] .policy-stat:nth-child(2) b",
      )!.textContent!;
    const values = new Set([slots()]);
    const watch = new MutationObserver(() => values.add(slots()));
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
    return { values: [...values], final: slots() };
  });
  expect(seen.final).toBe("180");
  const between = seen.values.map(Number).filter((v) => v > 36 && v < 180);
  expect(between.length).toBeGreaterThan(0);
});

test("Absence splits all original cells between its two counts", async ({
  page,
}) => {
  const frame = await home(page, true);
  await go(frame, 2);
  const split = frame.locator(".coverage-labels .pj-split");
  await expect(split).toBeVisible();
  await expect(split.locator(".pj-split-key")).toContainText("82% numeric");
  await expect(split.locator(".pj-split-key")).toContainText(
    "of 2,022 original cells",
  );
  await expect(split.locator(".pj-split-key")).toContainText("18% nonnumeric");
  const widths = await split.evaluate((node) => {
    const [numeric, missing] = [
      ...node.querySelectorAll(".pj-split-bar i"),
    ].map((i) => i.getBoundingClientRect().width);
    return numeric / (numeric + missing);
  });
  expect(widths).toBeCloseTo(1664 / 2022, 1);
  // The filter's kind stays lit; the other share dims.
  await frame.locator('.filter-row [data-kind="numeric"]').click();
  await expect
    .poll(() =>
      split
        .locator(".pj-split-missing")
        .evaluate((i) => Number(getComputedStyle(i).opacity)),
    )
    .toBeLessThan(0.5);
});

test("without motion the chapters arrive still", async ({ page }) => {
  const frame = await home(page, true);
  await expect(frame.locator("body")).toHaveAttribute("data-pj-motion", "off");
  for (const act of [1, 2, 3, 4, 5]) {
    await go(frame, act);
    const names = await frame.evaluate((a) => {
      const panel = document.querySelectorAll(".panel")[a];
      return [
        getComputedStyle(panel, "::after").animationName,
        ...panel
          .getAnimations({ subtree: true })
          .map((run) => (run as CSSAnimation).animationName),
      ];
    }, act);
    expect(
      names.filter((name) => name && name !== "none"),
      `chapter ${act}`,
    ).toEqual([]);
  }
  await go(frame, 6);
  await frame.locator("#run-play").click();
  await expect(frame.locator("#workflow-graph")).toHaveAttribute(
    "data-pj-run",
    "running",
  );
  expect(await running(frame, "#workflow-graph")).toEqual({});
});
