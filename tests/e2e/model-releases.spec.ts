import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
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

// Model releases (view=launches; SPEC §3.3, U17). The release ledger on a
// timeline by provider and date, same-period counts compared only where
// the survey covers both periods, each provider's survey state per period
// from data/releases/survey-gaps.json, API status as the sourced history
// gives it, a table equivalent and a CSV export. Every test waits for the
// view's content (main[data-view-ready]) and for its last deferred slice
// (data-stage="complete") before it reads anything (SPEC R-20).

test.describe.configure({ mode: "parallel" });

const READY = 'main[data-view-ready="launches"]';
const COMPLETE = '.launches[data-stage="complete"]';

const json = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
/** The ledger index's counts (A-U17-2): what the page must say by default. */
const counts = json("../../data/releases/ledger-index.json").counts as Record<
  "confirmed" | "unverified" | "rejected" | "unplaced" | "undated",
  number
>;
const checks = json("../../data/availability/checks.json") as {
  lastScheduledRunAt: string | null;
};
const BANNED_LABELS = /\b(percent|share|average|mean|median|ratio)\b/i;
const BANNED_TIME = /\b(now|currently|still|no longer served|awaiting)\b/i;

async function openLedger(
  page: Page,
  {
    width = 1440,
    reduced = true,
    query = "",
  }: { width?: number; reduced?: boolean; query?: string } = {},
) {
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await page.goto(`/dashboard?view=launches${query}`);
  await page.locator(READY).waitFor({ state: "attached" });
  await page.locator(COMPLETE).waitFor({ state: "attached" });
}

/**
 * A control answers at once; the timeline, charts and table follow in a
 * deferred render, and the root says "complete" again once they have.
 */
const settled = (page: Page) =>
  page.locator(COMPLETE).waitFor({ state: "attached" });
const view = (page: Page) => page.locator(".launches");
const chip = (page: Page, name: string) =>
  view(page).getByRole("button", { name, exact: true });
const rows = (page: Page) => page.locator("#rl-every tbody tr");

/** The view's words as a reader gets them (visible and visually hidden). */
const words = (page: Page) =>
  view(page).evaluate((el) => (el as HTMLElement).innerText);
/**
 * The words A-U17-6 holds to the label ban: all of them but the one note
 * that says no average is drawn (SPEC §3.3, 5, asks for that sentence).
 */
const labelWords = async (page: Page) =>
  (await words(page)).replaceAll("No average is drawn.", "");

/** The period columns' list equivalent: period → its words. */
const periodList = (page: Page): Promise<Record<string, string>> =>
  page
    .locator("figure:has(.rl-cols) dl > div")
    .evaluateAll((items) =>
      Object.fromEntries(
        items.map((item) => [
          item.querySelector("dt")!.textContent!,
          item.querySelector("dd")!.textContent!,
        ]),
      ),
    );

/** Ids on the timeline: one per mark, every member of a plate or announcement. */
const timelineIds = (page: Page) =>
  page
    .locator(".rl-tl-svg .rl-mark")
    .evaluateAll((marks) =>
      marks.flatMap((m) =>
        (m as HTMLElement).dataset.release
          ? [(m as HTMLElement).dataset.release!]
          : (m as HTMLElement).dataset.releases!.split(" "),
      ),
    );
/** Table rows the timeline places under the same toggles (R-15). */
const placedRowIds = (page: Page, unverified = false) =>
  rows(page).evaluateAll(
    (trs, unverified) =>
      trs
        .filter(
          (tr) =>
            tr.getAttribute("data-check") === "confirmed" ||
            (unverified && tr.getAttribute("data-check") === "unverified"),
        )
        .map((tr) => tr.getAttribute("data-release")!),
    unverified,
  );

/** A quarter's column in the provider × quarter grid (Q1 2023 is 0). */
const quarterIndex = (label: string) =>
  (Number(label.slice(3)) - 2023) * 4 + Number(label[1]) - 1;
const gridCell = (page: Page, provider: string, quarter: string) =>
  page
    .locator(".rl-grid tbody tr")
    .filter({
      has: page.locator(`th button[aria-label^="${provider}:"]`),
    })
    .locator("td")
    .nth(quarterIndex(quarter));

