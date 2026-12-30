import {
  expect,
  test,
  type Frame,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  fixtureHeld,
  fixtureModels,
  fixtureObservations,
  fixtureSources,
  isOpenRelease,
} from "../score-fixture";
import { railButton } from "./helpers/rail";

const registry = JSON.parse(
  readFileSync("data/frontier/registry.json", "utf8"),
) as {
  models: {
    id: string;
    name: string;
    sourceUrl: string;
    scoreModelIds: string[];
  }[];
};
// The story lists what the public can use.
registry.models = registry.models.filter(isOpenRelease);
const pageErrors = new Map<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(async ({ page }, info) => {
  const errors = pageErrors.get(page) || [];
  pageErrors.delete(page);
  if (info.status === info.expectedStatus) {
    await info.attach("after-actions", {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
  }
  expect(errors, "uncaught application errors").toEqual([]);
});
const report = "deepseek-v4-1-flash-2026-09-10";
const originalReport = "openai-gpt-6-astra-2026-09-03";
const terminal = `terminal-bench-2-1-pass-1-scaffolds-${report}`;

type PulseState = {
  act: number;
  report: string;
  cell: string;
  metric: string;
  lens: string;
  kind: string;
  chart: string;
  sort: boolean;
  pins: string[];
  motion: boolean;
  textMotion: boolean;
  ascii: boolean;
  isolate: boolean;
  read: boolean;
  intensity: number;
  policy: Record<string, number | boolean>;
};
const state = (frame: Frame): Promise<PulseState> =>
  frame.evaluate(() => (window as any).__CONTINUUM__.getState());
const lab = (frame: Frame): Promise<any> =>
  frame.evaluate(() => (window as any).__LAB__.stats());

async function boot(page: Page, hash = ""): Promise<Frame> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/pulse/studio${hash}`);
  const iframe = page.locator('iframe[title="Frontier Pulse"]');
  await expect(iframe).toBeVisible();
  const frame = await iframe
    .elementHandle()
    .then((handle) => handle!.contentFrame());
  await expect(frame!.locator("body")).toHaveAttribute("data-ready", "true");
  await test.info().attach("before-actions", {
    body: await page.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
  return frame!;
}

// A read-only hit test and a trial click inspect the surface before a real UI action.
// Original Pulse deliberately uses small metadata; dimensions are recorded rather
// than imposing the unrelated React dashboard typography on the reference design.
async function before(control: Locator, info: TestInfo, enabled = true) {
  await control.scrollIntoViewIfNeeded({ timeout: 7000 });
  await expect(control).toBeVisible();
  if (enabled) {
    await expect(control).toBeEnabled();
    await control.click({ trial: true, timeout: 7000 });
  } else await expect(control).toBeDisabled();
  const surface = await control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const hit = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    return {
      label:
        element.getAttribute("aria-label") ||
        element.textContent?.trim() ||
        element.getAttribute("id"),
      tag: element.tagName,
      x: rect.x,
      y: rect.y,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      fontSize: parseFloat(style.fontSize),
      opacity: parseFloat(style.opacity),
      uncovered: hit === element || element.contains(hit),
      contentOverflow: element.scrollWidth > element.clientWidth + 2,
    };
  });
  expect(surface.label).toBeTruthy();
  expect(surface.x, surface.label!).toBeGreaterThanOrEqual(-1);
  expect(surface.y, surface.label!).toBeGreaterThanOrEqual(-1);
  expect(surface.right, surface.label!).toBeLessThanOrEqual(
    surface.viewportWidth + 1,
  );
  expect(surface.bottom, surface.label!).toBeLessThanOrEqual(
    surface.viewportHeight + 1,
  );
  expect(surface.width).toBeGreaterThan(0);
  expect(surface.height).toBeGreaterThan(0);
  expect(surface.opacity).toBeGreaterThan(0);
  expect(surface.uncovered, surface.label!).toBe(true);
  await info.attach(`before-${info.attachments.length}`, {
    body: JSON.stringify(surface),
    contentType: "application/json",
  });
}
async function click(control: Locator, info: TestInfo) {
  await before(control, info);
  await control.click();
}
async function choose(control: Locator, value: string, info: TestInfo) {
  await before(control, info);
  await control.selectOption(value);
}
async function setRange(control: Locator, value: number, info: TestInfo) {
  await before(control, info);
  await control.focus();
  await control.press("Home");
  const min = Number(await control.getAttribute("min"));
  const step = Number((await control.getAttribute("step")) || 1);
  for (let i = min; i < value; i += step) await control.press("ArrowRight");
  await expect(control).toHaveValue(String(value));
}
async function chapter(frame: Frame, value: number, info: TestInfo) {
  await click(frame.locator(`.side-index [data-go="${value}"]`), info);
  await expect(frame.locator("body")).toHaveAttribute(
    "data-act",
    String(value),
  );
  await expect(
    frame.locator(`.side-index [data-go="${value}"]`),
  ).toHaveAttribute("aria-current", "true");
}
async function close(frame: Frame, info: TestInfo) {
  await click(frame.locator("#dialog-close"), info);
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
}
async function download(
  page: Page,
  control: Locator,
  info: TestInfo,
  filename: string,
) {
  await before(control, info);
  const event = page.waitForEvent("download");
  await control.click();
  const file = await event;
  expect(file.suggestedFilename()).toBe(filename);
  expect(await file.failure()).toBeNull();
  return JSON.parse(await readFile((await file.path())!, "utf8"));
}
async function inspect(frame: Frame, id: string) {
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  await expect(frame.locator("#tool-content")).toContainText(id);
  const row = fixtureObservations.find((item) => item.id === id)!;
  await expect(frame.locator(".inspector-value")).toHaveText(row.displayValue);
  // A model the public cannot use keeps its number and goes without its name.
  await expect(frame.locator("#tool-title")).toHaveText(
    fixtureHeld.has(row.modelId)
      ? /^Not public yet \((Anthropic|Google|OpenAI) [A-Z]\)$/
      : fixtureModels.find((model) => model.id === row.modelId)!.name,
  );
  expect((await state(frame)).cell).toBe(id);
}
async function sources(frame: Frame, info: TestInfo) {
  await chapter(frame, 1, info);
  await click(frame.locator('.panel.active [data-open="sources"]'), info);
}

// Every test starts in a fresh browser context; notebook and session state cannot
// accidentally make a later test pass.
test("all eight chapters, transport, scene lenses and coverage filters respond to real controls", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const frame = await boot(page);
  for (let n = 0; n < 8; n++) await chapter(frame, n, info);
  await before(frame.locator("#next-act"), info, false);
  await click(frame.locator("#previous-act"), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "6");
  await chapter(frame, 0, info);
  await before(frame.locator("#previous-act"), info, false);
  await click(frame.locator("#next-act"), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "1");
  await chapter(frame, 0, info);
  for (const lens of ["sphere", "helix", "orbit"]) {
    await click(frame.locator(`[data-lens="${lens}"]`), info);
    expect((await state(frame)).lens).toBe(lens);
    await expect(frame.locator(`[data-lens="${lens}"]`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await chapter(frame, 2, info);
  for (const kind of ["numeric", "missing", "all"]) {
    await click(
      frame.locator(`[data-kind="${kind}"]:not(.coverage-big)`),
      info,
    );
    expect((await state(frame)).kind).toBe(kind);
  }
  for (const kind of ["numeric", "missing"]) {
    await click(frame.locator(`.coverage-big[data-kind="${kind}"]`), info);
    expect((await state(frame)).kind).toBe(kind);
  }
  const scrub = frame.locator("#story-scrub");
  await before(scrub, info);
  await scrub.focus();
  await scrub.press("End");
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
  await scrub.press("Home");
  await expect(frame.locator("body")).toHaveAttribute("data-act", "0");
  await click(frame.locator("#tour-button"), info);
  await expect(frame.locator("#toast")).toContainText("reduced-motion");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await click(frame.locator("#tour-button"), info);
  await expect(frame.locator("#tour-button")).toContainText("Stop tour");
  await click(frame.locator("#tour-button"), info);
  await expect(frame.locator("#tour-button")).toContainText("Play tour");
});

test("all source cards and source selector options preserve exact report identity", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const frame = await boot(page);
  await chapter(frame, 1, info);
  await expect(frame.locator("#source-deck [data-source]")).toHaveCount(
    fixtureSources.length,
  );
  for (const source of fixtureSources) {
    await click(
      frame.locator(`#source-deck [data-source="${source.id}"]`),
      info,
    );
    expect((await state(frame)).report).toBe(source.id);
    await expect(
      frame.locator(`#source-deck [data-source="${source.id}"]`),
    ).toHaveAttribute("aria-pressed", "true");
  }
  await click(frame.locator('[data-origin-view="landscape"]'), info);
  await expect(frame.locator("#coverage-landscape")).toBeVisible();
  const target = frame.locator(`#coverage-landscape [data-source="${report}"]`);
  await click(target, info);
  expect((await state(frame)).report).toBe(report);
  await click(frame.locator('[data-origin-view="columns"]'), info);
  await expect(frame.locator("#source-deck")).toBeVisible();
  await chapter(frame, 3, info);
  for (const source of fixtureSources) {
    await choose(frame.locator("#report-select"), source.id, info);
    expect((await state(frame)).report).toBe(source.id);
    expect((await state(frame)).cell || null).toBe(
      fixtureObservations.find((row) => row.sourceId === source.id)?.id || null,
    );
  }
});

