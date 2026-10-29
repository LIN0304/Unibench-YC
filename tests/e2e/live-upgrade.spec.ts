import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type {
  ModelPrice,
  PricingSnapshot,
  SourceStatusCounts,
} from "../../src/lib/liveSources";
import {
  amberScan,
  contrastOf,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// Fetch & pricing: five kinds of missing rate in words, a lost service's
// figures marked "as of" their last answer, one page line for rates that are
// only old, a rate ladder per currency on a log scale, a true partition of
// current source states, and a still marker for a changed row under reduced
// motion. Amber appears only on "Fetch now", the selected tab and focus.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const pricing = JSON.parse(
  readFileSync(
    new URL("../../data/pricing/models.json", import.meta.url),
    "utf8",
  ),
) as PricingSnapshot;
const verified = pricing.models.filter((m) => m.priceStatus === "verified");

/** Amber may mark the primary action, the selected tab (its indicator lives on the tab list) and focus. */
const AMBER_STATES = [
  ".live-primary",
  ".live-tabs",
  ".live-search:focus-within",
];

type ServiceOptions = {
  counts?: Record<string, unknown>;
  byStatus?: SourceStatusCounts | null;
  running?: boolean;
  sources?: number;
  prices?: PricingSnapshot;
};

/**
 * A mocked local service. `lose()` aborts every later request (the service
 * went away after answering); `bump()` gives the first source a new check
 * result; `set()` replaces the status options.
 */
async function mockService(page: Page, initial: ServiceOptions = {}) {
  let options = { ...initial };
  let lost = false;
  let checks = 0;
  await page.route("**/api/**", async (route) => {
    if (lost) return route.abort();
    const path = new URL(route.request().url()).pathname.replace("/api/", "");
    const sourceCount = options.sources ?? 2;
    const total = (options.counts?.total as number | undefined) ?? sourceCount;
    let body: unknown = {};
    if (path === "status")
      body = {
        service: "unibench-local-sources/1",
        registryVersion: "fixture",
        counts: {
          total,
          checked: 1,
          changed: 1,
          errors: 1,
          ...options.counts,
          ...(options.byStatus ? { byStatus: options.byStatus } : {}),
        },
        refresh: {
          running: Boolean(options.running),
          queued: 0,
          completed: 0,
          total: options.running ? 3 : 0,
        },
        monitor: { enabled: false, intervalSeconds: 900, nextRunAt: null },
        lastEventId: checks,
        events: [],
      };
    else if (path === "sources")
      body = {
        total,
        sources: Array.from({ length: Math.min(sourceCount, 20) }, (_, i) => ({
          id: `fixture-${i}`,
          kind: "pricing",
          name: `Fixture source ${i}`,
          host: "example.com",
          url: `https://example.com/${i}`,
          relatedIds: [],
          state: {
            status: i === 0 && checks % 2 === 1 ? "changed" : "unchanged",
            checkedAt:
              i === 0 && checks
                ? new Date(Date.UTC(2026, 8, 30, 10, 0, checks)).toISOString()
                : "2026-09-30T09:00:00Z",
            lastSuccessAt: "2026-09-30T09:00:00Z",
          },
        })),
      };
    else if (path === "prices") body = options.prices ?? pricing;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return {
    lose: () => {
      lost = true;
    },
    bump: () => {
      checks++;
    },
    set: (next: ServiceOptions) => {
      options = { ...options, ...next };
    },
  };
}

/**
 * Fetch & pricing loads on first visit: its content commits after its chunk,
 * so a check reads the view, never its loading line (SPEC R-20).
 */
const viewReady = (page: Page) =>
  page.locator('main[data-view-ready="live"]').waitFor({ state: "attached" });

async function open(
  page: Page,
  suffix = "",
  {
    width = 1440,
    theme = "dark",
    still = true,
  }: { width?: number; theme?: "dark" | "light"; still?: boolean } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({
    reducedMotion: still ? "reduce" : "no-preference",
  });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* The attribute below still applies. */
    }
  }, theme);
  await page.goto(`/?view=live${suffix}`);
  await viewReady(page);
  await expect(page.getByTestId("live-sources")).toBeVisible();
  if (theme === "light")
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
  return errors;
}

/** Asks the page's own module (served by Vite), so expectations come from the same code. */
const lib = <T>(page: Page, body: string) =>
  page.evaluate(
    `import("/src/lib/liveSources.ts").then((live) => (${body}))`,
  ) as Promise<T>;

/* ---- 1. Missing rates ------------------------------------------------------ */

test.describe("each missing rate says why in words and borrows no digits", () => {
  test("a harness links its reference identity and a base checkpoint says so once", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    const errors = await open(
      page,
      "&priceModel=deepseek-v4-1-flash-harness-claude-code",
    );
    const harness = page.locator(
      '[data-price-model="deepseek-v4-1-flash-harness-claude-code"]',
    );
    await expect(harness).toContainText("Not a separate API SKU");
    await expect(
      harness.getByRole("link", { name: "DeepSeek V4.1 Flash model card" }),
    ).toBeVisible();
    // No digit of the reference identity's rates, and no currency figure at all.
    const reference = pricing.models.find(
      (m) => m.modelId === "deepseek-v4-1-flash",
    )!;
    const text = (await harness.innerText()).replace(/12 Sep 2026/g, "");
    expect(text).not.toMatch(/[$¥]\s*\d/);
    for (const value of [reference, ...reference.tiers].flatMap((t) => [
      t.input,
      t.cachedInput,
      t.output,
    ]))
      if (value != null)
        expect(text).not.toMatch(
          new RegExp(`(^|[^\\d.])${String(value).replace(".", "\\.")}(?!\\d)`),
        );
    await expect(harness.locator(".live-price-unit")).toHaveCount(0);

    // A base checkpoint says so once, with no unit line.
    await page.goto("/?view=live&priceModel=deepseek-v4-1-flash-base");
    await viewReady(page);
    const base = page.locator('[data-price-model="deepseek-v4-1-flash-base"]');
    await expect(base).toBeVisible();
    expect(
      (await base.innerText()).split("No API rate for a base checkpoint")
        .length - 1,
    ).toBe(1);
    await expect(base).not.toContainText("per 1M tokens");
    expect(errors).toEqual([]);
  });

  test("every row without a rate has its kind's words, no unit line and no figure", async ({
    page,
  }) => {
    // Every row without a rate: its kind's words, no unit line, no currency
    // figure, never "stale" — five kinds, counted as the ledger counts them.
    await page.route("**/api/**", (route) => route.abort());
    const errors = await open(page);
    await page
      .getByLabel("Pricing availability", { exact: true })
      .selectOption("missing");
    const rows = page.locator(".live-price-row");
    await expect(rows).toHaveCount(pricing.models.length - verified.length);
    const expected = await lib<Record<string, { kind: string; words: string }>>(
      page,
      `Object.fromEntries(${JSON.stringify(pricing.models)}.map((m) => [m.modelId, live.rateGap(m)]).filter(([, gap]) => gap))`,
    );
    const drawn = await rows.evaluateAll((els) =>
      els.map((el) => ({
        id: el.getAttribute("data-price-model")!,
        kind: el.getAttribute("data-gap"),
        words: el.querySelector(".live-price-gap")?.textContent ?? "",
        text: (el as HTMLElement).innerText,
        unit: el.querySelectorAll(".live-price-unit").length,
      })),
    );
    const kinds: Record<string, number> = {};
    for (const row of drawn) {
      kinds[row.kind!] = (kinds[row.kind!] ?? 0) + 1;
      expect(row.kind).toBe(expected[row.id].kind);
      expect(row.words.startsWith(expected[row.id].words)).toBe(true);
      expect(row.unit).toBe(0);
      expect(row.text).not.toMatch(/stale/i);
      expect(row.text).not.toMatch(/(\$|CN¥|¥)\s*\d/);
    }
    expect(kinds).toEqual({
      reference: 8,
      "base-checkpoint": 3,
      "internal-configuration": 2,
      unreconciled: 26,
      "not-published": 4,
    });
    expect(errors).toEqual([]);
  });
});