/** A CSV the way releasesCsv writes it: every cell quoted, quotes doubled. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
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
    } else if (c === "\n") {
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) out.push([...row, cell]);
  return out;
}

async function exportCsv(page: Page) {
  const action = page.getByRole("button", { name: "Export ledger (CSV)" });
  await expect(action).not.toHaveAttribute("aria-disabled", "true");
  const download = page.waitForEvent("download");
  await action.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("unibench-model-releases.csv");
  return parseCsv(readFileSync((await file.path())!, "utf8"));
}

test("first paint holds the heading, the words and the export action; the table, the timeline and the charts follow without a jump", async ({
  page,
}) => {
  await page.addInitScript(() => {
    type Arrival = Record<string, unknown>;
    const w = window as unknown as { __arrival: Arrival };
    w.__arrival = {};
    const once = (key: string, value: () => unknown) => {
      if (!(key in w.__arrival)) w.__arrival[key] = value();
    };
    const action = () =>
      [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Export ledger (CSV)"),
      );
    new MutationObserver(() => {
      if (!document.querySelector('main[data-view-ready="launches"]')) return;
      // The commit that names the view (a microtask after it, before any
      // deferred slice has run).
      once("ready", () => ({
        t: performance.now(),
        title: document.querySelector("main h1")?.getAttribute("aria-label"),
        h2: document.querySelector(".launches h2")?.textContent,
        headings: document.querySelectorAll(".launches h2").length,
        intro: document.querySelectorAll(".rl-intro-copy p").length,
        deck: document.querySelector("#rl-ch-01 .rl-deck")?.textContent,
        action: Boolean(action()),
        table: Boolean(document.getElementById("rl-every")),
        placeholders: [
          ...document.querySelectorAll(
            '.launches .rl-preparing[role="status"]',
          ),
        ].map((p) => p.textContent),
        exportStatus: document.querySelector(".rl-export")?.textContent,
        graph: Boolean(document.querySelector(".rl-tl-svg")),
        h05: document.getElementById("rl-h-05")!.getBoundingClientRect().top,
      }));
      if (action() && action()!.getAttribute("aria-disabled") !== "true")
        once("enabled", () => performance.now());
      if (document.querySelector(".rl-tl-svg[data-graph-ready]"))
        once("graph", () => performance.now());
      if (
        [...document.querySelectorAll(".launches .rl-preparing")].some(
          (p) => p.textContent,
        )
      )
        once("said", () => performance.now());
      const table = document.querySelector(".rl-preparing-table");
      if (table?.textContent) once("tableSaid", () => table.textContent);
      if (document.querySelector("#rl-every tbody tr"))
        once("rows", () => performance.now());
      if (document.querySelector('.launches[data-stage="complete"]'))
        once("complete", () => performance.now());
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await openLedger(page);
  const arrival = (await page.evaluate(
    () => (window as unknown as { __arrival: unknown }).__arrival,
  )) as {
    ready: {
      t: number;
      title: string;
      h2: string;
      headings: number;
      intro: number;
      deck: string;
      action: boolean;
      table: boolean;
      placeholders: string[];
      exportStatus: string;
      graph: boolean;
      h05: number;
    };
    enabled: number;
    graph: number;
    said: number;
    tableSaid: string;
    rows: number;
    complete: number;
  };
  // The arrival plan (SPEC §3.3): the first commit holds the page header,
  // the first h2 and every chapter's heading, the intro's and the ledger's
  // words and the export action; the table, the timeline, the charts and
  // the gaps hold their place and say they are being prepared.
  expect(arrival.ready).toMatchObject({
    title: "Model releases",
    h2: "The release ledger",
    headings: 5,
    intro: 5,
    action: true,
    table: false,
    graph: false,
  });
  expect(arrival.ready.deck).toMatch(/^22 more have a date from one source/);
  // Live regions are empty in the commit that mounts them, then say what
  // is being prepared (C-12.6).
  expect(arrival.ready.placeholders).toEqual(["", "", "", ""]);
  expect(arrival.ready.exportStatus).toBe("");
  expect(arrival.tableSaid).toBe("Preparing the table of 415 models");
  expect(arrival.said).toBeLessThan(arrival.complete);
  // The action is in the first commit and App enables it as soon as the
  // view says its listener is in (export-ready, from the mount's effect):
  // before any deferred slice, so it never waits for the table. The rows
  // and the timeline arrive after it and before the view says it is
  // complete.
  expect(arrival.enabled).toBeGreaterThanOrEqual(arrival.ready.t);
  expect(arrival.enabled).toBeLessThan(arrival.rows);
  expect(arrival.rows).toBeGreaterThan(arrival.ready.t);
  expect(arrival.rows).toBeLessThanOrEqual(arrival.complete);
  expect(arrival.graph).toBeLessThanOrEqual(arrival.complete);
  await expect(view(page).locator(".rl-preparing")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(415);
  await expect(page.locator("#rl-every caption")).toHaveText("415 models");
  // No layout jump: Every entry's heading is where the first paint put it.
  const h05 = await page
    .locator("#rl-h-05")
    .evaluate((h) => h.getBoundingClientRect().top);
  expect(Math.abs(h05 - arrival.ready.h05)).toBeLessThanOrEqual(2);
});

test("the header says what the ledger is and where it comes from (P-U17-1..3)", async ({
  page,
}) => {
  await openLedger(page);
  await expect(page.locator("main h1")).toHaveAttribute(
    "aria-label",
    "Model releases",
  );
  await expect(page.locator(".page-description")).toHaveText(
    "Model releases from sourced history, by provider and date, each with its source and whether the date was independently checked.",
  );
  await expect(page.locator(".page-trace")).toHaveAttribute(
    "data-trace",
    /SOURCE::data\/releases\/ledger\.json$/,
  );
  await expect(page.locator(".status-pill")).toHaveText(
    /Release ledger\s+Snapshot/,
  );
  // No word of time the data cannot back, anywhere in main.
  expect(
    await page.locator("main").evaluate((m) => (m as HTMLElement).innerText),
  ).not.toMatch(BANNED_TIME);
});

test("the words: status line, intro band, deck and scopes are the computed sentences", async ({
  page,
}) => {
  await openLedger(page);
  await expect(view(page).locator(".rl-status").first()).toHaveText(
    "Ledger built 22 Oct 2026 from sourced history imported 21 Oct 2026 — build and import dates, not check dates.",
  );
  // A-U17-16: n = 10 at HEAD, the not-surveyed providers named, the window
  // named as the import date.
  await expect(page.locator(".rl-intro-copy p")).toHaveText([
    "Newest placements",
    "10 models placed between 22 Sep and 21 Oct 2026, the 30 days up to the import date: Anthropic 3, OpenAI 3, Google 2, Meta 2.",
    "They are counted over the 6 providers surveyed through that window: Alibaba, Anthropic, Google, Meta, OpenAI and SpaceXAI.",
    "DeepSeek, MiniMax, Mistral AI and Moonshot AI were not surveyed after 12 Sep 2026; NVIDIA, Tencent, Thinking Machines Lab and Xiaomi were not surveyed after 20 Sep 2026; Z.ai was only partly surveyed.",
    "4 of the 10 rest only on secondary pages.",
  ]);
  const ch1 = page.locator("#rl-ch-01");
  await expect(ch1.locator("h2")).toHaveText("The release ledger");
  await expect(ch1.locator(".cs-coverage-head")).toHaveText(
    /Dated\s+308 of 415 models have a confirmed release date/,
  );
  await expect(ch1.locator(".rl-deck")).toHaveText([
    "22 more have a date from one source only (unverified); they appear only when you include them, and stay apart. 56 of the 308 rest only on secondary pages. Not on the timeline: 10 where sources disagree, 28 with no release date (only a paper, preview or other date), 47 with no date found. Survey window 1 Jan 2023 to 21 Oct 2026 (the import date); nothing earlier was surveyed. For 8 providers nothing after 12 Sep or 20 Sep 2026 was surveyed, and 10 providers' batches ran without web search; the timeline and the grid mark each provider's gaps. 13 model configurations are folded into 5 models and never counted. 502 entries include 51 previews, 18 snapshots and 18 variants, counted only when you include them.",
    "Not done yet: the 10 batches that ran without web search have not been run again, so their gaps stay marked.",
  ]);
  // The out-of-scope sentences are quoted from coverage.json, never retold.
  await expect(ch1.locator(".rl-scopes q")).toHaveCount(2);
  await expect(ch1.locator(".rl-scopes li").nth(0)).toContainText(
    "Alibaba and Z.ai (one batch), out of scope:",
  );
  // The frame lines' counts are real text nearby too.
  await expect(ch1.locator(".cs-frame")).toHaveAttribute(
    "data-frame",
    "01 :: RELEASE LEDGER :: 415 MODELS :: 502 ENTRIES",
  );
  await expect(page.locator("#rl-ch-02 .cs-frame")).toHaveAttribute(
    "data-frame",
    "02 :: TIMELINE :: 308 MODELS PLACED",
  );
  await expect(page.locator("#rl-ch-02 .rl-deck")).toHaveText(
    /^308 models placed, one lane per provider/,
  );
  await expect(page.locator("#rl-ch-03 .cs-frame")).toHaveAttribute(
    "data-frame",
    "03 :: SAME PERIOD :: Q3 2026 VS Q3 2025",
  );
  await expect(page.locator("#rl-ch-04 .cs-frame")).toHaveAttribute(
    "data-frame",
    /^04 :: GAPS BETWEEN RELEASES :: \d+ GAPS$/,
  );
  const gaps = (await page
    .locator("#rl-ch-04 .cs-frame")
    .getAttribute("data-frame"))!.match(/(\d+) GAPS/)![1];
  await expect(page.locator("#rl-ch-04 .rl-figure > .rl-note")).toHaveText(
    new RegExp(`^${gaps} gaps in all\\.`),
  );
  await expect(page.locator("#rl-ch-05 .cs-frame")).toHaveAttribute(
    "data-frame",
    "05 :: EVERY ENTRY :: 415 MODELS",
  );
  await expect(page.locator("#rl-ch-05 .rl-deck")).toHaveText([
    "A linked name opens its model card; 356 of 415 models have none.",
    checks.lastScheduledRunAt
      ? /^API status comes from sourced history, not from a docs check\. (No scheduled run since|Checked every 6 hours)/
      : /^API status comes from sourced history, not from a docs check\. Seeded from sourced history on \d{1,2} [A-Z][a-z]{2} \d{4}; the scheduled monitor has not run yet\.$/,
  ]);
  await expect(view(page).locator("h2")).toHaveText([
    "The release ledger",
    "Timeline",
    "Same period, compared",
    "Gaps between releases",
    "Every entry",
  ]);
  // A-U17-6: no share or average anywhere in the view's words.
  expect(await labelWords(page)).not.toMatch(BANNED_LABELS);
});

test("the default counts are the ledger index's, per year and per quarter", async ({
  page,
}) => {
  await openLedger(page);
  expect(counts).toEqual({
    confirmed: 308,
    unverified: 22,
    rejected: 10,
    unplaced: 28,
    undated: 47,
  });
  await expect(page.locator("#rl-ch-01 .cs-coverage-head")).toContainText(
    `${counts.confirmed} of 415 models`,
  );
  await expect(page.locator("#rl-ch-01 .rl-deck").first()).toContainText(
    `${counts.unverified} more have a date from one source only`,
  );
  await expect(page.locator("#rl-ch-01 .rl-deck").first()).toContainText(
    `Not on the timeline: ${counts.rejected} where sources disagree, ${counts.unplaced} with no release date (only a paper, preview or other date), ${counts.undated} with no date found.`,
  );
  // The tallies beside the lanes add up to the same.
  const tallies = await page
    .locator(".rl-tallies-body [role=row]")
    .evaluateAll((lanes) =>
      lanes.reduce(
        (sum, lane) => {
          const cells = [...lane.querySelectorAll("[role=cell]")].map(
            (c) => Number(c.textContent) || 0,
          );
          return sum.map((n, i) => n + cells[i]);
        },
        [0, 0, 0],
      ),
    );
  expect(tallies).toEqual([counts.rejected, counts.unplaced, counts.undated]);
  expect((await timelineIds(page)).length).toBe(counts.confirmed);
  // Per quarter (the default period), the partial one marked.
  const quarters = await periodList(page);
  expect(quarters["Q3 2025"]).toMatch(/^32 models/);
  expect(quarters["Q3 2026"]).toMatch(/^65 models/);
  expect(quarters["Q4 2026 (through 21 Oct)"]).toMatch(/^5 models/);
  // Per year.
  await chip(page, "Year").click();
  await settled(page);
  const years = await periodList(page);
  expect(
    Object.entries(years).map(([year, said]) => [
      year,
      Number(said.split(" ")[0]),
    ]),
  ).toEqual([
    ["2023", 25],
    ["2024", 52],
    ["2025", 106],
    ["2026 (through 21 Oct)", 125],
  ]);
});

/** R-15: the timeline's ids are the table's placed rows, once the view has settled. */
const sameIds = async (page: Page, unverified = false) => {
  await settled(page);
  expect(new Set(await timelineIds(page))).toEqual(
    new Set(await placedRowIds(page, unverified)),
  );
};

