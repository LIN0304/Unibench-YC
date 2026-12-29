import { fixtureHeld, fixtureTimelineEnd } from "../score-fixture";
import { readFileSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { menuButton } from "./helpers/rail";

const datasets = readdirSync(resolve("data/scores"))
  .filter((name) => name.endsWith(".json"))
  .map((name) =>
    JSON.parse(readFileSync(resolve("data/scores", name), "utf8")),
  );
const observations = datasets.flatMap((d) => d.observations);
const sources = datasets.flatMap((d) => d.sources);
const models = new Map(
  datasets
    .flatMap((d) => d.models)
    .filter((m) => !fixtureHeld.has(m.id))
    .map((m) => [m.id, m]),
);
const openCount = observations.filter((o) => models.has(o.modelId)).length;
const astraSource = sources.find(
  (s) => s.id === "openai-gpt-6-astra-2026-09-03",
);
const solSource = sources.find((s) => s.id === "openai-gpt-5-6-2026-07-09");

async function openModels(page: Page, extra = "") {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/?view=models${extra}`);
  await expect(page.getByLabel("Score source report")).toBeVisible();
  return errors;
}

async function bars(page: Page) {
  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "Bars", exact: true })
    .click();
}

async function spatial(page: Page) {
  await page
    .locator(".segmented-control")
    .getByRole("button", { name: "3D", exact: true })
    .click();
}

function modelBar(page: Page, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.locator(".exact-score-bars > button").filter({
    has: page.locator("span").filter({ hasText: new RegExp(`^${escaped}$`) }),
  });
}

async function scoreTab(
  page: Page,
  tab: "All models" | "Every score" | "Compare",
) {
  await page
    .locator(".model-workspace-tabs")
    .getByRole("button", { name: new RegExp(`^${tab}`) })
    .click();
}

test("opens the complete model score layer and shows exact Astra table values", async ({
  page,
}) => {
  const errors = await openModels(page, "&released=all");
  await expect(page.getByLabel("Score source report")).toHaveValue(
    astraSource.id,
  );
  await expect(page.getByLabel("Score evaluation")).toHaveValue(
    "terminal-bench-4-0",
  );
  await bars(page);
  await expect(modelBar(page, "GPT-6 Astra")).toContainText("57.9%");
  await expect(modelBar(page, "GPT-5.6 Sol")).toContainText("37.3%");
  await expect(page.locator(".model-scope-strip")).toContainText(
    `${models.size}`,
  );
  await expect(page.locator(".model-scope-strip")).toContainText(
    `${sources.length}`,
  );
  await expect(page.locator(".exact-score-bars > button")).toHaveCount(6);
  expect(errors).toEqual([]);
});

test("opens on what new models can do, with a score and its source in the first viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = await openModels(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("heading", { level: 1, name: "Model intelligence" }),
  ).toBeVisible();
  const range = page.getByRole("region", { name: "What new models can do" });
  await expect(
    range.getByRole("group", { name: "Release dates" }),
  ).toBeInViewport({ ratio: 1 });
  // The report behind the chart, and its best score.
  await expect(range.locator(".mr-about a")).toBeInViewport({ ratio: 1 });
  const best = range.locator(".mr-list li").first();
  await expect(best.locator("strong")).toHaveText(/^\d/);
  await expect(best).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".sidebar .domain-nav").first()).not.toBeVisible();
  await page.screenshot({
    path: "test-results/redesigned-model-workspace-1440.png",
    animations: "disabled",
    fullPage: false,
  });

  // The report comparison under it still names its source beside its scores.
  const report = page.getByLabel("Score source report");
  await report.scrollIntoViewIfNeeded();
  await expect(page.getByLabel("Score evaluation")).toBeVisible();
  await expect(modelBar(page, "GPT-6 Astra")).toContainText("57.9%");
  await expect(page.locator(".model-focus-current")).toContainText("57.9%");
  expect(errors).toEqual([]);
});

test("mobile workspace navigation reaches ontology and returns to model scores with the drawer closed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const errors = await openModels(page);
  const toggle = page.getByRole("button", {
    name: "Toggle navigation",
    exact: true,
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const mobileNavigation = page.getByRole("navigation", {
    name: "Mobile workspaces",
    exact: true,
  });
  await expect(mobileNavigation).toBeVisible();
  await (await menuButton(mobileNavigation, "Ontology")).click();
  await expect(page).toHaveURL(/view=ontology/);
  await expect(page.locator(".ontology-domain")).toHaveCount(14);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(mobileNavigation).toBeVisible();
  await (await menuButton(mobileNavigation, "Model scores")).click();
  await expect(page.getByLabel("Score source report")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(mobileNavigation).not.toBeVisible();
  expect(errors).toEqual([]);
});

test("selects a different report and keeps its exact protocol and configuration values", async ({
  page,
}) => {
  await openModels(page, "&released=all");
  await page.getByLabel("Score source report").selectOption(solSource.id);
  await page.getByLabel("Score evaluation").selectOption("terminal-bench-2-1");
  await bars(page);
  await expect(modelBar(page, "GPT-5.6 Sol")).toContainText("88.8%");
  await expect(modelBar(page, "GPT-5.6 Sol Ultra")).toContainText("91.9%");
  await expect(page.locator(".score-source-context")).toContainText(
    "2026-07-09",
  );
  // The report left one configuration without a number. It is one that nobody
  // outside its maker's partners can use, so the page does not name it.
  // (A report's own title may still carry the word: it is a source's name.)
  await expect(page.locator(".exact-score-bars")).not.toContainText(
    /Mythos|Not public yet/,
  );
});

test("opens source evidence from the 3D stage's accessible score key", async ({
  page,
}) => {
  await openModels(page);
  await spatial(page);
  await page
    .locator(".stage-key")
    .getByRole("button", { name: /GPT-6 Astra.*57\.9%/ })
    .click();
  const evidence = page.getByRole("region", {
    name: "Selected score evidence",
  });
  await expect(evidence).toBeVisible();
  await expect(evidence).toContainText("GPT-6 Astra");
  await expect(evidence).toContainText("57.9%");
  await expect(evidence).toContainText("Best observed score");
  await expect(
    evidence.getByRole("link", { name: "Open primary source" }),
  ).toHaveAttribute("href", astraSource.url);
  await page.getByRole("button", { name: "Close score evidence" }).click();
  await expect(evidence).not.toBeVisible();
});

test("keeps global shortcuts behind score evidence and returns focus on Escape", async ({
  page,
}) => {
  await openModels(page);
  await spatial(page);
  const initiator = page
    .locator(".stage-key")
    .getByRole("button", { name: /GPT-6 Astra.*57\.9%/ });
  await initiator.focus();
  await page.keyboard.press("Enter");
  const evidence = page.getByRole("dialog", { name: "Score source evidence" });
  await expect(evidence).toBeVisible();
  for (const shortcut of ["?", "/", "Control+k"]) {
    await page.keyboard.press(shortcut);
    await expect(evidence).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(evidence).not.toBeVisible();
  await expect(initiator).toBeFocused();
});

test("a configuration nobody outside can use is in no ranking and under no name", async ({
  page,
}) => {
  await openModels(page, "&released=all");
  await page.getByLabel("Score evaluation").selectOption("exploitgym");
  await bars(page);
  await expect(
    page.locator(".exact-score-bars > button").first(),
  ).toBeVisible();
  // The report prints 30.4% for it, in the column labelled Claude Fable 5.1.
  await expect(page.locator(".exact-score-bars")).not.toContainText("30.4%");
  // (A report's own title may still carry the word: it is a source's name.)
  await expect(page.locator(".exact-score-bars")).not.toContainText(
    /Mythos|Not public yet/,
  );
  await scoreTab(page, "All models");
  await page.getByLabel("Search all models").fill("mythos");
  await expect(page.locator(".model-directory-card")).toHaveCount(0);
});

test("filters by inclusive dates and restores source, protocol and dates through reload", async ({
  page,
}) => {
  await openModels(page, "&replay=1&released=all");
  await page.getByLabel("Publication window end date").fill("2026-07-09");
  await expect(
    page.getByRole("heading", { name: "No reported values in this window" }),
  ).toBeVisible();
  await page.getByLabel("Score source report").selectOption(solSource.id);
  await page.getByLabel("Score evaluation").selectOption("terminal-bench-2-1");
  await bars(page);
  await expect(modelBar(page, "GPT-5.6 Sol")).toContainText("88.8%");
  await page.reload();
  await expect(page.getByLabel("Publication window end date")).toHaveValue(
    "2026-07-09",
  );
  await expect(page.getByLabel("Score source report")).toHaveValue(
    solSource.id,
  );
  await expect(page.getByLabel("Score evaluation")).toHaveValue(
    "terminal-bench-2-1",
  );
  await page
    .getByRole("button", { name: "Reset publication timeline" })
    .click();
  await expect(page.getByLabel("Publication window end date")).toHaveValue(
    fixtureTimelineEnd,
  );
});

test("moves timeline handles with the keyboard and keeps the last-30-days preset inclusive", async ({
  page,
}) => {
  await openModels(page, "&replay=1");
  const through = page.getByLabel("Publication window end date");
  const before = await through.inputValue();
  await page.getByRole("slider", { name: "Timeline end", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(through).not.toHaveValue(before);
  expect(Date.parse(before) - Date.parse(await through.inputValue())).toBe(
    86_400_000,
  );
  await page.getByRole("button", { name: "Last 30 days", exact: true }).click();
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  const end = await through.inputValue();
  expect((Date.parse(end) - Date.parse(start)) / 86_400_000 + 1).toBe(30);
});

test("drags both timeline handles with the pointer and keeps the selected dates ordered", async ({
  page,
}) => {
  await openModels(page, "&replay=1");
  const from = page.getByLabel("Publication window start date");
  const through = page.getByLabel("Publication window end date");
  const initialFrom = await from.inputValue();
  const initialThrough = await through.inputValue();
  const endSlider = page.getByRole("slider", {
    name: "Timeline end",
    exact: true,
  });
  await endSlider.scrollIntoViewIfNeeded();
  const endBox = (await endSlider.boundingBox())!;
  await page.mouse.move(
    endBox.x + endBox.width - 10,
    endBox.y + endBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    endBox.x + endBox.width * 0.7,
    endBox.y + endBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect(through).not.toHaveValue(initialThrough);
  const startBox = (await page
    .getByRole("slider", { name: "Timeline start", exact: true })
    .boundingBox())!;
  await page.mouse.move(startBox.x + 10, startBox.y + startBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    startBox.x + startBox.width * 0.2,
    startBox.y + startBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect(from).not.toHaveValue(initialFrom);
  expect(Date.parse(await from.inputValue())).toBeLessThan(
    Date.parse(await through.inputValue()),
  );
});

test("replays publication days and resets the timeline without losing a valid range", async ({
  page,
}) => {
  await openModels(page, "&replay=1");
  const start = await page
    .getByLabel("Publication window start date")
    .inputValue();
  await page.getByLabel("Publication window end date").fill(start);
  await page
    .getByRole("button", { name: "Play timeline", exact: true })
    .click();
  await expect(page.getByLabel("Publication window end date")).not.toHaveValue(
    start,
  );
  await page
    .getByRole("button", { name: "Pause timeline playback", exact: true })
    .click();
  const paused = await page
    .getByLabel("Publication window end date")
    .inputValue();
  await page.waitForTimeout(250);
  await expect(page.getByLabel("Publication window end date")).toHaveValue(
    paused,
  );
  await page.getByRole("button", { name: "All history", exact: true }).click();
  await expect(page.getByLabel("Publication window start date")).toHaveValue(
    start,
  );
  await expect(page.getByLabel("Publication window end date")).toHaveValue(
    fixtureTimelineEnd,
  );
});

test("lists every imported model across directory pages", async ({ page }) => {
  await openModels(page);
  await scoreTab(page, "All models");
  const seen: string[] = [];
  for (let i = 0; i < Math.ceil(models.size / 16); i++) {
    seen.push(
      ...(await page.locator(".model-directory-card h3").allTextContents()),
    );
    const next = page.getByRole("button", {
      name: "Next model page",
      exact: true,
    });
    if (await next.isDisabled()) break;
    await next.click();
  }
  expect(seen).toHaveLength(models.size);
  expect(new Set(seen)).toEqual(
    new Set([...models.values()].map((m: any) => m.name)),
  );
});

test("drills from a model card into only that exact model's scores with a removable filter", async ({
  page,
}) => {
  await openModels(page);
  await scoreTab(page, "All models");
  await page.getByLabel("Search all models").fill("GPT-6 Astra");
  await page
    .locator(".model-card-main")
    .filter({
      has: page.getByRole("heading", { name: "GPT-6 Astra", exact: true }),
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Clear model score filter", exact: true }),
  ).toBeVisible();
  const expected = observations.filter(
    (o) => o.modelId === "gpt-6-astra",
  ).length;
  await expect(page.locator(".ledger-total")).toContainText(
    `${expected} cells`,
  );
  for (let i = 0; i < Math.ceil(expected / 24); i++) {
    const names = await page
      .locator(".score-ledger tbody tr td:first-child > button")
      .allTextContents();
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name.trim() === "GPT-6 Astra")).toBe(true);
    const next = page.getByRole("button", {
      name: "Next score page",
      exact: true,
    });
    if (await next.isDisabled()) break;
    await next.click();
  }
  await page
    .getByRole("button", { name: "Clear model score filter", exact: true })
    .click();
  await expect(page.locator(".ledger-total")).toContainText(
    `${openCount.toLocaleString("en")} cells`,
  );
});

test("caps comparison at six and allows replacing a selected configuration", async ({
  page,
}) => {
  await openModels(page);
  const compare = page.locator(".model-card-compare");
  for (let i = 0; i < 6; i++) await compare.nth(i).click();
  await expect(page.locator(".model-compare-tray")).toContainText(
    "6 / 6 models",
  );
  await expect(compare.nth(6)).toBeDisabled();
  await compare.nth(0).click();
  await expect(compare.nth(6)).toBeEnabled();
  await compare.nth(6).click();
  await expect(page.locator(".model-compare-tray")).toContainText(
    "6 / 6 models",
  );
  await page
    .getByRole("button", { name: "Clear comparison", exact: true })
    .click();
  await expect(page.locator(".model-compare-tray")).not.toBeVisible();
});

test("keeps missing cells explicit and exports the visible ledger with provenance", async ({
  page,
}) => {
  await openModels(page);
  await scoreTab(page, "Every score");
  await page
    .getByLabel("Search every score")
    .fill("Humanity's Last Exam (w/ tools)");
  await expect(
    page.locator(".score-ledger .not-reported").first(),
  ).toBeVisible();
  const before = await page.locator(".score-ledger tbody tr").count();
  await page.getByLabel("Numeric scores only").check();
  await expect(page.locator(".score-ledger .not-reported")).toHaveCount(0);
  expect(await page.locator(".score-ledger tbody tr").count()).toBeLessThan(
    before,
  );
  await page.getByLabel("Numeric scores only").uncheck();
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export scores", exact: true })
    .click();
  const download = await downloading;
  const csv = await readFile((await download.path())!, "utf8");
  expect(download.suggestedFilename()).toBe(
    "unibench-published-model-scores.csv",
  );
  expect(csv).toContain('"reported_value","reported_model_label"');
  expect(csv).toContain('"57.2"');
  expect(csv).toContain('"57.2%"');
  expect(csv).toContain(astraSource.url);
  expect(csv).toContain("Explicit missing table cell");
});

test("can explicitly include an undated source after excluding undated observations", async ({
  page,
}) => {
  const undated = sources.find(
    (s) =>
      s.publishedAt === null &&
      observations.some((o) => o.sourceId === s.id && o.value !== null),
  );
  expect(undated).toBeTruthy();
  await openModels(page);
  await page.getByLabel("Score source report").selectOption(undated.id);
  await page.getByLabel("Include undated sources").uncheck();
  await expect(
    page.getByRole("heading", { name: "No reported values in this window" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Include this undated source", exact: true })
    .click();
  await expect(page.getByLabel("Include undated sources")).toBeChecked();
  await expect(
    page.getByRole("heading", { name: "No reported values in this window" }),
  ).not.toBeVisible();
});

test("renders real negative index values around a zero baseline", async ({
  page,
}) => {
  const negative = observations.find((o) => o.value !== null && o.value < 0);
  expect(negative).toBeTruthy();
  await openModels(page, "&released=all");
  await page.getByLabel("Score source report").selectOption(negative.sourceId);
  await page.getByLabel("Score evaluation").selectOption(negative.benchmarkId);
  await expect(page.locator(".signed-score-note")).toContainText(
    "negative scores",
  );
  await expect(page.locator(".score-bar-axis")).toContainText(/-\d/);
  const model = models.get(negative.modelId) as any;
  const row = modelBar(page, model.name);
  await expect(row).toContainText(negative.displayValue);
  await expect(row.locator(".exact-score-track > i")).toBeVisible();
  const geometry = await row.locator(".exact-score-track").evaluate((track) => {
    const bar = track.querySelector("i")!.getBoundingClientRect();
    const zero = track
      .querySelector(".score-zero-line")!
      .getBoundingClientRect();
    return {
      width: bar.width,
      left: bar.left,
      right: bar.right,
      zero: zero.left,
    };
  });
  expect(geometry.width).toBeGreaterThan(0);
  expect(geometry.left).toBeLessThan(geometry.zero);
  await expect
    .poll(async () =>
      row.locator(".exact-score-track").evaluate((track) => {
        const right = track.querySelector("i")!.getBoundingClientRect().right;
        const zero = track
          .querySelector(".score-zero-line")!
          .getBoundingClientRect().left;
        return Math.abs(right - zero);
      }),
    )
    .toBeLessThanOrEqual(2);
  await row.click();
  await expect(
    page.getByRole("region", { name: "Selected score evidence" }),
  ).toContainText(negative.displayValue);
});

test("orbits the 3D score stage, resets the camera and keeps projected labels separated", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await openModels(page, "&released=all");
  await spatial(page);
  const canvas = page.getByTestId("score-stage").locator("canvas");
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const labels = page.locator(".projected-score-label");
  await expect(labels).toHaveCount(6);
  await expect
    .poll(async () =>
      labels
        .first()
        .evaluate((el) => Number.parseFloat((el as HTMLElement).style.left)),
    )
    .toBeGreaterThan(10);
  const initial = await labels
    .first()
    .evaluate((el) => Number.parseFloat((el as HTMLElement).style.left));
  const bounds = (await canvas.boundingBox())!;
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 115,
    bounds.y + bounds.height / 2,
    { steps: 16 },
  );
  await page.mouse.up();
  await expect
    .poll(async () =>
      Math.abs(
        (await labels
          .first()
          .evaluate((el) =>
            Number.parseFloat((el as HTMLElement).style.left),
          )) - initial,
      ),
    )
    .toBeGreaterThan(4);
  await page
    .getByRole("button", { name: "Reset 3D score camera", exact: true })
    .click();
  await expect
    .poll(async () =>
      Math.abs(
        (await labels
          .first()
          .evaluate((el) =>
            Number.parseFloat((el as HTMLElement).style.left),
          )) - initial,
      ),
    )
    .toBeLessThan(2);
  const overlaps = await labels.evaluateAll((nodes) => {
    const rects = nodes.map((n) => n.getBoundingClientRect());
    return rects.some((r, i) =>
      rects
        .slice(i + 1)
        .some(
          (s) =>
            r.left < s.right &&
            r.right > s.left &&
            r.top < s.bottom &&
            r.bottom > s.top,
        ),
    );
  });
  expect(overlaps).toBe(false);
  expect(errors).toEqual([]);
});
