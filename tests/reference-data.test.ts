import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { atlas, benchmarks } from "../src/lib/catalog";
import { domains, ontologyFacets } from "../src/data/ontology";
import { releaseCaptureState } from "../src/lib/releaseCoverage";
import {
  AUTHOR_SOURCE,
  FIELD,
  chainSubsets,
  countWords,
  discoveryPartition,
  evidenceStatusPartition,
  facetCoverage,
  hubRecordCounts,
  leafCounts,
  plural,
  recordsWithoutLeaf,
  scoreRetrievalRange,
  snapshotDay,
  statusFieldLayout,
  unresolvedRecords,
} from "../src/lib/referenceData";

// The reference views print only what these functions derive. The numbers
// below are the 6 Sep 2026 catalog snapshot and the merged score files; if
// the data changes, these pins change with it, the views never need editing.

describe("evidence status", () => {
  it("counts every record once, strongest reference first", () => {
    const groups = evidenceStatusPartition();
    expect(groups.map((g) => [g.status, g.label, g.count])).toEqual([
      ["page-retrieved", "Page retrieved", 375],
      ["search-indexed-primary", "Search indexed", 80],
      ["source-linked", "Source linked", 6],
      ["report-only", "Report only", 66],
    ]);
    expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(benchmarks.length);
    expect(benchmarks.length).toBe(527);
    expect(groups.filter((g) => g.reportOnly).map((g) => g.status)).toEqual([
      "report-only",
    ]);
    // The same partition the snapshot's own statistics record.
    expect(Object.fromEntries(groups.map((g) => [g.status, g.count]))).toEqual(
      atlas.stats.verification_status,
    );
  });

  it("keeps a status it does not know instead of dropping it", () => {
    const odd = { ...benchmarks[0], verification_status: "archived-copy" };
    const groups = evidenceStatusPartition([...benchmarks.slice(1), odd]);
    expect(groups.at(-1)).toMatchObject({ status: "archived-copy", count: 1 });
    expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(527);
  });

  it("writes counts under ten in words", () => {
    expect(countWords(6)).toBe("six");
    expect(countWords(0)).toBe("zero");
    expect(countWords(10)).toBe("10");
    expect(countWords(2022)).toBe("2,022");
    expect(plural(1, "catalog record")).toBe("1 catalog record");
    expect(plural(527, "catalog record")).toBe("527 catalog records");
  });

  it("lays out one cell per record, side by side when the frame is wide", () => {
    const counts = evidenceStatusPartition().map((g) => g.count);
    for (const width of [260, 320, 540, 700, 860, 1000, 1112, 1400]) {
      const layout = statusFieldLayout(counts, width);
      layout.groups.forEach((group, i) => {
        // Every cell has a place and no row is empty.
        expect(group.columns * group.rows).toBeGreaterThanOrEqual(counts[i]);
        expect(group.columns * (group.rows - 1)).toBeLessThan(counts[i]);
        // A short row goes on top, so the rest are full.
        expect(group.lead).toBe(counts[i] % group.columns);
      });
      if (layout.mode === "row") {
        const used =
          layout.groups.reduce(
            (sum, g) =>
              sum + Math.max(FIELD.headMin, g.columns * FIELD.pitch - 2),
            0,
          ) +
          FIELD.groupGap * 3;
        expect(used).toBeLessThanOrEqual(width);
        expect(
          Math.max(...layout.groups.map((g) => g.rows)),
        ).toBeLessThanOrEqual(layout.rows);
      } else {
        for (const group of layout.groups)
          expect(group.columns * FIELD.pitch - 2).toBeLessThanOrEqual(width);
      }
    }
    expect(statusFieldLayout(counts, 1112).mode).toBe("row");
    expect(statusFieldLayout(counts, 320).mode).toBe("stack");
    // A wide frame takes the fewest rows that fit, so the field spans it
    // instead of stopping two thirds of the way across.
    for (const width of [1112, 1400, 1600]) {
      const layout = statusFieldLayout(counts, width);
      const used =
        layout.groups.reduce(
          (sum, g) =>
            sum + Math.max(FIELD.headMin, g.columns * FIELD.pitch - 2),
          0,
        ) +
        FIELD.groupGap * 3;
      const fewer = statusFieldLayout(counts, used - 1);
      expect(fewer.mode === "stack" || fewer.rows > layout.rows).toBe(true);
    }
    expect(statusFieldLayout(counts, 1600).rows).toBe(FIELD.minRows);
    expect(FIELD.minRows).toBeLessThanOrEqual(4);
  });
});

