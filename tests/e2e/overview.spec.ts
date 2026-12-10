import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  amberPixels,
  amberScan,
  chromeOnDataScan,
  contrastOf,
  cursorShape,
  textFloor,
  weightAudit,
} from "./helpers/audit";
import {
  fixtureMissing,
  fixtureModels,
  fixtureNumeric,
  fixtureObservations,
  fixtureSources,
} from "../score-fixture";

const astra = "openai-gpt-6-astra-2026-09-03";
const gemini = "gemini-3-8-flash-flash-cyber";
const hasNumeric = (id: string) =>
  fixtureObservations.some((o) => o.sourceId === id && o.value !== null);
/** The newest dated report with numeric results opens the Overview. */
const latest = [...fixtureSources]
  .filter((s) => s.publishedAt && hasNumeric(s.id))
  .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))[0];

const latestResults = (page: Page) =>
  page.getByRole("region", { name: "Latest results", exact: true });

async function auditReadability(page: Page, scope: string) {
  return page.evaluate((selector) => {
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        !element.closest(".sr-only") &&
        // Glyph art (the hero's banner) is aria-hidden ramp glyphs, exempt
        // from the text floor (SPEC §2.2).
        !element.closest('[data-glyph-art][aria-hidden="true"]') &&
        getComputedStyle(element).visibility !== "hidden"
      );
    };
    const nodes = [...document.querySelectorAll(`${selector} *`)];
    return {
      viewport: document.documentElement.clientWidth,
      width: document.documentElement.scrollWidth,
      smallText: nodes
        .filter(
          (e) =>
            visible(e) &&
            [...e.childNodes].some(
              (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
            ) &&
            parseFloat(getComputedStyle(e).fontSize) < 12,
        )
        .map((e) => `${e.tagName}.${e.getAttribute("class") || ""}`),
      smallControls: nodes
        .filter(
          (e) =>
            (e instanceof HTMLButtonElement ||
              e instanceof HTMLInputElement ||
              e instanceof HTMLSelectElement) &&
            visible(e) &&
            (e.textContent?.trim() || !(e instanceof HTMLButtonElement)) &&
            parseFloat(getComputedStyle(e).fontSize) < 14,
        )
        .map((e) => `${e.tagName}.${e.getAttribute("class") || ""}`),
    };
  }, scope);
}

test("overview summarises the snapshot and routes into every workspace", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard?view=dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  const totals = page.getByLabel("Collection totals", { exact: true });
  await expect(totals).toContainText("527");
  await expect(totals).toContainText(fixtureNumeric.toLocaleString("en"));
  await expect(totals).toContainText(`${fixtureMissing} missing kept explicit`);
  await expect(page.locator(".ov-feed-item")).toHaveCount(
    fixtureSources.length,
  );
  await expect(
    latestResults(page).getByLabel("Latest results report"),
  ).toHaveValue(latest.id);
  await expect(
    latestResults(page).locator('.ov-chip[aria-pressed="true"]'),
  ).toHaveCount(1);
  expect(
    await latestResults(page).locator(".ov-result:not(.is-missing)").count(),
  ).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Plan a task", exact: true }).click();
  await expect(page).toHaveURL(/view=monitor/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Mission control",
  );
  await page.goBack();
  await expect(page).toHaveURL(/view=dashboard/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  expect(errors).toEqual([]);
});

