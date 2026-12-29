import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import type { ScoreDataset } from "../../src/lib/modelScores";
import type { PricingSnapshot } from "../../src/lib/liveSources";
import { isOpenRelease } from "../score-fixture";

const datasets = readdirSync("data/scores")
  .filter((name) => name.endsWith(".json"))
  .map(
    (name) =>
      JSON.parse(readFileSync(`data/scores/${name}`, "utf8")) as ScoreDataset,
  );
const observations = datasets.flatMap((dataset) => dataset.observations);
const sources = datasets.flatMap((dataset) => dataset.sources);
const pricing = JSON.parse(
  readFileSync("data/pricing/models.json", "utf8"),
) as PricingSnapshot;
// The page lists what the public can use.
pricing.models = pricing.models.filter((entry) =>
  isOpenRelease({ id: entry.modelId, name: entry.modelName }),
);
const registry = JSON.parse(
  readFileSync("data/live/source-registry.json", "utf8"),
) as {
  sources: {
    id: string;
    kind: string;
    name: string;
    url: string;
    host: string;
    relatedIds: string[];
  }[];
};
const dated = observations.find((row) => row.value !== null && row.date)!;
const missing = observations.find((row) => row.value === null)!;
const undated = observations.find((row) => row.date === null)!;

async function beforeClick(button: Locator) {
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  await button.click({ trial: true });
  expect(
    await button.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const target = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return (
        box.width > 0 &&
        box.height > 0 &&
        Boolean(target && node.contains(target))
      );
    }),
  ).toBe(true);
}

for (const [label, row] of [
  ["numeric", dated],
  ["nonnumeric", missing],
  ["undated", undated],
] as const) {
  test(`Pulse ${label} observation overrides conflicting dashboard filters and opens the original cell`, async ({
    page,
  }) => {
    expect(row, `Fixture must contain a ${label} observation`).toBeTruthy();
    const conflict = observations.find(
      (candidate) =>
        candidate.modelId !== row.modelId &&
        candidate.sourceId !== row.sourceId,
    )!;
    const params = new URLSearchParams({
      view: "models",
      observation: row.id,
      model: conflict.modelId,
      scoreSource: conflict.sourceId,
      scoreMetric: conflict.benchmarkId,
      from: "2026-09-10",
      through: "2026-09-10",
      undated: "false",
      scoreTab: "ledger",
      ledgerModel: conflict.modelId,
    });
    await page.goto(`/dashboard?${params}#pulse-return`);
    const detail = page.getByRole("dialog", { name: "Score source evidence" });
    await expect(detail).toBeVisible();
    await expect(detail.locator("[data-observation-id]")).toHaveAttribute(
      "data-observation-id",
      row.id,
    );
    await expect(detail).toContainText(row.displayValue);
    await expect(detail).toContainText(row.conditions);
    await expect(
      detail.getByRole("link", { name: "Open primary source" }),
    ).toHaveAttribute(
      "href",
      sources.find((source) => source.id === row.sourceId)!.url,
    );
    let url = new URL(page.url());
    expect(url.searchParams.get("scoreSource")).toBe(row.sourceId);
    expect(url.searchParams.get("scoreMetric")).toBe(row.benchmarkId);
    expect(url.searchParams.get("model")).toBe(row.modelId);
    expect(url.searchParams.get("scoreTab")).toBe("observatory");
    expect(url.searchParams.get("ledgerModel")).toBe("");
    expect(url.hash).toBe("#pulse-return");
    if (row.date) {
      expect(url.searchParams.get("from")! <= row.date).toBe(true);
      expect(url.searchParams.get("through")! >= row.date).toBe(true);
    } else expect(url.searchParams.get("undated")).toBe("true");
    const close = detail.getByRole("button", { name: "Close score evidence" });
    await beforeClick(close);
    await close.click();
    await expect(detail).not.toBeVisible();
    await expect(page.getByLabel("Score source report")).toHaveValue(
      row.sourceId,
    );
    await expect(page.getByLabel("Score evaluation")).toHaveValue(
      row.benchmarkId,
    );
    url = new URL(page.url());
    expect(url.searchParams.has("observation")).toBe(false);
    expect(url.hash).toBe("#pulse-return");
  });
}

test("an unknown observation stays explicit across reload and can be cleared", async ({
  page,
}) => {
  await page.goto(
    "/dashboard?view=models&observation=not-an-observation#pulse-return",
  );
  await expect(
    page.getByRole("dialog", { name: "Score source evidence" }),
  ).not.toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "No evidence cell was substituted",
  );
  expect(new URL(page.url()).searchParams.get("observation")).toBe(
    "not-an-observation",
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "No evidence cell was substituted",
  );
  const clear = page.getByRole("button", {
    name: "Clear unavailable observation",
  });
  await beforeClick(clear);
  await clear.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has("observation")).toBe(false);
});

