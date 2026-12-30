import { expect, test, type Locator } from "@playwright/test";
import held from "../../data/availability/held.json" with { type: "json" };
import data from "../../data/independent/models.json" with { type: "json" };
import additions from "../../data/releases/additions.json" with { type: "json" };

/*
 * "Add a model" is one list of every model: the newest first, each with its
 * company's mark, for all companies until the reader picks one.
 */
const closed = new Set(held.held.map(({ name }) => name));
/** Every model the space can show: nobody outside can use a held one. */
const known = new Map(
  [...data.models, ...additions.models.filter(({ answers }) => answers)]
    .filter(({ name }) => !closed.has(name))
    .map((model) => [model.name, model]),
);

test.use({ viewport: { width: 440, height: 900 }, hasTouch: true });
test.beforeEach(async ({ page }) => {
  await page.goto("/dashboard?view=space");
  await page.getByRole("button", { name: "Add a model" }).first().click();
});
const rows = (picker: Locator) => picker.locator(".deck-older .deck-old");
const names = (picker: Locator) =>
  rows(picker).evaluateAll((all) =>
    all.map((row) =>
      row
        .querySelector(":scope > span:not(.deck-who)")!
        .firstChild!.textContent!.trim(),
    ),
  );

test("every model is in one list, the newest first", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "Add a model" });
  // As many as the page's own title says.
  const total = /^\d+/.exec(await page.locator("h1").innerText())![0];
  const all = picker.getByRole("button", { name: `All ${total}` });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(
    picker.getByRole("button", { name: "Last 60 days" }),
  ).toHaveAttribute("aria-pressed", "true");
  while (await picker.getByRole("button", { name: /^Show \d+ more$/ }).count())
    await picker.getByRole("button", { name: /^Show \d+ more$/ }).click();
  const shown = await names(picker);
  const dates = shown.map((name) => known.get(name)!.date);
  expect(dates).toEqual([...dates].sort().reverse());
  // The very newest one stands first, and none from the same days is left out.
  const every = [...known.values()].map(({ date }) => date).sort();
  expect(dates[0]).toBe(every.at(-1));
  expect(dates).toEqual(every.slice(-dates.length).reverse());
  // Those are always on the page, so there is nothing to press.
  await expect(picker.locator("button.deck-old")).toHaveCount(0);
});

test("one company at a time, and all of them again", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "Add a model" });
  const company = picker.getByRole("group", { name: "Company" });
  await expect(company.getByRole("button").first()).toHaveAccessibleName(
    /^All \d+$/,
  );
  await company.getByRole("button", { name: /^Anthropic \d+$/ }).click();
  await picker.getByRole("button", { name: "2025", exact: true }).click();
  const theirs = [...known.values()].filter(
    ({ maker, date }) => maker === "Anthropic" && date.startsWith("2025"),
  );
  expect((await names(picker)).sort()).toEqual(
    theirs.map(({ name }) => name).sort(),
  );
  await company.getByRole("button", { name: /^All / }).click();
  const makers = new Set(
    (await names(picker)).map((name) => known.get(name)!.maker),
  );
  expect(makers.size).toBeGreaterThan(3);
});

test("every company and every model shows a mark", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "Add a model" });
  const company = picker.getByRole("group", { name: "Company" });
  await company.getByRole("button", { name: /more companies$/ }).click();
  const chips = company.getByRole("button", { name: /\d$/ });
  const makers = new Set([...known.values()].map(({ maker }) => maker));
  await expect(chips).toHaveCount(makers.size + 1);
  // The mark is a drawing, or two letters where the company has none on file.
  await expect(chips.locator("svg, .company-mark")).toHaveCount(
    makers.size + 1,
  );
  const count = await rows(picker).count();
  expect(count).toBeGreaterThan(10);
  await expect(picker.locator(".deck-who .company-mark")).toHaveCount(count);
});

test("a company is found by its old name", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "Add a model" });
  await picker.getByLabel("Search every model").fill("xai");
  await expect(rows(picker).first()).toContainText("SpaceXSI");
  await expect(picker.locator(".deck-older")).not.toContainText(/\bxAI\b/);
});
