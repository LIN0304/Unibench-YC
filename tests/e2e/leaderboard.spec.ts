import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { targets, textFloor } from "./helpers/audit";

// The Leaderboard (view=board): six pictures of the same models, chosen with
// buttons and read by pressing a cell. The clock stands on one day, so the
// models of the last sixty days are always the same ones.
const NOW = new Date("2026-12-29T12:00:00Z");
const held = JSON.parse(
  readFileSync(
    new URL("../../data/availability/held.json", import.meta.url),
    "utf8",
  ),
) as { held: { name: string }[] };
const PICTURES = ["Ranking", "All exams", "Battles", "Race", "Price", "Duel"];

async function open(page: Page, query = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(`/dashboard?view=board${query}`);
  await expect(page.locator(".cells-plane > canvas")).toBeAttached();
  await expect(finding(page)).toHaveText(/\.$/);
  return errors;
}
const finding = (page: Page) => page.locator("#board-finding");
const show = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Picture" })
    .getByRole("button", { name, exact: true })
    .click();
const tag = (page: Page) => page.locator(".cells-tag");
/** The rows' names from top to bottom, and where the first one stands. */
const names = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.cells-label[data-look="name"]')]
      .map((el) => ({
        text: el.querySelector(":scope > span:not(.company-mark)")!
          .textContent!,
        y: parseFloat((el as HTMLElement).style.getPropertyValue("--y")),
      }))
      .sort((a, b) => a.y - b.y),
  );
/** Presses the middle of what a label stands beside, `by` px to its side. */
const press = async (page: Page, x: number, y: number) => {
  const picture = page.locator(".cells-picture");
  await picture.scrollIntoViewIfNeeded();
  await picture.click({ position: { x, y } });
};
/** How many pixels of the lines' canvas are drawn on. */
const inked = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      ".cells-plane > canvas",
    )!;
    const { width, height } = canvas;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
    let seen = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) seen += 1;
    return seen;
  });

