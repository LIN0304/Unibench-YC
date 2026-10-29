import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  amberScan,
  chromeOnDataScan,
  contrastOf,
  cursorShape,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
  weightAudit,
} from "./helpers/audit";

// The Agent monitor, upgraded: every step routed by one declared evaluation
// in one report, with its exact competition rank; the publisher's own report
// flagged; evidence in the Model Card's primitives with each missing kind in
// its own words; a plan that draws once and then only changes colour; edges
// and lineage rings that are legible marks; a run ledger that keeps failed
// attempts; step details that never hide the map on a laptop; nothing that
// loops; and amber only for the selected step, the current tick and the
// primary command.
test.describe.configure({ mode: "parallel" });
test.setTimeout(90_000);

const MONITOR = "/dashboard?view=monitor";
const DEFAULT_SOURCE = "openai-gpt-6-astra-2026-09-03";

async function open(
  page: Page,
  { width = 1440, height = 1000, theme = "dark", still = false } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    (theme) => localStorage.setItem("unibench-theme-v2", theme),
    theme,
  );
  await page.goto(MONITOR);
  await expect(page.getByTestId("agent-monitor")).toBeVisible();
  await expect(page.locator(".dag-node")).toHaveCount(8);
  return errors;
}
const node = (page: Page, index: number) =>
  page.locator(`.dag-node[data-step]`).nth(index);
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true });
async function chooseSource(page: Page, id: string) {
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await page.getByLabel("Mission source report").selectOption(id);
  await page.getByRole("button", { name: "Close mission setup" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
}
/**
 * Fake timers that move only when the test moves them, so a busy machine
 * never adds simulated ticks between two steps of a test.
 */
async function holdClock(page: Page) {
  // Jump ahead far enough that a slow machine cannot overtake the target
  // before the pause lands; nothing is running yet when this is called.
  const now = await page.evaluate(() => Date.now());
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 5000);
}
const arrived = (page: Page) =>
  expect(page.locator(".mission-dag")).toHaveAttribute("data-arrival", "done", {
    timeout: 10_000,
  });

test("each step is routed by one declared evaluation and states its exact rank", async ({
  page,
}) => {
  const errors = await open(page, { still: true });
  const card = page.locator(".mission-inspector-dock .step-route-card");
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    await node(page, i).click();
    // The route card: one model, its rank in the deciding cohort.
    await expect(card.locator(".ev-rank-label")).toHaveText(/^=?1 of \d+$/);
    await tab(page, "Routing").click();
    const head = page.locator(".mission-candidates .routing-head");
    await expect(head.locator(".routing-evaluation")).toHaveCount(1);
    const evaluation = (await head
      .locator(".routing-evaluation [data-verbatim]")
      .textContent())!.trim();
    seen.add(evaluation);
    // Unit and direction are named with the evaluation.
    await expect(head.locator(".routing-scope").first()).toHaveText(
      /^\S.* · (higher|lower) is better · OpenAI GPT-6 Astra release comparison · 3 Sep 2026$/,
    );
    // The routed row is rank 1 of the chart's numeric rows.
    const chart = page.locator(".mission-candidates .ev-cohort");
    const numericRows = await chart
      .locator(".ev-cohort-row:not([data-state])")
      .count();
    await expect(
      chart.locator(".ev-cohort-row[data-current] .ev-cohort-pos"),
    ).toContainText(/^=?1/);
    await expect(card.locator(".ev-rank-label")).toHaveText(
      new RegExp(`of ${numericRows}$`),
    );
    // The node's face names the evaluation beside the rank, so a rank on
    // the map never reads as a rank among all models.
    await expect(node(page, i).locator(".dag-node-rank")).toHaveText(
      new RegExp(
        `^=?1 of ${numericRows}\\s+in ${evaluation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      ),
    );
    // The node's accessible name states the same route.
    await expect(node(page, i)).toHaveAttribute(
      "aria-label",
      new RegExp(
        `^Step ${i + 1}: [^,]+, queued\\. Route: .+ \\(=?1 of ${numericRows}, ${evaluation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
      ),
    );
    await tab(page, "Step").click();
  }
  expect(seen.size).toBeGreaterThanOrEqual(6);
  // Verify decides on a lower-is-better evaluation, and says so.
  await node(page, 6).click();
  await tab(page, "Routing").click();
  await expect(
    page.locator(".routing-head .routing-scope").first(),
  ).toContainText("lower is better");
  await expect(page.locator(".routing-head .ev-unit-note")).toHaveText(
    / lower is better/,
  );
  // A report holding none of a step's declared evaluations asks for one.
  await chooseSource(page, "glm-5-3-flash-model-card");
  await node(page, 2).click();
  await tab(page, "Step").click();
  const choice = page.locator(
    ".mission-inspector-dock .mission-step-inspector .routing-choice",
  );
  await expect(choice).toContainText(
    "No declared evaluation in this report · choose one",
  );
  const select = choice.getByRole("combobox", {
    name: "Deciding evaluation for this step",
  });
  const options = await select
    .locator("option:not([disabled])")
    .allTextContents();
  expect(options.length).toBeGreaterThan(0);
  for (const option of options) expect(option).toMatch(/ · n = \d+/);
  await select.selectOption({ index: 1 });
  await expect(card.locator(".ev-rank-label")).toHaveText(/^=?1 of \d+$/);
  await tab(page, "Routing").click();
  await expect(
    page.locator(".routing-head .routing-scope").last(),
  ).toContainText("Your choice");
  expect(errors).toEqual([]);
});

test("no routing number combines two reports or evaluations", async ({
  page,
}) => {
  await open(page, { still: true });
  // No composite in words anywhere in the instrument (benchmark names that
  // happen to contain such words are verbatim and skipped).
  const words = async () =>
    page.locator(".agent-monitor").evaluate((root) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const rule =
        /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score|routing index|coverage)\b/i;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement!;
        if (parent.closest("[data-verbatim], code, pre, option, .sr-only"))
          continue;
        if (rule.test(n.textContent ?? "")) found.push(n.textContent!.trim());
      }
      return found;
    });
  for (let i = 0; i < 8; i++) {
    await node(page, i).click();
    for (const name of ["Step", "Routing", "Evidence"]) {
      await tab(page, name).click();
      expect(await words(), `step ${i + 1} ${name}`).toEqual([]);
    }
  }
  // The export: one report, one evaluation and one rank per step, nothing
  // else numeric except the reader's own scenario inputs.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export plan" }).click();
  const plan = JSON.parse(
    await readFile((await (await download).path())!, "utf8"),
  );
  expect(plan.version).toBe("atlas-skills/1.0");
  expect(plan.routingVersion).toBe("routing/1");
  const text = JSON.stringify(plan);
  expect(text).not.toMatch(
    /"(capability|coverage|conservativeScore|percentile|index|routingIndex)":/,
  );
  expect(plan.assignments).toHaveLength(8);
  for (const a of plan.assignments) {
    expect(a.sourceId).toBe(DEFAULT_SOURCE);
    expect(typeof a.benchmarkId).toBe("string");
    expect(a.rank.position).toBe(1);
    expect(a.rank.cohortSize).toBeGreaterThanOrEqual(2);
    const declared = plan.steps
      .find((s: { id: string }) => s.id === a.stepId)
      .decidingEvaluations.flatMap(
        (e: { benchmarkIds: string[] }) => e.benchmarkIds,
      );
    expect(declared).toContain(a.benchmarkId);
    expect(a.decidedBy).toMatch(/^declared entry \d$/);
  }
  // The reader's own inputs: a blank workload is missing, never zero, and
  // rates are a draft until applied.
  const footer = page.locator(".flight-footer");
  await expect(footer).toContainText("Plan Unpriced");
  await expect(footer).toContainText("No attempts yet");
  await page
    .getByRole("button", { name: "Scenario rates", exact: true })
    .click();
  const tokens = page.getByRole("spinbutton", {
    name: "Input tokens / step",
    exact: true,
  });
  await tokens.fill("");
  await expect(page.locator(".workload-missing").first()).toContainText(
    "Enter tokens",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(footer).toContainText("Plan Unpriced");
  await page
    .getByRole("button", { name: "Scenario rates", exact: true })
    .click();
  await expect(tokens).toHaveValue("8000");
  await tokens.fill("");
  await page.getByRole("button", { name: "Apply scenario" }).click();
  await expect(footer).toContainText("Plan Enter tokens");
});

