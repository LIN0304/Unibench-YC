import { test, expect } from "@playwright/test";
import { menuButton } from "./helpers/rail";
import { fixtureModels } from "../score-fixture";

// These read the running local service. No request interception or source fetches.
test("real service exposes a fixed evidence path for every model and benchmark", async ({
  page,
  request,
}) => {
  const coverageResponse = await request.get("/api/coverage");
  expect(coverageResponse.ok()).toBeTruthy();
  const coverage = await coverageResponse.json();
  expect(
    coverage.models.map((model: { modelId: string }) => model.modelId).sort(),
  ).toEqual(fixtureModels.map((model) => model.id).sort());
  expect(coverage.benchmarks).toHaveLength(527);
  const priceResponse = await request.get("/api/prices");
  expect(priceResponse.ok()).toBeTruthy();
  const pricing = await priceResponse.json();
  expect(pricing.models).toHaveLength(fixtureModels.length);
  for (const model of pricing.models)
    expect(new URL(model.sourceUrl).protocol).toBe("https:");
  await page.goto("/?view=live");
  await expect(page.getByTestId("live-sources")).toHaveAttribute(
    "data-connected",
    "true",
  );
  await page
    .getByLabel("Search API pricing", { exact: true })
    .fill("GPT-6 Astra");
  const row = page.locator('[data-price-model="gpt-6-astra"]');
  await expect(row).toBeVisible();
  const model = pricing.models.find(
    (entry: { modelId: string }) => entry.modelId === "gpt-6-astra",
  );
  await expect(
    row.getByRole("link", { name: "Official pricing" }),
  ).toHaveAttribute("href", model.sourceUrl);
  await row.locator("summary").click();
  await expect(row).toContainText("272K");
  await page.screenshot({
    path: "artifacts/frontier/live-pricing-desktop.png",
    fullPage: true,
  });
  if (process.env.ATLAS_EXPECT_PRODUCTION === "1")
    await expect(page.locator('script[src*="@vite/client"]')).toHaveCount(0);
});

// The site is dark only (docs/COSMIC.md): the theme switch is gone, so the
// light half of this test went with it and real prices and mobile
// navigation are checked on the dark shell.
test("real prices and mobile navigation remain readable on the dark shell", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=live");
  await expect(page.getByTestId("live-sources")).toHaveAttribute(
    "data-connected",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page
    .getByLabel("Search API pricing", { exact: true })
    .fill("Fable 5.1");
  const row = page.locator('[data-price-model="claude-fable-5-1"]');
  await row
    .getByLabel("Pricing tier for Claude Fable 5.1", { exact: true })
    .selectOption("standard");
  await row.locator("summary").click();
  await expect(row).toContainText("Cache write · 5 minutes:");
  await expect(row).toContainText("Cache write · 1 hour:");
  const box = await page.evaluate(() => ({
    width: innerWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(box.scroll).toBeLessThanOrEqual(box.width);
  await page.screenshot({
    path: "artifacts/frontier/live-pricing-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await (
    await menuButton(
      page.getByRole("navigation", { name: "Mobile workspaces", exact: true }),
      "Frontier lab",
    )
  ).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Frontier lab",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/frontier/frontier-mobile.png",
    fullPage: false,
  });
});

test("skip navigation paints only while keyboard focused", async ({ page }) => {
  await page.goto("/?view=live");
  const skip = page.getByRole("link", {
    name: "Skip to benchmark workspace",
    exact: true,
  });
  await expect(skip).toHaveCSS("opacity", "0");
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Tab");
  await expect(skip).toHaveCSS("opacity", "0");
});