test("counting announcements: their words, and the timeline's ids stay the table's placed rows", async ({
  page,
}) => {
  await openLedger(page);
  const deck = page.locator("#rl-ch-02 .rl-deck");
  await sameIds(page);
  // Announcements: 244 behind the 308; the table still lists models.
  await chip(page, "Announcements").click();
  await expect(deck).toHaveText(/^244 announcements placed/);
  await expect(page.locator("#rl-ch-02 .cs-frame")).toHaveAttribute(
    "data-frame",
    "02 :: TIMELINE :: 244 ANNOUNCEMENTS PLACED",
  );
  await expect(page.locator("#rl-every caption")).toHaveText("415 models");
  await sameIds(page);
  await chip(page, "Unverified dates").click();
  await sameIds(page, true);
});

test("the other units in: entries, never models for 502, and the ids still match", async ({
  page,
}) => {
  await openLedger(page);
  const caption = page.locator("#rl-every caption");
  await chip(page, "Previews").click();
  await expect(page.locator("#rl-ch-02 .rl-deck")).toHaveText(
    /^\d+ entries placed/,
  );
  await expect(caption).toHaveText("466 entries");
  await chip(page, "Snapshots and variants").click();
  await expect(caption).toHaveText("502 entries");
  await expect(page.locator("#rl-ch-05 .cs-frame")).toHaveAttribute(
    "data-frame",
    "05 :: EVERY ENTRY :: 502 ENTRIES",
  );
  await expect(page.locator("#rl-ch-05 .rl-deck").first()).toHaveText(
    "A linked name opens its model card; 434 of 502 entries have none.",
  );
  await sameIds(page);
  expect(await words(page)).not.toMatch(/\b502 models\b/);
  await chip(page, "Unverified dates").click();
  await sameIds(page, true);
});

test("controls pressed in quick succession still bring every row in", async ({
  page,
}) => {
  await openLedger(page);
  // A slice of rows can land in the same render as the next set of rows,
  // whose reset undoes it; the table must still grow to its last row.
  for (const name of [
    "Previews",
    "Snapshots and variants",
    "Previews",
    "Previews",
  ])
    await chip(page, name).click();
  await page
    .locator("#rl-every thead")
    .getByRole("button", { name: /^Release date/ })
    .click();
  await settled(page);
  await expect(rows(page)).toHaveCount(502);
  await expect(page.locator("#rl-every caption")).toHaveText("502 entries");
});

