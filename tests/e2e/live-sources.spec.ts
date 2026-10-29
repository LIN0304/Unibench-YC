import { test, expect, type Page } from "@playwright/test";

/**
 * Opens Fetch & pricing and waits for the view itself: it loads on first
 * visit, so its content commits after its chunk and the checks read the
 * view, never its loading line (SPEC R-20).
 */
async function openLive(page: Page) {
  await page.goto("/?view=live");
  await page
    .locator('main[data-view-ready="live"]')
    .waitFor({ state: "attached" });
}

async function mockService(page: Page) {
  let running = false;
  let enabled = false;
  let failed = false;
  let fetched = false;
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  const model = {
    modelId: "fixture-model",
    modelName: "Fixture model",
    provider: "Test provider",
    currency: "USD",
    unit: "per 1M tokens",
    input: 10,
    cachedInput: 0,
    output: 50,
    priceStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/pricing",
    verifiedAt: "2026-09-12T00:00:00Z",
    conditions: "Deterministic UI fixture; not a published model price.",
    conditionsSources: [
      {
        url: "https://developers.openai.com/api/docs/models/gpt-6-astra",
        verifiedAt: "2026-09-12T00:00:00Z",
        sha256: "b".repeat(64),
        scope: "Fixture context condition source",
        modelIds: ["fixture-model"],
      },
    ],
    tiers: [
      {
        id: "long",
        label: "Long context fixture",
        currency: "USD",
        input: 20,
        cachedInput: 0.01,
        output: 75,
        conditions: "Fixture condition above the context threshold.",
        cacheWrite5m: 25,
        cacheWrite1h: 40,
      },
    ],
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/", "");
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    if (body) requests.push({ path, body });
    let response: unknown;
    if (path === "refresh") {
      running = true;
      fetched = true;
      response = { accepted: true, jobId: "fixture-job" };
    } else if (path === "monitor") {
      enabled = body.enabled;
      response = { enabled };
    } else if (path === "status")
      response = {
        service: "unibench-local-sources/1",
        registryVersion: "fixture",
        counts: {
          total: 1,
          checked: fetched ? 1 : 0,
          changed: fetched ? 1 : 0,
          errors: failed ? 1 : 0,
        },
        refresh: {
          running,
          queued: running ? 1 : 0,
          completed: running ? 0 : fetched ? 1 : 0,
          total: 1,
        },
        monitor: {
          enabled,
          intervalSeconds: 900,
          nextRunAt: null,
          sourceIds: ["fixture-source"],
        },
        lastEventId: fetched ? 1 : 0,
        events: fetched
          ? [
              {
                id: 1,
                type: "changed",
                sourceId: "fixture-source",
                at: "2026-09-12T01:00:00Z",
                message: "Fixture source changed",
              },
            ]
          : [],
      };
    else if (path === "sources")
      response = {
        total: 1,
        sources: [
          {
            id: "fixture-source",
            kind: "pricing",
            name: "Official pricing fixture",
            host: "developers.openai.com",
            url: model.sourceUrl,
            relatedIds: ["B0125", "fixture-model"],
            state: {
              status: failed ? "error" : fetched ? "changed" : "pending",
              checkedAt: fetched ? "2026-09-12T01:00:00Z" : null,
              lastSuccessAt: fetched ? "2026-09-12T01:00:00Z" : null,
              sha256: fetched ? "a".repeat(64) : null,
              error: failed ? "Fixture upstream unavailable" : null,
            },
          },
        ],
      };
    else if (path === "prices")
      response = {
        schemaVersion: 1,
        verifiedAt: "2026-09-12T00:00:00Z",
        scope: "Deterministic browser test fixture",
        models: [
          {
            ...model,
            input: fetched ? 12 : 10,
            freshness: {
              status: failed ? "stale" : "fresh",
              checkedAt: "2026-09-12T01:00:00Z",
              error: failed
                ? "Fixture parser could not read source"
                : undefined,
            },
          },
        ],
      };
    else response = {};
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
  return {
    requests,
    finish: () => {
      running = false;
    },
    fail: () => {
      running = false;
      failed = true;
    },
  };
}

test("pricing keeps billing columns, zero cache rates, tier conditions and fixed source together", async ({
  page,
}) => {
  await mockService(page);
  await openLive(page);
  const row = page.locator('[data-price-model="fixture-model"]');
  await expect(row).toContainText("$10.00");
  await expect(row).toContainText("$0.00");
  await expect(
    row.getByRole("link", { name: "Official pricing" }),
  ).toHaveAttribute("href", "https://developers.openai.com/api/docs/pricing");
  await row.getByLabel("Pricing tier for Fixture model").selectOption("long");
  await expect(row).toContainText("$20.00");
  await expect(row).toContainText("$0.01");
  await row.locator("summary").click();
  const rowBox = await row.boundingBox();
  const proofBox = await row.locator("details").boundingBox();
  expect(
    proofBox!.width,
    "expanded source proof uses the reading width, not a narrow billing column",
  ).toBeGreaterThan(rowBox!.width * 0.9);
  await expect(row).toContainText("above the context threshold");
  await expect(
    row.getByRole("link", {
      name: "https://developers.openai.com/api/docs/models/gpt-6-astra",
      exact: true,
    }),
  ).toHaveAttribute(
    "href",
    "https://developers.openai.com/api/docs/models/gpt-6-astra",
  );
  await expect(row).toContainText("Fixture context condition source");
  await expect(row).toContainText(
    "Cache write · 5 minutes: $25.00 per 1M tokens",
  );
  await expect(row).toContainText("Cache write · 1 hour: $40.00 per 1M tokens");
});

test("Fetch sends a registered scope and receives progress, changed prices and explicit stale state", async ({
  page,
}) => {
  const service = await mockService(page);
  await openLive(page);
  await page.getByLabel("Fetch source scope").selectOption("price");
  await page.getByRole("button", { name: "Fetch now", exact: true }).click();
  // The routed request is recorded asynchronously, after the click resolves.
  await expect
    .poll(() => service.requests)
    .toContainEqual({
      path: "refresh",
      body: { scope: "price" },
    });
  await expect(
    page.getByRole("progressbar", { name: "Source fetch progress" }),
  ).toBeVisible();
  // A reported total reads as a count with its unit, never a percentage
  // (SPEC R-4): the fixture service has done 0 of its 1 source.
  await expect(page.locator(".live-fetch-progress")).toContainText(
    "0 of 1 source fetched",
  );
  await expect(page.locator(".live-fetch-progress")).not.toContainText("%");
  await expect(
    page.locator('[data-price-model="fixture-model"]'),
  ).toContainText("$12.00");
  service.fail();
  await expect(
    page.locator('[data-price-model="fixture-model"]'),
  ).toContainText("STALE · LAST VERIFIED RATES", { timeout: 8000 });
  await expect(
    page.locator('[data-price-model="fixture-model"]'),
  ).toContainText("$12.00");
});

test("monitor starts and stops, and source details retain linked IDs and error state", async ({
  page,
}) => {
  const service = await mockService(page);
  await openLive(page);
  await page
    .getByRole("button", { name: "Start monitoring", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Stop monitoring", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Stop monitoring", exact: true })
    .click();
  await expect
    .poll(() =>
      service.requests
        .filter((request) => request.path === "monitor")
        .map((request) => request.body.enabled),
    )
    .toEqual([true, false]);
  await page.getByRole("tab", { name: /Source ledger/ }).click();
  await page
    .getByRole("button", { name: "Inspect mapping", exact: true })
    .click();
  await expect(page.locator(".live-source-detail")).toContainText("B0125");
  service.fail();
  await expect(page.locator(".live-source-row")).toContainText("Fetch failed", {
    timeout: 8000,
  });
  await expect(page.locator(".live-source-detail")).toContainText(
    "Fixture upstream unavailable",
  );
});

test("offline backend disables live mutations and labels the remaining snapshot", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => route.abort());
  await openLive(page);
  await expect(page.getByTestId("live-sources")).toHaveAttribute(
    "data-connected",
    "false",
  );
  await expect(page.locator(".live-connection")).toContainText("SNAPSHOT MODE");
  await expect(
    page.getByRole("button", { name: "Fetch now", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Start monitoring", exact: true }),
  ).toBeDisabled();
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`live source, pricing and availability surfaces remain readable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockService(page);
    await openLive(page);
    await expect(page.locator(".live-price-row")).toHaveCount(1);
    for (const name of [/API pricing/, /Source ledger/, /API availability/]) {
      await page.getByRole("tab", { name }).click();
      // The availability tab fills its tables in slices: measure them all
      // once the last one is in (data-stage, SPEC R-20).
      if (String(name).includes("availability"))
        await page
          .locator('.av-tab[data-stage="complete"]')
          .waitFor({ state: "attached" });
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
      }));
      expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport + 1);
      const small = await page.locator(".live-workspace").evaluate((root) =>
        [...root.querySelectorAll("*")]
          .filter((element) => {
            const r = element.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.height > 0 &&
              !element.closest("[hidden]") &&
              [...element.childNodes].some(
                (node) =>
                  node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
              ) &&
              parseFloat(getComputedStyle(element).fontSize) < 12
            );
          })
          .map((element) => element.className),
      );
      expect(small).toEqual([]);
    }
  });
}

test("pricing provider and rate-state filters preserve exact identities and expose a useful empty state", async ({
  page,
}) => {
  await mockService(page);
  await openLive(page);
  await page
    .getByLabel("Pricing provider", { exact: true })
    .selectOption("Test provider");
  await page
    .getByLabel("Pricing availability", { exact: true })
    .selectOption("rates");
  await expect(page.locator(".live-price-row")).toHaveCount(1);
  await expect(page.locator(".live-price-result-count")).toContainText(
    "1 of 1 model configurations",
  );
  await page
    .getByLabel("Pricing availability", { exact: true })
    .selectOption("missing");
  await expect(page.locator(".live-price-row")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "No matching API prices" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reset pricing filters", exact: true })
    .click();
  await expect(
    page.getByLabel("Pricing provider", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByLabel("Pricing availability", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.locator('[data-price-model="fixture-model"]'),
  ).toBeVisible();
});

test("without a pricing snapshot the pricing chapter prints no count, no badge and no zero", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => route.abort());
  // The view's module as the dev server serves it, with the checked-in
  // snapshot taken out of its import.meta.glob: the page then has none.
  let removed = false;
  await page.route("**/src/components/live/LiveSources.tsx*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(
      /Object\.assign\(\{"\.\.\/\.\.\/\.\.\/data\/pricing\/models\.json": __vite_glob_0_0\s*\}\)/,
      "Object.assign({})",
    );
    removed = body !== source;
    await route.fulfill({ response, body });
  });
  await openLive(page);
  await expect(page.getByTestId("live-sources")).toBeVisible();
  expect(removed).toBe(true);
  await expect(
    page.locator("#live-pricing-panel .live-section-heading .cs-frame"),
  ).toHaveAttribute("data-frame", "02 :: API PRICING :: NO SNAPSHOT");
  await expect(page.locator("#live-pricing-tab > span")).toHaveCount(0);
  const count = page.locator(".live-price-result-count");
  await expect(count).toContainText("No pricing snapshot");
  await expect(count).not.toContainText(/\d/);
  await expect(page.locator("#live-pricing-panel .live-price-row")).toHaveCount(
    0,
  );
});

test("a priced model its availability entry marks retired keeps its listed rates, struck through beside a dense tag (fixture)", async ({
  page,
}) => {
  // No retired model has a listed rate at HEAD; this one is a fixture.
  const retired = {
    modelId: "claude-instant-1.2",
    modelName: "Claude Instant 1.2 (fixture)",
    provider: "Anthropic",
    currency: "USD",
    unit: "per 1M tokens",
    input: 0.8,
    cachedInput: 0.08,
    output: 2.4,
    priceStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
    verifiedAt: "2026-09-12T00:00:00Z",
    conditions: "Deterministic UI fixture; not a published model price.",
    tiers: [],
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/", "");
    const body =
      path === "status"
        ? {
            service: "unibench-local-sources/1",
            registryVersion: "fixture",
            counts: { total: 1, checked: 0, changed: 0, errors: 0 },
            refresh: { running: false, queued: 0, completed: 0, total: 0 },
            monitor: { enabled: false, intervalSeconds: 900, nextRunAt: null },
            lastEventId: 0,
            events: [],
          }
        : path === "sources"
          ? { total: 0, sources: [] }
          : path === "prices"
            ? {
                schemaVersion: 1,
                verifiedAt: "2026-09-12T00:00:00Z",
                scope: "Deterministic browser test fixture",
                models: [retired],
              }
            : null;
    if (!body) return route.abort();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await openLive(page);
  const row = page.locator('[data-price-model="claude-instant-1.2"]');
  await expect(row).toBeVisible();
  await expect(row.locator(".cs-availability")).toHaveAttribute(
    "data-state",
    /^(retired|unlisted)$/,
  );
  await expect(row.locator(".cs-availability")).toContainText("Unavailable");
  // Every listed rate is struck through, and says why to a screen reader.
  await expect(row.locator(".live-price-values strong s")).toHaveCount(3);
  await expect(row.locator(".live-price-values strong s").first()).toHaveText(
    /0\.8/,
  );
  await expect(row.locator(".live-price-unit .cs-sr")).toHaveText(
    "· listed rates, struck through: the model is marked unavailable",
  );
});

test("with the checked-in snapshot, the pricing chapter counts its configurations and verified rates and dates them as the snapshot's", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => route.abort());
  await openLive(page);
  await expect(
    page.locator("#live-pricing-panel .live-section-heading .cs-frame"),
  ).toHaveAttribute(
    "data-frame",
    "02 :: API PRICING :: 75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES",
  );
  await expect(page.locator("#live-pricing-tab > span")).toHaveText("75");
  await expect(page.locator(".live-price-result-count")).toContainText(
    "75 of 75 model configurations",
  );
  await expect(
    page.locator("#live-pricing-panel .live-section-heading p"),
  ).toContainText("Rates verified 12 Sep 2026 (pricing snapshot).");
});