test("matrix paging and exact cells, all bar rows and all five distribution bins retain source evidence", async ({
  page,
}, info) => {
  // It walks every matrix page, bar row and distribution bin: 108-114s on a
  // quiet 4-CPU runner, so a 120s budget failed whenever the runner was busy.
  test.setTimeout(180_000);
  const frame = await boot(page);
  await chapter(frame, 3, info);
  await choose(frame.locator("#report-select"), originalReport, info);
  const initialHeaders = await frame.locator("#matrix").textContent();
  await click(frame.locator("#matrix-next"), info);
  expect(await frame.locator("#matrix").textContent()).not.toBe(initialHeaders);
  await click(frame.locator("#matrix-prev"), info);
  const cells = await frame
    .locator("#matrix [data-ob]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-ob")!),
    );
  expect(cells.length).toBeGreaterThan(0);
  for (const id of cells) {
    await click(frame.locator(`#matrix [data-ob="${id}"]`), info);
    await inspect(frame, id);
    await close(frame, info);
  }
  await click(frame.locator("#save-context"), info);
  expect((await state(frame)).pins).toContain((await state(frame)).cell);
  await click(frame.locator('.panel.active [data-open="ledger"]'), info);
  const ledger = await download(
    page,
    frame.locator("#export-group"),
    info,
    "unibench-evidence-group.json",
  );
  expect(ledger.items.map((item: any) => item.observation.id).sort()).toEqual(
    fixtureObservations
      .filter((row) => row.sourceId === originalReport)
      .map((row) => row.id)
      .sort(),
  );
  await close(frame, info);
  await chapter(frame, 4, info);
  const metric = (await state(frame)).metric;
  const bars = await frame
    .locator(".bar-row")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-ob")!),
    );
  for (const id of bars) {
    await click(frame.locator(`.bar-row[data-ob="${id}"]`), info);
    await inspect(frame, id);
    await close(frame, info);
  }
  // The bars open ranked; the button gives the report's own order, and back.
  const order = async () => ({
    sort: (await state(frame)).sort,
    ids: await frame
      .locator(".bar-row")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-ob")!)),
  });
  // Both ways, a configuration without a number stands last.
  const value = new Map(fixtureObservations.map((row) => [row.id, row.value]));
  const listed = fixtureObservations
    .map((row) => row.id)
    .filter((id) => bars.includes(id));
  const reported = [
    ...listed.filter((id) => value.get(id) !== null),
    ...listed.filter((id) => value.get(id) === null),
  ];
  const ranked = [...reported].sort(
    (a, b) => Number(value.get(b)) - Number(value.get(a)),
  );
  expect(ranked, "the fixture tells the two orders apart").not.toEqual(
    reported,
  );
  expect(await order()).toEqual({ sort: true, ids: ranked });
  await click(frame.locator("#sort-button"), info);
  expect(await order()).toEqual({ sort: false, ids: reported });
  await click(frame.locator("#sort-button"), info);
  expect(await order()).toEqual({ sort: true, ids: ranked });
  await click(frame.locator('[data-chart="spectrum"]'), info);
  expect((await state(frame)).chart).toBe("spectrum");
  const point = frame.locator(".spectrum-dot").first();
  const pointId = (await point.getAttribute("data-ob"))!;
  await click(point, info);
  await inspect(frame, pointId);
  await close(frame, info);
  await click(frame.locator('[data-chart="distribution"]'), info);
  for (let bin = 0; bin < 5; bin++) {
    await click(frame.locator(`[data-bin="${bin}"]`), info);
    await expect(frame.locator("#tool-title")).toHaveText("Inside this bin.");
    const exported = await download(
      page,
      frame.locator("#export-group"),
      info,
      "unibench-evidence-group.json",
    );
    expect(
      exported.items.every(
        (item: any) =>
          item.observation.sourceId === originalReport &&
          item.observation.benchmarkId === metric &&
          item.observation.value !== null,
      ),
    ).toBe(true);
    await close(frame, info);
  }
  await click(frame.locator("#clear-bin"), info);
  await expect(frame.locator("#clear-bin")).not.toBeVisible();
  await click(frame.locator('.panel.active [data-open="cohort"]'), info);
  const cohort = await download(
    page,
    frame.locator("#export-group"),
    info,
    "unibench-evidence-group.json",
  );
  expect(cohort.items.map((item: any) => item.observation.id).sort()).toEqual(
    fixtureObservations
      .filter(
        (row) => row.sourceId === originalReport && row.benchmarkId === metric,
      )
      .map((row) => row.id)
      .sort(),
  );
});

