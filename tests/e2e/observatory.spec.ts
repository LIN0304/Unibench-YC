import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Benchmark } from "../../src/lib/catalog";
import { classifyBenchmark } from "../../src/data/classify";
import {
  buildObservatoryLayout,
  projectObservatoryPoint,
} from "../../src/lib/observatory";

async function openObservatory(page: Page) {
  await page.goto("/?view=observatory");
  const canvas = page.locator(".obs-canvas");
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-visible-records", "527");
  return canvas;
}

test("each layout preserves all 527 real records and the keyboard-selected identity", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const canvas = await openObservatory(page);
  await canvas.focus();
  const initial = await page.locator(".obs-record-id").textContent();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".obs-record-id")).not.toHaveText(initial!);
  const selected = (await page.locator(".obs-record-id").textContent())!;
  for (const mode of ["Helix", "Matrix", "Evidence", "Atlas"]) {
    await page
      .locator(".obs-layout-tabs")
      .getByRole("button", { name: mode, exact: true })
      .click();
    await expect(canvas).toHaveAttribute("data-layout", mode.toLowerCase());
    await expect(canvas).toHaveAttribute("data-visible-records", "527");
    await expect(canvas).toHaveAttribute("data-selected-id", selected);
    await expect(page.locator(".obs-record-id")).toHaveText(selected);
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("navigation focuses the destination without initial autofocus or stealing search input", async ({
  page,
}) => {
  await page.goto("/?view=observatory");
  const title = page.locator("h1.page-title");
  await expect(title).not.toBeFocused();
  await page
    .getByRole("button", { name: "Open record in catalog", exact: true })
    .click();
  await expect(page).toHaveURL(/view=explore/);
  await expect(title).toBeFocused();
  await page
    .getByRole("navigation", { name: "Workspace navigation", exact: true })
    .getByRole("button", { name: "Observatory", exact: true })
    .click();
  await expect(page).toHaveURL(/view=observatory/);
  await expect(title).toBeFocused();
  await page.keyboard.press("/");
  const search = page.getByRole("textbox", {
    name: "Search benchmark catalog",
    exact: true,
  });
  await expect(search).toBeFocused();
  await search.fill("SWE-bench");
  await page.keyboard.press("/");
  await expect(search).toHaveValue("SWE-bench/");
  await expect(search).toBeFocused();
  // The top-bar search opens the global palette without disturbing the query.
  await page
    .getByRole("button", { name: "Search everything", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Command palette" }),
  ).toBeHidden();
  await expect(search).toHaveValue("SWE-bench/");
});

test("evidence layers preserve identity and categorical totals through filtering", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const canvas = await openObservatory(page);
  const selected = (await page.locator(".obs-record-id").textContent())!;
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Evidence", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-layout", "evidence");
  await expect(page.locator(".obs-evidence-key b")).toHaveText([
    "375",
    "80",
    "6",
    "66",
  ]);
  await expect(page.locator(".obs-evidence-key")).toContainText(
    "CATEGORIES, NOT CONFIDENCE",
  );
  await expect(canvas).toHaveAttribute("data-selected-id", selected);
  await page
    .getByRole("combobox", { name: "Filter observatory domain", exact: true })
    .selectOption("coding");
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-visible-records", "91");
  const filtered = (
    await page.locator(".obs-evidence-key b").allTextContents()
  ).map(Number);
  expect(filtered.reduce((sum, count) => sum + count, 0)).toBe(91);
  await page
    .getByRole("combobox", { name: "Filter observatory domain", exact: true })
    .selectOption("");
  await expect(page.locator(".obs-evidence-key b")).toHaveText([
    "375",
    "80",
    "6",
    "66",
  ]);
});

