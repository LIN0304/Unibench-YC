import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openAtlas(page: Page, query = "?view=explore") {
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await page.goto(`/${query}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return runtimeErrors;
}

async function chooseView(page: Page, name: string) {
  if ((page.viewportSize()?.width || 1440) <= 1100) {
    const toggle = page.getByRole("button", { name: "Toggle navigation", exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("navigation", { name: "Mobile workspaces", exact: true })
      .getByRole("button", { name, exact: true }).click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  } else {
    await page.getByRole("navigation", { name: "Workspace navigation", exact: true })
      .getByRole("button", { name, exact: true }).click();
  }
}

async function searchCatalog(page: Page, query: string) {
  await page
    .getByRole("textbox", { name: "Search benchmark catalog" })
    .fill(query);
}

test("loads all recovered records with local assets and no browser errors", async ({
  page,
}) => {
  const remoteRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      /^https?:$/.test(url.protocol) &&
      !["127.0.0.1", "localhost"].includes(url.hostname)
    )
      remoteRequests.push(request.url());
  });
  const errors = await openAtlas(page, "?view=explore&map=network");
  await expect(page.locator(".map-node")).toHaveCount(527);
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(12);
  await expect(page.locator(".table-footer")).toContainText("527");
  await expect(page.locator(".stat-value")).toHaveCount(5);
  await expect(page.getByRole("dialog")).not.toBeVisible();
  if (process.env.ATLAS_EXPECT_PRODUCTION === "1") {
    await expect(page.locator('script[src*="/@vite/client"]')).toHaveCount(0);
    await expect(page.locator('script[src^="/assets/"]')).toHaveCount(1);
  }
  expect(remoteRequests).toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({
    path: "test-results/atlas-desktop-1440.png",
    fullPage: true,
    animations: "disabled",
  });
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`keeps the page within the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await openAtlas(page);
    const measurements = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      map: document.querySelector(".ontology-map")?.getBoundingClientRect()
        .width,
      overflow: [...document.querySelectorAll("body *")]
        .map((element) => {
          const rect = element.getBoundingClientRect();
          let clipped = false;
          let parent = element.parentElement;
          while (parent && parent !== document.body) {
            if (
              ["auto", "scroll", "hidden", "clip"].includes(
                getComputedStyle(parent).overflowX,
              )
            )
              clipped = true;
            parent = parent.parentElement;
          }
          return {
            node: `${element.tagName}.${element.getAttribute("class") || ""}`,
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            clipped,
          };
        })
        .filter(
          (item) =>
            item.right > innerWidth + 2 && item.width > 50 && !item.clipped,
        )
        .slice(0, 15),
    }));
    expect(
      measurements.document,
      JSON.stringify(measurements.overflow),
    ).toBeLessThanOrEqual(measurements.viewport + 1);
    expect(measurements.body).toBeLessThanOrEqual(measurements.viewport + 1);
    expect(measurements.map).toBeGreaterThan(150);
    await expect(
      page.getByRole("textbox", { name: "Search benchmark catalog" }),
    ).toBeVisible();
    if (width === 375 || width === 1920)
      await page.screenshot({
        path: `test-results/atlas-${width}.png`,
        fullPage: true,
        animations: "disabled",
      });
  });
}

test("keyboard search opens the exact record and persists its watchlist state", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await page.keyboard.press("/");
  await expect(
    page.getByRole("textbox", { name: "Search benchmark catalog" }),
  ).toBeFocused();
  await page.keyboard.type("Terminal-Bench 4.0");
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(4);
  await page
    .locator(".benchmark-table")
    .getByRole("button", { name: "Terminal-Bench 4.0", exact: true })
    .click();
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await page
    .getByRole("button", { name: "Save to watchlist", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove from watchlist", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await expect(
    page.getByRole("button", { name: "Remove from watchlist", exact: true }),
  ).toBeVisible();
  await page
    .locator(".sidebar .nav-item")
    .filter({ hasText: "Watchlist" })
    .click();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".benchmark-table")).toContainText(
    "Terminal-Bench 4.0",
  );
  expect(errors).toEqual([]);
});

