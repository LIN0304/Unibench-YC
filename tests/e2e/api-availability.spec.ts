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

// The API availability tab of Fetch & pricing (view=live; SPEC §3.4, U13):
// the monitor's state in the library's words, which listed sources are
// read, every entry's status, a retirement axis whose marks are the rows of
// its table, the unavailable entries and the change record. Every test
// waits for the view (main[data-view-ready]) and for the tab's last slice
// (data-stage="complete") before it reads anything (SPEC R-20). The local
// service is unreachable unless a test says otherwise, so nothing here
// depends on this machine's own checks.

test.describe.configure({ mode: "parallel" });

const PANEL = "#live-availability-panel";
const TAB = `${PANEL} .av-tab`;
const COMPLETE = `${TAB}[data-stage="complete"]`;
const SECTIONS = [
  "#av-freshness",
  "#av-coverage",
  "#av-status",
  "#av-retirement",
  "#av-unavailable",
  "#av-changes",
];
/** Amber may mark the primary action, the selected tab and focus (as in live-upgrade). */
const AMBER_STATES = [
  ".live-primary",
  ".live-tabs",
  ".live-search:focus-within",
];
/** Words of time or of a job that is not running (SPEC §6.6, A-U13-2). */
const DENY =
  /\b(every 6 hours|monitored|now|currently|no longer served|awaiting|installed)\b/i;

function json<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as T;
}
type Columnar = { columns: string[]; rows: unknown[][] };
const status = json<Columnar>("../../data/availability/status.json");
const checks = json<{
  lastScheduledRunAt: string | null;
  sources: Record<string, { lastSuccessAt: string | null; enabled: boolean }>;
}>("../../data/availability/checks.json");
const detail = json<{
  recentChanges: unknown[];
  models: {
    key: string;
    history: { at: string; runIds: string[] }[];
  }[];
}>("../../data/availability/models.json");
const ledger = json<{ models: { id: string; unit: string }[] }>(
  "../../data/releases/ledger.json",
);

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "2026-10-27T…" → "27 Oct 2026", as the page prints a day. */
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

async function openTab(
  page: Page,
  {
    width = 1440,
    reduced = true,
    service = false,
  }: { width?: number; reduced?: boolean; service?: boolean } = {},
) {
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  if (!service) await page.route("**/api/**", (route) => route.abort());
  await page.goto("/?view=live&liveTab=availability");
  await page
    .locator('main[data-view-ready="live"]')
    .waitFor({ state: "attached" });
  await page.locator(COMPLETE).waitFor({ state: "attached" });
}

/**
 * A data file's module served with a fixture in its place: the dev server
 * serves `data/availability/<file>` to the page as `/data/…?import`.
 */
async function serveData(page: Page, file: string, data: unknown) {
  await page.route(
    new RegExp(`/data/availability/${file.replace(".", "\\.")}\\?import`),
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `export default ${JSON.stringify(data)};\n`,
      }),
  );
}

/**
 * What the panel says: its text and every accessible name in it. Sections
 * away from the viewport skip rendering (content-visibility), and innerText
 * leaves skipped text out, so they are drawn for the read.
 */
const said = (page: Page) =>
  page.locator(PANEL).evaluate((el) => {
    for (const section of el.querySelectorAll<HTMLElement>(".av-section"))
      section.style.contentVisibility = "visible";
    return [
      (el as HTMLElement).innerText,
      ...[...el.querySelectorAll("[aria-label]")].map(
        (n) => n.getAttribute("aria-label") ?? "",
      ),
    ].join("\n");
  });
const frame = (page: Page, section: string) =>
  page.locator(`${section} > .cs-frame`).first();

/** Every axis mark: its kind, the entries it stands for, its name, its drawing. */
const axisMarks = (page: Page) =>
  page.locator(`${TAB} .av-axis .av-mark`).evaluateAll((marks) =>
    marks.map((m) => ({
      id: m.getAttribute("data-mark-id") ?? "",
      kind: m.getAttribute("data-kind") ?? "",
      lane: m.closest("[data-lane]")?.getAttribute("data-lane") ?? null,
      entries: (m.getAttribute("data-entries") ?? "")
        .split(" ")
        .filter(Boolean),
      label: m.getAttribute("aria-label") ?? "",
      mark: m.querySelector("[data-mark]")?.getAttribute("data-mark") ?? null,
      fill: m.querySelector("[data-mark]")?.getAttribute("data-fill") ?? null,
    })),
  );
const retirementRows = (page: Page) => page.locator("#av-retirement tbody tr");

/* ---- Tabs and the deep link ------------------------------------------------ */

test("three tabs in order; liveTab=availability opens and focuses the third and keeps the param; one dashed underline", async ({
  page,
}) => {
  await openTab(page);
  await expect(page.locator(".live-tabs").getByRole("tab")).toHaveText([
    /API pricing/,
    /Source ledger/,
    /API availability/,
  ]);
  const tab = page.locator("#live-availability-tab");
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(tab).toHaveAttribute("aria-controls", "live-availability-panel");
  await expect(tab).toBeFocused();
  await expect(page.locator(PANEL)).toBeVisible();
  await expect(page.locator(PANEL)).toHaveAttribute(
    "aria-labelledby",
    "live-availability-tab",
  );
  await expect(page.locator("#live-pricing-panel")).toBeHidden();
  const url = new URL(page.url());
  expect(url.searchParams.get("view")).toBe("live");
  expect(url.searchParams.get("liveTab")).toBe("availability");
  // One underline: once the travelling indicator is placed it draws the
  // dashed cream rule, and the tab's own rule is gone.
  await expect(page.locator(".live-tabs")).toHaveAttribute(
    "data-indicator",
    /^(placed|ready)$/,
  );
  const lines = await page.evaluate(() => {
    const list = document.querySelector(".live-tabs")!;
    const tab = document.getElementById("live-availability-tab")!;
    const own = getComputedStyle(tab);
    const indicator = getComputedStyle(list, "::after");
    return {
      after: getComputedStyle(tab, "::after").content,
      border:
        own.borderBottomStyle === "none" ||
        own.borderBottomWidth === "0px" ||
        own.borderBottomColor === "rgba(0, 0, 0, 0)",
      decoration: own.textDecorationLine,
      image: indicator.backgroundImage,
      radius: indicator.borderRadius,
      opacity: indicator.opacity,
    };
  });
  expect(lines).toMatchObject({
    after: "none",
    border: true,
    decoration: "none",
    radius: "0px",
    opacity: "1",
  });
  expect(lines.image).toContain("repeating-linear-gradient");
});

/* ---- 1-2. Freshness and coverage ------------------------------------------ */