async function fixedService(
  page: Page,
  sourceRows = registry.sources.slice(0, 2),
) {
  const requests: { method: string; url: URL; body: unknown }[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    requests.push({ method: request.method(), url, body: request.postData() });
    const kind = url.searchParams.get("kind");
    const matchingSources = sourceRows.filter(
      (source) => !kind || source.kind === kind,
    );
    const offset = Number(url.searchParams.get("offset") || 0);
    const limit = Number(url.searchParams.get("limit") || 20);
    const payload =
      url.pathname === "/api/prices"
        ? pricing
        : url.pathname === "/api/sources"
          ? {
              total: matchingSources.length,
              sources: matchingSources
                .slice(offset, offset + limit)
                .map((source) => ({ ...source, state: { status: "pending" } })),
            }
          : url.pathname === "/api/status"
            ? {
                service: "unibench-local-sources/1",
                registryVersion: "browser-fixture",
                counts: {
                  total: sourceRows.length,
                  checked: 0,
                  changed: 0,
                  errors: 0,
                },
                refresh: { running: false, queued: 0, completed: 0, total: 0 },
                monitor: {
                  enabled: false,
                  intervalSeconds: 900,
                  nextRunAt: null,
                },
                lastEventId: 0,
                events: [],
              }
            : {};
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });
  return requests;
}

test("Pulse pricing links select exactly one model and expose a working clear filter", async ({
  page,
}) => {
  await fixedService(page);
  const entry = pricing.models[0];
  await page.goto(
    `/dashboard?view=live&priceModel=${encodeURIComponent(entry.modelId)}#pulse-return`,
  );
  await expect(page.getByRole("tab", { name: /API pricing/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".live-price-row")).toHaveCount(1);
  await expect(page.locator(".live-price-row")).toHaveAttribute(
    "data-price-model",
    entry.modelId,
  );
  await expect(page.getByTestId("price-model-filter")).toContainText(
    entry.modelId,
  );
  await page.reload();
  await expect(page.locator(".live-price-row")).toHaveCount(1);
  const clear = page.getByRole("button", { name: "Clear model filter" });
  await beforeClick(clear);
  await clear.click();
  await expect(page.locator(".live-price-row")).toHaveCount(
    pricing.models.length,
  );
  expect(new URL(page.url()).searchParams.has("priceModel")).toBe(false);
  expect(new URL(page.url()).hash).toBe("#pulse-return");
});

test("an unknown pricing identity has no substitute model", async ({
  page,
}) => {
  await fixedService(page);
  await page.goto("/dashboard?view=live&priceModel=missing-model");
  await expect(page.getByTestId("price-model-filter")).toContainText(
    "No model was substituted",
  );
  await expect(page.locator(".live-price-row")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "No matching API prices" }),
  ).toBeVisible();
});

test("old snapshot rates remain visible as stale until an actual recent verification arrives", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-09-20T12:00:00Z"));
  await fixedService(page);
  const entry = pricing.models.find(
    (model) => model.priceStatus === "verified",
  )!;
  await page.goto(
    `/dashboard?view=live&priceModel=${encodeURIComponent(entry.modelId)}`,
  );
  const row = page.locator(".live-price-row");
  // Staleness caused only by age is one page line; each row keeps a
  // neutral "Verified {day}".
  await expect(row.locator(".live-state")).toHaveText("Verified 12 Sep 2026");
  await expect(page.locator(".live-stale-line")).toHaveText(
    "Rates last verified 12 Sep 2026 · a current check is needed",
  );
  const conditions = row.locator("summary");
  await beforeClick(conditions);
  await conditions.click();
  await expect(row).toContainText("Verification expires after 24 hours");
  await page.route("**/api/prices", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ...pricing,
        models: [
          {
            ...entry,
            stale: false,
            freshness: {
              status: "fresh",
              lastSuccessAt: "2026-09-20T11:59:00Z",
            },
          },
        ],
      }),
    }),
  );
  await expect(row.locator(".live-state")).toHaveText("Verified 20 Sep 2026", {
    timeout: 8000,
  });
  await expect(page.locator(".live-stale-line")).toHaveCount(0);
  await expect(row).not.toContainText("Verification expires after 24 hours");
});

test("Pulse source links validate a fixed ID and show only that exact backend entry", async ({
  page,
}) => {
  const requests = await fixedService(page);
  const source = registry.sources[0];
  await page.goto(
    `/dashboard?view=live&liveSource=${encodeURIComponent(source.id)}#pulse-return`,
  );
  await expect(
    page.getByRole("tab", { name: /Source ledger/ }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".live-source-row")).toHaveCount(1);
  await expect(page.locator(".live-source-row")).toHaveAttribute(
    "data-source-id",
    source.id,
  );
  await expect(page.getByTestId("live-source-filter")).toContainText(
    `Exact source: ${source.name}`,
  );
  expect(
    requests
      .filter((request) => request.url.pathname === "/api/sources")
      .every((request) => request.url.searchParams.get("query") === source.url),
  ).toBe(true);
  expect(requests.every((request) => request.method === "GET")).toBe(true);
  const clear = page.getByRole("button", { name: "Clear source filter" });
  await beforeClick(clear);
  await clear.click();
  await expect(page.locator(".live-source-row")).toHaveCount(2);
  expect(new URL(page.url()).searchParams.has("liveSource")).toBe(false);
  expect(new URL(page.url()).hash).toBe("#pulse-return");
});

