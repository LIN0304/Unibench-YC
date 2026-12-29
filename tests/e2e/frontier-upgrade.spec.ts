import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  amberScan,
  contrastOf,
  focusAudit,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
} from "./helpers/audit";

// The Frontier lab: it opens on evidence, its hero is the selected
// release's own dateline, missing kinds stay apart, the A/B joint is the
// cohort's dimension line only when a delta exists, harness rows name their
// scaffold first, amber marks only the reader's place, choice and primary
// action, and nothing in it loops, drifts or scales its text.
test.describe.configure({ mode: "parallel" });
test.setTimeout(60_000);

const deepseek = "deepseek-v4-1-flash-2026-09-10";
const terminal = `terminal-bench-2-1-pass-1-scaffolds-${deepseek}`;
const deepswe = `deepswe-v1-1-resolved-scaffolds-${deepseek}`;
// The declared amber state elements (§5.11): the B plate outline and B
// mark, the threshold rule and its thumb, and the chips' one sliding
// indicator (the selection cursor). The selected card, pressed rows,
// .fl-primary and focus rings are states the helper knows already.
const AMBER_STATES = [
  '.fl-observation[data-plate="b"]',
  ".fl-joint-b",
  ".fl-threshold-rule",
  ".fl-ruler-input",
  ".fl-chip-group.has-sliding-indicator",
];

async function open(
  page: Page,
  {
    width = 1440,
    height = 1000,
    theme = "dark",
    still = true,
  }: {
    width?: number;
    height?: number;
    theme?: "dark" | "light";
    still?: boolean;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.emulateMedia({
    reducedMotion: still ? "reduce" : "no-preference",
  });
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("unibench-theme-v2", theme);
    } catch {
      /* The attribute below still applies. */
    }
  }, theme);
  await page.goto("/?view=frontier");
  await expect(page.getByTestId("frontier-lab")).toBeVisible();
  if (theme === "light")
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
  return errors;
}

/** Asks the page's own modules (served by Vite), so expectations are derived. */
const lib = <T>(page: Page, body: string) =>
  page.evaluate(
    `Promise.all([import("/src/lib/overview.ts"), import("/src/lib/modelScores.ts"), import("/src/lib/frontierLab.ts"), import("/src/lib/cohort.ts"), import("/src/lib/modelCardData.ts")]).then(([overview, scores, lab, cohort, cards]) => (${body}))`,
  ) as Promise<T>;

async function chooseRelease(page: Page, id: string) {
  const card = page.getByTestId(`frontier-release-${id}`);
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
}

async function chooseCohort(page: Page, sourceId: string, benchmarkId: string) {
  await page.getByLabel("Protocol source report").selectOption(sourceId);
  await page
    .getByLabel("Protocol evaluation", { exact: true })
    .selectOption(benchmarkId);
  await expect(
    page.getByLabel("Protocol evaluation", { exact: true }),
  ).toHaveValue(benchmarkId);
}

const harness = (page: Page, name: RegExp) =>
  page.locator(".fl-harness-grid").getByRole("button", { name });

/* ---- 1 ------------------------------------------------------------------ */

test("the lab opens on a numeric observation from the newest report", async ({
  page,
}) => {
  const errors = await open(page);
  const expected = await lib<{
    source: string;
    evaluation: string;
    first: { displayValue: string; value: number | null };
  }>(
    page,
    `(() => {
      const source = overview.newestSourceId;
      const evaluation = overview.defaultEvaluation(source);
      const first = scores.scoreObservations.find((o) => o.sourceId === source && o.benchmarkId === evaluation);
      return { source, evaluation, first: { displayValue: first.displayValue, value: first.value } };
    })()`,
  );
  await expect(page.getByLabel("Protocol source report")).toHaveValue(
    expected.source,
  );
  await expect(
    page.getByLabel("Protocol evaluation", { exact: true }),
  ).toHaveValue(expected.evaluation);
  expect(expected.first.value).not.toBeNull();
  const b = page.getByTestId("frontier-observation-b");
  await expect(b.locator(".fl-value")).toHaveText(expected.first.displayValue);
  expect(Number.isFinite(parseFloat(expected.first.displayValue))).toBe(true);
  await expect(b).not.toContainText("No matching observation");
  // No 62px dash: a dash is printed only where a report printed one, small.
  const dashes = await page
    .locator(".frontier-lab")
    .evaluate((root) =>
      [...root.querySelectorAll("*")]
        .filter((el) =>
          [...el.childNodes].some(
            (n) => n.nodeType === 3 && n.textContent?.trim() === "—",
          ),
        )
        .map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
  expect(dashes.filter((size) => size > 24)).toEqual([]);
  // Heading outline: h1, four h2 sections, the h3 kicker and the h4 name.
  const outline = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-workspace="frontier"] :is(h1, h2, h3, h4, h5, h6)',
      ),
    ]
      .filter((h) => h.getClientRects().length)
      .map((h) => `${h.tagName}:${h.textContent?.trim()}`),
  );
  const release = await page
    .getByTestId("frontier-release-dossier")
    .locator("h4")
    .innerText();
  expect(outline).toEqual([
    "H1:Frontier lab",
    "H2:Releases",
    "H3:Selected release",
    `H4:${release.trim()}`,
    "H2:Protocol scanner",
    "H2:Scenario studio",
    "H2:Report archive",
  ]);
  expect(errors).toEqual([]);
});

/* ---- 2 ------------------------------------------------------------------ */