test("freshness and coverage: the library's monitor words, the coverage sentence, the open items and no word of time", async ({
  page,
}) => {
  await openTab(page);
  expect(checks.lastScheduledRunAt).toBeNull();
  await expect(frame(page, ".av-head > div")).toHaveAttribute(
    "data-frame",
    "04 :: API AVAILABILITY :: 252 ENTRIES",
  );
  await expect(
    page.locator(`${TAB} h2`).filter({ hasText: "API availability" }),
  ).toHaveCount(1);
  await expect(frame(page, "#av-freshness")).toHaveAttribute(
    "data-frame",
    "API DOCS MONITOR :: SEEDED 22 OCT 2026",
  );
  await expect(page.locator("#av-freshness .av-fresh")).toHaveText(
    "Seeded from sourced history on 22 Oct 2026; the scheduled monitor has not run yet.",
  );
  await expect(page.locator("#av-freshness .av-open")).toHaveText(
    "Open items: the scheduled monitor has not run, so no status here was set by it; 18 of the 20 enabled sources have not been read; NVIDIA and Tencent have no listed source; Meta's and Moonshot AI's listed sources are disabled; Thinking Machines Lab's own API has no enabled source (2 entries).",
  );
  await expect(frame(page, "#av-coverage")).toHaveAttribute(
    "data-frame",
    "COVERAGE :: 20 OF 42 LISTED SOURCES ENABLED",
  );
  await expect(page.locator("#av-coverage .cs-lcd-words")).toHaveText(
    "20 of 42 listed sources enabled",
  );
  await expect(page.locator("#av-coverage [data-coverage]")).toHaveText(
    "20 of 42 listed sources are enabled, covering 11 of the 15 providers with entries. 22 stay disabled: 2 provider pages whose URL has not been confirmed (Meta and Moonshot AI), 1 provider page without a reviewed adapter (MiniMax release notes) and 19 pages cited by the sourced history that no person has reviewed yet. NVIDIA and Tencent have no listed source. Thinking Machines Lab's 2 enabled sources cover Tinker only; its own 2 API entries have none. 2 of the 20 enabled sources have been read once, in a local run on 22 Oct 2026; 18 have not been read.",
  );
  // The per-provider table: 15 providers and the two partner platforms.
  const table = page.locator("#av-coverage tbody tr");
  await expect(table).toHaveCount(17);
  await expect(page.locator("#av-coverage tr[data-platform-row]")).toHaveCount(
    2,
  );
  const sums = await table.evaluateAll((trs) =>
    trs.reduce(
      (s, tr) => {
        const n = (label: string) =>
          Number(tr.querySelector(`[data-label="${label}"]`)!.textContent);
        return {
          entries: s.entries + n("Entries"),
          enabled: s.enabled + n("Enabled sources"),
          listed: s.listed + n("Listed sources"),
          read: s.read + n("Read at least once"),
        };
      },
      { entries: 0, enabled: 0, listed: 0, read: 0 },
    ),
  );
  expect(sums).toEqual({ entries: 252, enabled: 20, listed: 42, read: 2 });
  // No word of time, of watching or of a job that has not run (A-U13-2).
  expect(await said(page)).not.toMatch(DENY);
});

test("with a scheduled run in checks.json, the fresh words replace the seeded ones and the frame names that run, not a later local read", async ({
  page,
}) => {
  // The scheduled run was 40 hours ago (inside the 48-hour window); a local
  // read an hour ago wrote a newer lastSuccessAt on one source.
  const now = Date.now();
  const run = new Date(now - 40 * 3_600_000).toISOString();
  const local = new Date(now - 3_600_000).toISOString();
  const [first] = Object.keys(checks.sources).filter(
    (id) => checks.sources[id].enabled,
  );
  await serveData(page, "checks.json", {
    ...checks,
    lastScheduledRunAt: run,
    sources: {
      ...checks.sources,
      [first]: { ...checks.sources[first], lastSuccessAt: local },
    },
  });
  await openTab(page);
  await expect(frame(page, "#av-freshness")).toHaveAttribute(
    "data-frame",
    `API DOCS MONITOR :: LAST SCHEDULED RUN ${day(run).toUpperCase()}`,
  );
  expect(day(run)).not.toBe(day(local));
  await expect(page.locator("#av-freshness .av-fresh")).toHaveText(
    "Checked every 6 hours by a scheduled job; a change is recorded after two consecutive checks agree.",
  );
  const words = await said(page);
  expect(words).not.toContain("Seeded from sourced history");
  expect(words).not.toContain("the scheduled monitor has not run");
  // With a run on record and nothing unmapped, the feed says so plainly.
  await expect(page.locator("#av-changes")).toContainText(
    "No unmapped id has been seen.",
  );
});

/* ---- 3. Status per entry -------------------------------------------------- */

test("status per entry: 17 rows of glyphs add up to 252, the totals and the mix are words, and unread entries say Not checked or –", async ({
  page,
}) => {
  await openTab(page);
  await expect(frame(page, "#av-status")).toHaveAttribute(
    "data-frame",
    "STATUS :: 252 ENTRIES :: 17 PROVIDER ROWS",
  );
  await expect(page.locator("#av-status .av-mix")).toHaveText(
    "252 entries — one model or configuration on one platform each: 216 API entries on the makers' own APIs, 20 on Tinker, 3 on Vertex AI and 13 evaluation configurations or base checkpoints that are not API models.",
  );
  const glyphs = await page
    .locator("#av-status .av-glyph-rows li")
    .evaluateAll((items) =>
      items.map((li) => ({
        entries: Number(li.getAttribute("data-entries")),
        glyphs: [...(li.querySelector(".av-glyphs")!.textContent ?? "")].length,
        hidden: li.querySelector(".av-glyphs")!.getAttribute("aria-hidden"),
        words: li.querySelector(".av-glyph-words")!.textContent ?? "",
      })),
    );
  expect(glyphs).toHaveLength(17);
  expect(glyphs.reduce((s, g) => s + g.entries, 0)).toBe(252);
  for (const g of glyphs) {
    expect(g.glyphs).toBe(g.entries);
    expect(g.hidden).toBe("true");
  }
  expect(glyphs.map((g) => g.words)).toContain(
    "OpenAI: 67 entries — 28 deprecated, 26 unavailable (retired) and 13 not checked.",
  );
  expect(glyphs.map((g) => g.words)).toContain(
    "NVIDIA: 3 entries — 3 not checked. No enabled source.",
  );
  await expect(page.locator("#av-status .av-totals")).toHaveText(
    "25 available · 46 deprecated · 102 unavailable (retired or no longer listed) · 66 not checked · 13 evaluation configurations or base checkpoints = 252 entries",
  );
  // Every entry, in the table; an entry no source was read for says so in
  // every date cell, and Not stated belongs only to entries that were read.
  const rows = page.locator("#av-status tbody tr");
  await expect(rows).toHaveCount(252);
  await expect(page.locator("#av-status .av-count")).toContainText(
    "252 of 252 entries",
  );
  const cells = await rows.evaluateAll((trs) =>
    trs.map((tr) => ({
      state: tr.querySelector(".cs-availability")!.getAttribute("data-state"),
      dates: ["Retirement", "Deprecation", "Replacement"].map(
        (label) => tr.querySelector(`[data-label="${label}"]`)!.textContent,
      ),
      source: tr.querySelector('[data-label="Source"]')!.textContent ?? "",
    })),
  );
  const unread = cells.filter((c) => c.state === "unknown");
  const notApi = cells.filter((c) => c.state === "not-applicable");
  expect(unread).toHaveLength(66);
  expect(notApi).toHaveLength(13);
  for (const c of unread) {
    expect(c.dates).toEqual(["Not checked", "Not checked", "Not checked"]);
    expect(c.source).toBe("No source recorded");
  }
  for (const c of notApi) expect(c.dates).toEqual(["–", "–", "–"]);
  // Every other row names its source's host, kind and how it was read
  // (A-U13-6): 158 / 3 / 10 / 15 by kind; 67 read from a search summary.
  const sources = await rows.evaluateAll((trs) => {
    const out: Record<string, number> = {};
    for (const tr of trs) {
      const how =
        tr.querySelector('[data-label="Source"] .av-source-how')?.textContent ??
        "none";
      const [kind, ...read] = how.split(" · ");
      out[kind] = (out[kind] ?? 0) + 1;
      const mode = read.join(" · ") || "none";
      out[`read: ${mode}`] = (out[`read: ${mode}`] ?? 0) + 1;
    }
    return out;
  });
  expect(sources).toEqual({
    "provider documentation": 158,
    "provider announcement": 3,
    "provider forum": 10,
    "independent page": 15,
    none: 66,
    "read: read from the page": 119,
    "read: quoted from a search summary; page not opened": 67,
    "read: none": 66,
  });
  // A filter narrows the rows and says how many in words.
  await page
    .locator('#av-status select[aria-label="Entries by provider"]')
    .selectOption("OpenAI");
  await expect(page.locator("#av-status .av-count")).toContainText(
    "67 of 252 entries",
  );
  await expect(page.locator("#av-status tbody tr:not([hidden])")).toHaveCount(
    67,
  );
  // A sortable header says its order.
  const model = page.locator("#av-status thead th").first();
  await model.getByRole("button").click();
  await expect(model).toHaveAttribute("aria-sort", "ascending");
});