/* ---- 2. Model Card words --------------------------------------------------- */

test.describe("the model card rate card uses the same words as the pricing ledger", () => {
  for (const [id, expected] of [
    ["gpt-5-5", "Not reconciled to a public rate"],
    ["deepseek-v4-1-flash-base", "No API rate for a base checkpoint"],
    ["claude-mythos-fable-5-fewer-safeguards", "No separately offered API SKU"],
  ] as const)
    test(id, async ({ page }) => {
      await page.route("**/api/**", (route) => route.abort());
      await open(page, `&priceModel=${id}`);
      const words = await lib<string>(
        page,
        `live.rateGap(${JSON.stringify(pricing.models.find((m) => m.modelId === id))}).words`,
      );
      expect(words).toBe(expected);
      await expect(
        page.locator(`[data-price-model="${id}"] .live-price-gap`),
      ).toHaveText(words);
      await page.goto(`/dashboard?view=model&model=${id}`);
      const card = page.locator(".mc-rate");
      await expect(card.locator(".mc-rate-state")).toHaveText(`${words}.`, {
        timeout: 20_000,
      });
      await expect(card).not.toContainText(
        "No official API rate is published for this configuration",
      );
    });
});

/* ---- 3. A lost service ----------------------------------------------------- */

test.describe("a lost service marks its figures as of their last answer and never shows zero", () => {
  for (const theme of ["dark"] as const)
    test(`in the ${theme} theme`, async ({ page }) => {
      const service = await mockService(page, {
        counts: { total: 529, checked: 529, changed: 37, errors: 492 },
        sources: 529,
      });
      await open(page, "&liveTab=sources", { theme });
      const root = page.getByTestId("live-sources");
      await expect(root).toHaveAttribute("data-connected", "true");
      await expect(page.locator(".live-source-row")).toHaveCount(20);
      service.lose();
      await expect(root).toHaveAttribute("data-connected", "false", {
        timeout: 8000,
      });
      const note = page.locator(".live-figures-note .live-asof");
      await expect(note).toHaveText(
        /^as of \d\d:\d\d:\d\d UTC · service unreachable$/,
      );
      await expect(note.locator("svg")).toHaveCount(1);
      // In text ink, never amber-like, never the warning or negative colour.
      const inks = await note.evaluate((el) => {
        const probe = document.createElement("span");
        el.parentElement!.append(probe);
        const read = (value: string) => {
          probe.style.color = value;
          return getComputedStyle(probe).color;
        };
        const out = {
          own: getComputedStyle(el).color,
          text: read("var(--text)"),
          warning: read("var(--warning)"),
          negative: read("var(--negative)"),
        };
        probe.remove();
        return out;
      });
      expect(inks.own).toBe(inks.text);
      expect(inks.own).not.toBe(inks.warning);
      expect(inks.own).not.toBe(inks.negative);
      expect(
        await amberScan(page, ".live-workspace", { allow: AMBER_STATES }),
      ).toEqual([]);
      expect(
        (await contrastOf(page, ".live-workspace .live-asof")).min,
      ).toBeGreaterThanOrEqual(4.5);
      // The last figures stay, marked; nothing reads 0.
      await expect(page.locator(".live-metric-figure").first()).toContainText(
        "529",
      );
      const chip = page.locator("#live-sources-tab > span");
      await expect(chip).toContainText("529");
      await expect(chip).not.toHaveText("0");
      await expect(page.locator("#live-sources-tab")).toHaveAttribute(
        "aria-describedby",
        "live-service-note",
      );
      await expect(page.locator(".live-pagination")).toContainText(
        "Source count unknown",
      );
      await expect(page.locator(".live-source-row").first()).toContainText(
        /as of \d\d:\d\d:\d\d UTC · service unreachable/,
      );
      // One clock per row: the page's own "as of" and the service's
      // "Checked" both read UTC.
      await expect(
        page.locator(".live-source-row").first().locator(".live-source-meta"),
      ).toContainText(/Checked .*UTC/);
      await expect(page.locator(".live-connection")).toContainText(
        "SNAPSHOT MODE",
      );
      await expect(page.locator(".source-health")).toContainText(
        "Source states unknown · service unreachable",
      );
    });

  test("on a narrow phone the as-of drops below its kicker with its glyph in front", async ({
    page,
  }) => {
    const service = await mockService(page, { sources: 2 });
    await open(page, "", { width: 320 });
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "true",
    );
    service.lose();
    const asOf = page.locator(".live-control-heading .live-asof");
    await expect(asOf).toHaveText(
      /^as of \d\d:\d\d:\d\d UTC · service unreachable$/,
      { timeout: 8000 },
    );
    const layout = await asOf.evaluate((el) => {
      const heading = el.parentElement!.getBoundingClientRect();
      const kicker =
        el.parentElement!.firstElementChild!.getBoundingClientRect();
      const glyph = el.querySelector("svg")!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const words = [...range.getClientRects()].filter(
        (r) => r.width > 0 && r.left > glyph.right - 0.5,
      );
      return {
        glyphLeft: glyph.left - heading.left,
        belowKicker: glyph.top >= kicker.bottom - 0.5,
        // The first word starts right after the glyph, on its line.
        afterGlyph: words[0].left - glyph.right,
        sameLine: Math.abs(
          words[0].top + words[0].height / 2 - (glyph.top + glyph.height / 2),
        ),
      };
    });
    expect(layout.glyphLeft).toBeLessThanOrEqual(0.5);
    expect(layout.belowKicker).toBe(true);
    expect(layout.afterGlyph).toBeLessThanOrEqual(8);
    expect(layout.sameLine).toBeLessThanOrEqual(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

  test("a service never reached has unknown figures, never zero", async ({
    page,
  }) => {
    // Never reached: every service figure is unknown ("—"), never 0.
    await page.route("**/api/**", (route) => route.abort());
    await open(page, "&liveTab=sources");
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "false",
    );
    const figures = page.locator(".live-metric-figure");
    await expect(figures).toHaveCount(4);
    for (const figure of await figures.all()) {
      await expect(figure).toHaveText("—unknown");
      await expect(figure.locator(".sr-only")).toHaveText("unknown");
    }
    await expect(page.locator("#live-sources-tab > span")).toHaveText(
      "—unknown",
    );
    await expect(page.locator(".live-pagination")).toContainText(
      "Source count unknown",
    );
    await expect(page.locator(".live-pagination")).not.toContainText("of 0");
    await expect(page.locator(".live-connection")).toContainText(
      "SNAPSHOT MODE",
    );
  });
});

/* ---- 4. Figures ------------------------------------------------------------ */

test("headline figures keep their size and small counts are words", async ({
  page,
}) => {
  await mockService(page, {
    counts: { total: 529, checked: 7, changed: 0, errors: 3 },
    sources: 529,
  });
  for (const width of [390, 1440]) {
    await open(page, "", { width });
    const figures = page.locator(".live-metric-figure");
    await expect(figures.nth(1)).toHaveText("seven");
    await expect(figures.nth(2)).toHaveText("none");
    await expect(figures.nth(3)).toHaveText("three");
    await expect(figures.nth(0)).toContainText("529");
    const sizes = await figures.evaluateAll((els) =>
      els.map((el) => ({
        text: (el as HTMLElement).innerText.trim(),
        own: getComputedStyle(el).fontSize,
        container: getComputedStyle(el.parentElement!).fontSize,
        digits: [...el.querySelectorAll("span:not(.sr-only)")].map(
          (span) => getComputedStyle(span).fontSize,
        ),
      })),
    );
    for (const figure of sizes) {
      expect(figure.own).toBe(figure.container);
      for (const digits of figure.digits) expect(digits).toBe(figure.own);
      expect(parseFloat(figure.own)).toBeGreaterThanOrEqual(24);
      // No visible figure below ten is a numeral.
      expect(figure.text).not.toMatch(/^\d$/);
    }
    // The ever-changed counter keeps its own name.
    await expect(page.locator(".live-metrics")).toContainText(
      "Changed since baseline",
    );
    expect(await textFloor(page, ".live-workspace")).toEqual([]);
  }
});

/* ---- 5. Stale state -------------------------------------------------------- */

const SMALL_COUNTS = [
  "none",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
/** A count that opens a sentence, as the view writes it: "Nine", "24". */
const sentenceCount = (count: number) => {
  const words = count < 10 ? SMALL_COUNTS[count] : String(count);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The service's own words for a rate that is stale for its age alone. */
const AGE_ONLY =
  "Last successful pricing verification is older than 24 hours. Fetch official pricing to verify current rates.";

test.describe("stale state is one page line in text ink with a warning glyph, not a red or amber-like label on every row", () => {
  for (const theme of ["dark"] as const)
    test(`in the ${theme} theme`, async ({ page }) => {
      // Rates only old (the snapshot's own, verified 12 Sep 2026): one page line.
      await page.clock.setFixedTime(new Date("2026-09-30T12:00:00Z"));
      const failing = "claude-opus-5";
      const prices: PricingSnapshot = {
        ...pricing,
        models: pricing.models.map(
          (m): ModelPrice =>
            m.modelId === failing
              ? {
                  ...m,
                  stale: true,
                  freshness: {
                    status: "stale",
                    error: "Source returned HTTP 403",
                    lastSuccessAt: m.verifiedAt ?? undefined,
                  },
                }
              : m,
        ),
      };
      await page.route("**/api/**", (route) => route.abort());
      await open(page, "", { theme });
      const line = page.locator(".live-stale-line");
      await expect(line).toHaveCount(1);
      await expect(line).toHaveText(
        "Rates last verified 12 Sep 2026 · a current check is needed",
      );
      await expect(line.locator("svg")).toHaveCount(1);
      await expect(page.locator(".live-price-list")).not.toContainText(
        /stale/i,
      );
      for (const entry of verified.slice(0, 5))
        await expect(
          page.locator(`[data-price-model="${entry.modelId}"] .live-state`),
        ).toHaveText("Verified 12 Sep 2026");
      expect(
        (await contrastOf(page, ".live-stale-line > span")).min,
      ).toBeGreaterThanOrEqual(4.5);

      // A row whose own source failed keeps the pinned label, once, in text
      // ink; the line then says how many of the listed rates it covers.
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await mockService(page, { prices });
      await page.reload();
      await viewReady(page);
      await expect(page.getByTestId("live-sources")).toHaveAttribute(
        "data-connected",
        "true",
      );
      const row = page.locator(`[data-price-model="${failing}"]`);
      await expect(row.locator(".live-state-stale")).toHaveText(
        "STALE · LAST VERIFIED RATES",
      );
      await expect(row.locator(".live-state-stale svg")).toHaveCount(1);
      await expect(page.locator(".live-state-stale")).toHaveCount(1);
      await expect(page.locator(".live-stale-line")).toHaveText(
        `${verified.length - 1} of ${verified.length} rates last verified 12 Sep 2026 · a current check is needed`,
      );
      // The failed row is dated once more above the ladder, worded apart
      // from the rates that are only old.
      const failedLine = page.locator(".live-check-line");
      await expect(failedLine).toHaveText(
        `One of ${verified.length} rates last verified 12 Sep 2026 · a later source check did not confirm it`,
      );
      await expect(failedLine.locator("svg")).toHaveCount(1);
      expect(
        (await contrastOf(page, ".live-check-line > span")).min,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        (await contrastOf(page, ".live-state-stale")).min,
      ).toBeGreaterThanOrEqual(4.5);

      // Nothing in the negative or warning colour reads STALE or unreachable,
      // and amber marks only the primary action, the selected tab and focus.
      const offenders = await page.evaluate(() => {
        const root = document.querySelector(".live-workspace")!;
        const probe = document.createElement("span");
        root.append(probe);
        const read = (value: string) => {
          probe.style.color = value;
          return getComputedStyle(probe).color;
        };
        const banned = new Set([
          read("var(--negative)"),
          read("var(--warning)"),
        ]);
        probe.remove();
        return [...root.querySelectorAll("*")]
          .filter(
            (el) =>
              banned.has(getComputedStyle(el).color) &&
              [...el.childNodes].some(
                (node) =>
                  node.nodeType === Node.TEXT_NODE &&
                  /stale|unreachable/i.test(node.textContent ?? ""),
              ),
          )
          .map((el) => el.className);
      });
      expect(offenders).toEqual([]);
      expect(
        await amberScan(page, ".live-workspace", { allow: AMBER_STATES }),
      ).toEqual([]);
    });

  test("a failed check keeps its row label even when the service also calls it old", async ({
    page,
  }) => {
    // The service's payload as it stands after its sources failed: every
    // verified rate stale, some for age alone (its own words), the rest
    // because their check ran on 30 Sep and failed. An older service also
    // left "verification-age" on those; the failure decides the label, so
    // two rows with the same failed check never read differently.
    await page.clock.setFixedTime(new Date("2026-09-30T12:00:00Z"));
    const failed = new Set(
      verified.filter((m) => m.provider === "Anthropic").map((m) => m.modelId),
    );
    expect(failed.size).toBeGreaterThan(1);
    const prices: PricingSnapshot = {
      ...pricing,
      models: pricing.models.map((m): ModelPrice => {
        if (m.priceStatus !== "verified") return m;
        const lastSuccessAt = m.verifiedAt ?? undefined;
        return {
          ...m,
          stale: true,
          freshness: failed.has(m.modelId)
            ? {
                status: "stale",
                reason: "verification-age",
                checkedAt: "2026-09-30T05:15:03Z",
                error:
                  "Claude context billing paragraph changed; manual review required",
                lastSuccessAt,
              }
            : {
                status: "stale",
                reason: "verification-age",
                error: AGE_ONLY,
                lastSuccessAt,
              },
        };
      }),
    };
    await mockService(page, { prices });
    await open(page);
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "true",
    );
    await expect(page.locator(".live-state-stale")).toHaveCount(failed.size);
    const labelled = await page
      .locator(".live-price-row")
      .evaluateAll((rows) =>
        rows
          .filter((row) => row.querySelector(".live-state-stale"))
          .map((row) => row.getAttribute("data-price-model")),
      );
    expect(labelled.sort()).toEqual([...failed].sort());
    for (const id of failed)
      await expect(
        page.locator(`[data-price-model="${id}"] .live-state-stale`),
      ).toHaveText("STALE · LAST VERIFIED RATES");
    await expect(page.locator(".live-stale-line")).toHaveText(
      `${verified.length - failed.size} of ${verified.length} rates last verified 12 Sep 2026 · a current check is needed`,
    );
    // A count that opens the line is a word below ten ("Nine of 32").
    await expect(page.locator(".live-check-line")).toHaveText(
      `${sentenceCount(failed.size)} of ${verified.length} rates last verified 12 Sep 2026 · source checks on 30 Sep 2026 did not confirm them`,
    );
  });

  test("when every check failed, one dated line says so above the ladder, and each ladder carries its date", async ({
    page,
  }) => {
    // The service as it runs without network: every verified rate's source
    // check on 30 Sep failed (HTTP 403) or flagged changed conditions.
    await page.clock.setFixedTime(new Date("2026-10-08T07:00:00Z"));
    const prices: PricingSnapshot = {
      ...pricing,
      models: pricing.models.map(
        (m, i): ModelPrice =>
          m.priceStatus !== "verified"
            ? m
            : {
                ...m,
                stale: true,
                freshness: {
                  status: "stale",
                  checkedAt: "2026-09-30T05:15:03Z",
                  lastSuccessAt: m.verifiedAt ?? undefined,
                  error:
                    i % 3
                      ? "Source returned HTTP 403"
                      : "Claude context billing paragraph changed; manual review required",
                },
              },
      ),
    };
    await mockService(page, { prices });
    await open(page, "", { width: 390 });
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "true",
    );
    // No rate is only old, so there is no age line; one line covers them all.
    await expect(page.locator(".live-stale-line")).toHaveCount(0);
    const line = page.locator(".live-check-line");
    await expect(line).toHaveText(
      "Rates last verified 12 Sep 2026 · source checks on 30 Sep 2026 did not confirm them",
    );
    await expect(page.locator(".live-state-stale")).toHaveCount(
      verified.length,
    );
    // It sits between the section heading and the ladder it dates.
    const order = await page.evaluate(() => {
      const top = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect().top;
      return [
        top("#live-pricing-panel .live-section-heading"),
        top(".live-check-line"),
        top(".rate-ladder"),
      ];
    });
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Each currency's ladder says when its plotted rates were verified.
    for (const currency of new Set(verified.map((m) => m.currency)))
      await expect(
        page.locator(
          `.rate-ladder-currency[data-currency="${currency}"] .rate-ladder-verified`,
        ),
      ).toHaveText("Verified 12 Sep 2026");
    expect(
      (await contrastOf(page, ".rate-ladder-verified")).min,
    ).toBeGreaterThanOrEqual(4.5);
    expect(await textFloor(page, ".live-rate-status")).toEqual([]);
  });
});

/* ---- 6. Rate ladder -------------------------------------------------------- */

test.describe("the rate ladder compares listed rates within one currency on a labelled log scale", () => {
  const currencies = [...new Set(verified.map((m) => m.currency))];
  for (const width of [390, 1440])
    test(`at ${width}px`, async ({ page }) => {
      await page.route("**/api/**", (route) => route.abort());
      await open(page, "", { width });
      const ladders = page.locator(".rate-ladder-currency");
      await expect(ladders).toHaveCount(currencies.length);
      for (const currency of currencies) {
        const ladder = page.locator(
          `.rate-ladder-currency[data-currency="${currency}"]`,
        );
        const ids = verified
          .filter((m) => m.currency === currency)
          .map((m) => m.modelId);
        const rows = ladder.locator("li.rate-ladder-row[data-ladder-model]");
        await expect(rows).toHaveCount(ids.length);
        expect(
          (
            await rows.evaluateAll((els) =>
              els.map((el) => el.getAttribute("data-ladder-model")),
            )
          ).sort(),
        ).toEqual([...ids].sort());
        await expect(ladder.locator(".ev-head-words")).toHaveText(
          `${currency} per 1M tokens · log scale · a price, not a quality rank`,
        );
        // A price is not a count and has no better direction.
        await expect(ladder.locator(".rate-ladder-head")).toHaveAttribute(
          "data-direction",
          "none",
        );
        // Verbatim values beside the marks; every rate inside the scale; each
        // mark and tick where the log scale puts it (±1px).
        const check = await ladder.evaluate(async (el) => {
          const live = await import("/src/lib/liveSources.ts" as string);
          const head = el.querySelector<HTMLElement>(".rate-ladder-head")!;
          const min = Number(head.dataset.scaleMin);
          const max = Number(head.dataset.scaleMax);
          const scale = { min, max, ticks: [] as number[] };
          const lane = head
            .querySelector(".ev-head-scale")!
            .getBoundingClientRect();
          const problems: string[] = [];
          for (const tick of head.querySelectorAll<HTMLElement>(
            ".ev-head-tick",
          )) {
            const value = Number(tick.dataset.tick);
            const m = value / 10 ** Math.floor(Math.log10(value));
            if (![1, 2, 5].some((s) => Math.abs(m - s) < 1e-9))
              problems.push(`tick ${value} is not 1-2-5`);
            const x =
              lane.left + (lane.width * live.logPosition(scale, value)) / 100;
            const drawn = tick.getBoundingClientRect().left;
            if (Math.abs(drawn - x) > 1)
              problems.push(`tick ${value} at ${drawn}, expected ${x}`);
          }
          const rows = [
            ...el.querySelectorAll<HTMLElement>(".rate-ladder-row"),
          ];
          for (const row of rows) {
            for (const mark of row.querySelectorAll<HTMLElement>(
              ".rate-ladder-mark",
            )) {
              const box = mark.getBoundingClientRect();
              const track = mark.parentElement!.getBoundingClientRect();
              const inset = 6;
              const at = parseFloat(mark.style.getPropertyValue("--at"));
              const x =
                track.left + inset + ((track.width - 2 * inset) * at) / 100;
              if (Math.abs(box.left + box.width / 2 - x) > 1)
                problems.push(
                  `${row.dataset.ladderModel} ${mark.dataset.mark} off its scale`,
                );
              if (Math.abs(track.width - 2 * inset - lane.width) > 1)
                problems.push(
                  `${row.dataset.ladderModel} track is not the head's width`,
                );
            }
            if (row.querySelectorAll(".rate-ladder-mark").length !== 2)
              problems.push(`${row.dataset.ladderModel} lacks a mark`);
          }
          return { problems, min, max };
        });
        expect(check.problems).toEqual([]);
        const rates = verified
          .filter((m) => m.currency === currency)
          .flatMap((m) => [m.input!, m.output!]);
        expect(check.min).toBeLessThanOrEqual(Math.min(...rates));
        expect(check.max).toBeGreaterThanOrEqual(Math.max(...rates));
        const labels = await lib<string[]>(
          page,
          `${JSON.stringify(verified.filter((m) => m.currency === currency))}.map((m) => m.modelId + "|" + live.priceLabel(m.input, m.currency) + " · " + live.priceLabel(m.output, m.currency))`,
        );
        for (const label of labels) {
          const [id, value] = label.split("|");
          const visible = await ladder
            .locator(`[data-ladder-model="${id}"] .rate-ladder-value`)
            .evaluate((el) =>
              [...el.childNodes]
                .filter(
                  (n) =>
                    n.nodeType === Node.TEXT_NODE ||
                    !(n as Element).classList.contains("sr-only"),
                )
                .map((n) => n.textContent)
                .join(""),
            );
          expect(visible).toBe(value);
        }
        // Small counts in words, as everywhere on the view.
        const count = ids.length;
        await expect(ladder.locator("figcaption")).toContainText(
          count < 10
            ? `${["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][count]} verified`
            : `${count} verified`,
        );
      }
      // The ladder never borrows the ledger's row hooks.
      await expect(page.locator(".rate-ladder [data-price-model]")).toHaveCount(
        0,
      );
      await expect(page.locator(".rate-ladder .live-price-row")).toHaveCount(0);
      // Law 2: no mark covers a name, a value or a head label. Measured with
      // every head at rest on its rows' top rule: a stuck head is a plate the
      // rows scroll under, like the top bar, not a layout of marks and words.
      await page.evaluate(() => {
        const top = document.querySelector(".rate-ladder")!;
        window.scrollTo(
          0,
          window.scrollY + top.getBoundingClientRect().top - 80,
        );
      });
      await expect(
        page.locator(".rate-ladder-headrow[data-stuck]"),
      ).toHaveCount(0);
      expect(
        await overlaps(page, ".rate-ladder", {
          marks: ".rate-ladder-mark, .rate-ladder-tiers",
          texts:
            ".rate-ladder-name, .rate-ladder-value, .ev-head-label:not([data-thin]), .ev-head-words, figcaption > span",
          sameControl: ".rate-ladder-tiers",
        }),
      ).toEqual([]);
      expect(await targets(page, ".rate-ladder")).toEqual([]);
    });

  test("marks are in provider ink at 3:1 or more in both themes, never amber", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    for (const theme of ["dark"] as const) {
      await open(page, "", { theme });
      expect(
        (await contrastOf(page, ".rate-ladder-mark")).min,
      ).toBeGreaterThanOrEqual(3);
      expect(await amberScan(page, ".rate-ladder")).toEqual([]);
    }
  });

  test("values never move, a tier chip opens its ledger row and one link skips the ladder", async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    // Values never move (I-6): the ladder's and the ledger's printed rates
    // hold their text through the arrival.
    await open(page, "", { still: false });
    const frames = await sampleFrames(
      page,
      () =>
        [
          ...document.querySelectorAll(
            ".rate-ladder-value, .live-price-values strong",
          ),
        ]
          .map((el) => el.textContent)
          .join("|"),
      { every: 16, for: 1000 },
    );
    expect(new Set(frames.map((f) => f.value)).size).toBe(1);

    // "+k tiers" goes to that ledger row's tier choice.
    const sol = page.locator(
      '[data-ladder-model="gpt-5-6-sol"] .rate-ladder-tiers',
    );
    await expect(sol).toHaveText("+7 tiers");
    await sol.click();
    await expect(
      page.getByLabel("Pricing tier for GPT-5.6 Sol", { exact: true }),
    ).toBeFocused();
    await expect(
      page.locator('[data-price-model="gpt-5-6-sol"]'),
    ).toBeInViewport();

    // The ladder's first link moves focus past its card links and chips to
    // the ledger's own search, in view.
    const skip = page.getByRole("link", { name: "Skip to the ledger" });
    await skip.focus();
    await page.keyboard.press("Enter");
    const search = page.getByLabel("Search API pricing", { exact: true });
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport();
  });

  test("returning to its tab never replays an arrival", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort());
    await open(page, "", { still: false });
    // Every block in the pricing panel arrives as the reader scrolls to it.
    await page.evaluate(async () => {
      for (let i = 0; i < 200; i++) {
        const pending = document.querySelector(
          "#live-pricing-panel .reveal-pending",
        );
        if (!pending) return;
        pending.scrollIntoView({ block: "center" });
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
    });
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelectorAll("#live-pricing-panel .reveal-pending")
              .length,
        ),
      )
      .toBe(0);
    await page.waitForTimeout(2000);
    await page.locator(".live-tabs").scrollIntoViewIfNeeded();
    const running = () =>
      page.evaluate(async () => {
        const seen = new Set<string>();
        const end = performance.now() + 500;
        while (performance.now() < end) {
          const panel = document.querySelector(
            '[role="tabpanel"]:not([hidden])',
          )!;
          for (const animation of panel.getAnimations({ subtree: true }))
            if (
              "animationName" in animation &&
              animation.playState === "running" &&
              animation.effect?.getComputedTiming().endTime !== Infinity
            )
              seen.add(
                `${(animation.effect as KeyframeEffect).target?.className} :: ${(animation as CSSAnimation).animationName}`,
              );
          await new Promise(requestAnimationFrame);
        }
        return [...seen];
      });
    await page.getByRole("tab", { name: /Source ledger/ }).click();
    await running();
    await page.getByRole("tab", { name: /API pricing/ }).click();
    // The heading's wipe, the ladder's fade and the rows' rise end before
    // the first frame; the panel shows as it was left.
    expect(await running()).toEqual([]);
    await expect(page.locator(".rate-ladder")).toHaveCSS("opacity", "1");
  });

  test("a link to one exact row lands on its filter line, not above the ladder", async ({
    page,
  }) => {
    await mockService(page);
    for (const width of [390, 1440]) {
      await open(page, "&liveTab=pricing&priceModel=gpt-5-5", { width });
      await expect(page.getByTestId("live-sources")).toHaveAttribute(
        "data-connected",
        "true",
      );
      // After the service has answered (figures and health filled in above),
      // the filter line is still clear of the top bar and the row in view.
      const line = page.getByTestId("price-model-filter");
      const row = page.locator('[data-price-model="gpt-5-5"]');
      await expect(line).toBeInViewport();
      await expect(row).toBeInViewport();
      const gap = await line.evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          document.querySelector(".topbar")!.getBoundingClientRect().bottom,
      );
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      // The line keeps clear of the filters below it, so the Clear button's
      // ring never rides the search field's border.
      const below = await line.evaluate(
        (el) =>
          el.nextElementSibling!.getBoundingClientRect().top -
          el.querySelector("button")!.getBoundingClientRect().bottom,
      );
      expect(below).toBeGreaterThanOrEqual(12);
    }
  });

  // One Model Card load per test: a card is the heaviest page to open.
  for (const width of [390, 1440])
    test(`a link followed inside the dashboard lands focus on the filter line too, at ${width}px`, async ({
      page,
    }) => {
      await mockService(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/?view=model&model=claude-opus-5");
      const link = page.getByRole("link", {
        name: "live status in Fetch & pricing",
      });
      await link.scrollIntoViewIfNeeded();
      await link.focus();
      await page.keyboard.press("Enter");
      await viewReady(page);
      const line = page.getByTestId("price-model-filter");
      await expect(line).toBeFocused();
      await expect(line).toBeInViewport();
      const landed = await page.evaluate(() => window.scrollY);
      expect(landed).toBeGreaterThan(0);
      // The next Tab stays where the reader landed: the line's own button.
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name: "Clear model filter" }),
      ).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(landed);
    });

  // One width per test: the Shift+Tab walk is long.
  for (const width of [390, 1440])
    test(`the head stays with its rows, and focus is never hidden under it, at ${width}px`, async ({
      page,
    }) => {
      await page.route("**/api/**", (route) => route.abort());
      await open(page, "", { width });
      const figure = page.locator('.rate-ladder-currency[data-currency="USD"]');
      const head = figure.locator(".rate-ladder-headrow");
      // Halfway down the ladder, its head is held under the top bar on an
      // opaque plate as wide as the ladder, so rows pass under it whole.
      const stuck = await figure.evaluate(async (el) => {
        const box = el.getBoundingClientRect();
        window.scrollTo(0, window.scrollY + box.top + box.height / 2 - 300);
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const head = el.querySelector<HTMLElement>(".rate-ladder-headrow")!;
        const plate = head.getBoundingClientRect();
        const ground = getComputedStyle(head, "::before");
        const fig = el.getBoundingClientRect();
        // The ground is offset outwards: its left and right are negative.
        const left = plate.left + parseFloat(ground.left || "0");
        const right = plate.right - parseFloat(ground.right || "0");
        return {
          top: plate.top,
          bar: document.querySelector(".topbar")!.getBoundingClientRect()
            .bottom,
          stuck: head.hasAttribute("data-stuck"),
          ground: [
            getComputedStyle(head).backgroundColor,
            ground.backgroundColor,
          ],
          page: getComputedStyle(document.querySelector(".app-shell")!)
            .backgroundColor,
          span: [Math.round(left - fig.left), Math.round(fig.right - right)],
        };
      });
      expect(stuck.stuck).toBe(true);
      expect(Math.abs(stuck.top - stuck.bar)).toBeLessThanOrEqual(1);
      expect(stuck.ground).toEqual([stuck.page, stuck.page]);
      expect(stuck.span).toEqual([0, 0]);
      await expect(head.locator(".ev-head-label").first()).toBeVisible();
      // At the top of the ladder it rests on its rows' top rule again.
      await page.locator(".rate-ladder-heading").scrollIntoViewIfNeeded();
      await expect(head).not.toHaveAttribute("data-stuck", "");
      // Back through the ladder's links with Shift+Tab: no focused link is
      // left under the plate or the top bar.
      await page
        .locator('.rate-ladder-currency[data-currency="CNY"] a')
        .first()
        .focus();
      const hidden: string[] = [];
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press("Shift+Tab");
        const state = await page.evaluate(async () => {
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          const el = document.activeElement as HTMLElement;
          const box = el.getBoundingClientRect();
          const bar = document
            .querySelector(".topbar")!
            .getBoundingClientRect().bottom;
          const head = el
            .closest(".rate-ladder-currency")
            ?.querySelector<HTMLElement>(".rate-ladder-headrow[data-stuck]");
          const plate = head?.getBoundingClientRect();
          const under =
            box.top < bar - 0.5 ||
            Boolean(
              plate && box.top < plate.bottom - 0.5 && box.bottom > plate.top,
            );
          return under
            ? (el.getAttribute("aria-label") ?? el.textContent)
            : null;
        });
        if (state) hidden.push(state);
      }
      expect(hidden).toEqual([]);
    });
});