test("the publisher's own report is flagged on the route", async ({ page }) => {
  await open(page, { still: true });
  await expect(page.locator(".mission-caveat")).toHaveText(
    "OpenAI's own release comparison; its ranks are publisher-reported.",
  );
  await expect(
    page.locator(".mission-inspector-dock .step-route-card .ev-chip-publisher"),
  ).toHaveText("Report by OpenAI");
  // No chips on the map's nodes.
  await expect(page.locator(".dag-node .ev-chip")).toHaveCount(0);
  await tab(page, "Routing").click();
  const rows = page.locator(".candidate-row");
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < count; i++) {
    const name = await rows.nth(i).locator(".candidate-name").textContent();
    const chip = rows.nth(i).locator(".ev-chip-publisher");
    if (/^GPT-/.test(name!)) await expect(chip).toHaveText("Report by OpenAI");
    else await expect(chip).toHaveCount(0);
  }
  // Another publisher's report routing to a third party's model: no chip on
  // the route, the caveat names that publisher.
  await chooseSource(page, "kimi-k3");
  await expect(page.locator(".mission-caveat")).toHaveText(
    "Moonshot AI's own release comparison; its ranks are publisher-reported.",
  );
  await tab(page, "Step").click();
  await expect(
    page.locator(".mission-inspector-dock .step-route-card .ev-chip-publisher"),
  ).toHaveCount(0);
});

