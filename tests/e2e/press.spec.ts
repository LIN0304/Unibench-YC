import { expect, test, type Page } from "@playwright/test";

/*
 * A pressed control is drawn a little smaller, then springs past its size
 * (src/cosmic/press.ts). That is a picture of it: nothing that lays the page
 * out may take the drawn size for the real one.
 */
const full = async (page: Page, view: string) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/dashboard?view=${view}&depth=full`);
};

test("the mission map keeps its place while its steps are pressed in a run", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await full(page, "monitor");
  const steps = page.locator(".mission-steps button");
  await expect(steps).toHaveCount(8);
  const parts = () =>
    page
      .locator(".mission-map, .mission-steps, .mission-steps button")
      .evaluateAll((all) => all.map((el) => (el as HTMLElement).offsetHeight));
  const before = await parts();
  // Eight presses while the run draws the map for every frame.
  for (let i = 0; i < 8; i += 1) {
    await steps.nth(i).click();
    await page.waitForTimeout(250);
    expect(await parts()).toEqual(before);
  }
  await page
    .locator(".mission-clock")
    .getByRole("button", { name: "Stop", exact: true })
    .click();
  await steps.nth(3).click();
  await page.waitForTimeout(700);
  expect(await parts()).toEqual(before);
  expect(errors).toEqual([]);
});

test("the plate that slides under a chosen tab has the tab's own size", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await full(page, "reviews");
  const tabs = page.locator(".rv-tabs.has-sliding-indicator");
  await expect(tabs).toBeVisible();
  for (const tab of await tabs.locator("[role=tab], button").all()) {
    if (!(await tab.isEnabled())) continue;
    await tab.click();
    await page.waitForTimeout(700);
    const [plate, own] = await tabs.evaluate((root) => {
      const read = (name: string) =>
        parseFloat((root as HTMLElement).style.getPropertyValue(name));
      const on = root.querySelector<HTMLElement>(
        "[aria-selected=true], [aria-pressed=true]",
      )!;
      const [a, b] = [on.getBoundingClientRect(), root.getBoundingClientRect()];
      return [
        ["x", "y", "w", "h"].map((side) => read(`--indicator-${side}`)),
        [
          a.left - b.left - root.clientLeft + root.scrollLeft,
          a.top - b.top - root.clientTop + root.scrollTop,
          a.width,
          a.height,
        ],
      ];
    });
    for (const [k, value] of plate.entries())
      expect(Math.abs(value - own[k])).toBeLessThan(0.6);
  }
});

test("motion turned off during a press stops it at once", async ({ page }) => {
  await full(page, "reviews");
  const tab = page.getByRole("tab", { name: "Identity & sources" });
  await tab.click();
  const moving = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (one) =>
              one.playState === "running" &&
              (one.effect as KeyframeEffect)
                .getKeyframes()
                .some((frame) => "scale" in frame),
          ).length,
    );
  expect(await moving()).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await moving()).toBe(0);
  // And none begins from here on.
  await page.getByRole("tab", { name: "Review scope", exact: true }).click();
  expect(await moving()).toBe(0);
  await expect(page.locator("[data-press]")).toHaveCount(0);
});

test("the light of a press has round corners on a row that has none", async ({
  page,
}) => {
  await page.setViewportSize({ width: 440, height: 900 });
  await page.goto("/dashboard?view=space&depth=simple");
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  const light = page.locator("[data-press]");
  const corner = async (name: string) => {
    const row = page
      .getByRole("navigation", { name: "Mobile workspaces" })
      .getByRole("button", { name, exact: true });
    await row.scrollIntoViewIfNeeded();
    const own = await row.evaluate((el) => getComputedStyle(el).borderRadius);
    const box = (await row.boundingBox())!;
    await expect(light).toHaveCount(0);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const lit = await light.evaluate((el) => getComputedStyle(el).borderRadius);
    await page.mouse.up();
    return [own, lit];
  };
  const [folder, itsLight] = await corner("Research");
  expect(folder).toBe("0px");
  expect(parseFloat(itsLight)).toBeGreaterThanOrEqual(12);
  // What has corners keeps them.
  const [page1, same] = await corner("Model space");
  expect(same).toBe(page1);
  expect(parseFloat(same)).toBeGreaterThan(0);
});