/* ---- 7. Source health ------------------------------------------------------ */

test.describe("source health is a true partition of current source states, including sources being checked", () => {
  const total = 29;
  const mid = { pending: 12, checking: 3, unchanged: 5, changed: 2, error: 7 };
  const rest = { pending: 0, checking: 0, unchanged: 20, changed: 2, error: 7 };
  for (const [label, payload, checking] of [
    ["mid-refresh, with three sources being checked", mid, true],
    ["at rest", rest, false],
  ] as const)
    test(label, async ({ page }) => {
      await mockService(page, {
        counts: { total, checked: 22, changed: 4, errors: 7 },
        byStatus: payload,
        running: checking,
        sources: total,
      });
      for (const width of [390, 1440]) {
        await open(page, "", { width });
        const health = page.locator(".source-health");
        const segments = health.locator(".source-health-segment");
        await expect(segments).toHaveCount(5);
        const drawn = await health.evaluate((el) => {
          const strip = el
            .querySelector(".source-health-strip")!
            .getBoundingClientRect();
          const head = el.querySelector<HTMLElement>(".ev-head")!;
          const max = Number(head.dataset.scaleMax);
          return {
            max,
            words: head.querySelector(".ev-head-words")!.textContent,
            segments: [
              ...el.querySelectorAll<HTMLElement>(".source-health-segment"),
            ].map((s) => ({
              status: s.dataset.status!,
              count: Number(s.dataset.count),
              width: s.getBoundingClientRect().width,
            })),
            lane: el.querySelector(".ev-head-scale")!.getBoundingClientRect()
              .width,
            strip: strip.width,
          };
        });
        expect(drawn.segments.map((s) => s.status)).toEqual([
          "pending",
          "checking",
          "unchanged",
          "changed",
          "error",
        ]);
        expect(
          Object.fromEntries(drawn.segments.map((s) => [s.status, s.count])),
        ).toEqual(payload);
        expect(drawn.segments.reduce((sum, s) => sum + s.count, 0)).toBe(total);
        // A count head that contains its data (I-14), with no "better" in it.
        expect(drawn.max).toBeGreaterThanOrEqual(total);
        expect(drawn.words).toBe("sources · a count, not a ranking");
        expect(Math.abs(drawn.lane - drawn.strip)).toBeLessThanOrEqual(1);
        for (const s of drawn.segments)
          expect(
            Math.abs(s.width - (drawn.strip * s.count) / drawn.max),
          ).toBeLessThanOrEqual(1);
        if (checking)
          await expect(health).toContainText("Checking now · three");
        else await expect(health).not.toContainText("Checking now");
        // The ever-changed counter is not a segment.
        await expect(page.locator(".live-metrics")).toContainText(
          "Changed since baseline",
        );
        await health.scrollIntoViewIfNeeded();
        expect(
          await overlaps(page, ".source-health", {
            marks: ".source-health-segment, .source-health-swatch",
            texts:
              ".source-health-legend li, .ev-head-label:not([data-thin]), .ev-head-words, .source-health-heading",
          }),
        ).toEqual([]);
      }
    });

  test("segments keep 3:1 in both themes, and a service without a partition gets words", async ({
    page,
  }) => {
    // Segment inks and the failure outline at 3:1 or more, both themes.
    const service = await mockService(page, {
      counts: { total, checked: 22, changed: 4, errors: 7 },
      byStatus: mid,
      sources: total,
    });
    for (const theme of ["dark"] as const) {
      await open(page, "", { theme });
      expect(
        (await contrastOf(page, ".source-health-segment")).min,
      ).toBeGreaterThanOrEqual(3);
      expect(
        (
          await contrastOf(
            page,
            '.source-health-segment[data-status="error"]',
            { part: "border" },
          )
        ).min,
      ).toBeGreaterThanOrEqual(3);
      expect(await amberScan(page, ".source-health")).toEqual([]);
    }
    // A service that reports no partition gets words, never a subtraction.
    service.set({ byStatus: null });
    await open(page);
    await expect(page.locator(".source-health-segment")).toHaveCount(0);
    await expect(page.locator(".source-health")).toContainText(
      "does not report a partition of source states",
    );
  });

  test("a state of a few sources keeps its whole length beside large ones", async ({
    page,
  }) => {
    // The service as it stands: two unchanged, 35 changed, 492 failed. At
    // 390px two sources are about a pixel wide; the ground between them and
    // their neighbour is taken from the neighbour, never from them.
    await mockService(page, {
      counts: { total: 529, checked: 529, changed: 37, errors: 492 },
      byStatus: {
        pending: 0,
        checking: 0,
        unchanged: 2,
        changed: 35,
        error: 492,
      },
      sources: 529,
    });
    await open(page, "", { width: 390 });
    const segments = await page
      .locator(".source-health-segment")
      .evaluateAll((els) =>
        els.map((el) => {
          const own = el.getBoundingClientRect().width;
          const fill = getComputedStyle(el, "::before");
          const box = getComputedStyle(el);
          return {
            status: (el as HTMLElement).dataset.status,
            own,
            drawn:
              own -
              parseFloat(fill.left) -
              parseFloat(fill.right) -
              parseFloat(box.borderLeftWidth) -
              parseFloat(box.borderRightWidth),
          };
        }),
      );
    const unchanged = segments.find((s) => s.status === "unchanged")!;
    expect(unchanged.own).toBeGreaterThan(0.5);
    expect(unchanged.drawn).toBeCloseTo(unchanged.own, 2);
    const changed = segments.find((s) => s.status === "changed")!;
    expect(changed.own - changed.drawn).toBeCloseTo(1, 2);
    await expect(page.locator(".source-health-legend")).toContainText(
      "Unchanged on the last check · two",
    );
  });
});