test("evidence rows keep verbatim values and name each missing kind", async ({
  page,
}) => {
  await open(page, { still: true });
  const evidence = page.getByRole("tabpanel", {
    name: "Evidence",
    exact: true,
  });
  const openEvidence = async (model: string) => {
    await tab(page, "Routing").click();
    await page
      .getByRole("button", {
        name: `Inspect evidence for ${model}`,
        exact: true,
      })
      .click();
    await expect(tab(page, "Evidence")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  };
  const noDoubleUnits = async () => {
    for (const text of await evidence
      .locator(".evidence-cell")
      .allTextContents())
      expect(text).not.toMatch(/%\s+%/);
  };
  // Numeric: verbatim, the unit hanging in its lane, a date, a rank.
  await openEvidence("GPT-6 Astra");
  const deciding = evidence.locator(".evidence-cell[data-deciding]");
  await expect(deciding.locator(".evidence-value")).toHaveText("59.3%");
  await expect(deciding.locator(".ev-unit[data-hang]")).toHaveCount(1);
  await expect(deciding).toContainText("3 Sep 2026");
  await expect(deciding.locator(".ev-rank-label")).toHaveText("1 of 4");
  await expect(deciding).toContainText("2 without a number");
  await expect(evidence.locator(".mc-link")).toHaveAccessibleName(
    "GPT-6 Astra model card",
  );
  await noDoubleUnits();
  // Not reported.
  await openEvidence("Claude Fable 5.1");
  const missing = evidence
    .locator('.evidence-cell[data-state="not-reported"]')
    .first();
  await expect(missing).toContainText("No numeric value · Not reported");
  await expect(
    missing.locator('.ev-mark[data-state="not-reported"]'),
  ).toHaveCount(1);
  await expect(missing.locator(".evidence-value")).toHaveCount(0);
  await noDoubleUnits();
  // Plotted without a number.
  await chooseSource(page, "gemini-3-8-flash-flash-cyber");
  await node(page, 6).click();
  await openEvidence("Claude Fable 5");
  const plotted = evidence
    .locator('.evidence-cell[data-state="unlabeled-chart-point"]')
    .first();
  await expect(plotted).toContainText(
    "No numeric value · Plotted without a number",
  );
  await expect(
    plotted.locator('.ev-mark[data-state="unlabeled-chart-point"]'),
  ).toHaveCount(1);
  // Not applicable keeps the report's own words.
  await chooseSource(page, "nvidia-nemotron-3-ultra");
  await node(page, 1).click();
  await openEvidence("GLM-5.1");
  const na = evidence
    .locator('.evidence-cell[data-state="not-applicable"]')
    .first();
  await expect(na).toContainText("No numeric value · N/A (max 256K)");
  await expect(na.locator('.ev-mark[data-state="not-applicable"]')).toHaveCount(
    1,
  );
  // Undated reports say so; no ISO dates are printed.
  await chooseSource(page, "claude-fable-5-1-mythos-5-1");
  await node(page, 0).click();
  await openEvidence("GPT-5.6 Sol");
  await expect(evidence).toContainText("— no tools");
  await expect(evidence.locator(".evidence-cell").first()).toContainText(
    "Undated",
  );
  const visible = await page.locator(".mission-instrument").evaluate((root) => {
    const found: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if (
        /\b20\d\d-\d\d-\d\d\b/.test(n.textContent ?? "") &&
        !n.parentElement!.closest("code, pre, details:not([open])")
      )
        found.push(n.textContent!);
    return found;
  });
  expect(visible).toEqual([]);
  // Targets: the conditions disclosure and the report link are at least 32px.
  const small = await page.locator(".mission-instrument").evaluate((root) =>
    [
      ...root.querySelectorAll(
        ".inspector-section-meta a, .evidence-cell summary, .routing-method summary",
      ),
    ]
      .filter((el) => (el as HTMLElement).offsetParent)
      .map((el) => el.getBoundingClientRect().height)
      .filter((h) => h < 32),
  );
  expect(small).toEqual([]);
});

test("the plan draws once and never redraws when a step changes state", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const rail = (name: string) =>
    page
      .getByRole("navigation", { name: "Workspace navigation", exact: true })
      .getByRole("button", { name, exact: true });
  // Every animation that starts inside the monitor from now on.
  const recordStarts = () =>
    page.evaluate(() => {
      const w = window as unknown as { __starts: string[] };
      w.__starts = [];
      document.addEventListener(
        "animationstart",
        (event) => {
          const target = event.target as Element;
          if (target.closest?.(".agent-monitor"))
            w.__starts.push(
              `${event.animationName} on ${target.getAttribute("class") ?? target.tagName}`,
            );
        },
        true,
      );
    });
  const starts = () =>
    page.evaluate(() => (window as unknown as { __starts: string[] }).__starts);

  // First visit from the rail: App mounts the monitor hidden a moment before
  // it shows it. The page's blocks rise and the plan draws once, and the
  // first frame that shows the map already has its final layout.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard");
  await expect(rail("Agent monitor")).toBeVisible();
  // The monitor loads on first visit: pointing at its rail button loads it,
  // so the click below mounts it hidden before showing it, as above.
  await rail("Agent monitor").hover();
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __unibenchLazy?: { loaded: (view: string) => boolean };
        }
      ).__unibenchLazy?.loaded("monitor") === true,
  );
  await recordStarts();
  // Each distinct layout (mode and map height) seen in an animation frame
  // while the map is shown, for 4s from the click, and what the map was
  // doing in the first of those frames.
  await page.evaluate(() => {
    const w = window as unknown as {
      __layouts: string[];
      __firstFrame: { arrival?: string; animation: string } | null;
    };
    w.__layouts = [];
    w.__firstFrame = null;
    const until = performance.now() + 4000;
    const tick = (now: number) => {
      const host = document.querySelector<HTMLElement>(".mission-graph-host");
      if (host && !host.closest("[hidden]")) {
        const dagEl = host.querySelector<HTMLElement>(".mission-dag")!;
        const dag = dagEl.getBoundingClientRect();
        const entry = `${host.dataset.layout} ${Math.round(dag.height)}`;
        if (w.__layouts.at(-1) !== entry) w.__layouts.push(entry);
        w.__firstFrame ??= {
          arrival: dagEl.dataset.arrival,
          animation: getComputedStyle(host.querySelector(".dag-node")!)
            .animationName,
        };
      }
      if (now < until) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await rail("Agent monitor").click();
  await arrived(page);
  await page.waitForTimeout(500);
  const layouts = await page.evaluate(
    () => (window as unknown as { __layouts: string[] }).__layouts,
  );
  expect(new Set(layouts).size, layouts.join(" → ")).toBe(1);
  expect(layouts[0]).toMatch(/^folded /);
  const first = await starts();
  // (Both blocks are bracketed cosmic panels: .cs-bracketed.)
  expect(first).toContain("mo-rise on mission-command cs-bracketed reveal-in");
  expect(first).toContain("mo-rise on mission-flight cs-bracketed reveal-in");
  // The plan arrives with them: its first shown frame is mid-arrival.
  expect(
    await page.evaluate(
      () => (window as unknown as { __firstFrame: unknown }).__firstFrame,
    ),
  ).toEqual({ arrival: "pending", animation: "mn-arrive-fade" });
  expect(
    await page
      .locator(".agent-monitor")
      .evaluate((el) => el.getAttributeNames()),
  ).not.toContain("data-returning");

  // The first arrival draws, then the map rests.
  const probe = () =>
    [
      ...document.querySelectorAll(
        ".dag-node, .dag-edge, .dag-edge > path, .dag-lineage-edge, .dag-node-state svg",
      ),
    ].map((el) => {
      let opacity = 1;
      for (let n: Element | null = el; n; n = n.parentElement)
        opacity *= parseFloat(getComputedStyle(n).opacity);
      const arriving = el
        .getAnimations()
        .some((a) =>
          /^(mn-arrive|dag-lineage-draw|dag-check)/.test(
            (a as CSSAnimation).animationName ?? "",
          ),
        );
      const dash = getComputedStyle(el).strokeDashoffset;
      return { opacity, arriving, dash };
    });
  const settled = (frames: { value: ReturnType<typeof probe> }[]) => {
    for (const frame of frames)
      for (const item of frame.value) {
        expect(item.opacity).toBe(1);
        expect(item.arriving).toBe(false);
        expect(["0px", "0", "none", ""]).toContain(item.dash);
      }
  };
  // Run until the first edges lead into completed steps: they change
  // colour only.
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await expect(page.locator(".dag-edge.succeeded")).not.toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(page.locator(".dag-edge.running").first()).toBeVisible();
  await page.getByRole("button", { name: "Pause simulation" }).click();
  // A selection made now draws its lineage once; a completed step has
  // settled its check.
  await node(page, 5).click();
  await expect(page.locator(".dag-lineage-edge")).not.toHaveCount(0);
  await expect(page.locator(".dag-node.succeeded")).not.toHaveCount(0);
  await expect(page.locator(".dag-node.is-fresh")).toHaveCount(0);
  await expect
    .poll(() =>
      page
        .locator(".mission-dag")
        .evaluate((dag) => dag.getAnimations({ subtree: true }).length),
    )
    .toBe(0);

  // Revisit: the view is kept mounted and hidden, and shows exactly as it
  // was left. Nothing in it starts an animation: not the blocks, not the
  // lineage of the moved selection, not a completed step's check.
  await rail("Overview").click();
  await expect(page.locator(".agent-monitor")).not.toBeVisible();
  await recordStarts();
  await rail("Agent monitor").click();
  await expect(page.locator(".agent-monitor")).toBeVisible();
  settled(await sampleFrames(page, probe, { every: 50, for: 1000 }));
  expect(await starts()).toEqual([]);
  await expect(page.locator(".mission-dag")).toHaveAttribute(
    "data-arrival",
    "done",
  );

  // Reset: no arrival replays.
  settled(
    await sampleFrames(page, probe, {
      every: 50,
      for: 1000,
      trigger: () =>
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            ".mission-run-controls button",
          ),
        ]
          .find((b) => b.textContent?.trim() === "Reset")!
          .click(),
    }),
  );
  await expect(page.locator(".dag-node.queued")).toHaveCount(8);
  // A new plan arrives once.
  await page.getByRole("button", { name: "Edit mission", exact: true }).click();
  await page
    .locator("#mission-goal")
    .fill("Compare research evidence for reasoning.");
  await page.getByLabel("Mission skill template").selectOption("research");
  await page.getByRole("button", { name: "Generate plan" }).click();
  await arrived(page);
});

