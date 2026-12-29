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
  model("Voice One", "Mistral AI", {
    kind: "speech",
    since: "2026-12-23",
    price: null,
  }),
  model("MiniMax M4", "MiniMax", {
    since: "2026-12-03",
    price: { unit: "tokens", input: 0.8, output: 3.1, by: "openrouter" },
  }),
  model('=Odd "name", really', "Mistral AI", { since: "2026-12-02" }),
  // Its sixtieth day, its first counted, and the day after that.
  model("Last Day", "Google", { since: "2026-10-26" }),
  model("Day Late", "Google", { since: "2026-10-25" }),
  ...Array.from({ length: 60 }, (_, index) =>
    model(`Many ${index}`, "Alibaba", { since: "2026-11-05" }),
  ),
  // Not one of the main companies: one press away.
  model("Garage One", "New Lab", { since: "2026-12-22" }),
  ...Array.from({ length: 8 }, (_, index) =>
    model(`Old ${index}`, "OpenAI", { since: "2025-01-01" }),
  ),
];
/** What the page opens on: the main companies' last sixty days. */
const CURRENT = 65;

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
/** The picture: one cell a model. It is for the eye; the ranking says it. */
const cells = (page: Page) => page.locator(".deck-comb .deck-cell");
/** The ranking under it: one line a model, from the first place down. */
const lines = (page: Page) => page.locator(".rank > li");
const line = (page: Page, name: string) =>
  page.locator(".rank > li > button").filter({
    // The maker's name follows it; "Many 1" is not "Many 10".
    has: page.locator(".rank-name", { hasText: RegExp(`^${name}(?!\\d)`) }),
  });
const order = (page: Page) =>
  page
    .locator(".rank-name")
    .evaluateAll((names) => names.map((el) => el.firstChild!.textContent!));
/** Opens the ranking to its end. */
async function everyLine(page: Page) {
  while (await page.locator(".deck-more").count())
    await page.locator(".deck-more").click();
}
const count = (page: Page) => page.locator(".lm-count");
const company = (page: Page, name: string | RegExp) =>
  page
    .getByRole("group", { name: "Company", exact: true })
    .getByRole("button", { name });
const rows = (page: Page) => page.locator(".lm-table tbody tr");
const asTable = (page: Page) =>
  page
    .getByRole("group", { name: "Show as" })
    .getByRole("button", { name: "Full table" })
    .click();

test("Model releases opens on the main companies' last sixty days, one cell each", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(count(page)).toHaveText(`${CURRENT} models`);
  await expect(
    page.getByRole("heading", { name: "2 new in the last 3 days" }),
  ).toBeVisible();
  expect((await order(page))[0]).toBe("GPT 7");
  await expect(cells(page)).toHaveCount(CURRENT);
  // The rest wait behind one button, so a ranking is never a wall.
  expect(await lines(page).count()).toBeLessThan(CURRENT);
  await everyLine(page);
  await expect(lines(page)).toHaveCount(CURRENT);
  await expect(line(page, "Last Day")).toHaveCount(1);
  for (const name of ["Day Late", "Garage One", "Old 0"])
    await expect(line(page, name)).toHaveCount(0);
});

test("the chosen measure orders the models, and up to three stand side by side", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(line(page, "GPT 7")).toContainText("24 Dec");
  const side = page.getByRole("region", { name: "Side by side" });
  // Until the reader chooses, the first one shows what it looks like.
  await expect(side.locator(".deck-heads > li")).toHaveCount(1);
  await expect(side).toContainText("GPT 7");
  await page
    .getByRole("group", { name: "Order by" })
    .getByRole("button", { name: "Price to write" })
    .click();
  // The lowest price first; whoever has none stands at the end.
  await everyLine(page);
  await expect(line(page, "MiniMax M4")).toContainText("$3.10");
  const names = await order(page);
  expect(names.indexOf("MiniMax M4")).toBeLessThan(names.indexOf("GPT 7"));
  expect(names.at(-1)).toBe("Voice One");
  await expect(line(page, "Voice One")).toContainText("No price");
  // Those that cost the same share a place: the next place is counted on.
  const places = await page.locator(".rank > li > button > i").allInnerTexts();
  expect(places.filter((place) => place === "01")).toHaveLength(62);
  expect(places.slice(-3)).toEqual(["63", "64", ""]);

  for (const name of ["Many 0", "GPT 7", "MiniMax M4", "Voice One"])
    await line(page, name).click();
  await expect(side.locator(".deck-heads > li")).toHaveCount(3);
  await expect(side).toContainText("$40");
  await expect(side).not.toContainText("Many 0");
  await side.getByRole("button", { name: "Close GPT 7" }).click();
  await expect(line(page, "GPT 7")).toHaveAttribute("aria-pressed", "false");
  // The picture chooses too, and marks the same ones.
  await expect(page.locator(".deck-cell[data-lane]")).toHaveCount(2);
  await page.locator('.deck-cell[title^="GPT 7,"]').click();
  await expect(line(page, "GPT 7")).toHaveAttribute("aria-pressed", "true");
});

