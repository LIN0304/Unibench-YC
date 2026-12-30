import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fixtureObservations } from "../score-fixture";

const deepseek = "deepseek-v4-1-flash-2026-09-10";
const terminal = `terminal-bench-2-1-pass-1-scaffolds-${deepseek}`;
const deepswe = `deepswe-v1-1-resolved-scaffolds-${deepseek}`;

async function openHarness(page: Page) {
  await page.goto("/?view=frontier");
  const release = page.getByTestId("frontier-release-deepseek-v4-1-flash");
  await expect(release).toBeVisible();
  await expect(release).toBeEnabled();
  await release.click({ trial: true });
  await release.click();
  await page.getByLabel("Protocol source report").selectOption(deepseek);
  await page
    .getByLabel("Protocol evaluation", { exact: true })
    .selectOption(terminal);
  await expect(page.getByLabel("Protocol source report")).toHaveValue(deepseek);
  await expect(
    page.getByLabel("Protocol evaluation", { exact: true }),
  ).toHaveValue(terminal);
  await expect(
    page.getByRole("button", { name: "Pin B as A", exact: true }),
  ).toBeEnabled();
  await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
    "data-blocked",
    "false",
  );
}

test("the explicit Frontier workspace opens integrated locally served evidence", async ({
  page,
}) => {
  const errors: string[] = [];
  const remote: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      /^https?:$/.test(url.protocol) &&
      !["127.0.0.1", "localhost"].includes(url.hostname)
    )
      remote.push(url.href);
  });
  await page.goto("/?view=frontier");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Frontier lab",
  );
  await expect(page.locator(".fl-protocol")).toBeAttached();
  await expect(page.locator(".fl-scenario")).toBeAttached();
  await expect(page.locator(".main-content")).toContainText(
    "DeepSeek V4.1 Flash",
  );
  await expect(page.locator(".main-content")).toContainText("GPT-6 Astra");
  await expect(page.locator(".main-content")).toContainText("Claude Fable 5.1");
  expect(errors).toEqual([]);
  expect(remote).toEqual([]);
});

test("eight harnesses retain exact cells, metric selection, pinned A and original-object export", async ({
  page,
}) => {
  await openHarness(page);
  const grid = page.locator(".fl-harness-grid");
  await expect(grid.getByRole("button")).toHaveCount(8);
  await grid.getByRole("button", { name: /^Codex / }).click();
  await expect(page.getByTestId("frontier-observation-b")).toContainText(
    "84.1",
  );
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  await grid.getByRole("button", { name: /^Claude Code / }).click();
  await expect(page.locator(".fl-delta")).toContainText("+3.9 score");
  await expect(page.getByTestId("frontier-observation-a")).toContainText(
    "84.1",
  );
  await page
    .getByLabel("Protocol evaluation", { exact: true })
    .selectOption(deepswe);
  const expected = fixtureObservations.find(
    (row) =>
      row.sourceId === deepseek &&
      row.benchmarkId === deepswe &&
      row.modelId.endsWith("harness-claude-code"),
  )!;
  await expect(page.getByTestId("frontier-observation-b")).toContainText(
    expected.displayValue,
  );
  await expect(page.locator(".fl-delta")).toContainText("Not comparable");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export scan", exact: true }).click();
  const saved = JSON.parse(
    await readFile((await (await download).path())!, "utf8"),
  );
  expect(saved.b).toEqual(expected);
  expect(saved.a).toEqual(
    fixtureObservations.find(
      (row) =>
        row.benchmarkId === terminal && row.modelId.endsWith("harness-codex"),
    ),
  );
  expect(saved.rawDeltaBMinusA).toBeNull();
});

test("cross-report comparisons preserve the baseline and do not invent a shared delta", async ({
  page,
}) => {
  await openHarness(page);
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  const original = await page.getByTestId("frontier-observation-a").innerText();
  await page
    .getByLabel("Protocol source report")
    .selectOption("openai-gpt-6-astra-2026-09-03");
  await expect(page.getByTestId("frontier-observation-a")).toHaveText(
    original,
    { useInnerText: true },
  );
  await expect(page.locator(".fl-delta")).toContainText("Not comparable");
  await expect(
    page.locator(".fl-protocol-row").filter({ hasText: "Source report" }),
  ).toContainText("DIFF");
});