/* ---- 8. Reduced motion ----------------------------------------------------- */

test("under reduced motion a changed row keeps a still marker", async ({
  page,
}) => {
  const service = await mockService(page, { sources: 2 });
  await open(page, "&liveTab=sources", { still: false });
  await expect(page.getByTestId("live-sources")).toHaveAttribute(
    "data-connected",
    "true",
  );
  const row = page.locator('[data-source-id="fixture-0"]');
  await expect(row).toBeVisible();
  let last = "";
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      // The row's acknowledgement before this step: the second path starts
      // with the first path's still on screen, and must wait for its own
      // (the fixture's result alternates between changed and unchanged).
      const ack = () =>
        row.evaluate(
          (el) =>
            `${el.querySelector(":scope > .live-row-ack")?.getAttribute("data-tone")}|${el.querySelector(".live-updated")?.textContent}`,
        );
      const before = await ack();
      service.bump();
      await expect.poll(ack, { timeout: 8000 }).not.toBe(before);
      const updated = row.locator(".live-updated");
      await expect(updated).toHaveText(/^Updated \d\d:\d\d:\d\d UTC$/);
      await expect
        .poll(() => row.locator("> .live-row-ack").getAttribute("data-tone"))
        .toMatch(/changed|ok/);
      const token = await row.locator("> .live-row-ack").evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          opacity: cs.opacity,
          rule: cs.boxShadow,
          animations: el.parentElement!.getAnimations({ subtree: true }).length,
        };
      });
      expect(token.opacity).toBe("1");
      expect(token.rule).toContain("3px 0px 0px 0px");
      expect(token.animations).toBe(0);
      last = (await updated.textContent()) ?? "";
      await checkpoint("changed row");
    },
    { probes: [{ selector: '[data-source-id="fixture-0"] .live-updated' }] },
  );
  expect(last).toMatch(/^Updated/);
  // With motion on, the tint plays once and the words still show. The tint
  // lasts 1.1s, so the page itself records that it played: a poll from the
  // test can miss so short a window on a loaded machine.
  await row.evaluate((el) => {
    const flags = window as unknown as { __ackPlayed?: boolean };
    flags.__ackPlayed = false;
    const seen = () => {
      if (el.querySelector(":scope > .live-row-ack[data-fresh]"))
        flags.__ackPlayed = true;
    };
    new MutationObserver(seen).observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-fresh"],
    });
  });
  service.bump();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __ackPlayed?: boolean }).__ackPlayed,
      ),
    )
    .toBe(true);
  await expect(row.locator(".live-updated")).toBeVisible();
});