test("the hero shows the selected release's own dateline and states each configuration's count", async ({
  page,
}) => {
  await open(page);
  await chooseRelease(page, "deepseek-v4-1-flash");
  const region = page.getByLabel("Selected release evidence state", {
    exact: true,
  });
  const plate = region.locator(".fl-dateline-plate");
  await expect(plate).toBeVisible();
  await expect(region.locator(".fl-plate-title")).toHaveText(
    "DeepSeek V4.1 Flash",
  );
  // The primary identity's own count, and the other configurations apart.
  const counts = await lib<{
    primary: number;
    reports: number;
    others: number;
    k: number;
    sources: number;
  }>(
    page,
    `(() => {
      const r = cards.cardInputs.registry.find((x) => x.id === "deepseek-v4-1-flash");
      const split = lab.releaseIdentities(r, scores.scoreObservations);
      return { primary: split.primary.numeric, reports: split.primary.reports, others: split.others.numeric, k: split.others.configurations, sources: cards.getModelCard(r.scoreModelIds[0]).card.sources.length };
    })()`,
  );
  expect(counts).toMatchObject({ primary: 20, reports: 1, others: 16, k: 8 });
  await expect(region.locator(".fl-plate-count-line")).toHaveText(
    `${counts.primary} numeric results in ${counts.reports} report`,
  );
  await expect(region.locator(".fl-plate-more")).toContainText(
    `${counts.others} more across ${counts.k} harness configurations`,
  );
  // The dossier keeps the release total and splits it by identity.
  const dossier = page.getByTestId("frontier-release-dossier");
  await expect(dossier).toContainText("36 numeric");
  await expect(dossier).toContainText(
    "36 numeric across 9 configurations: 20 for DeepSeek V4.1 Flash, 16 across 8 harness configurations",
  );
  // The dateline is the card's own: one slot per source on the card.
  const dateline = region.locator('figure.mc-dateline[data-variant="cover"]');
  await expect(dateline).toBeVisible();
  const slots = await dateline.evaluate(
    (figure) =>
      Number(figure.getAttribute("data-dated")) +
      Number(figure.getAttribute("data-undated")),
  );
  expect(slots).toBe(counts.sources);
  await expect(region.locator("a.fl-card-link")).toHaveCount(1);
  await expect(page.locator("a.fl-card-link")).toHaveCount(1);
  await expect(
    region.locator('a.fl-card-link span[aria-hidden="true"]'),
  ).toHaveText("Model card");

  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const geometry = await page.evaluate(() => {
      const plate = document
        .querySelector(".fl-dateline-plate")!
        .getBoundingClientRect();
      const title = document.querySelector(".fl-plate-title")!;
      const range = document.createRange();
      range.selectNodeContents(title);
      const first = range.getClientRects()[0];
      const kicker = document
        .querySelector(".fl-dateline-plate-region .fl-plate-kicker")!
        .getBoundingClientRect();
      const hero = document.querySelector(".fl-hero")!.getBoundingClientRect();
      const regplate = document.querySelector(".fl-plate-regplate")!;
      const lane = regplate.getBoundingClientRect();
      return {
        scroll: document.documentElement.scrollWidth,
        viewport: innerWidth,
        // No line runs through the name: it rests under the plate's top rule.
        rests: first.top >= plate.top,
        clearOfKicker: kicker.bottom <= first.top + 1,
        inHero: plate.left >= hero.left - 1 && plate.right <= hero.right + 1,
        regplateShown: getComputedStyle(regplate).display !== "none",
        regplateInLane: lane.right <= first.left + 1,
      };
    });
    expect(geometry.scroll, `${width}`).toBeLessThanOrEqual(
      geometry.viewport + 1,
    );
    expect(geometry.rests, `${width}`).toBe(true);
    expect(geometry.clearOfKicker, `${width}`).toBe(true);
    expect(geometry.inHero, `${width}`).toBe(true);
    if (width > 700) {
      expect(geometry.regplateShown, `${width}`).toBe(true);
      expect(geometry.regplateInLane, `${width}`).toBe(true);
    }
  }

  // Law 1 at 320: on a phone the plate bleeds through the page gutter, so
  // the dateline's own table, opened, is whole: no cell is cut by the card
  // root's sideways clip or by the screen.
  await page.setViewportSize({ width: 320, height: 900 });
  const showAll = page.getByRole("button", {
    name: /^Show all \d+ release entries$/,
  });
  if (await showAll.count()) await showAll.click();
  await chooseRelease(page, "gemini-3-8-flash");
  await page.evaluate(() => window.scrollTo(0, 0));
  await region.locator(".mc-dl-table summary").click();
  const cut = await region.locator(".mc-dl-table table").evaluate((table) => {
    const clip = table.closest(".mc")!.getBoundingClientRect();
    const out: string[] = [];
    for (const cell of table.querySelectorAll("th, td")) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      for (const r of range.getClientRects())
        if (
          r.width &&
          (r.left < clip.left - 0.5 ||
            r.right > clip.right + 0.5 ||
            r.right > innerWidth)
        )
          out.push(`${cell.textContent}@${Math.round(r.right)}`);
    }
    return out;
  });
  expect(cut).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(321);

  // Law 2 for the A-family moves here: the crossing name and the section
  // kickers overlap only rules and padding, never a mark or a control.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const texts of [
      ".fl-plate-title, .fl-plate-kicker",
      ".fl-section-head h2",
    ]) {
      const pairs = await overlaps(page, ".frontier-lab", {
        texts,
        marks:
          ".fl-button, .fl-chip, select, input, .fl-release-card, .fl-harness-row, .ev-mark, .mc-dl-stack, .company-mark",
      });
      expect(
        pairs.filter(
          (pair) => pair.a.kind === "mark" || pair.b.kind === "mark",
        ),
        `${texts} at ${width}`,
      ).toEqual([]);
    }
  }
});

/* ---- 3 ------------------------------------------------------------------ */

