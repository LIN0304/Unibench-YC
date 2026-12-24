import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import families from "../data/benchmarks/families.json";
import {
  committedInputs,
  deriveGraph,
  familiesCsv,
  familyById,
  familyKeyOf,
  familyOfRecord,
  familyRows,
  familySearchEntries,
  frontierMathNote,
  isGraphDomain,
  lineageCoverage,
  lineageGraph,
  versionFamilies,
  versionWords,
  type FamiliesDocument,
  type GraphInputs,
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
      .filter((e) => e.type === "precedes" && e.source.startsWith("version:terminal-bench@"))
      .map((e) => `${e.source.split("@")[1]}>${e.target.split("@")[1]}`);
    expect(chain).toEqual(["2.0>2.1", "2.1>3.0", "3.0>4.0"]);
    const formerly = graph.edges.find(
      (e) => e.type === "derived-from" && e.source === "version:terminal-bench@3.0",
    );
    expect(formerly?.label).toBe("FrontierBench");
    // benchmarks-data §5.1: 129 cells, 21 cohorts, 16 reports.
    expect(tb.counts).toMatchObject({ observations: 129, cohorts: 21, reports: 16 });
  });

  it("never links versions across families", () => {
    const familyOf = new Map(graph.nodes.map((n) => [n.id, n.familyId]));
    for (const edge of graph.edges.filter((e) => e.type === "precedes"))
      expect(familyOf.get(edge.source)).toBe(familyOf.get(edge.target));
  });

  it("reproduces 2,022 = 1,084 + 832 + 17 + 89 cells", () => {
    const a = graph.scoreAttachment;
    expect([a.linked, a.nameMatched, a.scoreOnly, a.unmatched]).toEqual([1084, 832, 17, 89]);
    expect(a.linked + a.nameMatched + a.scoreOnly + a.unmatched).toBe(2022);
    expect(graph.notInAnyFamily).toMatchObject({ scoreRows: 17, observations: 89 });
    expect(graph.scoreOnly.map((s) => s.id).sort()).toEqual(["graphwalks", "longbench"]);
  });

  it("attaches unlinked score rows to the family, never to a version", () => {
    const tb = familyById("terminal-bench")!;
    expect(tb.unlinked.scoreRows).toBeGreaterThan(0);
    const versionCells = tb.versions.reduce((sum, v) => sum + v.counts.observations, 0);
    expect(versionCells).toBeLessThan(tb.counts.observations);
  });

  it("names its domains in ontology order, unresolved last, with empty ones kept", () => {
    expect(graph.domains.at(-1)?.id).toBe("unresolved");
    const empty = graph.domains.filter((d) => d.families.length === 0).map((d) => d.id);
    expect(empty.sort()).toEqual(["efficiency", "robotics"]);
  });

  it("agrees with the build's name rule on every catalog name", () => {
    const doc = families as unknown as FamiliesDocument;
    const records = JSON.parse(readFileSync("data/benchmarks/record-families.json", "utf8")) as Record<
      string,
      [string, string]
    >;
    const atlas = JSON.parse(readFileSync("data/raw/atlas.json", "utf8")) as {
      benchmarks: { id: string; name: string }[];
    };
    for (const record of atlas.benchmarks) {
      if (doc.records?.[record.id]) continue;
      expect(familyKeyOf(record.name, doc.aliases), record.id).toBe(records[record.id][0]);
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
    expect(coverage.confirmed + coverage.unverified + coverage.rejected + coverage.undated).toBe(
      coverage.versions,
    );
    expect(coverage.versionFamilies).toBe(versionFamilies(graph).length);
    expect(coverage.checkedThrough).toMatch(/^\d{4}-\d{2}-\d{2}$/);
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
    expect(familyById("frontiermath")!.versions.map((v) => v.id)).toEqual(["v2"]);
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
          existence: { check: "confirmed", sourceUrl: "https://epoch.ai/frontiermath" },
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
    expect(fixture.nodes.some((n) => n.id === "version:frontiermath@v4")).toBe(false);
    expect(frontierMathNote(fixture)).toBeNull();
    // No curated order and no confirmed dates: no precedes edge.
    expect(fixture.edges.some((e) => e.type === "precedes" && e.source.startsWith("version:frontiermath"))).toBe(
      false,
    );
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
    expect(csv).not.toMatch(/(^|,)"=/m);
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
});

describe("bundling (SPEC §4.2)", () => {
  // Only the lazy Benchmark graph view may import the graph or families.json;
  // the palette and the view's simple page may load it through import().
  // A type-only import is erased at build time, so it is allowed anywhere.
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(join(dir, entry.name))
        : /\.(ts|tsx)$/.test(entry.name)
          ? [join(dir, entry.name)]
          : [],
    );

  it("is imported only by the lineage view, and by the palette and the simple graph page through import()", () => {
    for (const file of sources("src")) {
      if (file === join("src", "lib", "benchmarkGraph.ts")) continue;
      const text = readFileSync(file, "utf8");
      // Static imports and re-exports ("export { x } from", "export * from")
      // both pull the module into the importing chunk.
      const imports = [
        ...text.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/gm),
        ...text.matchAll(/^\s*import\s+()["']([^"']+)["']/gm),
      ]
        .filter((m) => /benchmarkGraph|benchmarks\/families\.json/.test(m[2]))
        .filter((m) => !m[1]);
      const dynamic = /import\(\s*["'][^"']*(benchmarkGraph|benchmarks\/families\.json)/.test(text);
      const lineageView = file.startsWith(join("src", "components", "lineage"));
      if (imports.length) expect(lineageView, file).toBe(true);
      if (dynamic)
        expect(
          lineageView ||
            file === join("src", "components", "CommandPalette.tsx") ||
            file === join("src", "story", "graph.tsx"),
          file,
        ).toBe(true);
    }
  });
});