test("smaller companies are one press away, and an older model is the reader's to add", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(count(page)).toHaveText(`${CURRENT} models`);
  await company(page, "More companies").click();
  await company(page, /^Smaller companies/).click();
  await expect(count(page)).toHaveText(`${CURRENT + 1} models`);
  await expect(line(page, "Garage One")).toHaveCount(1);
  await company(page, /^Smaller companies/).click();
  await expect(count(page)).toHaveText(`${CURRENT} models`);

  await page
    .getByRole("button", { name: "Add an older model" })
    .first()
    .click();
  const picker = page.getByRole("dialog", { name: "Add an older model" });
  await picker.getByLabel("Search older models").fill("old 3");
  await picker.getByRole("button", { name: /^Old 3/ }).click();
  await picker.getByRole("button", { name: "Close", exact: true }).click();
  await expect(count(page)).toHaveText(`${CURRENT + 1} models`);
  // It stays on this device, and the same press takes it out again.
  await page.reload();
  await expect(count(page)).toHaveText(`${CURRENT + 1} models`);
  await company(page, /^OpenAI/).click();
  await expect(line(page, "Old 3")).toHaveAccessibleName(/added by you/);
  await line(page, "Old 3").click();
  await page.getByRole("button", { name: "Take out" }).click();
  await expect(line(page, "Old 3")).toHaveCount(0);
  await company(page, "All companies").click();
  await expect(count(page)).toHaveText(`${CURRENT} models`);
});

test("a model nobody outside can use is named once and is in no list", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(count(page)).toHaveText(`${CURRENT} models`);
  const strip = page.locator(".deck-held");
  await strip.locator("summary").click();
  await expect(strip).toContainText("GPT-Ada");
  await expect(strip).toContainText("not in our charts, counts or lists");
  await everyLine(page);
  await expect(lines(page).filter({ hasText: "Ada" })).toHaveCount(0);
  await expect(page.locator('.deck-cell[title*="Ada"]')).toHaveCount(0);
  await page
    .getByRole("button", { name: "Add an older model" })
    .first()
    .click();
  const picker = page.getByRole("dialog", { name: "Add an older model" });
  await picker.getByLabel("Search older models").fill("ada");
  await expect(picker.getByRole("button", { name: /Ada/ })).toHaveCount(0);
});

for (const width of [1440, 820, 390, 320])
  test(`the board fits ${width}px and every line can be pressed`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await serve(page);
    await page.goto("/dashboard?view=launches");
    await expect(count(page)).toHaveText(`${CURRENT} models`);
    await page.waitForTimeout(100);
    await page.clock.runFor(2_000);
    // The cells may still be on their way to their places.
    const found = () =>
      page.locator(".deck-board").evaluate((board) => {
        const boxesOf = (selector: string) =>
          [...board.querySelectorAll(selector)].map((el) =>
            el.getBoundingClientRect(),
          );
        const room = board.querySelector(".deck-plot")!.getBoundingClientRect();
        const cells = boxesOf(".deck-cell");
        return {
          side: document.documentElement.scrollWidth - innerWidth,
          out: cells.filter(
            (b) =>
              b.left < room.left - 1 ||
              b.right > room.right + 1 ||
              b.top < room.top - 1 ||
              b.bottom > room.bottom + 1,
          ).length,
          // The cells are for the eye and the mouse; a line is what a finger
          // and a keyboard press, and it says the same.
          small: boxesOf(".rank > li > button").filter(
            (b) => b.width < 44 || b.height < 44,
          ).length,
          cut: [...board.querySelectorAll<HTMLElement>(".rank b")].filter(
            (el) => el.scrollWidth > el.clientWidth + 1,
          ).length,
          axis: [
            ...board.querySelectorAll<HTMLElement>(".deck-axis span"),
          ].filter((el) => {
            const b = el.getBoundingClientRect();
            return b.left < -1 || b.right > innerWidth + 1;
          }).length,
        };
      });
    await expect
      .poll(found)
      .toEqual({ side: 0, out: 0, small: 0, cut: 0, axis: 0 });
  });

