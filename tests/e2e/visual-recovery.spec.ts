import { expect, test } from "@playwright/test";

test("an unavailable galaxy bundle keeps the workspace usable with a 2D fallback", async ({
  page,
}) => {
  // The galaxy's own module, built (/assets/BenchmarkGalaxy-*.js) or
  // served by the dev server (/src/components/galaxy/BenchmarkGalaxy.tsx).
  await page.route(
    (url) =>
      /\/assets\/BenchmarkGalaxy-[^/]+\.js$|\/BenchmarkGalaxy\.tsx$/.test(
        url.pathname,
      ),
    (route) => route.abort(),
  );
  await page.goto("/?view=explore");
  await expect(
    page.getByRole("heading", { name: "This view couldn’t load." }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Search benchmark catalog" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Use the 2D map" }).click();
  await expect(page.locator(".treemap-group").first()).toBeVisible();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(12);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("an unavailable score scene preserves exact values through the bars fallback", async ({
  page,
}) => {
  // The score scene's own module, built or served by the dev server.
  await page.route(
    (url) =>
      /\/assets\/ScoreStage-[^/]+\.js$|\/ScoreStage\.tsx$/.test(url.pathname),
    (route) => route.abort(),
  );
  await page.goto("/?view=models");
  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "3D", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "This view couldn’t load." }),
  ).toBeVisible();
  await expect(page.getByLabel("Score source report")).toBeVisible();
  await page.getByRole("button", { name: "Use score bars" }).click();
  await expect(page.locator(".exact-score-bars")).toContainText("57.9%");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