test("an unscored release says so in words and plots nothing", async ({
  page,
}) => {
  await open(page);
  const unscored = await lib<{ id: string; name: string }>(
    page,
    `(() => {
      const r = cards.cardInputs.registry.find((x) => x.scoreModelIds.length === 0);
      return { id: r.id, name: r.name };
    })()`,
  );
  await chooseRelease(page, unscored.id);
  const region = page.getByLabel("Selected release evidence state", {
    exact: true,
  });
  await expect(region).toContainText("Awaiting benchmark evidence");
  await expect(region).toContainText(
    "No report has been imported for this release. Nothing is plotted.",
  );
  await expect(region.locator(".mc-dateline")).toHaveCount(0);
  await expect(page.locator(".fl-evidence-field")).toHaveCount(0);
  // One hollow mark beside the words, and nothing plotted.
  await expect(region.locator(".ev-mark")).toHaveCount(1);
  await expect(region.locator(".ev-mark")).toHaveAttribute(
    "data-state",
    "not-reported",
  );
  const muted = await region
    .locator(".fl-plate-state")
    .evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(document.documentElement).getPropertyValue("--muted"),
    ]);
  expect(muted[0]).not.toBe("");
  const dossier = page.getByTestId("frontier-release-dossier");
  await expect(dossier).toContainText("0 numeric · no report imported");
  // A registry-only release maps no configuration: nothing is invented.
  await expect(dossier).toContainText("0 configurations · 0 reports");
  await expect(
    page.getByTestId(`frontier-release-${unscored.id}`),
  ).toContainText("No report imported");
  // The empty plate points to the newest release whose own identity has
  // numbers, with that identity's own count; choosing it shows its plate
  // here and moves focus to it, so the reader is not left on a control
  // that has gone.
  const newest = await lib<{ id: string; name: string; numeric: number }>(
    page,
    `(() => {
      const sorted = [...cards.cardInputs.registry].sort((a, b) => (b.releasedAt || "").localeCompare(a.releasedAt || "") || a.name.localeCompare(b.name));
      const r = sorted.find((x) => (lab.releaseIdentities(x, scores.scoreObservations).primary?.numeric ?? 0) > 0);
      return { id: r.id, name: r.name, numeric: lab.releaseIdentities(r, scores.scoreObservations).primary.numeric };
    })()`,
  );
  await expect(region.locator(".fl-plate-pointer")).toContainText(
    `${newest.numeric} numeric results in 1 report`,
  );
  // A report-only state carries no cell mark; the pointer's provider mark
  // is a company mark, not evidence.
  await expect(region.locator(".fl-plate-pointer .ev-mark")).toHaveCount(0);
  const pointer = region.getByRole("button", { name: `Show ${newest.name}` });
  await pointer.focus();
  // Scrolled so the button sits just under the top bar: the plate it
  // belongs to starts above it, under the bar.
  await pointer.evaluate((el) =>
    window.scrollBy(0, el.getBoundingClientRect().top - 90),
  );
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId(`frontier-release-${newest.id}`),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(region.locator(".fl-plate-title")).toHaveText(newest.name);
  await expect(region).toBeFocused();
  // Its ring (6px outside it) is clear of the sticky top bar.
  expect(
    await region.evaluate(
      (el) =>
        el.getBoundingClientRect().top - 6 >=
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue(
            "--topbar-h",
          ),
        ),
    ),
  ).toBe(true);
  // A release whose report was retrieved and prints no score table names
  // that report, in Report coverage's words for that state and with no cell
  // mark: it is neither "no report imported" nor a zero.
  const retrieved = await lib<{ id: string; report: string } | null>(
    page,
    `(() => {
      const sources = (r) => cards.getModelCard(r.scoreModelIds[0] || r.id).card?.sources ?? [];
      const r = cards.cardInputs.registry.find((x) => !scores.scoreObservations.some((o) => x.scoreModelIds.includes(o.modelId)) && sources(x).some((s) => s.status === "retrieved-no-scores"));
      return r ? { id: r.id, report: sources(r).find((s) => s.status === "retrieved-no-scores").source.name } : null;
    })()`,
  );
  expect(retrieved).not.toBeNull();
  const showAll = page.getByRole("button", {
    name: /^Show all \d+ release entries$/,
  });
  if (await showAll.count()) await showAll.click();
  await chooseRelease(page, retrieved!.id);
  const words = await lib<string>(
    page,
    `import("/src/lib/releaseCoverage.ts").then((m) => m.releaseCaptureState(${JSON.stringify(retrieved!.report)}).words)`,
  );
  expect(words).toBe("No benchmark table on the retrieved page");
  await expect(region).toContainText("Awaiting benchmark evidence");
  await expect(region.locator(".fl-plate-capture")).toHaveText(words);
  await expect(region).toContainText(
    `Its report, “${retrieved!.report}”, was retrieved for this release. Nothing is plotted.`,
  );
  await expect(
    region.locator(".fl-plate-count .ev-mark, .fl-plate-state .ev-mark"),
  ).toHaveCount(0);
  await expect(region.locator(".mc-dateline")).toHaveCount(0);
  await expect(dossier.locator(".fl-facts-count")).toHaveText("0 numeric");
  await expect(dossier.locator(".fl-facts-state")).toHaveText(words);
  await expect(dossier).toContainText("1 configuration · no report with cells");
  await expect(
    page.getByTestId(`frontier-release-${retrieved!.id}`),
  ).toContainText(words);
  // A report with no cells: B is empty, said as body text, never a heading.
  await page
    .getByLabel("Protocol source report")
    .selectOption({ label: "Qwen3.8-Max-0902" });
  const b = page.getByTestId("frontier-observation-b");
  await expect(b.locator("p.fl-plate-empty")).toHaveText(
    "No matching observation",
  );
  await expect(b.locator(".fl-value")).toHaveCount(0);
  expect(
    await b
      .locator("p.fl-plate-empty")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBe(15);
  await expect(
    page.getByRole("heading", { name: "No matching observation" }),
  ).toHaveCount(0);
  await expect(b).not.toContainText("—");
});

/* ---- 4 ------------------------------------------------------------------ */

test("no loops, parallax or scaled text remain in the lab", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, { still: false });
  await expect(page.getByTestId("frontier-lab")).toHaveAttribute(
    "data-motion",
    "true",
  );
  for (const gone of [
    ".fl-reactor",
    ".fl-reactor-orbit",
    ".fl-reading-progress",
    ".fl-evidence-field",
    ".fl-motion-controls",
  ])
    await expect(page.locator(gone), gone).toHaveCount(0);
  for (const name of ["Scroll motion", "Data field"])
    await expect(page.getByRole("checkbox", { name })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Replay scan" })).toHaveCount(
    0,
  );
  await chooseRelease(page, "deepseek-v4-1-flash");
  await chooseCohort(page, deepseek, terminal);
  await harness(page, /^Codex /).click();

  // Protocol rows acknowledge a change only where their status changed.
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  const before = await page
    .locator(".fl-protocol-row b[data-status]")
    .allInnerTexts();
  await harness(page, /^Claude Code /).click();
  const after = await page.locator(".fl-protocol-row").evaluateAll((rows) =>
    rows.map((row) => ({
      status: row.querySelector("b[data-status]")!.textContent,
      ack: row.hasAttribute("data-ack"),
    })),
  );
  const changed = after.map((row, i) => row.status !== before[i]);
  expect(changed.some(Boolean)).toBe(true);
  expect(changed.every(Boolean)).toBe(false);
  after.forEach((row, i) => expect(row.ack, `row ${i}`).toBe(changed[i]));

  // Idle: after the last change settles, nothing in the lab runs.
  await page.waitForTimeout(5000);
  const running = await page
    .getByTestId("frontier-lab")
    .evaluate(
      (lab) =>
        lab
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running").length,
    );
  expect(running).toBe(0);

  // No parallax: the hero and everything in it has no transform at any
  // scroll position, and nothing in it (the dateline's centring translates
  // included) changes as the page scrolls.
  const height = await page.evaluate(() => document.body.scrollHeight);
  const seen: string[][] = [];
  for (const y of [0, 600, 1600, height]) {
    await page.evaluate((y) => window.scrollTo(0, y), y);
    await page.waitForTimeout(120);
    const styles = await page.locator(".fl-hero").evaluate((hero) =>
      [hero, ...hero.querySelectorAll<HTMLElement>("*")].map((el) => {
        const s = getComputedStyle(el);
        return `${s.transform}|${s.translate}|${s.scale}|${s.rotate}`;
      }),
    );
    expect(
      styles.filter((style) => !style.startsWith("none|")),
      `scroll ${y}`,
    ).toEqual([]);
    seen.push(styles);
  }
  for (const styles of seen) expect(styles).toEqual(seen[0]);

  // No scaled or small text, at a phone and a desktop width, both themes.
  for (const theme of ["dark"] as const) {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(
        (theme) => (document.documentElement.dataset.theme = theme),
        theme,
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(
        await textFloor(page, ".frontier-lab"),
        `${theme} ${width}`,
      ).toEqual([]);
      expect(await targets(page, ".frontier-lab"), `${theme} ${width}`).toEqual(
        [],
      );
    }
  }

  // Both reduced paths: the same interaction, nothing waits or moves.
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await expect(page.getByTestId("frontier-lab")).toHaveAttribute(
        "data-motion",
        "false",
      );
      // Each path starts from the same evidence: A pinned to Codex.
      await chooseRelease(page, "deepseek-v4-1-flash");
      await chooseCohort(page, deepseek, terminal);
      await harness(page, /^Codex /).click();
      await page
        .getByRole("button", { name: "Pin B as A", exact: true })
        .click();
      await checkpoint("pinned");
      await harness(page, /^Pi /).click();
      await checkpoint("new B");
      await expect(page.locator(".fl-joint-bracket")).toHaveAttribute(
        "data-ready",
        "true",
      );
      await page
        .locator(".fl-harness-entry")
        .getByRole("button", { name: /DeepSWE/ })
        .click();
      await checkpoint("new evaluation");
      await chooseRelease(page, "gpt-6-astra");
      await checkpoint("new release");
      await page
        .getByRole("navigation", { name: "Frontier lab sections" })
        .getByRole("button", { name: /Report archive/ })
        .click();
      await checkpoint("jump");
    },
    {
      probes: [
        { selector: '[data-testid="frontier-observation-b"]' },
        { selector: ".fl-delta > strong" },
      ],
    },
  );
});