test("same period: four providers compared, every other one named with its reason, and a row shows its provider", async ({
  page,
}) => {
  await openLedger(page);
  await expect(page.locator("#rl-ch-03 .rl-total")).toHaveText(
    "Total, 4 providers: 33 vs 16 models, +17 vs Q3 2025 · left out: Alibaba (partly surveyed in Q3 2025), DeepSeek (partly surveyed in Q3 2025 and Q3 2026), MiniMax (partly surveyed in Q3 2025 and Q3 2026), Mistral AI (partly surveyed in Q3 2026), Moonshot AI (partly surveyed in Q3 2026), NVIDIA (not surveyed in Q3 2025; partly surveyed in Q3 2026), SpaceXAI (partly surveyed in Q3 2025), Tencent (not surveyed in Q3 2025; partly surveyed in Q3 2026), Thinking Machines Lab (not surveyed in Q3 2025; partly surveyed in Q3 2026), Xiaomi (not surveyed in Q3 2025; partly surveyed in Q3 2026), Z.ai (partly surveyed in Q3 2025 and Q3 2026)",
  );
  const dumbbells = page.locator(".rl-db button");
  await expect(dumbbells).toHaveCount(15);
  const names = await dumbbells.evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute("aria-label")),
  );
  expect(names.slice(0, 4)).toEqual([
    "Meta: 7 models in Q3 2026, 0 in Q3 2025, +7 vs Q3 2025. Shows Meta in Every entry.",
    "OpenAI: 12 models in Q3 2026, 8 in Q3 2025, +4 vs Q3 2025. Shows OpenAI in Every entry.",
    "Anthropic: 5 models in Q3 2026, 2 in Q3 2025, +3 vs Q3 2025. Shows Anthropic in Every entry.",
    "Google: 9 models in Q3 2026, 6 in Q3 2025, +3 vs Q3 2025. Shows Google in Every entry.",
  ]);
  // The left-out providers keep their row, the dashed band and the reason.
  const leftOut = page.locator(".rl-db-row.is-left-out");
  await expect(leftOut).toHaveCount(11);
  await expect(leftOut.locator(".rl-db-band")).toHaveCount(11);
  await expect(leftOut.first()).toHaveAccessibleName(
    /^Alibaba: not compared, partly surveyed in Q3 2025\. \d+ models? found in Q3 2026, \d+ in Q3 2025\. Shows Alibaba in Every entry\.$/,
  );
  await expect(page.locator(".rl-figure:has(.rl-db) table caption")).toHaveText(
    "Same period, compared",
  );
  // A row is a button: it shows its provider in Every entry.
  await dumbbells.nth(1).click();
  await expect(page.locator(".rl-filter")).toHaveText(/^Showing OpenAI only\./);
  await expect(page.locator("#rl-h-05")).toBeFocused();
  const providers = await rows(page).evaluateAll((trs) => [
    ...new Set(trs.map((tr) => tr.querySelector(".rl-prov")!.textContent)),
  ]);
  expect(providers).toEqual(["OpenAI"]);
  await page.getByRole("button", { name: "Show all providers" }).click();
  await expect(rows(page)).toHaveCount(415);
});

test("the partial Q4 2026 is never compared; equal spans use whole months", async ({
  page,
}) => {
  await openLedger(page);
  const ch3 = page.locator("#rl-ch-03");
  await expect(ch3.locator(".rl-note").first()).toHaveText(
    "Q4 2026 (through 21 Oct): 5 models — incomplete, not compared",
  );
  // Only complete quarters can be picked, newest first.
  const picked = ch3.getByLabel("Compared period", { exact: true });
  await expect(picked).toHaveValue("2026-Q3");
  expect(
    await picked
      .locator("option")
      .evaluateAll((o) => o.map((x) => x.textContent)),
  ).not.toContain("Q4 2026");
  // The partial column is outlined and never wears the compared mark.
  await expect(page.locator(".rl-cols li.is-partial")).toHaveCount(1);
  await expect(
    page.locator(".rl-cols li.is-partial .rl-col-label"),
  ).not.toHaveAttribute("aria-current", "true");
  await expect(
    page.locator('.rl-cols .rl-col-label[aria-current="true"]'),
  ).toHaveCount(2);
  const partialHead = page.locator(".rl-grid thead th.is-partial");
  await expect(partialHead).toHaveCount(1);
  await expect(partialHead).toContainText("through 21 Oct");
  await expect(partialHead).not.toHaveAttribute("aria-current", "true");
  // Without "complete periods only", a quarter compares whole months: Q4
  // 2026 has none yet, so nothing is compared.
  await chip(page, "Complete periods only").click();
  await expect(ch3.locator(".rl-total")).toHaveText(
    "Q4 2026 has no complete month yet: the data ends 21 Oct 2026.",
  );
  await expect(ch3.locator(".cs-frame")).toHaveAttribute(
    "data-frame",
    "03 :: SAME PERIOD :: NOTHING TO COMPARE",
  );
  await expect(page.locator(".rl-db")).toHaveCount(0);
  // A year compares January to September, both years.
  await chip(page, "Year").click();
  await expect(ch3.locator(".rl-total")).toHaveText(
    /^Total, 3 providers: 43 vs 26 models, \+17 vs Jan-Sep 2025 · left out: /,
  );
  await expect(ch3.locator(".cs-frame")).toHaveAttribute(
    "data-frame",
    "03 :: SAME PERIOD :: JAN-SEP 2026 VS JAN-SEP 2025",
  );
});

test("the grid prints — with words where a provider was not surveyed, 0 where it was, and says partly surveyed", async ({
  page,
}) => {
  await openLedger(page);
  const notSurveyed = gridCell(page, "DeepSeek", "Q1 2024");
  await expect(notSurveyed).toHaveAttribute("data-survey", "not-surveyed");
  await expect(notSurveyed).toHaveText("—Not surveyed");
  await expect(notSurveyed.locator('[aria-hidden="true"]')).toHaveText("—");
  const zero = gridCell(page, "Meta", "Q1 2025");
  await expect(zero).toHaveAttribute("data-survey", "surveyed");
  await expect(zero.locator(".rl-cell-n")).toHaveText("0");
  const partly = gridCell(page, "OpenAI", "Q4 2024");
  await expect(partly).toHaveAttribute("data-survey", "partly-surveyed");
  await expect(partly).toHaveText("3, partly surveyed");
  // No "0" where a provider was not surveyed, anywhere in the grid.
  expect(
    await page
      .locator('.rl-grid td[data-survey="not-surveyed"]')
      .evaluateAll((cells) => cells.filter((c) => /\d/.test(c.textContent!))),
  ).toHaveLength(0);
  await expect(
    page.locator('.rl-grid td[data-survey="not-surveyed"]'),
  ).toHaveCount(58);
  // The compared quarters wear the cursor's mark on their heads.
  await expect(
    page.locator('.rl-grid thead th[aria-current="true"]'),
  ).toHaveText([/^Q3\s*2025/, /^Q3\s*2026/]);
});

