import { expect, test, type Page } from "@playwright/test";

// Motion in the model workspace (Taste motion contract): a new evaluation
// is a new measure, so its bars grow from the zero baseline while each row
// keeps its model's identity and glides to its new rank; selecting a model
// leaves every bar alone; a measured headline swaps and never counts; one
// indicator travels between the views. The Motion switch lands all of it.

async function openBars(page: Page) {
  // Record every row glide the page asks for, so the checks below do not
  // depend on catching a 340ms animation mid-flight.
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as Window & { rowGlides: string[] }).rowGlides = calls;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this instanceof HTMLElement && this.dataset.flip)
        calls.push(`${this.dataset.flip}:${JSON.stringify(keyframes)}`);
      return animate.call(this, keyframes, options);
    };
  });
  await page.goto("/?view=models&released=all");
  await expect(page.locator(".exact-score-bars > button")).toHaveCount(6);
}

const glides = (page: Page) =>
  page.evaluate(() => (window as Window & { rowGlides: string[] }).rowGlides);

/** Tags the current rows, bars, axis and headline so replacements show. */
const tag = (page: Page) =>
  page.evaluate(() => {
    for (const node of document.querySelectorAll(
      ".exact-score-bars > button, .exact-score-track > i, .score-bar-axis, .model-focus-current > strong",
    ))
      (node as HTMLElement).dataset.before = "";
  });

test("a new evaluation regrows bars from zero while rows keep their identity", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBars(page);
  await tag(page);
  // Gemini 3.8 Flash ranks sixth on Terminal-Bench 4.0 and second on DeepSWE.
  await page.getByLabel("Score evaluation").selectOption("deepswe-v1-1");
  const gemini = page.locator(
    '.exact-score-bars > button[data-flip="gemini-3-8-flash"]',
  );
  await expect(gemini.locator(".score-rank")).toHaveText("02");
  // Same row element: the model was never swapped for another in place.
  await expect(gemini).toHaveAttribute("data-before", "");
  await expect(
    page.locator(".exact-score-bars > button:not([data-before])"),
  ).toHaveCount(0);
  // Every bar is a new mark that grows from the baseline.
  await expect(page.locator(".exact-score-track > i[data-before]")).toHaveCount(
    0,
  );
  const grows = await page
    .locator(".exact-score-track > i")
    .evaluateAll((bars) =>
      bars.map((bar) =>
        bar
          .getAnimations()
          .some(
            (animation) =>
              (animation as CSSAnimation).animationName === "score-grow",
          ),
      ),
    );
  expect(grows).toEqual(Array(6).fill(true));
  // The new domain's ticks arrive with the new bars.
  await expect(page.locator(".score-bar-axis[data-before]")).toHaveCount(0);
  expect(
    (await glides(page)).some(
      (call) =>
        call.startsWith("gemini-3-8-flash:") && call.includes("translateY"),
    ),
  ).toBe(true);
  // The headline is the exact new value at once, in a new element.
  const headline = page.locator(".model-focus-current > strong");
  await expect(headline).toHaveText("74.1%");
  await expect(headline).not.toHaveAttribute("data-before", "");
  // Settled: rows rest in place and bars show their full length.
  await expect
    .poll(() =>
      page
        .locator(".exact-score-bars")
        .evaluate(
          (root) =>
            root
              .getAnimations({ subtree: true })
              .filter((a) => a.playState === "running").length,
        ),
    )
    .toBe(0);
  const scales = await page
    .locator(".exact-score-track > i")
    .evaluateAll((bars) => bars.map((bar) => getComputedStyle(bar).transform));
  expect(
    scales.every((t) => t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)"),
  ).toBe(true);
});

test("selecting a model moves only the highlight; no bar changes", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBars(page);
  await page.waitForTimeout(900);
  await tag(page);
  const before = (await glides(page)).length;
  await page.getByLabel("Search all models").fill("GPT-5.6 Sol");
  await page
    .locator(".model-card-main")
    .filter({
      has: page.getByRole("heading", { name: "GPT-5.6 Sol", exact: true }),
    })
    .click();
  await expect(
    page.locator(".exact-score-bars > button.selected"),
  ).toHaveAttribute("data-flip", "gpt-5-6-sol");
  await expect(
    page.locator(".exact-score-track > i:not([data-before])"),
  ).toHaveCount(0);
  await expect(page.locator(".score-bar-axis")).toHaveAttribute(
    "data-before",
    "",
  );
  expect((await glides(page)).length).toBe(before);
  await expect(page.locator(".model-focus-current > strong")).toHaveText(
    "37.3%",
  );
});