test("all four provenance nodes and follow-source return to the same original observation", async ({
  page,
}, info) => {
  const frame = await boot(page);
  await chapter(frame, 5, info);
  const selected = (await state(frame)).cell;
  for (const kind of ["source", "model", "evaluation", "observation"]) {
    await click(frame.locator(`[data-trace="${kind}"]`), info);
    await expect(frame.locator("#dialog-kind")).toHaveAttribute(
      "data-kind",
      `trace-${kind}`,
    );
    await click(frame.locator('#tool-content [data-open="inspect"]'), info);
    await inspect(frame, selected);
    await close(frame, info);
  }
  await click(frame.locator("#follow-trace"), info);
  await expect(frame.locator("#dialog-kind")).toHaveAttribute(
    "data-kind",
    "trace-source",
  );
});

test("workflow nodes, single steps, failure, retry, reset, pause and replay remain a local simulation", async ({
  page,
}, info) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") requests.push(request.url());
  });
  const frame = await boot(page);
  await chapter(frame, 6, info);
  for (const [n, name] of [
    "Intent",
    "Plan",
    "Route",
    "Execute",
    "Verify",
    "Commit",
  ].entries()) {
    await click(frame.locator(`[data-step="${n}"]`), info);
    await expect(frame.locator("#workflow-title")).toHaveText(name);
  }
  await before(frame.locator("#run-retry"), info, false);
  await click(frame.locator("label:has(#run-fail)"), info);
  await expect(frame.locator("#run-fail")).toBeChecked();
  for (let n = 0; n < 5; n++) await click(frame.locator("#run-step"), info);
  await expect(frame.locator("#run-status")).toHaveText("BLOCKED");
  await before(frame.locator("#run-step"), info, false);
  await before(frame.locator("#run-play"), info, false);
  await click(frame.locator("#run-retry"), info);
  await expect(frame.locator("#run-fail")).not.toBeChecked();
  await click(frame.locator("#run-play"), info);
  await expect(frame.locator("#run-status")).toHaveText("COMPLETE", {
    timeout: 7000,
  });
  await click(frame.locator("#run-play"), info);
  await expect(frame.locator("#run-play")).toContainText("Pause");
  await click(frame.locator("#run-play"), info);
  await expect(frame.locator("#run-play")).toContainText("Play");
  await click(frame.locator("#run-reset"), info);
  await expect(frame.locator("#run-events")).toContainText(
    "No simulated steps yet.",
  );
  expect(requests).toEqual([]);
});