test("latest results switch evaluations and reports, then open the exact evaluation", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  const results = latestResults(page);
  await results.getByLabel("Latest results report").selectOption(astra);
  const gpqa = results.getByRole("button", {
    name: "GPQA Diamond",
    exact: true,
  });
  await gpqa.click();
  await expect(gpqa).toHaveAttribute("aria-pressed", "true");
  await expect(results.locator(".ov-result").first()).toContainText("96.0%");

  await results.getByLabel("Latest results report").selectOption(gemini);
  await expect(results).toContainText("Gemini 3.8 Flash / Flash Cyber");
  const lowerIsBetter = `gray-swan-ipi-attack-success-rate-15-${gemini}`;
  await results
    .getByLabel("All evaluations in this report")
    .selectOption(lowerIsBetter);
  // Scale words read "% · lower is better", as in every other scale head.
  await expect(results.locator(".ov-scale-label")).toHaveText(
    /lower is better/i,
  );
  const numbers = (
    await results
      .locator(".ov-result:not(.is-missing) .ov-value")
      .allTextContents()
  ).map((v) => parseFloat(v));
  expect(numbers.length).toBeGreaterThan(1);
  expect([...numbers].sort((a, b) => a - b)).toEqual(numbers);

  await results.getByRole("button", { name: /Open in Model scores/ }).click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page.getByLabel("Score source report")).toHaveValue(gemini);
  await expect(page.getByLabel("Score evaluation")).toHaveValue(lowerIsBetter);
});

test("feed, coverage, model depth and journal drill into the exact slice and back", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  await page
    .getByRole("button", { name: /^Open Kimi K3 in Model scores/ })
    .click();
  await expect(page).toHaveURL(/scoreSource=kimi-k3/);
  await expect(page.getByLabel("Score source report")).toHaveValue("kimi-k3");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");

  await page.getByRole("button", { name: /^Coding: 91 records/ }).click();
  await expect(page).toHaveURL(/view=explore/);
  await expect(page).toHaveURL(/domain=coding/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");

  const depth = page.locator(".ov-depth-item").first();
  const modelName = (await depth
    .locator(".ov-depth-name strong")
    .textContent())!;
  await depth.click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page).toHaveURL(/model=/);
  await expect(page.locator(".model-focus")).toContainText(modelName);
  await page.goBack();

  await page
    .getByRole("region", { name: "From the Journal", exact: true })
    .getByRole("link", { name: /Start here: UniBench in five minutes/ })
    .click();
  await expect(page).toHaveURL(/post=start-here/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Start here: UniBench in five minutes",
  );
});

test("the overview remembers recent evidence and a Frontier Pulse chapter", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  await expect(page.locator(".ov-resume")).toHaveCount(0);
  await page
    .getByRole("button", { name: /^Open Kimi K3 in Model scores/ })
    .click();
  await expect(page).toHaveURL(/view=models/);
  // The URL is written as the request is made; Model scores itself is on
  // screen once its code is in. Back goes back from the view.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Model intelligence",
  );
  await page.evaluate(() =>
    sessionStorage.setItem(
      "unibench.pulse.workspace.v1",
      JSON.stringify({ schema: 1, hash: "#v=4&act=compare&report=kimi-k3" }),
    ),
  );
  await page.goBack();
  const resume = page.getByRole("navigation", {
    name: "Pick up where you left off",
  });
  await expect(resume.getByRole("button", { name: "Kimi K3" })).toBeVisible();
  await expect(
    resume.getByRole("link", { name: /Continue Frontier Pulse/ }),
  ).toHaveAttribute("href", "/#v=4&act=compare&report=kimi-k3");
  await expect(resume).toContainText("Chapter 04 · Compare");
});

test("the command palette searches every workspace, report and model", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  // The top bar's trigger; the hero's prompt and the finale are tested below.
  await page
    .locator(".topbar")
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("kimi k3");
  await expect(palette.getByRole("option").first()).toContainText("Kimi K3");
  await page.keyboard.press("Enter");
  await expect(palette).not.toBeVisible();
  await expect(page).toHaveURL(/view=models/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette).toBeVisible();
  await expect(palette.getByText("Recent", { exact: true })).toBeVisible();
  await input.fill("ontology");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/view=ontology/);
});