/* ---- 4. The retirement axis ------------------------------------------------ */

test("the axis draws every dated entry once and its marks are the dated rows of its table (R-15); same-day batches are plates; nothing overlaps", async ({
  page,
}) => {
  await openTab(page);
  await expect(frame(page, "#av-retirement")).toHaveAttribute(
    "data-frame",
    "RETIREMENT DATES :: 155 DATED ENTRIES :: 18 NOT ANNOUNCED",
  );
  const marks = await axisMarks(page);
  const drawn = marks.filter((m) => m.kind !== "not-announced");
  const axisIds = [...new Set(drawn.flatMap((m) => m.entries))].sort();
  const datedRows = (
    await page
      .locator("#av-retirement tbody tr[data-dated]")
      .evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-entry")!))
  ).sort();
  expect(axisIds).toEqual(datedRows);
  expect(axisIds).toHaveLength(155);
  // Entries per kind of mark (A-U13-5).
  const byKind: Record<string, number> = {};
  for (const m of marks)
    byKind[m.kind] = (byKind[m.kind] ?? 0) + m.entries.length;
  expect(byKind).toEqual({
    retired: 88,
    scheduled: 32,
    "not-before": 29,
    deprecation: 76,
    "not-announced": 18,
  });
  // The not-announced plates: 18 entries, and with the dated ones they are
  // exactly the table's rows. An entry can be both (a deprecation tick and
  // no retirement date announced); a row without a dated mark is always on
  // a not-announced plate.
  const unannounced = marks
    .filter((m) => m.kind === "not-announced")
    .flatMap((m) => m.entries);
  expect(unannounced).toHaveLength(18);
  const tableIds = (
    await retirementRows(page).evaluateAll((trs) =>
      trs.map((tr) => tr.getAttribute("data-entry")!),
    )
  ).sort();
  expect([...new Set([...axisIds, ...unannounced])].sort()).toEqual(tableIds);
  const undated = await page
    .locator("#av-retirement tbody tr:not([data-dated])")
    .evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-entry")!));
  for (const key of undated) expect(unannounced).toContain(key);
  await expect(page.locator("#av-retirement .av-count")).toContainText(
    `${tableIds.length} entries: every date the axis draws, and the entries with no retirement date announced.`,
  );
  // Entries per drawn fill (A-U13-5, R-6): every kind of date, plates
  // included, is drawn filled only when its provider's own page was read.
  const byFill: Record<string, Record<string, number>> = {};
  for (const m of drawn) {
    byFill[m.kind] ??= {};
    byFill[m.kind][m.fill!] = (byFill[m.kind][m.fill!] ?? 0) + m.entries.length;
  }
  expect(byFill).toEqual({
    retired: { filled: 44, hollow: 44 },
    scheduled: { filled: 3, hollow: 29 },
    "not-before": { filled: 28, hollow: 1 },
    deprecation: { filled: 30, hollow: 46 },
  });
  // A mark not drawn filled is named unverified (T-7), plates too; a
  // filled one never is.
  for (const m of drawn)
    expect(m.label.startsWith("Unverified"), m.label).toBe(m.fill === "hollow");
  // Same-day batches are plates with a count; the batches the spec names,
  // each named with how its dates were read.
  const labels = marks.map((m) => m.label);
  for (const batch of [
    "Thinking Machines Lab · Tinker: 19 entries retired 12 Jun 2026. Each date was read on the provider's own documentation or announcement.",
    "Unverified dates. OpenAI: 9 entries scheduled to retire 23 Oct 2026 · retirement date passed · not confirmed by a docs check. None was read on the provider's own page; each row names its source.",
    "Unverified dates. SpaceXAI: 8 entries retired 15 May 2026. None was read on the provider's own page; each row names its source.",
    "Anthropic: 7 entries retired 6 Nov 2024. Each date was read on the provider's own documentation or announcement.",
    "Unverified dates. Google: 5 entries retired 24 Sep 2025. None was read on the provider's own page; each row names its source.",
    "Unverified dates. OpenAI: 5 entries retired 23 Jul 2026. None was read on the provider's own page; each row names its source.",
    "Unverified dates. OpenAI: 14 entries deprecated 22 Apr 2026. None was read on the provider's own page; each row names its source.",
    "Anthropic: 7 entries deprecated 4 Sep 2024. Each date was read on the provider's own documentation or announcement.",
  ])
    expect(
      labels.some((l) => l.startsWith(batch)),
      batch,
    ).toBe(true);
  for (const m of marks.filter((m) => m.entries.length > 1))
    expect(m.mark).toBe("plate");
  // A not-before plate prints ≥, never the ⊘ the status key calls retired.
  const notBefore = await page
    .locator(`${TAB} .av-mark[data-kind="not-before"] [data-mark="plate"] text`)
    .allTextContents();
  expect(notBefore.length).toBeGreaterThan(0);
  for (const t of notBefore) expect(t).toMatch(/^≥\d+$/);
  // An available entry's not-before date is "not sooner than".
  expect(
    labels.filter((l) => / retirement not sooner than /.test(l)).length,
  ).toBeGreaterThan(0);
  // No hit shape over another, so no two marks of a lane share a place.
  const clashes = await page.locator(`${TAB} .av-axis`).evaluate((svg) => {
    const boxes = [...svg.querySelectorAll(".av-mark > .av-hit")].map((b) =>
      b.getBoundingClientRect(),
    );
    let n = 0;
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
          n++;
      }
    return n;
  });
  expect(clashes).toBe(0);
  // The range runs from the first date to the last: a year tick per year.
  const years = await page
    .locator(`${TAB} .av-axis .av-grid text`)
    .allTextContents();
  expect(years).toEqual(["2024", "2025", "2026", "2027"]);
  // No entry prints a last-supported date of its own at HEAD.
  await expect(page.locator("#av-retirement .av-last")).toContainText(
    "None of the 252 entries has a separate last-supported date. Retired entries show the retirement date their source gives.",
  );
  await expect(
    page.locator(`${TAB} [data-mark$="last-supported"]`),
  ).toHaveCount(0);
});