test("search supports exact cells, reports, chapters, arrow focus, Escape and backdrop dismissal", async ({
  page,
}, info) => {
  const frame = await boot(page);
  await click(frame.locator("#search-open"), info);
  await expect(frame.locator("#search-input")).toBeFocused();
  await before(frame.locator("#search-input"), info);
  await frame.locator("#search-input").fill("GPT-6 Astra");
  await expect(frame.locator("#search-info")).toContainText(/matches/i);
  await frame.locator("#search-input").press("ArrowDown");
  await expect(frame.locator("#search-results button").first()).toBeFocused();
  const result = frame.locator('[data-result-kind="cell"]').first();
  const id = (await result.getAttribute("data-result-id"))!;
  await click(result, info);
  await inspect(frame, id);
  await frame.locator("#dialog-close").press("Escape");
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
  await expect(frame.locator("#search-open")).toBeFocused();
  await click(frame.locator("#search-open"), info);
  await frame.locator("#search-input").fill("DeepSeek");
  const source = frame.locator('[data-result-kind="report"]').first();
  const sourceId = await source.getAttribute("data-result-id");
  await click(source, info);
  expect((await state(frame)).report).toBe(sourceId);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
  await click(frame.locator("#search-open"), info);
  await frame.locator("#search-input").fill("Scenario");
  await click(frame.locator('[data-result-kind="chapter"]').first(), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
  await click(frame.locator("#search-open"), info);
  await click(frame.locator("#tool-title"), info);
  await expect(frame.locator("#tool-dialog")).toBeVisible();
  // The point is outside the measured modal in the iframe's own viewport.
  const bounds = await frame.locator("#tool-dialog").boundingBox();
  expect(bounds!.x).toBeGreaterThan(2);
  await page.mouse.click(2, 300);
  await expect(frame.locator("#tool-dialog")).not.toBeVisible();
});

test("notebook saving, notes, original export, comparison, inspection and removal retain independent evidence", async ({
  page,
}, info) => {
  const frame = await boot(page);
  const first = (await state(frame)).cell;
  await click(frame.locator("#notebook-open"), info);
  await before(frame.locator("#notebook-export"), info, false);
  await before(frame.locator('[data-open="protocol"]'), info, false);
  await click(frame.locator("#notebook-save-current"), info);
  await click(frame.locator("#notebook-save-current"), info);
  await expect(frame.locator("#toast")).toContainText("already saved");
  await expect(frame.locator(".notebook-card")).toHaveCount(1);
  const note = frame.locator("[data-note]");
  await before(note, info);
  await note.fill("Personal hypothesis; not source evidence.");
  await expect(note).toHaveAttribute("maxlength", "2000");
  await click(frame.locator(`.notebook-card [data-ob="${first}"]`), info);
  await inspect(frame, first);
  const exact = await download(
    page,
    frame.locator("#export-inspected"),
    info,
    "unibench-evidence.json",
  );
  expect(exact.items[0].observation).toEqual(
    fixtureObservations.find((row) => row.id === first),
  );
  expect(exact.items[0].personalNote).toBe(
    "Personal hypothesis; not source evidence.",
  );
  await click(frame.locator('#tool-content [data-open="notebook"]'), info);
  const notebook = await download(
    page,
    frame.locator("#notebook-export"),
    info,
    "unibench-notebook.json",
  );
  expect(notebook.items.map((item: any) => item.observation.id)).toEqual([
    first,
  ]);
  await close(frame, info);
  await click(frame.locator("#inspect-button"), info);
  await click(frame.locator("#pin-inspected"), info);
  expect((await state(frame)).pins).toEqual([]);
  await click(frame.locator("#pin-inspected"), info);
  await close(frame, info);
  await chapter(frame, 3, info);
  await click(frame.locator("#lab-show-scanner"), info);
  await click(frame.locator("#inline-lab-pin-pair"), info);
  await click(frame.locator("#notebook-open"), info);
  await expect(frame.locator(".notebook-card")).toHaveCount(2);
  await click(frame.locator('[data-open="protocol"]'), info);
  await expect(frame.locator("#tool-title")).toHaveText(
    "Same labels ≠ same experiment.",
  );
  await close(frame, info);
  await click(frame.locator("#notebook-open"), info);
  const ids = await frame
    .locator("[data-remove]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-remove")!),
    );
  for (const id of ids) {
    await click(frame.locator(`[data-remove="${id}"]`), info);
    expect((await state(frame)).pins).not.toContain(id);
  }
  await expect(frame.locator(".empty-state")).toContainText("Select a cell");
});

test("all registry cards and release-track entries select the correct model and preserve official links", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const frame = await boot(page);
  await click(frame.locator("#frontier-open"), info);
  await expect(frame.locator(".frontier-card")).toHaveCount(
    registry.models.length,
  );
  for (const release of registry.models) {
    await click(
      frame.locator(
        `.frontier-release-track [data-frontier-select="${release.id}"]`,
      ),
      info,
    );
    expect((await lab(frame)).frontierSelected).toBe(release.id);
    await click(
      frame.locator(`.frontier-card [data-frontier-select="${release.id}"]`),
      info,
    );
    const card = frame
      .locator(".frontier-card")
      .filter({ has: frame.locator(`[data-frontier-select="${release.id}"]`) });
    await expect(card).toHaveClass(/selected/);
    await expect(card.locator('a[href^="https:"]').first()).toHaveAttribute(
      "href",
      release.sourceUrl,
    );
    await expect(card.locator('a[href^="https:"]').first()).toHaveAttribute(
      "rel",
      /noreferrer/,
    );
    const rows = fixtureObservations.filter((row) =>
      release.scoreModelIds.includes(row.modelId),
    );
    if (rows.length) {
      await click(card.locator("[data-frontier-evidence]"), info);
      const selected = (await state(frame)).cell;
      expect(rows.some((row) => row.id === selected)).toBe(true);
      await inspect(frame, selected);
      await close(frame, info);
      await click(frame.locator("#frontier-open"), info);
    } else
      await before(
        card.getByRole("button", { name: "No snapshot cells", exact: true }),
        info,
        false,
      );
  }
  const a = registry.models[0],
    b = registry.models.at(-1)!;
  await choose(frame.locator("#frontier-a"), a.id, info);
  await choose(frame.locator("#frontier-b"), b.id, info);
  await expect(frame.locator(".frontier-compare thead")).toContainText(a.name);
  await expect(frame.locator(".frontier-compare thead")).toContainText(b.name);
  const exported = await download(
    page,
    frame.locator("#frontier-export"),
    info,
    "unibench-frontier-registry.json",
  );
  expect(exported.models.map((entry: any) => entry.id).sort()).toEqual(
    registry.models.map((entry) => entry.id).sort(),
  );
});

