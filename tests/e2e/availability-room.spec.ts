import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const snapshot: {
  columns: string[];
  tables: { provider: string[] };
  rows: unknown[][];
} = JSON.parse(
  readFileSync(
    new URL("../../data/availability/status.json", import.meta.url),
    "utf8",
  ),
);
const deepSeek = snapshot.tables.provider.indexOf("DeepSeek");
const providerColumn = snapshot.columns.indexOf("provider");
const expectedRows = snapshot.rows.filter(
  (row) => row[providerColumn] === deepSeek,
);

for (const viewport of [
  { width: 393, height: 780 },
  { width: 1366, height: 850 },
]) {
  test.describe(`API availability at ${viewport.width}px`, () => {
    test.use({ viewport, reducedMotion: "reduce" });
    test("the release action selects availability, filtering and keyboard tabs preserve intent", async ({
      page,
    }) => {
      await page.goto("/dashboard?view=launches");
      await page
        .getByRole("button", { name: "API availability", exact: true })
        .click();
      const active = page.getByRole("tab", { name: /^API availability/ });
      await expect(active).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(/liveTab=availability/);
      const panel = page.getByRole("tabpanel", { name: /^API availability/ });
      await expect(
        panel.getByRole("heading", { name: "API availability", exact: true }),
      ).toBeVisible();

      const visible = panel.locator(".av-every-table tbody tr:not([hidden])");
      await expect(visible).toHaveCount(snapshot.rows.length);
      const filter = panel.getByLabel("Entries by provider");
      await filter.selectOption("DeepSeek");
      await expect(visible).toHaveCount(expectedRows.length);
      await expect(visible.first()).toContainText("DeepSeek");
      await panel.getByRole("button", { name: "Show every entry" }).click();
      await expect(visible).toHaveCount(snapshot.rows.length);
      await active.focus();
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByRole("tab", { name: /^API pricing/ }),
      ).toBeFocused();
      await expect(page).toHaveURL(/liveTab=pricing/);
      await page.keyboard.press("End");
      await expect(active).toBeFocused();
      await expect(page).toHaveURL(/liveTab=availability/);
      await page.reload();
      await expect(
        panel.getByRole("heading", { name: "API availability", exact: true }),
      ).toBeVisible();
    });
  });
}
