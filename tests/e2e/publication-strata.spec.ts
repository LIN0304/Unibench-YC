import { fixtureSources, fixtureObservations } from "../score-fixture";
import { expect, test, type Locator, type Page } from "@playwright/test";

/** Where the chart fits, it is drawn whole, the chosen column with it. */
async function expectSelectedColumnVisible(page: Page) {
  await expect
    .poll(async () =>
      page.locator(".strata-plot").evaluate((plot) => {
        const column = plot.querySelector(".strata-column.is-selected");
        if (!column) return false;
        const frame = plot.getBoundingClientRect();
        const bounds = column.getBoundingClientRect();
        return (
          bounds.left >= Math.max(0, frame.left - 1) &&
          bounds.right <= Math.min(innerWidth, frame.right + 1) &&
          plot.scrollWidth <= plot.clientWidth + 1
        );
      }),
    )
    .toBe(true);
}

/**
 * Where eighteen columns do not fit, each report is a small hive to press:
 * the chosen one is whole on the screen and nothing scrolls sideways.
 */
async function expectHiveWhole(page: Page, hive: Locator) {
  const box = (await hive.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(
    await page
      .locator(".strata-hives")
      .evaluate((list) => list.scrollWidth - list.clientWidth),
  ).toBeLessThanOrEqual(1);
}

test("every imported publication is chosen in place, on a phone too, and nothing scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1050 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=observatory");
  const reports = page.locator(".strata-hives button");
  await expect(reports).toHaveCount(fixtureSources.length);
  // One cell of a hive for each score cell its report holds.
  expect(
    (
      await reports.evaluateAll((hives) =>
        hives.map((hive) => Number(hive.getAttribute("data-cells"))),
      )
    ).reduce((sum, cells) => sum + cells, 0),
  ).toBe(fixtureObservations.length);
  for (let index = 0; index < fixtureSources.length; index += 1) {
    const report = reports.nth(index);
    await report.scrollIntoViewIfNeeded();
    const pagePosition = await page.evaluate(() => ({
      x: scrollX,
      y: scrollY,
    }));
    await report.click();
    await expect(report).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".strata-publication-index")).toHaveText(
      `${String(index + 1).padStart(2, "0")} / ${fixtureSources.length}`,
    );
    await expectHiveWhole(page, report);
    expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual(
      pagePosition,
    );
  }
  await expect(
    page.getByRole("button", { name: "Next publication", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Previous publication", exact: true })
    .click();
  await expect(page.locator(".strata-publication-index")).toHaveText(
    `${String(fixtureSources.length - 1).padStart(2, "0")} / ${fixtureSources.length}`,
  );
  await reports.first().click();
  await expect(
    page.getByRole("button", { name: "Previous publication", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Next publication", exact: true })
    .click();
  await expect(page.locator(".strata-publication-index")).toHaveText(
    `02 / ${fixtureSources.length}`,
  );
  await expect(reports.nth(1)).toHaveAttribute("aria-pressed", "true");
});

for (const reduced of [false, true]) {
  test(`an empty Qwen source keeps its place and its words (${reduced ? "still" : "moving"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.emulateMedia({
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await page.goto("/?view=observatory");
    const reports = page.locator(".strata-report-list button");
    await reports.first().click();
    await expectSelectedColumnVisible(page);
    await reports.last().click();
    await expectSelectedColumnVisible(page);
    const qwen = reports.filter({ hasText: /Qwen/ });
    await expect(qwen).toHaveCount(1);
    await qwen.click();
    await expectSelectedColumnVisible(page);
    await expect(page.locator(".strata-inspector h3")).toContainText("Qwen");
    await expect(page.locator(".strata-no-cells")).toContainText(
      "No score cells acquired",
    );
    await expect(page.locator(".strata-count-pair strong")).toHaveText([
      "0",
      "0",
    ]);
    await expect(
      page.locator(".strata-column.is-selected .strata-voxel"),
    ).toHaveCount(0);
    await expect(reports).toHaveCount(fixtureSources.length);
    await expect(page.locator(".strata-voxel")).toHaveCount(
      fixtureObservations.length,
    );
    // Narrowed to a phone, the same report stays chosen, now as a hive.
    await page.setViewportSize({ width: 375, height: 1100 });
    const hive = page
      .locator(".strata-hives button")
      .filter({ hasText: /Qwen/ });
    await expect(hive).toHaveAttribute("aria-pressed", "true");
    await expect(hive).toHaveAttribute("data-cells", "0");
    await expectHiveWhole(page, hive);
  });
}