test("C-17: each drawn mark has the recipe's size, stroke and fill", async ({
  page,
}) => {
  await openTab(page);
  const geometry = await page.locator(`${TAB} .av-axis`).evaluate((svg) => {
    const kinds: Record<string, Record<string, string | null>> = {};
    for (const mark of svg.querySelectorAll("[data-mark]")) {
      // A plate is one data-mark drawn two ways (keyed by its fill), and a
      // third for the entries with no retirement date announced.
      const kind =
        mark.getAttribute("data-mark") === "plate"
          ? `plate:${mark.getAttribute("data-fill") ?? "not-announced"}`
          : mark.getAttribute("data-mark")!;
      if (kinds[kind]) continue;
      const shape =
        mark.tagName === "g" ? mark.querySelector("circle, rect")! : mark;
      const s = getComputedStyle(shape);
      const half = mark.querySelector("path");
      kinds[kind] = {
        tag: shape.tagName,
        r: s.r,
        height: s.height,
        fill: s.fill,
        stroke: s.stroke,
        strokeWidth: s.strokeWidth,
        dash: s.strokeDasharray,
        half: half ? getComputedStyle(half).fill : null,
        halfStroke: half ? getComputedStyle(half).strokeWidth : null,
        numeral: mark.querySelector("text")
          ? getComputedStyle(mark.querySelector("text")!).fontSize
          : null,
      };
    }
    const probe = document.createElement("i");
    svg.parentElement!.append(probe);
    const colour = (value: string) => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const ground = colour("var(--bg)");
    const lineMark = colour("var(--line-mark)");
    probe.remove();
    const base = getComputedStyle(svg.querySelector(".av-baseline")!);
    const tick = svg.querySelector(".av-tickline")!;
    return {
      kinds,
      ground,
      lineMark,
      bg: getComputedStyle(document.body).backgroundColor,
      base: { width: base.strokeWidth, stroke: base.stroke },
      tick: Number(tick.getAttribute("y2")) - Number(tick.getAttribute("y1")),
      labels: [...svg.querySelectorAll(".av-grid text")].map(
        (t) => getComputedStyle(t).fontSize,
      ),
      today: {
        dash: getComputedStyle(svg.querySelector(".av-today line")!)
          .strokeDasharray,
        width: getComputedStyle(svg.querySelector(".av-today line")!)
          .strokeWidth,
        label: getComputedStyle(svg.querySelector(".av-today text")!).fontSize,
        text: svg.querySelector(".av-today text")!.textContent,
      },
    };
  });
  const k = geometry.kinds;
  // At HEAD the one date known only to the month (a deprecation) comes
  // from a search summary, so it is the outlined bar.
  expect(Object.keys(k).sort()).toEqual(
    [
      "confirmed-day",
      "hollow-day",
      "hollow-month",
      "deprecation",
      "hollow-deprecation",
      "not-before",
      "hollow-not-before",
      "plate:filled",
      "plate:hollow",
      "plate:not-announced",
    ].sort(),
  );
  expect(k["confirmed-day"]).toMatchObject({ r: "4px", stroke: "none" });
  expect(k["hollow-day"]).toMatchObject({
    r: "4px",
    strokeWidth: "1.5px",
    fill: geometry.ground,
  });
  expect(k["hollow-month"]).toMatchObject({
    height: "6px",
    strokeWidth: "1.5px",
    fill: geometry.ground,
  });
  expect(k["hollow-month"].stroke).not.toBe("none");
  // The deprecation half: filled in the series ink, or outlined (1.5) on
  // the page's ground when unverified.
  expect(k.deprecation).toMatchObject({ r: "4px", strokeWidth: "1.5px" });
  expect(k.deprecation.half).not.toBe(geometry.ground);
  expect(k["hollow-deprecation"]).toMatchObject({
    r: "4px",
    strokeWidth: "1.5px",
    half: geometry.ground,
    halfStroke: "1.5px",
  });
  expect(k["not-before"]).toMatchObject({
    strokeWidth: "1.5px",
    fill: "none",
    dash: "none",
  });
  expect(k["hollow-not-before"]).toMatchObject({
    strokeWidth: "1.5px",
    fill: "none",
  });
  expect(k["hollow-not-before"].dash).not.toBe("none");
  expect(k["plate:filled"]).toMatchObject({
    strokeWidth: "1.5px",
    numeral: "12px",
    dash: "none",
  });
  expect(k["plate:filled"].fill).not.toBe(geometry.ground);
  expect(k["plate:hollow"]).toMatchObject({
    strokeWidth: "1.5px",
    numeral: "12px",
    fill: geometry.ground,
  });
  expect(k["plate:hollow"].dash).not.toBe("none");
  expect(k["plate:not-announced"]).toMatchObject({
    strokeWidth: "1.5px",
    numeral: "12px",
  });
  expect(geometry.base).toEqual({ width: "1px", stroke: geometry.lineMark });
  expect(geometry.tick).toBe(4);
  expect(new Set(geometry.labels)).toEqual(new Set(["12px"]));
  expect(geometry.today).toMatchObject({ width: "1px", label: "12px" });
  expect(geometry.today.dash).not.toBe("none");
  expect(geometry.today.text).toMatch(
    /^as of \d{1,2} [A-Z][a-z]{2} \d{4} \((build date|this browser's date)\)$/,
  );
  // A hollow mark's ground is the page's.
  expect(geometry.ground).toBe(geometry.bg);
});

/** The focused axis mark: its id, role, lane and entries. */
const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as Element;
    return {
      id: el.getAttribute("data-mark-id"),
      role: el.getAttribute("role"),
      lane: el.closest("[data-lane]")?.getAttribute("data-lane") ?? null,
      entries: (el.getAttribute("data-entries") ?? "")
        .split(" ")
        .filter(Boolean),
      describedBy: el.getAttribute("aria-describedby"),
    };
  });
const providerFilter = (page: Page) =>
  page.locator(
    '#av-retirement select[aria-label="Retirement dates: provider"]',
  );
const shownRows = (page: Page) =>
  page.locator("#av-retirement tbody tr:not([hidden])");