test("scenario arithmetic exports assumptions and empty reports clear previous evidence", async ({
  page,
}) => {
  await openHarness(page);
  await page.getByRole("button", { name: "Lean", exact: true }).click();
  await page.getByLabel("Work items", { exact: true }).fill("5");
  await expect(page.locator(".fl-scenario-totals")).toContainText("5 → 5");
  await page.getByRole("button", { name: "Pin baseline", exact: true }).click();
  await page.getByRole("button", { name: "Redundant", exact: true }).click();
  await expect(page.locator(".fl-scenario-totals")).toContainText("72 → 216");
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export scenario", exact: true })
    .click();
  const saved = JSON.parse(
    await readFile((await (await download).path())!, "utf8"),
  );
  expect(saved.result.baseCalls).toBe(72);
  expect(saved.result.maximumCalls).toBe(216);
  expect(saved.baseline.result.baseCalls).toBe(5);
  expect(saved.formulas.maximumCalls).toContain("retry limit");
  await page
    .getByLabel("Protocol source report")
    .selectOption({ label: "Qwen3.8-Max-0902" });
  await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
    "data-blocked",
    "true",
  );
  await expect(page.locator(".fl-scenario-context")).toContainText(
    "Qwen3.8-Max-0902",
  );
  await expect(page.locator(".fl-scenario-context")).toContainText(
    "No evidence available",
  );
  await expect(page.getByTestId("frontier-observation-b")).toContainText(
    "No matching observation",
  );
});

test("pinned evidence and scenario settings survive workspace navigation", async ({
  page,
}) => {
  await openHarness(page);
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  await page.getByLabel("Work items", { exact: true }).fill("27");
  const original = await page.getByTestId("frontier-observation-a").innerText();
  const nav = page.getByRole("navigation", {
    name: "Workspace navigation",
    exact: true,
  });
  await nav.getByRole("button", { name: "Model scores", exact: true }).click();
  await expect(page.locator(".model-workspace")).toBeVisible();
  await expect(page.locator(".fl-protocol")).not.toBeVisible();
  await nav.getByRole("button", { name: "Frontier lab", exact: true }).click();
  await expect(page.getByTestId("frontier-observation-a")).toHaveText(
    original,
    { useInnerText: true },
  );
  await expect(page.getByLabel("Work items", { exact: true })).toHaveValue(
    "27",
  );
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`frontier controls and reading surfaces remain usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHarness(page);
    await expect(page.locator(".fl-harness-grid button")).toHaveCount(8);
    const audit = await page.evaluate(() => {
      const root = document.querySelector('[data-workspace="frontier"] main')!;
      const visible = [...root.querySelectorAll("*")].filter((element) => {
        const r = element.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          !element.closest("[hidden], .sr-only, [aria-hidden='true']") &&
          getComputedStyle(element).visibility !== "hidden"
        );
      });
      return {
        viewport: document.documentElement.clientWidth,
        width: document.documentElement.scrollWidth,
        small: visible
          .filter(
            (element) =>
              [...element.childNodes].some(
                (node) =>
                  node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
              ) && parseFloat(getComputedStyle(element).fontSize) < 12,
          )
          .map(
            (element) =>
              `${element.className}: ${element.textContent?.slice(0, 45)}`,
          ),
        smallControls: visible
          .filter(
            (element) =>
              element.matches("input,select,button") &&
              parseFloat(getComputedStyle(element).fontSize) < 14,
          )
          .map(
            (element) =>
              element.getAttribute("aria-label") ||
              element.textContent?.slice(0, 45),
          ),
      };
    });
    expect(audit.width).toBeLessThanOrEqual(audit.viewport + 1);
    expect(audit.small).toEqual([]);
    expect(audit.smallControls).toEqual([]);
    await page.getByLabel("Scenario evidence threshold").fill("1000000000");
    await expect(page.getByTestId("frontier-scenario-result")).toHaveAttribute(
      "data-blocked",
      "true",
    );
    if (width === 375 || width === 1440) {
      await page.screenshot({
        path: `artifacts/frontier/scenario-${width}.png`,
        animations: "disabled",
      });
      await page.goto("/?view=frontier");
      // The page itself, not the moment before it.
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.screenshot({
        path: `artifacts/frontier/home-${width}.png`,
        animations: "disabled",
      });
    }
  });
}
