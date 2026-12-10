import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import families from "../data/benchmarks/families.json";
import {
  committedInputs,
  datedByKindYear,
  datedEntries,
  deriveGraph,
  deriveGraphSteps,
  familiesByFirstYear,
  familiesCsv,
  familyById,
  familyKeyOf,
  familyOfRecord,
  familyRows,
  familySearchEntries,
  familySummary,
  FAMILIES_CSV_HEADER,
  frontierMathNote,
  isGraphDomain,
  lineageCoverage,
  lineageGraph,
  lineageGraphStep,
  NAMED_ONLY_UNDATED,
  releaseCell,
  reportFirsts,
  reviewRecordFor,
  settledYear,
  shelfWords,
  tierNotes,
  versionFamilies,
  versionLanes,
  versionWords,
  yearsOf,
  type FamiliesDocument,
  type GraphInputs,
  type Released,
} from "../src/lib/benchmarkGraph";
import { familyOfRecord as recordFamily } from "../src/lib/recordFamily";

// benchmarks-data §7.3 step 8, plus the D-17 FrontierMath rule. Counts are
// counts: nothing here pools a score across cohorts.

const graph = lineageGraph();

describe("families", () => {
  it("puts all 527 catalog records in exactly one family", () => {
    const records = graph.nodes.filter((n) => n.kind === "record");
    expect(records).toHaveLength(527);
    expect(new Set(records.map((n) => n.id)).size).toBe(527);
    expect(graph.recordFamily.size).toBe(527);
    for (const node of records) expect(node.familyId).toBeTruthy();
    const listed = graph.families.flatMap((f) => f.records);
    expect(listed).toHaveLength(527);
  });

  it("keeps the curator's exclusions", () => {
    expect(graph.recordFamily.get("B0295")).not.toBe("arc-agi");
    expect(graph.recordFamily.get("B0127")).not.toBe("terminal-bench");
    expect(familyOfRecord("B0451")?.id).toBe("terminal-bench");
    expect(recordFamily("B0451")?.familyId).toBe("terminal-bench");
  });

  it("gives every family a valid domain and every version evidence", () => {
    for (const family of graph.families) {
      expect(isGraphDomain(family.domain), family.id).toBe(true);
      for (const version of family.versions) {
        const evidence =
          version.records.length +
          version.implementations.length +
          version.tracks.length +
          (version.sourcedOnly ? 1 : 0) +
          version.reviewIds.length;
        expect(evidence, `${family.id}@${version.id}`).toBeGreaterThan(0);
      }
    }
  });

  it("draws Terminal-Bench as 2.0 → 2.1 → 3.0 → 4.0, with 3.0 formerly FrontierBench", () => {
    const tb = familyById("terminal-bench")!;
    expect(tb.versions.map((v) => v.id)).toEqual(["2.0", "2.1", "3.0", "4.0"]);
    expect(tb.ordered).toBe(true);
    const chain = graph.edges
      .filter(
        (e) =>
          e.type === "precedes" &&
          e.source.startsWith("version:terminal-bench@"),
      )
      .map((e) => `${e.source.split("@")[1]}>${e.target.split("@")[1]}`);
    expect(chain).toEqual(["2.0>2.1", "2.1>3.0", "3.0>4.0"]);
    const formerly = graph.edges.find(
      (e) =>
        e.type === "derived-from" && e.source === "version:terminal-bench@3.0",
    );
    expect(formerly?.label).toBe("FrontierBench");
    // benchmarks-data §5.1: 129 cells, 21 cohorts, 16 reports.
    expect(tb.counts).toMatchObject({
      observations: 129,
      cohorts: 21,
      reports: 16,
    });
  });

  it("never links versions across families", () => {
    const familyOf = new Map(graph.nodes.map((n) => [n.id, n.familyId]));
    for (const edge of graph.edges.filter((e) => e.type === "precedes"))
      expect(familyOf.get(edge.source)).toBe(familyOf.get(edge.target));
  });

  it("reproduces 2,022 = 1,084 + 832 + 17 + 89 cells", () => {
    const a = graph.scoreAttachment;
    expect([a.linked, a.nameMatched, a.scoreOnly, a.unmatched]).toEqual([
      1084, 832, 17, 89,
    ]);
    expect(a.linked + a.nameMatched + a.scoreOnly + a.unmatched).toBe(2022);
    expect(graph.notInAnyFamily).toMatchObject({
      scoreRows: 17,
      observations: 89,
    });
    expect(graph.scoreOnly.map((s) => s.id).sort()).toEqual([
      "graphwalks",
      "longbench",
    ]);
  });

  it("attaches unlinked score rows to the family, never to a version", () => {
    const tb = familyById("terminal-bench")!;
    expect(tb.unlinked.scoreRows).toBeGreaterThan(0);
    const versionCells = tb.versions.reduce(
      (sum, v) => sum + v.counts.observations,
      0,
    );
    expect(versionCells).toBeLessThan(tb.counts.observations);
  });

  it("names its domains in ontology order, unresolved last, with empty ones kept", () => {
    expect(graph.domains.at(-1)?.id).toBe("unresolved");
    const empty = graph.domains
      .filter((d) => d.families.length === 0)
      .map((d) => d.id);
    expect(empty.sort()).toEqual(["efficiency", "robotics"]);
  });

  it("agrees with the build's name rule on every catalog name", () => {
    const doc = families as unknown as FamiliesDocument;
    const records = JSON.parse(
      readFileSync("data/benchmarks/record-families.json", "utf8"),
    ) as Record<string, [string, string]>;
    const atlas = JSON.parse(readFileSync("data/raw/atlas.json", "utf8")) as {
      benchmarks: { id: string; name: string }[];
    };
    for (const record of atlas.benchmarks) {
      if (doc.records?.[record.id]) continue;
      expect(familyKeyOf(record.name, doc.aliases), record.id).toBe(
        records[record.id][0],
      );
    }
  });
});

