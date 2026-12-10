import { expect, test } from "@playwright/test";

// Scroll choreography (useScrollReveal) and scroll-linked motion
// (useScrollProgress). Blocks below the fold wait, then arrive as the reader
// reaches them, each kind in its own way; a progress line tracks the page.
// Under reduced motion nothing waits: every page renders complete and still.

test("sections arrive as the reader scrolls, and a line tracks the page", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const waiting = page.locator(".reveal-pending[data-reveal]");
  await expect.poll(() => waiting.count()).toBeGreaterThan(0);
  // Several kinds of arrival, not one fade for everything.
  const kinds = await page
    .locator("[data-reveal]")
    .evaluateAll(
      (nodes) => new Set(nodes.map((n) => n.getAttribute("data-reveal"))).size,
    );
  expect(kinds).toBeGreaterThan(2);

  const target = page.locator(".reveal-pending[data-reveal]").last();
  const id = await target.evaluate((node) => {
    node.setAttribute("data-test-reveal", "");
    return node.getAttribute("data-reveal");
  });
  expect(id).toBeTruthy();
  const marked = page.locator("[data-test-reveal]");
  await marked.scrollIntoViewIfNeeded();
  await expect(marked).toHaveClass(/reveal-in/);
  await expect(marked).not.toHaveClass(/reveal-pending/);
  await expect(marked).toHaveCSS("opacity", "1", { timeout: 4_000 });

  const line = page.locator(".scroll-progress");
  await expect(line).toHaveClass(/is-scrollable/);
  await expect
    .poll(() =>
      line.evaluate((node) =>
        Number(getComputedStyle(node).getPropertyValue("--scroll-progress")),
      ),
    )
    .toBeGreaterThan(0);
});

test("a block holding a slider waits in place, so its handles never move", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=models");
  const timeline = page.locator(".timeline-v2");
  await expect(timeline).toHaveAttribute("data-reveal", "fade");
  await expect(timeline).toHaveClass(/reveal-pending/);
  // Waiting, it is only transparent. A pointer aimed at a handle before the
  // reveal still lands on it after.
  await expect(timeline).toHaveCSS("transform", "none");
  const top = () =>
    timeline.evaluate(
      (node) => node.getBoundingClientRect().top + window.scrollY,
    );
  await expect
    .poll(() =>
      page
        .locator(".model-workspace")
        .evaluate((node) => node.getAnimations().length),
    )
    .toBe(0);
  const before = await top();
  // Bring its top well into the reveal band (the cosmic header's frame
  // line and trace row put it further down than a fixed 400px reaches).
  await page.evaluate((y) => window.scrollTo(0, y - innerHeight * 0.6), before);
  await expect(timeline).toHaveClass(/reveal-in/);
  expect(Math.abs((await top()) - before)).toBeLessThan(1);
});

test("under reduced motion every page renders complete and still", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const view of ["dashboard", "evidence", "reviews", "journal"]) {
    await page.goto(`/dashboard?view=${view}`);
    await expect(page.locator(".main-content")).toBeVisible();
    await expect(page.locator("[data-reveal]"), view).toHaveCount(0);
    await expect(page.locator(".reveal-pending"), view).toHaveCount(0);
  }
});

// The dashboard's own Motion switch (src/lib/motion.ts) is equivalent to the
// system preference: it applies before the first frame, persists in this
// browser, releases anything waiting to arrive, and can only reduce motion.
test("the Motion switch reduces motion everywhere and survives a reload", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const toggle = page.getByRole("button", { name: "Reduce motion" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(() => page.locator(".reveal-pending[data-reveal]").count())
    .toBeGreaterThan(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  // Switched mid-page: blocks still waiting become visible at once.
  const waiting = page.locator(".reveal-pending[data-reveal]").last();
  await expect(waiting).toHaveCSS("opacity", "1");
  await expect(waiting).toHaveCSS("animation-name", "none");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  await expect(page.locator("[data-reveal]")).toHaveCount(0);
  await expect(page.locator(".reveal-pending")).toHaveCount(0);

  await page.getByRole("button", { name: "Reduce motion" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-motion", /./);
});

test("a system request for reduced motion cannot be switched off", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  const toggle = page.getByRole("button", { name: "Reduce motion" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toBeDisabled();
});

test("page changes travel the rail's way and one indicator follows the selection", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const html = page.locator("html");
  const rail = page.locator(".rail-navigation");
  await expect(rail).toHaveAttribute("data-indicator", "ready");
  const indicatorTop = () =>
    rail.evaluate((node) =>
      parseFloat(node.style.getPropertyValue("--indicator-y")),
    );
  const buttonTop = (name: string) =>
    page.locator(`.rail-button[aria-label="${name}"]`).evaluate((button) => {
      const frame = button.closest(".rail-navigation")!;
      return (
        button.getBoundingClientRect().top -
        frame.getBoundingClientRect().top +
        frame.scrollTop
      );
    });

  // Only one selection style is drawn once the indicator is placed.
  await expect(page.locator('.rail-button[aria-current="page"]')).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  expect(
    Math.abs((await indicatorTop()) - (await buttonTop("Overview"))),
  ).toBeLessThan(1);

  // Transitions are feature-detected; the direction is only exposed while
  // one runs. A view whose code is still loading starts its transition when
  // the code arrives, not inside the click, so every direction the root
  // takes is recorded from just before the click.
  const supported = await page.evaluate(
    () => "startViewTransition" in document,
  );
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __vt: string[] }).__vt = seen;
    new MutationObserver(() => {
      const vt = document.documentElement.dataset.vt;
      if (vt) seen.push(vt);
    }).observe(document.documentElement, { attributeFilter: ["data-vt"] });
  });
  await page.locator('.rail-button[aria-label="Model scores"]').click();
  await expect(page.locator(".page-title")).toHaveText("Model intelligence");
  if (supported)
    expect(
      await page.evaluate(() => (window as unknown as { __vt: string[] }).__vt),
    ).toEqual(["forward"]);
  await expect(html).not.toHaveAttribute("data-vt", /./);
  await expect
    .poll(async () =>
      Math.abs((await indicatorTop()) - (await buttonTop("Model scores"))),
    )
    .toBeLessThan(1);

  await page.locator('.rail-button[aria-label="Overview"]').click();
  if (supported)
    expect(await html.evaluate((node) => node.dataset.vt)).toBe("back");
  await expect(page.locator(".page-title")).toHaveText("Overview");
  await expect(html).not.toHaveAttribute("data-vt", /./);
});

test("a counting figure is decoration; assistive technology reads the exact value", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/dashboard?view=dashboard");
  // The collection figure is a pixel numeral (SPEC B1): the grid is hidden
  // from assistive technology, which reads its exact twin.
  const figure = page.locator(".ov-kpis .cs-pixel-numeral-wrap").first();
  await expect(figure.locator(".cs-sr")).toHaveText("527");
  await expect(figure.locator(".cs-pixel-numeral")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
});

test("with the Motion switch on, the page title stays put as the page scrolls", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    localStorage.setItem("unibench-motion", "reduced"),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard?view=models");
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
  await page.evaluate(() => window.scrollTo(0, 400));
  const title = page.locator(".page-header > :first-child");
  await expect(title).toHaveCSS("opacity", "1");
  expect(
    await title.evaluate((node) => getComputedStyle(node).translate),
  ).toMatch(/^(none|0px)$/);
});
