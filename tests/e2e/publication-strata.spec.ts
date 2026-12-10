import { fixtureSources, fixtureObservations } from "../score-fixture";
import { expect, test, type Page } from "@playwright/test";

async function expectSelectedColumnVisible(page: Page) {
  await expect
    .poll(async () =>
      page.locator(".strata-scroll").evaluate((scroller) => {
        const column = scroller.querySelector(".strata-column.is-selected");
        if (!column) return false;
        const viewport = scroller.getBoundingClientRect();
        const bounds = column.getBoundingClientRect();
        return (
          bounds.left >= viewport.left - 1 && bounds.right <= viewport.right + 1
        );
      }),
    )
    .toBe(true);
}

test("all imported publications reveal only their horizontal chart column, including repeat selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1050 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=observatory");
  const reports = page.locator(".strata-report-list button");
  await expect(reports).toHaveCount(fixtureSources.length);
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
    await expectSelectedColumnVisible(page);
    expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual(
      pagePosition,
    );
  }
  await expect(
    page.getByRole("button", { name: "Next publication", exact: true }),
  ).toBeDisabled();
  await page
    .locator(".strata-scroll")
    .evaluate((element) => element.scrollTo({ left: 0, behavior: "instant" }));
  await reports.last().click();
  await expectSelectedColumnVisible(page);
  expect(
    await page
      .locator(".strata-scroll")
      .evaluate((element) => element.scrollLeft),
  ).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Previous publication", exact: true })
    .click();
  await expect(page.locator(".strata-publication-index")).toHaveText(
    `${String(fixtureSources.length - 1).padStart(2, "0")} / ${fixtureSources.length}`,
  );
  await expectSelectedColumnVisible(page);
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
  await expectSelectedColumnVisible(page);
});

for (const reduced of [false, true]) {
  test(`publication scrolling uses ${reduced ? "immediate" : "smooth"} motion and preserves empty Qwen source`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1100 });
    await page.emulateMedia({
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await page.addInitScript(() => {
      const original = Element.prototype.scrollTo;
      Element.prototype.scrollTo = function (
        ...args: Parameters<typeof original>
      ) {
        if (
          this instanceof HTMLElement &&
          this.classList.contains("strata-scroll")
        ) {
          this.dataset.requestedScrollBehavior =
            typeof args[0] === "object" ? args[0].behavior || "auto" : "auto";
        }
        return original.apply(this, args);
      } as typeof original;
    });
    await page.goto("/?view=observatory");
    const reports = page.locator(".strata-report-list button");
    await reports.first().click();
    await expectSelectedColumnVisible(page);
    await reports.last().click();
    await expectSelectedColumnVisible(page);
    await expect(page.locator(".strata-scroll")).toHaveAttribute(
      "data-requested-scroll-behavior",
      reduced ? "instant" : "smooth",
    );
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
    await page.setViewportSize({ width: 375, height: 1100 });
    await expectSelectedColumnVisible(page);
  });
}