describe("dates", () => {
  it("never shows a found date as confirmed", () => {
    for (const family of graph.families)
      for (const version of family.versions)
        if (version.released?.dateBasis === "verifier-found")
          expect(version.released.check).not.toBe("confirmed");
  });

  it("counts version dates by check in lineageCoverage", () => {
    const coverage = lineageCoverage(graph);
    expect(
      coverage.confirmed +
        coverage.unverified +
        coverage.rejected +
        coverage.undated,
    ).toBe(coverage.versions);
    expect(coverage.versionFamilies).toBe(versionFamilies(graph).length);
    // The history import date, named as what it is: never a check date.
    expect(coverage.historyImportedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(coverage).not.toHaveProperty("checkedThrough");
    expect(graph.historyImportedAt).toBe(
      (families as { historyImportedAt: string }).historyImportedAt,
    );
  });

  it("words versions for the table", () => {
    expect(
      versionWords({ id: "2.0", label: "2.0", released: null } as never),
    ).toBe("2.0 · no date found");
    expect(
      versionWords({
        id: "2.1",
        label: "2.1",
        released: { date: "2025-02-12", precision: "day", check: "unverified" },
      } as never),
    ).toBe("2.1 · ◇ 12 Feb 2025 (day, unverified)");
  });
});

describe("FrontierMath (D-17)", () => {
  const base = committedInputs();
  const withVersions = (extra: unknown[]): GraphInputs => {
    const doc = structuredClone(base.families);
    const fm = doc.families.find((f) => f.id === "frontiermath")!;
    fm.versions = [...(fm.versions ?? []), ...(extra as never[])];
    fm.versionOrder = null;
    return { ...base, families: doc };
  };

  it("shows only v2 today, with the note", () => {
    expect(familyById("frontiermath")!.versions.map((v) => v.id)).toEqual([
      "v2",
    ]);
    expect(frontierMathNote(graph)).toBe(
      "v2 is the only version in this snapshot. Later versions: not confirmed by a sourced check.",
    );
  });

  it("adds a sourced-only v3 confirmed to exist, and nothing for an unverified v4", () => {
    const fixture = deriveGraph(
      withVersions([
        {
          id: "v3",
          label: "v3",
          records: [],
          sourcedOnly: true,
          existence: {
            check: "confirmed",
            sourceUrl: "https://epoch.ai/frontiermath",
          },
          released: null,
        },
        {
          id: "v4",
          label: "v4",
          records: [],
          sourcedOnly: true,
          existence: { check: "unverified", sourceUrl: null },
          released: null,
        },
      ]),
    );
    const fm = fixture.families.find((f) => f.id === "frontiermath")!;
    expect(fm.versions.map((v) => v.id).sort()).toEqual(["v2", "v3"]);
    expect(fm.versions.find((v) => v.id === "v3")!.sourcedOnly).toBe(true);
    expect(fixture.nodes.some((n) => n.id === "version:frontiermath@v4")).toBe(
      false,
    );
    expect(frontierMathNote(fixture)).toBeNull();
    // No curated order and no confirmed dates: no precedes edge.
    expect(
      fixture.edges.some(
        (e) =>
          e.type === "precedes" && e.source.startsWith("version:frontiermath"),
      ),
    ).toBe(false);
  });
});

describe("rows, search and CSV", () => {
  it("lists every family with its counts, and exports CSV without formulas", () => {
    const rows = familyRows(graph);
    expect(rows).toHaveLength(graph.families.length);
    const tb = rows.find((r) => r.id === "terminal-bench")!;
    expect(tb.versions.split("; ")).toHaveLength(4);
    const csv = familiesCsv(rows);
    expect(csv.split("\n")[0]).toContain('"Score cohorts"');
    expect(csv).not.toMatch(/(^|,)"[=+@-]/m);
  });

  it("writes the CSV header in the fixed order, one row per family: 95 own dates, 119 earliest parts, 149 neither", () => {
    const rows = familyRows(graph);
    const csv = familiesCsv(rows);
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe(FAMILIES_CSV_HEADER.map((h) => `"${h}"`).join(","));
    expect(FAMILIES_CSV_HEADER).toEqual([
      "Domain",
      "Family",
      "Kind",
      "Versions",
      "Release date",
      "Date status",
      "Earliest dated part",
      "Tracks",
      "Implementations",
      "Records",
      "Score cohorts",
      "Reports",
      "First named in a report",
      "Last named in a report",
    ]);
    expect(lines).toHaveLength(1 + 363);
    const own = rows.filter((r) => r.release.date);
    const part = rows.filter((r) => !r.release.date && r.release.earliest);
    const neither = rows.filter((r) => !r.release.date && !r.release.earliest);
    expect([own.length, part.length, neither.length]).toEqual([95, 119, 149]);
    // A disputed own date keeps every candidate; its status says so.
    const lmarena = rows.find((r) => r.id === "lmarena")!;
    expect(lmarena.release.date).toBe("2023-05-03 or 2024-12");
    expect(lmarena.release.status).toBe("disputed");
    // Terminal-Bench has its own date (the 1.0 introduction, May 2025).
    expect(rows.find((r) => r.id === "terminal-bench")!.release).toMatchObject({
      date: "2025-05",
      status: "confirmed",
      earliest: "",
    });
    // No cell can run as a formula, whatever its first character.
    for (const line of lines.slice(1))
      for (const cell of line.match(/"(?:[^"]|"")*"/g) ?? [])
        expect(cell, line.slice(0, 60)).not.toMatch(/^"\s*[=+@-]/);
  });

  it("names the families whose records are named only in undated reports, never as unnamed", () => {
    const rows = familyRows(graph);
    const only = rows.filter((r) => r.namedOnlyUndated).map((r) => r.id);
    expect(only.sort()).toEqual(["audiomultichallenge", "zai-code-bench"]);
    const csv = familiesCsv(rows.filter((r) => r.id === "zai-code-bench"));
    expect(csv).toContain(`"${NAMED_ONLY_UNDATED}","${NAMED_ONLY_UNDATED}"`);
  });

  it("offers search entries for the palette", () => {
    const entries = familySearchEntries(graph);
    const tb = entries.find((e) => e.id === "terminal-bench")!;
    expect(tb.terms).toContain("Terminal-Bench 2.1");
  });

  it("derives once and quickly", () => {
    const start = performance.now();
    deriveGraph(committedInputs());
    expect(performance.now() - start).toBeLessThan(500);
    expect(lineageGraph()).toBe(graph);
  });

  it("derives the same graph a step at a time (the view's idle slices)", () => {
    const inputs = committedInputs();
    const steps = deriveGraphSteps(inputs);
    let yields = 0;
    let step = steps.next();
    while (!step.done) {
      yields += 1;
      step = steps.next();
    }
    // Stages, and stretches of the score rows and the families: never one long run.
    expect(yields).toBeGreaterThan(10);
    expect(step.value).toEqual(deriveGraph(inputs));
    // The committed graph is already derived: a step says so and changes nothing.
    expect(lineageGraphStep()).toBe(true);
    expect(lineageGraph()).toBe(graph);
  });
});

describe("bundling (SPEC §4.2)", () => {
  // Only the lazy Benchmark graph view may import the graph or families.json;
  // the palette may load it through import(). A type-only import is erased
  // at build time, so it is allowed anywhere.
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(join(dir, entry.name))
        : /\.(ts|tsx)$/.test(entry.name)
          ? [join(dir, entry.name)]
          : [],
    );

  it("is imported only by the lineage view, and by the palette through import()", () => {
    for (const file of sources("src")) {
      if (file === join("src", "lib", "benchmarkGraph.ts")) continue;
      const text = readFileSync(file, "utf8");
      // Static imports and re-exports ("export { x } from", "export * from")
      // both pull the module into the importing chunk.
      const imports = [
        ...text.matchAll(
          /^\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/gm,
        ),
        ...text.matchAll(/^\s*import\s+()["']([^"']+)["']/gm),
      ]
        .filter((m) => /benchmarkGraph|benchmarks\/families\.json/.test(m[2]))
        .filter((m) => !m[1]);
      const dynamic =
        /import\(\s*["'][^"']*(benchmarkGraph|benchmarks\/families\.json)/.test(
          text,
        );
      const lineageView = file.startsWith(join("src", "components", "lineage"));
      if (imports.length) expect(lineageView, file).toBe(true);
      if (dynamic)
        expect(
          lineageView ||
            file === join("src", "components", "CommandPalette.tsx"),
          file,
        ).toBe(true);
    }
  });
});

describe("the summary families.json alone gives (first paint)", () => {
  const summary = familySummary();

  it("equals the graph's counts", () => {
    expect(summary.families).toBe(graph.families.length);
    expect(summary.records).toBe(
      graph.nodes.filter((n) => n.kind === "record").length,
    );
    expect(summary.families).toBe(363);
    expect(summary.records).toBe(527);
    expect(summary.domains.map((d) => [d.id, d.families, d.records])).toEqual(
      graph.domains.map((d) => [d.id, d.families.length, d.counts.records]),
    );
    expect(summary.versionFamilies).toBe(versionFamilies(graph).length);
    expect(summary.chainVersions).toBe(
      versionFamilies(graph).reduce((sum, f) => sum + f.versions.length, 0),
    );
    expect(summary.versions).toBe(
      graph.families.flatMap((f) => f.versions).length,
    );
    expect([
      summary.versionFamilies,
      summary.chainVersions,
      summary.versions,
    ]).toEqual([8, 23, 54]);
    expect(summary.undatedVersions).toBe(21);
    // Every row's version words match the graph's, so the table reads the
    // same before and after the derivation.
    const graphRows = new Map(familyRows(graph).map((r) => [r.id, r]));
    for (const row of summary.rows) {
      expect(graphRows.get(row.id)?.versions, row.id).toBe(row.versions);
      expect(graphRows.get(row.id)?.release, row.id).toEqual(row.release);
      expect(graphRows.get(row.id)?.records, row.id).toBe(row.records);
    }
  });

  it("counts the dated entries by status, precision and kind", () => {
    expect(summary.dated).toMatchObject({
      entries: 268,
      confirmed: 76,
      unverified: 183,
      disputed: 9,
      day: 188,
      month: 80,
      families: 214,
      confirmedFamilies: 61,
      undatedFamilies: 149,
      first: "2018-02-24",
      last: "2026-09-04",
    });
    expect(summary.dated.byKind).toEqual({
      family: 95,
      "family-port": 97,
      version: 33,
      track: 30,
      port: 13,
    });
    expect(summary.historyImportedAt).toBe("2026-10-21");
  });

  it("keeps the unplaced versions, words only, with their existence check", () => {
    const fm = familyById("frontiermath")!;
    expect(fm.unplacedVersions.map((v) => [v.label, v.existence])).toEqual([
      ["v1 (original)", "unverified"],
      ["v3", "unknown"],
      ["v4", "unknown"],
    ]);
    expect(fm.unplacedVersions.map(shelfWords)).toEqual([
      "v1 (original) — dated Nov 2024 (confirmed); not confirmed as a separate version",
      "v3 — not checked; no date",
      "v4 — not checked; no date",
    ]);
    expect(tierNotes(fm)).toEqual([
      "Tier 4 is a difficulty tier, not version 4",
    ]);
    expect(
      familyById("terminal-bench")!.unplacedVersions.map(shelfWords),
    ).toEqual([
      "1.0 — dated May 2025 (confirmed); not confirmed as a separate version",
    ]);
    expect(
      graph.families.reduce((sum, f) => sum + f.unplacedVersions.length, 0),
    ).toBe(26);
  });
});

describe("release dates, by year and by kind", () => {
  const entries = datedEntries();

  it("applies the disputed-year rule: a date counts in a year only when every candidate does", () => {
    const one = (date: string, candidates?: string[]): Released => ({
      date,
      precision: "day",
      dateKind: "paper",
      check: candidates ? "rejected" : "confirmed",
      dateStatus: candidates ? "disputed" : "confirmed",
      sourceUrl: null,
      candidates: candidates?.map((d) => ({ date: d, sourceUrl: null })),
    });
    expect(settledYear(one("2025-03-01"))).toBe("2025");
    expect(settledYear(one("2026-01-27", ["2026-01-27", "2026-07"]))).toBe(
      "2026",
    );
    expect(
      settledYear(one("2023-05-03", ["2023-05-03", "2024-12"])),
    ).toBeNull();
    expect(yearsOf(one("2023-05-03", ["2023-05-03", "2024-12"]))).toEqual([
      "2023",
      "2024",
    ]);
  });

  it("counts families by first dated appearance, the years-disagree families named apart", () => {
    const byYear = familiesByFirstYear(entries, 363);
    expect(byYear.years.map((y) => [y.year, y.families])).toEqual([
      ["2018", 3],
      ["2019", 5],
      ["2020", 3],
      ["2021", 4],
      ["2022", 4],
      ["2023", 16],
      ["2024", 51],
      ["2025", 57],
      ["2026", 68],
    ]);
    expect(byYear.disagree.map((d) => d.label)).toEqual([
      "KernelBench",
      "LMArena",
      "MCP Atlas",
    ]);
    expect(byYear.dated).toBe(214);
    expect(byYear.undated).toBe(149);
    for (const year of byYear.years)
      expect(year.confirmed + year.unconfirmed).toBe(year.families);
  });

  it("counts the 268 dated entries per year by kind, never summing kinds into one column", () => {
    const table = datedByKindYear(entries);
    expect(table.years).toEqual([
      "2018",
      "2019",
      "2020",
      "2021",
      "2022",
      "2023",
      "2024",
      "2025",
      "2026",
    ]);
    const row = (kind: string) => {
      const r = table.rows.find((x) => x.kind === kind)!;
      return [...table.years.map((y) => r.byYear[y]), r.disagree];
    };
    expect(row("family")).toEqual([1, 0, 1, 0, 2, 3, 14, 28, 44, 2]);
    expect(row("family-port")).toEqual([2, 4, 2, 3, 2, 9, 36, 25, 14, 0]);
    expect(row("version")).toEqual([0, 1, 0, 0, 0, 1, 4, 5, 22, 0]);
    expect(row("track")).toEqual([0, 0, 0, 0, 0, 3, 4, 9, 13, 1]);
    expect(row("port")).toEqual([0, 0, 0, 1, 0, 1, 4, 5, 2, 0]);
    expect([
      ...table.years.map((y) => table.totals.byYear[y]),
      table.totals.disagree,
    ]).toEqual([3, 5, 3, 4, 4, 17, 62, 72, 95, 3]);
    expect(table.totals.total).toBe(268);
  });

  it("words the release-date cell: own date, earliest dated part, or Undated", () => {
    const doc = families as unknown as FamiliesDocument;
    const byId = new Map(doc.families.map((f) => [f.id, f]));
    expect(releaseCell(byId.get("terminal-bench")!, entries).words).toBe(
      "May 2025 (confirmed)",
    );
    const cyber = releaseCell(byId.get("cyberseceval")!, entries);
    expect(cyber.kind).toBe("part");
    expect(cyber.words).toMatch(
      /^No family date · \d+ dated parts, earliest 7 Dec 2023 \(version 1, paper, confirmed\)$/,
    );
    expect(cyber.earliest).toBe("version 1 · 2023-12-07 · paper · confirmed");
    const undated = doc.families.find(
      (f) => !entries.some((e) => e.familyId === f.id),
    )!;
    expect(releaseCell(undated, entries)).toMatchObject({
      kind: "undated",
      words: "Undated",
    });
    // A family catalogued only through a port: the port carries the
    // benchmark's own date, never "the port's".
    const portOnly = entries.find((e) => e.kind === "family-port")!;
    const cell = releaseCell(byId.get(portOnly.familyId)!, entries);
    if (cell.kind === "part")
      expect(cell.words).toContain("benchmark date, known through its");
  });
});

describe("version families and their lanes", () => {
  it("orders the lanes: confirmed dates on the chain, then dated chain versions, then name", () => {
    const lanes = versionLanes(graph);
    expect(lanes.map((l) => l.family.label)).toEqual([
      "Terminal-Bench",
      "ARC-AGI",
      "OSWorld",
      "τ-bench",
      "AA Intelligence Index",
      "CyberSecEval",
      "AIME",
      "Public Benefits Bench",
    ]);
    expect(lanes.map((l) => [l.confirmed, l.dated])).toEqual([
      [3, 4],
      [3, 3],
      [2, 2],
      [2, 2],
      [0, 3],
      [0, 3],
      [0, 0],
      [0, 0],
    ]);
    const cyber = lanes.find((l) => l.family.id === "cyberseceval")!;
    // 1 is drawn but outside the curated order: never linked, never 4 → 1.
    expect(cyber.versions.map((v) => [v.label, v.onChain])).toEqual([
      ["2", true],
      ["3", true],
      ["4", true],
      ["1", false],
    ]);
    expect(
      cyber.links.map(([a, b]) => `${a.split("@")[1]}>${b.split("@")[1]}`),
    ).toEqual(["2>3", "3>4"]);
    expect(graph.edges.filter((e) => e.type === "precedes")).toHaveLength(14);
  });

  it("words versions with their date kind and former name", () => {
    const tb = familyById("terminal-bench")!;
    expect(tb.versions.map(versionWords)).toEqual([
      "2.0 · 7 Nov 2025 (day) · announcement",
      "2.1 · ◇ 6 May 2026 (day, unverified) · announcement",
      "3.0 · Jul 2026 (month) · announcement · formerly FrontierBench",
      "4.0 · Aug 2026 (month) · announcement",
    ]);
  });

  it("links the three reviewed versions to their Benchmark intelligence records", () => {
    const reviewed = graph.families.flatMap((f) =>
      f.versions.flatMap((v) =>
        v.reviewIds.map((id) => [f.id, v.id, reviewRecordFor(id)]),
      ),
    );
    expect(reviewed).toEqual([
      ["bfcl", "v4", "bfcl-v4"],
      ["deepswe", "v1.1", "deepswe-v1-1"],
      ["terminal-bench", "4.0", "terminal-bench-4"],
    ]);
  });
});

describe("first named in a report", () => {
  it("splits the 527 records: 173 first named in a dated report, 11 only in undated reports, 343 never", () => {
    const firsts = reportFirsts(graph);
    expect([
      firsts.named,
      firsts.namedUndated.records.length,
      firsts.never,
    ]).toEqual([173, 11, 343]);
    expect(
      firsts.named + firsts.namedUndated.records.length + firsts.never,
    ).toBe(firsts.total);
    expect(firsts.total).toBe(527);
    expect(graph.nodes.filter((n) => n.namedUndated)).toHaveLength(11);
    expect(firsts.months).toEqual([
      { month: "2026-06", records: 20 },
      { month: "2026-07", records: 61 },
      { month: "2026-08", records: 33 },
      { month: "2026-09", records: 59 },
    ]);
    expect([firsts.first, firsts.last]).toEqual(["2026-06-01", "2026-09-10"]);
    expect(firsts.namedUndated.reports).toEqual([
      "GLM-5.3",
      "Inkling-Small",
      "Kimi K3",
    ]);
    expect(firsts.reports.undatedReportGroups).toEqual([
      "Inkling-Small",
      "GLM-5.3",
    ]);
    expect(firsts.reports.reportGroups).toBe(15);
    expect(firsts.reports.scoreReports).toBe(18);
    expect(firsts.reports.undatedScoreReports).toHaveLength(6);
  });

  it("documents Counts.models as model configurations, not models", () => {
    const source = readFileSync("src/lib/benchmarkGraph.ts", "utf8");
    const doc = source.slice(
      source.indexOf("export interface Counts"),
      source.indexOf("export interface NodeDates"),
    );
    expect(doc).toMatch(/model configurations/);
    expect(doc).toMatch(/not models/);
    // Terminal-Bench: 55 distinct model ids in its cells.
    expect(familyById("terminal-bench")!.counts.models).toBe(55);
  });
});