test("the report feed expands in place on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/dashboard?view=dashboard");
  const items = page.locator(".ov-feed-item");
  await expect(items.filter({ visible: true })).toHaveCount(6);
  await page
    .getByRole("button", {
      name: `Show all ${fixtureSources.length} reports`,
      exact: true,
    })
    .click();
  await expect(items.filter({ visible: true })).toHaveCount(
    fixtureSources.length,
  );
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`overview is readable and bounded at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=dashboard");
    await expect(page.locator(".ov")).toBeVisible();
    await expect(
      page.getByLabel("Collection totals", { exact: true }),
    ).toContainText(fixtureNumeric.toLocaleString("en"));
    const audit = await auditReadability(page, ".ov");
    expect(audit.width).toBeLessThanOrEqual(audit.viewport + 1);
    expect(audit.smallText).toEqual([]);
    expect(audit.smallControls).toEqual([]);
  });
}

test("observatory keeps every voxel, replays publications and exports exact cells", async ({
  page,
}) => {
  await page.goto("/dashboard?view=observatory");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Observatory",
  );
  await expect(page.locator(".strata-voxel")).toHaveCount(
    fixtureObservations.length,
  );
  await expect(page.locator('.strata-voxel[data-missing="true"]')).toHaveCount(
    fixtureMissing,
  );
  await expect(page.locator(".strata-report-list button")).toHaveCount(
    fixtureSources.length,
  );
  const section = page.getByRole("region", {
    name: "Evidence publication strata",
    exact: true,
  });
  await section.scrollIntoViewIfNeeded();
  await section
    .getByRole("button", { name: "Expand layers", exact: true })
    .click();
  await expect(section).toHaveClass(/is-expanded/);
  await section.locator(".strata-report-list button").first().click();
  await expect(
    section.locator(".strata-report-list button").first(),
  ).toHaveAttribute("aria-pressed", "true");
  const beforeName = await section
    .locator(".strata-inspector h3")
    .textContent();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    section
      .getByRole("button", { name: "Export report cells", exact: true })
      .click(),
  ]);
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv).toContain('"conditions"');
  expect(csv.split("\r\n").length).toBeGreaterThan(1);
  await section
    .getByRole("button", { name: "Replay publications", exact: true })
    .click();
  await expect(section).toHaveAttribute("data-motion", "playing");
  await section
    .getByRole("button", { name: "Pause publication replay", exact: true })
    .click();
  await expect(section).toHaveAttribute("data-motion", "paused");
  await section
    .getByRole("button", { name: "Show all publications", exact: true })
    .click();
  await expect(section.locator(".strata-column.is-revealed")).toHaveCount(
    fixtureSources.length,
  );
  await section.locator(".strata-report-list button").first().click();
  await section
    .getByRole("button", { name: "Inspect exact scores", exact: true })
    .click();
  await expect(page).toHaveURL(/view=models/);
  await expect(
    page.getByLabel("Score source report").locator("option:checked"),
  ).toHaveText(beforeName!);
});

test("a mission remains intact while inspecting model evidence", async ({
  page,
}) => {
  await page.goto("/dashboard?view=monitor");
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Mission goal" })
    .fill("Inspect source integrity and produce a reproducible analysis.");
  await page
    .getByRole("button", { name: "Generate plan", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Inspect model evidence", exact: true })
    .click();
  await expect(page).toHaveURL(/view=models/);
  await expect(page.locator(".agent-monitor")).not.toBeVisible();
  await page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name: "Agent monitor", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Mission goal" })).toHaveValue(
    "Inspect source integrity and produce a reproducible analysis.",
  );
});

for (const width of [320, 375, 1440]) {
  test(`observatory page is readable and bounded at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=observatory");
    await expect(page.locator(".observatory-page")).toBeVisible();
    const audit = await auditReadability(page, ".observatory-page");
    expect(audit.width).toBeLessThanOrEqual(audit.viewport + 1);
    expect(audit.smallText).toEqual([]);
    await expect(
      page.getByRole("button", { name: "Replay publications", exact: true }),
    ).toBeDisabled();
    await expect(page.locator(".evidence-strata")).toHaveAttribute(
      "data-motion",
      "paused",
    );
  });
}

// ---- The cosmic Overview (SPEC B1, U5 acceptance) ----------------------