test("month-only placements are bars; secondary-only ones carry the halo or, in a plate, the words", async ({
  page,
}) => {
  await openLedger(page);
  // A GLM placement dated to the month only: a bar across June 2026.
  const glm = page.locator('.rl-tl-svg [data-release="glm-5-2"]');
  await expect(glm).toHaveAttribute("data-mark", /-month$/);
  await expect(glm.locator(".rl-bar")).toHaveCount(1);
  await expect(glm.locator(".rl-dot")).toHaveCount(0);
  await expect(glm).toHaveAccessibleName(/Z\.ai · Jun 2026 \(month only\)/);
  // Every month-only placement is a bar.
  const monthRows = await rows(page).evaluateAll((trs) =>
    trs
      .filter(
        (tr) =>
          tr.getAttribute("data-check") === "confirmed" &&
          /^[A-Z][a-z]{2} \d{4}$/.test(
            tr.querySelector("td:nth-child(4)")!.textContent!,
          ),
      )
      .map((tr) => tr.getAttribute("data-release")!),
  );
  expect(monthRows).toHaveLength(19);
  const bars = await page
    .locator('.rl-tl-svg .rl-mark[data-mark$="-month"]')
    .evaluateAll((m) => m.map((x) => x.getAttribute("data-release")));
  const plated = await page
    .locator(".rl-tl-svg .rl-plate")
    .evaluateAll((p) =>
      p.flatMap((x) => x.getAttribute("data-releases")!.split(" ")),
    );
  for (const id of monthRows)
    expect(bars.includes(id) || plated.includes(id), id).toBe(true);
  // 56 confirmed dates rest only on secondary pages: the Check cell says
  // so, and the timeline draws the halo or names it in the plate.
  const secondary = await rows(page).evaluateAll((trs) =>
    trs
      .filter((tr) =>
        tr
          .querySelector("td:nth-child(6)")!
          .textContent!.includes("confirmed from secondary sources only"),
      )
      .map((tr) => tr.getAttribute("data-release")!),
  );
  expect(secondary).toHaveLength(56);
  const unmarked = await page.locator(".rl-tl-svg").evaluate((svg, ids) => {
    const wrong: string[] = [];
    for (const id of ids) {
      const mark = svg.querySelector(
        `.rl-mark[data-release="${CSS.escape(id)}"]`,
      );
      if (mark) {
        if (
          !mark.getAttribute("data-mark")!.startsWith("confirmed-secondary-") ||
          !mark.querySelector(".rl-halo") ||
          !mark
            .getAttribute("aria-label")!
            .includes("confirmed from secondary sources only")
        )
          wrong.push(`${id}: mark`);
        continue;
      }
      const plate = [...svg.querySelectorAll(".rl-plate")].find((p) =>
        p.getAttribute("data-releases")!.split(" ").includes(id),
      );
      if (
        !plate ||
        !plate
          .getAttribute("aria-label")!
          .includes(", confirmed from secondary sources only)")
      )
        wrong.push(`${id}: plate`);
    }
    return wrong;
  }, secondary);
  expect(unmarked).toEqual([]);
  // The tip says what the mark encodes (aria-hidden: the name says it too).
  await page
    .locator('.rl-tl-svg .rl-mark[data-mark="confirmed-secondary-day"]')
    .first()
    .locator(".rl-hit")
    .hover();
  await expect(page.locator(".rl-tip")).toContainText(
    "confirmed from secondary sources only",
  );
  // A first source with no recorded type is never given one.
  await expect(
    page.locator('.rl-tl-svg [aria-label^="Grok 4.5."]'),
  ).toHaveAccessibleName(/\(source type not recorded\)/);
});

