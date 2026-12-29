import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import type { ReleaseRegistry } from "../../src/lib/frontierLab";
import {
  fixtureObservations,
  fixtureSources,
  isOpenRelease,
} from "../score-fixture";

const registry: ReleaseRegistry = JSON.parse(
  readFileSync(
    new URL("../../data/frontier/registry.json", import.meta.url),
    "utf8",
  ),
);
// The page lists, counts and exports only what the public can use.
registry.models = registry.models.filter(isOpenRelease);
const deepseek = "deepseek-v4-1-flash-2026-09-10";
const terminal = `terminal-bench-2-1-pass-1-scaffolds-${deepseek}`;
const deepSwe = `deepswe-v1-1-resolved-scaffolds-${deepseek}`;
const byName = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

// A trial action performs Playwright's stable/receives-events checks without
// dispatching the click. The independent hit test records the pre-click surface.
async function beforeAction(control: Locator, info: TestInfo, enabled = true) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  if (await control.evaluate((element) => element.tagName === "LABEL"))
    await expect(control).toHaveText(/\S/);
  else await expect(control).toHaveAccessibleName(/\S/);
  if (enabled) await expect(control).toBeEnabled();
  else await expect(control).toBeDisabled();
  if (enabled) await control.click({ trial: true });
  const surface = await control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const center = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    const interactiveText = [...element.childNodes]
      .filter(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      )
      .flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].map((box) => ({
          left: box.left,
          right: box.right,
        }));
      });
    return {
      label: element.getAttribute("aria-label") || element.textContent?.trim(),
      tag: element.tagName,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      fontSize: parseFloat(style.fontSize),
      opacity: parseFloat(style.opacity),
      overflowX: element.scrollWidth > element.clientWidth + 2,
      uncovered:
        center === element || (center !== null && element.contains(center)),
      textInside: interactiveText.every(
        (box) => box.left >= rect.left - 1 && box.right <= rect.right + 1,
      ),
    };
  });
  expect(surface.x, surface.label).toBeGreaterThanOrEqual(-1);
  expect(surface.y, surface.label).toBeGreaterThanOrEqual(-1);
  expect(surface.x + surface.width, surface.label).toBeLessThanOrEqual(
    surface.viewportWidth + 1,
  );
  expect(surface.y + surface.height, surface.label).toBeLessThanOrEqual(
    surface.viewportHeight + 1,
  );
  expect(surface.width, surface.label).toBeGreaterThanOrEqual(24);
  expect(surface.height, surface.label).toBeGreaterThanOrEqual(24);
  expect(surface.fontSize, surface.label).toBeGreaterThanOrEqual(12);
  expect(surface.opacity, surface.label).toBeGreaterThan(0);
  expect(surface.uncovered, surface.label).toBe(true);
  expect(surface.overflowX, surface.label).toBe(false);
  expect(surface.textInside, surface.label).toBe(true);
  await info.attach(`before-${surface.tag}-${info.attachments.length}`, {
    body: JSON.stringify(surface, null, 2),
    contentType: "application/json",
  });
}

async function act(control: Locator, info: TestInfo) {
  await beforeAction(control, info);
  await control.click();
}

