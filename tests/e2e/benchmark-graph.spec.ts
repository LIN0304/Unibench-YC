import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  amberPixels,
  amberScan,
  chromeOnDataScan,
  contrastOf,
  cursorShape,
  overlaps,
  reducedMotionPass,
  sampleFrames,
  targets,
  textFloor,
  weightAudit,
} from "./helpers/audit";

// The Benchmark graph (rebuilt SPEC §3.2, U16): every catalog record under
// its family and capability domain; the Universe with its domain board and
// family dossier; version families on one release timeline; every dated
// family, version, track and port with its date's status; when reports first
// name records; and the table of every family. It arrives in stages (the
// heading and table rows first, the graph once laid out), reads the same in
// words as in marks, and never draws a missing date as a date.
test.describe.configure({ mode: "parallel" });

const VIEW = "/dashboard?view=lineage";

async function open(
  page: Page,
  { width = 1440, height = 1000, still = false, query = "" } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${VIEW}${query}`);
  // The view's content has committed (SPEC R-20): never a delay.
  await page
    .locator('main[data-view-ready="lineage"]')
    .waitFor({ state: "attached" });
  return errors;
}
/** Every deferred slice has run (C-12.6). */
const complete = (page: Page) =>
  page
    .locator('.lineage[data-stage="complete"]')
    .waitFor({ state: "attached" });
/** The Universe is laid out and focusable (C-12.4). */
const graphReady = (page: Page) =>
  page
    .locator(".lg-universe-svg[data-graph-ready]")
    .waitFor({ state: "attached" });
/** Brings the graph into view and waits for its one arrival to end. */
async function arrived(page: Page) {
  await page.locator(".lg-frame").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".lg-universe-svg")).toHaveAttribute(
    "data-arrival",
    "done",
  );
}
const focusedName = (page: Page) =>
  page.evaluate(
    () =>
      document.activeElement?.getAttribute("aria-label") ??
      document.activeElement?.textContent?.trim() ??
      "",
  );
const frame = (page: Page, chapter: string) =>
  page.locator(`#lg-ch-${chapter} .lg-frame-long`);

/** RFC 4180 rows (quoted cells, doubled quotes, \n or \r\n). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test("the first paint holds the heading, the status line and table rows; the graph follows", async ({
  page,
}) => {
  // Which DOM batch first held each piece (one batch per commit).
  await page.addInitScript(() => {
    const seen: Record<string, number> = {};
    let batch = 0;
    const probes: [string, string][] = [
      ["h2", "#lg-universe-title"],
      ["status", ".lineage .lg-status"],
      ["rows", "#lg-every tbody tr[data-family]"],
      ["svg", ".lg-universe-svg"],
    ];
    new MutationObserver(() => {
      batch += 1;
      for (const [key, selector] of probes)
        if (!(key in seen) && document.querySelector(selector))
          seen[key] = batch;
    }).observe(document, { childList: true, subtree: true });
    (window as unknown as { __lgSeen: Record<string, number> }).__lgSeen =
      seen;
  });
  const errors = await open(page);
  // The view's first heading, under App's h1, and the status line verbatim.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Benchmark graph",
  );
  await expect(page.locator(".lineage").locator("h2, h3").first()).toHaveText(
    "Universe",
  );
  await expect(page.locator(".lineage .lg-status")).toHaveAttribute(
    "role",
    "note",
  );
  await expect(page.locator(".lineage .lg-status")).toHaveText(
    "Catalog snapshot 6 Sep 2026 · version history imported 21 Oct 2026 — an import date, not a check date.",
  );
  await expect(
    page.getByRole("button", { name: "Export families (CSV)" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Benchmark catalog" }).first(),
  ).toBeVisible();
  await graphReady(page);
  const seen = await page.evaluate(
    () => (window as unknown as { __lgSeen: Record<string, number> }).__lgSeen,
  );
  // Heading, status line and the first rows share one commit; the graph
  // arrives in a later one, after its layout ran in idle slices.
  expect(seen.rows).toBe(seen.h2);
  expect(seen.status).toBe(seen.h2);
  expect(seen.svg).toBeGreaterThan(seen.h2);
  // The graph's status region speaks only once the graph is drawn.
  await expect(page.locator(".lg-graph-status")).toHaveAttribute(
    "role",
    "status",
  );
  expect(errors).toEqual([]);
});

test("every chapter says what it counts, in the spec's words", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  // Chapter 01.
  await expect(frame(page, "universe")).toHaveAttribute(
    "data-frame",
    "01 :: UNIVERSE :: 363 FAMILIES :: 527 RECORDS",
  );
  await expect(page.locator("#lg-ch-universe .lg-deck")).toHaveText(
    "527 catalog records in 363 families, under 14 capability domains. A record is one catalog entry — a dataset, suite, version, track, port, index or report-only evaluation — so records are not a count of independent benchmarks. Efficiency and robotics hold no family yet; 4 families are not yet placed in a domain.",
  );
  const chips = page.getByRole("toolbar", { name: /^Capability domains/ });
  await expect(
    chips.getByRole("button", { name: "Agentic execution 45 families · 69 records" }),
  ).toBeVisible();
  await expect(
    chips.getByRole("button", {
      name: "Software engineering 50 families · 103 records",
    }),
  ).toBeVisible();
  await expect(page.locator(".lg-filter-words")).toHaveText(
    "Showing all 363 families.",
  );
  // Chapter 02.
  await expect(frame(page, "versions")).toHaveAttribute(
    "data-frame",
    "02 :: VERSION FAMILIES :: 8 FAMILIES :: 23 VERSIONS",
  );
  await expect(page.locator("#lg-ch-versions .lg-deck")).toHaveText(
    "8 families have more than one version in this snapshot. Each lane places a family's versions at their dates and links them in the curated version-number order; in every dated chain the two orders agree. Hollow marks are dates from one source only.",
  );
  // What the history leaves open about the owner's two named families
  // (SPEC §0.2), until the history refresh closes it.
  await expect(page.locator("#lg-ch-versions .lg-open-items")).toHaveText(
    "Open items: whether FrontierMath v3 and v4 exist is not checked; FrontierMath v1 (original) and Terminal-Bench 1.0 are not confirmed as separate versions; Terminal-Bench 2.1's date has one source.",
  );
  // Chapter 03.
  await expect(frame(page, "dates")).toHaveAttribute(
    "data-frame",
    "03 :: RELEASE DATES :: 268 DATED :: 149 FAMILIES UNDATED",
  );
  await expect(page.locator("#lg-ch-dates")).toContainText(
    "214 of 363 families have at least one date",
  );
  await expect(page.locator("#lg-ch-dates")).toContainText(
    "61 with a confirmed date",
  );
  await expect(page.locator("#lg-ch-dates .lg-deck")).toHaveText(
    "268 dates across families, versions, tracks and ports, Feb 2018 to Sep 2026: 76 confirmed, 183 unverified dates (one source), 9 dates where sources disagree. 80 dates are known only to the month. 149 of 363 families have no date at all; they are listed apart, never placed at the start of the axis. 97 of the dates belong to benchmarks catalogued only through a port: each is the benchmark's own date (paper or announcement), not the port's.",
  );
  await expect(page.locator("#lg-ch-dates .lg-chart-note")).toHaveText(
    "Dates of this catalog's families; earlier years hold only the families a 2026 catalog still lists. A count, not a release rate.",
  );
  // Chapter 04.
  await expect(frame(page, "reports")).toHaveAttribute(
    "data-frame",
    "04 :: FIRST NAMED IN A REPORT :: 173 RECORDS",
  );
  await expect(page.locator("#lg-ch-reports .lg-tally")).toHaveText(
    /^173 catalog records first named in a dated report; 11 catalog records named only in reports with no date \(.*Inkling-Small.*\); 343 never named in an imported report\.$/,
  );
  await expect(page.locator("#lg-ch-reports .lg-chart-note")).toContainText(
    "A count, not a ranking.",
  );
  await expect(page.locator("#lg-ch-reports .lg-chart-note")).toContainText(
    "not a release date",
  );
  // Chapter 05.
  await expect(frame(page, "every")).toHaveAttribute(
    "data-frame",
    "05 :: EVERY FAMILY :: 363 FAMILIES :: 527 RECORDS",
  );
  await expect(page.locator("#lg-every caption")).toHaveText(
    "363 families · 527 catalog records",
  );
  // Units match what is counted (R-1, A-U16-7): no record count called
  // benchmarks, no observations beside cells, no check date anywhere.
  const text = (await page.locator(".lineage").innerText()).replace(/\s+/g, " ");
  expect(text).not.toMatch(/\d[\d,]* (benchmarks|observations)\b/);
  expect(text).not.toMatch(/\bmodels\b/);
  expect(text).not.toMatch(/(?<!not )\bchecked\b|\bas of\b/i);
});

test("the dossier counts with units and names no check date", async ({
  page,
}) => {
  await open(page, { still: true, query: "&family=terminal-bench" });
  const dossier = page.locator(".lg-dossier");
  await expect(dossier.getByRole("heading", { name: "Terminal-Bench" })).toBeFocused();
  await expect(dossier).toContainText(
    "9 catalog records · 21 score cohorts · 129 score cells (14 of them in 2 score rows not linked to a record) · 16 reports · 55 model configurations",
  );
  // 2.1's date rests on one source, and the dossier says why.
  await expect(dossier).toContainText("2.1 · ◇ 6 May 2026 (day, unverified)");
  await expect(dossier).toContainText("one source, no independent check");
  await expect(dossier).toContainText(
    "1.0 — dated May 2025 (confirmed); not confirmed as a separate version",
  );
  const words = (await dossier.innerText()).replace(/\s+/g, " ");
  expect(words).not.toMatch(/(?<!not )\bchecked\b|\bas of\b/i);
  expect(words).not.toMatch(/\d models\b/);
  // Member records link to the catalog inspector; reviewed versions to
  // Benchmark intelligence.
  await expect(
    dossier.locator('a[href*="view=explore&selected="]').first(),
  ).toBeAttached();
  await expect(dossier.getByRole("link", { name: /Benchmark intelligence/ }).first()).toBeAttached();
});

test("the keyboard walks the Universe, opens a domain and a family, and Escape comes back", async ({
  page,
}) => {
  await open(page);
  await graphReady(page);
  // Header actions → domain toolbar (one stop) → the two toggles → the graph.
  await page.getByRole("button", { name: "Only families with versions" }).focus();
  await page.keyboard.press("Tab");
  expect(await focusedName(page)).toBe(
    "Software engineering, 50 families · 103 records",
  );
  await page.keyboard.press("ArrowRight");
  expect(await focusedName(page)).toBe(
    "Agentic execution, 45 families · 69 records",
  );
  // Every node is a button with its whole name.
  await expect(
    page.getByRole("button", {
      name: "Agentic execution, 45 families · 69 records",
      exact: true,
    }),
  ).toBeAttached();
  // Enter opens the domain's board, and the key pressed straight after acts
  // on the board, not on a level still leaving.
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("heading", {
      name: "Agentic execution: 45 families · 69 records",
    }),
  ).toBeVisible();
  await expect(page.locator(".lineage [aria-live=polite]")).toHaveText(
    "Agentic execution: 45 families · 69 records",
  );
  const rows = page.locator(".lg-board .lg-row");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(rows.nth(0)).toBeFocused();
  await expect(rows.nth(0)).toContainText("Terminal-Bench");
  await expect(page).toHaveURL(/[?&]domain=agents(&|$)/);
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".lg-dossier").getByRole("heading", { name: "Terminal-Bench" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/[?&]family=terminal-bench(&|$)/);
  await page.keyboard.press("Escape");
  await expect(rows.nth(0)).toBeFocused();
  await page.keyboard.press("Escape");
  expect(await focusedName(page)).toBe(
    "Agentic execution, 45 families · 69 records",
  );
  await expect(page).not.toHaveURL(/[?&](domain|family)=/);
});

test("Escape straight after opening a dossier lands back on the family's row", async ({
  page,
}) => {
  // The board is still inside its 200 ms exit when Escape brings it back:
  // the same board returns, and focus must return to the row with it.
  await open(page, { query: "&domain=agents" });
  await complete(page);
  const rows = page.locator(".lg-board .lg-row");
  await expect(rows.first()).toBeFocused();
  const family = (await rows.first().locator(".lg-row-name").textContent())!;
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(rows.first()).toBeFocused();
  await expect(rows.first()).toContainText(family);
  await expect(page.locator(".lg-dossier")).toHaveCount(0);
});

test("export writes every family to CSV, with the spec's columns and no formula cells", async ({
  page,
}) => {
  await open(page, { still: true });
  await page.locator("#lg-every tbody tr[data-family]").first().waitFor();
  const action = page.getByRole("button", { name: "Export families (CSV)" });
  await expect(action).not.toHaveAttribute("aria-disabled", "true");
  const download = page.waitForEvent("download");
  await action.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("unibench-benchmark-families.csv");
  const rows = parseCsv((await readFile(await file.path(), "utf8")).replace(/^﻿/, ""));
  expect(rows[0].join(",")).toBe(
    "Domain,Family,Kind,Versions,Release date,Date status,Earliest dated part,Tracks,Implementations,Records,Score cohorts,Reports,First named in a report,Last named in a report",
  );
  const data = rows.slice(1);
  expect(data).toHaveLength(363);
  for (const row of data) expect(row).toHaveLength(14);
  const own = data.filter((r) => r[4] !== "");
  const partOnly = data.filter((r) => r[4] === "" && r[6] !== "");
  const neither = data.filter((r) => r[4] === "" && r[6] === "");
  expect([own.length, partOnly.length, neither.length]).toEqual([95, 119, 149]);
  // Every dated family carries its status; an undated one carries none.
  for (const row of own) expect(row[5]).toMatch(/^(confirmed|single-source|disputed)$/);
  for (const row of neither) expect(row[5]).toBe("");
  // The formula guard: no cell a spreadsheet would run.
  for (const row of data)
    for (const cell of row) expect(cell).not.toMatch(/^\s*[=+@-]/);
  await expect(
    page.locator(".lineage [role=status]").filter({ hasText: /Exported/ }),
  ).toHaveText("Exported 363 families as CSV");
});

test("a deep link opens FrontierMath's dossier with its note and its unconfirmed versions", async ({
  page,
}) => {
  await open(page, { query: "&family=frontiermath" });
  const dossier = page.locator(".lg-dossier");
  await expect(dossier.getByRole("heading", { name: "FrontierMath" })).toBeFocused();
  await expect(dossier).toContainText(
    "v2 is the only version in this snapshot. Later versions: not confirmed by a sourced check.",
  );
  for (const plate of [
    "v1 (original) — dated Nov 2024 (confirmed); not confirmed as a separate version",
    "v3 — not checked; no date",
    "v4 — not checked; no date",
  ])
    await expect(dossier).toContainText(plate);
});

test("from a deep-linked dossier the URL keeps the family until Back to Universe", async ({
  page,
}) => {
  await open(page, { query: "&family=frontiermath" });
  const dossier = page.locator(".lg-dossier");
  await expect(dossier.getByRole("heading", { name: "FrontierMath" })).toBeFocused();
  await dossier.getByRole("button", { name: "Back to Mathematics" }).click();
  await expect(page).toHaveURL(/[?&]domain=mathematics(&|$)/);
  await expect(page).toHaveURL(/[?&]family=frontiermath(&|$)/);
  await expect(
    page.getByRole("heading", { name: "Mathematics: 9 families · 18 records" }),
  ).toBeVisible();
  await expect(page.locator(".lg-board .lg-row").filter({ hasText: "FrontierMath" })).toBeFocused();
  await page.getByRole("button", { name: "Back to Universe" }).click();
  await expect(page).not.toHaveURL(/[?&](domain|family)=/);
  // Focus returns to the sector the board was opened from (once the graph
  // a deep link skipped is laid out).
  await expect.poll(() => focusedName(page)).toBe("Mathematics, 9 families · 18 records");
});

test("filters change opacity only, and say in words what they dim", async ({
  page,
}) => {
  await open(page, { still: true });
  await graphReady(page);
  const boxes = () =>
    page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".lg-universe-svg :is(.lg-point, .lg-bead, .lg-label, .lg-plate)",
        ),
      ].map((el) => {
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(",");
      }),
    );
  const before = await boxes();
  expect(before.length).toBeGreaterThan(363);
  await page.getByRole("button", { name: "Only families with versions" }).click();
  await expect(page.locator(".lg-filter-words")).toHaveText(
    "Showing 8 of 363 families: those with more than one version. The other 355 are dimmed, in place.",
  );
  expect(await boxes()).toEqual(before);
  // Dimmed, never hidden: every point is still drawn, at 1 or .55.
  const opacities = await page.evaluate(() =>
    [...document.querySelectorAll(".lg-universe-svg .lg-point")].map((el) =>
      Number(el.getAttribute("opacity") ?? 1),
    ),
  );
  expect(opacities).toHaveLength(363);
  expect(opacities.filter((o) => o === 1)).toHaveLength(8);
  expect(opacities.filter((o) => o === 0.55)).toHaveLength(355);
  await page
    .getByRole("toolbar", { name: /^Capability domains/ })
    .getByRole("button", { name: /^Agentic execution/ })
    .click();
  await expect(page.locator(".lg-filter-words")).toHaveText(
    "Showing 3 of 363 families: those in Agentic execution and with more than one version. The other 360 are dimmed, in place.",
  );
  expect(await boxes()).toEqual(before);
});

for (const [width, height] of [
  [320, 700],
  [375, 812],
  [768, 1024],
  [1440, 1000],
] as const)
  test(`at ${width}px nothing overflows, text and targets keep their floors, one family list is in the DOM`, async ({
    page,
  }) => {
    await open(page, { width, height, still: true });
    await complete(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
    expect(await textFloor(page, ".lineage")).toEqual([]);
    expect(await targets(page, ".lineage")).toEqual([]);
    const cells = await page.evaluate(() =>
      [...document.querySelectorAll(".lineage .cs-table td")].map((td) =>
        parseFloat(getComputedStyle(td).fontSize),
      ),
    );
    for (const size of cells) expect(size).toBeGreaterThanOrEqual(14);
    // App's h1 stays within its column.
    const h1 = await page.locator("h1.page-title").evaluate((el) => ({
      right: el.getBoundingClientRect().right,
      column: el.parentElement!.getBoundingClientRect().right,
    }));
    expect(h1.right).toBeLessThanOrEqual(h1.column + 0.5);
    // Below 700px of chapter width the outline replaces the graph and the
    // table; never both lists at one width.
    const narrow = await page.locator("#lg-ch-universe").evaluate((el) => {
      const cs = getComputedStyle(el);
      return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) < 700;
    });
    expect(narrow).toBe(width < 1000);
    if (narrow) {
      await expect(page.locator(".lg-outline")).toBeVisible();
      await expect(page.locator("#lg-every")).toHaveCount(0);
      await expect(page.locator(".lg-universe-svg")).toHaveCount(0);
      const ids = await page
        .locator(".lg-outline li[data-family]")
        .evaluateAll((els) => els.map((el) => el.getAttribute("data-family")));
      expect(new Set(ids).size).toBe(363);
    } else {
      await expect(page.locator(".lg-outline")).toHaveCount(0);
      await expect(page.locator("#lg-every tbody tr[data-family]")).toHaveCount(363);
      await expect(page.locator(".lg-universe-svg")).toBeAttached();
    }
  });

test("the graph and the table list the same 363 families; the table keeps the precedes order", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  const graph = await page
    .locator(".lg-universe-svg [data-family]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-family")!).sort());
  const table = await page
    .locator("#lg-every tbody tr[data-family]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-family")!).sort());
  expect(new Set(graph).size).toBe(363);
  expect(graph).toEqual(table);
  await expect(
    page.locator('#lg-every tr[data-family="terminal-bench"] td').nth(3),
  ).toHaveText(
    "2.0 · 7 Nov 2025 (day) · announcement; 2.1 · ◇ 6 May 2026 (day, unverified) · announcement; 3.0 · Jul 2026 (month) · announcement · formerly FrontierBench; 4.0 · Aug 2026 (month) · announcement",
  );
  // Release date cells: a family's own date, else its earliest dated part,
  // else Undated in missing ink.
  await expect(
    page.locator('#lg-every tr[data-family="terminal-bench"] td').nth(4),
  ).toHaveText("May 2025 (confirmed)");
  const cells = await page
    .locator("#lg-every tbody tr td:nth-child(5)")
    .evaluateAll((els) => els.map((el) => el.textContent ?? ""));
  expect(cells.filter((t) => t.startsWith("No family date · "))).toHaveLength(119);
  expect(cells.filter((t) => t === "Undated")).toHaveLength(149);
  // Named only in an undated report: words, never a dash.
  const named = await page
    .locator("#lg-every tbody tr td:nth-child(11)")
    .evaluateAll((els) => els.map((el) => el.textContent ?? ""));
  expect(named.filter((t) => t === "Named only in an undated report")).toHaveLength(2);
  expect(named.filter((t) => t === "—" || t === "")).toHaveLength(0);
});

test("chapter 02 draws each version family on one release timeline", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  const lanes = await page
    .locator("#lg-ch-versions [data-lane]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-lane")));
  // Terminal-Bench, then FrontierMath's card, then the other seven.
  expect(lanes).toEqual([
    "terminal-bench",
    "frontiermath",
    "arc-agi",
    "osworld",
    "tau-bench",
    "aa-intelligence-index",
    "cyberseceval",
    "aime",
    "public-benefits-bench",
  ]);
  const tb = page.locator('#lg-ch-versions [data-lane="terminal-bench"]');
  await expect(tb.locator(".lg-ladder li")).toHaveText([
    "2.0 · 7 Nov 2025 (day) · announcement",
    "2.1 · ◇ 6 May 2026 (day, unverified) · announcement",
    "3.0 · Jul 2026 (month) · announcement · formerly FrontierBench",
    "4.0 · Aug 2026 (month) · announcement",
  ]);
  // Drawn at 1440: each bead at its date, every version labelled, 2.1
  // hollow, the links in order and never crossing.
  await expect(tb.locator(".lg-lane-label")).toHaveText(["2.0", "2.1", "3.0", "4.0"]);
  const marks = await tb.locator(".lg-mark").evaluateAll((els) =>
    els.map((el) => ({
      mark: el.getAttribute("data-mark"),
      x: el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2,
    })),
  );
  expect(marks.map((m) => m.mark)).toEqual([
    "confirmed-day",
    "hollow-day",
    "confirmed-month",
    "confirmed-month",
  ]);
  for (let i = 1; i < marks.length; i++) expect(marks[i].x).toBeGreaterThan(marks[i - 1].x);
  await expect(tb.locator(".lg-lane-link")).toHaveCount(3);
  // FrontierMath: v2 alone, the note, three plates; plates are words with no
  // link and no place on an axis.
  const fm = page.locator('[data-family-card="frontiermath"]');
  await expect(fm.locator(".lg-mark")).toHaveCount(1);
  await expect(fm).toContainText(
    "v2 is the only version in this snapshot. Later versions: not confirmed by a sourced check.",
  );
  await expect(fm.locator(".lg-plate-word")).toHaveText([
    "v1 (original) — dated Nov 2024 (confirmed); not confirmed as a separate version",
    "v3 — not checked; no date",
    "v4 — not checked; no date",
  ]);
  await expect(fm).toContainText("Tier 4 is a difficulty tier, not version 4");
  const plates = page.locator("#lg-ch-versions .lg-plate-word");
  await expect(plates.locator("a, button, [role=button], [tabindex]")).toHaveCount(0);
  expect(
    await plates.evaluateAll((els) => els.filter((el) => el.closest("svg")).length),
  ).toBe(0);
  // CyberSecEval 1 is drawn unlinked, outside the curated order.
  const cse = page.locator('#lg-ch-versions [data-lane="cyberseceval"]');
  await expect(cse.locator(".lg-lane-name")).toContainText("Order not established for: 1");
  await expect(cse.locator(".lg-lane-link")).toHaveCount(2);
  // The five undated versions sit in the gutter after the axis end, never on it.
  const undated = await page
    .locator("#lg-ch-versions .lg-mark[data-mark=undated]")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
  expect(undated).toHaveLength(5);
  const gutter = await page
    .locator("#lg-ch-versions .lg-axis-label.is-missing")
    .evaluate((el) => el.getBoundingClientRect().x);
  for (const x of undated) expect(x).toBeGreaterThanOrEqual(gutter - 1);
  await expect(page.locator("#lg-ch-versions .lg-axis-note")).toContainText("scale break");
});

test("chapter 03 counts every dated entry by its status, kind and first year", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  const years = page.locator("#lg-ch-dates .lg-years-dl > div");
  const counts = await years.evaluateAll((els) =>
    els.map((el) => [el.querySelector("dt")!.textContent, el.querySelector("dd")!.textContent]),
  );
  expect(counts.map(([year, words]) => `${year}: ${words!.match(/^\d+/)?.[0]}`)).toEqual([
    "2018: 3",
    "2019: 5",
    "2020: 3",
    "2021: 4",
    "2022: 4",
    "2023: 16",
    "2024: 51",
    "2025: 57",
    "2026: 68",
    "Years disagree: 3",
    "Undated: 149",
  ]);
  expect(counts[9][1]).toBe("3 families: KernelBench, LMArena, MCP Atlas");
  expect(counts[8][1]).toMatch(/^68 families first dated in 2026 .*to the 21 Oct 2026 import$/);
  // The by-kind table: one row per kind, never summed into one column.
  const table = page.locator("#lg-ch-dates .lg-kind-table tbody tr");
  const rows = await table.evaluateAll((els) =>
    els.map((tr) => [...tr.querySelectorAll("th, td")].map((c) => c.textContent).join(" ")),
  );
  expect(rows).toEqual([
    "Family 1 0 1 0 2 3 14 28 44 2 95",
    "Family, known through its port 2 4 2 3 2 9 36 25 14 0 97",
    "Version 0 1 0 0 0 1 4 5 22 0 33",
    "Track 0 0 0 0 0 3 4 9 13 1 30",
    "Port 0 0 0 1 0 1 4 5 2 0 13",
    "All kinds 3 5 3 4 4 17 62 72 95 3 268",
  ]);
  // A port-only family's mark is its benchmark's own date, never a port date.
  const names = await page
    .locator("#lg-ch-dates [data-entry]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
  expect(names).toHaveLength(268);
  const viaPort = names.filter((n) => / known here through its .+ port · benchmark date /.test(n));
  expect(viaPort).toHaveLength(97);
  for (const n of names) expect(n).not.toMatch(/port date/);
  // Disputed dates are never one point; a month is a bar.
  const geometry = await page.locator("#lg-ch-dates .lg-entry").evaluateAll((els) =>
    els.map((g) => ({
      ticks: g.querySelectorAll('[data-mark="disputed"]').length,
      month: [...g.querySelectorAll('[data-mark$="month"]')].map((m) => {
        const r = m.getBoundingClientRect();
        return r.width > r.height;
      }),
    })),
  );
  expect(geometry.filter((g) => g.ticks > 0).every((g) => g.ticks >= 2)).toBe(true);
  expect(geometry.filter((g) => g.ticks > 0)).toHaveLength(9);
  expect(geometry.flatMap((g) => g.month).every(Boolean)).toBe(true);
  // Nothing undated is drawn at the axis start: every mark sits right of 2018's gridline.
  const left = await page.locator("#lg-ch-dates .lg-grid").first().evaluate((el) => el.getBoundingClientRect().x);
  const xs = await page
    .locator("#lg-ch-dates .lg-entry")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
  for (const x of xs) expect(x).toBeGreaterThanOrEqual(left - 0.5);
  await expect(page.locator("#lg-ch-dates .lg-details summary").last()).toHaveText(
    "149 families and 21 drawn versions have no date",
  );
});

test("chapter 04 adds every catalog record up and marks September partial", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  const columns = page.locator("#lg-ch-reports .lg-col[role=img]");
  const labels = await columns.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")!));
  expect(labels).toEqual([
    "20 catalog records first named in Jun 2026",
    "61 catalog records first named in Jul 2026",
    "33 catalog records first named in Aug 2026",
    "59 catalog records first named in Sep 2026 (through 10 Sep)",
  ]);
  const named = labels.reduce((sum, l) => sum + Number(l.match(/^\d+/)![0]), 0);
  const tally = (await page.locator("#lg-ch-reports .lg-tally").textContent())!;
  const [n, a, b] = tally.match(/\d+(?= (catalog records|never))/g)!.map(Number);
  expect([n, a, b]).toEqual([173, 11, 343]);
  expect(named).toBe(n);
  expect(n + a + b).toBe(527);
  const september = columns.last();
  await expect(september).toHaveClass(/is-partial/);
  await expect(september.locator(".lg-col-note")).toHaveText("through 10 Sep");
  expect(
    await september.locator(".lg-col-stack").evaluate((el) => getComputedStyle(el).outlineStyle),
  ).toBe("dashed");
  await expect(page.locator("#lg-ch-reports .lg-month-list li")).toHaveText([
    "20 catalog records first named in Jun 2026",
    "61 catalog records first named in Jul 2026",
    "33 catalog records first named in Aug 2026",
    "59 catalog records first named in Sep 2026 (through 10 Sep)",
  ]);
});

test("the C-17 marks keep their sizes, strokes and dashes", async ({ page }) => {
  await open(page, { still: true });
  await complete(page);
  const marks = await page.evaluate(() => {
    const out: Record<string, { r: number; h: number; w: number; stroke: number; dash: string; fill: string; bg: string }[]> = {};
    for (const el of document.querySelectorAll<SVGGraphicsElement>(
      "#lg-ch-versions [data-mark], #lg-ch-dates [data-mark]",
    )) {
      const kind = el.getAttribute("data-mark")!;
      const scale = el.getScreenCTM()?.a ?? 1;
      const style = getComputedStyle(el);
      const box = el.getBBox();
      (out[kind] ??= []).push({
        r: el.tagName === "circle" ? Number(el.getAttribute("r")) * scale : NaN,
        h: box.height * scale,
        w: box.width * scale,
        stroke: parseFloat(style.strokeWidth) * scale,
        dash: style.strokeDasharray,
        fill: style.fill,
        bg: getComputedStyle(document.body).backgroundColor,
      });
    }
    return out;
  });
  const kinds = Object.keys(marks).sort();
  expect(kinds).toEqual(
    expect.arrayContaining(["confirmed-day", "confirmed-month", "disputed", "hollow-day", "hollow-month", "sourced-only"]),
  );
  for (const m of marks["confirmed-day"]) {
    expect(m.r).toBeCloseTo(4, 1);
    expect(m.fill).not.toBe("none");
    expect(m.fill).not.toBe(m.bg);
  }
  for (const m of marks["hollow-day"]) {
    expect(m.r).toBeCloseTo(4, 1);
    expect(m.stroke).toBeCloseTo(1.5, 1);
    expect(m.fill).toBe(m.bg);
  }
  for (const m of marks["confirmed-month"]) {
    expect(m.h).toBeCloseTo(6, 1);
    expect(m.fill).not.toBe(m.bg);
  }
  for (const m of marks["hollow-month"]) {
    expect(m.h).toBeCloseTo(6, 1);
    expect(m.stroke).toBeCloseTo(1.5, 1);
    expect(m.fill).toBe(m.bg);
  }
  for (const m of marks["disputed"]) {
    expect(m.h).toBeCloseTo(10, 1);
    expect(m.stroke).toBeCloseTo(1.5, 1);
  }
  for (const m of marks["disputed-bracket"] ?? []) {
    expect(m.stroke).toBeCloseTo(1, 1);
    expect(m.dash).not.toBe("none");
  }
  for (const m of marks["sourced-only"]) {
    expect(m.stroke).toBeCloseTo(1.5, 1);
    expect(m.dash.replace(/px/g, "").split(/[ ,]+/).map(Number)).toEqual([2, 2]);
  }
});

test("after it settles the view passes the cursor, chrome, shape, weight and floor audits", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  await arrived(page);
  expect(await amberScan(page, ".lineage")).toEqual([]);
  expect(await chromeOnDataScan(page, ".lineage")).toEqual([]);
  expect(await cursorShape(page, ".lineage")).toEqual([]);
  expect(await weightAudit(page, ".lineage")).toEqual([]);
  expect(await textFloor(page, ".lineage")).toEqual([]);
});

// One test per pass (unfiltered, then with "Only families with versions"
// on), each auditing every mark and every word (R-12).
for (const pass of ["unfiltered", "filtered"] as const)
  test(`marks and words keep their contrast, ${pass}`, async ({ page }) => {
    await open(page, { still: true });
    await complete(page);
    await arrived(page);
    // A filled mark is read by its fill; a hollow one (its fill is the
    // ground) by its stroke.
    const filled =
      ".lg-universe-svg .lg-point, .lg-universe-svg .lg-bead.is-filled, :is(#lg-ch-versions, #lg-ch-dates) .lg-mark:is(.is-confirmed-day, .is-confirmed-month)";
    const hollow =
      ".lg-universe-svg .lg-bead:is(.is-hollow, .is-undated), :is(#lg-ch-versions, #lg-ch-dates) .lg-mark:is(.is-hollow-day, .is-hollow-month, .is-undated), #lg-ch-dates .lg-tick";
    const words =
      ".lineage :is(p, li, dt, dd, td, th, h2, h3, summary, caption, figcaption, .lg-chip-words, .lg-chip-name)";
    if (pass === "filtered") {
      await page.getByRole("button", { name: "Only families with versions" }).click();
      await expect(page.locator(".lg-filter-words")).toHaveText(/^Showing 8 of 363 families/);
    }
    for (const [selector, part] of [
      [filled, "fill"],
      [hollow, "stroke"],
    ] as const) {
      const marks = await contrastOf(page, selector, { part });
      expect(
        marks.min,
        `${pass} ${part}: ${JSON.stringify(marks.items.filter((i) => i.ratio < 3).slice(0, 3))}`,
      ).toBeGreaterThanOrEqual(3);
    }
    const text = await contrastOf(page, words);
    expect(text.min, `${pass}: ${JSON.stringify(text.items.filter((i) => i.ratio < 4.5).slice(0, 3))}`).toBeGreaterThanOrEqual(4.5);
  });

test("no drawn label sits over another label or a mark, at 1440 and at 320", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  await arrived(page);
  expect(
    await overlaps(page, ".lg-universe-svg", {
      marks: ".lg-point, .lg-bead",
      texts: ".lg-label, .lg-plate text",
    }),
  ).toEqual([]);
  expect(
    await overlaps(page, "#lg-ch-versions", {
      marks: ".lg-mark",
      texts: ".lg-lane-label, .lg-axis-label",
    }),
  ).toEqual([]);
  expect(
    await overlaps(page, "#lg-ch-dates .lg-dates-svg", {
      marks: ".lg-mark, .lg-tick",
      texts: ".lg-row-label, .lg-axis-label",
    }),
  ).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(page.locator(".lg-outline")).toBeVisible();
  await complete(page);
  expect(
    await overlaps(page, ".lineage", {
      marks: ".lg-mark, .lg-tick, .lg-col-stack",
    }),
  ).toEqual([]);
});

test("focus shows in pixels on the graph, the lanes and the board", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  await arrived(page);
  await page.getByRole("button", { name: "Only families with versions" }).focus();
  await page.keyboard.press("Tab");
  expect(await amberPixels(page, ".lg-frame")).toBeGreaterThan(20);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lg-board .lg-row").first()).toBeFocused();
  // The row's ring sits outside its box: read it from the board.
  expect(await amberPixels(page, ".lg-board")).toBeGreaterThan(20);
  const lane = page.locator('#lg-ch-versions [data-lane="terminal-bench"]');
  await lane.locator("[data-lane-target]").first().focus();
  await page.keyboard.press("ArrowRight");
  expect(await amberPixels(page, lane.locator(".lg-lane-track"))).toBeGreaterThan(10);
});

// Reduced motion, one level change per test (each pass runs under both
// paths, so the walk is split in two: Universe and board, board and dossier).
test("reduced motion: the Universe and a domain board swap at once, under both paths", async ({
  page,
}) => {
  await open(page);
  await complete(page);
  await arrived(page);
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await checkpoint("at rest");
      await page
        .getByRole("button", { name: "Agentic execution, 45 families · 69 records", exact: true })
        .click();
      // The board is in and the Universe gone in the same frame: no zoom.
      await expect(page.locator(".lg-board")).toBeVisible();
      await expect(page.locator(".lg-level-universe")).toBeHidden();
      await checkpoint("board");
      await page.keyboard.press("Escape");
      await expect(page.locator(".lg-level-universe")).toBeVisible();
      await expect(page.locator(".lg-board")).toHaveCount(0);
      await checkpoint("back");
    },
    { probes: [{ selector: ".lg-universe-svg", kind: "attr", attr: "data-arrival" }] },
  );
});

test("reduced motion: a family's dossier opens and closes at once, under both paths", async ({
  page,
}) => {
  // From a deep-linked board (the Universe's arrival never plays).
  await open(page, { query: "&domain=agents" });
  await complete(page);
  await reducedMotionPass(
    page,
    async (checkpoint) => {
      await expect(page.locator(".lg-board")).toBeVisible();
      await checkpoint("board");
      await page.locator(".lg-board .lg-row").first().press("Enter");
      await expect(page.locator(".lg-dossier")).toBeVisible();
      await checkpoint("dossier");
      await page.keyboard.press("Escape");
      await expect(page.locator(".lg-board")).toBeVisible();
      await expect(page.locator(".lg-dossier")).toHaveCount(0);
      await checkpoint("back");
    },
    { probes: [{ selector: ".lg-universe-svg", kind: "attr", attr: "data-arrival" }] },
  );
});

for (const path of ["system query", "Motion switch"] as const)
  test(`reduced motion (${path}): the graph is drawn at rest, nothing running`, async ({
    page,
  }) => {
    if (path === "Motion switch")
      await page.addInitScript(() => localStorage.setItem("unibench-motion", "reduced"));
    await open(page, { still: path === "system query" });
    if (path === "Motion switch")
      await expect(page.locator("html")).toHaveClass(/motion-reduced/);
    // Every slice has run (SPEC R-20), the graph among them.
    await complete(page);
    // At rest with nothing scrolled into view: no arrival to wait for.
    await expect(page.locator(".lg-universe-svg")).toHaveAttribute("data-arrival", "done");
    const running = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (a) =>
              a.playState === "running" &&
              !!((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest?.(".lineage"),
          ).length,
    );
    expect(running).toBe(0);
  });

test("chapter 03 regroups its marks by domain at once under reduced motion", async ({
  page,
}) => {
  await open(page, { still: true });
  await complete(page);
  const before = await page
    .locator("#lg-ch-dates .lg-entry")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
  await page.getByRole("button", { name: "Rows by domain" }).click();
  await expect(page.getByRole("button", { name: "Rows by domain" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#lg-ch-dates .lg-row-label").first()).toHaveText("Software engineering");
  const running = await page.evaluate(
    () => document.getAnimations().filter((a) => a.playState === "running").length,
  );
  expect(running).toBe(0);
  const after = await page
    .locator("#lg-ch-dates .lg-entry")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
  expect(after).toHaveLength(before.length);
  expect(after).not.toEqual(before);
  // The table equivalent: every dated entry, one disclosure away.
  await page.getByText("Every dated entry: 268 dated entries").click();
  await expect(page.locator("#lg-ch-dates .lg-every-dated tbody tr")).toHaveCount(268);
});

test("once arrived the view is still: nothing moves after its arrival window", async ({
  page,
}) => {
  await open(page);
  await complete(page);
  await arrived(page);
  // The longest arrival is 900ms (the graph) inside a 14s window from load.
  await page.waitForFunction(() => performance.now() > 14_000);
  const frames = await sampleFrames(
    page,
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === "running" &&
            (a.effect as KeyframeEffect | null)?.target instanceof Element &&
            !!((a.effect as KeyframeEffect).target as Element).closest(".lineage"),
        ).length,
    { for: 1000 },
  );
  expect(frames.every((f) => f.value === 0)).toBe(true);
});