test("C-17: each drawn mark has the recipe's size, stroke and dash", async ({
  page,
}) => {
  await openLedger(page);
  await chip(page, "Unverified dates").click();
  await settled(page);
  const geometry = await page.locator(".rl-tl-svg").evaluate((svg) => {
    const style = (el: Element | null) => (el ? getComputedStyle(el) : null);
    const kinds: Record<string, Record<string, string | null>> = {};
    for (const mark of svg.querySelectorAll("[data-mark]")) {
      const kind = mark.getAttribute("data-mark")!;
      if (kinds[kind]) continue;
      const dot = style(mark.querySelector(".rl-dot"));
      const bar = style(mark.querySelector(".rl-bar"));
      const halo = style(mark.querySelector(".rl-halo"));
      const own = style(mark);
      kinds[kind] = {
        r: dot?.r ?? null,
        dotStroke: dot
          ? dot.stroke === "none"
            ? "none"
            : dot.strokeWidth
          : null,
        dotFill: dot?.fill ?? null,
        barHeight: bar?.height ?? null,
        barStroke: bar
          ? bar.stroke === "none"
            ? "none"
            : bar.strokeWidth
          : null,
        haloR: halo?.r ?? null,
        haloStroke: halo?.strokeWidth ?? null,
        haloFill: halo?.fill ?? null,
        numeral: style(mark.querySelector(".rl-plate-n"))?.fontSize ?? null,
        fill: own?.fill ?? null,
        stroke: own?.stroke ?? null,
        strokeWidth: own?.strokeWidth ?? null,
        dash: own?.strokeDasharray ?? null,
      };
    }
    const pattern = svg.querySelector("#rl-hatch");
    const bg = getComputedStyle(document.body).backgroundColor;
    const probe = document.createElement("i");
    probe.style.color = "var(--missing)";
    svg.parentElement!.append(probe);
    const missing = getComputedStyle(probe).color;
    probe.style.color = "var(--bg)";
    const ground = getComputedStyle(probe).color;
    probe.style.color = "var(--line-mark)";
    const lineMark = getComputedStyle(probe).color;
    probe.remove();
    const end = svg.querySelector(".rl-end line")!;
    const endText = svg.querySelector(".rl-end text")!;
    const base = svg.querySelector(".rl-axis-base")!;
    const tick = svg.querySelector(".rl-axis g line")!;
    return {
      kinds,
      hatchPitch: pattern?.getAttribute("width"),
      missing,
      ground,
      bg,
      lineMark,
      end: {
        width: getComputedStyle(end).strokeWidth,
        dash: getComputedStyle(end).strokeDasharray,
        stroke: getComputedStyle(end).stroke,
        label: getComputedStyle(endText).fontSize,
        text: endText.textContent,
      },
      base: {
        width: getComputedStyle(base).strokeWidth,
        stroke: getComputedStyle(base).stroke,
      },
      tick: Number(tick.getAttribute("y2")) - Number(tick.getAttribute("y1")),
      labels: [...svg.querySelectorAll(".rl-axis text")].map(
        (t) => getComputedStyle(t).fontSize,
      ),
    };
  });
  const k = geometry.kinds;
  expect(Object.keys(k).sort()).toEqual(
    [
      "confirmed-day",
      "confirmed-month",
      "confirmed-secondary-day",
      "confirmed-secondary-month",
      "hollow-day",
      "not-surveyed",
      "partly-surveyed",
      "plate",
    ].sort(),
  );
  expect(k["confirmed-day"]).toMatchObject({ r: "4px", dotStroke: "none" });
  expect(k["hollow-day"]).toMatchObject({
    r: "4px",
    dotStroke: "1.5px",
    dotFill: geometry.ground,
  });
  expect(k["confirmed-month"]).toMatchObject({
    barHeight: "6px",
    barStroke: "none",
  });
  expect(k["confirmed-secondary-day"]).toMatchObject({
    r: "4px",
    haloR: "6.75px",
    haloStroke: "1.5px",
    haloFill: "none",
  });
  expect(k["confirmed-secondary-month"]).toMatchObject({
    barHeight: "6px",
    haloStroke: "1.5px",
  });
  expect(k.plate.numeral).toBe("12px");
  expect(k["not-surveyed"].fill).toMatch(/url\(.*#rl-hatch.*\)/);
  expect(geometry.hatchPitch).toBe("4");
  expect(k["partly-surveyed"]).toMatchObject({
    stroke: geometry.missing,
    strokeWidth: "1.5px",
  });
  expect(k["partly-surveyed"].dash).not.toBe("none");
  expect(geometry.base).toEqual({ width: "1px", stroke: geometry.lineMark });
  expect(geometry.tick).toBe(4);
  expect(new Set(geometry.labels)).toEqual(new Set(["12px"]));
  expect(geometry.end).toMatchObject({
    width: "1px",
    stroke: geometry.lineMark,
    label: "12px",
    text: "data ends 21 Oct 2026 (import date)",
  });
  expect(geometry.end.dash).not.toBe("none");
  // A hollow mark's ground is the page's.
  expect(geometry.ground).toBe(geometry.bg);
});

test("API status: words per entry from sourced history, never empty, no word of time; model card links", async ({
  page,
}) => {
  await openLedger(page);
  const tally = () =>
    rows(page).evaluateAll((trs) => {
      const out = { status: 0, notChecked: 0, none: 0, empty: 0, cards: 0 };
      for (const tr of trs) {
        const cell = tr.querySelector("td:nth-child(7)")!;
        if (!cell.textContent!.trim()) out.empty++;
        const first = cell.querySelector(".cs-availability");
        if (first?.classList.contains("rl-no-entry")) out.none++;
        else if (first?.getAttribute("data-state") === "unknown")
          out.notChecked++;
        else out.status++;
        if (tr.querySelector("td:nth-child(9) a")) out.cards++;
      }
      return out;
    });
  expect(await tally()).toEqual({
    status: 109,
    notChecked: 55,
    none: 251,
    empty: 0,
    cards: 59,
  });
  // "No availability entry" only for rows without one; "Not checked" only
  // for unknown rows; no "Available" without a row; no "Last supported".
  for (const cell of await page
    .locator("#rl-every .rl-no-entry")
    .evaluateAll((c) => c.map((x) => x.closest("td")!.textContent))) {
    expect(cell).toBe("?No availability entry");
  }
  expect(
    await page
      .locator(
        '#rl-every .cs-availability[data-state="unknown"]:not(.rl-no-entry)',
      )
      .evaluateAll(
        (c) => c.filter((x) => !x.textContent!.includes("Not checked")).length,
      ),
  ).toBe(0);
  // Rows without a model card print "—" and say so.
  const noCard = page.locator("#rl-every td:nth-child(9) .cs-missing");
  await expect(noCard).toHaveCount(356);
  await expect(noCard.first()).toHaveText("—No model card");
  await chip(page, "Previews").click();
  await chip(page, "Snapshots and variants").click();
  await expect(rows(page)).toHaveCount(502);
  expect(await tally()).toEqual({
    status: 146,
    notChecked: 66,
    none: 290,
    empty: 0,
    cards: 68,
  });
  const text = await words(page);
  expect(text).not.toMatch(BANNED_TIME);
  expect(text).not.toContain("Last supported");
  expect(await labelWords(page)).not.toMatch(BANNED_LABELS);
});

test("export: the file, its rows and the status words", async ({ page }) => {
  await openLedger(page);
  const status = page.locator(".rl-export");
  const csv = await exportCsv(page);
  expect(csv[0]).toEqual([
    "Provider",
    "Model",
    "API IDs",
    "Unit",
    "Release date",
    "Precision",
    "Date kind",
    "Check",
    "Sources",
    "Model Card",
  ]);
  expect(csv).toHaveLength(416);
  for (const row of csv) expect(row).toHaveLength(10);
  // A cell a spreadsheet could read as a formula is guarded.
  for (const cell of csv.flat()) expect(cell).not.toMatch(/^\s*[=+@-]/);
  await expect(status).toHaveText("Exported 415 models as CSV");
});

test("export: a provider filter and the other units are in the file and in the words", async ({
  page,
}) => {
  await openLedger(page);
  const status = page.locator(".rl-export");
  // A provider filter exports that provider, and says so.
  await view(page)
    .getByLabel("Provider", { exact: true })
    .selectOption("Anthropic");
  const anthropic = await exportCsv(page);
  expect(new Set(anthropic.slice(1).map((row) => row[0]))).toEqual(
    new Set(["Anthropic"]),
  );
  await expect(status).toHaveText(
    `Exported ${anthropic.length - 1} models as CSV · Anthropic only`,
  );
  await view(page).getByLabel("Provider", { exact: true }).selectOption("");
  await chip(page, "Previews").click();
  await chip(page, "Snapshots and variants").click();
  const all = await exportCsv(page);
  expect(all).toHaveLength(503);
  await expect(status).toHaveText("Exported 502 entries as CSV");
});

for (const [unit, id, toggle] of [
  ["model", "ledger:openai:gpt-3.5-turbo-instruct", null],
  ["snapshot", "ledger:openai:gpt-4o-2024-08-06", "Snapshots and variants"],
  ["preview", "deepseek-v4-flash-preview", "Previews"],
] as const)
  test(`rlRelease opens the row for a ${unit}`, async ({ page }) => {
    await openLedger(page, { query: `&rlRelease=${encodeURIComponent(id)}` });
    const row = page.locator(`#rl-every tr[data-release="${id}"]`);
    await expect(row).toBeFocused();
    await expect(row).toHaveClass(/selected-row/);
    await expect(row).toBeInViewport();
    if (toggle)
      await expect(chip(page, toggle)).toHaveAttribute("aria-pressed", "true");
    for (const other of ["Previews", "Snapshots and variants"].filter(
      (name) => name !== toggle,
    ))
      await expect(chip(page, other)).toHaveAttribute("aria-pressed", "false");
    // Filters are clear: every row of the switched units is listed.
    await expect(
      view(page).getByLabel("Provider", { exact: true }),
    ).toHaveValue("");
    await expect(page.locator(".rl-filter")).toHaveCount(0);
    // The selected row wears the cursor's left edge (a shape, not a colour).
    expect(
      await row.evaluate((tr) => getComputedStyle(tr).boxShadow),
    ).toContain("inset");
    expect(await amberPixels(page, row)).toBeGreaterThan(0);
  });

test("the Journal's roundup link opens the ledger in place", async ({
  page,
}) => {
  await page.goto("/dashboard?view=journal");
  await page.locator('main[data-view-ready="journal"]').waitFor({
    state: "attached",
  });
  await page.locator(".jr-lead-releases").click();
  await expect(page).toHaveURL(/view=launches/);
  await page.locator(READY).waitFor({ state: "attached" });
  await expect(view(page).locator("h2").first()).toHaveText(
    "The release ledger",
  );
});

test("rlRelease with an id the ledger does not have says so", async ({
  page,
}) => {
  await openLedger(page, { query: "&rlRelease=no-such-id" });
  await expect(view(page).locator(".rl-status.cs-missing")).toHaveText(
    "No entry in the ledger has the id “no-such-id”.",
  );
  await expect(page.locator("#rl-every .selected-row")).toHaveCount(0);
});

test("keyboard: the timeline is one Tab stop; arrows walk the lanes, Enter opens the row or a plate's first model", async ({
  page,
}) => {
  await openLedger(page);
  await view(page).getByLabel("To", { exact: true }).focus();
  await page.keyboard.press("Tab");
  const active = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return {
        key: el.getAttribute("data-key"),
        role: el.getAttribute("role"),
        lane: el.closest("[data-lane]")?.getAttribute("data-lane") ?? null,
        release:
          el.getAttribute("data-release") ??
          el.getAttribute("data-releases")?.split(" ")[0] ??
          null,
        plate: el.classList.contains("rl-plate"),
        describedBy: el.getAttribute("aria-describedby"),
      };
    });
  const first = await active();
  expect(first).toMatchObject({ role: "button", lane: "OpenAI" });
  expect(first.describedBy).toBe("rl-key");
  // One Tab stop: every other mark is out of the Tab order.
  await expect(page.locator('.rl-tl-svg [tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  const second = await active();
  expect(second.lane).toBe("OpenAI");
  expect(second.key).not.toBe(first.key);
  await page.keyboard.press("ArrowDown");
  expect((await active()).lane).toBe("Anthropic");
  await page.keyboard.press("End");
  const last = await active();
  await page.keyboard.press("Home");
  expect((await active()).key).not.toBe(last.key);
  // The tip and the reticle follow focus.
  await expect(page.locator(".rl-tip")).toBeVisible();
  await expect(page.locator(".rl-tl-plot [data-cursor]").first()).toBeVisible();
  // Enter on a mark: its row in Every entry, focused and selected.
  const mark = await active();
  await page.keyboard.press("Enter");
  const row = page.locator(`#rl-every tr[data-release="${mark.release}"]`);
  await expect(row).toBeFocused();
  await expect(row).toHaveClass(/selected-row/);
  // A plate: walk the OpenAI lane back from its end until one has focus.
  await page.locator('.rl-tl-svg .rl-mark[tabindex="0"]').focus();
  for (let i = 0; i < 8 && (await active()).lane !== "OpenAI"; i++)
    await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  let plate = await active();
  for (let i = 0; i < 40 && !plate.plate; i++) {
    await page.keyboard.press("ArrowLeft");
    plate = await active();
  }
  expect(plate.plate).toBe(true);
  expect(
    await page.evaluate(() =>
      document.activeElement!.getAttribute("aria-label"),
    ),
  ).toMatch(/^Plus \d+: \d+ more models? close together on the OpenAI lane: /);
  await page.keyboard.press("Enter");
  await expect(
    page.locator(`#rl-every tr[data-release="${plate.release}"]`),
  ).toBeFocused();
});

test("focus on a mark shows the cursor's outline, in pixels (C-6a)", async ({
  page,
}) => {
  await openLedger(page);
  const target = page.locator('.rl-tl-svg .rl-mark[tabindex="0"]');
  // A probe box around the mark, wider than its outline and reticle.
  const box = (await target.boundingBox())!;
  await page.evaluate((b) => {
    const probe = document.createElement("div");
    probe.id = "rl-focus-probe";
    Object.assign(probe.style, {
      position: "absolute",
      left: `${b.x + scrollX - 10}px`,
      top: `${b.y + scrollY - 10}px`,
      width: `${b.width + 20}px`,
      height: `${b.height + 20}px`,
      pointerEvents: "none",
    });
    document.body.append(probe);
  }, box);
  expect(await amberPixels(page, "#rl-focus-probe")).toBe(0);
  await view(page).getByLabel("To", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
  const ring = await target.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      style: s.outlineStyle,
      width: s.outlineWidth,
      shadow: s.boxShadow,
    };
  });
  expect(ring).toEqual({ style: "solid", width: "2px", shadow: "none" });
  expect(await amberPixels(page, "#rl-focus-probe")).toBeGreaterThan(0);
});