test("keyboard: the axis is one Tab stop; arrows walk a lane and cross lanes; Enter on a mark focuses its row", async ({
  page,
}) => {
  await openTab(page);
  await providerFilter(page).focus();
  await page.keyboard.press("Tab");
  const first = await active(page);
  expect(first).toMatchObject({ role: "button", describedBy: "av-axis-key" });
  expect(first.id).toBeTruthy();
  await expect(page.locator(`${TAB} .av-axis [tabindex="0"]`)).toHaveCount(1);
  await expect(page.locator(`${TAB} .av-axis`)).toHaveAttribute(
    "role",
    "group",
  );
  await expect(page.locator(`${TAB} .av-axis`)).toHaveAttribute(
    "aria-label",
    "Retirement dates by provider",
  );
  await page.keyboard.press("ArrowRight");
  const second = await active(page);
  expect(second.lane).toBe(first.lane);
  expect(second.id).not.toBe(first.id);
  // The tip says what the focused mark encodes.
  await expect(page.locator(`${TAB} .av-tip`)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  expect((await active(page)).lane).not.toBe(first.lane);
  await page.keyboard.press("ArrowUp");
  expect((await active(page)).lane).toBe(first.lane);
  await page.keyboard.press("End");
  expect((await active(page)).id).not.toBe(first.id);
  await page.keyboard.press("Home");
  expect((await active(page)).id).toBe(first.id);
  // Enter on one entry's mark: its row in the table, in view and focused.
  const single = page.locator(
    `${TAB} .av-mark[aria-label^="Anthropic: Claude 3 Opus, deprecated 30 Jun 2025."]`,
  );
  const key = await single.getAttribute("data-entries");
  expect(key?.split(" ")).toHaveLength(1);
  await single.focus();
  await page.keyboard.press("Enter");
  const row = page.locator(`#av-retirement tbody tr[data-entry="${key}"]`);
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test("keyboard: Enter on a plate filters the table to its day and says so; Escape clears", async ({
  page,
}) => {
  await openTab(page);
  const all = await retirementRows(page).count();
  const plate = page.locator(
    `${TAB} .av-mark[aria-label^="Anthropic: 7 entries retired 6 Nov 2024."]`,
  );
  await plate.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#av-retirement .av-count")).toContainText(
    "Anthropic: showing the 7 entries retired 6 Nov 2024.",
  );
  await expect(shownRows(page)).toHaveCount(7);
  await expect(shownRows(page).first()).toBeFocused();
  // The other lanes stay drawn, dimmed only by a provider filter (R-12).
  await expect(page.locator(`${TAB} .av-lane[data-dimmed]`)).toHaveCount(0);
  // Escape on the axis goes up a level: the filter clears.
  await plate.focus();
  await page.keyboard.press("Escape");
  await expect(shownRows(page)).toHaveCount(all);
});

test("keyboard: a not-announced plate lists its provider's entries; a provider filter dims the other lanes, never removes them", async ({
  page,
}) => {
  await openTab(page);
  const unannounced = page
    .locator(`${TAB} .av-mark[data-kind="not-announced"]`)
    .first();
  const [provider, count] = await unannounced.evaluate((g) => [
    g.getAttribute("data-series")!,
    String((g.getAttribute("data-entries") ?? "").split(" ").length),
  ]);
  await unannounced.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#av-retirement .av-count")).toContainText(
    `of ${provider} with no retirement date announced.`,
  );
  await expect(shownRows(page)).toHaveCount(Number(count));
  await expect(shownRows(page).first()).toBeFocused();
  // A provider filter dims the other lanes; it never removes them.
  await providerFilter(page).selectOption("OpenAI");
  const lanes = await page
    .locator(`${TAB} .av-axis .av-lane[data-lane]`)
    .count();
  await expect(page.locator(`${TAB} .av-lane[data-dimmed]`)).toHaveCount(
    lanes - 1,
  );
});

test("focus on an axis mark shows the cream outline, in pixels (C-6a)", async ({
  page,
}) => {
  await openTab(page);
  const target = page.locator(`${TAB} .av-axis .av-mark[tabindex="0"]`);
  // In view first: sections drawn as they near the viewport may change the
  // axis's place on the page, so the probe is set once they are drawn.
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
  const box = (await target.boundingBox())!;
  await page.evaluate((b) => {
    const probe = document.createElement("div");
    probe.id = "av-focus-probe";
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
  expect(await amberPixels(page, "#av-focus-probe")).toBe(0);
  await providerFilter(page).focus();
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
  expect(await amberPixels(page, "#av-focus-probe")).toBeGreaterThan(0);
});

test("a last-supported date its source prints draws its own mark and table line, named with its source (fixture)", async ({
  page,
}) => {
  // One retired entry with an exact retirement date gains a printed
  // last-supported date a month earlier.
  const col = (name: string) => status.columns.indexOf(name);
  const index = status.rows.findIndex(
    (r) =>
      r[col("status")] === "retired" &&
      r[col("retirementDateKind")] === "exact" &&
      r[col("provider")] !== null,
  );
  const row = [...status.rows[index]];
  const key = String(row[col("key")]);
  const retired = String(row[col("retirementDate")]);
  const printed = new Date(Date.parse(retired) - 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  row[col("lastSupportedDate")] = printed;
  const rows = [...status.rows];
  rows[index] = row;
  await serveData(page, "status.json", { ...status, rows });
  await openTab(page);
  const mark = page.locator(
    `${TAB} .av-mark[data-kind="last-supported"][data-entries="${key}"]`,
  );
  await expect(mark).toHaveCount(1);
  await expect(mark.locator("[data-mark]")).toHaveAttribute(
    "data-mark",
    /^(hollow-)?last-supported$/,
  );
  await expect(mark).toHaveAttribute(
    "aria-label",
    new RegExp(`last supported ${day(printed)}\\.(.*) Source: `),
  );
  const cell = page.locator(
    `#av-retirement tbody tr[data-entry="${key}"] [data-label="Dates"]`,
  );
  await expect(cell).toContainText(`Last supported ${day(printed)}`);
  await expect(
    page.locator(`#av-retirement tbody tr[data-entry="${key}"]`),
  ).toHaveAttribute("data-dated", "");
  await expect(page.locator("#av-retirement .av-last")).toContainText(
    "1 entry's source prints a separate last-supported date, drawn as its own mark.",
  );
});

/* ---- 5. Unavailable entries ------------------------------------------------ */

test("unavailable: 102 rows; a name links to its model card or its Model releases entry by rule; the deck's counts", async ({
  page,
}) => {
  await openTab(page);
  await expect(frame(page, "#av-unavailable")).toHaveAttribute(
    "data-frame",
    "UNAVAILABLE :: 102 ENTRIES",
  );
  await expect(page.locator("#av-unavailable .av-deck")).toHaveText([
    "Retired or no longer listed, according to the source in each row.",
    "45 of these 102 entries rest on a page other than the provider's own documentation or announcement, or on a search summary of it; their rows say which.",
    "2 of them are retirements on Vertex AI (Google).",
    "20 of them are retirements on Tinker only, not on the model maker's own API.",
    "Models UniBench never scored are included. A linked name opens its model card or its Model releases entry; a name without a page there is plain text.",
  ]);
  const rows = page.locator("#av-unavailable tbody tr");
  await expect(rows).toHaveCount(102);
  // Links counted by kind (the unit test derives them from the data:
  // 3 model cards, 77 release-ledger entries, 22 plain names).
  const links = await rows.evaluateAll((trs) => {
    const out = { release: 0, card: 0, plain: 0 };
    for (const tr of trs) {
      const cell = tr.querySelector('[data-label="Model"]')!;
      const a = cell.querySelector("a");
      if (!a) out.plain++;
      else if (a.getAttribute("href")?.includes("rlRelease=")) out.release++;
      else out.card++;
    }
    return out;
  });
  expect(links).toEqual({ release: 77, card: 3, plain: 22 });
  // Every row keeps its words and glyph, dimmed with a dashed under-rule.
  await expect(
    page.locator("#av-unavailable tbody tr.cs-unavailable"),
  ).toHaveCount(102);
});

const units = new Map(ledger.models.map((m) => [m.id, m.unit]));
for (const unit of ["preview", "snapshot", "variant"])
  test(`a Model releases link from Unavailable lands on its row: a ${unit}`, async ({
    page,
  }) => {
    await openTab(page);
    const hrefs = await page
      .locator('#av-unavailable a[href*="rlRelease="]')
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    const href = hrefs.find(
      (h) =>
        units.get(new URL(h, "http://x").searchParams.get("rlRelease")!) ===
        unit,
    );
    expect(href, unit).toBeTruthy();
    const id = new URL(href!, "http://x").searchParams.get("rlRelease")!;
    await page.locator(`#av-unavailable a[href="${href}"]`).click();
    await expect(page).toHaveURL(/view=launches/);
    expect(new URL(page.url()).searchParams.get("rlRelease")).toBe(id);
    await page
      .locator('main[data-view-ready="launches"]')
      .waitFor({ state: "attached" });
    // The landing itself is the Model releases view's (U17): on a build
    // whose view is still the U0 stub there is no row to land on.
    const stub = await page.locator("#launches-empty-title").count();
    test.skip(stub > 0, "Model releases is the U0 stub here (needs U17)");
    // The row is in the table once the view's last slice has run (R-20).
    await page
      .locator('.launches[data-stage="complete"]')
      .waitFor({ state: "attached" });
    await expect(
      page.locator(`#rl-every tr[data-release="${id}"]`),
    ).toBeFocused();
  });

/* ---- 6-7. The change record and the local overlay ------------------------- */

test("the change record: the seed's words and no zero; discovered ids by whether the monitor ran", async ({
  page,
}) => {
  await openTab(page);
  await expect(frame(page, "#av-changes")).toHaveAttribute(
    "data-frame",
    "CHANGE RECORD :: CONFIRMED BY THE MONITOR",
  );
  await expect(page.locator("#av-changes .av-feed-empty").first()).toHaveText(
    "No change has been confirmed by the monitor yet. On 22 Oct 2026, 171 entries were seeded from sourced history, 13 from the pricing pages and 2 from an earlier UniBench freshness audit; 66 entries have no status yet.",
  );
  await expect(page.locator("#av-changes .av-feed-empty").last()).toHaveText(
    "No unmapped id has been reported: the scheduled monitor has not run yet.",
  );
  const text = await page.locator("#av-changes").evaluate((el) => {
    (el as HTMLElement).style.contentVisibility = "visible";
    return (el as HTMLElement).innerText;
  });
  expect(text).not.toMatch(/\b0\b/);
  await expect(page.locator("#av-changes [data-overlay=local]")).toHaveCount(0);
});

test("a confirmed change reads from → to with its date, source and runs; an id no entry maps is listed (fixture)", async ({
  page,
}) => {
  const model = detail.models.find((m) => m.key === "anthropic:claude-opus-5")!;
  const at = "2026-10-27T06:00:00Z";
  await serveData(page, "models.json", {
    ...detail,
    recentChanges: [
      {
        at,
        key: model.key,
        modelId: "claude-opus-5",
        provider: "Anthropic",
        platform: "first-party-api",
        apiId: "claude-opus-5",
        from: "available",
        to: "deprecated",
        retirementDate: null,
        retirementDateKind: null,
        url: "https://platform.claude.com/docs/en/about-claude/model-deprecations.md",
        sourceId: "anthropic-deprecations-md",
      },
    ],
    models: detail.models.map((m) =>
      m === model
        ? {
            ...m,
            history: [
              ...m.history,
              {
                at,
                from: "available",
                to: "deprecated",
                sourceId: "anthropic-deprecations-md",
                runIds: ["run-41", "run-42"],
              },
            ],
          }
        : m,
    ),
  });
  await serveData(page, "discovered.json", {
    discovered: [
      {
        apiId: "fixture-unmapped-id",
        provider: "OpenAI",
        platform: "first-party-api",
        sourceId: "openai-deprecations",
        status: "deprecated",
        firstSeen: at,
      },
    ],
  });
  await openTab(page);
  const item = page.locator("#av-changes .av-feed-list li").first();
  await expect(item).toHaveText(
    "claude-opus-5 · Anthropic: available → deprecated confirmed 27 Oct 2026 · source platform.claude.com · runs run-41, run-42",
  );
  await expect(page.locator("#av-changes .av-feed-list").last()).toHaveText(
    "fixture-unmapped-id OpenAI · seen as deprecated · first seen 27 Oct 2026 by source openai-deprecations",
  );
  await expect(page.locator("#av-changes")).not.toContainText(
    "No change has been confirmed",
  );
});

test("the local overlay speaks only while the local service is connected", async ({
  page,
}) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/", "");
    const body =
      path === "status"
        ? {
            service: "unibench-local-sources/1",
            registryVersion: "fixture",
            counts: { total: 1, checked: 0, changed: 0, errors: 0 },
            refresh: { running: false, queued: 0, completed: 0, total: 0 },
            monitor: { enabled: false, intervalSeconds: 900, nextRunAt: null },
            lastEventId: 0,
            events: [],
          }
        : path === "sources"
          ? { total: 0, sources: [] }
          : null;
    // Prices and the rest fail, so the page keeps its snapshot.
    if (!body) return route.abort();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await openTab(page, { service: true });
  await expect(page.getByTestId("live-sources")).toHaveAttribute(
    "data-connected",
    "true",
  );
  await expect(page.locator("#av-changes [data-overlay=local]")).toHaveText(
    "Local service connected: this machine can read the enabled sources once. A local read never changes a status.",
  );
  expect(await said(page)).not.toMatch(DENY);
});

/* ---- Audits ---------------------------------------------------------------- */

// One test per width and section, so none comes near the time limit: a
// section's audits read each of its elements (the status table alone holds
// 252 rows), and every test first waits for the tab's last slice.
for (const width of [390, 1440])
  for (const section of [".av-head", ...SECTIONS])
    test(`audits at ${width}px in ${section}: the cursor, chrome on data, shapes, weights, type floor and targets`, async ({
      page,
    }) => {
      await openTab(page, { width });
      const root = `${TAB} ${section}`;
      expect(await amberScan(page, root, { allow: AMBER_STATES })).toEqual([]);
      expect(await chromeOnDataScan(page, root)).toEqual([]);
      expect(await cursorShape(page, root)).toEqual([]);
      expect(await weightAudit(page, root)).toEqual([]);
      expect(await textFloor(page, root)).toEqual([]);
      expect(await targets(page, root)).toEqual([]);
      expect(
        await page
          .locator(`${root} .cs-table td`)
          .evaluateAll(
            (cells) =>
              cells.filter(
                (td) => parseFloat(getComputedStyle(td).fontSize) < 14,
              ).length,
          ),
      ).toBe(0);
    });

const TEXT = (root: string) =>
  `${root} :is(h2, h3, h4, p, li, td, th, caption, label, button, a, q, summary, code, dt, dd, .cs-lcd-words), ${root} .av-axis text`;
const MARKS: [string, "fill" | "stroke" | "background"][] = [
  [".av-dot[data-mark='confirmed-day']", "fill"],
  [".av-dot[data-mark='hollow-day']", "stroke"],
  [".av-tick circle", "stroke"],
  [".av-band", "stroke"],
  [".av-plate rect", "stroke"],
];
/** Each section and the provider filter that applies inside it, if any. */
const FILTERS: [string, string | null][] = [
  ["#av-freshness", null],
  ["#av-coverage", null],
  ["#av-status", 'select[aria-label="Entries by provider"]'],
  ["#av-retirement", 'select[aria-label="Retirement dates: provider"]'],
  ["#av-unavailable", null],
  ["#av-changes", null],
];

for (const [section, filter] of FILTERS)
  for (const provider of filter ? ["", "OpenAI"] : [""])
    test(`contrast in ${section}${provider ? `, filtered to ${provider}` : ""}: text 4.5:1${section === "#av-retirement" ? " and marks 3:1" : ""}`, async ({
      page,
    }) => {
      await openTab(page);
      const root = `${TAB} ${section}`;
      if (filter && provider)
        await page.locator(`${root} ${filter}`).selectOption(provider);
      const text = await contrastOf(page, TEXT(root));
      expect(text.items.length).toBeGreaterThan(0);
      expect(text.items.filter((i) => i.ratio < 4.5)).toEqual([]);
      if (section !== "#av-retirement") return;
      // Marks keep 3:1 even in a lane a filter dims to .55 (R-12).
      for (const [selector, part] of MARKS) {
        const marks = await contrastOf(page, `${root} ${selector}`, { part });
        expect(marks.items.length, selector).toBeGreaterThan(0);
        expect(
          marks.items.filter((i) => i.ratio < 3),
          selector,
        ).toEqual([]);
      }
    });

for (const width of [390, 1440])
  test(`no label over a label or a mark on the axis at ${width}px`, async ({
    page,
  }) => {
    await openTab(page, { width });
    expect(
      await overlaps(page, `${TAB} .av-axis`, {
        marks: ".av-mark > :not(.av-hit)",
        texts: "text",
        sameControl: ".av-mark",
      }),
    ).toEqual([]);
  });

/** The first lane of the axis, which the reduced-motion runs bring on screen. */
const LANE = `${TAB} .av-axis .av-lane[data-lane]`;
/**
 * Every axis mark's place, read in each of three frames: a mark that moved
 * would change it. A sweep, a fade or a reveal is a CSS animation, which the
 * pass's own check finds running (and a revealed block below full opacity),
 * so the marks' places are the one thing left to watch. Read as attributes,
 * not pixels: three screenshots of this page per check would spend the time
 * limit on capture.
 */
const MARKS_STILL = {
  probes: [
    {
      selector: `${TAB} .av-axis .av-mark`,
      kind: "attr" as const,
      attr: "transform",
    },
  ],
};

/*
 * The reduced-motion runs below step inside the page: on this page every
 * Playwright action also records the whole document for the trace (some
 * 18,000 elements), so a pass that clicked through the controls would spend
 * its time limit on that bookkeeping. The click, keyboard and link paths
 * themselves are covered by the tests above; these runs check only where the
 * page comes to rest, under each trigger.
 */

/** Clicks each element in turn, a frame apart, as one step in the page. */
async function clickInPage(page: Page, selectors: string[]) {
  await page.evaluate(async (list) => {
    for (const selector of list) {
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) throw new Error(`nothing matches ${selector}`);
      target.click();
      await new Promise((done) => requestAnimationFrame(done));
    }
  }, selectors);
}

/**
 * Brings the first lane on screen, as a reader scrolling to the axis would,
 * and lets the page settle: an arrival keyed to the axis coming into view
 * would start here, so the pass's check would find it. Sections away from
 * the viewport are drawn as they near it (content-visibility), so the frame
 * in which a scroll first reaches the axis also lays out what lies around it.
 */
async function settleOnLane(page: Page) {
  await page.evaluate(async (lane) => {
    document.querySelector(lane)!.scrollIntoView({ block: "center" });
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
  }, LANE);
}

// One test per step, so each stays well inside the time limit: the tab's
// first show (by its tab and by a link, under each trigger alone), a return
// to it, and a plate's filter. A first show happens once per page, so each
// first-show test takes its step in one trigger's run and leaves the other
// run at rest; the pass's own closing check (no animation running, every
// revealed block at full opacity, every mark in place over three frames) is
// that step's check.
for (const [path, trigger] of [
  ["its tab", "os"],
  ["its tab", "switch"],
  ["a link", "os"],
  ["a link", "switch"],
] as const)
  test(`reduced motion by the ${trigger === "os" ? "system query" : "Reduce motion switch"}: the tab's first show by ${path} arrives at once`, async ({
    page,
  }) => {
    await page.route("**/api/**", (route) => route.abort());
    await page.setViewportSize({ width: 1440, height: 1000 });
    // The view itself loads at rest, so the pass sees only what the step does.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?view=live");
    await page
      .locator('main[data-view-ready="live"]')
      .waitFor({ state: "attached" });
    await reducedMotionPass(
      page,
      async (_checkpoint, mode) => {
        // Under the other trigger the pricing tab stays at rest.
        if (mode !== trigger) return;
        if (path === "its tab") {
          // The sections would arrive and the marks sweep; here they are
          // there at once.
          await clickInPage(page, ["#live-availability-tab"]);
        } else {
          // A link to the tab: the page opens on it, at rest (the switch is
          // stored, so it holds across the load).
          await page.goto("/?view=live&liveTab=availability");
          await page
            .locator('main[data-view-ready="live"]')
            .waitFor({ state: "attached" });
        }
        await page.locator(COMPLETE).waitFor({ state: "attached" });
        await settleOnLane(page);
      },
      MARKS_STILL,
    );
  });

test("reduced motion, both triggers: a return to the tab rests at once", async ({
  page,
}) => {
  await openTab(page);
  await reducedMotionPass(
    page,
    async () => {
      // A return to the tab, from another one: the axis is as it was left.
      await clickInPage(page, ["#live-pricing-tab", "#live-availability-tab"]);
      await settleOnLane(page);
    },
    MARKS_STILL,
  );
});

test("reduced motion, both triggers: a plate's filter changes the table at once", async ({
  page,
}) => {
  await openTab(page);
  const plate = `${TAB} .av-mark[aria-label^="Anthropic: 7 entries retired 6 Nov 2024."]`;
  await reducedMotionPass(
    page,
    async () => {
      // A press on the plate (a filter the other trigger's run left is
      // cleared first): the table shows that day's entries and focus moves
      // to the first of them; the axis stays as it was drawn.
      await page.evaluate(async (selector) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const showAll = [
          ...document.querySelectorAll<HTMLButtonElement>(
            "#av-retirement .av-count button",
          ),
        ].find((b) => b.textContent === "Show every row");
        showAll?.click();
        await frame();
        document
          .querySelector(selector)!
          .dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await frame();
      }, plate);
      await expect(shownRows(page)).toHaveCount(7);
      await settleOnLane(page);
    },
    MARKS_STILL,
  );
});

test("still 14 s after the last input: no animation runs and no mark moves", async ({
  page,
}) => {
  const start = Date.now();
  await openTab(page, { reduced: false });
  await page.waitForTimeout(Math.max(0, 14_500 - (Date.now() - start)));
  const frames = await sampleFrames(
    page,
    () => {
      const panel = document.getElementById("live-availability-panel")!;
      return {
        running: panel
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running").length,
        marks: [...panel.querySelectorAll(".av-mark")]
          .slice(0, 60)
          .map((m) => m.getAttribute("transform"))
          .join("|"),
        top: Math.round(
          document.getElementById("av-retirement")!.getBoundingClientRect().top,
        ),
      };
    },
    { every: 250, for: 1000 },
  );
  expect(frames.length).toBeGreaterThanOrEqual(3);
  for (const f of frames) {
    expect(f.value.running).toBe(0);
    expect(f.value).toEqual(frames[0].value);
  }
});

/**
 * The local service, connected: a partition of source states (the strip
 * and its dimension head) and two sources; prices fail, so the page keeps
 * its snapshot.
 */
async function connectService(page: Page) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/", "");
    const body =
      path === "status"
        ? {
            service: "unibench-local-sources/1",
            registryVersion: "fixture",
            counts: {
              total: 529,
              checked: 529,
              changed: 37,
              errors: 492,
              byStatus: {
                pending: 0,
                checking: 0,
                unchanged: 2,
                changed: 35,
                error: 492,
              },
            },
            refresh: { running: false, queued: 0, completed: 0, total: 0 },
            monitor: { enabled: false, intervalSeconds: 900, nextRunAt: null },
            lastEventId: 0,
            events: [],
          }
        : path === "sources"
          ? {
              total: 2,
              sources: [0, 1].map((i) => ({
                id: `fixture-${i}`,
                kind: "pricing",
                name: `Fixture source ${i}`,
                host: "example.com",
                url: `https://example.com/${i}`,
                relatedIds: [],
                state: {
                  status: "unchanged",
                  checkedAt: "2026-09-30T09:00:00Z",
                  lastSuccessAt: "2026-09-30T09:00:00Z",
                },
              })),
            }
          : null;
    if (!body) return route.abort();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}