describe("ontology", () => {
  it("counts records for every one of the 122 leaves on one scale", () => {
    const leaves = leafCounts();
    expect(leaves).toHaveLength(122);
    expect(leaves.filter((leaf) => leaf.count === 0)).toHaveLength(33);
    const max = Math.max(...leaves.map((leaf) => leaf.count));
    expect(max).toBe(63);
    expect(leaves.find((leaf) => leaf.count === max)?.label).toBe(
      "Control, alignment & reliability",
    );
    // A leaf's count is the drill-down's row count.
    const frontend = leaves.find((leaf) => leaf.id === "coding.frontend")!;
    expect(frontend.count).toBe(
      benchmarks.filter((b) => b.classification.leaves.includes(frontend.id))
        .length,
    );
    expect(new Set(leaves.map((leaf) => leaf.domainId)).size).toBe(
      domains.length,
    );
    // Robotics has leaves but no records yet.
    expect(
      leaves
        .filter((leaf) => leaf.domainId === "robotics")
        .every((leaf) => leaf.count === 0),
    ).toBe(true);
  });

  it("finds the records no domain card shows", () => {
    expect(unresolvedRecords()).toHaveLength(5);
    const noLeaf = recordsWithoutLeaf();
    expect(noLeaf).toHaveLength(13);
    // Every unresolved record is among them; 8 others have a domain only.
    expect(unresolvedRecords().every((record) => noLeaf.includes(record))).toBe(
      true,
    );
    expect(
      noLeaf.filter((r) => r.classification.primaryDomain !== "unresolved"),
    ).toHaveLength(8);
  });

  it("gives every facet a coverage that sums to the catalog", () => {
    expect(ontologyFacets).toHaveLength(12);
    for (const facet of ontologyFacets) {
      const coverage = facetCoverage(facet.id);
      expect(coverage.total).toBe(527);
      expect(coverage.specified + coverage.unspecified).toBe(527);
      expect(coverage.values.some((v) => v.value === "unknown")).toBe(false);
      for (const value of coverage.values)
        expect(value.count).toBeLessThanOrEqual(coverage.specified);
    }
    expect(facetCoverage("interaction").unspecified).toBe(478);
    expect(facetCoverage("evaluation").unspecified).toBe(526);
    expect(facetCoverage("entityType").unspecified).toBe(0);
    expect(
      facetCoverage("interaction").values.find((v) => v.value === "tool-use")
        ?.count,
    ).toBe(38);
  });
});

describe("sources", () => {
  it("partitions all 527 records by where they were found", () => {
    const segments = discoveryPartition();
    expect(segments).toHaveLength(12);
    expect(segments.reduce((sum, s) => sum + s.count, 0)).toBe(527);
    expect(segments.at(-1)).toEqual({
      name: AUTHOR_SOURCE,
      count: 172,
      hub: false,
    });
    expect(segments[0]).toEqual({
      name: "Inspect Evals",
      count: 171,
      hub: true,
    });
    // Hubs largest first, ties by name.
    const hubs = segments.filter((s) => s.hub);
    for (let i = 1; i < hubs.length; i++)
      expect(
        hubs[i - 1].count > hubs[i].count ||
          (hubs[i - 1].count === hubs[i].count &&
            hubs[i - 1].name.localeCompare(hubs[i].name) < 0),
      ).toBe(true);
  });

  it("lists every hub, most without catalog records", () => {
    const hubs = hubRecordCounts();
    expect(hubs).toHaveLength(27);
    expect(hubs.filter((hub) => hub.count === 0)).toHaveLength(16);
    expect(hubs.filter((hub) => hub.count > 0)).toHaveLength(11);
    // Hub counts agree with the partition's hub segments.
    const partition = new Map(
      discoveryPartition().map((s) => [s.name, s.count]),
    );
    for (const hub of hubs.filter((hub) => hub.count > 0))
      expect(partition.get(hub.platform.name)).toBe(hub.count);
  });
});

describe("evidence chain", () => {
  it("prints subsets with remainders, never totals", () => {
    const chain = chainSubsets();
    expect(chain).toMatchObject({
      records: 527,
      mentionedRecords: 177,
      mentions: 288,
      reportsWithRows: 13,
      reportsTotal: 15,
      scoreObservations: 2022,
      observationsOnLinkedBenchmarks: 1084,
      benchmarksLinked: 165,
      benchmarksTotal: 316,
    });
    // Each remainder is the total minus its subset, and never negative.
    expect(chain.records - chain.mentionedRecords).toBe(350);
    expect(chain.reportsTotal - chain.reportsWithRows).toBe(
      chain.uncountedReports.length,
    );
    expect(chain.scoreObservations - chain.observationsOnLinkedBenchmarks).toBe(
      938,
    );
    expect(chain.benchmarksTotal - chain.benchmarksLinked).toBe(151);
    expect(chain.mentions).toBe(atlas.stats.release_benchmark_mentions);
  });

  it("names each report without rows in its own record's words", () => {
    const { uncountedReports } = chainSubsets();
    expect(uncountedReports).toEqual([
      {
        name: "Qwen3.8-Max-0902",
        words: "No benchmark table on the retrieved page",
      },
      {
        name: "DeepSeek V4 Flash Vision Exp",
        words:
          "Not in the 6 Sep 2026 catalog crosswalk · 33 cells in Model scores",
      },
    ]);
    for (const report of uncountedReports) {
      const state = releaseCaptureState(report.name);
      expect(state.state).not.toBe("captured");
      expect(report.words).not.toMatch(/not captured/i);
    }
  });

  it("dates the snapshot and the score layer from their own records", () => {
    expect(snapshotDay()).toBe("6 Sep 2026");
    expect(scoreRetrievalRange()).toBe("7–12 Sep 2026");
  });
});

describe("ReferenceViews.tsx", () => {
  it("types no count or date the data already holds", () => {
    const source = readFileSync("src/components/ReferenceViews.tsx", "utf8");
    for (const literal of ["527", "14 ", "27 ", "66", "2026-09-06"])
      expect(source, `literal ${JSON.stringify(literal)}`).not.toContain(
        literal,
      );
    // Nor spelled-out dates of the snapshot or the score collection.
    expect(source).not.toMatch(/September \d/);
    expect(source).not.toMatch(/\b(?:6|06|7|12) Sep(?:tember)? 2026\b/);
  });
});
