import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { readFileSync } from "node:fs";

const research = JSON.parse(
  readFileSync("data/reviews/research-seeds.json", "utf8"),
).records as Array<{
  id: string;
  name: string;
  category: string;
  entity_kind: string;
  version_scope: string | null;
}>;
const reviews = JSON.parse(
  readFileSync("data/reviews/epoch-reviews.json", "utf8"),
);
const primary = JSON.parse(
  readFileSync("data/reviews/research-sources.json", "utf8"),
).sources;
const failures = new WeakMap<Page, string[]>();
const interactions = new WeakMap<Page, unknown[]>();

async function before(control: Locator, page: Page) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await control.click({ trial: true });
  const shape = await control.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return {
      label: element.getAttribute("aria-label") || element.textContent?.trim(),
      x: r.x,
      y: r.y,
      right: r.right,
      bottom: r.bottom,
      width: innerWidth,
      height: innerHeight,
      uncovered: hit === element || element.contains(hit),
      textContained:
        !element.classList.contains("rv-record") ||
        Array.from(element.children).every((child) => {
          const box = child.getBoundingClientRect();
          return (
            box.top >= r.top - 1 &&
            box.bottom <= r.bottom + 1 &&
            box.left >= r.left - 1 &&
            box.right <= r.right + 1
          );
        }),
    };
  });
  expect(shape.uncovered, `pre-action control is covered: ${shape.label}`).toBe(
    true,
  );
  expect(
    shape.textContained,
    `record text overflows its control: ${shape.label}`,
  ).toBe(true);
  expect(shape.x).toBeGreaterThanOrEqual(-1);
  expect(shape.y).toBeGreaterThanOrEqual(-1);
  expect(shape.right).toBeLessThanOrEqual(shape.width + 1);
  expect(shape.bottom).toBeLessThanOrEqual(shape.height + 1);
  interactions.get(page)?.push(shape);
}
async function click(control: Locator, page: Page) {
  await before(control, page);
  await control.click();
}
async function choose(control: Locator, value: string, page: Page) {
  await before(control, page);
  await control.selectOption(value);
}
async function boot(page: Page, query = "review=weirdml-v2") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/dashboard?view=reviews&${query}`);
  await expect(
    page.getByRole("heading", { name: "Trust has a version." }),
  ).toBeVisible();
}
async function exportJson(page: Page, control: Locator) {
  await before(control, page);
  const pending = page.waitForEvent("download");
  await control.click();
  const download = await pending;
  const path = await download.path();
  return {
    name: download.suggestedFilename(),
    data: JSON.parse(readFileSync(path!, "utf8")),
  };
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  failures.set(page, errors);
  interactions.set(page, []);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }, info) => {
  await info.attach("pre-action-control-checks", {
    body: JSON.stringify(interactions.get(page), null, 2),
    contentType: "application/json",
  });
  expect(failures.get(page)).toEqual([]);
  if (info.status === info.expectedStatus)
    await info.attach("review-after", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
});

test("all 190 original research records are browsable with their exact identity and export scope", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await boot(page);
  const seen: string[] = [];
  for (let offset = 0; offset < research.length; offset += 16) {
    const batch = research.slice(offset, offset + 16);
    await expect(page.locator(".rv-record")).toHaveCount(batch.length);
    for (const record of batch) {
      const row = page.locator(`.rv-record[data-research-id="${record.id}"]`);
      await click(row, page);
      seen.push(record.id);
      const inspector = page.getByTestId("research-inspector");
      await expect(inspector).toHaveAttribute("data-research-id", record.id);
      await expect(inspector.locator("h3").first()).toHaveText(record.name);
      const applicable = reviews.researchMappings.filter(
        (mapping: any) =>
          mapping.researchRecordId === record.id && mapping.appliesToRecord,
      );
      await expect(
        inspector.locator('[data-applicability="applicable"]'),
      ).toHaveCount(applicable.length);
    }
    if (offset + 16 < research.length)
      await click(
        page.getByRole("button", { name: "Next research records" }),
        page,
      );
  }
  expect(seen).toEqual(research.map((record) => record.id));
  await expect(
    page.getByRole("button", { name: "Next research records" }),
  ).toBeDisabled();
  await click(
    page.getByRole("button", { name: "Previous research records" }),
    page,
  );
  await expect(page.locator(".rv-record").first()).toHaveAttribute(
    "data-research-id",
    research[160].id,
  );
  const exported = await exportJson(
    page,
    page.getByRole("button", { name: "Export selected research record" }),
  );
  expect(exported.data.researchRecord.id).toBe(research.at(-1)!.id);
  expect(exported.data.boundary).toContain("No benchmark scores imported");
});

test("every filter option has a real subset and search, empty state, reset, URL restore and keyboard navigation work", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await boot(page);
  for (const [name, field] of [
    ["Research category", "category"],
    ["Research entity kind", "entity_kind"],
  ] as const) {
    const select = page.getByRole("combobox", { name });
    for (const value of [
      ...new Set(research.map((record) => record[field])),
    ].sort()) {
      await choose(select, value, page);
      await expect(page.locator(".rv-browser-head")).toContainText(
        `${research.filter((record) => record[field] === value).length} / ${research.length}`,
      );
      const ids = await page
        .locator(".rv-record")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-research-id")),
        );
      expect(
        ids.every(
          (id) =>
            research.find((record) => record.id === id)?.[field] === value,
        ),
      ).toBe(true);
    }
    await click(
      page.getByRole("button", { name: "Clear filters", exact: true }),
      page,
    );
  }
  for (const value of [
    "verified",
    "flawed",
    "not-enough-information",
    "related-review",
    "unreviewed",
  ]) {
    await choose(
      page.getByRole("combobox", { name: "Review applicability" }),
      value,
      page,
    );
    const expected = research.filter((record) => {
      const mapping = reviews.researchMappings.filter(
        (item: any) => item.researchRecordId === record.id,
      );
      const applicable = mapping.filter((item: any) => item.appliesToRecord);
      return value === "related-review"
        ? !applicable.length && mapping.length > 0
        : value === "unreviewed"
          ? !mapping.length
          : applicable.some(
              (item: any) =>
                reviews.reviews.find((r: any) => r.id === item.reviewId)
                  ?.verdict === value,
            );
    });
    await expect(page.locator(".rv-browser-head")).toContainText(
      `${expected.length} / ${research.length}`,
    );
  }
  await click(
    page.getByRole("button", { name: "Clear filters", exact: true }),
    page,
  );
  const search = page.getByRole("textbox", { name: "Search research records" });
  await before(search, page);
  await search.fill("nonexistent benchmark zzz");
  await expect(
    page.getByRole("heading", { name: "No records match these filters." }),
  ).toBeVisible();
  await click(
    page.getByRole("button", { name: "Reset research filters" }),
    page,
  );
  await before(search, page);
  await search.fill("weirdml");
  await expect(page.locator(".rv-record")).toHaveCount(2);
  await page.reload();
  await expect(search).toHaveValue("weirdml");
  await expect(page.locator(".rv-record")).toHaveCount(2);
  await before(
    page.getByRole("tab", { name: "Review scope", exact: true }),
    page,
  );
  await page.getByRole("tab", { name: "Review scope", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "Identity & sources" }),
  ).toBeFocused();
  await expect(
    page.getByRole("tab", { name: "Identity & sources" }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(
    page.getByRole("tab", { name: "Local review plan" }),
  ).toBeFocused();
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("tab", { name: "Review scope", exact: true }),
  ).toBeFocused();
});

test("WeirdML version reviews remain attributed, source proof is retained and native history restores selection", async ({
  page,
}) => {
  await boot(page);
  const inspector = page.getByTestId("research-inspector");
  await expect(
    inspector.locator('[data-applicability="applicable"]'),
  ).toHaveCount(1);
  await click(
    inspector.getByText("Inspect retained source proof", { exact: true }),
    page,
  );
  await expect(inspector.locator(".rv-capture")).toContainText(/[a-f0-9]{64}/);
  await before(
    inspector.getByRole("link", { name: "Read the review", exact: true }),
    page,
  );
  await expect(
    inspector.getByRole("link", { name: "Read the review", exact: true }),
  ).toHaveAttribute("href", /epoch.ai/);
  await click(
    page.locator(".rv-featured").getByRole("button", { name: "WeirdML v3" }),
    page,
  );
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await expect(
    inspector.locator('[data-applicability="applicable"]'),
  ).toHaveCount(0);
  await expect(
    inspector.locator('[data-applicability="related"]'),
  ).toContainText("not inherited");
  const exported = await exportJson(
    page,
    page.getByRole("button", { name: "Export selected research record" }),
  );
  expect(exported.data.applicableReviews).toEqual([]);
  expect(exported.data.relatedReviews).toHaveLength(1);
  await page.goBack();
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v2");
  await page.goForward();
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await page.reload();
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await click(
    page
      .locator(".rv-featured")
      .getByRole("button", { name: "CUA-Bench", exact: true }),
    page,
  );
  await expect(inspector.locator(".rv-proof")).toHaveCount(0);
  await expect(inspector).toContainText("explicit evidence gap");
  await click(page.getByText("What these labels mean", { exact: true }), page);
  await expect(page.locator(".rv-method")).toContainText(
    reviews.methodology.summary,
  );
});

test("three fresh primary captures link exact monitoring sources and keep acquisition separate from score import", async ({
  page,
}) => {
  await boot(page);
  for (const source of primary) {
    await click(
      page.locator(".rv-featured").getByRole("button", {
        name: research.find((record) => record.id === source.researchRecordId)!
          .name,
        exact: true,
      }),
      page,
    );
    await click(page.getByRole("tab", { name: "Identity & sources" }), page);
    const capture = page.locator(".rv-primary-capture");
    await expect(capture).toContainText(source.notes);
    await expect(capture).toContainText(source.checkedAt.slice(0, 10));
    await click(
      capture.getByText("Inspect primary capture proof", { exact: true }),
      page,
    );
    await expect(capture).toContainText(source.evidence.sha256);
    await expect(
      capture.getByRole("link", { name: "Captured primary source" }),
    ).toHaveAttribute("href", source.url);
    await before(
      capture.getByRole("link", { name: "Fetch / monitor this fixed source" }),
      page,
    );
    await expect(
      capture.getByRole("link", { name: "Fetch / monitor this fixed source" }),
    ).toHaveAttribute("href", /liveSource=/);
    await click(
      page.getByText("Inspect original research record", { exact: true }),
      page,
    );
    await expect(page.locator(".rv-original-record pre")).toContainText(
      source.researchRecordId,
    );
    await expect(page.locator(".rv-status-ledger")).toContainText(
      "No scores imported",
    );
  }
});

for (const query of [
  "catalog=B0003",
  "catalog=B0451",
  "catalog=B999999",
  "review=unknown-record",
]) {
  test(`unmapped or invalid identity stays explicit: ${query}`, async ({
    page,
  }) => {
    await boot(page, query);
    await expect(page.getByTestId("research-inspector")).toHaveCount(0);
    await expect(
      page.locator(
        '.rv-record[aria-pressed="true"], .rv-featured button[aria-pressed="true"]',
      ),
    ).toHaveCount(0);
    await expect(page.getByTestId("catalog-review-context")).toContainText(
      "No exact research record is selected.",
    );
    await expect(
      page
        .getByTestId("catalog-review-context")
        .locator('[data-applicability="applicable"]'),
    ).toHaveCount(0);
    if (query === "catalog=B0451")
      await expect(
        page
          .getByTestId("catalog-review-context")
          .locator('[data-applicability="related"]'),
      ).toHaveCount(1);
    await click(
      page.locator(".rv-featured").getByRole("button", { name: "WeirdML v3" }),
      page,
    );
    await expect(page.getByTestId("research-inspector")).toHaveAttribute(
      "data-research-id",
      "weirdml-v3",
    );
  });
}

test("mobile research selection reveals and focuses the selected evidence", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await boot(page);
  const inspector = page.getByTestId("research-inspector");
  await click(
    page.locator(".rv-featured").getByRole("button", { name: "WeirdML v3" }),
    page,
  );
  await expect(inspector).toHaveAttribute("data-research-id", "weirdml-v3");
  await expect(inspector).toBeFocused();
  await expect(page.locator("#rv-record-title")).toBeInViewport();
  const heading = await page.locator("#rv-record-title").boundingBox();
  expect(heading!.y).toBeGreaterThanOrEqual(62);
  expect(heading!.y + heading!.height).toBeLessThan(900);
  await expect(inspector.locator('[data-applicability="related"]')).toContainText(
    "WeirdML v2",
  );
});

test("local advice proposes only eligible constraints and exports an honest no-execution record", async ({
  page,
}) => {
  await boot(page);
  await click(page.getByRole("tab", { name: "Local review plan" }), page);
  const submit = page.getByRole("button", {
    name: "Check local review plan",
    exact: true,
  });
  await click(submit, page);
  const result = page.getByTestId("review-plan-result");
  await expect(result).toContainText("Local evidence review is eligible.");
  await expect(result).toContainText("requires no external calls");
  await click(
    result.getByText("Inspect the full decision record", { exact: true }),
    page,
  );
  const exported = await exportJson(
    page,
    result.getByRole("button", { name: "Export proposal + constraints" }),
  );
  expect(exported.data.decision.authorityGranted).toBe(false);
  expect(exported.data.decision.executionPerformed).toBe(false);
  expect(exported.data.decision.proposal.confidence).toBeNull();
  expect(exported.data.request.task.evidenceIds).toEqual(["weirdml-v2"]);
  await choose(page.getByLabel("Evidence required"), "2", page);
  await click(submit, page);
  await expect(result).toContainText("requires more evidence");
  await choose(page.getByLabel("Evidence required"), "1", page);
  await click(
    page.getByRole("checkbox", { name: "Include the local review option" }),
    page,
  );
  await click(submit, page);
  await expect(result).toContainText("Include the local review option");
  await click(
    page.getByRole("checkbox", { name: "Include the local review option" }),
    page,
  );
  for (const privacy of ["internal", "confidential", "public"]) {
    await choose(page.getByLabel("Data classification"), privacy, page);
    await click(submit, page);
    await expect(result).toContainText("Local evidence review is eligible.");
  }
  const goal = page.getByRole("textbox", { name: "Review objective" });
  await before(goal, page);
  await goal.fill("");
  await expect(submit).toBeDisabled();
  await goal.fill("Inspect this exact version");
  await page.route("**/api/advisory/propose", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Temporarily unavailable" }),
    }),
  );
  await click(submit, page);
  await expect(page.getByRole("alert")).toContainText(
    "Your inputs are preserved",
  );
  await expect(goal).toHaveValue("Inspect this exact version");
});

test("structured inspection compares the exact version without inventing semantic certification", async ({
  page,
}) => {
  await boot(page);
  await click(page.getByRole("tab", { name: "Local review plan" }), page);
  const submit = page.getByRole("button", {
    name: "Inspect exact record",
    exact: true,
  });
  await click(submit, page);
  const result = page.getByTestId("record-check-result");
  await expect(result).toContainText("The recorded field agrees.");
  await click(
    result.getByText("Inspect the exact check record", { exact: true }),
    page,
  );
  await expect(result.locator("pre")).toContainText('"externalCallsMade": 0');
  const expected = page.getByRole("textbox", {
    name: "Expected version / scope",
  });
  await before(expected, page);
  await expected.fill("3");
  await click(submit, page);
  await expect(result).toContainText("The recorded field differs.");
  await choose(page.getByLabel("Check type"), "document_kind", page);
  await click(submit, page);
  await expect(result).toContainText(
    /Recorded source role:|recorded metadata is insufficient/,
  );
  await choose(page.getByLabel("Check type"), "claim_support", page);
  await before(expected, page);
  await expected.fill("");
  await expect(submit).toBeDisabled();
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`review controls remain reachable and readable at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await boot(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    for (const control of [
      page.getByRole("textbox", { name: "Search research records" }),
      page.getByRole("combobox", { name: "Review applicability" }),
      page.getByRole("button", { name: "Export selected research record" }),
    ])
      await before(control, page);
    for (const row of await page.locator(".rv-record").all())
      await before(row, page);
    for (const tab of [
      "Review scope",
      "Identity & sources",
      "Local review plan",
    ]) {
      await click(page.getByRole("tab", { name: tab, exact: true }), page);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    }
    await before(
      page.getByRole("button", {
        name: "Check local review plan",
        exact: true,
      }),
      page,
    );
    const primaryButton = page.getByRole("button", {
      name: "Check local review plan",
      exact: true,
    });
    await primaryButton.hover();
    const contrast = await primaryButton.evaluate((element) => {
      const style = getComputedStyle(element);
      const luminance = (color: string) => {
        const rgb = (color.match(/[0-9.]+/g) || [])
          .slice(0, 3)
          .map(Number)
          .map((value) => {
            const c = value / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
        return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      };
      const a = luminance(style.color),
        b = luminance(style.backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(
      contrast,
      "primary action hover text contrast",
    ).toBeGreaterThanOrEqual(4.5);
    await info.attach(`review-${width}`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  });
}

test("editing a pending record check aborts the old request and cannot label the new input supported", async ({
  page,
}) => {
  await boot(page);
  await click(page.getByRole("tab", { name: "Local review plan" }), page);
  let release!: () => void;
  let reached!: () => void;
  let finished!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const intercepted = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const handled = new Promise<void>((resolve) => {
    finished = resolve;
  });
  await page.route("**/api/advisory/review", async (route) => {
    const response = await route.fetch();
    reached();
    await held;
    try {
      await route.fulfill({ response });
    } finally {
      finished();
    }
  });
  await click(
    page.getByRole("button", { name: "Inspect exact record", exact: true }),
    page,
  );
  await intercepted;
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/api/advisory/review"),
  );
  const input = page.getByRole("textbox", { name: "Expected version / scope" });
  await before(input, page);
  await input.fill("a different version");
  await failed;
  release();
  await handled;
  await expect(page.getByTestId("record-check-result")).toHaveCount(0);
  await expect(input).toHaveValue("a different version");
  await expect(
    page.getByRole("button", { name: "Inspect exact record", exact: true }),
  ).toBeEnabled();
});

test("discovery references keep their source role and are never labeled primary evidence", async ({
  page,
}) => {
  await boot(page, "review=lifescibench-lead");
  const inspector = page.getByTestId("research-inspector");
  await expect(
    inspector.getByRole("link", { name: "Research reference", exact: true }),
  ).toHaveAttribute("href", /^https:\/\/x\.com\//);
  await expect(
    inspector.getByRole("link", { name: "Primary reference", exact: true }),
  ).toHaveCount(0);
  await expect(inspector.locator(".rv-reference-role")).toContainText(
    /Discovery|Announcement/i,
  );
});

test("the review contract opens from the published snapshot while the advisory service is offline", async ({
  page,
  context,
}) => {
  await context.route("**/api/advisory/**", (route) =>
    route.fulfill({ status: 503, body: "Local service offline" }),
  );
  await boot(page, "review=weirdml-v2");
  await page.getByRole("tab", { name: "Local review plan" }).click();
  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("link", { name: "Inspect the contract" }).click(),
  ]);
  await tab.waitForLoadState("domcontentloaded");
  const document = JSON.parse(await tab.locator("body").innerText());
  expect(document).toMatchObject({
    schemaVersion: 1,
    mode: "local-rules",
    authorityGranted: false,
    executionPerformed: false,
  });
  expect(document.routers).toContainEqual(
    expect.objectContaining({ id: "evidence-review" }),
  );
});
