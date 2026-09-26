import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { ReleaseRegistry } from "../../src/lib/frontierLab";
import { fixtureObservations } from "../score-fixture";

const registry: ReleaseRegistry = JSON.parse(
  readFileSync(
    new URL("../../data/frontier/registry.json", import.meta.url),
    "utf8",
  ),
);

async function selectScoredEvidence(page: Page) {
  const release = registry.models.find((entry) =>
    fixtureObservations.some(
      (row) =>
        entry.scoreModelIds.includes(row.modelId) &&
        row.value !== null &&
        Boolean(row.conditions),
    ),
  );
  expect(release, "The fixture must retain a scored release").toBeTruthy();
  const observation = fixtureObservations.find(
    (row) =>
      release!.scoreModelIds.includes(row.modelId) &&
      row.value !== null &&
      Boolean(row.conditions),
  )!;
  const card = page.getByTestId(`frontier-release-${release!.id}`);
  await expect(card).toBeVisible();
  await expect(card).toBeEnabled();
  await card.click({ trial: true });
  await card.click();
  await page
    .getByLabel("Protocol source report", { exact: true })
    .selectOption(observation.sourceId);
  await page
    .getByLabel("Protocol evaluation", { exact: true })
    .selectOption(observation.benchmarkId);
  await page
    .getByLabel("Protocol observation B", { exact: true })
    .selectOption(observation.modelId);
  await expect(
    page.getByTestId("frontier-observation-b").locator("code"),
  ).toHaveText(observation.id);
  await expect(
    page.getByRole("button", { name: "Pin B as A", exact: true }),
  ).toBeEnabled();
  await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
    "data-blocked",
    "false",
  );
}

for (const width of [1024, 1920]) {
  test(`reading mode fills the hero at ${width}px after hiding the data field`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/?view=frontier");
    await page
      .getByRole("checkbox", { name: "Data field", exact: true })
      .uncheck();
    await expect(page.locator(".fl-evidence-field")).toHaveCount(0);
    const widths = await page.locator(".fl-hero").evaluate((hero) => ({
      hero: hero.getBoundingClientRect().width,
      copy: hero.querySelector(".fl-hero-copy")!.getBoundingClientRect().width,
    }));
    expect(Math.abs(widths.hero - widths.copy)).toBeLessThan(1);
  });
}

test("chapter navigation transfers keyboard focus to its destination", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=frontier");
  const scanner = page.getByRole("button", {
    name: "Open the scanner",
    exact: true,
  });
  await scanner.focus();
  await scanner.press("Enter");
  await expect(page.locator("#frontier-protocol")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByLabel("Protocol source report", { exact: true }),
  ).toBeFocused();
  const chapters = page.getByRole("navigation", {
    name: "Frontier lab sections",
    exact: true,
  });
  for (const [label, id] of [
    ["Releases", "frontier-releases"],
    ["Scenario studio", "frontier-scenario"],
    ["Report archive", "frontier-archive"],
  ]) {
    const button = chapters.getByRole("button", { name: new RegExp(label) });
    await button.focus();
    await button.press("Enter");
    await expect(page.locator(`#${id}`)).toBeFocused();
  }
  await page.locator(".fl-report-plane > summary").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".fl-report-plane").first()).toHaveAttribute(
    "open",
    "",
  );
});

