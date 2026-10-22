import { describe, expect, it } from "vitest";
import { committedInputs, deriveGraph, lineageGraph } from "../src/lib/benchmarkGraph";
import {
  CENTER,
  HIT,
  MIN_GRAPH_PX,
  layoutDigest,
  layoutDomainBoard,
  layoutFamily,
  layoutUniverse,
  nextTarget,
  sectorsOf,
  universeTargets,
  universeVisibility,
  VIEW,
} from "../src/lib/lineageLayout";

// The graph's layout is deterministic, keeps every node in its sector, gives
// focusable nodes room for a 24px target, and never moves under a filter.

const graph = lineageGraph();

const angleIn = (angle: number, start: number, end: number) => {
  let a = angle;
  while (a < start - 180) a += 360;
  while (a > start + 180) a -= 360;
  return a >= start - 1e-6 && a <= end + 1e-6;
};

describe("layoutUniverse", () => {
  it("is deterministic (same digest from a fresh derivation)", () => {
    const a = layoutUniverse(graph);
    const b = layoutUniverse(deriveGraph(committedInputs()));
    expect(layoutDigest(a)).toBe(layoutDigest(b));
    expect(layoutDigest(a)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("lays out sectors from −90° in ontology order, 2° apart, 6° for an empty domain", () => {
    const sectors = sectorsOf(graph);
    expect(sectors[0].start).toBe(-90);
    expect(sectors.map((s) => s.domain)).toEqual(graph.domains.map((d) => d.id));
    for (let i = 1; i < sectors.length; i += 1)
      expect(sectors[i].start - sectors[i - 1].end).toBeCloseTo(2, 1);
    for (const sector of sectors.filter((s) => s.empty)) expect(sector.end - sector.start).toBeCloseTo(6, 1);
    const last = sectors.at(-1)!;
    expect(last.end + 2).toBeCloseTo(270, 0);
  });

  it("keeps every family inside its sector and the radius band", () => {
    const layout = layoutUniverse(graph);
    const sectors = new Map(layout.sectors.map((s) => [s.domain, s]));
    expect(layout.families).toHaveLength(graph.families.length);
    for (const family of layout.families) {
      const sector = sectors.get(family.domain)!;
      const radius = Math.hypot(family.x - CENTER, family.y - CENTER);
      expect(radius, family.id).toBeGreaterThanOrEqual(169.9);
      expect(radius, family.id).toBeLessThanOrEqual(490.1);
      const angle = (Math.atan2(family.y - CENTER, family.x - CENTER) * 180) / Math.PI;
      expect(angleIn(angle, sector.start, sector.end), family.id).toBe(true);
    }
  });

  it("gives every L0 focusable node a 24px target clear of the others, even at the narrowest graph", () => {
    // The view box is 1000 units; the graph is drawn from 700px wide, so a
    // hit target in units must be at least 24 × 1000 / 700 to stay 24px.
    expect((HIT * MIN_GRAPH_PX) / VIEW).toBeGreaterThanOrEqual(24);
    const layout = layoutUniverse(graph);
    const focusable = layout.families.filter((f) => f.focusable);
    expect(focusable.length).toBeGreaterThan(50);
    for (let i = 0; i < focusable.length; i += 1)
      for (let j = i + 1; j < focusable.length; j += 1) {
        const a = focusable[i],
          b = focusable[j];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        expect(distance, `${a.id} / ${b.id}`).toBeGreaterThanOrEqual(HIT);
      }
  });

  it("draws bead chains for multi-version families, 11 units apart", () => {
    const layout = layoutUniverse(graph);
    const beads = layout.beads.filter((b) => b.familyId === "terminal-bench");
    expect(beads.map((b) => b.versionId)).toEqual(["2.0", "2.1", "3.0", "4.0"]);
    for (let i = 1; i < beads.length; i += 1)
      expect(Math.hypot(beads[i].x - beads[i - 1].x, beads[i].y - beads[i - 1].y)).toBeCloseTo(11, 0);
    expect(layout.links.filter((l) => l.from.startsWith("version:terminal-bench@"))).toHaveLength(3);
    // 2.0, 3.0 and 4.0 have confirmed dates (filled); 2.1 rests on one source (hollow).
    expect(beads.map((b) => b.fill)).toEqual(["filled", "hollow", "filled", "filled"]);
  });

  it("never moves a position under a filter", () => {
    const layout = layoutUniverse(graph);
    const before = layoutDigest(layout);
    const filters = [
      { domains: ["agents"] },
      { showSingles: false },
      { showTracks: false, showImplementations: false },
      { focus: "terminal-bench" },
    ];
    for (const filter of filters) {
      const ink = universeVisibility(layout, filter);
      expect(ink.size).toBeGreaterThan(0);
      expect(layoutDigest(layout)).toBe(before);
    }
    const ink = universeVisibility(layout, { domains: ["agents"] });
    expect(ink.get("terminal-bench")?.opacity).toBe(1);
    expect(ink.get("hle")?.opacity).toBe(0.35);
    expect(universeVisibility(layout, { showSingles: false }).get("drugdiscoverybench")?.visible).toBe(false);
  });

  it("runs inside its time budget, once per graph", () => {
    const fresh = deriveGraph(committedInputs());
    const start = performance.now();
    const layout = layoutUniverse(fresh);
    expect(performance.now() - start).toBeLessThan(200);
    expect(layoutUniverse(fresh)).toBe(layout);
  });
});

describe("boards, family diagrams and keys", () => {
  it("gives each family a board row of at least 36 units, multi-version first", () => {
    const board = layoutDomainBoard(graph, "agents");
    expect(board.rows[0].familyId).toBe("terminal-bench");
    for (const row of board.rows) expect(row.height).toBeGreaterThanOrEqual(36);
    const chain = board.rows[0].chain;
    expect(chain[1].x - chain[0].x).toBe(64);
  });

  it("layers a family: versions, then tracks, then ports, related on the side", () => {
    const tb = graph.families.find((f) => f.id === "terminal-bench")!;
    const layout = layoutFamily(tb);
    const rows = (row: number) => layout.nodes.filter((n) => n.row === row);
    expect(rows(0).map((n) => n.label)).toEqual(["2.0", "2.1", "3.0", "4.0"]);
    expect(rows(2).length).toBe(tb.implementations.length);
    expect(layout.links.filter((l) => l.relation === "precedes")).toHaveLength(3);
    expect(layout.links.find((l) => l.relation === "derived-from")?.stroke).toBe("dash-dot");
    expect(rows(3).some((n) => n.kind === "related")).toBe(true);
  });

  it("moves between targets by arrow keys in visual order", () => {
    const targets = universeTargets(layoutUniverse(graph));
    const first = targets[0];
    expect(nextTarget("Home", targets[3].id, targets)).toBe(first);
    expect(nextTarget("End", first.id, targets)).toBe(targets.at(-1));
    const right = nextTarget("ArrowRight", first.id, targets);
    if (right) expect(right.x).toBeGreaterThan(first.x);
    expect(nextTarget("a", first.id, targets)).toBeUndefined();
  });
});
