import { readFileSync, statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import rawLedger from "../data/releases/ledger.json";
import rawIndex from "../data/releases/ledger-index.json";
import rawGaps from "../data/releases/survey-gaps.json";
import {
  decodeLedger,
  decodeLedgerIndex,
  releaseRows,
  releasesCsv,
  type Ledger,
} from "../src/lib/releases";
import type { AvailabilityRow } from "../src/lib/availability";
import * as model from "../src/components/launches/ledgerModel";
import {
  BEACONS_DRAWN,
  DEFAULT_COMPARE,
  DEFAULT_TOGGLES,
  apiTally,
  cadenceRows,
  cardCaption,
  compare,
  dataEndOf,
  dataStartOf,
  deckFacts,
  deckWords,
  exportWords,
  introFacts,
  introWords,
  laneOrder,
  periodSpans,
  periodTable,
  placedMarks,
  rowWord,
  rowsAgree,
  scopeLines,
  statusLine,
  surveyStateOf,
  tableRows,
  unitWord,
  type SurveyGaps,
  type Toggles,
} from "../src/components/launches/ledgerModel";
import { ApiStatus } from "../src/components/launches/ApiStatus";
import { layoutTimeline } from "../src/components/launches/layout";
import { BEACONS_MAX } from "../src/cosmic/field/starfield";

// Model releases (SPEC §3.3): survey state comes only from the hand-curated
// survey-gaps.json, never from the ledger's uniform window; a provider is
// compared only where it was fully surveyed; counts carry their unit word;
// the API status join says "No availability entry" or "Not checked", never
// "Available", when the data has no status.

const ledger = decodeLedger(rawLedger as unknown as Ledger);
const gaps = rawGaps as unknown as SurveyGaps;
const coverage = JSON.parse(
  readFileSync("data/history/coverage.json", "utf8"),
) as { providers: Record<string, { gaps: string[] }> };
const lanes = laneOrder(ledger);
const start = dataStartOf(ledger);
const end = dataEndOf(ledger);
const marks = placedMarks(ledger, DEFAULT_TOGGLES);
const ALL: Toggles = { ...DEFAULT_TOGGLES, previews: true, snapshots: true };
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

describe("survey-gaps.json", () => {
  it("stays under 10 kB", () => {
    expect(statSync("data/releases/survey-gaps.json").size).toBeLessThanOrEqual(
      10_000,
    );
  });

  it("gives every provider of the ledger a decision", () => {
    const providers = new Set(ledger.models.map((m) => m.provider));
    for (const provider of [...providers, ...Object.keys(ledger.coverage)])
      expect(["gaps", "none-stated"], provider).toContain(
        gaps.providers[provider]?.decision,
      );
  });

  it("quotes every gap, scope and search note verbatim from the provider's own notes", () => {
    for (const [provider, entry] of Object.entries(gaps.providers)) {
      const notes = coverage.providers[provider].gaps.join("\n");
      for (const gap of entry.gaps) {
        expect(gap.quote.length, gap.quote).toBeLessThanOrEqual(160);
        expect(notes, `${provider}: ${gap.quote}`).toContain(gap.quote);
        expect(gap.from <= gap.through, gap.quote).toBe(true);
        expect(["not-surveyed", "partly-surveyed"]).toContain(gap.kind);
      }
      for (const quote of [entry.scope, entry.noSearch].filter(Boolean))
        expect(notes, `${provider}: ${quote}`).toContain(quote);
      if (entry.decision === "gaps")
        expect(entry.gaps.length, provider).toBeGreaterThan(0);
      else expect(entry.gaps, provider).toEqual([]);
    }
  });

  it("finds every release a none-stated provider's notes name in the ledger, by name", () => {
    const noneStated = Object.entries(gaps.providers).filter(
      ([, entry]) => entry.decision === "none-stated",
    );
    expect(noneStated.map(([p]) => p).sort()).toEqual(["Anthropic", "Meta"]);
    for (const [provider, entry] of noneStated) {
      const notes = coverage.providers[provider].gaps.join("\n");
      expect(entry.named?.length, provider).toBeGreaterThan(0);
      for (const named of entry.named ?? []) {
        expect(notes, named.quote).toContain(named.quote);
        for (const name of named.names ?? [named.quote]) {
          const found = ledger.models.filter(
            (m) =>
              m.provider === provider &&
              [m.name, m.id.slice(m.id.lastIndexOf(":") + 1), ...m.apiIds].some(
                (hay) => `-${fold(hay)}-`.includes(`-${fold(name)}-`),
              ),
          );
          expect(found.length, `${provider}: ${name}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("names the minimum gaps the batch notes state (SPEC §3.3)", () => {
    const has = (
      provider: string,
      from: string,
      through: string,
      kind: string,
    ) =>
      gaps.providers[provider].gaps.some(
        (g) => g.from === from && g.through === through && g.kind === kind,
      );
    expect(has("DeepSeek", "2023-01-01", "2024-07-24", "not-surveyed")).toBe(
      true,
    );
    for (const p of ["DeepSeek", "Moonshot AI", "Mistral AI", "MiniMax"])
      expect(has(p, "2026-09-13", "2026-10-21", "not-surveyed"), p).toBe(true);
    expect(
      has("Moonshot AI", "2023-01-01", "2023-12-31", "partly-surveyed"),
    ).toBe(true);
    expect(
      has("Mistral AI", "2023-12-01", "2023-12-31", "partly-surveyed"),
    ).toBe(true);
    expect(
      has("Mistral AI", "2026-08-01", "2026-08-31", "partly-surveyed"),
    ).toBe(true);
    expect(has("MiniMax", "2023-01-01", "2026-01-26", "partly-surveyed")).toBe(
      true,
    );
    for (const p of ["NVIDIA", "Tencent", "Xiaomi", "Thinking Machines Lab"]) {
      expect(has(p, "2023-01-01", "2026-05-31", "not-surveyed"), p).toBe(true);
      expect(has(p, "2026-06-01", "2026-09-20", "partly-surveyed"), p).toBe(
        true,
      );
      expect(has(p, "2026-09-21", "2026-10-21", "not-surveyed"), p).toBe(true);
    }
    expect(has("Alibaba", "2023-01-01", "2026-05-14", "partly-surveyed")).toBe(
      true,
    );
    expect(has("Z.ai", "2023-01-01", "2026-10-21", "partly-surveyed")).toBe(
      true,
    );
    expect(has("SpaceXAI", "2025-08-01", "2025-08-31", "partly-surveyed")).toBe(
      true,
    );
    expect(has("Google", "2024-12-01", "2024-12-31", "partly-surveyed")).toBe(
      true,
    );
    expect(gaps.providers.Google.scope).toBe(
      "Imagen, Veo, Lyria, Gemini Embedding, TTS and Live/audio-native models are out of scope for this LLM batch",
    );
    expect(gaps.providers.Alibaba.scope).toContain(
      "out of this batch's Qwen/GLM scope",
    );
    expect(gaps.providers["Z.ai"].scope).toBe(gaps.providers.Alibaba.scope);
  });

  it("records the ten batches that ran without web search", () => {
    const noSearch = Object.entries(gaps.providers)
      .filter(([, e]) => e.noSearch)
      .map(([p]) => p)
      .sort();
    expect(noSearch).toEqual([
      "Alibaba",
      "DeepSeek",
      "MiniMax",
      "Mistral AI",
      "Moonshot AI",
      "NVIDIA",
      "Tencent",
      "Thinking Machines Lab",
      "Xiaomi",
      "Z.ai",
    ]);
  });
});

describe("survey state per provider and period", () => {
  it("reads the gaps file, never the ledger's uniform window", () => {
    // The ledger says every provider was surveyed 2023-01-01..2026-10-21.
    for (const c of Object.values(ledger.coverage)) {
      expect(c.surveyedFrom).toBe("2023-01-01");
      expect(c.surveyedThrough).toBe("2026-10-21");
    }
    expect(
      surveyStateOf(gaps, "DeepSeek", "2024-01-01", "2024-03-31").state,
    ).toBe("not-surveyed");
    expect(
      surveyStateOf(gaps, "DeepSeek", "2024-07-01", "2024-09-30").state,
    ).toBe("partly-surveyed");
    expect(
      surveyStateOf(gaps, "DeepSeek", "2025-01-01", "2025-03-31").state,
    ).toBe("surveyed");
    expect(
      surveyStateOf(gaps, "NVIDIA", "2025-07-01", "2025-09-30").state,
    ).toBe("not-surveyed");
    // Adjacent not-surveyed gaps cover a span between them only when they touch.
    expect(
      surveyStateOf(gaps, "NVIDIA", "2026-04-01", "2026-06-30").state,
    ).toBe("partly-surveyed");
    expect(
      surveyStateOf(gaps, "Anthropic", "2023-01-01", "2026-10-21").state,
    ).toBe("surveyed");
    expect(surveyStateOf(gaps, "Z.ai", "2025-07-01", "2025-09-30").state).toBe(
      "partly-surveyed",
    );
  });

  it("never calls a provider the file does not know surveyed", () => {
    const over = surveyStateOf(
      gaps,
      "A provider not in the file",
      "2025-01-01",
      "2025-01-31",
    );
    expect(over.state).toBe("partly-surveyed");
    expect(over.undecided).toBe(true);
  });

  it("takes the window's start from the data, even when the coverage names none", () => {
    expect(start).toBe("2023-01-01");
    // No surveyedFrom anywhere: the earliest dated event, a month date at
    // its first day; never a fixed year.
    const bare: Ledger = {
      ...ledger,
      coverage: Object.fromEntries(
        Object.entries(ledger.coverage).map(([p, c]) => [
          p,
          { ...c, surveyedFrom: null },
        ]),
      ),
      models: [
        {
          ...ledger.models[0],
          events: [{ ...ledger.models[0].events[0], date: "2024-05" }],
        },
        {
          ...ledger.models[1],
          events: [{ ...ledger.models[1].events[0], date: "2024-06-02" }],
        },
      ],
    };
    expect(dataStartOf(bare)).toBe("2024-05-01");
  });

  it("detects the partial period from the ledger's surveyedThrough", () => {
    expect(end).toBe("2026-10-21");
    expect(start).toBe("2023-01-01");
    const quarters = periodSpans("quarter", start, end);
    expect(quarters).toHaveLength(16);
    expect(
      quarters.filter((s) => s.partial).map((s) => [s.label, s.through]),
    ).toEqual([["Q4 2026", "through 21 Oct"]]);
    const shifted = periodSpans("quarter", start, "2026-12-31");
    expect(shifted.some((s) => s.partial)).toBe(false);
    expect(periodSpans("year", start, end).at(-1)).toMatchObject({
      key: "2026",
      partial: true,
    });
    expect(periodSpans("month", start, end).at(-1)).toMatchObject({
      key: "2026-10",
      partial: true,
      through: "through 21 Oct",
    });
  });
});

describe("counts", () => {
  it("equals ledger-index.json counts in the default unit", () => {
    const index = decodeLedgerIndex(rawIndex as never);
    expect(index.counts).toEqual({
      confirmed: 308,
      unverified: 22,
      rejected: 10,
      unplaced: 28,
      undated: 47,
    });
    const facts = deckFacts(ledger, gaps);
    expect([
      facts.confirmed,
      facts.unverified,
      facts.rejected,
      facts.unplaced,
      facts.undated,
    ]).toEqual([
      index.counts.confirmed,
      index.counts.unverified,
      index.counts.rejected,
      index.counts.unplaced,
      index.counts.undated,
    ]);
    expect(facts.total).toBe(415);
    expect(marks).toHaveLength(308);
  });

  it("counts confirmed placements per year and quarter (Q4 2026 partial)", () => {
    const years = periodTable(marks, lanes, gaps, "year", start, end);
    expect(
      years.spans.map((s, i) => [s.key, years.totals[i].confirmed]),
    ).toEqual([
      ["2023", 25],
      ["2024", 52],
      ["2025", 106],
      ["2026", 125],
    ]);
    const quarters = periodTable(marks, lanes, gaps, "quarter", start, end);
    const q = (key: string) =>
      quarters.totals[quarters.spans.findIndex((s) => s.key === key)];
    expect(q("2025-Q3").confirmed).toBe(32);
    expect(q("2026-Q3").confirmed).toBe(65);
    expect(q("2026-Q4").confirmed).toBe(5);
  });

  it("never counts a provider in a gap without saying so", () => {
    const quarters = periodTable(marks, lanes, gaps, "quarter", start, end);
    quarters.spans.forEach((span, i) => {
      const total = quarters.totals[i];
      for (const provider of lanes) {
        const cell = quarters.cells.get(provider)![i];
        const over = surveyStateOf(gaps, provider, span.start, span.end);
        if (over.state === "surveyed") expect(cell.state).toBe("surveyed");
        else {
          // Not or partly surveyed: the cell says so and the total names it.
          expect(cell.state).not.toBe("surveyed");
          expect(
            [...total.notSurveyed, ...total.partlySurveyed],
            `${provider} ${span.label}`,
          ).toContain(provider);
        }
        // A cell that reads "not surveyed" holds no placement (its words would hide a count).
        if (cell.state === "not-surveyed")
          expect(cell.confirmed + cell.unverified).toBe(0);
      }
      // Z.ai is partly surveyed over the whole window: no quarter is complete for all 15.
      expect(
        total.notSurveyed.length + total.partlySurveyed.length,
      ).toBeGreaterThan(0);
    });
    // The deck says so, counted from the gaps file, and says otherwise when
    // the gaps change.
    expect(model.fullySurveyedWords(quarters)).toBe(
      "No quarter is fully surveyed for all 15 providers.",
    );
    const none: SurveyGaps = structuredClone(gaps);
    for (const entry of Object.values(none.providers)) entry.gaps = [];
    expect(
      model.fullySurveyedWords(
        periodTable(marks, lanes, none, "quarter", start, end),
      ),
    ).toBe(
      "15 of 15 complete quarters are fully surveyed for all 15 providers.",
    );
  });

  it("changes its words when a gap in a fixture changes", () => {
    const fixture: SurveyGaps = structuredClone(gaps);
    const before = compare(
      marks,
      lanes,
      fixture,
      DEFAULT_COMPARE,
      start,
      end,
      DEFAULT_TOGGLES,
    );
    expect(before.compared.map((r) => r.provider)).toContain("Anthropic");
    fixture.providers.Anthropic = {
      decision: "gaps",
      gaps: [
        {
          from: "2025-08-01",
          through: "2025-08-31",
          kind: "partly-surveyed",
          quote: "fixture",
        },
      ],
    };
    const after = compare(
      marks,
      lanes,
      fixture,
      DEFAULT_COMPARE,
      start,
      end,
      DEFAULT_TOGGLES,
    );
    expect(after.compared.map((r) => r.provider)).not.toContain("Anthropic");
    expect(after.totalWords).toContain(
      "Anthropic (partly surveyed in Q3 2025)",
    );
    expect(after.totalWords).toMatch(
      /^Total, 3 providers: 28 vs 14 models, \+14 vs Q3 2025/,
    );
    const grid = periodTable(marks, lanes, fixture, "quarter", start, end);
    const i = grid.spans.findIndex((s) => s.key === "2025-Q3");
    expect(grid.cells.get("Anthropic")![i].state).toBe("partly-surveyed");
    expect(grid.totals[i].partlySurveyed).toContain("Anthropic");
  });
});

describe("same period, compared", () => {
  const result = compare(
    marks,
    lanes,
    gaps,
    DEFAULT_COMPARE,
    start,
    end,
    DEFAULT_TOGGLES,
  );

  it("compares Q3 2026 with Q3 2025 over the fully surveyed providers only", () => {
    expect([result.currentLabel, result.previousLabel]).toEqual([
      "Q3 2026",
      "Q3 2025",
    ]);
    expect(
      result.compared.map((r) => [
        r.provider,
        r.current.count,
        r.previous.count,
        r.words,
      ]),
    ).toEqual([
      ["Meta", 7, 0, "+7 vs Q3 2025"],
      ["OpenAI", 12, 8, "+4 vs Q3 2025"],
      ["Anthropic", 5, 2, "+3 vs Q3 2025"],
      ["Google", 9, 6, "+3 vs Q3 2025"],
    ]);
    expect(result.totalWords).toMatch(
      /^Total, 4 providers: 33 vs 16 models, \+17 vs Q3 2025 · left out: Alibaba \(partly surveyed in Q3 2025\), /,
    );
    // No compared row overlaps a gap span; every left-out provider is named.
    for (const row of result.compared)
      for (const side of [row.current, row.previous])
        expect(
          surveyStateOf(gaps, row.provider, side.start, side.end).state,
        ).toBe("surveyed");
    for (const row of result.leftOut)
      expect(result.totalWords).toContain(`${row.provider} (`);
    expect(result.leftOut).toHaveLength(11);
    expect(result.leftOut.find((r) => r.provider === "NVIDIA")!.words).toBe(
      "Not surveyed in Q3 2025; partly surveyed in Q3 2026",
    );
  });

  it("never compares the partial current period", () => {
    expect(result.partialWords).toBe(
      "Q4 2026 (through 21 Oct): 5 models — incomplete, not compared",
    );
    expect(result.choices.map((c) => c.key)).not.toContain("2026-Q4");
    expect(result.choices[0].key).toBe("2026-Q3");
    const picked = compare(
      marks,
      lanes,
      gaps,
      { ...DEFAULT_COMPARE, current: "2026-Q4" },
      start,
      end,
      DEFAULT_TOGGLES,
    );
    expect(picked.currentLabel).toBe("Q3 2026");
  });

  it("offers equal spans in whole months only", () => {
    const year = compare(
      marks,
      lanes,
      gaps,
      { ...DEFAULT_COMPARE, period: "year", completeOnly: false },
      start,
      end,
      DEFAULT_TOGGLES,
    );
    expect([year.currentLabel, year.previousLabel]).toEqual([
      "Jan-Sep 2026",
      "Jan-Sep 2025",
    ]);
    for (const row of year.rows) {
      expect(row.current.start).toBe("2026-01-01");
      expect(row.current.end).toBe("2026-09-30");
      expect(row.previous.end).toBe("2025-09-30");
    }
    const quarter = compare(
      marks,
      lanes,
      gaps,
      { ...DEFAULT_COMPARE, completeOnly: false },
      start,
      end,
      DEFAULT_TOGGLES,
    );
    expect(quarter.ok).toBe(false);
    expect(quarter.reason).toBe(
      "Q4 2026 has no complete month yet: the data ends 21 Oct 2026.",
    );
  });

  it("speaks in the unit counted", () => {
    const ann: Toggles = { ...DEFAULT_TOGGLES, unit: "announcements" };
    const a = compare(
      placedMarks(ledger, ann),
      lanes,
      gaps,
      DEFAULT_COMPARE,
      start,
      end,
      ann,
    );
    expect(a.totalWords).toMatch(
      /^Total, 4 providers: \d+ vs \d+ announcements, /,
    );
  });
});

describe("unit words", () => {
  it("follows the toggles: models, announcements, entries; never models for 502", () => {
    expect(unitWord(DEFAULT_TOGGLES, 308)).toBe("models");
    expect(unitWord({ ...DEFAULT_TOGGLES, unit: "announcements" }, 244)).toBe(
      "announcements",
    );
    expect(
      placedMarks(ledger, { ...DEFAULT_TOGGLES, unit: "announcements" }),
    ).toHaveLength(244);
    expect(unitWord({ ...DEFAULT_TOGGLES, previews: true }, 2)).toBe("entries");
    expect(unitWord({ ...DEFAULT_TOGGLES, snapshots: true }, 2)).toBe(
      "entries",
    );
    expect(rowWord(ALL, 502)).toBe("entries");
    expect(rowWord(DEFAULT_TOGGLES, 415)).toBe("models");
    expect(rowWord(DEFAULT_TOGGLES, 1)).toBe("model");
    expect(tableRows(ledger, ALL)).toHaveLength(502);
    expect(exportWords(415, DEFAULT_TOGGLES)).toBe(
      "Exported 415 models as CSV",
    );
    expect(exportWords(502, ALL)).toBe("Exported 502 entries as CSV");
  });

  it("keeps a member with an unverified date out of a confirmed announcement until unverified dates are included", () => {
    // R-15: the announcements' members are the placed rows of the table
    // under the same toggles, 308 confirmed, 330 with unverified dates.
    const ids = (toggles: Toggles) =>
      placedMarks(ledger, toggles).flatMap((mark) => mark.ids);
    const ann: Toggles = { ...DEFAULT_TOGGLES, unit: "announcements" };
    const confirmed = ids(ann);
    expect(confirmed).toHaveLength(308);
    expect(new Set(confirmed)).toEqual(new Set(ids(DEFAULT_TOGGLES)));
    const withUnverified = ids({ ...ann, unverified: true });
    expect(withUnverified).toHaveLength(330);
    expect(new Set(withUnverified)).toEqual(
      new Set(ids({ ...DEFAULT_TOGGLES, unverified: true })),
    );
    // The one unverified member of a confirmed announcement says so by name.
    const mixed = placedMarks(ledger, { ...ann, unverified: true }).filter(
      (mark) =>
        mark.check === "confirmed" &&
        mark.names.some((name) => name.endsWith(" (unverified)")),
    );
    expect(mixed.map((mark) => mark.provider)).toEqual(["Alibaba"]);
    expect(mixed[0].ids).toContain("ledger:alibaba:qwen-plus-character");
  });
});

describe("the API status join", () => {
  it("counts statuses, not-checked rows and missing entries as the data has them", () => {
    const tally = (t: Toggles) =>
      apiTally(tableRows(ledger, t).map((r) => r.api));
    expect(tally(DEFAULT_TOGGLES)).toMatchObject({
      withStatus: 109,
      retired: 48,
      deprecated: 40,
      available: 21,
      notChecked: 55,
      none: 251,
    });
    expect(tally(ALL)).toMatchObject({
      withStatus: 146,
      retired: 76,
      deprecated: 46,
      available: 24,
      notChecked: 66,
      none: 290,
    });
  });

  it("prints a status for every row: Not checked for unknown, No availability entry without a row", () => {
    for (const row of tableRows(ledger, ALL)) {
      const html = renderToStaticMarkup(
        createElement(ApiStatus, { join: row.api, today: "2026-10-28" }),
      );
      expect(html.length, row.id).toBeGreaterThan(0);
      if (row.api.kind === "none") {
        expect(html, row.id).toContain("No availability entry");
        expect(html).not.toContain("Available");
      } else if (row.api.rows[0].status === "unknown")
        expect(html, row.id).toContain("Not checked");
      else expect(html).not.toContain("No availability entry");
      expect(html).not.toContain("Last supported");
      expect(html).not.toMatch(
        /\b(now|currently|still|no longer served|awaiting)\b/i,
      );
    }
  });

  it("prints one tag per API id when the rows disagree, and one when they agree", () => {
    const base = tableRows(ledger, DEFAULT_TOGGLES).find(
      (row) => row.api.kind === "rows" && row.api.rows[0].status === "retired",
    )!;
    const retired = (base.api as { rows: AvailabilityRow[] }).rows[0];
    const available: AvailabilityRow = {
      ...retired,
      key: "fixture:other-id",
      apiIds: ["other-id"],
      status: "available",
      retirementDate: null,
      retirementDateKind: "none",
    };
    expect(rowsAgree([retired, retired])).toBe(true);
    expect(rowsAgree([retired, available])).toBe(false);
    const split = renderToStaticMarkup(
      createElement(ApiStatus, {
        join: { kind: "rows", rows: [retired, available], agree: false },
        today: "2026-10-28",
      }),
    );
    expect(split.match(/class="cs-availability"/g)).toHaveLength(2);
    expect(split).toContain(`<code>${retired.apiIds[0]}</code>`);
    expect(split).toContain("<code>other-id</code>");
    const one = renderToStaticMarkup(
      createElement(ApiStatus, {
        join: {
          kind: "rows",
          rows: [retired, { ...retired, key: "fixture:twin" }],
          agree: true,
        },
        today: "2026-10-28",
      }),
    );
    expect(one.match(/class="cs-availability"/g)).toHaveLength(1);
    // A plain available row still prints its status (dense mode would print nothing).
    const plain = renderToStaticMarkup(
      createElement(ApiStatus, {
        join: { kind: "rows", rows: [available], agree: true },
        today: "2026-10-28",
      }),
    );
    expect(plain).toContain("Available");
  });
});

describe("the table", () => {
  it("preserves 56 secondary-only ledger placements and qualifies the one with a later citation review", () => {
    const rows = tableRows(ledger, DEFAULT_TOGGLES);
    const secondary = rows.filter((row) => row.secondaryOnly);
    expect(secondary).toHaveLength(56);
    const unchanged = secondary.filter((row) => !row.citation);
    expect(unchanged).toHaveLength(55);
    for (const row of unchanged) {
      expect(row.check).toBe("confirmed");
      expect(row.checkText).toContain("confirmed from secondary sources only");
    }
    expect(marks.filter((m) => m.secondaryOnly)).toHaveLength(56);
  });

  it("reads each link's host as the URL parser would", () => {
    const urls = new Set(
      ledger.models.flatMap((m) =>
        m.events.flatMap((event) => event.sources.map((s) => s.url)),
      ),
    );
    expect(urls.size).toBeGreaterThan(200);
    for (const url of urls) {
      let parsed: string | null = null;
      try {
        parsed = new URL(url).host.replace(/^www\./, "");
      } catch {
        parsed = null;
      }
      expect(model.hostOf(url), url).toBe(parsed);
    }
    expect(model.hostOf(null)).toBeNull();
    expect(model.hostOf("not a link")).toBeNull();
  });

  it("never gives an untyped first source a type", () => {
    const untyped = marks
      .filter((m) => m.sourceType === null)
      .map((m) => m.names[0])
      .sort();
    expect(untyped).toEqual(
      ["Grok 4.5", "code-bison", "code-gecko", "codechat-bison"].sort(),
    );
    expect(model.typeWords(null)).toBe("source type not recorded");
  });

  it("states the Model card links for the rows shown", () => {
    const rows = tableRows(ledger, DEFAULT_TOGGLES);
    expect(rows.filter((r) => r.modelCard)).toHaveLength(59);
    expect(cardCaption(rows, DEFAULT_TOGGLES)).toBe(
      "A linked name opens its model card; 356 of 415 models have none.",
    );
    const all = tableRows(ledger, ALL);
    expect(all.filter((r) => r.modelCard)).toHaveLength(68);
    expect(cardCaption(all, ALL)).toBe(
      "A linked name opens its model card; 434 of 502 entries have none.",
    );
  });

  it("exports the rows the table holds, 10 columns, formula cells guarded", () => {
    const csv = releasesCsv(
      releaseRows(ledger, model.countOptions(DEFAULT_TOGGLES)),
    );
    const lines = csv.trimEnd().split("\n");
    expect(lines).toHaveLength(416);
    expect(lines[0].split(",")).toHaveLength(10);
    expect(
      releasesCsv(releaseRows(ledger, model.countOptions(ALL)))
        .trimEnd()
        .split("\n"),
    ).toHaveLength(503);
  });

  it("orders lanes by first confirmed placement, Xiaomi last", () => {
    expect(lanes).toEqual([
      "OpenAI",
      "Anthropic",
      "Google",
      "Meta",
      "Mistral AI",
      "SpaceXAI",
      "DeepSeek",
      "Moonshot AI",
      "MiniMax",
      "Z.ai",
      "Alibaba",
      "NVIDIA",
      "Tencent",
      "Thinking Machines Lab",
      "Xiaomi",
    ]);
  });
});

describe("gaps between releases", () => {
  it("marks a gap whose span crosses a survey gap, and draws no average", () => {
    const rows = cadenceRows(ledger, gaps, DEFAULT_TOGGLES, lanes);
    const google = rows.find((r) => r.provider === "Google")!;
    const across = google.marks.filter((m) => m.spansGap);
    expect(across.length).toBeGreaterThan(0);
    for (const m of across) {
      expect(m.words).toMatch(/; spans a survey gap$/);
      expect(
        surveyStateOf(gaps, "Google", m.from.date, m.to.date).state,
      ).not.toBe("surveyed");
    }
    expect(
      rows
        .find((r) => r.provider === "Anthropic")!
        .marks.every((m) => !m.spansGap),
    ).toBe(true);
    expect(rows.find((r) => r.provider === "Z.ai")!.note).toBe(
      "Fewer than two confirmed releases dated to the day",
    );
  });

  it("counts the gaps for the frame line exactly as it builds them", () => {
    for (const toggles of [DEFAULT_TOGGLES, ALL]) {
      const built = cadenceRows(ledger, gaps, toggles, lanes).reduce(
        (n, row) => n + row.marks.length,
        0,
      );
      expect(model.gapCount(ledger, toggles)).toBe(built);
    }
    expect(model.gapCount(ledger, DEFAULT_TOGGLES)).toBe(276);
  });
});

describe("words", () => {
  it("names the build and import dates as what they are", () => {
    expect(statusLine(ledger)).toBe(
      "Ledger built 22 Oct 2026 from sourced history imported 21 Oct 2026 — build and import dates, not check dates.",
    );
  });

  it("writes the intro band from the gaps file (n = 10 at HEAD)", () => {
    const facts = introFacts(ledger, gaps, marks, lanes);
    expect(facts.marks).toHaveLength(10);
    expect(facts.secondaryOnly).toBe(4);
    expect(introWords(facts, ledger)).toEqual([
      "10 models placed between 22 Sep and 21 Oct 2026, the 30 days up to the import date: Anthropic 3, OpenAI 3, Google 2, Meta 2.",
      "They are counted over the 6 providers surveyed through that window: Alibaba, Anthropic, Google, Meta, OpenAI and SpaceXAI.",
      "DeepSeek, MiniMax, Mistral AI and Moonshot AI were not surveyed after 12 Sep 2026; NVIDIA, Tencent, Thinking Machines Lab and Xiaomi were not surveyed after 20 Sep 2026; Z.ai was only partly surveyed.",
      "4 of the 10 rest only on secondary pages.",
    ]);
  });

  it("writes the deck from data", () => {
    expect(deckWords(deckFacts(ledger, gaps), ledger)).toEqual([
      "22 more have a date from one source only (unverified); they appear only when you include them, and stay apart.",
      "56 of the 308 rest only on secondary pages.",
      "Not on the timeline: 10 where sources disagree, 28 with no release date (only a paper, preview or other date), 47 with no date found.",
      "Survey window 1 Jan 2023 to 21 Oct 2026 (the import date); nothing earlier was surveyed.",
      "For 8 providers nothing after 12 Sep or 20 Sep 2026 was surveyed, and 10 providers' batches ran without web search; the timeline and the grid mark each provider's gaps.",
      "13 model configurations are folded into 5 models and never counted.",
      "502 entries include 51 previews, 18 snapshots and 18 variants, counted only when you include them.",
      "Not done yet: the 10 batches that ran without web search have not been run again, so their gaps stay marked.",
    ]);
    expect(scopeLines(gaps).map((s) => s.providers)).toEqual([
      ["Alibaba", "Z.ai"],
      ["Google"],
    ]);
  });

  it("keeps the beacon cap in step with the field's", () => {
    expect(BEACONS_DRAWN).toBe(BEACONS_MAX);
  });

  it("exports no name that would be a share or an average", () => {
    const banned = /mean|median|average|avg|percent|share|ratio/i;
    expect(Object.keys(model).filter((name) => banned.test(name))).toEqual([]);
  });
});

/** Secondary-only marks drawn with their own halo (not inside a plate). */
const halo56 = (layout: ReturnType<typeof layoutTimeline>) =>
  layout.lanes.flatMap((lane) => lane.marks).filter((m) => m.secondaryOnly)
    .length;

describe("the timeline layout", () => {
  const layout = layoutTimeline(marks, lanes, gaps, {
    start,
    end,
    dataEnd: end,
    width: 900,
  });

  it("places every placed model once, as a mark or inside a plate", () => {
    const ids = [
      ...layout.lanes.flatMap((lane) => lane.marks.flatMap((m) => m.ids)),
      ...layout.lanes.flatMap((lane) =>
        lane.plates.flatMap((p) => p.members.flatMap((m) => m.ids)),
      ),
    ];
    expect(ids.sort()).toEqual(marks.flatMap((m) => m.ids).sort());
    expect(layout.count).toBe(308);
  });

  it("draws month-only placements as bars and never two marks of one lane over each other", () => {
    const bars = layout.lanes
      .flatMap((lane) => lane.marks)
      .filter((m) => m.precision === "month");
    expect(bars).toHaveLength(19);
    for (const bar of bars) expect(bar.dataMark).toMatch(/month$/);
    for (const lane of layout.lanes) {
      const boxes = [
        ...lane.marks.map((m) => m.box),
        ...lane.plates.map((p) => p.box),
      ];
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const apart =
            a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y;
          expect(apart, `${lane.provider} ${i} ${j}`).toBe(true);
        }
    }
  });

  it("stacks in at most four tiers, then plates", () => {
    for (const lane of layout.lanes) {
      for (const mark of lane.marks) expect(mark.tier).toBeLessThan(4);
      for (const plate of lane.plates)
        expect(plate.members.length).toBeGreaterThan(0);
    }
    const halo = layout.lanes
      .flatMap((l) => l.marks)
      .filter((m) => m.secondaryOnly);
    for (const m of halo)
      expect(m.dataMark.startsWith("confirmed-secondary-")).toBe(true);
  });

  it("gives a plate's secondary-only members the words their halo would have drawn", () => {
    const plates = layout.lanes.flatMap((lane) => lane.plates);
    const members = plates.flatMap((plate) =>
      plate.members.map((member) => ({ plate, member })),
    );
    const secondary = members.filter(({ member }) => member.secondaryOnly);
    // Every one of the 56 is drawn with its halo or named so in a plate.
    expect(halo56(layout) + secondary.length, "halos plus plate members").toBe(
      56,
    );
    for (const { plate, member } of members)
      expect(
        model
          .plateWords(plate.members, plate.provider, DEFAULT_TOGGLES)
          .includes(
            `${member.names.join(", ")} (${model.markDateWords(member)}${
              member.secondaryOnly
                ? ", confirmed from secondary sources only"
                : ""
            })`,
          ),
        member.names[0],
      ).toBe(true);
  });

  it("hatches not-surveyed spans and under-rules partly surveyed ones", () => {
    const deepseek = layout.lanes.find((l) => l.provider === "DeepSeek")!;
    expect(deepseek.spans.map((s) => s.kind)).toEqual([
      "not-surveyed",
      "partly-surveyed",
      "not-surveyed",
    ]);
    expect(layout.lanes.find((l) => l.provider === "Anthropic")!.spans).toEqual(
      [],
    );
  });
});

describe("later reviews of two archived release citations", () => {
  const allRows = tableRows(ledger, ALL);
  const weights = allRows.find((row) => row.id === "ledger:minimax:music-3.0")!;
  const voice = allRows.find(
    (row) => row.id === "ledger:spacexai:grok-voice-transcribe-2.0",
  )!;

  it("distinguishes the weight announcement from earlier hosted API access", () => {
    expect(weights.date).toBe("2026-08-13");
    expect(weights.checkText).toMatch(/open-weight release to 13 Aug 2026/i);
    expect(weights.checkText).toMatch(/hosted API debut to 16 Jul 2026/i);
  });

  it("retains the recorded 18th and names both sources of the disagreement", () => {
    expect(voice.date).toBe("2026-09-18");
    expect(voice.checkText).toMatch(/dates differ/i);
    expect(voice.checkText).toMatch(/xAI release notes.*17 Sep 2026/i);
    expect(voice.checkText).toMatch(/community.*18 Sep 2026/i);
    expect(voice.checkText).not.toMatch(/confirmed/i);
    for (const row of [voice, weights]) {
      const mark = marks.find((entry) => entry.ids.includes(row.id))!;
      expect(model.markLabel(mark)).toContain(row.checkText);
    }
  });

  it("keeps both archived links and the evidence already recorded in UniBench", () => {
    const history = JSON.parse(
      readFileSync("data/history/releases.json", "utf8"),
    ) as {
      releases: {
        ref: string;
        sourceUrl: string;
        verification: { url: string };
        extra?: { altSources?: string[] };
      }[];
    };
    for (const row of [weights, voice]) {
      const review = row.citation!;
      const original = history.releases.find(
        (r) => r.ref === review.historyRef,
      )!;
      expect(row.sources).toContain(original.sourceUrl);
      expect(review.originalUrl).toBe(original.sourceUrl);
      const links = review.links.map((entry) => entry.url);
      if (row === weights) expect(links).toEqual([original.verification.url]);
      else {
        expect(links).toContain(original.extra!.altSources![0]);
        expect(links).toContain(
          "https://docs.x.ai/developers/release-notes#grok-voice-transcribe-20",
        );
        expect(readFileSync("data/history/lifecycle.json", "utf8")).toContain(
          "https://docs.x.ai/developers/release-notes",
        );
      }
    }
  });

  it("qualifies the export of exactly two rows while retaining all ten columns and the archived chronology", () => {
    const source = releaseRows(ledger, model.countOptions(ALL));
    const projected = source.map(model.releaseExportRow);
    const changed = source.filter((row, index) => row !== projected[index]);
    expect(changed.map((row) => row.id).sort()).toEqual(
      [weights.id, voice.id].sort(),
    );
    for (const row of [weights, voice]) {
      const review = row.citation!;
      const updated = model.releaseExportRow(row);
      const csv = releasesCsv([updated]);
      expect(csv.split("\n")[0].split(",")).toHaveLength(10);
      expect(csv).toContain(review.summary);
      expect(csv).toContain(model.originalCitationStatus(review));
      expect(updated.sources).toEqual([
        ...row.sources,
        ...review.links.map((link) => link.url),
      ]);
      expect(updated.date).toBe(row.date);
      const differentEvent = {
        ...row,
        event: { ...row.event!, date: "2026-11-20" },
      };
      expect(model.releaseExportRow(differentEvent)).toBe(differentEvent);
    }
  });
});
