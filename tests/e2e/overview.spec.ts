import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import {
  fixtureMissing,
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
  await page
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