for (const [width, height] of [
  [320, 640],
  [440, 956],
  [820, 1180],
  [1440, 900],
])
  test(`every picture fits a window of ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = await open(page);
    for (const name of PICTURES) {
      await show(page, name);
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      const seen = await page.evaluate(() => {
        const stage = document
          .querySelector(".cells-picture")!
          .getBoundingClientRect();
        return {
          page: document.documentElement.scrollWidth,
          out: [...document.querySelectorAll(".cells-label")].filter((el) => {
            const box = el.getBoundingClientRect();
            return box.left < stage.left - 1 || box.right > stage.right + 1;
          }).length,
          labels: document.querySelectorAll(".cells-label").length,
        };
      });
      expect(seen.page, name).toBe(width);
      expect(seen.labels, name).toBeGreaterThan(3);
      expect(seen.out, name).toBe(0);
    }
    expect(errors).toEqual([]);
  });

test("a picture says what it shows, and the exam changes it", async ({
  page,
}) => {
  await open(page);
  await expect(finding(page)).toContainText("first in hard maths");
  await page.getByRole("button", { name: "The exam after" }).click();
  await expect(finding(page)).toContainText("research maths");
  await page.getByRole("combobox", { name: "Exam" }).selectOption("Chess");
  await expect(finding(page)).toContainText("first in chess");
  // The exam stays when the picture changes.
  await show(page, "Race");
  await expect(finding(page)).toContainText("leads chess now");
  await show(page, "Price");
  await expect(page.getByRole("combobox", { name: "Exam" })).toHaveValue(
    "chess",
  );
  await show(page, "All exams");
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("a pressed cell says what it is and leads on to a duel", async ({
  page,
}) => {
  await page.setViewportSize({ width: 440, height: 956 });
  await open(page);
  // The first model's own cell, beside its name.
  const [{ text: name, y }] = await names(page);
  const { width } = (await page.locator(".cells-picture").boundingBox())!;
  await expect(async () => {
    await press(page, width * 0.45, y);
    await expect(tag(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(tag(page).locator("b")).toHaveText(name);
  await expect(tag(page)).toContainText("Place 1");
  await expect(page.locator(".board-act")).toContainText(name);
  await page.getByRole("button", { name: "Put it in a duel" }).click();
  await expect(
    page
      .getByRole("combobox", { name: "First model" })
      .locator("option:checked"),
  ).toHaveText(name);
  await expect(tag(page)).toHaveCount(0);
});

test("a pressed cell stays while the mouse goes on to its button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  const [{ text: name, y }] = await names(page);
  const box = (await page.locator(".cells-picture").boundingBox())!;
  const cell = [box.x + box.width * 0.45, box.y + y] as const;
  // Pointed at, it is read; left, it is gone.
  await expect(async () => {
    await page.mouse.move(cell[0] + 1, cell[1]);
    await page.mouse.move(...cell);
    await expect(tag(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.mouse.move(box.x + box.width / 2, box.y - 40);
  await expect(tag(page)).toHaveCount(0);
  // Pressed, it stays: over the other cells, and out of the picture.
  await page.mouse.click(...cell);
  await expect(tag(page).locator("b")).toHaveText(name);
  const button = page.getByRole("button", { name: "Put it in a duel" });
  const to = (await button.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 25,
  });
  await expect(tag(page).locator("b")).toHaveText(name);
  // Escape lets it go; the next press goes to the duel.
  await page.keyboard.press("Escape");
  await expect(tag(page)).toHaveCount(0);
  await page.mouse.click(...cell);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 25,
  });
  await button.click();
  await expect(
    page
      .getByRole("combobox", { name: "First model" })
      .locator("option:checked"),
  ).toHaveText(name);
});

test("a duel changes sides, and never sets a model against itself", async ({
  page,
}) => {
  await open(page);
  await show(page, "Duel");
  const [first, second] = ["First model", "Second model"].map((name) =>
    page.getByRole("combobox", { name }),
  );
  const [a, b] = [await first.inputValue(), await second.inputValue()];
  expect(a).not.toBe(b);
  await first.selectOption(b);
  await expect(first).toHaveValue(b);
  await expect(second).toHaveValue(a);
});

test("one company stands out, and All brings back the rest", async ({
  page,
}) => {
  await open(page);
  const companies = page.getByRole("group", { name: "Company" });
  await companies.getByRole("button", { name: /^Google/ }).click();
  const dim = page.locator('.cells-label[data-look="name"][data-dim]');
  await expect(dim.first()).toBeVisible();
  expect(await dim.count()).toBeLessThan((await names(page)).length);
  await companies.getByRole("button", { name: "All" }).click();
  await expect(dim).toHaveCount(0);
});

test("only public models of the last 60 days, until one is added", async ({
  page,
}) => {
  await open(page);
  const rows = page.locator(".board-table tbody tr");
  const before = await rows.count();
  const text = await page.locator(".board").innerText();
  const strip = await page.locator(".board .deck-held").first().innerText();
  for (const { name } of held.held)
    if (!strip.includes(name)) expect(text).not.toContain(name);
  await page.getByRole("button", { name: "Add an older model" }).click();
  await page.getByRole("dialog").getByRole("searchbox").fill("GPT-5");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^GPT-5\b(?!\.)/ })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(before + 1);
});

test("the table has the picture's own numbers", async ({ page }) => {
  await open(page);
  await page.getByText("Read it as a table").click();
  const table = page.locator(".board-table table");
  await expect(table.locator("thead th")).toHaveText([
    "Place",
    "Model",
    "Score",
  ]);
  await expect(table.locator("tbody tr td:nth-child(2)")).toHaveText(
    (await names(page)).map(({ text }) => text),
  );
});

test("where the chip can carry it the cells are solid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const errors = await open(page, "&3d=on");
  await expect
    .poll(() => inked(page), { timeout: 20_000 })
    .toBeGreaterThan(500);
  await expect(page.locator(".cells-picture > canvas")).toHaveCount(1);
  await show(page, "Battles");
  await expect(finding(page)).toContainText("of its battles");
  expect(errors).toEqual([]);
});

test("with motion reduced a picture stands at once, without a replay", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await open(page);
  await show(page, "Race");
  await expect.poll(() => inked(page)).toBeGreaterThan(500);
  await expect(page.getByRole("button", { name: "Replay" })).toHaveCount(0);
  const plane = page.locator(".cells-plane");
  await expect(plane).toHaveJSProperty("style.transform", "");
  expect(errors).toEqual([]);
});

test("controls are large enough and words are readable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  expect(await targets(page, ".board")).toEqual([]);
  expect(await textFloor(page, ".board")).toEqual([]);
});