/* ---- 5 ------------------------------------------------------------------ */

test("missing kinds are counted apart in the totals and plates", async ({
  page,
}) => {
  await open(page);
  const facts = await lib<{
    kinds: Record<string, number>;
    notReported: { sourceId: string; benchmarkId: string; modelId: string };
    plotted: { sourceId: string; benchmarkId: string; modelId: string };
    release: { id: string; notReported: number } | null;
  }>(
    page,
    `(() => {
      const rows = scores.scoreObservations;
      const kinds = lab.kindCounts(rows);
      // A cell of this kind in a cohort with a scale (two numbers or more).
      const pick = (state) => {
        const o = rows.find((o) => cohort.cellState(o) === state && rows.filter((p) => p.sourceId === o.sourceId && p.benchmarkId === o.benchmarkId && p.value !== null).length >= 2);
        return { sourceId: o.sourceId, benchmarkId: o.benchmarkId, modelId: o.modelId };
      };
      const featured = [...cards.cardInputs.registry].sort((a, b) => (b.releasedAt || "").localeCompare(a.releasedAt || "") || a.name.localeCompare(b.name)).slice(0, 8);
      const release = featured.map((r) => ({ id: r.id, notReported: lab.kindCounts(rows.filter((o) => r.scoreModelIds.includes(o.modelId)))["not-reported"] })).find((r) => r.notReported > 0) || null;
      return { kinds, notReported: pick("not-reported"), plotted: pick("unlabeled-chart-point"), release };
    })()`,
  );
  const totals = page.getByLabel("Frontier evidence totals", { exact: true });
  for (const [state, words] of [
    ["numeric", "numeric"],
    ["not-reported", "not reported"],
    ["unlabeled-chart-point", "plotted without a number"],
    ["not-applicable", "not applicable"],
  ]) {
    const item = totals.locator(`li[data-state="${state}"]`);
    await expect(item).toHaveText(
      `${facts.kinds[state].toLocaleString("en")} ${words}`,
    );
    await expect(item.locator(`.ev-mark[data-state="${state}"]`)).toHaveCount(
      1,
    );
  }
  await expect(page.locator(".frontier-lab")).not.toContainText(/nonnumeric/i);
  // Every kind's words stay on one line, from a phone to a wide desktop.
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    const lines = await totals.evaluate((ul) =>
      [...ul.querySelectorAll("li > span")].map((span) => {
        const text = [...span.childNodes]
          .filter((n) => n.nodeType === 3 && n.textContent!.trim())
          .pop()!;
        const range = document.createRange();
        range.selectNodeContents(text);
        return new Set(
          [...range.getClientRects()].map((r) => Math.round(r.top)),
        ).size;
      }),
    );
    expect(lines, `${width}`).toEqual(lines.map(() => 1));
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // A release card counts its own identity; a release that groups
  // configurations counts the others apart and never prints their total.
  const deepseekCard = page.getByTestId("frontier-release-deepseek-v4-1-flash");
  await expect(deepseekCard.locator(".fl-release-evidence")).toHaveText(
    "20 numeric · 1 report16 more across 8 harness configurations",
  );
  await expect(deepseekCard).not.toContainText("36");
  // The registry grid draws its rules from the cards: a last row that is
  // not full ends, and no empty slot is painted as if it were a card.
  await page
    .getByRole("button", { name: /^Show all \d+ release entries$/ })
    .click();
  for (const width of [1024, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    const list = await page.locator(".fl-release-list").evaluate((el) => {
      const cards = [...el.querySelectorAll(".fl-release-card")];
      const columns =
        getComputedStyle(el).gridTemplateColumns.split(" ").length;
      return {
        background: getComputedStyle(el).backgroundColor,
        empty: (columns - (cards.length % columns)) % columns,
        ruled: cards.every((card) => {
          const style = getComputedStyle(card);
          return (
            style.borderRightWidth === "1px" &&
            style.borderBottomWidth === "1px"
          );
        }),
      };
    });
    expect(list.background, `${width}`).toBe("rgba(0, 0, 0, 0)");
    expect(list.ruled, `${width}`).toBe(true);
    expect(list.empty, `${width}`).toBeGreaterThan(0);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // B plates say which kind of missing, in words and in its own mark.
  for (const [cell, words, note] of [
    [
      facts.notReported,
      "Not reported",
      "Not reported by this report. Not zero.",
    ],
    [
      facts.plotted,
      "Plotted without a number",
      "Plotted without a number in this report. Not zero.",
    ],
  ] as const) {
    await chooseCohort(page, cell.sourceId, cell.benchmarkId);
    await page
      .getByLabel("Protocol observation B", { exact: true })
      .selectOption(cell.modelId);
    const b = page.getByTestId("frontier-observation-b");
    await expect(b.locator(".fl-value")).toContainText(words);
    await expect(b).toContainText(note);
    await expect(page.locator(".fl-delta")).toContainText("Not comparable");
    // The ruler places only numeric cells, never hollow, and lists the rest
    // in words.
    const ruler = page.getByTestId("frontier-threshold-ruler");
    const cells = await ruler
      .locator(".fl-ruler-cell")
      .evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).backgroundColor),
      );
    expect(cells.length).toBeGreaterThan(1);
    expect(cells.every((c) => c !== "rgba(0, 0, 0, 0)")).toBe(true);
    await expect(ruler.locator(".fl-ruler-missing")).toContainText(
      words.toLowerCase(),
    );
  }

  // The threshold ruler: the slider and the number input mirror each other,
  // and the slider says the threshold and the count in words.
  await chooseCohort(page, deepseek, terminal);
  const slider = page.getByRole("slider", {
    name: "Threshold on this report's scale",
  });
  const number = page.getByLabel("Scenario evidence threshold", {
    exact: true,
  });
  await number.fill("84");
  await expect(slider).toHaveValue("84");
  const expected = await lib<string>(
    page,
    `(() => {
      const rows = scores.scoreObservations.filter((o) => o.sourceId === ${JSON.stringify(deepseek)} && o.benchmarkId === ${JSON.stringify(terminal)} && o.value !== null);
      const q = rows.filter((o) => o.value >= 84 && o.conditions.trim()).length;
      return lab.thresholdWords("higher", 84, "score", q, rows.length);
    })()`,
  );
  await expect(slider).toHaveAttribute("aria-valuetext", expected);
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(number).toHaveValue("84.1");

  // A release with not-reported cells lists them apart in its dossier.
  if (facts.release) {
    await chooseRelease(page, facts.release.id);
    await expect(
      page.getByTestId("frontier-release-dossier").locator(".fl-facts-kinds"),
    ).toContainText(`${facts.release.notReported} not reported`);
  }
});

