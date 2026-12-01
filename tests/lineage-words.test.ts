import { describe, expect, it } from "vitest";
import {
  datedEntries,
  familyById,
  familySummary,
  lineageGraph,
  reportFirsts,
  versionLanes,
  type DatedEntry,
  type FamilyView,
  type Released,
  type ReportFirsts,
} from "../src/lib/benchmarkGraph";
import {
  chartNote,
  KIND_WORDS,
  dateName,
  dateWhy,
  datesDeck,
  domainCountWords,
  dossierCounts,
  entryName,
  entryWords,
  exportedWords,
  familyName,
  filterWords,
  frames,
  monthRecordsWords,
  namedWords,
  openItemsWords,
  outsideOrderWords,
  reportNote,
  reportTally,
  statusLine,
  undatedShelfWords,
  universeDeck,
  universeName,
  versionsDeck,
  versionsName,
} from "../src/components/lineage/words";

// Every sentence the Benchmark graph prints, against fixtures and the
// committed data, compared to literal phrases (SPEC §6.6 item 10): a wrong
// helper cannot pass its own test. Units match what is counted (R-1).

const day = (
  date: string,
  check: Released["check"] = "confirmed",
  extra: Partial<Released> = {},
): Released => ({
  date,
  precision: date.length > 7 ? "day" : "month",
  dateKind: "paper",
  check,
  dateStatus:
    check === "confirmed"
      ? "confirmed"
      : check === "rejected"
        ? "disputed"
        : "single-source",
  sourceUrl: "https://example.org/a",
  ...extra,
});

describe("the status line and frames", () => {
  it("names the import date as an import date, never a check", () => {
    expect(statusLine("2026-09-06", "2026-10-21")).toBe(
      "Catalog snapshot 6 Sep 2026 · version history imported 21 Oct 2026 — an import date, not a check date.",
    );
    expect(statusLine("2026-09-06", "2026-10-21")).not.toMatch(
      /checked|as of|\bnow\b/i,
    );
  });

  it("frames each chapter with counts and their units, and keeps the narrow labels short", () => {
    expect(frames.universe(363, 527)).toBe(
      "01 :: UNIVERSE :: 363 FAMILIES :: 527 RECORDS",
    );
    expect(frames.versions(8, 23)).toBe(
      "02 :: VERSION FAMILIES :: 8 FAMILIES :: 23 VERSIONS",
    );
    expect(frames.dates(268, 149)).toBe(
      "03 :: RELEASE DATES :: 268 DATED :: 149 FAMILIES UNDATED",
    );
    expect(frames.reports(173)).toBe(
      "04 :: FIRST NAMED IN A REPORT :: 173 RECORDS",
    );
    expect(frames.reports(null)).toBe("04 :: FIRST NAMED IN A REPORT");
    expect(frames.every(363, 527)).toBe(
      "05 :: EVERY FAMILY :: 363 FAMILIES :: 527 RECORDS",
    );
    // A 320 px phone fits 26 characters of label: never a cut "REF+".
    for (const short of [
      frames.universeShort(363),
      frames.versionsShort(8),
      frames.datesShort(268),
      frames.reportsShort(173),
      frames.everyShort(363),
    ])
      expect(short.length, short).toBeLessThanOrEqual(26);
    expect(frames.reportsShort(173)).toBe("04 :: 173 RECORDS");
  });
});