test("dependency edges are legible with real gutters in both themes", async ({
  page,
}) => {
  for (const width of [1440, 1920]) {
    await open(page, { width, still: true });
    const geometry = await page.locator(".mission-dag").evaluate((dag) => ({
      layout: dag.parentElement!.getAttribute("data-layout"),
      lengths: [...dag.querySelectorAll<SVGPathElement>(".dag-edge-line")].map(
        (p) => p.getTotalLength(),
      ),
      nodes: [...dag.querySelectorAll(".dag-node")].map((n) => {
        const r = n.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    }));
    expect(geometry.layout).toBe("folded");
    expect(geometry.lengths).toHaveLength(8);
    for (const length of geometry.lengths)
      expect(length).toBeGreaterThanOrEqual(48);
    // Node boxes never intersect, and no node's text runs into another node.
    for (const [i, a] of geometry.nodes.entries())
      for (const b of geometry.nodes.slice(i + 1))
        expect(
          a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top,
        ).toBe(true);
    expect(
      await overlaps(page, ".mission-dag", {
        marks: ".dag-node",
        texts: ".dag-node",
      }),
    ).toEqual([]);
    for (const theme of ["dark"] as const) {
      await page.evaluate(
        (t) => (document.documentElement.dataset.theme = t),
        theme,
      );
      for (const selector of [".dag-edge-line", ".dag-edge-head"]) {
        const { min } = await contrastOf(page, `.mission-dag ${selector}`, {
          part: "stroke",
        });
        expect(min, `${selector} ${theme} ${width}`).toBeGreaterThanOrEqual(3);
      }
    }
  }
  // No page-level horizontal scroll from 320 to 1920, and no run control
  // or report name past the panels (MO-7).
  for (const width of [320, 390, 768, 1024, 1300, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
      .toBe(true);
    const outside = await page.evaluate(() => {
      const flight = document
        .querySelector(".mission-flight")!
        .getBoundingClientRect();
      const plate = document
        .querySelector(".mission-command")!
        .getBoundingClientRect();
      const out: string[] = [];
      for (const el of document.querySelectorAll(
        ".mission-run-controls button",
      )) {
        const r = el.getBoundingClientRect();
        if (r.left < flight.left - 0.5 || r.right > flight.right + 0.5)
          out.push(`control ${el.textContent}`);
      }
      const name = document.querySelector(
        ".mission-source strong",
      ) as HTMLElement;
      const r = name.getBoundingClientRect();
      if (
        r.right > plate.right + 0.5 ||
        name.scrollHeight > name.clientHeight + 1
      )
        out.push("source name cut");
      return out;
    });
    expect(outside, `${width}px`).toEqual([]);
  }
});

test("the run ledger keeps failed attempts beside their retries", async ({
  page,
}) => {
  await open(page);
  await holdClock(page);
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.clock.runFor(100);
  await page.clock.runFor(2900);
  await page.locator('.dag-node[data-step="evidence"]').click();
  await page.getByRole("button", { name: "Inject failure" }).click();
  await page.clock.runFor(900);
  // While the failure stands, its descendants wait. The clock stands still,
  // so an open wait is a bracket at the tick it began and the word
  // "waiting": it never runs on into ticks that have not happened.
  for (const id of ["data", "integrate", "verify", "handoff"]) {
    const wait = page.locator(
      `.run-ledger-lane[data-step="${id}"] .run-ledger-bar.is-blocked[data-open]`,
    );
    await expect(wait).toHaveCount(1);
    await expect(wait.locator(".run-ledger-bracket")).toHaveCount(1);
    await expect(wait.locator(".run-ledger-wait")).toHaveText("waiting");
    // The attempt log says the same in the present tense: it is still open.
    await expect(
      page.locator(`.run-ledger-log tbody tr[data-step="${id}"]`),
    ).toContainText(/From 3\s*Waiting on a failed step/);
  }
  // Marks in the ledger never cover one another or a label: the amber
  // cursor breaks around the failed attempt's slash, each wait's bracket
  // and every bar that reaches the current tick.
  const ledgerClear = () =>
    page.locator(".run-ledger").evaluate((ledger) => {
      const rect = (el: Element) => el.getBoundingClientRect();
      const cursors = [...ledger.querySelectorAll(".run-ledger-cursor")].map(
        rect,
      );
      const marks = [
        ...ledger.querySelectorAll(
          ".run-ledger-cap, .run-ledger-bracket, .run-ledger-bar, .run-ledger-attempt, .run-ledger-wait",
        ),
      ].map((el) => ({ name: el.getAttribute("class"), r: rect(el) }));
      const hits: string[] = [];
      for (const c of cursors)
        for (const m of marks) {
          const x = Math.min(c.right, m.r.right) - Math.max(c.left, m.r.left);
          const y = Math.min(c.bottom, m.r.bottom) - Math.max(c.top, m.r.top);
          if (x > 0.25 && y > 0.25) hits.push(`cursor × ${m.name}`);
        }
      // An open wait ends at the current tick, never past the cursor.
      const at = cursors.length ? Math.min(...cursors.map((c) => c.left)) : 0;
      for (const wait of ledger.querySelectorAll(
        ".run-ledger-bar[data-open].is-blocked",
      ))
        if (rect(wait).right > at + 1) hits.push("open wait past the clock");
      return { cursors: cursors.length, hits };
    });
  const holding = await ledgerClear();
  expect(holding.cursors).toBeGreaterThan(8);
  expect(holding.hits).toEqual([]);
  expect(
    await overlaps(page, ".run-ledger", {
      marks:
        ".run-ledger-cursor, .run-ledger-cap, .run-ledger-bracket, .run-ledger-bar",
      texts:
        ".run-ledger-attempt, .run-ledger-wait, .run-ledger-name, .run-ledger-head",
    }),
  ).toEqual([]);
  // The failed attempt is drawn in the failure's own ink.
  const failedInk = await page
    .locator('.run-ledger-lane[data-step="evidence"] .run-ledger-bar.is-failed')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  const negative = await page.evaluate(
    () =>
      getComputedStyle(document.querySelector(".mission-phase.is-failed")!)
        .color,
  );
  expect(failedInk).toBe(negative);
  // Retry, the action to take now, is the amber command; the disabled
  // Resume is neutral.
  await expect(
    page.getByRole("button", { name: "Retry failed step" }),
  ).toHaveClass(/mission-primary/);
  await expect(
    page.getByRole("button", { name: /^(Resume|Run) simulation$/ }),
  ).not.toHaveClass(/mission-primary/);
  await page.getByRole("button", { name: "Retry failed step" }).click();
  await page.clock.runFor(950);
  await page.getByRole("button", { name: "Pause simulation" }).click();
  const lane = page.locator('.run-ledger-lane[data-step="evidence"]');
  const bars = lane.locator(".run-ledger-bar");
  await expect(bars).toHaveCount(2);
  await expect(bars.nth(0)).toHaveClass(/is-failed/);
  await expect(bars.nth(1)).toHaveAttribute("data-attempt", "2");
  await expect(lane.locator(".run-ledger-attempt")).toHaveText("attempt 2");
  expect((await ledgerClear()).hits).toEqual([]);
  // The failed bar ends before the retry begins: beside it, not under it.
  const [failed, retry] = await bars.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect()),
  );
  expect(failed.right).toBeLessThanOrEqual(retry.left);
  // Released in the tick they began, the waits took no simulated time: they
  // leave the lanes and stay in the attempt log.
  await expect(page.locator(".run-ledger-bar.is-blocked")).toHaveCount(0);
  // The same record as a table, always on the page (no disclosure).
  await expect(page.locator(".run-ledger-log details")).toHaveCount(0);
  await expect(page.locator(".run-ledger-log table")).toBeVisible();
  await expect(
    page.locator('.run-ledger-log tbody tr[data-step="evidence"]'),
  ).toHaveCount(2);
  await expect(
    page.locator('.run-ledger-log tbody tr[data-step="evidence"]').first(),
  ).toContainText("Failed");
  await expect(
    page.locator('.run-ledger-log tbody tr[data-step="data"]'),
  ).toContainText("Wait");
  // Released by the retry, the wait is over: the past tense, and the one
  // tick it spanned.
  await expect(
    page.locator('.run-ledger-log tbody tr[data-step="data"]'),
  ).toContainText(/3\s*Waited on a failed step until the retry/);
  // The axis: ticks where the scale puts them, words below, and a rule
  // that runs on to the flight panel's right edge.
  const axis = await page.locator(".run-ledger-axis").evaluate((axis) => {
    const head = axis.querySelector(".ev-head")!;
    const scale = axis.querySelector(".ev-head-scale")!.getBoundingClientRect();
    const max = Number(head.getAttribute("data-scale-max"));
    const ticks = [...axis.querySelectorAll<HTMLElement>(".ev-head-tick")].map(
      (t) => ({
        x: t.getBoundingClientRect().left,
        value: Number(t.textContent),
      }),
    );
    const after = getComputedStyle(
      axis.querySelector(".ev-head-scale")!,
      "::after",
    );
    const flight = document
      .querySelector(".mission-flight")!
      .getBoundingClientRect();
    return {
      words: head.querySelector(".ev-head-words")!.textContent,
      scale: { left: scale.left, width: scale.width, right: scale.right },
      max,
      ticks,
      ruleEnd: scale.right + parseFloat(after.width),
      flightRight: flight.right,
    };
  });
  expect(axis.words).toBe(
    "simulated ticks · 1 tick = 900 ms of local simulation, not model runtime",
  );
  for (const tick of axis.ticks)
    expect(
      Math.abs(
        tick.x - (axis.scale.left + (tick.value / axis.max) * axis.scale.width),
      ),
    ).toBeLessThanOrEqual(1);
  expect(axis.ruleEnd).toBeGreaterThanOrEqual(axis.flightRight - 1);
  // While paused the ledger holds still.
  const widths = () =>
    [...document.querySelectorAll(".run-ledger-bar")].map(
      (el) => el.getBoundingClientRect().width,
    );
  const before = await page.evaluate(widths);
  await page.clock.runFor(3000);
  expect(await page.evaluate(widths)).toEqual(before);
  // The log is never a scroller: its words wrap, so at every phone width
  // each column, header and value is whole inside the panel.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const log = await page.locator(".run-ledger-log").evaluate((log) => {
      const box = log.getBoundingClientRect();
      const table = log.querySelector("table")!;
      const cut = [...table.querySelectorAll("th, td")]
        .filter((cell) => {
          const r = cell.getBoundingClientRect();
          return r.left < box.left - 0.5 || r.right > box.right + 0.5;
        })
        .map((cell) => cell.textContent);
      // (The table's caption is for screen readers: a 1px clipped box.)
      const scrollers = [log, ...log.querySelectorAll("*")]
        .filter(
          (el) =>
            !el.matches(".sr-only") && el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => el.tagName);
      return {
        cut,
        scrollers,
        page: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(log, `attempt log at ${width}`).toEqual({
      cut: [],
      scrollers: [],
      page: 0,
    });
  }
});

test("on a laptop the step details sit below the map without a modal", async ({
  page,
}) => {
  // 1300: the details dock from the first paint and never flip to a sheet.
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __presentations: string[] }).__presentations = seen;
    new MutationObserver(() => {
      const el = document.querySelector("[data-testid='agent-monitor']");
      const value = el?.getAttribute("data-presentation");
      if (value && seen.at(-1) !== value) seen.push(value);
    }).observe(document, { subtree: true, attributes: true, childList: true });
  });
  await open(page, { width: 1300 });
  await page.waitForTimeout(600);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __presentations: string[] }).__presentations,
    ),
  ).toEqual(["dock"]);
  await expect(page.locator(".mission-inspector-dock")).toBeVisible();

  // 1440: the dock beside the map leads with the route card, fully in view
  // on arrival; the run ledger runs across the panel under both, leaving no
  // empty cell. A view with more below fades and says so in words; nothing
  // is cut at the dock's foot without that sign.
  await open(page, { width: 1440, still: true });
  const dock = page.locator(".mission-inspector-dock");
  const geometry = await page.evaluate(() => {
    const box = (s: string) =>
      document.querySelector(s)!.getBoundingClientRect();
    const panel = [
      ...document.querySelectorAll<HTMLElement>(
        ".mission-inspector-dock .inspector-panel",
      ),
    ].find((p) => !p.hidden)!;
    return {
      card: box(".mission-inspector-dock .step-route-card"),
      panel: panel.getBoundingClientRect(),
      ledger: box(".run-ledger"),
      flight: box(".mission-flight"),
      dock: box(".mission-inspector-dock"),
    };
  });
  expect(geometry.card.top).toBeGreaterThanOrEqual(geometry.panel.top);
  expect(geometry.card.bottom).toBeLessThanOrEqual(geometry.panel.bottom);
  expect(geometry.ledger.top).toBeGreaterThanOrEqual(geometry.dock.bottom - 1);
  expect(geometry.ledger.left).toBeLessThanOrEqual(geometry.flight.left + 2);
  expect(geometry.ledger.right).toBeGreaterThanOrEqual(
    geometry.flight.right - 2,
  );
  const cue = async () =>
    dock.evaluate((root) => {
      const panel = [
        ...root.querySelectorAll<HTMLElement>(".inspector-panel"),
      ].find((p) => !p.hidden)!;
      return {
        below: panel.scrollHeight - panel.scrollTop - panel.clientHeight,
        more: panel.hasAttribute("data-more"),
        mask: getComputedStyle(panel).maskImage,
        words:
          root.querySelector(".inspector-more")?.textContent?.trim() ?? null,
      };
    });
  for (const name of ["Step", "Routing", "Evidence"]) {
    await tab(page, name).click();
    const state = await cue();
    if (state.below > 4) {
      expect(state.more, name).toBe(true);
      expect(state.mask, name).toContain("gradient");
      expect(state.words, name).toBe("More below");
    } else expect(state.more, name).toBe(false);
  }
  // The words scroll on; at the end the fade and the words leave. Pressed
  // from the keyboard to the end, they hand focus to the view they scroll
  // before they go, and the next Tab walks that view's own controls.
  await tab(page, "Evidence").click();
  const walk = await pressMoreToTheEnd(page);
  expect(walk.presses).toBeGreaterThan(0);
  expect(walk.focus).toBe("panel");
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => {
      const panel = document.activeElement?.closest(".inspector-panel");
      return Boolean(panel && !panel.hasAttribute("hidden"));
    }),
  ).toBe(true);
  await dock
    .locator(".inspector-panel:not([hidden])")
    .evaluate((p) => p.scrollTo({ top: 0 }));
  await page.getByRole("button", { name: "More below" }).click();
  await dock
    .locator(".inspector-panel:not([hidden])")
    .evaluate((p) => p.scrollTo({ top: p.scrollHeight }));
  await expect(
    dock.locator(".inspector-panel:not([hidden])"),
  ).not.toHaveAttribute("data-more", "");
  await expect(page.getByRole("button", { name: "More below" })).toHaveCount(0);

  // 1024: the monitor is 960px wide, so the details dock beside the map;
  // either way nothing modal covers it.
  await open(page, { width: 1024, still: true });
  await node(page, 3).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator(".mission-dag")).toBeVisible();
  expect(await page.locator(".dag-lineage-edge").count()).toBeGreaterThan(0);
  await expect(
    page.getByRole("complementary", { name: "Mission inspector" }),
  ).toContainText("Build the data layer");
  // 860: the details sit below the map, inline and never modal.
  await page.setViewportSize({ width: 860, height: 1000 });
  await expect(page.getByTestId("agent-monitor")).toHaveAttribute(
    "data-presentation",
    "inline",
  );
  await node(page, 3).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  const inline = page.locator(".mission-inspector-inline");
  const dag = await page.locator(".mission-dag").boundingBox();
  const details = await inline.boundingBox();
  expect(details!.y).toBeGreaterThanOrEqual(dag!.y + dag!.height);
  await expect(inline).toContainText("Build the data layer");
  await page.getByRole("button", { name: /Details below/ }).click();
  await expect(
    inline.getByRole("heading", { name: "Step details", level: 2 }),
  ).toBeFocused();
  expect(await page.locator(".dag-lineage-edge").count()).toBeGreaterThan(0);

  // 390: in the phone sheet, a modal dialog, the same walk keeps focus
  // inside the dialog.
  await open(page, { width: 390, height: 844, still: true });
  await page.locator('.dag-node[data-step="data"]').click();
  const sheet = page.getByRole("dialog", { name: "Step details" });
  await expect(sheet).toBeVisible();
  const phone = await pressMoreToTheEnd(page);
  expect(phone.presses).toBeGreaterThan(0);
  expect(phone.focus).toBe("panel");
  expect(phone.inDialog).toBe(true);
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest("dialog[open]")),
    ),
  ).toBe(true);
});

