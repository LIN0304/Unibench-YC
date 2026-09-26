import { expect, test, type Frame, type Page } from "@playwright/test";

// The Journal's Inside Frontier Pulse essays quote the story. These checks
// hold the Field, Absence and Context essays' examples to the story as it
// renders, so an essay and its chapter cannot drift apart unnoticed.

async function studio(page: Page): Promise<Frame> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=continuum");
  const element = page.locator('iframe[title="Frontier Pulse"]');
  await expect(element).toBeVisible();
  const frame = (await (await element.elementHandle())!.contentFrame())!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  return frame;
}
const nextFrame = (frame: Frame) =>
  frame.evaluate(() => new Promise((done) => requestAnimationFrame(done)));

test("the field's release rail says what the snapshot holds for each release", async ({
  page,
}) => {
  const frame = await studio(page);
  const rows = frame.locator("#frontier-rail > button");
  await expect(rows).toHaveCount(8);
  // Each row shows the story's own label, and rows with cells are marked.
  for (const row of await rows.all()) {
    const label = row.locator("small");
    await expect(label).toBeVisible();
    const text = (await label.textContent())!.trim();
    expect(text).toMatch(/^(\d+ evidence cells|registry only)$/);
    await expect(row).toHaveAttribute(
      "data-evidence",
      /^\d/.test(text) ? "cells" : "registry",
    );
  }
  // Beside the name where the rail is wide, under it where it is narrow; a
  // row always holds its label, and rows never overlap.
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await nextFrame(frame);
    const layout = await frame.evaluate(() =>
      [...document.querySelectorAll("#frontier-rail > button")].map((row) => {
        const box = row.getBoundingClientRect();
        const name = row.querySelector("b")!.getBoundingClientRect();
        const label = row.querySelector("small")!.getBoundingClientRect();
        return {
          top: box.top,
          bottom: box.bottom,
          label: label.bottom,
          under: label.top >= name.bottom - 0.5,
        };
      }),
    );
    layout.forEach((row, i) => {
      expect(row.label).toBeLessThanOrEqual(row.bottom + 0.5);
      expect(row.under).toBe(width <= 1100);
      if (i) expect(row.top).toBeGreaterThanOrEqual(layout[i - 1].bottom - 0.5);
    });
  }
});

test("the Context essay's worked example is the story's own", async ({
  page,
}) => {
  const frame = await studio(page);
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");

  // Tint places a cell within its own row: Claude Opus 4.7 is the strongest
  // BankerToolBench cell and the faintest BrowseComp cell.
  const rows = await frame.evaluate(() =>
    [...document.querySelectorAll("#matrix tbody tr")]
      .slice(0, 2)
      .map((row) => {
        const cells = [...row.querySelectorAll<HTMLElement>("td button")];
        const fill = (cell: HTMLElement) =>
          parseFloat(cell.style.getPropertyValue("--cell-fill"));
        const claude = cells.find((cell) =>
          cell.getAttribute("aria-label")!.startsWith("Claude Opus 4.7;"),
        )!;
        return {
          evaluation: row.querySelector("td")!.textContent,
          claude: fill(claude),
          fills: cells.map(fill),
        };
      }),
  );
  expect(rows.map((row) => row.evaluation)).toEqual([
    "BankerToolBench",
    "BrowseComp",
  ]);
  expect(rows[0].claude).toBe(Math.max(...rows[0].fills));
  expect(rows[1].claude).toBe(Math.min(...rows[1].fills));

  // The scanner opens on the selected cell and its cohort's next cell.
  await frame.locator("#lab-show-scanner").click();
  const scan = frame.locator("#protocol-inline");
  await expect(scan).toBeVisible();
  await expect(scan.locator('[data-scan-side="A"] option:checked')).toHaveText(
    "Claude Opus 4.7 · BankerToolBench · 81.3",
  );
  await expect(scan.locator('[data-scan-side="B"] option:checked')).toHaveText(
    "Gemini 3.1 Pro · BankerToolBench · 67.0",
  );
  await expect(scan.locator(".scan-summary")).toContainText(
    /6 same recorded\s*2 different\s*3 not established/i,
  );
  const states = await scan
    .locator(".scan-row")
    .evaluateAll((list) =>
      list.map(
        (row) =>
          `${row.querySelector("th")!.textContent}: ${["same", "different", "unknown"].find((state) => row.classList.contains(state))}`,
      ),
    );
  expect(states).toEqual([
    "Source report: same",
    "Evaluation identity: same",
    "Recorded protocol label: same",
    "Metric unit: same",
    "Metric direction: same",
    "Original conditions: different",
    "Model configuration: different",
    "Recorded result date: same",
    "Harness version: unknown",
    "Dataset / split: unknown",
    "Tool policy: unknown",
  ]);
  // The two conditions differ only in the chart column each value came from.
  const [a, b] = await scan
    .locator(".scan-row", { hasText: "Original conditions" })
    .locator("td")
    .allTextContents();
  const columnA = "Source column: Opus 4.7. ";
  const columnB = "Source column: Gemini 3.1 Pro. ";
  expect(a.startsWith(columnA)).toBe(true);
  expect(b.startsWith(columnB)).toBe(true);
  expect(a.slice(columnA.length)).toBe(b.slice(columnB.length));
});

test("the Absence essay's counts and dashes are the story's own", async ({
  page,
}) => {
  const frame = await studio(page);
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(2));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "2");
  // The two fields' counts are the Journal's numeric and missing figures.
  await expect(frame.locator(".coverage-big:not(.missing) strong")).toHaveText(
    "1,664",
  );
  await expect(frame.locator(".coverage-big.missing strong")).toHaveText("358");
  await expect(frame.locator(".gap-footer small")).toHaveText(
    "Uncaptured combinations are separate and not fabricated.",
  );
  // Selecting a count highlights that kind, as the filter does.
  await frame.locator(".coverage-big.missing").click();
  await expect(
    frame.locator('.filter-row [data-kind="missing"]'),
  ).toHaveAttribute("aria-pressed", "true");

  // A pair the DeepSeek V4.1 Flash report has no cell for shows as a dash in
  // Context's matrix.
  await frame.evaluate(() =>
    (window as any).__CONTINUUM__.selectReport(
      "deepseek-v4-1-flash-2026-09-10",
    ),
  );
  await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
  await expect(
    frame.locator('#matrix span[title="No captured combination"]').first(),
  ).toHaveText("—");
});

test("Context's table shows its page of evaluations at laptop heights", async ({
  page,
}) => {
  // Six evaluations to a page; short screens slim the chapter's chrome so
  // the table, not the heading, gets the height.
  for (const [width, height, rows] of [
    [1440, 900, 6],
    [1366, 768, 5],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/dashboard?view=continuum");
    const element = page.locator('iframe[title="Frontier Pulse"]');
    const frame = (await (await element.elementHandle())!.contentFrame())!;
    await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
    await frame.evaluate(() => (window as any).__CONTINUUM__.go(3));
    await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
    await expect(frame.locator("#matrix-summary")).toContainText(
      "6 / 10 evaluations",
    );
    const visible = await frame.evaluate(() => {
      const matrix = document.querySelector("#matrix")!;
      const box = matrix.getBoundingClientRect();
      return [...matrix.querySelectorAll("tbody tr")].filter(
        (row) => row.getBoundingClientRect().bottom <= box.bottom + 1,
      ).length;
    });
    expect(visible, `${width}×${height}`).toBeGreaterThanOrEqual(rows);
  }
});
