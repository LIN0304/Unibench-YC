import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// The live model list: Model releases, the Overview card and Frontier Pulse's
// line. The endpoint is answered here, so no test depends on today's models.
const NOW = new Date("2026-12-24T12:00:00Z");
const model = (name: string, company: string, more: object = {}) => ({
  id: `${company}/${name}`.toLowerCase().replaceAll(" ", "-"),
  name,
  company,
  kind: "text",
  context: 1_000_000,
  open: false,
  since: "2026-12-01",
  price: { unit: "tokens", input: 1, output: 2, by: "maker" },
  url: "https://openrouter.ai/models",
  from: ["openrouter"],
  ...more,
});
const MODELS = [
  model("GPT 7", "OpenAI", {
    since: "2026-12-24T11:30Z",
    price: { unit: "tokens", input: 8, output: 40, tier: 272_000, by: "maker" },
  }),
  model("Voice One", "New Lab", {
    kind: "speech",
    since: "2026-12-23",
    price: null,
  }),
  model("MiniMax M4", "MiniMax", {
    since: "2026-12-03",
    price: { unit: "tokens", input: 0.8, output: 3.1, by: "openrouter" },
  }),
  model('=Odd "name", really', "New Lab", { since: null }),
  ...Array.from({ length: 60 }, (_, index) =>
    model(`Old ${index}`, "Old Lab", { since: "2025-01-01" }),
  ),
];

/** Serves a list that a test can change, or null for "no answer". */
async function serve(page: Page) {
  const server = { models: MODELS as object[] | null, asked: 0 };
  await page.clock.install({ time: NOW });
  await page.route("**/api/new-models*", async (route) => {
    server.asked += 1;
    if (!server.models)
      return route.fulfill({ status: 502, json: { error: "No answer" } });
    const now = await page.evaluate(() => new Date().toISOString());
    if (route.request().url().includes("newest"))
      return route.fulfill({
        json: {
          name: "GPT 7",
          company: "OpenAI",
          price: "$8 in / $40 out per 1M tokens",
          since: "30 min ago",
        },
      });
    return route.fulfill({
      json: {
        checkedAt: now,
        sources: ["openrouter", "models.dev"].map((name) => ({
          name,
          ok: true,
          at: Date.parse(now),
        })),
        models: server.models,
      },
    });
  });
  return server;
}
const rows = (page: Page) => page.locator(".lm-table tbody tr");

test("Model releases lists every model with its company, price and first day", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(rows(page)).toHaveCount(50);
  const first = rows(page).first();
  await expect(first).toContainText("GPT 7");
  await expect(first).toContainText("New");
  await expect(first).toContainText("OpenAI");
  await expect(first).toContainText("$8");
  await expect(first).toContainText("$40");
  await expect(first).toContainText("30 min ago");
  await expect(rows(page).nth(1)).toContainText("Price not listed");
  await expect(rows(page).nth(2)).toContainText("$0.80");
  await expect(rows(page).nth(2)).toContainText("$3.10");
  await expect(rows(page).nth(2)).toContainText("OR");
  await expect(
    page.getByRole("heading", { name: "2 new in the last 3 days" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Show 14 more" }).click();
  await expect(rows(page)).toHaveCount(64);
});

test("a model that comes out while the page is open appears by itself", async ({
  page,
}) => {
  const server = await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(rows(page).first()).toContainText("GPT 7");
  server.models = [
    model("Claude Next", "Anthropic", { since: "2026-12-24T12:00Z" }),
    ...MODELS,
  ];
  await page.clock.runFor(61_000);
  await expect(rows(page).first()).toContainText("Claude Next");
  await expect(rows(page).first()).toHaveAttribute("data-arrived", "true");
  await expect(page.locator(".lm-arrived")).toHaveText(
    "Just in: Claude Next from Anthropic.",
  );
});

test("search, company, type and order narrow the list, and an empty result recovers", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await page.getByLabel("Search models").fill("minimax");
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator(".lm-count")).toHaveText("1 of 64 models");
  await page.getByLabel("Company").selectOption("OpenAI");
  await expect(page.getByText("No model matches these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Type").selectOption("speech");
  await expect(rows(page)).toHaveCount(1);
  await page.getByLabel("Type").selectOption("");
  await page.getByLabel("Order").selectOption("cheapest");
  await expect(rows(page).first()).toContainText("MiniMax M4");
});

test("the export holds the filtered rows, safe to open in a spreadsheet", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await page.getByLabel("Company").selectOption("New Lab");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export models (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("unibench-models-2026-12-24.csv");
  const lines = readFileSync(await file.path(), "utf8")
    .trim()
    .split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(/^model,company,type,input_usd_per_1m/);
  expect(lines[1]).toMatch(/^Voice One,New Lab,Speech,,,,,,/);
  expect(lines[2]).toMatch(/^"'=Odd ""name"", really",New Lab,Text,1,2,/);
});

test("a feed that stops keeps the last list and says how old it is", async ({
  page,
}) => {
  const server = await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(rows(page)).toHaveCount(50);
  server.models = null;
  await page.clock.runFor(61_000);
  await expect(page.locator(".lm-status")).toContainText(
    "The list is not answering; trying again.",
  );
  await expect(rows(page)).toHaveCount(50);
  server.models = MODELS;
  await page.clock.runFor(16_000);
  await expect(page.locator(".lm-status")).toContainText(
    "Checks again every minute.",
  );
});

test("a feed that never answered says so, and fills in once it does", async ({
  page,
}) => {
  const server = await serve(page);
  server.models = null;
  await page.goto("/dashboard?view=launches");
  await expect(
    page.getByText("The live model lists cannot be reached right now."),
  ).toBeVisible();
  server.models = MODELS;
  await page.clock.runFor(16_000);
  await expect(rows(page)).toHaveCount(50);
});

test("the Overview shows the newest language models and opens the list", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=dashboard");
  const card = page.getByRole("region", { name: "Newest language models" });
  await expect(card.locator("li")).toHaveCount(5);
  await expect(card.locator("li").first()).toContainText("GPT 7");
  await expect(card.locator("li").first()).toContainText(
    "$8 in / $40 out per 1M tokens",
  );
  await expect(card).not.toContainText("Voice One");
  await card.getByRole("button", { name: "All models" }).click();
  await expect(rows(page)).toHaveCount(50);
});

test("without the endpoint the Overview has no empty card", async ({
  page,
}) => {
  const server = await serve(page);
  server.models = null;
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator(".ov-newest")).toHaveCount(0);
});

for (const width of [1440, 1100, 800, 390, 320])
  test(`Frontier Pulse names the newest model at ${width}px without moving anything`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const server = await serve(page);
    server.models = null;
    await page.goto("/pulse");
    const frame = page.frameLocator(".continuum-frame");
    const title = frame.locator(".hero-title");
    await expect(title).toBeVisible();
    await page.clock.runFor(4_000);
    const before = await title.boundingBox();
    await expect(frame.locator(".pj-live")).toHaveCount(0);

    server.models = MODELS;
    await page.clock.runFor(60_000);
    const live = frame.locator(".pj-live");
    await expect(live).toContainText("GPT 7");
    await expect(live).toHaveAttribute("href", "/dashboard?view=launches");
    expect(await title.boundingBox()).toEqual(before);
    const fits = await live.evaluate((link) => {
      const box = link.getBoundingClientRect();
      const row = link.parentElement!;
      return (
        box.left >= 0 &&
        box.right <= innerWidth &&
        row.scrollWidth <= row.clientWidth + 1 &&
        link.querySelector("b")!.getBoundingClientRect().width > 30
      );
    });
    expect(fits).toBe(true);
  });