test("each source-list entry selects its exact report and captured/empty provider map groups export only their rows", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const frame = await boot(page);
  for (const source of fixtureSources) {
    await sources(frame, info);
    await click(frame.locator(`[data-source-open="${source.id}"]`), info);
    expect((await state(frame)).report).toBe(source.id);
    await expect(frame.locator("body")).toHaveAttribute("data-act", "3");
  }
  await sources(frame, info);
  await click(frame.locator('#tool-content [data-open="map"]'), info);
  const all = frame.locator("[data-map-source]");
  const groups = await all.evaluateAll((elements) =>
    [
      elements.find((element) => !element.classList.contains("empty")),
      elements.find((element) => element.classList.contains("empty")),
    ]
      .filter(Boolean)
      .map((element) => ({
        source: element!.getAttribute("data-map-source"),
        provider: element!.getAttribute("data-map-provider"),
      })),
  );
  expect(groups).toHaveLength(2);
  for (const group of groups) {
    await click(
      frame.locator(
        `[data-map-source="${group.source}"][data-map-provider="${group.provider}"]`,
      ),
      info,
    );
    const exported = await download(
      page,
      frame.locator("#export-group"),
      info,
      "unibench-evidence-group.json",
    );
    const expected = fixtureObservations.filter(
      (row) =>
        row.sourceId === group.source &&
        fixtureModels.find((model) => model.id === row.modelId)?.provider ===
          group.provider,
    );
    expect(
      exported.items.map((item: any) => item.observation.id).sort(),
    ).toEqual(expected.map((row) => row.id).sort());
    await click(frame.locator('#tool-content [data-open="map"]'), info);
  }
});

test("inline scanner independently selects A/B, replays, saves, exports and opens both exact observations", async ({
  page,
}, info) => {
  const frame = await boot(page);
  await chapter(frame, 3, info);
  await choose(frame.locator("#report-select"), report, info);
  await click(frame.locator("#lab-show-scanner"), info);
  await expect(frame.locator("#matrix")).not.toBeVisible();
  const ids = fixtureObservations
    .filter((row) => row.sourceId === report && row.benchmarkId === terminal)
    .slice(0, 2)
    .map((row) => row.id);
  expect(ids).toHaveLength(2);
  await choose(
    frame.locator('#protocol-inline [data-scan-side="A"]'),
    ids[0],
    info,
  );
  await choose(
    frame.locator('#protocol-inline [data-scan-side="B"]'),
    ids[1],
    info,
  );
  await click(frame.locator("#inline-lab-rescan"), info);
  await expect(frame.locator("#protocol-inline .scan-table-wrap")).toHaveClass(
    /scan-replay/,
  );
  await click(frame.locator("#inline-lab-pin-pair"), info);
  expect((await state(frame)).pins.sort()).toEqual([...ids].sort());
  const exported = await download(
    page,
    frame.locator("#inline-lab-export-scan"),
    info,
    "unibench-protocol-diff.json",
  );
  expect(exported.observations.map((row: { id: string }) => row.id)).toEqual(
    ids,
  );
  expect(exported.fields).toHaveLength(11);
  for (const id of ids) {
    await click(
      frame.locator(`#protocol-inline [data-lab-inspect="${id}"]`),
      info,
    );
    await inspect(frame, id);
    await close(frame, info);
    // Selecting evidence deliberately updates the current scan's source context.
    await choose(
      frame.locator('#protocol-inline [data-scan-side="A"]'),
      ids[0],
      info,
    );
    await choose(
      frame.locator('#protocol-inline [data-scan-side="B"]'),
      ids[1],
      info,
    );
  }
  await click(frame.locator("#lab-show-matrix"), info);
  await expect(frame.locator("#matrix")).toBeVisible();
  await expect(frame.locator("#protocol-inline")).not.toBeVisible();
});

test("paired evaluation axes, matched points, both original inspectors and saving preserve configuration identity", async ({
  page,
}, info) => {
  const frame = await boot(page);
  await chapter(frame, 3, info);
  await choose(frame.locator("#report-select"), report, info);
  await click(frame.locator('.panel.active [data-open="paired"]'), info);
  await choose(frame.locator("#lab-pair-x"), terminal, info);
  const y = `deepswe-v1-1-resolved-scaffolds-${report}`;
  await choose(frame.locator("#lab-pair-y"), y, info);
  const points = await frame.locator(".paired-point").evaluateAll((elements) =>
    elements.map((element) => ({
      model: element.getAttribute("data-pair-model")!,
      a: element.getAttribute("data-left")!,
      b: element.getAttribute("data-right")!,
    })),
  );
  expect(points).toHaveLength(8);
  for (const point of points) {
    await click(frame.locator(`[data-pair-model="${point.model}"]`), info);
    await expect(frame.locator("#lab-paired-detail")).toContainText(
      fixtureModels.find((model) => model.id === point.model)!.name,
    );
    await expect(frame.locator("#lab-save-paired")).toHaveAttribute(
      "data-a",
      point.a,
    );
    await expect(frame.locator("#lab-save-paired")).toHaveAttribute(
      "data-b",
      point.b,
    );
  }
  const point = points.at(-1)!;
  await click(frame.locator("#lab-save-paired"), info);
  expect((await state(frame)).pins.sort()).toEqual([point.a, point.b].sort());
  for (const id of [point.a, point.b]) {
    await click(
      frame.locator(`#lab-paired-detail [data-lab-inspect="${id}"]`),
      info,
    );
    await inspect(frame, id);
    await close(frame, info);
    await click(frame.locator('.panel.active [data-open="paired"]'), info);
    await choose(frame.locator("#lab-pair-x"), terminal, info);
    await choose(frame.locator("#lab-pair-y"), y, info);
    await click(frame.locator(`[data-pair-model="${point.model}"]`), info);
  }
});