test("an unscored release clears B and blocks the workload while keeping pinned A", async ({
  page,
}) => {
  const release = registry.models.find(
    (entry) =>
      !fixtureObservations.some((row) =>
        entry.scoreModelIds.includes(row.modelId),
      ),
  );
  expect(
    release,
    "The registry should exercise verified releases without imported scores",
  ).toBeTruthy();
  await page.goto("/?view=frontier");
  await selectScoredEvidence(page);
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  const original = await page.getByTestId("frontier-observation-a").innerText();
  await page
    .getByRole("textbox", { name: "Search release registry", exact: true })
    .fill(release!.name);
  await page.getByTestId(`frontier-release-${release!.id}`).click();
  await expect(
    page.getByLabel("Selected release evidence state", { exact: true }),
  ).toContainText("Awaiting benchmark evidence");
  await expect(page.locator(".fl-evidence-field")).toHaveCount(0);
  await expect(page.getByTestId("frontier-observation-b")).toContainText(
    "No matching observation",
  );
  await expect(
    page.getByLabel("Protocol source report", { exact: true }),
  ).toHaveValue("");
  await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
    "data-blocked",
    "true",
  );
  await expect(page.getByTestId("frontier-observation-a")).toHaveText(
    original,
    { useInnerText: true },
  );
  await expect(page.getByTestId("frontier-release-dossier")).toContainText(
    "0 numeric",
  );
  await expect(
    page.getByRole("button", { name: "Inspect exact evidence", exact: true }),
  ).toHaveCount(0);
});

test("reactor animation respects manual pause, offscreen state, hidden workspace and reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?view=frontier");
  await selectScoredEvidence(page);
  await page.locator(".fl-hero").scrollIntoViewIfNeeded();
  const field = page.locator(".fl-evidence-field");
  const orbit = page.locator(".fl-reactor-orbit");
  const motion = page.getByRole("checkbox", {
    name: "Scroll motion",
    exact: true,
  });
  await expect(field).toHaveAttribute("data-visible", "true");
  await expect(orbit).toHaveCSS("animation-name", "fl-orbit");
  await motion.uncheck();
  await expect(orbit).toHaveCSS("animation-name", "none");
  await motion.check();
  await expect(orbit).toHaveCSS("animation-name", "fl-orbit");
  await page
    .getByRole("navigation", { name: "Frontier lab sections", exact: true })
    .getByRole("button", { name: /Scenario studio/ })
    .click();
  await expect(field).toHaveAttribute("data-visible", "false");
  await expect(orbit).toHaveCSS("animation-name", "none");
  const nav = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  await nav.getByRole("button", { name: "Model scores", exact: true }).click();
  await expect(field).not.toBeVisible();
  await expect(orbit).toHaveCSS("animation-name", "none");
  await nav.getByRole("button", { name: "Frontier lab", exact: true }).click();
  await page.locator(".fl-hero").scrollIntoViewIfNeeded();
  await expect(field).toHaveAttribute("data-visible", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(motion).not.toBeChecked();
  await expect(orbit).toHaveCSS("animation-name", "none");
  await page.getByRole("button", { name: "Replay scan", exact: true }).click();
  await expect(page.locator(".fl-protocol-row").first()).toHaveCSS(
    "animation-name",
    "none",
  );
});

test("the smallest viewport contains maximum workload values and expanded source details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=frontier");
  await selectScoredEvidence(page);
  for (const [label, value] of [
    ["Work items", "10000"],
    ["Candidate fan-out", "32"],
    ["Validation calls / item", "16"],
    ["Retries / call", "10"],
    ["Assumed seconds / call", "86400"],
    ["Assumed USD / call", "10000"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
    "data-blocked",
    "false",
  );
  await page.getByRole("button", { name: "Pin baseline", exact: true }).click();
  await page.locator(".fl-formulas > summary").click();
  await page.getByTestId("frontier-observation-b").locator("summary").click();
  const overflow = await page.locator(".frontier-lab").evaluate((root) =>
    [
      ...root.querySelectorAll(
        ".fl-packet-path > span, .fl-scenario-totals dd, .fl-baseline p, .fl-observation code, .fl-candidate-list > div",
      ),
    ]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          element.scrollWidth > element.clientWidth + 1
        );
      })
      .map((element) => ({
        text: element.textContent,
        width: element.clientWidth,
        contents: element.scrollWidth,
      })),
  );
  expect(overflow).toEqual([]);
  await page.getByTestId("frontier-scenario-result").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "artifacts/frontier/scenario-max-320.png",
    animations: "disabled",
  });
});