/* ---- 6 ------------------------------------------------------------------ */

test("the A and B marks share one cohort scale only when a delta exists", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await open(page, { width });
    await chooseCohort(page, deepseek, terminal);
    await harness(page, /^Codex /).click();
    await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
    // Right after pinning, A and B are one cell: no delta, no second mark,
    // and the words say so instead of claiming two cells.
    const same = page.locator('.fl-joint[data-join="same"]');
    await expect(same).toHaveCount(1);
    await expect(same).toContainText("=");
    await expect(page.locator(".fl-joint [data-mark]")).toHaveCount(0);
    await expect(page.locator(".fl-delta > strong")).toContainText("Same cell");
    await expect(page.locator(".fl-delta")).not.toContainText("two of the");
    await harness(page, /^Claude Code /).click();
    await expect(page.locator(".fl-delta")).toContainText("+3.9 score");
    await expect(page.locator(".fl-delta")).toContainText(
      "A 84.1 (Codex) and B 88.0 (Claude Code), two of the 8 cells in this report and evaluation",
    );
    const joint = page.locator('.fl-joint[data-join="continuous"]');
    await expect(joint).toHaveCount(1);
    await expect(joint).toHaveAttribute("aria-hidden", "true");
    const marks = await joint.evaluate((el) => {
      const min = Number(el.getAttribute("data-scale-min"));
      const max = Number(el.getAttribute("data-scale-max"));
      const plot = el.querySelector(".fl-joint-plot")!.getBoundingClientRect();
      const centre = (selector: string) => {
        const r = el.querySelector(selector)!.getBoundingClientRect();
        return r.left + r.width / 2;
      };
      const b = el.querySelector('[data-mark="b"]')!;
      const a = el.querySelector('[data-mark="a"]')!;
      const ax = (Number(a.getAttribute("data-value")) - min) / (max - min);
      const bx = (Number(b.getAttribute("data-value")) - min) / (max - min);
      const fill = getComputedStyle(el.querySelector(".fl-joint-a")!);
      const head = el.querySelector(".ev-head")!;
      return {
        bValue: Number(b.getAttribute("data-value")),
        b: centre(".fl-joint-b"),
        bExpected: plot.left + bx * plot.width,
        a: centre(".fl-joint-a"),
        aExpected: plot.left + ax * plot.width,
        aFill: fill.backgroundColor,
        headMax: Number(head.getAttribute("data-scale-max")),
        max,
      };
    });
    expect(marks.bValue).toBe(88);
    expect(Math.abs(marks.b - marks.bExpected), `${width}`).toBeLessThan(1);
    expect(Math.abs(marks.a - marks.aExpected), `${width}`).toBeLessThan(1);
    // A is filled, never hollow (hollow means not reported).
    expect(marks.aFill).not.toBe("rgba(0, 0, 0, 0)");
    expect(marks.headMax).toBe(marks.max);
    if (width === 1440) {
      // The dimension line crosses the seam between the plates.
      const seam = await page.evaluate(() => {
        const a = document
          .querySelector('[data-testid="frontier-observation-a"]')!
          .getBoundingClientRect();
        const b = document
          .querySelector('[data-testid="frontier-observation-b"]')!
          .getBoundingClientRect();
        const line = document
          .querySelector(".fl-joint .ev-head-scale")!
          .getBoundingClientRect();
        return line.left < a.right && line.right > b.left;
      });
      expect(seam).toBe(true);
    }

    // The joint is its own band under both plates: no tick label sits in
    // the seam between them, and neither plate holds the other's mark.
    const band = await page.evaluate(() => {
      const box = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      const a = box('[data-testid="frontier-observation-a"]');
      const b = box('[data-testid="frontier-observation-b"]');
      const joint = box(".fl-joint");
      const dots = [box(".fl-joint-a"), box(".fl-joint-b")];
      return {
        below:
          joint.top >= a.bottom - 1 &&
          (b.top >= joint.bottom - 1 || joint.top >= b.bottom - 1),
        dotsInBand: dots.every(
          (d) => d.top >= joint.top && d.bottom <= joint.bottom,
        ),
      };
    });
    expect(band.below, `${width}`).toBe(true);
    expect(band.dotsInBand, `${width}`).toBe(true);

    // Law 2 in the joint: the delta, the tick labels and the words never
    // touch a mark (the dots, the ghost ticks, the bracket).
    expect(
      await overlaps(page, ".fl-observation-pair", {
        texts:
          ".fl-joint-delta, .ev-head-label:not([data-thin]), .ev-head-words",
        marks: ".fl-joint-a, .fl-joint-b, .fl-joint-ghost, .fl-joint-bracket",
      }),
      `${width}`,
    ).toEqual([]);

    // A tie between two cells: the delta is a true 0, and each mark keeps
    // its own rail, so neither dot (A's ring included) covers the other or
    // a tick.
    await harness(page, /^DSH Standard /).click();
    await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
    await harness(page, /^DSH PTC /).click();
    await expect(page.locator(".fl-delta > strong")).toHaveText("0 score");
    const tie = await page.locator(".fl-joint").evaluate((joint) => {
      const ring = (el: Element, grow: number) => {
        const r = el.getBoundingClientRect();
        return {
          l: r.left - grow,
          r: r.right + grow,
          t: r.top - grow,
          b: r.bottom + grow,
        };
      };
      const hit = (p: ReturnType<typeof ring>, q: ReturnType<typeof ring>) =>
        p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
      const a = ring(joint.querySelector(".fl-joint-a")!, 3.5);
      const b = ring(joint.querySelector(".fl-joint-b")!, 0);
      const ticks = [...joint.querySelectorAll(".fl-joint-ghost")].map((t) =>
        ring(t, 0),
      );
      return {
        ab: hit(a, b),
        ticks: ticks.filter((t) => hit(t, a) || hit(t, b)).length,
      };
    });
    expect(tie, `${width}`).toEqual({ ab: false, ticks: 0 });
    await page.getByRole("button", { name: "Unpin A", exact: true }).click();
    await harness(page, /^Codex /).click();
    await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
    await harness(page, /^Claude Code /).click();

    // Another evaluation: A stays pinned in its own cohort, so no delta and
    // no line between the plates; the seam holds "≈".
    await page
      .getByLabel("Protocol evaluation", { exact: true })
      .selectOption(deepswe);
    await expect(page.locator(".fl-delta")).toContainText("Not comparable");
    const broken = page.locator('.fl-joint[data-join="break"]');
    await expect(broken).toHaveCount(1);
    await expect(broken).toContainText("≈");
    await expect(
      page.locator(".fl-joint :is(.fl-joint-bracket, [data-mark], .ev-head)"),
    ).toHaveCount(0);
    const stubs = await page.evaluate(() => {
      const plate = (key: string) =>
        document
          .querySelector(`[data-testid="frontier-observation-${key}"]`)!
          .getBoundingClientRect();
      const stub = (end: string) =>
        document
          .querySelector(`.fl-joint-stub[data-end="${end}"]`)!
          .getBoundingClientRect();
      const a = plate("a");
      const b = plate("b");
      return {
        stacked: b.top >= a.bottom - 1,
        aInside: stub("a").right <= a.right + 0.5,
        bInside: stub("b").left >= b.left - 0.5,
      };
    });
    if (!stubs.stacked) {
      expect(stubs.aInside).toBe(true);
      expect(stubs.bInside).toBe(true);
    }
  }

  // Configurations named in parentheses keep their model: the pair is
  // named in full, never as "Fable 5.1, fewer safeguards)".
  const mythos = await lib<{
    source: string;
    benchmark: string;
    a: { id: string; name: string; value: string };
    b: { id: string; name: string; value: string };
  } | null>(
    page,
    `(() => {
      const rows = scores.scoreObservations;
      const paren = scores.frontierModels.filter((m) => / \\(/.test(m.name));
      for (const a of rows) {
        if (a.value === null || !paren.some((m) => m.id === a.modelId)) continue;
        const b = rows.find((o) => o.sourceId === a.sourceId && o.benchmarkId === a.benchmarkId && o.value !== null && o.modelId !== a.modelId && paren.some((m) => m.id === o.modelId));
        if (!b) continue;
        const name = (id) => paren.find((m) => m.id === id).name;
        return { source: a.sourceId, benchmark: a.benchmarkId, a: { id: a.modelId, name: name(a.modelId), value: a.displayValue }, b: { id: b.modelId, name: name(b.modelId), value: b.displayValue } };
      }
      return null;
    })()`,
  );
  expect(mythos).not.toBeNull();
  await page.getByRole("button", { name: "Unpin A", exact: true }).click();
  await chooseCohort(page, mythos!.source, mythos!.benchmark);
  const observation = page.getByLabel("Protocol observation B", {
    exact: true,
  });
  await observation.selectOption(mythos!.a.id);
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  await observation.selectOption(mythos!.b.id);
  const sentence = page.locator(".fl-delta > p");
  await expect(sentence).toContainText(
    `A ${mythos!.a.value} for ${mythos!.a.name} and B ${mythos!.b.value} for ${mythos!.b.name}, two of the`,
  );
  await expect(sentence).not.toContainText("))");
});