async function capture(page: Page, info: TestInfo, name: string) {
  await info.attach(name, {
    body: await page.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
}

async function downloadJSON(
  page: Page,
  info: TestInfo,
  name: string,
  filename: string,
) {
  const control = byName(page, name);
  await beforeAction(control, info);
  const pending = page.waitForEvent("download");
  await control.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(filename);
  expect(await download.failure()).toBeNull();
  return JSON.parse(await readFileAsync((await download.path())!, "utf8"));
}

async function openFrontier(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard?view=frontier");
  await expect(page.locator(".app-shell")).toHaveAttribute(
    "data-workspace",
    "frontier",
  );
}

async function chooseHarness(page: Page, info: TestInfo) {
  const source = page.getByLabel("Protocol source report", { exact: true });
  await beforeAction(source, info);
  await source.selectOption(deepseek);
  const evaluation = page.getByLabel("Protocol evaluation", { exact: true });
  await beforeAction(evaluation, info);
  await evaluation.selectOption(terminal);
  await expect(page.locator(".fl-harness-grid button")).toHaveCount(8);
}

test("all release cards, provider filters, empty recovery and registry export preserve their exact records", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await openFrontier(page);
  await act(
    byName(page, `Show all ${registry.models.length} release entries`),
    info,
  );
  await expect(page.locator(".fl-release-card")).toHaveCount(
    registry.models.length,
  );
  await capture(page, info, "releases-before-selection");
  for (const release of registry.models) {
    const card = page.getByTestId(`frontier-release-${release.id}`);
    await act(card, info);
    await expect(card).toHaveAttribute("aria-pressed", "true");
    const dossier = page.getByTestId("frontier-release-dossier");
    // The separate provider mark has its own accessible label and may show initials.
    expect(await dossier.locator("h4").evaluate((heading) =>
      [...heading.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent).join("").trim(),
    )).toBe(release.name);
    const source = dossier.getByRole("link", {
      name: "Official release source",
      exact: true,
    });
    await beforeAction(source, info);
    await expect(source).toHaveAttribute("href", release.sourceUrl);
    await expect(source).toHaveAttribute("target", "_blank");
    await expect(source).toHaveAttribute("rel", /noreferrer/);
    expect(new URL(release.sourceUrl).protocol).toBe("https:");
    const expected = fixtureObservations.filter((row) =>
      release.scoreModelIds.includes(row.modelId),
    );
    await expect(dossier).toContainText(
      `${expected.filter((row) => row.value !== null).length} numeric`,
    );
    const inspect = byName(page, "Inspect exact evidence");
    if (expected.length) {
      await act(inspect, info);
      await expect(page.locator("#frontier-protocol")).toBeFocused();
      await expect(
        page.getByLabel("Protocol observation B", { exact: true }),
      ).toHaveValue(release.scoreModelIds[0]);
    } else {
      await expect(inspect).toHaveCount(0);
      await expect(page.getByTestId("frontier-observation-b")).toContainText(
        "No matching observation",
      );
      await beforeAction(byName(page, "Pin B as A"), info, false);
      await beforeAction(byName(page, "Export scan"), info, false);
    }
  }
  await capture(page, info, "releases-after-selection");
  await act(byName(page, "Show featured releases"), info);
  await expect(page.locator(".fl-release-card")).toHaveCount(8);
  const provider = page.getByLabel("Release provider", { exact: true });
  for (const name of [...new Set(registry.models.map((row) => row.provider))]) {
    await beforeAction(provider, info);
    await provider.selectOption(name);
    await expect(page.locator(".fl-release-card")).toHaveCount(
      registry.models.filter((row) => row.provider === name).length,
    );
  }
  await provider.selectOption("");
  const search = page.getByRole("textbox", {
    name: "Search release registry",
    exact: true,
  });
  await beforeAction(search, info);
  await search.fill("no-such-release-qa-contract");
  await expect(page.locator(".fl-release-card")).toHaveCount(0);
  await act(byName(page, "Clear filters"), info);
  await expect(search).toHaveValue("");
  await expect(provider).toHaveValue("");
  await expect(page.locator(".fl-release-card")).toHaveCount(8);
  expect(
    await downloadJSON(
      page,
      info,
      "Export registry",
      "unibench-release-registry.json",
    ),
  ).toEqual(registry);
});

test("every archive disclosure and scanner entry preserves its own source", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await openFrontier(page);
  await act(byName(page, `Open all ${fixtureSources.length} reports`), info);
  await expect(page.locator(".fl-report-plane")).toHaveCount(
    fixtureSources.length,
  );
  await capture(page, info, "archive-before-disclosure");
  for (const source of fixtureSources) {
    const report = page
      .locator(".fl-report-plane")
      .filter({ has: page.getByText(source.name, { exact: true }) });
    const summary = report.locator("summary");
    await expect(report).not.toHaveAttribute("open", "");
    await act(summary, info);
    await expect(report).toHaveAttribute("open", "");
    const original = report.getByRole("link", {
      name: "Read original source",
      exact: true,
    });
    await beforeAction(original, info);
    await expect(original).toHaveAttribute("href", source.url);
    await expect(original).toHaveAttribute("target", "_blank");
    await expect(original).toHaveAttribute("rel", /noreferrer/);
    await act(
      report.getByRole("button", { name: "Inspect in scanner", exact: true }),
      info,
    );
    await expect(page.locator("#frontier-protocol")).toBeFocused();
    await expect(
      page.getByLabel("Protocol source report", { exact: true }),
    ).toHaveValue(source.id);
    await expect(page.locator(".fl-scenario-context")).toContainText(
      source.name,
    );
    await act(summary, info);
    await expect(report).not.toHaveAttribute("open", "");
  }
  await capture(page, info, "archive-after-disclosures");
  await act(byName(page, "Collapse archive"), info);
  await expect(page.locator(".fl-report-plane")).toHaveCount(6);
});