for (const width of [320, 375, 768, 1440])
  test(`layout at ${width}px: no page overflow, type and targets at their floors`, async ({
    page,
  }) => {
    await openLedger(page, { width });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const disclose = view(page).getByRole("button", {
      name: /the timeline/,
    });
    if (width < 600) {
      // Below 600px the timeline waits behind a disclosure.
      await expect(page.locator("#rl-tl")).toBeHidden();
      await expect(disclose).toHaveAttribute("aria-expanded", "false");
      await disclose.click();
      await expect(page.locator(".rl-tl-svg")).toBeVisible();
    } else await expect(disclose).toHaveCount(0);
    // The timeline scrolls inside a focusable frame below its width.
    const frame = await page.locator(".rl-tl-scroll").evaluate((el) => ({
      scrolls: el.scrollWidth > el.clientWidth,
      tabIndex: el.getAttribute("tabindex"),
      role: el.getAttribute("role"),
      label: el.getAttribute("aria-label"),
    }));
    if (frame.scrolls)
      expect(frame).toMatchObject({
        tabIndex: "0",
        role: "region",
        label: "Timeline, scrolls sideways",
      });
    else expect(frame.tabIndex).toBeNull();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(await textFloor(page, ".launches")).toEqual([]);
    expect(await targets(page, ".launches")).toEqual([]);
    expect(
      await page
        .locator(".launches .cs-table td")
        .evaluateAll(
          (cells) =>
            cells.filter((td) => parseFloat(getComputedStyle(td).fontSize) < 14)
              .length,
        ),
    ).toBe(0);
    // No two drawn marks of one lane overlap.
    const clashes = await page
      .locator(".rl-tl-svg .rl-lane")
      .evaluateAll((lanes) =>
        lanes.flatMap((lane) => {
          const boxes = [...lane.querySelectorAll(".rl-mark .rl-body")].map(
            (b) => b.getBoundingClientRect(),
          );
          const out: string[] = [];
          for (let i = 0; i < boxes.length; i++)
            for (let j = i + 1; j < boxes.length; j++) {
              const a = boxes[i];
              const b = boxes[j];
              if (
                a.left < b.right - 0.5 &&
                b.left < a.right - 0.5 &&
                a.top < b.bottom - 0.5 &&
                b.top < a.bottom - 0.5
              )
                out.push(`${lane.getAttribute("data-lane")} ${i}/${j}`);
            }
          return out;
        }),
      );
    expect(clashes).toEqual([]);
    // No drawn label over a label or a mark in the timeline.
    expect(
      await overlaps(page, ".rl-tl-svg", {
        marks: ".rl-mark .rl-body",
        texts: "text",
      }),
    ).toEqual([]);
  });