/* ---- 7 ------------------------------------------------------------------ */

test("harness rows name their scaffold first and state value, unit and report", async ({
  page,
}) => {
  await open(page);
  await chooseCohort(page, deepseek, terminal);
  const expected = await lib<{ label: string; value: string; place: string }[]>(
    page,
    `(() => {
      const rows = scores.scoreObservations.filter((o) => o.sourceId === ${JSON.stringify(deepseek)} && o.benchmarkId === ${JSON.stringify(terminal)});
      const benchmark = scores.scoreBenchmarkById.get(${JSON.stringify(terminal)});
      const name = (id) => scores.frontierModelById.get(id).name;
      return rows.filter((o) => o.modelId.includes("-harness-")).map((o) => {
        const rank = cohort.competitionRank(o, rows, benchmark, name);
        return { label: lab.configurationLabel(name(o.modelId)), value: o.displayValue, place: (rank.tied ? "=" : "") + rank.position, position: rank.position, tied: rank.tied };
      });
    })()`,
  );
  const grid = page.locator(".fl-harness-grid");
  await expect(grid.getByRole("button")).toHaveCount(8);
  await expect(grid.getByRole("button", { name: /^Codex / })).toHaveCount(1);
  await expect(grid.getByRole("button", { name: /^Claude Code / })).toHaveCount(
    1,
  );
  const source = await page
    .getByLabel("Protocol source report")
    .evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text);
  for (const row of expected) {
    const button = grid
      .locator("button")
      .filter({ has: page.getByText(row.label, { exact: true }) });
    await expect(button).toHaveCount(1);
    const name = (await button.getAttribute("aria-label"))!;
    expect(
      name.startsWith(
        `${row.label} harness: ${row.value} score, higher is better`,
      ),
    ).toBe(true);
    expect(name).toContain("Terminal-Bench 2.1");
    expect(name).toContain(source);
    expect(name.endsWith("Show as B")).toBe(true);
    await expect(button.locator(".fl-harness-value")).toHaveText(row.value);
    await expect(button.locator(".fl-harness-place")).toHaveText(row.place);
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // Rows run in competition order, each bar on the one cohort scale.
  const drawn = await grid.evaluate((el) => {
    const head = document.querySelector(".fl-harness-head .ev-head")!;
    const max = Number(head.getAttribute("data-scale-max"));
    return [...el.querySelectorAll("button")].map((b) => {
      const track = b.querySelector(".ev-track")!.getBoundingClientRect();
      const bar = b.querySelector(".ev-bar")!.getBoundingClientRect();
      return {
        place: b.querySelector(".fl-harness-place")!.textContent,
        ratio: bar.right - track.left,
        expected:
          (Number(b.querySelector(".fl-harness-value")!.textContent) / max) *
          track.width,
      };
    });
  });
  const places = drawn.map((d) => Number(d.place!.replace("=", "")));
  expect(places).toEqual([...places].sort((a, b) => a - b));
  for (const d of drawn)
    expect(Math.abs(d.ratio - d.expected)).toBeLessThan(1.5);
  // Law 2 in the chart: names, places, values and the head's words never
  // touch a bar, a dot or a cohort tick, on a phone (where each row takes
  // two lines and the track the full width) and on a desktop.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await grid.scrollIntoViewIfNeeded();
    expect(
      await overlaps(page, ".fl-harness-chart", {
        texts:
          ".fl-harness-name, .fl-harness-place, .fl-harness-value, .ev-head-label:not([data-thin]), .ev-head-words",
        marks: ".ev-bar, .ev-dot, .ev-ghost",
      }),
      `${width}`,
    ).toEqual([]);
    const track = await grid
      .locator("button .ev-track")
      .first()
      .evaluate((el) => el.getBoundingClientRect().width);
    // The scale keeps a readable length: at least half the row.
    const row = (await grid.locator("button").first().boundingBox())!.width;
    expect(track / row, `${width}`).toBeGreaterThan(0.5);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Peers are ghost rows, never buttons; the bracket is decoration.
  await expect(page.locator(".fl-harness-peers button")).toHaveCount(0);
  await expect(page.locator(".fl-harness-bracket")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect(page.locator(".fl-harness-bracket")).toHaveText(
    "Same model · different scaffolds",
  );
  // A row makes its scaffold B.
  await grid.getByRole("button", { name: /^Codex / }).click();
  await expect(grid.getByRole("button", { name: /^Codex / })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("frontier-observation-b")).toContainText(
    "84.1",
  );

  // The keyboard path: Tab walks the rows in their order, each with a
  // visible ring below the top bar, and Space makes the focused row B.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await grid.locator("button").first().focus();
    const steps = await focusAudit(page, { tabs: 3 });
    const rows = await grid
      .locator("button")
      .evaluateAll((buttons) =>
        buttons.map((b) => b.getAttribute("aria-label")),
      );
    steps.forEach((step, i) => {
      const at = `${width} tab ${i + 1}`;
      expect(step?.name, at).toBe(rows[i + 1]!.slice(0, 60));
      // The shell draws the ring as an outer box-shadow (--focus-ring); a
      // pressed row's inset outline alone would not count as one.
      const outer = (step?.boxShadow ?? "")
        .split(/,(?![^()]*\))/)
        .some(
          (shadow) =>
            !shadow.includes("inset") && /0px 0px 0px [2-9]px/.test(shadow),
        );
      expect(
        outer || (step!.outline.style !== "none" && step!.outline.width >= 2),
        at,
      ).toBe(true);
      expect(step?.belowTopBar, at).toBe(true);
      expect(step?.opacity, at).toBeGreaterThan(0.99);
    });
    await page.keyboard.press("Space");
    const fourth = grid.locator("button").nth(3);
    await expect(fourth).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByTestId("frontier-observation-b").locator(".fl-value"),
    ).toHaveText(
      (await fourth.locator(".fl-harness-value").innerText()).trim(),
    );
  }
});