/**
 * Focus "More below" and press it from the keyboard until it leaves; then
 * say where focus is: on the view it scrolled, elsewhere, or dropped.
 */
async function pressMoreToTheEnd(page: Page) {
  const more = page.locator(".inspector-more:visible");
  await expect(more).toHaveCount(1);
  await more.focus();
  let presses = 0;
  while ((await more.count()) && presses < 20) {
    await page.keyboard.press("Enter");
    presses += 1;
    // Reduced motion scrolls at once; the view reads its end on the next
    // scroll event.
    await page.waitForTimeout(120);
  }
  await expect(more).toHaveCount(0);
  return page.evaluate((presses) => {
    const active = document.activeElement;
    return {
      presses,
      focus: active?.matches(".inspector-panel:not([hidden])")
        ? "panel"
        : active === document.body
          ? "dropped"
          : (active?.className ?? "none"),
      inDialog: Boolean(active?.closest("dialog[open]")),
    };
  }, presses);
}

test("nothing loops while the simulation runs or pauses", async ({ page }) => {
  await open(page);
  await arrived(page);
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.waitForTimeout(3000);
  const infinite = () =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations === Infinity)
      .map((a) => (a as CSSAnimation).animationName ?? "script");
  expect(await page.evaluate(infinite)).toEqual([]);
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  // Anything easing finishes within a tick; then the map holds still.
  await expect
    .poll(() =>
      page
        .locator(".mission-dag")
        .evaluate((dag) => dag.getAnimations({ subtree: true }).length),
    )
    .toBe(0);
  const widths = () =>
    [...document.querySelectorAll(".run-ledger-bar")].map(
      (el) => el.getBoundingClientRect().width,
    );
  const before = await page.evaluate(widths);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(widths)).toEqual(before);
  expect(await page.evaluate(infinite)).toEqual([]);
  // Values never count or roll: the route's figure is the same in every
  // frame after a new step is selected.
  const frames = await sampleFrames(
    page,
    () =>
      [
        ...document.querySelectorAll(
          ".step-route-figure, .flight-footer strong",
        ),
      ].map((el) => el.textContent),
    {
      every: 16,
      for: 1000,
      trigger: () =>
        document
          .querySelector<HTMLButtonElement>('.dag-node[data-step="data"]')!
          .click(),
    },
  );
  for (const frame of frames) expect(frame.value).toEqual(frames[0].value);
  // Under reduced motion (the system query and the switch) nothing moves:
  // the plan arrives drawn, the run steps without easing, and the phone
  // sheet closes on its timer.
  await open(page, { width: 390 });
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await page.reload();
      await expect(page.locator(".dag-node")).toHaveCount(8);
      await expect(page.locator(".mission-dag")).toHaveAttribute(
        "data-arrival",
        "done",
      );
      await checkpoint("arrival");
      await page
        .getByRole("button", { name: "Run simulation", exact: true })
        .click();
      await page.waitForTimeout(1200);
      await page
        .getByRole("button", { name: "Pause simulation", exact: true })
        .click();
      await checkpoint("paused");
      await page.locator('.dag-node[data-step="brief"]').click();
      await expect(
        page.getByRole("dialog", { name: "Step details" }),
      ).toBeVisible();
      await checkpoint("sheet open");
      await page.keyboard.press("Escape");
      await checkpoint("sheet closed", { closed: ".mission-detail-sheet" });
      await page.getByRole("button", { name: "Reset" }).click();
      await checkpoint("reset");
    },
    {
      probes: [
        { selector: ".run-ledger", kind: "attr", attr: "data-scale-end" },
      ],
    },
  );
});