test("camera focus and recenter animate meaningful changes without replacing selected data", async ({
  page,
}) => {
  const canvas = await openObservatory(page);
  await page
    .getByRole("button", { name: "Pause atlas rotation", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  const selected = (await page.locator(".obs-record-id").textContent())!;
  const before = await canvas.evaluate((element) =>
    (element as HTMLCanvasElement).toDataURL(),
  );
  await page
    .getByRole("button", { name: "Focus selected domain", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-camera-focus", "domain");
  await expect(canvas).toHaveAttribute("data-camera-moving", "false");
  expect(
    await canvas.evaluate((element) =>
      (element as HTMLCanvasElement).toDataURL(),
    ),
  ).not.toBe(before);
  await expect(page.locator(".obs-record-id")).toHaveText(selected);
  await expect(canvas).toHaveAttribute("data-visible-records", "527");
  await page
    .getByRole("button", { name: "Recenter visualization", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-camera-focus", "all");
  await expect(canvas).toHaveAttribute("data-camera-moving", "false");
  await expect(
    page.getByRole("button", { name: "Reset zoom", exact: true }),
  ).toHaveText("100%");
  await expect(page.locator(".obs-record-id")).toHaveText(selected);
});

test("mobile prioritizes search above the scene and expands complete evidence on demand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 950 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const canvas = await openObservatory(page);
  const search = page.locator(".obs-search input");
  expect((await search.boundingBox())!.y).toBeLessThan(
    (await canvas.boundingBox())!.y,
  );
  await expect(page.locator(".obs-record-facts")).not.toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.locator(".obs-record-facts")).toBeVisible();
  await page.getByRole("button", { name: "Less", exact: true }).click();
  await expect(page.locator(".obs-record-facts")).not.toBeVisible();
  await expect(page.locator(".obs-record-id")).toBeVisible();
});

test("full ledger and JSON expose all records while search, empty states and exports stay consistent", async ({
  page,
}) => {
  const canvas = await openObservatory(page);
  await page.getByRole("button", { name: /Open data ledger/ }).click();
  await expect(page.locator(".obs-table-scroll tbody tr")).toHaveCount(527);
  const fullDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Full JSON", exact: true }).click();
  const full = await fullDownload;
  const content = JSON.parse(await readFile((await full.path())!, "utf8"));
  expect(content.count).toBe(527);
  expect(
    new Set(content.benchmarks.map((record: { id: string }) => record.id)).size,
  ).toBe(527);
  expect(content.benchmarks[0]).toHaveProperty("notes");
  expect(content.benchmarks[0]).toHaveProperty("classification");
  expect(content.crosswalk.length).toBeGreaterThan(0);

  await page.locator(".obs-search input").fill("swe-bench");
  const matching = await page.locator(".obs-table-scroll tbody tr").count();
  expect(matching).toBeGreaterThan(0);
  expect(matching).toBeLessThan(527);
  const csvDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV", exact: true }).click();
  const csv = await csvDownload;
  const rows = (await readFile((await csv.path())!, "utf8")).split("\r\n");
  expect(rows).toHaveLength(matching + 1);

  await page.locator(".obs-search input").fill("no-such-benchmark-xyz987");
  await expect(page.locator(".obs-table-scroll tbody tr")).toHaveCount(0);
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-visible-records", "0");
  await expect(
    page.getByRole("heading", { name: "No matching records" }),
  ).toBeVisible();
  await page
    .locator(".obs-empty")
    .getByRole("button", { name: "Clear filters" })
    .click();
  await expect(canvas).toHaveAttribute("data-visible-records", "527");
  await expect(page.locator(".obs-table-scroll tbody tr")).toHaveCount(527);
});

test("pause and offscreen visibility stop actual canvas painting, then resume it", async ({
  page,
}) => {
  const canvas = await openObservatory(page);
  await expect(canvas).toHaveAttribute("data-motion", "running");
  const initialFrame = Number(await canvas.getAttribute("data-frame"));
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frame")))
    .toBeGreaterThan(initialFrame);
  await page
    .getByRole("button", { name: "Pause atlas rotation", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  const stopped = await canvas.getAttribute("data-frame");
  await page.waitForTimeout(250);
  expect(await canvas.getAttribute("data-frame")).toBe(stopped);
  await page
    .getByRole("button", { name: "Resume atlas rotation", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-motion", "running");
  await page.locator(".obs-footnote").scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect(canvas).toHaveAttribute("data-visibility", "offscreen");
  const offscreen = await canvas.getAttribute("data-frame");
  await page.waitForTimeout(250);
  expect(await canvas.getAttribute("data-frame")).toBe(offscreen);
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute("data-visibility", "visible");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frame")))
    .toBeGreaterThan(Number(offscreen));
});

test("many one-pixel drag steps do not trigger a record selection on release", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const canvas = await openObservatory(page);
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Matrix", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-layout", "matrix");
  const selected = (await page.locator(".obs-record-id").textContent())!;
  const raw = JSON.parse(
    await readFile(
      new URL("../../data/raw/atlas.json", import.meta.url),
      "utf8",
    ),
  );
  const records: Benchmark[] = raw.benchmarks.map((record: Benchmark) => ({
    ...record,
    classification: classifyBenchmark(record),
    source: record.discovery_platform || "Author / primary source",
  }));
  const target = buildObservatoryLayout(records).nodes.find(
    (node) => node.id === "B0527",
  )!;
  const bounds = (await canvas.boundingBox())!;
  const projected = projectObservatoryPoint(
    target.positions.matrix,
    0,
    0,
    bounds.width,
    bounds.height,
  );
  const end = { x: bounds.x + projected.x, y: bounds.y + projected.y };
  await page.mouse.move(end.x - 12, end.y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1)
    await page.mouse.move(end.x - 12 + step, end.y);
  await page.mouse.up();
  await expect(page.locator(".obs-record-id")).toHaveText(selected);
  await page.mouse.click(end.x, end.y);
  await expect(page.locator(".obs-record-id")).toHaveText("B0527");
});

test("reduced motion draws stable geometry and switches layouts without an animation loop", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const canvas = await openObservatory(page);
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  await expect(page.locator(".obs-pause")).toBeDisabled();
  const first = await canvas.getAttribute("data-frame");
  await page.waitForTimeout(200);
  expect(await canvas.getAttribute("data-frame")).toBe(first);
  await page
    .locator(".obs-layout-tabs")
    .getByRole("button", { name: "Helix", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-layout", "helix");
  const switched = await canvas.getAttribute("data-frame");
  await page.waitForTimeout(200);
  expect(await canvas.getAttribute("data-frame")).toBe(switched);
  await canvas.focus();
  await page.keyboard.press("End");
  await expect(page.locator(".obs-selection-nav > span")).toHaveText(
    "527 / 527",
  );
});

test("the Canvas 2D instrument operates when WebGL is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      options?: unknown,
    ) {
      if (
        type === "webgl" ||
        type === "webgl2" ||
        type === "experimental-webgl"
      )
        return null;
      return original.call(this, type as "2d", options);
    } as typeof original;
  });
  const canvas = await openObservatory(page);
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frame")))
    .toBeGreaterThan(0);
  await expect(page.locator(".obs-canvas-fallback")).toHaveCount(0);
});

test("a missing Canvas context leaves the complete accessible ledger usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      options?: unknown,
    ) {
      if (type === "2d") return null;
      return original.call(this, type as "2d", options);
    } as typeof original;
  });
  await page.goto("/?view=observatory");
  await expect(page.locator(".obs-canvas-fallback")).toContainText(
    "Every record remains available",
  );
  await page.getByRole("button", { name: /Open data ledger/ }).click();
  await expect(page.locator(".obs-table-scroll tbody tr")).toHaveCount(527);
  await page.locator(".obs-search input").fill("swe-bench");
  expect(
    await page.locator(".obs-table-scroll tbody tr").count(),
  ).toBeGreaterThan(0);
});

for (const width of [320, 375, 768, 1440]) {
  test(`instrument preserves readable controls and bounded layout at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const canvas = await openObservatory(page);
    const overflow = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(1);
    const smallControls = await page
      .locator(".kinetic-observatory button")
      .evaluateAll((buttons) =>
        buttons
          .filter(
            (button) =>
              button.getBoundingClientRect().width > 1 &&
              button.textContent?.trim() &&
              parseFloat(getComputedStyle(button).fontSize) < 14,
          )
          .map((button) => button.textContent),
      );
    expect(smallControls).toEqual([]);
    await page
      .locator(".obs-layout-tabs")
      .getByRole("button", { name: "Matrix", exact: true })
      .click();
    await expect(canvas).toHaveAttribute("data-layout", "matrix");
    expect(await overflow()).toBeLessThanOrEqual(1);
    if (width <= 375) {
      const scroll = await page.locator(".obs-stage").evaluate((element) => ({
        scroll: element.scrollWidth,
        width: element.clientWidth,
        overflow: getComputedStyle(element).overflowX,
      }));
      expect(scroll.scroll).toBeGreaterThan(scroll.width);
      expect(scroll.overflow).toBe("auto");
    }
  });
}