// The restyled tabs, audited over the whole view (A-U13-11): API pricing as
// every visitor of the deployed site sees it (no local service: Fetch now
// disabled), and the Source ledger with the service connected (the source
// state strip and its dimension head, the commands enabled).
for (const width of [390, 1440])
  for (const [tab, service] of [
    ["pricing", false],
    ["sources", true],
  ] as const)
    test(`audits on the whole view at ${width}px, ${tab === "pricing" ? "API pricing, local service down" : "Source ledger, local service connected"}: chrome on data, the cursor's shapes, weights and type floor`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      if (service) await connectService(page);
      else await page.route("**/api/**", (route) => route.abort());
      await page.goto(`/?view=live&liveTab=${tab}`);
      await page
        .locator('main[data-view-ready="live"]')
        .waitFor({ state: "attached" });
      await expect(page.locator(`#live-${tab}-tab`)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const fetchNow = page.getByRole("button", {
        name: "Fetch now",
        exact: true,
      });
      if (service) {
        await expect(page.getByTestId("live-sources")).toHaveAttribute(
          "data-connected",
          "true",
        );
        await expect(fetchNow).toBeEnabled();
        await expect(
          page.locator(".source-health .ev-head").first(),
        ).toBeVisible();
      } else {
        await expect(fetchNow).toBeDisabled();
        await expect(
          page.locator(".rate-ladder .ev-head").first(),
        ).toBeVisible();
      }
      const root = ".live-workspace";
      expect(await amberScan(page, root, { allow: AMBER_STATES })).toEqual([]);
      expect(await chromeOnDataScan(page, root)).toEqual([]);
      expect(await cursorShape(page, root)).toEqual([]);
      expect(await weightAudit(page, root)).toEqual([]);
      expect(await textFloor(page, root)).toEqual([]);
      // The primary action keeps its cream fill and dark ink, enabled or
      // not, and its label stays legible while it waits for the service.
      const primary = await fetchNow.evaluate((b) => {
        const s = getComputedStyle(b);
        return { bg: s.backgroundColor, color: s.color };
      });
      expect(primary).toEqual({
        bg: "rgb(255, 208, 138)",
        color: "rgb(20, 11, 6)",
      });
      expect(
        (await contrastOf(page, ".live-primary")).min,
      ).toBeGreaterThanOrEqual(4.5);
      // Hidden means hidden: no hidden element in the view is displayed.
      expect(
        await page
          .locator(`${root} [hidden]`)
          .evaluateAll(
            (els) =>
              els.filter((el) => getComputedStyle(el).display !== "none")
                .length,
          ),
      ).toBe(0);
    });