describe("chapter 01 words", () => {
  it("says what a record is, and which domains hold no family yet", () => {
    expect(
      universeDeck({
        families: 363,
        records: 527,
        domains: 14,
        emptyDomains: ["Efficiency", "Robotics"],
        unplaced: 4,
      }),
    ).toBe(
      "527 catalog records in 363 families, under 14 capability domains. A record is one catalog entry — a dataset, suite, version, track, port, index or report-only evaluation — so records are not a count of independent benchmarks. Efficiency and robotics hold no family yet; 4 families are not yet placed in a domain.",
    );
    expect(
      universeDeck({
        families: 2,
        records: 3,
        domains: 14,
        emptyDomains: [],
        unplaced: 1,
      }),
    ).toBe(
      "3 catalog records in 2 families, under 14 capability domains. A record is one catalog entry — a dataset, suite, version, track, port, index or report-only evaluation — so records are not a count of independent benchmarks. 1 family is not yet placed in a domain.",
    );
  });

  it("words a domain's counts with units, or no families", () => {
    expect(domainCountWords(50, 103)).toBe("50 families · 103 records");
    expect(domainCountWords(1, 1)).toBe("1 family · 1 record");
    expect(domainCountWords(0, 0)).toBe("No families yet");
  });

  it("says what a filter lights and that the rest is dimmed in place", () => {
    expect(
      filterWords({
        lit: 363,
        total: 363,
        domains: [],
        onlyVersions: false,
        singles: true,
      }),
    ).toBe("Showing all 363 families.");
    expect(
      filterWords({
        lit: 8,
        total: 363,
        domains: [],
        onlyVersions: true,
        singles: true,
      }),
    ).toBe(
      "Showing 8 of 363 families: those with more than one version. The other 355 are dimmed, in place.",
    );
    expect(
      filterWords({
        lit: 3,
        total: 363,
        domains: ["Agentic execution"],
        onlyVersions: true,
        singles: true,
      }),
    ).toBe(
      "Showing 3 of 363 families: those in Agentic execution and with more than one version. The other 360 are dimmed, in place.",
    );
  });

  it("names the graph and a focusable family with domain, records, versions and dated status", () => {
    expect(universeName(15, 363)).toBe("Universe: 15 domains, 363 families");
    const tb = familyById("terminal-bench")!;
    expect(versionsName(tb)).toBe(
      "versions 2.0 (7 Nov 2025, confirmed) → 2.1 (6 May 2026, Unverified date (one source)) → 3.0 (Jul 2026, confirmed) → 4.0 (Aug 2026, confirmed)",
    );
    expect(familyName(tb, "Agentic execution", "May 2025 (confirmed)")).toBe(
      "Terminal-Bench · Agentic execution · 9 catalog records · versions 2.0 (7 Nov 2025, confirmed) → 2.1 (6 May 2026, Unverified date (one source)) → 3.0 (Jul 2026, confirmed) → 4.0 (Aug 2026, confirmed) · release date May 2025 (confirmed)",
    );
    // CyberSecEval 1 is drawn but outside the curated order.
    expect(versionsName(familyById("cyberseceval")!)).toMatch(
      /; outside the order: 1 \(7 Dec 2023, confirmed\)$/,
    );
    expect(exportedWords(363)).toBe("Exported 363 families as CSV");
  });
});

describe("dates in words", () => {
  it("says why a date is drawn as it is", () => {
    expect(dateWhy(day("2025-01-01", "unverified"))).toBe(
      "one source, no independent check",
    );
    expect(
      dateWhy(day("2025-01-01", "unverified", { dateBasis: "verifier-found" })),
    ).toBe("found by the checker alone, one source");
    expect(
      dateWhy(
        day("2026-01-27", "rejected", {
          candidates: [
            {
              date: "2026-01-27",
              precision: "day",
              sourceUrl: "https://example.org/a",
            },
            {
              date: "2026-07",
              precision: "month",
              sourceUrl: "https://example.org/b",
            },
          ],
        }),
      ),
    ).toBe("sources disagree: 27 Jan 2026 or Jul 2026");
    expect(
      dateWhy(
        day("2025-12-18", "rejected", {
          candidates: [
            {
              date: "2025-12-18",
              precision: "day",
              sourceUrl: "https://example.org/a",
            },
            { date: "2026-01-31", precision: "day", sourceUrl: null },
          ],
        }),
      ),
    ).toBe(
      "sources disagree: 18 Dec 2025 or 31 Jan 2026; no source recorded for 31 Jan 2026",
    );
    expect(dateWhy(day("2025-01-01"))).toBe(
      "confirmed by a second, independent check",
    );
  });

  it("puts Unverified in the name of every hollow date (T-7)", () => {
    expect(dateName(day("2026-05-06", "unverified"))).toBe(
      "6 May 2026, Unverified date (one source)",
    );
    expect(dateName(day("2026-07"))).toBe("Jul 2026, confirmed");
    expect(dateName(null)).toBe("no date found");
  });
});