const ledgerIndex = JSON.parse(
  readFileSync(
    new URL("../../data/releases/ledger-index.json", import.meta.url),
    "utf8",
  ),
) as { counts: { confirmed: number; unverified: number } };
const atlasRecords = (
  JSON.parse(
    readFileSync(new URL("../../data/raw/atlas.json", import.meta.url), "utf8"),
  ) as { benchmarks: unknown[] }
).benchmarks.length;
const en = (n: number) => n.toLocaleString("en");
const newestRetrieval = fixtureSources
  .map((s) => s.retrievedAt.slice(0, 10))
  .sort()
  .at(-1)!;
const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
const frameDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
};

test("the hero types the snapshot's real counts under its banner, and never loads the full ledger", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (r) => requested.push(new URL(r.url()).pathname));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  const hero = page.getByTestId("ov-hero");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Overview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAttribute(
    "aria-label",
    "Overview",
  );
  // The banner is glyph art: hidden from assistive technology, ramp glyphs only.
  const banner = hero.locator('[data-glyph-art][aria-hidden="true"]');
  await expect(banner).toBeVisible();
  expect(await banner.textContent()).toMatch(/^[ ._|/\\':~=+*#%@\n-]+$/);
  const lines = hero.locator(".ov-terminal-line");
  await expect(lines).toHaveText([
    `mount data/raw/atlas.json :: ${en(atlasRecords)} records`,
    `load data/scores :: ${en(fixtureObservations.length)} observations / ${en(fixtureSources.length)} reports`,
    `ledger :: ${en(ledgerIndex.counts.confirmed)} confirmed releases · ${en(ledgerIndex.counts.unverified)} unverified`,
    `snapshot :: ${frameDay(newestRetrieval)}`,
  ]);
  // The ticker's snapshot date is the same day (the status pill's source).
  const [y, m, d] = newestRetrieval.split("-").map(Number);
  const month = MONTHS[m - 1][0] + MONTHS[m - 1].slice(1).toLowerCase();
  await expect(page.locator(".topbar")).toContainText(`${d} ${month} ${y}`);
  expect(
    requested.some((p) => p.endsWith("/data/releases/ledger-index.json")),
  ).toBe(true);
  expect(requested.some((p) => p.endsWith("/data/releases/ledger.json"))).toBe(
    false,
  );
});

