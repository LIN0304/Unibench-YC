import { describe, expect, it } from "vitest";
import { benchmarks, byId, exportCsv, exportJson } from "../src/lib/catalog";
import type { Benchmark } from "../src/lib/catalog";
import {
  buildObservatoryLayout,
  filterObservatoryRecords,
  nextObservatorySelection,
  projectObservatoryPoint,
  interpolateObservatoryAngle,
} from "../src/lib/observatory";
import type { ObservatoryMode } from "../src/lib/observatory";

const layout = buildObservatoryLayout(benchmarks);
const modes: ObservatoryMode[] = ["atlas", "helix", "matrix", "evidence"];

describe("kinetic observatory source integrity", () => {
  it("places all supplied evidence statuses on separate categorical planes without inventing confidence", () => {
    expect(
      Object.fromEntries(
        layout.evidenceLayers.map((layer) => [layer.id, layer.count]),
      ),
    ).toEqual({
      "page-retrieved": 375,
      "search-indexed-primary": 80,
      "source-linked": 6,
      "report-only": 66,
    });
    expect(
      layout.evidenceLayers.reduce((sum, layer) => sum + layer.count, 0),
    ).toBe(527);
    for (const node of layout.nodes) {
      expect(node.evidence).toBe(byId.get(node.id)!.verification_status);
      expect(node.positions.evidence[1]).toBe(
        layout.evidenceLayers.find((layer) => layer.id === node.evidence)!
          .height,
      );
    }
    const fixture = {
      ...benchmarks[0],
      id: "unknown-evidence",
      verification_status: "not-reviewed",
    };
    const unknown = buildObservatoryLayout([fixture]);
    expect(
      unknown.evidenceLayers.find((layer) => layer.id === "not-reviewed"),
    ).toMatchObject({ count: 1, label: "not-reviewed" });
    expect(unknown.nodes).toHaveLength(1);
  });
  it("retains every catalog ID once in every geometry without invented points", () => {
    expect(layout.nodes).toHaveLength(527);
    expect(new Set(layout.nodes.map((node) => node.id))).toEqual(
      new Set(benchmarks.map((record) => record.id)),
    );
    expect(layout.groups.reduce((sum, group) => sum + group.count, 0)).toBe(
      527,
    );
    for (const node of layout.nodes) {
      expect(node.domain).toBe(byId.get(node.id)!.classification.primaryDomain);
      for (const mode of modes)
        expect(node.positions[mode].every(Number.isFinite)).toBe(true);
    }
    for (const mode of modes)
      expect(
        new Set(layout.nodes.map((node) => node.positions[mode].join(",")))
          .size,
      ).toBe(527);
  });

  it("has deterministic geometry independent of incoming record order", () => {
    expect(buildObservatoryLayout([...benchmarks].reverse())).toEqual(layout);
    const relevantIds = new Set(
      filterObservatoryRecords(benchmarks, "", "coding").map(
        (record) => record.id,
      ),
    );
    const positionsBefore = layout.nodes.filter((node) =>
      relevantIds.has(node.id),
    );
    const positionsAfter = buildObservatoryLayout(benchmarks).nodes.filter(
      (node) => relevantIds.has(node.id),
    );
    expect(positionsAfter).toEqual(positionsBefore);
  });

  it("preserves unresolved identities and report-only evidence separately", () => {
    expect(
      layout.groups.find((group) => group.id === "unresolved")?.count,
    ).toBe(5);
    expect(
      layout.nodes
        .filter((node) => node.reportOnly)
        .map((node) => node.id)
        .sort(),
    ).toEqual(
      benchmarks
        .filter((record) => record.verification_status === "report-only")
        .map((record) => record.id)
        .sort(),
    );
    const fixture: Benchmark = {
      ...benchmarks[0],
      id: "unknown-fixture",
      classification: {
        ...benchmarks[0].classification,
        primaryDomain: "new-domain",
      },
    };
    const unknown = buildObservatoryLayout([fixture]);
    expect(unknown.nodes).toHaveLength(1);
    expect(
      unknown.groups.find((group) => group.id === "new-domain"),
    ).toMatchObject({ count: 1, label: "new-domain" });
    expect(buildObservatoryLayout([]).nodes).toEqual([]);
  });

  it("filters by all words and primary domain without changing raw records", () => {
    expect(filterObservatoryRecords(benchmarks, "", "")).toHaveLength(527);
    const results = filterObservatoryRecords(benchmarks, "swe bench", "coding");
    expect(results.length).toBeGreaterThan(0);
    expect(
      results.every(
        (record) => record.classification.primaryDomain === "coding",
      ),
    ).toBe(true);
    expect(
      filterObservatoryRecords(benchmarks, "no-such-record-xyz123", ""),
    ).toEqual([]);
    expect(filterObservatoryRecords(benchmarks, "", "unresolved")).toHaveLength(
      5,
    );
    expect(results.every((record) => byId.get(record.id) === record)).toBe(
      true,
    );
  });

  it("exports the whole selected dataset and full original fields without turning missing scores into zeros", () => {
    const full = JSON.parse(exportJson(benchmarks));
    expect(full.count).toBe(527);
    expect(full.benchmarks).toEqual(benchmarks);
    expect(full.benchmarks[0]).toHaveProperty("classification");
    expect(full.crosswalk.length).toBeGreaterThan(0);
    expect(exportCsv(benchmarks).split("\r\n")).toHaveLength(528);
  });
});

describe("observatory interaction geometry", () => {
  it("recenters through the shortest rotation after long orbits and wraparound", () => {
    const from = Math.PI * 12 + 0.2;
    expect(interpolateObservatoryAngle(from, -0.2, 1) - from).toBeCloseTo(-0.4);
    expect(
      interpolateObservatoryAngle(Math.PI - 0.01, -Math.PI + 0.01, 1),
    ).toBeCloseTo(Math.PI + 0.01);
    expect(interpolateObservatoryAngle(0, Math.PI * 2 - 0.4, 0.5)).toBeCloseTo(
      -0.2,
    );
  });
  it("keeps every default projection finite and within the full desktop instrument", () => {
    for (const mode of modes)
      for (const node of layout.nodes) {
        const point = projectObservatoryPoint(
          node.positions[mode],
          mode === "matrix" ? 0 : -0.2,
          -0.09,
          900,
          560,
        );
        expect(
          Number.isFinite(point.x) &&
            Number.isFinite(point.y) &&
            Number.isFinite(point.depth),
        ).toBe(true);
        expect(point.x).toBeGreaterThan(0);
        expect(point.x).toBeLessThan(900);
        expect(point.y).toBeGreaterThan(0);
        expect(point.y).toBeLessThan(560);
      }
  });

  it("supports keyboard wraparound, direct first/last selection, empty filters and filtered-out selections", () => {
    expect(nextObservatorySelection(["a", "b", "c"], "c", "ArrowRight")).toBe(
      "a",
    );
    expect(nextObservatorySelection(["a", "b", "c"], "a", "ArrowLeft")).toBe(
      "c",
    );
    expect(nextObservatorySelection(["a", "b", "c"], "b", "Home")).toBe("a");
    expect(nextObservatorySelection(["a", "b", "c"], "b", "End")).toBe("c");
    expect(nextObservatorySelection([], "a", "ArrowRight")).toBe("");
    expect(["a", "b"]).toContain(
      nextObservatorySelection(["a", "b"], "outside", "ArrowRight"),
    );
  });
});
