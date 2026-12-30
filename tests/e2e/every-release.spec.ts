import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { targets, textFloor } from "./helpers/audit";

// Every release (view=since): each AI model since ChatGPT as one cell, by
// company and by year. The live list is answered here, so no test depends on
// today's models.
const file = JSON.parse(
  readFileSync(
    new URL("../../data/releases/since-chatgpt.json", import.meta.url),
    "utf8",
  ),
) as { releases: string[] };
const held = JSON.parse(
  readFileSync(
    new URL("../../data/availability/held.json", import.meta.url),
    "utf8",
  ),
) as { held: { name: string }[] };
const TOTAL = file.releases.length;
const NOW = new Date("2026-12-29T12:00:00Z");
const live = (name: string, company: string, since: string) => ({
  id: `${company}/${name}`.toLowerCase().replaceAll(" ", "-"),
  ...{ name, company, since, kind: "text", context: 1_000_000, open: false },
  price: { unit: "tokens", input: 1, output: 2, by: "maker" },
  url: "https://openrouter.ai/models",
  from: ["openrouter"],
});

async function open(page: Page, models: object[] | null = []) {
  const server = { models };
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: NOW });
  await page.route("**/api/new-models*", (route) =>
    server.models
      ? route.fulfill({
          json: {
            checkedAt: NOW.toISOString(),
            sources: [{ name: "openrouter", ok: true, at: NOW.getTime() }],
            models: server.models,
          },
        })
      : route.fulfill({ status: 502, json: { error: "No answer" } }),
  );
  await page.goto("/dashboard?view=since");
  await expect(page.locator(".hive-card strong")).toBeVisible();
  return { errors, server };
}
const total = (page: Page) => page.locator(".hive-head h1 .sr-only");
const group = (page: Page, name: string) =>
  page.getByRole("group", { name, exact: true });
/** The count a button carries. */
const countOn = async (page: Page, set: string, name: RegExp) =>
  Number(
    await group(page, set)
      .getByRole("button", { name })
      .locator("small")
      .innerText(),
  );

test("counts every model since ChatGPT, one cell each, and reads the newest", async ({
  page,
}) => {
  const { errors } = await open(page);
  await expect(total(page)).toHaveText(String(TOTAL));
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    `${TOTAL} AI models since ChatGPT`,
  );
  await expect(page.locator(".hive-picture canvas")).toHaveAccessibleName(
    new RegExp(`^${TOTAL} cells, one for each model`),
  );
  await expect(page.locator(".hive-head p").first()).toContainText(
    "30 Nov 2022 to today",
  );
  await expect(page.locator(".hive-card")).toContainText(
    `${TOTAL} of ${TOTAL}`,
  );
  // The years add up to the whole.
  const years = await group(page, "Year").locator("small").allInnerTexts();
  expect(years.reduce((sum, n) => sum + Number(n), 0)).toBe(TOTAL);
  expect(errors).toEqual([]);
});

test("a company and a year narrow the count, and the buttons read the cells one by one", async ({
  page,
}) => {
  await open(page);
  const openai = await countOn(page, "Companies", /^OpenAI/);
  await group(page, "Companies")
    .getByRole("button", { name: /^OpenAI/ })
    .click();
  await expect(total(page)).toHaveText(String(openai));
  await expect(page.locator(".hive-card")).toContainText("OpenAI");

  const anthropic = await countOn(page, "Companies", /^Anthropic/);
  await group(page, "Companies")
    .getByRole("button", { name: /^Anthropic/ })
    .click();
  await expect(total(page)).toHaveText(String(openai + anthropic));

  await group(page, "Year").getByRole("button", { name: /^2025/ }).click();
  const in2025 = await countOn(page, "Year", /^2025/);
  await expect(total(page)).toHaveText(String(in2025));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "AI models in 2025",
  );
  const newest = await page.locator(".hive-card strong").innerText();
  await page.getByRole("button", { name: "The one before" }).click();
  await expect(page.locator(".hive-card")).toContainText(
    `${in2025 - 1} of ${in2025}`,
  );
  await page.getByRole("button", { name: "The one after" }).click();
  await expect(page.locator(".hive-card strong")).toHaveText(newest);

  await group(page, "Companies")
    .getByRole("button", { name: "All companies" })
    .click();
  await group(page, "Year").getByRole("button", { name: /^All/ }).click();
  await expect(total(page)).toHaveText(String(TOTAL));
});