/* ---- 8 ------------------------------------------------------------------ */

test("amber marks only the selected release, the B choice and the primary action", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const theme of ["dark"] as const) {
    for (const width of [390, 1440]) {
      await open(page, { theme, width });
      await chooseRelease(page, "deepseek-v4-1-flash");
      await chooseCohort(page, deepseek, terminal);
      await harness(page, /^Codex /).click();
      await page
        .getByRole("button", { name: "Pin B as A", exact: true })
        .click();
      await harness(page, /^Claude Code /).click();
      await expect(
        page.locator('.fl-joint[data-join="continuous"]'),
      ).toHaveCount(1);
      const offenders = await amberScan(page, ".frontier-lab", {
        allow: AMBER_STATES,
      });
      expect(offenders, `${theme} ${width}`).toEqual([]);
      // One primary action: the dossier's "Inspect exact evidence" is an
      // ordinary button beside the others.
      await expect(page.locator(".frontier-lab .fl-primary")).toHaveCount(1);
      await expect(
        page.getByRole("button", {
          name: "Inspect exact evidence",
          exact: true,
        }),
      ).not.toHaveClass(/fl-primary/);
      // The threshold rule, an amber mark, never runs through a cell.
      const crossed = await page
        .getByTestId("frontier-threshold-ruler")
        .evaluate((ruler) => {
          const rule = ruler.querySelector(".fl-threshold-rule");
          if (!rule) return ["no rule"];
          const r = rule.getBoundingClientRect();
          const style = getComputedStyle(rule).backgroundImage;
          // The painted parts: the first 11px and the last 12px.
          const parts = style.startsWith("linear-gradient")
            ? [
                { t: r.top, b: r.top + 11 },
                { t: r.bottom - 12, b: r.bottom },
              ]
            : [{ t: r.top, b: r.bottom }];
          return [...ruler.querySelectorAll(".fl-ruler-cell")]
            .map((cell) => cell.getBoundingClientRect())
            .filter(
              (c) =>
                c.left < r.right &&
                r.left < c.right &&
                parts.some((p) => c.top < p.b && p.t < c.bottom),
            )
            .map((c) => `${Math.round(c.left)},${Math.round(c.top)}`);
        });
      expect(crossed, `${theme} ${width}`).toEqual([]);
      // Amber is present where it belongs: the selected card and B.
      for (const selector of [
        '[data-testid="frontier-release-deepseek-v4-1-flash"]',
        '.fl-harness-grid button[aria-pressed="true"]',
      ]) {
        // A ring of its own, or the light that stands on the chosen card.
        const mark = await page.locator(selector).evaluate((el) => {
          const dot = getComputedStyle(el, "::after");
          return (
            getComputedStyle(el).boxShadow !== "none" ||
            (dot.content !== "none" &&
              dot.backgroundColor === "rgb(255, 122, 26)")
          );
        });
        expect(mark, selector).toBe(true);
      }
      // Contrast: values and names 4.5:1, marks and informative lines 3:1.
      const text = await contrastOf(
        page,
        ".fl-plate-title, .fl-value, .fl-harness-value, .fl-harness-name, .fl-delta > strong, .fl-evidence-totals strong, .fl-release-card > strong, .fl-joint-delta",
      );
      expect(text.min, `${theme} ${width} text`).toBeGreaterThanOrEqual(4.5);
      const muted = await contrastOf(
        page,
        ".fl-plate-kicker, .fl-release-date, .fl-section-deck > p, .fl-fine, .fl-chapter-n",
      );
      expect(muted.min, `${theme} ${width} small text`).toBeGreaterThanOrEqual(
        4.5,
      );
      const lines = await contrastOf(page, ".fl-joint-bracket", {
        part: "border",
      });
      expect(lines.min, `${theme} ${width} bracket`).toBeGreaterThanOrEqual(3);
      const marks = await contrastOf(
        page,
        ".fl-evidence-totals .ev-mark path",
        {
          part: "stroke",
        },
      );
      expect(marks.min, `${theme} ${width} marks`).toBeGreaterThanOrEqual(3);
      // Dates are days, never ISO; no pooled figures.
      const words = await page.locator(".frontier-lab").evaluate((root) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const el = node.parentElement!;
          if (
            el.closest("code, pre, [hidden], [data-verbatim]") ||
            !el.getClientRects().length
          )
            continue;
          found.push(node.textContent ?? "");
        }
        return found.join(" ");
      });
      expect(words).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
      expect(words).not.toMatch(
        /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i,
      );
    }
  }
  // Verbatim names and conditions are the reports' own words ("CWE-Bench
  // average cost per rollout", "avg@3"): they carry [data-verbatim], so
  // the pooled-figure scan reads only the lab's own words. Identifiers in
  // notes are code, so no ISO date shows as prose.
  await open(page);
  const verbatim = await lib<{
    source: string;
    benchmark: string;
    name: string;
  }>(
    page,
    `(() => {
      const re = /\\b(average|avg|mean|median)\\b/i;
      const b = scores.scoreBenchmarks.find((m) => re.test(m.name) && scores.scoreObservations.some((o) => o.benchmarkId === m.id && o.value !== null));
      const o = scores.scoreObservations.find((o) => o.benchmarkId === b.id && o.value !== null);
      return { source: o.sourceId, benchmark: b.id, name: b.name };
    })()`,
  );
  await chooseCohort(page, verbatim.source, verbatim.benchmark);
  const metricName = page
    .getByTestId("frontier-observation-b")
    .locator(".fl-metric-name");
  await expect(metricName).toHaveText(verbatim.name);
  await expect(metricName).toHaveAttribute("data-verbatim", "");
  await expect(
    page.locator(".fl-scenario-context strong[data-verbatim]"),
  ).toHaveText(verbatim.name);
  await page.getByTestId("frontier-observation-b").locator("summary").click();
  for (const row of await page.locator(".fl-protocol-row > summary").all())
    await row.click();
  await page.getByRole("button", { name: /^Open all \d+ reports$/ }).click();
  for (const plane of await page.locator(".fl-report-plane > summary").all())
    await plane.click();
  const scanned = await page.locator(".frontier-lab").evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!;
      if (
        el.closest("code, pre, [hidden], [data-verbatim]") ||
        !el.getClientRects().length
      )
        continue;
      found.push(walker.currentNode.textContent ?? "");
    }
    return found.join(" ");
  });
  expect(scanned).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
  expect(scanned).not.toMatch(
    /\b(average|avg|mean|median|percentile|composite|overall score|combined score|total score|index score)\b/i,
  );
  await expect(
    page
      .locator(".fl-report-content code")
      .filter({ hasText: /20\d\d-\d\d-\d\d/ }),
  ).not.toHaveCount(0);

  // The provider label stays on one line from 320 to 1920.
  for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const lines = await page
      .locator(".fl-provider > span")
      .evaluate((el) => el.getClientRects().length);
    expect(lines, `${width}`).toBe(1);
  }
});

