import { expect, test, type Page } from "@playwright/test";
import { GOOD, SCREENS, look, stand, watch } from "./helpers/tale";

// The Evidence page (docs/DESIGN.md): four pictures, and every word of the
// method under them, folded.
test.use({ storageState: { cookies: [], origins: [] } });
const open = async (page: Page) => {
  await page.goto("/dashboard?view=evidence");
  await expect(
    page.locator(".evidence .tale-stage canvas").first(),
  ).toBeVisible();
};

for (const { name, ...size } of SCREENS)
  test(`the four pictures read on a ${name}`, async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize(size);
    await open(page);
    for (let i = 0; i < 4; i += 1) {
      await stand(page, i);
      expect(await look(page), `picture ${i + 1}`).toEqual(GOOD);
    }
    expect(
      errors.filter((text) => !/50[234]|Failed to load/.test(text)),
    ).toEqual([]);
  });

test("one number after another is followed to its page", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 764 });
  await open(page);
  await stand(page, 1);
  const picture = page.locator(".tale-stage [role=img], .tale-stage canvas");
  const link = page.getByRole("link", { name: "Open the page" });
  await expect(link).toHaveAttribute("href", /^https:\/\/epoch\.ai\//);
  const told = () =>
    page.locator(".tale-stage [aria-label*='Who ran it']").first();
  await expect(told()).toHaveCount(1);
  const before = await told().getAttribute("aria-label");
  await page.getByRole("button", { name: "Another number" }).click();
  await expect(told()).not.toHaveAttribute("aria-label", before!);
  await expect(picture.first()).toBeVisible();
});

test("the words are folded, and every one is there", async ({ page }) => {
  await open(page);
  const folds = page.locator(".evidence-workspace > details");
  await expect(folds).toHaveCount(4);
  for (const fold of await folds.all()) {
    await expect(fold).not.toHaveAttribute("open", /.*/);
    await fold.locator("summary").first().click();
    await expect(fold).toHaveAttribute("open", /.*/);
  }
  const wide = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(wide).toBe(0);
});