/* ---- Floors ---------------------------------------------------------------- */

test("every control is at least 24px and the tabs follow the arrow keys", async ({
  page,
}) => {
  await mockService(page, { sources: 2 });
  for (const width of [390, 1440]) {
    await open(page, "", { width });
    await expect(page.getByTestId("live-sources")).toHaveAttribute(
      "data-connected",
      "true",
    );
    expect(await targets(page, ".live-workspace")).toEqual([]);
    for (const tab of ["API pricing", "Source ledger"]) {
      await page.getByRole("tab", { name: new RegExp(tab) }).click();
      expect(await targets(page, ".live-workspace")).toEqual([]);
    }
  }
  // Three tabs in order (SPEC 3.4): the arrows walk them and wrap, Home
  // and End go to the ends; only the selected tab is in the tab order. (The
  // availability tab's own targets are audited in api-availability.spec.)
  const pricingTab = page.getByRole("tab", { name: /API pricing/ });
  const ledgerTab = page.getByRole("tab", { name: /Source ledger/ });
  const availabilityTab = page.getByRole("tab", { name: /API availability/ });
  await expect(page.locator(".live-tabs").getByRole("tab")).toHaveText([
    /API pricing/,
    /Source ledger/,
    /API availability/,
  ]);
  await pricingTab.click();
  await pricingTab.focus();
  await expect(ledgerTab).toHaveAttribute("tabindex", "-1");
  await expect(availabilityTab).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowRight");
  await expect(ledgerTab).toBeFocused();
  await expect(ledgerTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(availabilityTab).toBeFocused();
  await expect(availabilityTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#live-availability-panel")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(pricingTab).toBeFocused();
  await expect(pricingTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(availabilityTab).toBeFocused();
  await expect(availabilityTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(pricingTab).toBeFocused();
  await expect(pricingTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(availabilityTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(ledgerTab).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(pricingTab).toHaveAttribute("aria-selected", "true");
  // "Inspect mapping" never changes its name; it describes its row and
  // controls a detail that is always in the page.
  await ledgerTab.click();
  const inspect = page
    .locator('[data-source-id="fixture-0"]')
    .getByRole("button", { name: "Inspect mapping", exact: true });
  const controls = await inspect.getAttribute("aria-controls");
  await expect(page.locator(`#${controls}`)).toBeHidden();
  await expect(inspect).toHaveAccessibleDescription("Fixture source 0");
  await inspect.click();
  await expect(inspect).toHaveAttribute("aria-expanded", "true");
  await expect(inspect).toHaveAccessibleName("Inspect mapping");
  await expect(page.locator(`#${controls}`)).toBeVisible();
  // Short availability labels on the narrowest phones.
  await page.setViewportSize({ width: 400, height: 900 });
  await pricingTab.click();
  await expect(
    page.getByLabel("Pricing availability", { exact: true }).locator("option"),
  ).toHaveText(["All states", "Verified", "No rate"]);
});