test("all scenario presets and assumptions update transparent formulas, preserve baseline and export evidence", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const frame = await boot(page);
  await chapter(frame, 3, info);
  await choose(frame.locator("#report-select"), report, info);
  expect((await state(frame)).report, "after report select").toBe(report);
  await chapter(frame, 4, info);
  await choose(frame.locator("#metric-select"), terminal, info);
  expect((await state(frame)).report, "after metric select").toBe(report);
  expect((await state(frame)).metric).toBe(terminal);
  await chapter(frame, 7, info);
  expect((await state(frame)).report, "after Scenario navigation").toBe(report);
  for (const preset of ["lean", "verified", "redundant"]) {
    await click(
      frame.locator(`#scenario-studio [data-policy-preset="${preset}"]`),
      info,
    );
    expect((await state(frame)).report, "after preset " + preset).toBe(report);
    const p = (await state(frame)).policy;
    expect(p.items).toBeGreaterThan(0);
    await expect(
      frame.locator('#scenario-studio [data-policy="items"]'),
    ).toHaveValue(String(p.items));
  }
  for (const [key, value] of Object.entries({
    gate: 40,
    items: 7,
    fanout: 2,
    checks: 1,
    retries: 2,
  }))
    await setRange(
      frame.locator(`#scenario-studio [data-policy="${key}"]`),
      value,
      info,
    );
  for (const [key, value] of Object.entries({ seconds: "2.5", usd: "0.07" })) {
    const input = frame.locator(`#scenario-studio [data-policy="${key}"]`);
    await before(input, info);
    await input.fill(value);
    await input.press("Tab");
    expect((await state(frame)).policy[key]).toBe(Number(value));
  }
  await click(frame.locator("#scenario-studio .policy-check"), info);
  expect(
    (await state(frame)).report,
    "conditions label must not select a canvas cell",
  ).toBe(report);
  const result = (await lab(frame)).result;
  const slots = result.blocked
    ? 0
    : Number(result.policy.items) *
      (result.fanout + Number(result.policy.checks));
  expect(result.baseCalls).toBe(slots);
  expect(result.maxCalls).toBe(slots * (Number(result.policy.retries) + 1));
  expect(result.maxUSD).toBeCloseTo(
    result.maxCalls * Number(result.policy.usd),
  );
  await click(frame.locator("#inline-lab-pin-baseline"), info);
  await expect(frame.locator(".policy-delta")).toContainText("PINNED BASELINE");
  await setRange(
    frame.locator('#scenario-studio [data-policy="items"]'),
    8,
    info,
  );
  await expect(frame.locator(".policy-delta")).toContainText("→");
  const exported = await download(
    page,
    frame.locator("#inline-lab-export-policy"),
    info,
    "unibench-routing-policy.json",
  );
  expect(exported.source.id).toBe(report);
  expect(exported.evaluation.id).toBe(terminal);
  expect(exported.assumptions.usd).toBe(0.07);
  await expect(frame.locator("#inline-lab-adjust")).not.toBeVisible();
  await before(frame.locator('#scenario-studio [data-policy="gate"]'), info);
  await click(frame.locator('#scenario-studio [data-open="lab-cohort"]'), info);
  const candidate = frame.locator("#tool-content [data-lab-inspect]").first();
  const id = (await candidate.getAttribute("data-lab-inspect"))!;
  await click(candidate, info);
  await inspect(frame, id);
  await close(frame, info);
  await click(frame.locator('#scenario-studio [data-open="sources"]'), info);
  await expect(frame.locator(".source-list-item")).toHaveCount(
    fixtureSources.length,
  );
});

test("all twelve semantic layers, global visibility and contrast control only presentation", async ({
  page,
}, info) => {
  const frame = await boot(page);
  const initial = await state(frame);
  await click(frame.locator("#semantic-legend"), info);
  const ids = await frame
    .locator("[data-layer]")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-layer")!),
    );
  expect(ids).toHaveLength(12);
  for (const id of ids) {
    const label = frame.locator(`label:has([data-layer="${id}"])`);
    await click(label, info);
    expect((await lab(frame)).layerState[id]).toBe(false);
    await click(label, info);
    expect((await lab(frame)).layerState[id]).toBe(true);
  }
  await click(frame.locator("label:has(#lab-enabled)"), info);
  expect((await lab(frame)).enabled).toBe(false);
  await click(frame.locator("label:has(#lab-enabled)"), info);
  expect((await lab(frame)).enabled).toBe(true);
  await setRange(frame.locator("#lab-strength"), 35, info);
  expect((await lab(frame)).strength).toBeCloseTo(0.35);
  expect((await state(frame)).cell).toBe(initial.cell);
  expect((await state(frame)).report).toBe(initial.report);
});

