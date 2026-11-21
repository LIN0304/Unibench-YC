import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
const published: { families: { id: string; label: string }[] } = JSON.parse(
  readFileSync(new URL("../../data/benchmarks/families.json", import.meta.url), "utf8"),
);

for (const viewport of [{ width: 393, height: 780 }, { width: 1366, height: 850 }]) {
  test.describe(`evidence rooms at ${viewport.width}px`, () => {
    test.use({ viewport, reducedMotion: "reduce" });

    test("a catalog family opens its dossier and returns to the Universe", async ({ page }) => {
      await page.goto("/dashboard?view=lineage");
      const narrow = viewport.width === 393;
      if (narrow) {
        await page.getByText("List the 50 families in Software engineering", { exact: true }).click();
      }
      const row = narrow
        ? page.getByRole("region", { name: "Software engineering", exact: true }).locator("li[data-family]").first()
        : page.locator("#lg-ch-every tbody tr[data-family]").first();
      await expect(row).toBeVisible();
      const id = await row.getAttribute("data-family");
      const family = published.families.find(item => item.id === id);
      expect(family).toBeDefined();
      await row.getByRole("button").click();
      await expect(page.locator("#lg-dossier-title")).toContainText(family!.label);
      await expect.poll(() => new URL(page.url()).searchParams.get("family")).toBe(id);
      await page.getByRole("button", { name: "Back to Universe" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.has("family")).toBe(false);
      await expect(page.locator("#lg-dossier-title")).toHaveCount(0);
    });

    test("the release table filters real models and resets their order", async ({ page }) => {
      await page.goto("/dashboard?view=launches");
      const search = page.getByPlaceholder("Model name or API id");
      await search.fill("gpt-3.5-turbo");
      const rows = page.locator("#rl-every tbody tr");
      await expect(rows.first()).toContainText(/GPT-3\.5 Turbo/i);
      await expect(rows.first()).toContainText(/OpenAI/i);
      await page.getByRole("button", { name: /^Release date/i }).click();
      await expect(page.getByRole("button", { name: "Ledger order" })).toBeVisible();
      await page.getByRole("button", { name: "Ledger order" }).click();
      await expect(page.getByRole("button", { name: "Ledger order" })).toHaveCount(0);
      await search.fill("__no_model_with_this_identifier__");
      await expect(page.locator("#rl-every tbody tr")).toHaveCount(0);
      await search.fill("");
      await expect(rows.first()).toBeVisible();
    });
  });
}

for (const room of [
  { view: "lineage", action: "Export families", component: "BenchmarkGraphView", filename: "unibench-benchmark-families.csv", example: "SWE-bench" },
  { view: "launches", action: "Export ledger", component: "ModelReleasesView", filename: "unibench-model-releases.csv", example: "GPT-3.5 Turbo" },
]) {
  test(`${room.view} enables its export after the lazy module is available`, async ({ page }) => {
    let release!: () => void;
    const resumed = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    const chunk = new RegExp(`/assets/${room.view}-[^/]+\\.js$|/${room.component}\\.tsx$`);
    await page.route(url => chunk.test(url.pathname), async route => {
      held = true;
      await resumed;
      await route.continue();
    });
    try {
      await page.goto(`/dashboard?view=${room.view}`, { waitUntil: "commit" });
      const action = page.getByRole("button", { name: new RegExp(room.action, "i") });
      await expect.poll(() => held).toBe(true);
      await expect(action).toBeDisabled();
      release();
      await expect(action).toBeEnabled();
      const download = page.waitForEvent("download");
      await action.click();
      const result = await download;
      expect(result.suggestedFilename()).toBe(room.filename);
      expect(await readFile((await result.path())!, "utf8")).toContain(room.example);
    } finally { release(); }
  });
}