test("all harness and scanner actions expose their before-click state and exact resulting observation", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await openFrontier(page);
  await chooseHarness(page, info);
  await capture(page, info, "scanner-before-harness");
  for (const metricId of [terminal, deepSwe]) {
    const chip = page.locator(".fl-harness-entry button").filter({
      hasText: metricId === terminal ? "Terminal-Bench" : "DeepSWE",
    });
    await act(chip, info);
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    const rows = fixtureObservations.filter(
      (row) => row.sourceId === deepseek && row.benchmarkId === metricId,
    );
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      const options = page
        .getByLabel("Protocol observation B", { exact: true })
        .locator(`option[value="${row.modelId}"]`);
      const label = (await options.textContent())!
        .split(" · ")
        .slice(-2, -1)[0];
      const button = page
        .locator(".fl-harness-grid button")
        .filter({ has: page.getByText(label, { exact: true }) });
      await act(button, info);
      await expect(
        page.getByLabel("Protocol observation B", { exact: true }),
      ).toHaveValue(row.modelId);
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("frontier-observation-b")).toContainText(
        row.displayValue,
      );
    }
  }
  const observation = page.getByLabel("Protocol observation B", {
    exact: true,
  });
  await beforeAction(observation, info);
  const lastRows = fixtureObservations.filter(
    (row) => row.sourceId === deepseek && row.benchmarkId === deepSwe,
  );
  await observation.selectOption(lastRows[0].modelId);
  await act(byName(page, "Pin B as A"), info);
  const pinned = await page.getByTestId("frontier-observation-a").innerText();
  await observation.selectOption(lastRows[1].modelId);
  await expect(page.getByTestId("frontier-observation-a")).toHaveText(pinned, {
    useInnerText: true,
  });
  for (const key of ["a", "b"]) {
    const card = page.getByTestId(`frontier-observation-${key}`);
    await act(card.locator("summary"), info);
    await expect(card.locator("details")).toHaveAttribute("open", "");
    await expect(card.locator("code")).toHaveText(
      lastRows[key === "a" ? 0 : 1].id,
    );
    const source = card.getByRole("link");
    await beforeAction(source, info);
    await expect(source).toHaveAttribute(
      "href",
      fixtureSources.find((row) => row.id === deepseek)!.url,
    );
  }
  const fields = page.locator(".fl-protocol-row");
  await expect(fields).toHaveCount(7);
  for (let index = 0; index < 7; index++) {
    await act(fields.nth(index).locator("summary"), info);
    await expect(fields.nth(index)).toHaveAttribute("open", "");
    await expect(fields.nth(index).locator("div > p")).toHaveCount(2);
  }
  await capture(page, info, "scanner-after-pin-and-expanded-fields");
  await expect(byName(page, "Replay scan")).toHaveCount(0);
  await expect(page.locator(".fl-protocol-row[open]")).toHaveCount(7);
  const scan = await downloadJSON(
    page,
    info,
    "Export scan",
    "unibench-protocol-scan.json",
  );
  expect(scan.a).toEqual(lastRows[0]);
  expect(scan.b).toEqual(lastRows[1]);
  expect(scan.fields).toHaveLength(7);
  await act(byName(page, "Unpin A"), info);
  await expect(byName(page, "Unpin A")).toHaveCount(0);
  await expect(page.locator(".fl-pin-bar")).toContainText(
    "A previews another cell",
  );
});

