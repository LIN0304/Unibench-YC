import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function openMonitor(page: Page) {
  await page.goto("/?view=monitor");
  await expect(page.getByTestId("agent-monitor")).toBeVisible();
  await expect(page.locator(".dag-node")).toHaveCount(8);
}
const node = (page: Page, title: string) =>
  page.locator(".dag-node").and(
    page.getByRole("button", {
      name: new RegExp(
        `^Step [0-9]+: ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`,
      ),
    }),
  );
async function chooseSource(page: Page, id: string) {
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await page.getByLabel("Mission source report").selectOption(id);
  await page.getByRole("button", { name: "Close mission setup" }).click();
}
/**
 * Fake timers that move only when the test moves them: installed and held,
 * so a busy machine never adds simulated ticks between two steps of a test
 * (an installed clock otherwise keeps flowing in real time).
 */
async function startClock(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 5000);
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.clock.runFor(100);
}
const inspectorTab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true });

test("monitor generates a versioned plan in setup and inspects output and original source evidence in its dock", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMonitor(page);
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Mission setup" }),
  ).toBeVisible();
  await page
    .locator("#mission-goal")
    .fill("Compare reproducible research evidence for model reasoning.");
  await page.getByLabel("Mission skill template").selectOption("research");
  await page.getByRole("button", { name: "Generate plan" }).click();
  await expect(
    page.getByRole("dialog", { name: "Mission setup" }),
  ).not.toBeVisible();
  await expect(node(page, "Run the analysis")).toBeVisible();
  await expect(
    page.getByRole("tabpanel", { name: "Step", exact: true }),
  ).toContainText("Compare reproducible research evidence");
  await node(page, "Design the analysis").click();
  await expect(
    page.getByRole("tabpanel", { name: "Step", exact: true }),
  ).toContainText("Analysis protocol");
  await inspectorTab(page, "Evidence").click();
  await page.locator(".mission-evidence summary").first().click();
  await expect(page.locator(".mission-evidence details[open]")).toContainText(
    "Publisher-reported",
  );
  expect(errors).toEqual([]);
});

test("monitor guards reports with unsupported step domains while retaining candidate evidence", async ({
  page,
}) => {
  await openMonitor(page);
  await chooseSource(page, "glm-5-3-flash-model-card");
  await expect(
    page.getByRole("button", { name: "Run simulation", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".mission-route-warning")).toContainText(
    "lacks comparative evidence",
  );
  await page
    .locator(".dag-node")
    .filter({ hasText: "No eligible route" })
    .first()
    .click();
  await inspectorTab(page, "Routing").click();
  await expect(page.locator(".mission-candidates")).toContainText(
    "No comparative evidence",
  );
});

test("candidate selection opens evidence and preserves original non-numeric labels", async ({
  page,
}) => {
  await openMonitor(page);
  await chooseSource(page, "claude-fable-5-1-mythos-5-1");
  await inspectorTab(page, "Routing").click();
  await page
    .getByRole("button", {
      name: "Inspect evidence for GPT-5.6 Sol",
      exact: true,
    })
    .click();
  await expect(inspectorTab(page, "Evidence")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("tabpanel", { name: "Evidence", exact: true }),
  ).toContainText("— no tools");
  await expect(
    page.getByRole("tabpanel", { name: "Evidence", exact: true }),
  ).toContainText("No numeric value");
});

test("simulation failure blocks descendants and retry preserves successful predecessors", async ({
  page,
}) => {
  await openMonitor(page);
  await startClock(page);
  await page.clock.runFor(2900);
  await expect(node(page, "Define the question")).toHaveClass(/succeeded/);
  await expect(node(page, "Map the evidence")).toHaveClass(/running/);
  await node(page, "Map the evidence").click();
  await page.getByRole("button", { name: "Inject failure" }).click();
  await expect(node(page, "Map the evidence")).toHaveClass(/failed/);
  await expect(node(page, "Connect the evidence")).toHaveClass(/blocked/);
  await expect(node(page, "Package the handoff")).toHaveClass(/blocked/);
  const bounds = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    command: document.querySelector(".mission-command")!.getBoundingClientRect()
      .right,
  }));
  expect(bounds.document).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.command).toBeLessThanOrEqual(bounds.viewport);
  await page.clock.runFor(3000);
  await expect(node(page, "Connect the evidence")).toHaveClass(/blocked/);
  await page.getByRole("button", { name: "Retry failed step" }).click();
  await page.clock.runFor(16000);
  await expect(page.locator(".dag-node.succeeded")).toHaveCount(8);
  await node(page, "Define the question").click();
  await expect(
    page
      .locator(".step-contract > div")
      .filter({ hasText: "Simulated attempts" }),
  ).toContainText("1");
  await node(page, "Map the evidence").click();
  await expect(
    page
      .locator(".step-contract > div")
      .filter({ hasText: "Simulated attempts" }),
  ).toContainText("2");
});