describe("chapter 02 words", () => {
  it("says the two orders agree in every dated chain, from the data", () => {
    const lanes = versionLanes(lineageGraph());
    expect(versionsDeck(lanes)).toBe(
      "8 families have more than one version in this snapshot. Each lane places a family's versions at their dates and links them in the curated version-number order; in every dated chain the two orders agree. Hollow marks are dates from one source only.",
    );
    expect(outsideOrderWords(["1"])).toBe("Order not established for: 1");
  });

  it("states the named families' open items in one sentence, from the data", () => {
    // SPEC §0.2: FrontierMath v3/v4 and Terminal-Bench 1.0 existence, and
    // 2.1's date, stay open until the history refresh closes them.
    expect(familySummary().openVersions).toEqual([
      {
        family: "FrontierMath",
        version: "v1 (original)",
        kind: "existence-unconfirmed",
      },
      { family: "FrontierMath", version: "v3", kind: "existence-unchecked" },
      { family: "FrontierMath", version: "v4", kind: "existence-unchecked" },
      {
        family: "Terminal-Bench",
        version: "1.0",
        kind: "existence-unconfirmed",
      },
      { family: "Terminal-Bench", version: "2.1", kind: "date-one-source" },
    ]);
    expect(openItemsWords(familySummary().openVersions)).toBe(
      "Open items: whether FrontierMath v3 and v4 exist is not checked; FrontierMath v1 (original) and Terminal-Bench 1.0 are not confirmed as separate versions; Terminal-Bench 2.1's date has one source.",
    );
    // Each clause drops out when the data closes it; the sentence goes with the last.
    expect(
      openItemsWords([
        { family: "FrontierMath", version: "v3", kind: "existence-unchecked" },
        { family: "Terminal-Bench", version: "2.1", kind: "date-disputed" },
        { family: "Terminal-Bench", version: "4.0", kind: "date-missing" },
      ]),
    ).toBe(
      "Open items: whether FrontierMath v3 exists is not checked; sources disagree on the date of Terminal-Bench 2.1; no date was found for Terminal-Bench 4.0.",
    );
    expect(
      openItemsWords([
        {
          family: "Terminal-Bench",
          version: "1.0",
          kind: "existence-unconfirmed",
        },
        { family: "Terminal-Bench", version: "2.1", kind: "date-one-source" },
        { family: "Terminal-Bench", version: "3.0", kind: "date-one-source" },
      ]),
    ).toBe(
      "Open items: Terminal-Bench 1.0 is not confirmed as a separate version; the dates of Terminal-Bench 2.1 and 3.0 have one source each.",
    );
    expect(openItemsWords([])).toBeNull();
  });
});