test("amber marks only the selected step, the current tick and the primary command", async ({
  page,
}) => {
  const allow = [
    ".dag-node.selected",
    ".dag-node.selected .dag-node-number",
    ".run-ledger-cursor",
    ".mission-primary",
  ];
  await open(page);
  await arrived(page);
  // The simulation's ticks move only when the test moves them: a busy
  // machine never finishes the run before the scans.
  await holdClock(page);
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.clock.runFor(100);
  await page.clock.runFor(3200);
  for (const [theme, index] of [["dark", 1]] as const) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    // With a run in progress: a selected step, a live tick cursor, the
    // primary command (now "Pause simulation") and a lineage.
    await node(page, index).click();
    await expect(
      page.getByRole("button", { name: "Pause simulation", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".run-ledger-cursor").first()).toBeVisible();
    // The previous selection's border (and the theme's colours) finish
    // their change first: a scan mid-crossfade would catch the ring on its
    // way out.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll(".dag-node")].some(
            (el) => el.getAnimations().length > 0,
          ),
        ),
      )
      .toBe(false);
    expect(
      await amberScan(page, ".mission-instrument", { allow }),
      theme,
    ).toEqual([]);
    expect(await amberScan(page, ".agent-monitor", { allow }), theme).toEqual(
      [],
    );
    for (const name of ["Routing", "Evidence"]) {
      await tab(page, name).click();
      expect(
        await amberScan(page, ".mission-instrument", { allow }),
        `${theme} ${name}`,
      ).toEqual([]);
    }
  }
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  // Paused, the simulation has no tick to take: let time (and the focus
  // audit's frames) flow again.
  await page.clock.resume();
  for (const theme of ["dark"] as const) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    // Focus rings are amber and never under the top bar.
    await node(page, 2).focus();
    const steps = await focusAudit(page, { tabs: 4 });
    for (const step of steps.filter(Boolean)) {
      expect(step!.ring).toBe(true);
      expect(step!.belowTopBar).toBe(true);
    }
    expect(await amberScan(page, ".agent-monitor", { allow }), theme).toEqual(
      [],
    );
  }
});