test("audits on .launches: the cursor, chrome on data, shapes, weights", async ({
  page,
}) => {
  await openLedger(page);
  expect(await amberScan(page, ".launches")).toEqual([]);
  expect(await chromeOnDataScan(page, ".launches")).toEqual([]);
  expect(await cursorShape(page, ".launches")).toEqual([]);
  expect(await weightAudit(page, ".launches")).toEqual([]);
});

const TEXT =
  ".launches :is(p, li, td, th, caption, figcaption, label, button, a, q, small, .cs-label, [role=cell], [role=columnheader]), .launches .rl-tl-svg text";
const MARKS: [string, "fill" | "stroke" | "background"][] = [
  [".launches .rl-dot:not(.is-hollow)", "fill"],
  [".launches .rl-bar:not(.is-hollow)", "fill"],
  [".launches .rl-halo", "stroke"],
  [".launches .rl-plate-box", "stroke"],
  [".launches .rl-ink", "background"],
  [".launches .rl-db-mark", "background"],
  [".launches .rl-cad-dot:not(.is-hollow)", "background"],
];

test("contrast: text 4.5:1 and marks 3:1, unfiltered and with a provider filter on", async ({
  page,
}) => {
  await openLedger(page);
  for (const filter of ["", "Tencent"]) {
    await view(page)
      .getByLabel("Provider", { exact: true })
      .selectOption(filter);
    await settled(page);
    const text = await contrastOf(page, TEXT);
    expect(
      text.items.filter((i) => i.ratio < 4.5),
      `text, filter "${filter}"`,
    ).toEqual([]);
    for (const [selector, part] of MARKS) {
      const marks = await contrastOf(page, selector, { part });
      expect(marks.items.length, selector).toBeGreaterThan(0);
      expect(
        marks.items.filter((i) => i.ratio < 3),
        `${selector}, filter "${filter}"`,
      ).toEqual([]);
    }
  }
});

// Reduced motion, both triggers (C-13): each change lands at once. One test
// per kind of change: the system query makes the change, the Reduce motion
// switch takes it back, and the pass checks the page after each. The view
// arrives under the system query (no backdrop running while the trace
// records). The probe is brought to the middle of the viewport first, so
// its screenshots never scroll the page or catch the fixed bars over it.
const centre = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
const FIRST_LANE = ".rl-tl-svg .rl-lane";
const FIRST_ROW = "#rl-every tbody tr";

for (const { name, probe, there, back } of [
  {
    name: "counting announcements moves no mark",
    probe: FIRST_LANE,
    there: (page: Page) => chip(page, "Announcements").click(),
    back: (page: Page) => chip(page, "Models").click(),
  },
  {
    name: "unverified dates arrive and leave at once",
    probe: FIRST_LANE,
    there: (page: Page) => chip(page, "Unverified dates").click(),
    back: (page: Page) => chip(page, "Unverified dates").click(),
  },
  {
    name: "a new period regrows no column",
    probe: ".rl-cols",
    there: (page: Page) => chip(page, "Year").click(),
    back: (page: Page) => chip(page, "Quarter").click(),
  },
  {
    name: "a provider filter swaps rows at once",
    probe: FIRST_ROW,
    there: (page: Page) =>
      view(page)
        .getByLabel("Provider", { exact: true })
        .selectOption("OpenAI")
        .then(() => undefined),
    back: (page: Page) =>
      view(page)
        .getByLabel("Provider", { exact: true })
        .selectOption("")
        .then(() => undefined),
  },
  {
    name: "a sort swaps rows at once",
    probe: FIRST_ROW,
    there: (page: Page) =>
      page
        .locator("#rl-every thead")
        .getByRole("button", { name: /^Model/ })
        .click(),
    back: (page: Page) =>
      page.getByRole("button", { name: "Ledger order" }).click(),
  },
])
  test(`reduced motion, both triggers: ${name}`, async ({ page }) => {
    await openLedger(page);
    await reducedMotionPass(
      page,
      async (_checkpoint, mode) => {
        await (mode === "os" ? there : back)(page);
        // The change lands in one deferred render and the table's row
        // slices; the probe is read once they have.
        await settled(page);
        await centre(page, probe);
      },
      { probes: [{ selector: probe, kind: "screenshot" }] },
    );
  });

test("still 14 s after the last input", async ({ page }) => {
  const start = Date.now();
  await openLedger(page, { reduced: false });
  // Nothing moves once the arrival is over: no running animation, the
  // backdrop's frame unchanged, no mark or row moving.
  await page.waitForTimeout(Math.max(0, 14_500 - (Date.now() - start)));
  const frames = await sampleFrames(
    page,
    () => {
      const canvas =
        document.querySelector<HTMLCanvasElement>(".rl-intro canvas");
      let hash = 0;
      if (canvas && canvas.width && canvas.height) {
        const data = canvas
          .getContext("2d")
          ?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (data)
          for (let i = 0; i < data.length; i += 16)
            hash = (hash * 31 + data[i]) | 0;
      }
      const marks = [...document.querySelectorAll(".rl-tl-svg .rl-body")]
        .slice(0, 40)
        .map((m) => m.getAttribute("transform") ?? "")
        .join("|");
      return {
        // As sampleFrames does: a finite [data-ambient] effect (the nav
        // scan, the title cursor) may still play inside its own 14 s.
        running: document
          .getAnimations()
          .filter((a) => {
            if (a.playState !== "running") return false;
            const target = (a.effect as KeyframeEffect | null)?.target;
            const finite = a.effect?.getComputedTiming().endTime !== Infinity;
            const age =
              Number(document.timeline.currentTime) - Number(a.startTime);
            return !(
              finite &&
              age < 14_000 &&
              target instanceof Element &&
              target.closest("[data-ambient]")
            );
          })
          .map((a) => {
            const target = (a.effect as KeyframeEffect | null)?.target;
            return `${(a as CSSAnimation).animationName ?? "animation"} on ${target?.tagName.toLowerCase()}.${[...(target?.classList ?? [])].join(".")}`;
          }),
        hash,
        marks,
        top: Math.round(
          document.getElementById("rl-h-05")!.getBoundingClientRect().top,
        ),
      };
    },
    { every: 250, for: 1000 },
  );
  expect(frames.length).toBeGreaterThanOrEqual(3);
  for (const frame of frames) {
    expect(frame.value.running).toEqual([]);
    expect(frame.value).toEqual(frames[0].value);
  }
});