/* ---- 9 ------------------------------------------------------------------ */

test("the delta bracket swaps in after B settles and never stretches between values", async ({
  page,
}) => {
  await open(page, { still: false });
  await chooseCohort(page, deepseek, terminal);
  await harness(page, /^Codex /).click();
  await page.getByRole("button", { name: "Pin B as A", exact: true }).click();
  await harness(page, /^Claude Code /).click();
  const bracket = page.locator(".fl-joint-bracket");
  await expect(bracket).toHaveAttribute("data-ready", "true");
  // B's glide and the swap-in ease on the standard curve, never a spring.
  const easing = await page.evaluate(() =>
    ['.fl-joint [data-mark="b"]', ".fl-joint-bracket"].map((selector) => {
      const style = getComputedStyle(document.querySelector(selector)!);
      return [style.transitionProperty, style.transitionTimingFunction];
    }),
  );
  expect(easing).toEqual([
    ["translate", "cubic-bezier(0.2, 0, 0, 1)"],
    ["opacity", "cubic-bezier(0.2, 0, 0, 1)"],
  ]);
  await page.locator(".fl-joint").scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const oldWidth = (await bracket.boundingBox())!.width;
  const next = await lib<{ id: string; delta: string }>(
    page,
    `(() => {
      const rows = scores.scoreObservations.filter((o) => o.sourceId === ${JSON.stringify(deepseek)} && o.benchmarkId === ${JSON.stringify(terminal)});
      const codex = rows.find((o) => o.modelId.endsWith("-harness-codex"));
      const pi = rows.find((o) => o.modelId.endsWith("-harness-pi"));
      return { id: pi.modelId, delta: lab.formatDelta(lab.rawScoreDelta(codex, pi, scores.scoreBenchmarks)) };
    })()`,
  );
  const piLabel = await page
    .locator(".fl-harness-grid button")
    .filter({ has: page.getByText("Pi", { exact: true }) })
    .getAttribute("aria-label");
  const frames = await sampleFrames(
    page,
    () => {
      const joint = document.querySelector(".fl-joint")!;
      const b = joint.querySelector('[data-mark="b"]') as HTMLElement | null;
      const bracket = joint.querySelector(
        ".fl-joint-bracket",
      ) as HTMLElement | null;
      const label = joint.querySelector(
        ".fl-joint-delta",
      ) as HTMLElement | null;
      const value = (selector: string) =>
        [...document.querySelectorAll(selector)].map((el) => el.textContent);
      return {
        bx: b ? b.getBoundingClientRect().left : null,
        width: bracket ? bracket.getBoundingClientRect().width : null,
        opacity: bracket ? Number(getComputedStyle(bracket).opacity) : 0,
        label: label?.textContent ?? "",
        labelOpacity: label ? Number(getComputedStyle(label).opacity) : 0,
        delta: document.querySelector(".fl-delta > strong")?.textContent ?? "",
        values: [
          ...value(
            '[data-testid="frontier-observation-b"] .fl-value, [data-testid="frontier-observation-a"] .fl-value, .fl-harness-value',
          ),
          document
            .querySelector(".fl-ruler-input")
            ?.getAttribute("aria-valuetext") ?? "",
        ],
      };
    },
    {
      every: 16,
      for: 1000,
      arg: piLabel,
      trigger: (name) =>
        (
          document.querySelector(
            `.fl-harness-grid button[aria-label="${CSS.escape(name as string)}"]`,
          ) as HTMLElement
        ).click(),
    },
  );
  const last = frames.at(-1)!.value;
  const newWidth = last.width!;
  expect(last.delta).toBe(next.delta);
  expect(last.label).toBe(next.delta);
  const lo = Math.min(oldWidth, newWidth) + 1;
  const hi = Math.max(oldWidth, newWidth) - 1;
  for (const { t, value } of frames) {
    // The bracket is either the old one or the new one, never in between.
    if (value.width !== null && value.opacity > 0.01)
      expect(value.width < lo || value.width > hi, `t=${t}`).toBe(true);
    // The delta in words is the new delta from the first frame; the label
    // on the bracket is nothing (unseen) or the new delta.
    expect(value.delta, `t=${t}`).toBe(next.delta);
    if (value.labelOpacity > 0.01)
      expect(value.label, `t=${t}`).toBe(next.delta);
    // Values never count or roll: every frame prints the final text.
    expect(value.values, `t=${t}`).toEqual(last.values);
  }
  // It swaps in only after B settles: while B is still gliding, it is unseen.
  const settledAt = frames.find(
    ({ value }) => value.bx !== null && Math.abs(value.bx - last.bx!) < 0.5,
  )!.t;
  for (const { t, value } of frames.filter((f) => f.t < settledAt - 20))
    expect(value.opacity, `t=${t}`).toBeLessThan(0.02);
  expect(frames.some(({ value }) => value.opacity > 0.98)).toBe(true);
  // B glides without overshoot: every sampled x lies between its ends.
  const xs = frames.map((f) => f.value.bx!).filter((x) => x !== null);
  const [from, to] = [xs[0], last.bx!];
  for (const x of xs)
    (expect(x).toBeGreaterThanOrEqual(Math.min(from, to) - 0.5),
      expect(x).toBeLessThanOrEqual(Math.max(from, to) + 0.5));
  await expect(page.getByLabel("Protocol observation B")).toHaveValue(next.id);
});
