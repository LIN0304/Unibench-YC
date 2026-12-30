import { expect, test, type Page } from "@playwright/test";
import { GOOD, SCREENS, look, stand, watch } from "./helpers/tale";

// Pulse studio (docs/DESIGN.md): eight questions, each with facts and a
// picture of its own. The first studio stands under "Everything".
test.use({ storageState: { cookies: [], origins: [] } });
const heading = (page: Page) => page.locator(".tale-words > [data-on]");
const open = async (page: Page) => {
  await page.goto("/dashboard?view=continuum");
  await expect(
    page.locator(".studio .tale-stage canvas").first(),
  ).toBeVisible();
};

for (const { name, ...size } of SCREENS)
  test(`the eight pictures read on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watch(page);
    await page.setViewportSize(size);
    await open(page);
    const titles = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      await stand(page, i);
      expect(await look(page), `picture ${i + 1}`).toEqual(GOOD);
      titles.add((await heading(page).innerText()).split("\n")[0]);
    }
    // No two of them say the same.
    expect(titles.size).toBe(8);
    expect(
      errors.filter((text) => !/50[234]|Failed to load/.test(text)),
    ).toEqual([]);
  });

test("a company, a kind of word, a model and a test can be chosen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 440, height: 764 });
  await open(page);
  await stand(page, 1);
  await expect(heading(page)).toContainText(/AI comes out on a \w+day\./);
  await page.getByRole("button", { name: "Anthropic", exact: true }).click();
  await expect(heading(page)).toContainText(/Anthropic likes a \w+day\./);
  await stand(page, 2);
  const words = page.getByRole("group", { name: "What the words promise" });
  await words.getByRole("button").nth(1).click();
  await expect(words.getByRole("button").nth(1)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await stand(page, 3);
  const before = await heading(page).locator("h1, h2").innerText();
  expect(before).toMatch(/^\d+ of 1,443 wrong\.$/);
  await page.getByRole("combobox", { name: "Model" }).selectOption("4");
  await expect(heading(page).locator("h1, h2")).not.toHaveText(before);
  await stand(page, 4);
  await expect(page.locator(".tale-foot")).toContainText("Simulated");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(heading(page)).toContainText("120 more times");
});

test("the last one is a game that keeps the score", async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 764 });
  await open(page);
  await stand(page, 7);
  const guess = page.getByRole("group", { name: "Your guess" });
  for (let round = 1; round <= 3; round += 1) {
    await expect(heading(page)).toContainText("Who did better?");
    await guess.getByRole("button").first().click();
    await expect(heading(page)).toContainText(/Right\.|the other one/);
    await expect(page.locator(".tale-foot")).toContainText(
      new RegExp(`[0-${round}] of ${round} right so far`),
    );
    await page.getByRole("button", { name: "Next pair" }).click();
  }
});

test("the first studio is still there, and a link to a chapter finds it", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "The first Pulse studio." }).click();
  await expect(page.locator("iframe")).toHaveCount(1);
  await page.goto("/dashboard?view=continuum#v=4&act=workflow");
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.locator(".studio")).toHaveCount(0);
});

test("stands still for a reader who wants no motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 440, height: 764 });
  await open(page);
  await stand(page, 3);
  await expect(page.getByRole("button", { name: "Replay" })).toHaveCount(0);
  const shot = () => page.locator(".tale-stage canvas").first().screenshot();
  await expect.poll(async () => (await shot()).equals(await shot())).toBe(true);
});