test("when the per-entry record cannot be loaded, nothing it holds is printed as a negative", async ({
  page,
}) => {
  // models.json (how each page was read, names, evidence) fails to load.
  await page.route(/\/data\/availability\/models\.json/, (route) =>
    route.abort(),
  );
  await openTab(page);
  // The deck counts only the entries on another page, and says the rest
  // is unknown; it never counts an unknown read as a search summary.
  await expect(page.locator("#av-unavailable .av-deck")).toContainText([
    "Retired or no longer listed, according to the source in each row.",
    "17 of these 102 entries rest on a page other than the provider's own documentation or announcement; their rows say which.",
    "For 85 entries on the provider's own documentation or announcement, how the page was read is not loaded.",
  ]);
  const deck = await page.locator("#av-unavailable .av-deck").allTextContents();
  expect(deck.join(" ")).not.toMatch(/search summary/);
  // Last supported: unknown for a provider's own page, never "not read".
  const last = await page
    .locator('#av-unavailable tbody td[data-label="Last supported"]')
    .allTextContents();
  expect(
    last.filter((t) => t === "Unknown: how the page was read is not loaded"),
  ).toHaveLength(71);
  expect(last.filter((t) => t === "Not read on a provider page")).toHaveLength(
    17,
  );
  // No date a provider's own page gives is drawn filled or called
  // unverified: such marks are not established, and named so.
  const marks = await axisMarks(page);
  const dated = marks.filter((m) => m.kind !== "not-announced");
  expect(dated.filter((m) => m.fill === "filled")).toHaveLength(0);
  for (const m of dated.filter((m) => m.fill === "unknown")) {
    expect(m.label, m.label).not.toMatch(/^Unverified/);
    expect(m.label, m.label).toMatch(/not loaded/);
  }
  // Its names come from the record too: an entry is named by its API id.
  await expect(
    page.locator(
      `${TAB} .av-mark[data-kind="deprecation"][data-entries="anthropic:claude-3-opus-20240229"]`,
    ),
  ).toHaveAttribute(
    "aria-label",
    "Anthropic: claude-3-opus-20240229, deprecated 30 Jun 2025. Source: platform.claude.com, provider documentation; how it was read is not loaded.",
  );
  await expect(page.locator("#av-retirement")).toContainText(
    "The per-entry record did not load, so how each provider page was read is unknown: those dates are drawn as not established and say so.",
  );
  await expect(page.locator("#av-changes [role=alert]")).toContainText(
    "The change record could not be loaded.",
  );
});