test("one indicator travels between the score views and presentations", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBars(page);
  const offset = (group: string, active: string) =>
    page.locator(group).evaluate((root, active) => {
      const button = root.querySelector(active)!.getBoundingClientRect();
      const frame = root.getBoundingClientRect();
      return Math.abs(
        parseFloat(
          (root as HTMLElement).style.getPropertyValue("--indicator-x"),
        ) -
          (button.left - frame.left - root.clientLeft + root.scrollLeft),
      );
    }, active);
  const presentation = ".score-theater-heading .segmented-control";
  await expect(page.locator(presentation)).toHaveAttribute(
    "data-indicator",
    "ready",
  );
  await page
    .locator(presentation)
    .getByRole("button", { name: "Profiles", exact: true })
    .click();
  await expect
    .poll(() => offset(presentation, 'button[aria-pressed="true"]'))
    .toBeLessThan(1);
  // Only the traveling pill is drawn; the pressed button has no fill of its own.
  await expect(
    page
      .locator(presentation)
      .getByRole("button", { name: "Profiles", exact: true }),
  ).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  const tabs = ".model-workspace-tabs";
  await expect(page.locator(tabs)).toHaveAttribute("data-indicator", "ready");
  await page
    .locator(tabs)
    .getByRole("button", { name: /^Every score/ })
    .click();
  await expect.poll(() => offset(tabs, "button.active")).toBeLessThan(1);
  expect(
    await page
      .locator(`${tabs} button.active`)
      .evaluate((button) => getComputedStyle(button, "::after").opacity),
  ).toBe("0");
});

test("the Motion switch lands reorders, bars and the 3D orbit at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBars(page);
  await page.getByRole("button", { name: "Reduce motion" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  const before = (await glides(page)).length;
  await page.getByLabel("Score evaluation").selectOption("deepswe-v1-1");
  await expect(
    page.locator(
      '.exact-score-bars > button[data-flip="gemini-3-8-flash"] .score-rank',
    ),
  ).toHaveText("02");
  expect((await glides(page)).length).toBe(before);
  expect(
    await page
      .locator(".exact-score-bars")
      .evaluate((root) => root.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await expect(page.locator(".score-bar-axis")).toHaveCSS("opacity", "1");

  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "3D", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Start automatic score orbit" }),
  ).toBeDisabled();
  // Releasing the switch gives the orbit back; engaging it mid-orbit stops it.
  await page.getByRole("button", { name: "Reduce motion" }).click();
  const orbit = page.getByRole("button", {
    name: "Start automatic score orbit",
  });
  await expect(orbit).toBeEnabled();
  await orbit.click();
  await expect(
    page.getByRole("button", { name: "Pause automatic score orbit" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reduce motion" }).click();
  await expect(
    page.getByRole("button", { name: "Start automatic score orbit" }),
  ).toBeDisabled();
});

// A comparison that rescales a non-% axis draws a new ruler: bars on it are
// new marks that regrow, never old lengths gliding between two scales.
test("a rescaled axis regrows its bars instead of gliding across scales", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(
    "/?view=models&scoreSource=deepseek-v4-1-flash-2026-09-10&scoreMetric=hle-pass-1-instruct-full-set-deepseek-v4-1-flash-2026-09-10&model=kimi-k3",
  );
  const kimi = page.locator(
    '.exact-score-bars > button[data-flip="kimi-k3"] .exact-score-track > i',
  );
  await expect(kimi).toHaveCount(1);
  const axisBefore = await page.locator(".score-bar-axis").innerText();
  await kimi.evaluate((node) => ((node as HTMLElement).dataset.before = ""));
  await page.getByRole("button", { name: "Compare this model" }).click();
  await expect(page.locator(".score-bar-axis")).not.toHaveText(axisBefore);
  await expect(kimi).not.toHaveAttribute("data-before", /.*/);
  expect(
    await kimi.evaluate((node) =>
      node
        .getAnimations()
        .some((animation) => !(animation as CSSAnimation).animationName),
    ),
  ).toBe(false);
  expect(
    await kimi.evaluate((node) => getComputedStyle(node).transitionProperty),
  ).not.toMatch(/width|left/);
});