test("lineage rings and edges meet the mark contrast floor in both themes", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await open(page, { width, still: true });
    await page.locator('.dag-node[data-step="integrate"]').click();
    if (width === 390) await page.keyboard.press("Escape");
    await expect(page.locator(".dag-ring")).toHaveCount(3);
    for (const theme of ["dark"] as const) {
      await page.evaluate(
        (t) => (document.documentElement.dataset.theme = t),
        theme,
      );
      for (const selector of [
        ".dag-ring",
        ".dag-edge-line",
        ".dag-edge-head",
        ".dag-lineage-edge",
      ]) {
        const { min, items } = await contrastOf(
          page,
          `.mission-dag ${selector}`,
          {
            part: "stroke",
          },
        );
        expect(items.length, selector).toBeGreaterThan(0);
        expect(min, `${selector} ${theme} ${width}`).toBeGreaterThanOrEqual(3);
      }
      // Text and marks inside the instrument keep their floors.
      expect(await textFloor(page, ".agent-monitor")).toEqual([]);
      const { min: text } = await contrastOf(
        page,
        ".mission-instrument .dag-node-state, .mission-instrument .dag-node-rank, .graph-legend span, .run-ledger-name",
      );
      expect(text, `text ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      await targets(page, ".agent-monitor", { exempt: ".ev-head *" }),
    ).toEqual([]);
  }
  // A failure's edges and waits are marks too.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await holdClock(page);
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await page.clock.runFor(3100);
  await page.locator('.dag-node[data-step="evidence"]').click();
  await page.getByRole("button", { name: "Inject failure" }).click();
  for (const theme of ["dark"] as const) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    const { min } = await contrastOf(
      page,
      ".mission-dag :is(.dag-edge.failed, .dag-edge.blocked) > path",
      { part: "stroke" },
    );
    expect(min, `failed edges ${theme}`).toBeGreaterThanOrEqual(3);
    // In the ledger: the failed attempt, each wait's bracket and its word.
    const failedBar = await contrastOf(page, ".run-ledger-bar.is-failed", {
      part: "background",
    });
    expect(failedBar.items.length).toBeGreaterThan(0);
    expect(failedBar.min, `failed attempt ${theme}`).toBeGreaterThanOrEqual(3);
    const bracket = await contrastOf(page, ".run-ledger-bracket", {
      part: "stroke",
    });
    expect(bracket.items.length).toBe(4);
    expect(bracket.min, `wait bracket ${theme}`).toBeGreaterThanOrEqual(3);
    const words = await contrastOf(page, ".run-ledger-wait");
    expect(words.min, `waiting ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
});

test("the current-step lamp steps only while a simulation the reader started plays", async ({
  page,
}) => {
  await open(page);
  await arrived(page);
  // Every lamp animation that starts from now on, and every one running.
  await page.evaluate(() => {
    const w = window as unknown as { __lamp: string[] };
    w.__lamp = [];
    document.addEventListener(
      "animationstart",
      (event) => {
        const target = event.target as Element;
        if (target.closest?.(".mn-lamp, .dag-node-lamp"))
          w.__lamp.push(event.animationName);
      },
      true,
    );
  });
  const lampStarts = () =>
    page.evaluate(() => (window as unknown as { __lamp: string[] }).__lamp);
  const lampRunning = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".mn-lamp, .dag-node-lamp > i")]
        .flatMap((el) => el.getAnimations())
        .map((a) => ({
          name: (a as CSSAnimation).animationName,
          iterations: a.effect?.getTiming().iterations,
        })),
    );
  // At rest the lamps are dark and still.
  await expect(page.locator(".mn-lamp[data-lit]")).toHaveCount(0);
  await expect(page.locator(".dag-node-lamp > i[data-on]")).toHaveCount(0);
  expect(await lampRunning()).toEqual([]);
  await page.waitForTimeout(1200);
  expect(await lampStarts()).toEqual([]);
  // Playing: every simulated tick ignites the phase lamp and the running
  // step's newest cell once; each ignition is finite.
  await page
    .getByRole("button", { name: "Run simulation", exact: true })
    .click();
  await expect(page.locator(".mn-lamp[data-lit]")).toHaveCount(1);
  // The phase lamp and the running step's newest cell carry the stepping
  // mark only while the run advances.
  await expect(page.locator(".mn-lamp[data-step]")).toHaveCount(1);
  await expect(page.locator(".dag-node-lamp > i[data-step]")).not.toHaveCount(
    0,
    { timeout: 10_000 },
  );
  // (A busy machine paints few frames, so only a couple of the ticks'
  // ignitions are asked for.)
  await expect
    .poll(async () => (await lampStarts()).length, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(2);
  expect(new Set(await lampStarts())).toEqual(new Set(["mn-lamp-step"]));
  for (const run of await lampRunning())
    expect(run.iterations).not.toBe(Infinity);
  await expect(page.locator(".dag-node-lamp > i[data-on]")).not.toHaveCount(0);
  // Paused, the lamp holds still: its last ignition ends and none follows.
  await page
    .getByRole("button", { name: "Pause simulation", exact: true })
    .click();
  await expect(page.locator(".mn-lamp[data-lit]")).toHaveCount(0);
  await expect(
    page.locator(".mn-lamp[data-step], .dag-node-lamp > i[data-step]"),
  ).toHaveCount(0);
  await expect.poll(lampRunning).toEqual([]);
  const paused = (await lampStarts()).length;
  await page.waitForTimeout(2000);
  expect((await lampStarts()).length).toBe(paused);
  // The ticks already taken stay lit: a held state, not a motion.
  await expect(page.locator(".dag-node-lamp > i[data-on]")).not.toHaveCount(0);
  // Under reduced motion (the system setting and the switch) the lamp lights
  // and steps its cells with the run, but never animates.
  for (const how of ["media", "switch"] as const) {
    await open(page, { still: how === "media" });
    if (how === "switch")
      await page.evaluate(() =>
        document.documentElement.classList.add("motion-reduced"),
      );
    await page
      .getByRole("button", { name: "Run simulation", exact: true })
      .click();
    await expect(page.locator(".dag-node-lamp > i[data-on]")).not.toHaveCount(
      0,
      { timeout: 10_000 },
    );
    expect(await lampRunning(), how).toEqual([]);
    await page
      .getByRole("button", { name: "Pause simulation", exact: true })
      .click();
  }
});