test("on a phone the search waits behind one button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(count(page)).toHaveText(`${CURRENT} models`);
  await expect(page.getByLabel("Search models")).toBeHidden();
  const refine = page.getByRole("button", { name: "Search", exact: true });
  await refine.click();
  await expect(refine).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Search models").fill("minimax");
  await expect(cells(page)).toHaveCount(1);
});

test("the full table keeps every price, with whose it is", async ({ page }) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await asTable(page);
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
  await page.getByRole("button", { name: "Show 15 more" }).click();
  await expect(rows(page)).toHaveCount(CURRENT);
});

test("a model that comes out while the page is open appears by itself", async ({
  page,
}) => {
  const server = await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(line(page, "GPT 7")).toHaveCount(1);
  server.models = [
    model("Claude Next", "Anthropic", { since: "2026-12-24T12:00Z" }),
    ...MODELS,
  ];
  await page.clock.runFor(61_000);
  await expect(line(page, "Claude Next")).toHaveCount(1);
  await expect(page.locator(".lm-arrived")).toHaveText(
    "Just in: Claude Next from Anthropic.",
  );
  await asTable(page);
  await expect(rows(page).first()).toContainText("Claude Next");
  await expect(rows(page).first()).toHaveAttribute("data-arrived", "true");
});

test("search, company, type and order narrow the list, and an empty result recovers", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await page.getByLabel("Search models").fill("minimax");
  await expect(cells(page)).toHaveCount(1);
  await expect(count(page)).toHaveText(`1 of ${CURRENT} models`);
  await company(page, /^OpenAI/).click();
  await expect(page.getByText("No model matches these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  const type = page.getByRole("group", { name: "Type" });
  await type.getByRole("button", { name: "Speech" }).click();
  await expect(cells(page)).toHaveCount(1);
  await type.getByRole("button", { name: "Every type" }).click();
  await asTable(page);
  await page.getByLabel("Order").selectOption("cheapest");
  await expect(rows(page).first()).toContainText("MiniMax M4");
});

test("the export holds the filtered rows, safe to open in a spreadsheet", async ({
  page,
}) => {
  await serve(page);
  await page.goto("/dashboard?view=launches");
  await company(page, /^Mistral AI/).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export models (CSV)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("unibench-models-2026-12-24.csv");
  const lines = readFileSync(await file.path(), "utf8")
    .trim()
    .split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines[0]).toMatch(/^model,company,type,input_usd_per_1m/);
  expect(lines[1]).toMatch(/^Voice One,Mistral AI,Speech,,,,,,/);
  expect(lines[2]).toMatch(/^"'=Odd ""name"", really",Mistral AI,Text,1,2,/);
});

test("a feed that stops keeps the last list and says how old it is", async ({
  page,
}) => {
  const server = await serve(page);
  await page.goto("/dashboard?view=launches");
  await expect(count(page)).toHaveText(`${CURRENT} models`);
  server.models = null;
  await page.clock.runFor(61_000);
  await expect(page.locator(".lm-status")).toContainText(
    "The list is not answering; trying again.",
  );
  await expect(count(page)).toHaveText(`${CURRENT} models`);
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
  await expect(count(page)).toHaveText(`${CURRENT} models`);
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
  await expect(count(page)).toHaveText(`${CURRENT} models`);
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