test("at 320px the page never scrolls sideways and every table stacks its rows", async ({
  page,
}) => {
  await openTab(page, { width: 320 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const tables = await page.locator(`${TAB} .av-table`).evaluateAll((ts) =>
    ts.map((t) => {
      const frame = t.closest(".av-table-frame")!;
      const td = t.querySelector("tbody td");
      return {
        display: getComputedStyle(t).display,
        head: getComputedStyle(t.querySelector("thead")!).position,
        label: td ? getComputedStyle(td, "::before").content : null,
        scrolls: frame.scrollWidth > frame.clientWidth + 1,
      };
    }),
  );
  expect(tables).toHaveLength(4);
  for (const t of tables)
    expect(t).toMatchObject({
      display: "block",
      head: "absolute",
      scrolls: false,
    });
  for (const t of tables) expect(t.label).toMatch(/^".+"/);
  // A stacked cell is a grid of its label and its value: each holds one
  // node, which starts right of the label column, so a date never leaves
  // its words and a Why? never drops under the label.
  const misplaced = await page.locator(PANEL).evaluate((panel) => {
    for (const section of panel.querySelectorAll<HTMLElement>(".av-section"))
      section.style.contentVisibility = "visible";
    const out: string[] = [];
    for (const td of panel.querySelectorAll<HTMLElement>(
      ".av-table tbody td",
    )) {
      if ((td.closest("tr") as HTMLElement).hidden) continue;
      const nodes = [...td.childNodes].filter(
        (n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent!.trim()),
      );
      const label = parseFloat(getComputedStyle(td).gridTemplateColumns);
      const valueLeft = td.getBoundingClientRect().left + label;
      const outside = nodes.filter((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        const box = range.getBoundingClientRect();
        return box.width > 0 && box.left < valueLeft;
      });
      if (nodes.length > 1 || outside.length)
        out.push(`${td.dataset.label}: ${td.textContent!.trim().slice(0, 60)}`);
    }
    return out;
  });
  expect(misplaced).toEqual([]);
  // The axis scrolls sideways inside its own named frame.
  const axis = await page.locator(`${TAB} .av-axis-frame`).evaluate((el) => ({
    scrolls: el.scrollWidth > el.clientWidth,
    tabIndex: el.getAttribute("tabindex"),
    role: el.getAttribute("role"),
    label: el.getAttribute("aria-label"),
  }));
  expect(axis).toEqual({
    scrolls: true,
    tabIndex: "0",
    role: "region",
    label: "Retirement dates by provider (scrolls sideways)",
  });
});