test("motion, ASCII, typography, isolation and static reading preserve the evidence selection", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const frame = await boot(page);
  const initial = await state(frame);
  await click(frame.locator("#motion-open"), info);
  await click(frame.locator("#motion-toggle"), info);
  expect((await state(frame)).motion).toBe(false);
  await expect(frame.locator("#motion-toggle")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await click(frame.locator("#motion-toggle"), info);
  expect((await state(frame)).motion).toBe(true);
  await expect(frame.locator("#motion-toggle")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  for (const [selector, key] of [
    ["#ascii-toggle", "ascii"],
    ["#text-toggle", "textMotion"],
    ["#isolate-toggle", "isolate"],
  ] as const) {
    const beforeValue = (await state(frame))[key];
    await click(frame.locator(selector), info);
    expect((await state(frame))[key]).toBe(!beforeValue);
    await click(frame.locator(selector), info);
    expect((await state(frame))[key]).toBe(beforeValue);
  }
  await setRange(frame.locator("#intensity"), 25, info);
  expect((await state(frame)).intensity).toBeCloseTo(0.25);
  await click(frame.locator("#reading-toggle"), info);
  await expect(frame.locator("body")).toHaveClass(/read-mode/);
  await expect(frame.locator(".panel[inert]")).toHaveCount(0);
  await click(frame.locator("#motion-open"), info);
  await click(frame.locator("#reading-toggle"), info);
  await expect(frame.locator("body")).not.toHaveClass(/read-mode/);
  expect((await state(frame)).cell).toBe(initial.cell);
  await click(frame.locator("#motion-open"), info);
  await click(frame.locator('#tool-content [data-open="map"]'), info);
  await expect(frame.locator(".map-table")).toBeVisible();
});

test("every recorded provider focuses an observation belonging to that provider", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const frame = await boot(page);
  const names = [
    ...new Set(
      fixtureObservations.map(
        (row) =>
          fixtureModels.find((model) => model.id === row.modelId)!.provider,
      ),
    ),
  ].sort();
  await expect(
    frame.locator("#provider-orbit [data-lab-provider]"),
  ).toHaveCount(names.length);
  for (const provider of names) {
    const control = frame.locator(`[data-lab-provider="${provider}"]`);
    await click(control, info);
    const cell = (await state(frame)).cell;
    const row = fixtureObservations.find((item) => item.id === cell);
    expect(
      fixtureModels.find((model) => model.id === row!.modelId)!.provider,
    ).toBe(provider);
    await expect(control).toHaveAttribute("aria-pressed", "true");
  }
});

test("homepage to dashboard preserves selected evidence, scanner, scenario assumptions and baseline", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  let frame = await boot(page);
  await chapter(frame, 3, info);
  await choose(frame.locator("#report-select"), report, info);
  await click(frame.locator("#lab-show-scanner"), info);
  const ids = fixtureObservations
    .filter((row) => row.sourceId === report && row.benchmarkId === terminal)
    .slice(0, 2)
    .map((row) => row.id);
  await choose(
    frame.locator('#protocol-inline [data-scan-side="A"]'),
    ids[0],
    info,
  );
  await choose(
    frame.locator('#protocol-inline [data-scan-side="B"]'),
    ids[1],
    info,
  );
  await click(frame.locator("#inline-lab-pin-pair"), info);
  await chapter(frame, 7, info);
  await click(frame.locator('[data-policy-preset="verified"]'), info);
  await setRange(
    frame.locator('#scenario-studio [data-policy="items"]'),
    9,
    info,
  );
  await click(frame.locator("#inline-lab-pin-baseline"), info);
  const prior = await frame.evaluate(() =>
    (window as any).__CONTINUUM__.exportSession(),
  );
  expect(prior.lab.scanA).toBe(ids[0]);
  expect(prior.lab.scanB).toBe(ids[1]);
  expect(prior.lab.snapshotA.policy.items).toBe(9);
  await click(frame.locator("#legacy-link"), info);
  // The dashboard opens on its Overview; the journal session continues in the studio.
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "dashboard",
  );
  await (await railButton(page, "Pulse studio")).click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "continuum",
  );
  frame = (await page
    .locator('iframe[title="Frontier Pulse"]')
    .elementHandle()
    .then((handle) => handle!.contentFrame()))!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  const after = await frame.evaluate(() =>
    (window as any).__CONTINUUM__.exportSession(),
  );
  expect(after.lab.scanA).toBe(prior.lab.scanA);
  expect(after.lab.scanB).toBe(prior.lab.scanB);
  expect(after.lab.snapshotA).toEqual(prior.lab.snapshotA);
  expect((await state(frame)).policy.items).toBe(9);
  expect((await state(frame)).pins.sort()).toEqual([...ids].sort());
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
});

test("original evidence inspector opens exact dashboard evidence and official pricing identities", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  let frame = await boot(page);
  const selected = (await state(frame)).cell;
  const row = fixtureObservations.find((item) => item.id === selected)!;
  await click(frame.locator("#inspect-button"), info);
  const evidence = frame.locator("#pulse-evidence");
  await before(evidence, info);
  const target = new URL((await evidence.getAttribute("href"))!, page.url());
  expect(target.searchParams.get("observation")).toBe(selected);
  await evidence.click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "models",
  );
  expect(new URL(page.url()).searchParams.get("observation")).toBe(selected);
  await expect(page.getByRole("dialog")).toContainText(selected);
  await page.goto("/pulse/studio");
  frame = (await page
    .locator('iframe[title="Frontier Pulse"]')
    .elementHandle()
    .then((handle) => handle!.contentFrame()))!;
  await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
  await click(frame.locator("#inspect-button"), info);
  const price = frame.locator("#pulse-pricing");
  await before(price, info);
  expect(
    new URL((await price.getAttribute("href"))!, page.url()).searchParams.get(
      "priceModel",
    ),
  ).toBe(row.modelId);
  await price.click();
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "live",
  );
  expect(new URL(page.url()).searchParams.get("priceModel")).toBe(row.modelId);
});