for (const width of [1440, 390])
  test(`the cosmic skin keeps ember off states, shapes every cursor and sets mono in 400 and 700 at ${width}px`, async ({
    page,
  }) => {
    await open(page, { width, still: true });
    // A run with a failure: complete, failed and blocked states, a selected
    // step and the primary command (Retry). Ticks move only when the test
    // moves them.
    await holdClock(page);
    await page
      .getByRole("button", { name: "Run simulation", exact: true })
      .click();
    await page.clock.runFor(100);
    await page.clock.runFor(3100);
    const evidence = page.locator('.dag-node[data-step="evidence"]');
    await expect(evidence).toHaveClass(/running/);
    // Selected on a laptop; on a phone a selection opens the step sheet,
    // whose close waits on a timer the held clock would never run, so the
    // failure goes to the first running step, which is this one.
    if (width !== 390) await evidence.click();
    await page.getByRole("button", { name: "Inject failure" }).click();
    await expect(evidence).toHaveClass(/failed/);
    await page.clock.resume();
    const root = ".agent-monitor";
    for (const name of ["Step", "Routing", "Evidence"]) {
      if (width === 390)
        await page.locator('.dag-node[data-step="evidence"]').click();
      await tab(page, name).click();
      const scope = width === 390 ? ".mission-detail-sheet" : root;
      expect(await chromeOnDataScan(page, scope), `${width} ${name}`).toEqual(
        [],
      );
      expect(await cursorShape(page, scope), `${width} ${name}`).toEqual([]);
      expect(await weightAudit(page, scope), `${width} ${name}`).toEqual([]);
      if (width === 390) await page.keyboard.press("Escape");
    }
    expect(await chromeOnDataScan(page, root)).toEqual([]);
    expect(await cursorShape(page, root)).toEqual([]);
    expect(await weightAudit(page, root)).toEqual([]);
    // The selected step is the cursor by shape too: cream arms outside its
    // corners, as well as its cream border.
    const arms = await page
      .locator(".dag-node.selected")
      .evaluate(
        (el) =>
          (
            getComputedStyle(el, "::after").backgroundImage.match(
              /linear-gradient/g,
            ) ?? []
          ).length,
      );
    expect(arms).toBe(8);
    // Frame heads are pseudo glyphs: the headings' names are their words.
    await expect(
      page.getByRole("heading", { name: "Dependency map", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Run ledger", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Attempt log", exact: true }),
    ).toBeVisible();
    // Count meters: ember LCDs only inside a single-series count, each with
    // its words.
    const meters = page.locator(
      ".flight-footer [data-count][data-single-series]",
    );
    await expect(meters).toHaveCount(2);
    await expect(meters.nth(0)).toContainText(/^\d of 8 complete$/);
    await expect(meters.nth(1)).toContainText(/^\d of 8 steps priced$/);
    // The setup and scenario sheets keep the same rules.
    await page.getByRole("button", { name: "Reset" }).click();
    for (const opener of ["Edit mission", "Scenario rates"]) {
      await page.getByRole("button", { name: opener, exact: true }).click();
      const dialog = page.locator("dialog[open]");
      await expect(dialog).toHaveCount(1);
      expect(await chromeOnDataScan(page, "dialog[open]"), opener).toEqual([]);
      expect(await cursorShape(page, "dialog[open]"), opener).toEqual([]);
      expect(await weightAudit(page, "dialog[open]"), opener).toEqual([]);
      expect(await textFloor(page, "dialog[open]"), opener).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
  });

/** Ledger lanes whose step name is cut sideways, clamped, or taller than
 *  its lane (where the next lane would cover its last line). */
const cutLedgerNames = (page: Page) =>
  page.locator(".run-ledger").evaluate((ledger) =>
    [...ledger.querySelectorAll(".run-ledger-lane")].flatMap((lane) => {
      const name = lane.querySelector<HTMLElement>(".run-ledger-name span")!;
      const l = lane.getBoundingClientRect();
      const n = name.getBoundingClientRect();
      const cut =
        name.scrollWidth > name.clientWidth + 1 ||
        name.scrollHeight > name.clientHeight + 1 ||
        n.top < l.top - 0.5 ||
        n.bottom > l.bottom + 0.5;
      return cut ? [name.textContent ?? ""] : [];
    }),
  );

for (const width of [320, 390, 768, 1440])
  test(`the run ledger keeps every step name whole beside its lane at ${width}px`, async ({
    page,
  }) => {
    await open(page, { width, still: true });
    // In Plex Mono every glyph is as wide as an "m": phones give the names
    // two lines, wider screens one, and no name is cut or covered.
    expect(await cutLedgerNames(page)).toEqual([]);
    await holdClock(page);
    await page
      .getByRole("button", { name: "Run simulation", exact: true })
      .click();
    await page.clock.runFor(100);
    await page.clock.runFor(6300);
    await expect(page.locator(".run-ledger-bar.is-succeeded")).not.toHaveCount(
      0,
    );
    expect(await cutLedgerNames(page)).toEqual([]);
    expect(
      await overlaps(page, ".run-ledger", {
        marks:
          ".run-ledger-cursor, .run-ledger-cap, .run-ledger-bracket, .run-ledger-bar",
        texts:
          ".run-ledger-attempt, .run-ledger-wait, .run-ledger-name, .run-ledger-head",
      }),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "Pause simulation", exact: true })
      .click();
    await page.clock.resume();
    // The research template has the longest short title ("Extract
    // observations") and the longest word ("observations").
    await page.getByRole("button", { name: "Reset" }).click();
    await page
      .getByRole("button", { name: "Edit mission", exact: true })
      .click();
    await page
      .locator("#mission-goal")
      .fill("Compare research evidence for reasoning.");
    await page.getByLabel("Mission skill template").selectOption("research");
    await page.getByRole("button", { name: "Generate plan" }).click();
    await expect(page.locator(".run-ledger-name span")).toContainText([
      "Extract observations",
    ]);
    expect(await cutLedgerNames(page)).toEqual([]);
  });