test("the towers tell how fast models come out, month by month and by company", async ({
  page,
}) => {
  const { errors } = await open(page);
  const speed = page.locator(".speed");
  await expect(
    speed.getByRole("heading", { name: /^A new model every 1\.8/ }),
  ).toBeVisible();
  await expect(speed.locator(".speed-picture > canvas")).toHaveAccessibleName(
    /^A tower for each month since ChatGPT/,
  );
  // The months are read one by one, each with who made its models.
  const month = speed.locator(".month-card strong");
  const newest = await month.innerText();
  await speed.getByRole("button", { name: "The month before" }).click();
  await expect(month).not.toHaveText(newest);
  const said = Number(
    (await speed.locator(".month-card span").first().innerText()).split(" ")[0],
  );
  const counts = await speed.locator(".speed-makers span").allInnerTexts();
  expect(counts.reduce((sum, n) => sum + (Number(n) || 0), 0)).toBe(said);
  // A year in this chart is the year of the page.
  await speed
    .locator(".speed-years")
    .getByRole("button", { name: /^2025/ })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "AI models in 2025",
  );
  await expect(
    group(page, "Year").getByRole("button", { name: /^2025/ }),
  ).toHaveAttribute("aria-pressed", "true");
  // Every company is shown with its mark.
  expect(
    await group(page, "Companies").locator("button .company-mark").count(),
  ).toBeGreaterThanOrEqual(8);
  expect(errors).toEqual([]);
});

test("a press on the picture reads the cell under it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  // The oldest stands in the middle.
  const canvas = page.locator(".hive-picture canvas");
  await expect(canvas).toHaveAttribute("height", /\d+/);
  await page.clock.runFor(500);
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(page.locator(".hive-card strong")).toContainText("ChatGPT");
  await expect(page.locator(".hive-card")).toContainText(`1 of ${TOTAL}`);
});

test("a model that comes out while the page is open joins the count", async ({
  page,
}) => {
  const { server } = await open(page);
  await expect(total(page)).toHaveText(String(TOTAL));
  server.models = [
    live("Brand New One", "OpenAI", "2026-12-29"),
    // Known already, and never open to everyone: neither counts again.
    live("GPT-Ada", "OpenAI", "2026-12-29"),
  ];
  await page.clock.runFor(61_000);
  await expect(total(page)).toHaveText(String(TOTAL + 1));
  await expect(page.locator(".hive-reading")).toContainText("Brand New One");
  await expect(page.locator(".hive-reading")).not.toContainText("Ada");
});

test("without the live list the page keeps its own and says so", async ({
  page,
}) => {
  await open(page, null);
  await expect(page.locator(".hive-live")).toContainText(
    "The live list is not answering. This is our own list, read ",
  );
  await expect(total(page)).toHaveText(String(TOTAL));
});

test("no release is a model nobody outside can use", () => {
  const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const closed = new Set(held.held.map(({ name }) => plain(name)));
  expect(
    file.releases.filter((line) => closed.has(plain(line.split("|")[0]))),
  ).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [820, 1180],
  [390, 844],
  [320, 568],
])
  test(`fits ${width}px with every control in reach`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const by of ["One hive", "By company"]) {
      await group(page, "Arrangement")
        .getByRole("button", { name: by })
        .click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBe(0);
      const box = (await page.locator(".hive-picture canvas").boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    }
    expect(await targets(page, ".hive")).toEqual([]);
    expect(await textFloor(page, ".hive")).toEqual([]);
  });