test("an arbitrary source URL is rejected without fetching it or a substitute", async ({
  page,
}) => {
  const requests = await fixedService(page);
  await page.goto(
    `/dashboard?view=live&liveSource=${encodeURIComponent("http://127.0.0.1/private")}`,
  );
  await expect(page.getByTestId("live-source-filter")).toContainText(
    "The requested source is not registered",
  );
  await expect(page.locator(".live-source-row")).toHaveCount(0);
  expect(
    requests.some((request) => request.url.pathname === "/api/sources"),
  ).toBe(false);
  expect(requests.every((request) => request.method === "GET")).toBe(true);
});

test("native back returns from exact pricing to the exact evidence inspector", async ({
  page,
}) => {
  await fixedService(page);
  await page.goto(
    `/dashboard?view=models&observation=${encodeURIComponent(dated.id)}`,
  );
  await expect(
    page.getByRole("dialog", { name: "Score source evidence" }),
  ).toBeVisible();
  await page.goto(
    `/dashboard?view=live&priceModel=${encodeURIComponent(pricing.models[0].modelId)}`,
  );
  await expect(page.locator(".live-price-row")).toHaveCount(1);
  await page.goBack();
  await expect(
    page.getByRole("dialog", { name: "Score source evidence" }),
  ).toBeVisible();
  await expect(page.locator(".score-evidence-detail")).toHaveAttribute(
    "data-observation-id",
    dated.id,
  );
});

test("review source checks open the review ledger and retain research filters through reload and history", async ({
  page,
}) => {
  const requests = await fixedService(page, registry.sources);
  const reviewSources = registry.sources.filter(
    (source) => source.kind === "review",
  );
  const researchSources = registry.sources.filter(
    (source) => source.kind === "research",
  );
  expect(reviewSources).toHaveLength(15);
  expect(researchSources).toHaveLength(3);
  await page.goto(
    "/dashboard?view=reviews&review=weirdml-v3&reviewQuery=weirdml&reviewState=related-review#review-directory",
  );
  const inspector = page.getByTestId("research-inspector");
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await expect(page.getByLabel("Search research records")).toHaveValue(
    "weirdml",
  );
  await expect(
    page.getByRole("combobox", { name: "Review applicability", exact: true }),
  ).toHaveValue("related-review");

  const sourceChecks = page.getByRole("link", { name: "Review source checks" });
  await expect(sourceChecks).toHaveAttribute(
    "href",
    "/dashboard?view=live&sourceKind=review",
  );
  await beforeClick(sourceChecks);
  await sourceChecks.click();
  await expect(
    page.getByRole("tab", { name: /Source ledger/ }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Filter source kind")).toHaveValue("review");
  await expect(page.locator(".live-source-row")).toHaveCount(
    reviewSources.length,
  );
  expect(
    (
      await page
        .locator(".live-source-row")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-source-id")),
        )
    ).sort(),
  ).toEqual(reviewSources.map((source) => source.id).sort());
  expect(
    requests.some(
      (request) =>
        request.url.pathname === "/api/sources" &&
        request.url.searchParams.get("kind") === "review",
    ),
  ).toBe(true);

  const kindFilter = page.getByLabel("Filter source kind");
  await beforeClick(kindFilter);
  await kindFilter.selectOption("research");
  await expect(page.locator(".live-source-row")).toHaveCount(
    researchSources.length,
  );
  await expect(page).toHaveURL(/sourceKind=research/);
  await page.reload();
  await expect(kindFilter).toHaveValue("research");
  await expect(
    page.getByRole("tab", { name: /Source ledger/ }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".live-source-row")).toHaveCount(
    researchSources.length,
  );

  await page.goBack();
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await expect(page.getByLabel("Search research records")).toHaveValue(
    "weirdml",
  );
  await expect(
    page.getByRole("combobox", { name: "Review applicability", exact: true }),
  ).toHaveValue("related-review");
  expect(new URL(page.url()).hash).toBe("#review-directory");

  await page.goForward();
  await expect(page.getByLabel("Filter source kind")).toHaveValue("research");
  await expect(page.locator(".live-source-row")).toHaveCount(
    researchSources.length,
  );
  expect(
    (
      await page
        .locator(".live-source-row")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-source-id")),
        )
    ).sort(),
  ).toEqual(researchSources.map((source) => source.id).sort());
  expect(requests.every((request) => request.method === "GET")).toBe(true);
});