test("Value mode uses explicit scenario rates and exports retry-inclusive assumptions", async ({
  page,
}) => {
  await openMonitor(page);
  await page
    .getByRole("group", { name: "Mission routing mode" })
    .getByRole("button", { name: "Value", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Scenario rates", exact: true }),
  ).toBeVisible();
  const inputRates = page.getByRole("spinbutton", { name: /input rate$/ });
  const outputRates = page.getByRole("spinbutton", { name: /output rate$/ });
  expect(await inputRates.count()).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await expect(
    page.getByRole("button", { name: "Run simulation", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Scenario rates", exact: true })
    .click();
  for (let i = 0; i < (await inputRates.count()); i++) {
    await inputRates.nth(i).fill("2");
    await outputRates.nth(i).fill("6");
  }
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await startClock(page);
  await page.getByRole("button", { name: "Inject failure" }).click();
  await page.getByRole("button", { name: "Retry failed step" }).click();
  await page.clock.runFor(950);
  await page.getByRole("button", { name: "Pause simulation" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export plan" }).click();
  const plan = JSON.parse(
    await readFile((await (await downloaded).path())!, "utf8"),
  );
  expect(plan.version).toBe("atlas-skills/1.0");
  expect(plan.mode).toBe("value");
  expect(plan.execution).toBe("local simulation only");
  expect(plan.run.find((s: { id: string }) => s.id === "brief").attempts).toBe(
    2,
  );
  expect(plan.assignments).toHaveLength(8);
  for (const assignment of plan.assignments)
    expect(assignment.scenarioCost).toBeCloseTo(0.028);
  await expect(page.locator(".flight-footer")).toContainText("$0.224");
  await expect(page.locator(".flight-footer")).toContainText("$0.056");
});

test("follow execution is explicit and manual node selection stops automatic inspection", async ({
  page,
}) => {
  await openMonitor(page);
  await startClock(page);
  await page
    .getByRole("button", { name: "Follow execution", exact: true })
    .click();
  await page.clock.runFor(2900);
  await expect(node(page, "Map the evidence")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await node(page, "Package the handoff").click();
  await expect(
    page.getByRole("button", { name: "Follow execution", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await page.clock.runFor(4000);
  await expect(node(page, "Package the handoff")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("hidden tabs and an offscreen graph suspend ticks while reduced motion removes packet animation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openMonitor(page);
  await startClock(page);
  await page.clock.runFor(2850);
  await expect(page.locator(".dag-packet")).toHaveCount(0);
  expect(
    await page
      .locator(".mission-dag")
      .evaluate((dag) => dag.getAnimations({ subtree: true }).length),
  ).toBe(0);
  const before = await node(page, "Map the evidence")
    .locator(".dag-node-progress")
    .getAttribute("style");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(6000);
  await expect(
    node(page, "Map the evidence").locator(".dag-node-progress"),
  ).toHaveAttribute("style", before!);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page
    .locator(".mission-flight")
    .evaluate(
      (el) => ((el as HTMLElement).style.transform = "translateY(2000px)"),
    );
  await page.clock.runFor(100);
  await expect(page.getByTestId("agent-monitor")).toHaveAttribute(
    "data-running",
    "false",
  );
  const offscreen = await node(page, "Map the evidence")
    .locator(".dag-node-progress")
    .getAttribute("style");
  await page.clock.runFor(6000);
  await expect(
    node(page, "Map the evidence").locator(".dag-node-progress"),
  ).toHaveAttribute("style", offscreen!);
});

for (const width of [320, 375, 1440]) {
  test(`complete mission topology and readable controls fit their container at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openMonitor(page);
    const audit = await page.getByTestId("agent-monitor").evaluate((root) => {
      const failures: string[] = [];
      for (const el of root.querySelectorAll("*")) {
        const rect = el.getBoundingClientRect();
        if (
          !rect.width ||
          !rect.height ||
          getComputedStyle(el).visibility === "hidden"
        )
          continue;
        const font = parseFloat(getComputedStyle(el).fontSize);
        const ownText = [...el.childNodes].some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
        );
        if (ownText && font < 12)
          failures.push(`${el.tagName}.${el.className}: ${font}`);
        if (el.matches("button, input, select, textarea") && font < 14)
          failures.push(`control ${el.tagName}.${el.className}: ${font}`);
      }
      const graph = root.querySelector(".mission-dag")!.getBoundingClientRect();
      const nodes = [...root.querySelectorAll(".dag-node")].map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
      return {
        failures,
        width: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        graph: {
          left: graph.left,
          right: graph.right,
          top: graph.top,
          bottom: graph.bottom,
        },
        nodes,
      };
    });
    expect(audit.failures).toEqual([]);
    expect(audit.scroll).toBeLessThanOrEqual(audit.width + 1);
    for (const box of audit.nodes) {
      expect(box.left).toBeGreaterThanOrEqual(audit.graph.left - 1);
      expect(box.right).toBeLessThanOrEqual(audit.graph.right + 1);
      expect(box.top).toBeGreaterThanOrEqual(audit.graph.top - 1);
      expect(box.bottom).toBeLessThanOrEqual(audit.graph.bottom + 1);
    }
    if (width === 1440) {
      expect(Math.max(...audit.nodes.map((r) => r.bottom))).toBeLessThan(1000);
      for (const button of [
        "Run simulation",
        "Follow execution",
        "Inject failure",
        "Reset",
        "Export plan",
      ])
        await expect(
          page.getByRole("button", { name: button, exact: true }),
        ).toBeInViewport();
      await expect(page.locator(".mission-inspector-dock")).toBeInViewport({
        ratio: 1,
      });
    }
    if (width !== 320)
      await page.screenshot({
        path: `artifacts/kinetic/monitor-workspace-${width}.png`,
        fullPage: true,
        animations: "disabled",
      });
  });
}

test("monitor uses the cosmic dark ground with equivalent exact evidence", async ({
  page,
}) => {
  // Dark only (the light theme is gone): the command plate is the cosmic
  // surface with the body text tier, and a stored "light" key changes
  // nothing on the dashboard.
  await page.addInitScript(() =>
    localStorage.setItem("unibench-theme-v2", "light"),
  );
  await openMonitor(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const colors = await page.locator(".mission-command").evaluate((el) => ({
    bg: getComputedStyle(el).backgroundColor,
    text: getComputedStyle(el).color,
  }));
  expect(colors.bg).toBe("rgb(13, 11, 10)");
  expect(colors.text).toBe("rgb(230, 224, 218)");
  await node(page, "Define the question").click();
  await expect(
    page.getByRole("tabpanel", { name: "Step", exact: true }),
  ).toContainText("Scope and acceptance contract");
});

test("mobile node details and setup sheets preserve keyboard focus and inspector tab navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  await openMonitor(page);
  const selected = node(page, "Map the evidence");
  await selected.click();
  await expect(
    page.getByRole("dialog", { name: "Step details" }),
  ).toBeVisible();
  await inspectorTab(page, "Step").focus();
  await page.keyboard.press("ArrowRight");
  await expect(inspectorTab(page, "Routing")).toBeFocused();
  await expect(inspectorTab(page, "Routing")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(selected).toBeFocused();
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Mission setup" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Edit mission", exact: true }),
  ).toBeFocused();
});