for (const width of [375, 705, 768]) {
  test(`mobile scene controls, scanner and scenario remain reachable at ${width}px`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 818 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/pulse/studio");
    const frame = (await page
      .locator('iframe[title="Frontier Pulse"]')
      .elementHandle()
      .then((handle) => handle!.contentFrame()))!;
    await expect(frame.locator("body")).toHaveAttribute("data-ready", "true");
    for (let n = 0; n < 8; n++) await chapter(frame, n, info);
    await chapter(frame, 3, info);
    await choose(frame.locator("#report-select"), report, info);
    await click(frame.locator("#lab-show-scanner"), info);
    await before(frame.locator('#protocol-inline [data-scan-side="A"]'), info);
    await click(frame.locator("#inline-lab-rescan"), info);
    const exported = await download(
      page,
      frame.locator("#inline-lab-export-scan"),
      info,
      "unibench-protocol-diff.json",
    );
    expect(exported.fields).toHaveLength(11);
    await chapter(frame, 7, info);
    if (width <= 760) await click(frame.locator("#inline-lab-adjust"), info);
    else await expect(frame.locator("#inline-lab-adjust")).not.toBeVisible();
    await click(frame.locator('[data-policy-preset="lean"]'), info);
    await setRange(
      frame.locator('#scenario-studio [data-policy="items"]'),
      4,
      info,
    );
    await click(frame.locator("#inline-lab-pin-baseline"), info);
    await download(
      page,
      frame.locator("#inline-lab-export-policy"),
      info,
      "unibench-routing-policy.json",
    );
    await info.attach(`mobile-scenario-${width}`, {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
  });
}

test("share view and fullscreen controls retain the selected evidence and expose meaningful feedback", async ({
  page,
  context,
}, info) => {
  const frame = await boot(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await chapter(frame, 4, info);
  const original = await state(frame);
  await click(frame.locator("#motion-open"), info);
  await click(frame.locator("#share-view"), info);
  await expect(frame.locator("#toast")).toContainText("Current view copied");
  const copied = await frame.evaluate(() => navigator.clipboard.readText());
  const params = new URLSearchParams(new URL(copied).hash.slice(1));
  expect(params.get("cell")).toBe(original.cell);
  expect(params.get("report")).toBe(original.report);
  expect(params.has("notes")).toBe(false);
  await click(frame.locator("#fullscreen-toggle"), info);
  // The browser answers a moment later: full screen, or a word that says no.
  await frame.waitForFunction(
    () =>
      document.fullscreenElement ||
      document
        .querySelector("#toast")
        ?.textContent?.includes("Fullscreen is unavailable"),
  );
  const full = await frame.evaluate(() => Boolean(document.fullscreenElement));
  await info.attach("fullscreen-outcome", {
    body: JSON.stringify({ entered: full }),
    contentType: "application/json",
  });
  if (full) {
    await click(frame.locator("#fullscreen-toggle"), info);
    await expect
      .poll(() => frame.evaluate(() => Boolean(document.fullscreenElement)))
      .toBe(false);
  } else
    await expect(frame.locator("#toast")).toContainText(
      "Fullscreen is unavailable",
    );
  expect((await state(frame)).cell).toBe(original.cell);
});

test("remaining story entry buttons, report guides, modal launchers and keyboard shortcuts use their intended destinations", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const frame = await boot(page);
  await click(frame.locator('.panel.active .text-link[data-go="1"]'), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "1");
  for (const source of fixtureSources) {
    await click(
      frame.locator(`#source-guides [data-source="${source.id}"]`),
      info,
    );
    expect((await state(frame)).report).toBe(source.id);
  }
  // The mark leads to the front door; the first chapter's own button leads back.
  await expect(frame.locator(".brand")).toHaveAttribute("href", "/");
  await expect(frame.locator(".brand")).toHaveAttribute("target", "_top");
  await click(frame.locator('.side-index [data-go="0"]'), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "0");
  await click(frame.locator(".nav-scenario"), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "7");
  await click(frame.locator('.panel.active [data-go="0"]'), info);
  await expect(frame.locator("body")).toHaveAttribute("data-act", "0");
  for (const n of [0, 1, 3, 4, 7]) {
    await chapter(frame, n, info);
    const entries = await frame
      .locator(".panel.active [data-open]")
      .evaluateAll((elements) =>
        elements.map((element, index) => ({
          index,
          kind: element.getAttribute("data-open")!,
        })),
      );
    for (const entry of entries) {
      await click(
        frame.locator(".panel.active [data-open]").nth(entry.index),
        info,
      );
      await expect(frame.locator("#dialog-kind")).toHaveAttribute(
        "data-kind",
        entry.kind,
      );
      await close(frame, info);
    }
  }
  await chapter(frame, 0, info);
  const brand = frame.locator(".brand");
  await before(brand, info);
  await brand.focus();
  await brand.press("j");
  await expect(frame.locator("body")).toHaveAttribute("data-act", "1");
  await brand.focus();
  await brand.press("k");
  await expect(frame.locator("body")).toHaveAttribute("data-act", "0");
  await brand.focus();
  await brand.press("b");
  expect((await state(frame)).pins).toContain((await state(frame)).cell);
  await brand.press("i");
  await inspect(frame, (await state(frame)).cell);
  await frame.locator("#dialog-close").press("Escape");
  await brand.focus();
  await brand.press("/");
  await expect(frame.locator("#search-input")).toBeFocused();
  await frame.locator("#search-input").press("Escape");
  await brand.focus();
  await brand.press("Control+k");
  await expect(frame.locator("#search-input")).toBeFocused();
});
