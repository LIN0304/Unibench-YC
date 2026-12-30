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
  const steps = page.locator(".dag-node");
  await expect(steps).toHaveCount(8);
  const heights = () =>
    steps.evaluateAll((all) =>
      all.map((el) => (el as HTMLElement).offsetHeight),
    );
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  // Eight presses while the run redraws the map several times a second.
  for (let i = 0; i < 8; i += 1) {
    await steps.nth(i).click();
    await page.waitForTimeout(250);
  }
  await page.getByRole("button", { name: "Pause simulation" }).click();
  await expect(steps).toHaveCount(8);
  const rows = await heights();
  await steps.nth(3).click();
  await page.waitForTimeout(700);
  expect(await heights()).toEqual(rows);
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