test("scenario controls, all presets, baseline removal and exported formulas remain inspectable", async ({
  page,
}, info) => {
  await openFrontier(page);
  await chooseHarness(page, info);
  await capture(page, info, "scenario-before-presets");
  for (const [preset, base, max] of [
    ["Lean", 12, 12],
    ["Verified", 36, 72],
    ["Redundant", 72, 216],
  ] as const) {
    await act(byName(page, preset), info);
    await expect(byName(page, preset)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".fl-scenario-totals")).toContainText(
      `${base} → ${max}`,
    );
  }
  for (const [label, value] of [
    ["Work items", "5"],
    ["Candidate fan-out", "3"],
    ["Validation calls / item", "2"],
    ["Retries / call", "1"],
    ["Assumed seconds / call", "17"],
    ["Assumed USD / call", "0.03"],
    ["Scenario evidence threshold", "0"],
  ]) {
    const input = page.getByLabel(label, { exact: true });
    await beforeAction(input, info);
    await input.fill(value);
    await expect(input).toHaveValue(value);
  }
  const conditions = page.getByRole("checkbox", {
    name: /^Require recorded conditions/,
  });
  await act(conditions.locator(".."), info);
  await expect(conditions).not.toBeChecked();
  await act(conditions.locator(".."), info);
  await expect(conditions).toBeChecked();
  await expect(page.locator(".fl-scenario-totals")).toContainText("25 → 50");
  await act(byName(page, "Pin baseline"), info);
  await expect(page.locator(".fl-baseline")).toContainText("25–50 call slots");
  await act(page.locator(".fl-formulas > summary"), info);
  await expect(page.locator(".fl-formulas")).toHaveAttribute("open", "");
  await expect(page.locator(".fl-formulas dl > div")).toHaveCount(7);
  await expect(page.locator(".fl-candidate-list > div")).toHaveCount(8);
  await capture(page, info, "scenario-after-baseline-and-formulas");
  const exported = await downloadJSON(
    page,
    info,
    "Export scenario",
    "unibench-scenario.json",
  );
  expect(exported.assumptions).toMatchObject({
    workItems: 5,
    fanOut: 3,
    validationCalls: 2,
    retryLimit: 1,
    secondsPerCall: 17,
    costPerCall: 0.03,
    requireConditions: true,
  });
  expect(exported.result).toMatchObject({
    baseCalls: 25,
    maximumCalls: 50,
    serialSeconds: [425, 850],
    hypotheticalCost: [0.75, 1.5],
  });
  expect(exported.baseline.result.baseCalls).toBe(25);
  expect(exported.result.qualified).toEqual(
    fixtureObservations.filter(
      (row) => row.sourceId === deepseek && row.benchmarkId === terminal,
    ),
  );
  await act(byName(page, "Remove scenario baseline"), info);
  await expect(page.locator(".fl-baseline")).toHaveCount(0);
  await act(page.locator(".fl-formulas > summary"), info);
  await expect(page.locator(".fl-formulas")).not.toHaveAttribute("open", "");
});

test("every model workspace action on a release opens its exact model identity", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  for (const release of registry.models.filter(
    (entry) => entry.scoreModelIds.length,
  )) {
    await openFrontier(page);
    await page
      .getByRole("textbox", { name: "Search release registry", exact: true })
      .fill(release.name);
    await act(page.getByTestId(`frontier-release-${release.id}`), info);
    await act(byName(page, "Model workspace"), info);
    await expect(page.locator(".app-shell")).toHaveAttribute(
      "data-workspace",
      "models",
    );
    const params = new URL(page.url()).searchParams;
    expect(params.get("model")).toBe(release.scoreModelIds[0]);
    const rows = fixtureObservations.filter(
      (row) => row.modelId === release.scoreModelIds[0],
    );
    if (rows.length) {
      expect(
        rows.some(
          (row) =>
            row.sourceId === params.get("scoreSource") &&
            row.benchmarkId === params.get("scoreMetric"),
        ),
      ).toBe(true);
    } else {
      expect(params.get("scoreTab")).toBe("ledger");
      expect(params.get("ledgerModel")).toBe(release.scoreModelIds[0]);
      await expect(page.locator(".score-ledger")).toContainText(
        "No score observations have been imported",
      );
    }
  }
});

test("every report workspace action on the shared archive opens its own evidence context", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  for (const source of fixtureSources) {
    await openFrontier(page);
    await act(byName(page, `Open all ${fixtureSources.length} reports`), info);
    const report = page
      .locator(".fl-report-plane")
      .filter({ has: page.getByText(source.name, { exact: true }) });
    await act(report.locator("summary"), info);
    await act(
      report.getByRole("button", {
        name: "Open report workspace",
        exact: true,
      }),
      info,
    );
    await expect(page.locator(".app-shell")).toHaveAttribute(
      "data-workspace",
      "models",
    );
    await expect(
      page.getByLabel("Score source report", { exact: true }),
    ).toHaveValue(source.id);
    expect(new URL(page.url()).searchParams.get("scoreSource")).toBe(source.id);
  }
});