test("the hero prompt is a real Search everything button that opens the palette", async ({
  page,
}) => {
  await page.goto("/dashboard?view=dashboard");
  const prompt = page
    .getByTestId("ov-hero")
    .getByRole("button", { name: "Search everything", exact: true });
  await expect(prompt).toBeVisible();
  await prompt.click();
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  // The finale offers the same way on, beside Back to top.
  const finale = page.locator(".ov-finale");
  await finale.scrollIntoViewIfNeeded();
  await finale
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await finale
    .getByRole("button", { name: "Back to top", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("the backdrop stays in the hero; below it the panels pass the colour and contrast audits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  const hero = page.getByTestId("ov-hero");
  await expect(hero.locator(".cs-backdrop")).toHaveCount(1);
  await expect(hero.locator(".cs-backdrop")).toHaveAttribute(
    "data-cs-backdrop",
    /^(forge|field)$/,
  );
  // One canvas on the page, inside the hero band.
  const canvases = await page.evaluate(() => {
    const band = document
      .querySelector("[data-testid='ov-hero']")!
      .getBoundingClientRect();
    return [...document.querySelectorAll(".main-content canvas")].map((c) => {
      const r = c.getBoundingClientRect();
      return {
        inHero: !!c.closest("[data-testid='ov-hero']"),
        below: r.bottom <= band.bottom + 0.5,
      };
    });
  });
  expect(canvases.length).toBeLessThanOrEqual(1);
  for (const c of canvases) expect(c).toEqual({ inHero: true, below: true });
  for (const section of [
    "#ov-totals",
    "#ov-charts",
    "#ov-reading",
    "#ov-explore",
  ]) {
    await page.locator(section).scrollIntoViewIfNeeded();
    expect(await amberScan(page, section), section).toEqual([]);
    expect(await textFloor(page, section), section).toEqual([]);
    expect(await weightAudit(page, section), section).toEqual([]);
  }
  // The figures below the hero, photographed: no cursor-cream pixel in the
  // collection modules, the coverage bars or the evidence columns (the
  // display-ink headings above them are text, checked by the scan above).
  for (const figure of [
    ".ov-kpis",
    ".ov-hbars",
    ".ov-columns",
    ".ov-depth-list",
  ]) {
    await page.locator(figure).scrollIntoViewIfNeeded();
    expect(await amberPixels(page, figure), figure).toBe(0);
  }
  for (const text of [
    ".ov-kpi-label",
    ".ov-kpi-detail",
    ".ov-kpis .cs-lcd-words",
    ".ov-terminal-line",
    ".ov-terminal-hint",
    ".ov-probe-readout",
  ]) {
    const { min } = await contrastOf(page, text);
    expect(min, text).toBeGreaterThanOrEqual(4.5);
  }
});

test("collection modules print pixel numerals whose screen-reader twins are the exact counts", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  const totals = page.getByLabel("Collection totals", { exact: true });
  const modules = totals.locator(".ov-kpi");
  await expect(modules).toHaveCount(4);
  await expect(
    totals.locator(".cs-pixel-numeral[aria-hidden='true']"),
  ).toHaveCount(4);
  await expect(totals.locator(".cs-pixel-numeral-wrap .cs-sr")).toHaveText([
    en(atlasRecords),
    en(fixtureModels.length),
    en(fixtureNumeric),
    en(fixtureSources.length),
  ]);
  // Each module meters one count of a count, with its words beside it.
  const meters = totals.locator(
    "[data-count][data-single-series] .cs-lcd-words",
  );
  await expect(meters).toHaveCount(4);
  await expect(meters.nth(2)).toHaveText(
    `${en(fixtureNumeric)} of ${en(fixtureObservations.length)} cells numeric`,
  );
  await expect(meters.nth(3)).toHaveText(
    `${fixtureSources.filter((s) => s.publishedAt).length} of ${fixtureSources.length} reports dated`,
  );
});

test("counts are ember single-series LCD, categories keep their inks, and only the cursor is cream", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  await expect(
    page.locator(".ov-columns[data-single-series][data-count]"),
  ).toHaveCount(1);
  const bars = latestResults(page).locator(
    ".ov-track i[data-series], .ov-track .ov-dot[data-series]",
  );
  expect(await bars.count()).toBeGreaterThan(1);
  await expect(
    page.locator(".ov-hbar-track i[data-series]").first(),
  ).toBeAttached();
  await expect(
    page.locator(".ov-depth-track i[data-series]").first(),
  ).toBeAttached();
  expect(await chromeOnDataScan(page, ".ov")).toEqual([]);
  // The evaluation chips' gliding pill is the pressed chip's own fill (the
  // chip goes transparent once the pill is placed): the selection itself.
  expect(await amberScan(page, ".ov", { allow: ".ov-chips" })).toEqual([]);
  expect(await cursorShape(page, ".ov")).toEqual([]);
});

for (const [name, view] of [
  ["Benchmark graph", "lineage"],
  ["Model releases", "launches"],
] as const)
  test(`Explore further opens ${name}`, async ({ page }) => {
    await page.goto("/dashboard?view=dashboard");
    await page
      .getByRole("navigation", { name: "Explore further" })
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .click();
    await expect(page).toHaveURL(new RegExp(`view=${view}`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  });

test("the section rail moves between the Overview's six sections", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=dashboard");
  const rail = page.getByRole("navigation", { name: "Sections", exact: true });
  await expect(rail.getByRole("link")).toHaveCount(6);
  await rail.getByRole("link", { name: "Latest results", exact: true }).click();
  await expect(page.locator("#ov-results-title")).toBeFocused();
  await expect(
    rail.getByRole("link", { name: "Latest results", exact: true }),
  ).toHaveAttribute("aria-current", "location");
});