test("empty treemap results recover after clearing the query", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await page.getByRole("button", { name: "Treemap", exact: true }).click();
  await expect(page.locator(".treemap-group").first()).toBeVisible();
  await searchCatalog(page, "unibench-no-such-benchmark-987654321");
  await expect(
    page.getByRole("heading", { name: "No matching benchmarks", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(0);
  await expect(page.locator(".treemap-group")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(12);
  await expect(page.locator(".treemap-group").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("ontology drilldown reaches front-end benchmark records", async ({
  page,
}) => {
  await openAtlas(page);
  await chooseView(page, "Ontology");
  await expect(page.locator(".ontology-domain")).toHaveCount(14);
  await expect(page.locator(".ontology-children button")).toHaveCount(122);
  await page
    .locator(".ontology-children button")
    .filter({ hasText: "Front end & web apps" })
    .click();
  await expect(page).toHaveURL(/leaf=coding.frontend/);
  await expect(page.locator(".breadcrumb")).toContainText(
    "Front end & web apps",
  );
  await expect(page.locator(".benchmark-table tbody tr").first()).toBeVisible();
  await expect(page.locator(".context-strip")).not.toContainText("0 records");
});

test("comparison keeps record identity and exposes source-backed report counts", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await searchCatalog(page, "Terminal-Bench 4.0");
  await page
    .getByRole("checkbox", { name: "Compare Terminal-Bench 4.0", exact: true })
    .check();
  await searchCatalog(page, "SWE-bench Pro — Public");
  await page
    .getByRole("checkbox", {
      name: "Compare SWE-bench Pro — Public",
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Compare selected", exact: true })
    .click();
  await expect(
    page.locator(".comparison-membership-table thead th"),
  ).toHaveCount(3);
  await expect(page.locator(".comparison-membership-table")).toContainText(
    "Terminal-Bench 4.0",
  );
  await expect(page.locator(".comparison-membership-table")).toContainText(
    "SWE-bench Pro — Public",
  );
  await expect(page.locator(".comparison-view .data-notice")).toContainText(
    "Numeric model scores were not included",
  );
  await expect(page.locator(".mention-chart-row")).toHaveCount(2);
  await page
    .getByRole("checkbox", { name: "All domains", exact: true })
    .check();
  await expect(
    page.locator(
      ".comparison-membership-table tbody tr:not(.comparison-metadata-row)",
    ),
  ).toHaveCount(14);
  await page.screenshot({
    path: "test-results/atlas-comparison.png",
    fullPage: true,
    animations: "disabled",
  });
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export comparison", exact: true })
    .click();
  const download = await downloadPromise;
  const content = await readFile((await download.path())!, "utf8");
  expect(content).toContain('"inferred_membership"');
  expect(content).toContain('"report_mentions"');
  expect(content).toContain('"Terminal-Bench 4.0"');
  expect(content.split("\r\n")).toHaveLength(29);
  await page
    .getByRole("button", {
      name: "Remove SWE-bench Pro — Public from comparison",
      exact: true,
    })
    .click();
  await expect(
    page.locator(".comparison-membership-table thead th"),
  ).toHaveCount(2);
  await page.reload();
  await expect(
    page.locator(".comparison-membership-table thead th"),
  ).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("report comparison switches encodings, limits four reports, and drills into records", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await chooseView(page, "Report coverage");
  await expect(page.locator(".release-option")).toHaveCount(15);
  await expect(
    page.locator('.release-option[aria-pressed="true"]'),
  ).toHaveCount(3);
  await expect(page.locator(".release-bar-row")).toHaveCount(15);
  await page
    .locator(".release-selector")
    .getByRole("button", { name: "Muse Spark 1.3", exact: true })
    .click();
  await expect(
    page.locator('.release-option[aria-pressed="true"]'),
  ).toHaveCount(4);
  await expect(page.locator(".release-option:disabled")).toHaveCount(11);
  await page.screenshot({
    path: "test-results/atlas-report-coverage.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Matrix", exact: true }).click();
  await expect(page.locator(".release-matrix tbody tr")).toHaveCount(15);
  await expect(page.locator(".release-matrix thead th")).toHaveCount(5);
  await expect(page.locator(".release-view .data-notice")).toContainText(
    "Zero means no captured mention",
  );
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export chart data", exact: true })
    .click();
  const download = await downloadPromise;
  const content = await readFile((await download.path())!, "utf8");
  expect(content.split("\r\n")).toHaveLength(61);
  expect(content).toContain(
    '"Captured benchmark mentions, not model performance"',
  );
  await page
    .getByRole("button", {
      name: /^GPT-6 Astra, Software engineering: \d+ captured records\. Explore these records\.$/,
    })
    .click();
  await expect(page).toHaveURL(/release=GPT-6\+Astra/);
  await expect(page).toHaveURL(/domain=coding/);
  await expect(page.locator(".benchmark-table tbody tr").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("report comparison has an explicit empty selection and recovers", async ({
  page,
}) => {
  await openAtlas(page, "?view=releases");
  for (const name of [
    "GPT-6 Astra",
    "Claude Fable 5.1 / Mythos 5.1",
    "Kimi K3",
  ]) {
    await page
      .locator(".release-selector")
      .getByRole("button", { name, exact: true })
      .click();
  }
  await expect(
    page.getByText("Select a report to begin.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export chart data", exact: true }),
  ).toBeDisabled();
  await page
    .locator(".release-selector")
    .getByRole("button", { name: "GPT-6 Astra", exact: true })
    .click();
  await expect(page.locator(".release-bar-row")).toHaveCount(15);
});

test("filtered JSON export retains source data and reports the correct scope", async ({
  page,
}) => {
  await openAtlas(page);
  await searchCatalog(page, "B0125");
  await page.getByRole("button", { name: "Export data", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("1 matching records");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Structured JSON/ }).click();
  const download = await downloadPromise;
  const content = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(content.count).toBe(1);
  expect(content.benchmarks[0].name).toBe("Terminal-Bench 4.0");
  expect(content.benchmarks[0].canonical_url).toMatch(/^https:\/\//);
  expect(content.benchmarks[0].classification.confidence).toBe("inferred");
  expect(content.scoreNotice).toContain("No numeric model scores");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("dialogs support Escape, return focus, and keyboard help", async ({
  page,
}) => {
  await openAtlas(page);
  const trigger = page.getByRole("button", {
    name: "Export data",
    exact: true,
  });
  await trigger.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toContainText("Export your research");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(
    "A field guide to the atlas",
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("dark theme persists and reduced motion stops nonessential animation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("unibench-theme-v2"))
      localStorage.setItem("unibench-theme-v2", "light");
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAtlas(page, "?view=explore&map=network");
  await page
    .getByRole("button", { name: "Switch to dark theme", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light theme", exact: true }),
  ).toBeVisible();
  const durations = await page
    .locator(".map-node")
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        transition: style.transitionDuration,
        animation: style.animationDuration,
      };
    });
  expect(parseFloat(durations.transition)).toBeLessThanOrEqual(0.01);
  expect(parseFloat(durations.animation)).toBeLessThanOrEqual(0.01);
  await page.screenshot({
    path: "test-results/atlas-dark.png",
    fullPage: true,
    animations: "disabled",
  });
});

test("source and evidence views preserve catalog provenance", async ({
  page,
}) => {
  await openAtlas(page);
  await chooseView(page, "Sources");
  await expect(page.locator(".source-card")).toHaveCount(27);
  const links = await page.locator(".source-card a").evaluateAll((nodes) =>
    nodes.map((node) => ({
      href: (node as HTMLAnchorElement).href,
      rel: (node as HTMLAnchorElement).rel,
    })),
  );
  expect(
    links.every(
      (link) =>
        /^https?:\/\//.test(link.href) && link.rel.includes("noreferrer"),
    ),
  ).toBe(true);
  await chooseView(page, "Evidence");
  await expect(page.locator(".evidence-workspace")).toContainText(
    "not a count of independent benchmark families",
  );
  await expect(page.locator(".evidence-workspace")).toContainText(
    "The original catalog contained no numeric model scores",
  );
  await expect(page.locator(".evidence-workspace")).toContainText(
    "separate collection of primary publisher reports",
  );
  await expect(page.locator(".limitation").first()).toBeVisible();
  const limitationSummaries = await page.locator(".limitation summary").allTextContents();
  expect(limitationSummaries.join(" ")).toContain("Claude Fable/Mythos 5.1");
  expect(limitationSummaries.join(" ")).toContain("Gemini 3.8");
  await page.locator(".limitation summary").first().click();
  await expect(page.locator(".limitation").first()).toHaveAttribute("open", "");
});

test("evidence and source filters retain exact catalog counts through pagination and sorting", async ({
  page,
}) => {
  await openAtlas(page);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Evidence status", exact: true })
    .selectOption("report-only");
  await expect(page.locator(".table-footer")).toContainText("66");
  await expect(
    page.locator(".benchmark-table .evidence-badge").first(),
  ).toHaveText("Report only");
  await expect(page.locator(".benchmark-table .evidence-badge")).toHaveCount(
    12,
  );
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Filter by source", exact: true })
    .selectOption("Arena");
  await expect(page.locator(".table-footer")).toContainText("20");
  const firstId = await page
    .locator(".benchmark-table tbody tr")
    .first()
    .getAttribute("data-record-id");
  await page
    .getByRole("button", { name: "Next catalog page", exact: true })
    .click();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(8);
  await expect(
    page.locator(".benchmark-table tbody tr").first(),
  ).not.toHaveAttribute("data-record-id", firstId!);
  await page
    .getByRole("button", { name: "Previous catalog page", exact: true })
    .click();
  await expect(
    page.locator(".benchmark-table tbody tr").first(),
  ).toHaveAttribute("data-record-id", firstId!);
  await page.getByRole("button", { name: /^Sort by benchmark/ }).click();
  await expect(
    page.getByRole("button", {
      name: "Sort by benchmark, ascending",
      exact: true,
    }),
  ).toBeVisible();
  const names = await page
    .locator(".benchmark-table .benchmark-name")
    .allTextContents();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
});

test("all secondary views and a two-record comparison fit a mobile screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const errors = await openAtlas(page);
  await searchCatalog(page, "B0125");
  await page
    .getByRole("checkbox", { name: "Compare Terminal-Bench 4.0", exact: true })
    .check();
  await searchCatalog(page, "B0007");
  await page
    .getByRole("checkbox", {
      name: "Compare SWE-bench Pro — Public",
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Compare selected", exact: true })
    .click();
  await expect(page.locator(".comparison-membership-table")).toBeVisible();
  for (const label of [
    "Comparison",
    "Ontology",
    "Report coverage",
    "Sources",
    "Evidence",
  ]) {
    if (label !== "Comparison") await chooseView(page, label);
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(
      width,
      `${label} should keep overflow inside its own scrollable regions`,
    ).toBeLessThanOrEqual(376);
  }
  expect(errors).toEqual([]);
});

test("mobile navigation drawer exposes a vertical capability list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openAtlas(page);
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Workspace menu" }),
  ).toBeVisible();
  const boxes = await page
    .locator(".sidebar .domain-nav")
    .evaluateAll((nodes) =>
      nodes.slice(0, 3).map((node) => {
        const box = node.getBoundingClientRect();
        return { x: box.x, y: box.y, right: box.right };
      }),
    );
  expect(boxes).toHaveLength(3);
  expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
  expect(Math.abs(boxes[1].x - boxes[0].x)).toBeLessThan(2);
  expect(boxes[2].right).toBeLessThanOrEqual(375);
  await page
    .locator(".sidebar .domain-nav")
    .filter({ hasText: /^Coding/ })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Workspace menu" }),
  ).not.toBeVisible();
  await expect(page).toHaveURL(/domain=coding/);
});

test("report drilldown preserves the exact filtered cohort and empty cells stay empty", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await page
    .locator(".sidebar .domain-nav")
    .filter({ hasText: /^Coding/ })
    .click();
  await chooseView(page, "Report coverage");
  const bar = page.getByRole("button", {
    name: /^GPT-6 Astra, Agentic execution: \d+ captured records\. Explore these records\.$/,
  });
  const label = await bar.getAttribute("aria-label");
  const count = Number(label!.match(/: (\d+) captured records/)![1]);
  expect(count).toBeGreaterThan(0);
  await bar.click();
  await expect(page.locator(".table-footer strong")).toHaveText(String(count));
  await expect(page.locator(".active-filters")).toContainText(
    `Scoped cohort (${count})`,
  );
  await expect(page).toHaveURL(/cohort=/);
  await page.reload();
  await expect(page.locator(".table-footer strong")).toHaveText(String(count));
  await chooseView(page, "Report coverage");
  await page
    .getByRole("button", {
      name: "GPT-6 Astra, Robotics & embodiment: 0 captured records. Explore these records.",
      exact: true,
    })
    .click();
  await expect(page.locator(".table-footer strong")).toHaveText("0");
  await expect(
    page.getByRole("heading", { name: "No matching benchmarks", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".active-filters")).toContainText(
    "Scoped cohort (0)",
  );
  await page.reload();
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("closed inspector remains closed on reload", async ({ page }) => {
  await openAtlas(page);
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await expect(
    page.getByRole("complementary", {
      name: "Benchmark inspector",
      exact: true,
    }),
  ).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Capability coverage", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("complementary", {
      name: "Benchmark inspector",
      exact: true,
    }),
  ).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Capability coverage", exact: true }),
  ).toBeVisible();
});

test("inspector explains an out-of-filter record and can reveal it in the catalog", async ({
  page,
}) => {
  await openAtlas(page, "?view=explore&selected=B0125");
  await searchCatalog(page, "B0007");
  await expect(page.locator(".inspector-scope-note")).toContainText(
    "This record is outside the current filters.",
  );
  await expect(page.locator(".inspector-title")).toHaveText(
    "Terminal-Bench 4.0",
  );
  await page
    .getByRole("button", { name: "Show in catalog", exact: true })
    .click();
  await expect(page.locator(".inspector-scope-note")).not.toBeVisible();
  await expect(
    page.locator('.benchmark-table tr[data-record-id="B0125"]'),
  ).toBeVisible();
});

test("constellation keyboard navigation uses one tab stop and explicit activation", async ({
  page,
}) => {
  const errors = await openAtlas(page, "?view=explore&map=network");
  const selectedName = await page.locator(".inspector-title").textContent();
  await expect(page.locator('.map-node[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('.map-node[tabindex="-1"]')).toHaveCount(526);
  await page.locator('.map-node[tabindex="0"]').focus();
  await page.keyboard.press("Home");
  const firstName = await page
    .locator('.map-node[tabindex="0"]')
    .getAttribute("aria-label");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.map-node[tabindex="0"]')).toBeFocused();
  await expect(page.locator(".inspector-title")).toHaveText(selectedName!);
  await page.keyboard.press("End");
  const lastName = await page
    .locator('.map-node[tabindex="0"]')
    .getAttribute("aria-label");
  expect(lastName).not.toBe(firstName);
  await expect(page.locator(".inspector-title")).toHaveText(selectedName!);
  await page.keyboard.press("Enter");
  await expect(page.locator(".inspector-title")).toHaveText(
    lastName!.replace(/^Inspect /, ""),
  );
  await expect(page.locator('.map-node[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('.map-node[aria-pressed="true"]')).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(page.locator('.map-node[tabindex="0"]')).not.toBeFocused();
  expect(errors).toEqual([]);
});

test("treemap keyboard navigation reaches unresolved records without inventing a domain", async ({
  page,
}) => {
  const errors = await openAtlas(page);
  await page.getByRole("button", { name: "Treemap", exact: true }).click();
  await expect(page.locator('.treemap-group[tabindex="0"]')).toHaveCount(1);
  await page.locator('.treemap-group[tabindex="0"]').focus();
  await page.keyboard.press("End");
  await expect(page.locator('.treemap-group[tabindex="0"]')).toHaveAttribute(
    "aria-label",
    /^Explore Unresolved identity: 5 primary records/,
  );
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/domain=unresolved/);
  await expect(page.locator(".benchmark-table tbody tr")).toHaveCount(5);
  await expect(page.locator(".table-footer strong")).toHaveText("5");
  await expect(page.locator('.treemap-group[tabindex="0"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