describe("chapter 03 words", () => {
  const summary = familySummary();

  it("words the deck from the counts, with the port dates named as the benchmark's own", () => {
    const d = summary.dated;
    expect(
      datesDeck({
        entries: d.entries,
        confirmed: d.confirmed,
        unverified: d.unverified,
        disputed: d.disputed,
        month: d.month,
        undatedFamilies: d.undatedFamilies,
        families: summary.families,
        portDates: d.byKind["family-port"],
        portKinds: ["announcement", "paper"],
        first: d.first,
        last: d.last,
      }),
    ).toBe(
      "268 dates across families, versions, tracks and ports, Feb 2018 to Sep 2026: 76 confirmed, 183 unverified dates (one source), 9 dates where sources disagree. 80 dates are known only to the month. 149 of 363 families have no date at all; they are listed apart, never placed at the start of the axis. 97 of the dates belong to benchmarks catalogued only through a port: each is the benchmark's own date (announcement or paper), not the port's.",
    );
    expect(undatedShelfWords(149, 21)).toBe(
      "149 families and 21 drawn versions have no date",
    );
    // The year is the catalog snapshot's, from the data.
    expect(chartNote("2026-09-06")).toBe(
      "Dates of this catalog's families; earlier years hold only the families a 2026 catalog still lists. A count, not a release rate.",
    );
    expect(chartNote(null)).toBe(
      "Dates of this catalog's families; earlier years hold only the families this catalog still lists. A count, not a release rate.",
    );
  });

  it("never labels an implementation-only family's date as a port date", () => {
    const entries = datedEntries();
    const port = entries.find((e) => e.kind === "family-port") as DatedEntry;
    expect(entryName(port)).toBe(
      `${port.familyLabel}, known here through its ${port.part} port · benchmark date (${port.released.dateKind.replace(/-/g, " ")})`,
    );
    expect(entryWords(port)).not.toMatch(/port date|port released/);
    const tb = entries.find((e) => e.id === "terminal-bench@2.1")!;
    expect(entryWords(tb)).toBe(
      "Terminal-Bench 2.1 · version · 6 May 2026, Unverified date (one source) · announcement",
    );
  });
});

describe("chapter 04 words", () => {
  it("adds up every record: named, named only undated, never named", () => {
    const firsts: ReportFirsts = reportFirsts(lineageGraph());
    expect(reportTally(firsts)).toBe(
      "173 catalog records first named in a dated report; 11 catalog records named only in reports with no date (GLM-5.3, Inkling-Small, Kimi K3); 343 never named in an imported report.",
    );
    expect(reportNote(firsts)).toBe(
      "Report dates run from 1 Jun 2026 to 10 Sep 2026; 6 of 18 score reports and 2 of 15 catalog report groups carry no date. This is when a report first names a record, not a release date.",
    );
    expect(monthRecordsWords(59, "2026-09", "10 Sep")).toBe(
      "59 catalog records first named in Sep 2026 (through 10 Sep)",
    );
    expect(monthRecordsWords(1, "2026-06", null)).toBe(
      "1 catalog record first named in Jun 2026",
    );
  });
});

describe("chapter 05 and the dossier", () => {
  it("counts a family's evidence with units: cells, cohorts, reports, model configurations", () => {
    expect(dossierCounts(familyById("terminal-bench") as FamilyView)).toBe(
      "9 catalog records · 21 score cohorts · 129 score cells (14 of them in 2 score rows not linked to a record) · 16 reports · 55 model configurations",
    );
  });

  it("words the release-date cell forms", () => {
    const summary = familySummary();
    const cell = (id: string) =>
      summary.rows.find((r) => r.id === id)!.release.words;
    expect(cell("terminal-bench")).toBe("May 2025 (confirmed)");
    expect(cell("lmarena")).toBe("3 May 2023 or Dec 2024 (sources disagree)");
    expect(cell("cyberseceval")).toBe(
      "No family date · 4 dated parts, earliest 7 Dec 2023 (version 1, paper, confirmed)",
    );
    expect(
      summary.rows.filter((r) => r.release.words === "Undated"),
    ).toHaveLength(149);
  });

  it("says when a family is named only in an undated report, never a dash", () => {
    expect(namedWords(null, null, true)).toEqual([
      "Named only in an undated report",
      "Named only in an undated report",
    ]);
    expect(namedWords("2026-06-04", "2026-09-10", false)).toEqual([
      "4 Jun 2026",
      "10 Sep 2026",
    ]);
    expect(namedWords(null, null, false)).toEqual(["Not named", "Not named"]);
    expect(KIND_WORDS["implementation-only"]).toBe(
      "known here only through its ports",
    );
  });
});
