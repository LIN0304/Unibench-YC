import { describe, expect, it } from "vitest";
import {
  committedInputs,
  deriveGraph,
  lineageGraph,
} from "../src/lib/benchmarkGraph";
import { domains } from "../src/data/ontology";
import { SliceQueue } from "../src/components/lineage/lineageState";
import {
  ARC_R,
  BEAD_R,
  CENTER,
  DIM,
  HIT,
  LABEL_BUCKETS,
  MIN_GRAPH_PX,
  RELATION_WORDS,
  VIEW_MIN,
  VIEW_SPAN,
  labelBucket,
  layoutDigest,
  layoutDomainBoard,
  layoutFamily,
  layoutUniverse,
  nextTarget,
  placeLabels,
  ringTarget,
  sectorsOf,
  universeBuild,
  universeTargets,
  universeVisibility,
  type UniverseLayout,
} from "../src/lib/lineageLayout";

// The graph's layout is deterministic, keeps every node in its sector, gives
// focusable nodes room for a 24px target, lays version chains inward without
// a clash, places labels that never touch, and never moves under a filter.

const graph = lineageGraph();

const angleIn = (angle: number, start: number, end: number) => {
  let a = angle;
  while (a < start - 180) a += 360;
  while (a > start + 180) a -= 360;
  return a >= start - 1e-6 && a <= end + 1e-6;
};
const reach = (f: UniverseLayout["families"][number]) =>
  f.focusable ? Math.max(f.r, HIT / 2) : f.r;
const names = new Map(graph.families.map((f) => [f.id, f.label]));
const shortNames = new Map([
  ...domains.map((d) => [d.id, d.shortLabel] as const),
  ["unresolved", "Not yet placed"],
]);

describe("layoutUniverse", () => {
  it("is deterministic (same digest from a fresh derivation), and records the digest", () => {
    const a = layoutUniverse(graph);
    const b = layoutUniverse(deriveGraph(committedInputs()));
    expect(layoutDigest(a)).toBe(layoutDigest(b));
    // The digest changed with the precedes fix, the −120 … 1,120 view box
    // (HIT 35 → 43) and the inward chains (rebuilt SPEC §3.2, A-U16-3).
    expect(layoutDigest(a)).toBe("a075c3a3");
  });

  it("lays out in one step per sector, then the chains, and the steps give the one-shot layout", () => {
    const fresh = deriveGraph(committedInputs());
    const build = universeBuild(fresh);
    const sectors = build.steps.map((s) => s.sector);
    expect(sectors.filter((s) => s !== null)).toEqual(
      fresh.domains.map((d) => d.id),
    );
    expect(new Set(sectors.filter(Boolean)).size).toBe(fresh.domains.length);
    expect(sectors.at(-1)).toBeNull();
    expect(sectors.filter((s) => s === null)).toHaveLength(1);
    for (const step of build.steps) step.run();
    const stepped = build.result();
    expect(layoutDigest(stepped)).toBe(layoutDigest(layoutUniverse(graph)));
    // The cached layout is the one the steps built.
    expect(layoutUniverse(fresh)).toBe(stepped);
  });

  it("lays out sectors from −90° in ontology order, 2° apart, 6° for an empty domain", () => {
    const sectors = sectorsOf(graph);
    expect(sectors[0].start).toBe(-90);
    expect(sectors.map((s) => s.domain)).toEqual(
      graph.domains.map((d) => d.id),
    );
    for (let i = 1; i < sectors.length; i += 1)
      expect(sectors[i].start - sectors[i - 1].end).toBeCloseTo(2, 1);
    for (const sector of sectors.filter((s) => s.empty))
      expect(sector.end - sector.start).toBeCloseTo(6, 1);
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
      const angle =
        (Math.atan2(family.y - CENTER, family.x - CENTER) * 180) / Math.PI;
      expect(angleIn(angle, sector.start, sector.end), family.id).toBe(true);
    }
  });

  it("gives every L0 focusable node a 24px target clear of the others, even at the narrowest graph", () => {
    // The view box is 1,240 units; the graph is drawn from 700px wide, so a
    // hit target in units must be at least 24 × 1240 / 700 to stay 24px.
    expect(VIEW_SPAN).toBe(1240);
    expect(HIT).toBe(43);
    expect((HIT * MIN_GRAPH_PX) / VIEW_SPAN).toBeGreaterThanOrEqual(24);
    const layout = layoutUniverse(graph);
    const focusable = layout.families.filter((f) => f.focusable);
    expect(focusable.length).toBeGreaterThan(50);
    // Every pair is checked; the ones that fail are named (one assertion for
    // the whole set keeps tens of thousands of pairs quick to check).
    const crowded: string[] = [];
    for (let i = 0; i < focusable.length; i += 1)
      for (let j = i + 1; j < focusable.length; j += 1) {
        const a = focusable[i],
          b = focusable[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < HIT)
          crowded.push(`${a.id} / ${b.id}`);
      }
    expect(crowded).toEqual([]);
    // No two family discs touch.
    const touching: string[] = [];
    for (let i = 0; i < layout.families.length; i += 1)
      for (let j = i + 1; j < layout.families.length; j += 1) {
        const a = layout.families[i],
          b = layout.families[j];
        if (!(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r))
          touching.push(`${a.id} / ${b.id}`);
      }
    expect(touching).toEqual([]);
  });

  it("draws exactly the 14 precedes links of the graph, never CyberSecEval 4 → 1", () => {
    const layout = layoutUniverse(graph);
    const precedes = graph.edges.filter((e) => e.type === "precedes");
    expect(precedes).toHaveLength(14);
    expect(layout.links.map((l) => `${l.from}>${l.to}`).sort()).toEqual(
      precedes.map((e) => `${e.source}>${e.target}`).sort(),
    );
    expect(
      layout.links.some(
        (l) =>
          l.from === "version:cyberseceval@4" &&
          l.to === "version:cyberseceval@1",
      ),
    ).toBe(false);
    const cyber = layout.beads.filter((b) => b.familyId === "cyberseceval");
    expect(cyber.find((b) => b.versionId === "1")).toMatchObject({
      onChain: false,
      sourcedOnly: true,
      fill: "filled",
    });
  });

  it("runs each chain inward along the radius, HIT apart, clear of every other family and chain", () => {
    const layout = layoutUniverse(graph);
    expect(layout.beads).toHaveLength(23);
    const byFamily = new Map<string, typeof layout.beads>();
    for (const bead of layout.beads)
      byFamily.set(bead.familyId, [
        ...(byFamily.get(bead.familyId) ?? []),
        bead,
      ]);
    expect(byFamily.size).toBe(8);
    for (const [id, beads] of byFamily) {
      const point = layout.families.find((f) => f.id === id)!;
      const pointR = Math.hypot(point.x - CENTER, point.y - CENTER);
      let last = pointR;
      beads.forEach((bead, i) => {
        // Inward: each bead nearer the centre than the one before.
        const r = Math.hypot(bead.x - CENTER, bead.y - CENTER);
        expect(r, `${bead.nodeId}`).toBeLessThan(last);
        last = r;
        // Along the radius (within the ±4° a chain may turn).
        const toCentre = Math.atan2(CENTER - point.y, CENTER - point.x);
        const along = Math.atan2(bead.y - point.y, bead.x - point.x);
        let turn = ((along - toCentre) * 180) / Math.PI;
        while (turn > 180) turn -= 360;
        while (turn < -180) turn += 360;
        expect(Math.abs(turn), bead.nodeId).toBeLessThanOrEqual(4.01);
        if (i > 0) {
          const prev = beads[i - 1];
          expect(
            Math.hypot(bead.x - prev.x, bead.y - prev.y),
            bead.nodeId,
          ).toBeCloseTo(HIT, 0);
        }
        // None inside a family disc (its own included).
        for (const family of layout.families)
          expect(
            Math.hypot(bead.x - family.x, bead.y - family.y),
            `${bead.nodeId} in ${family.id}`,
          ).toBeGreaterThan(family.r + BEAD_R);
        // No bead's hit circle over another family's reach or another chain's bead.
        for (const family of layout.families)
          if (family.id !== id)
            expect(
              Math.hypot(bead.x - family.x, bead.y - family.y),
              `${bead.nodeId} near ${family.id}`,
            ).toBeGreaterThanOrEqual(HIT / 2 + reach(family));
        for (const other of layout.beads)
          if (other.familyId !== id)
            expect(
              Math.hypot(bead.x - other.x, bead.y - other.y),
              `${bead.nodeId} near ${other.nodeId}`,
            ).toBeGreaterThanOrEqual(HIT);
      });
    }
    // Each link is at least 24 px long at the narrowest graph.
    for (const link of layout.links)
      expect(
        (Math.hypot(link.x2 - link.x1, link.y2 - link.y1) * MIN_GRAPH_PX) /
          VIEW_SPAN,
      ).toBeGreaterThanOrEqual(24);
    // Terminal-Bench: 2.0, 3.0 and 4.0 confirmed (filled); 2.1 rests on one source (hollow).
    const tb = byFamily.get("terminal-bench")!;
    expect(tb.map((b) => b.versionId)).toEqual(["2.0", "2.1", "3.0", "4.0"]);
    expect(tb.map((b) => b.fill)).toEqual([
      "filled",
      "hollow",
      "filled",
      "filled",
    ]);
    // The chains reach into the empty centre and stop short of it.
    const innermost = Math.min(
      ...layout.beads.map((b) => Math.hypot(b.x - CENTER, b.y - CENTER)),
    );
    expect(innermost).toBeGreaterThan(40);
  });

  it("keeps the sector arcs and every label plate inside the view box", () => {
    const layout = layoutUniverse(graph);
    expect(VIEW_MIN).toBe(-120);
    expect(CENTER - ARC_R).toBeGreaterThan(VIEW_MIN);
    expect(CENTER + ARC_R).toBeLessThan(VIEW_MIN + VIEW_SPAN);
    for (const bucket of LABEL_BUCKETS) {
      const labels = placeLabels(layout, names, bucket, shortNames);
      expect(labels.plates.map((p) => p.id).sort(), `${bucket}`).toEqual(
        layout.sectors
          .filter((s) => !s.empty)
          .map((s) => `domain:${s.domain}`)
          .sort(),
      );
      for (const box of [...labels.plates, ...labels.labels]) {
        expect(
          box.x - box.width / 2,
          `${box.id} @${bucket}`,
        ).toBeGreaterThanOrEqual(VIEW_MIN);
        expect(
          box.y - box.height / 2,
          `${box.id} @${bucket}`,
        ).toBeGreaterThanOrEqual(VIEW_MIN);
        expect(
          box.x + box.width / 2,
          `${box.id} @${bucket}`,
        ).toBeLessThanOrEqual(VIEW_MIN + VIEW_SPAN);
        expect(
          box.y + box.height / 2,
          `${box.id} @${bucket}`,
        ).toBeLessThanOrEqual(VIEW_MIN + VIEW_SPAN);
      }
    }
  });

  it("places labels at 700, 840 and 1,000 px that never touch each other or a mark, at 12 px", () => {
    const layout = layoutUniverse(graph);
    for (const px of [700, 840, 1000]) {
      const bucket = labelBucket(px);
      expect(bucket).toBe(px);
      const { labels, plates, fontSize } = placeLabels(
        layout,
        names,
        bucket,
        shortNames,
      );
      // 12 px rendered at the bucket's width.
      expect((fontSize * px) / VIEW_SPAN).toBeCloseTo(12, 1);
      // Every pair is checked; the ones that fail are named.
      const boxes = [...plates, ...labels];
      const overlapping: string[] = [];
      for (let i = 0; i < boxes.length; i += 1)
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i],
            b = boxes[j];
          const apart =
            Math.abs(a.x - b.x) * 2 >= a.width + b.width ||
            Math.abs(a.y - b.y) * 2 >= a.height + b.height;
          if (!apart) overlapping.push(`${a.id} × ${b.id} @${px}`);
        }
      expect(overlapping).toEqual([]);
      const marks = [
        ...layout.families.map((f) => ({ id: f.id, x: f.x, y: f.y, r: f.r })),
        ...layout.beads.map((b) => ({
          id: b.nodeId,
          x: b.x,
          y: b.y,
          r: BEAD_R,
        })),
      ];
      const covering: string[] = [];
      for (const label of labels)
        for (const mark of marks) {
          const nx = Math.min(
            Math.max(mark.x, label.x - label.width / 2),
            label.x + label.width / 2,
          );
          const ny = Math.min(
            Math.max(mark.y, label.y - label.height / 2),
            label.y + label.height / 2,
          );
          if (!(Math.hypot(nx - mark.x, ny - mark.y) >= mark.r))
            covering.push(`${label.id} × ${mark.id} @${px}`);
        }
      expect(covering).toEqual([]);
      // The multi-version families come first, so most of them get a label.
      expect(labels.length).toBeGreaterThan(10);
    }
    expect(labelBucket(842)).toBe(840);
    expect(labelBucket(1190)).toBe(1190);
    expect(labelBucket(5000)).toBe(1190);
  });

  it("never moves a position under a filter: filters dim to .55, never hide", () => {
    const layout = layoutUniverse(graph);
    const before = layoutDigest(layout);
    const filters = [
      { domains: ["agents"] },
      { showSingles: false },
      { onlyVersions: true },
      { focus: "terminal-bench" },
    ];
    for (const filter of filters) {
      const ink = universeVisibility(layout, filter);
      expect(ink.size).toBeGreaterThan(0);
      for (const value of ink.values()) {
        expect(value.visible).toBe(true);
        expect([1, DIM]).toContain(value.opacity);
      }
      expect(layoutDigest(layout)).toBe(before);
    }
    expect(DIM).toBe(0.55);
    const ink = universeVisibility(layout, { domains: ["agents"] });
    expect(ink.get("terminal-bench")?.opacity).toBe(1);
    expect(ink.get("hle")?.opacity).toBe(DIM);
    expect(
      universeVisibility(layout, { showSingles: false }).get(
        "drugdiscoverybench",
      )?.opacity,
    ).toBe(DIM);
    const versionsOnly = universeVisibility(layout, { onlyVersions: true });
    expect(
      layout.families.filter((f) => versionsOnly.get(f.id)?.opacity === 1),
    ).toHaveLength(8);
    // A bead follows its family.
    expect(versionsOnly.get("version:terminal-bench@2.1")?.opacity).toBe(1);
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

  it("layers a family: versions, then tracks, then ports, related and member records on the side", () => {
    const tb = graph.families.find((f) => f.id === "terminal-bench")!;
    const layout = layoutFamily(tb, graph);
    const kind = (k: string) => layout.nodes.filter((n) => n.kind === k);
    expect(kind("version").map((n) => n.label)).toEqual([
      "2.0",
      "2.1",
      "3.0",
      "4.0",
    ]);
    expect(kind("implementation")).toHaveLength(tb.implementations.length);
    expect(layout.links.filter((l) => l.relation === "precedes")).toHaveLength(
      3,
    );
    expect(
      layout.links.find((l) => l.relation === "derived-from")?.stroke,
    ).toBe("dash-dot");
    expect(kind("related")).toHaveLength(1);
    // The hub record hangs on the family itself: a member record, never "version of".
    expect(kind("members")[0].records).toEqual(["B0126"]);
    expect(RELATION_WORDS.member).toBe("member record");
    expect(Object.values(RELATION_WORDS)).not.toContain("version of");
  });

  it("links an L2 diagram's versions only by the graph's precedes edges (CyberSecEval: 2 → 3 → 4, 1 apart)", () => {
    const cyber = graph.families.find((f) => f.id === "cyberseceval")!;
    const layout = layoutFamily(cyber, graph);
    expect(
      layout.links
        .filter((l) => l.relation === "precedes")
        .map((l) => `${l.from.split("@")[1]}>${l.to.split("@")[1]}`),
    ).toEqual(["2>3", "3>4"]);
  });

  it("wraps loose ports into rows of at most 6 and words every edge", () => {
    const widest = [...graph.families].sort(
      (a, b) =>
        b.implementations.length +
        b.tracks.length -
        (a.implementations.length + a.tracks.length),
    )[0];
    const layout = layoutFamily(widest, graph);
    const rows = new Map<number, number>();
    for (const node of layout.nodes.filter(
      (n) => n.kind === "implementation" || n.kind === "track",
    ))
      rows.set(node.y, (rows.get(node.y) ?? 0) + 1);
    for (const count of rows.values()) expect(count).toBeLessThanOrEqual(6);
    expect(layout.width).toBeLessThan(1400);
    for (const link of layout.links)
      expect(RELATION_WORDS[link.relation], link.relation).toBeTruthy();
    // A variant-of track has its own word, not the track-of stroke.
    const withVariant = graph.families.find((f) =>
      f.tracks.some((t) => t.relation === "variant-of"),
    )!;
    const variant = layoutFamily(withVariant, graph).links.find(
      (l) => l.relation === "variant-of",
    );
    expect(variant?.stroke).toBe("dashed-6-3");
    expect(RELATION_WORDS["variant-of"]).toBe("variant of");
  });

  it("moves between targets by arrow keys in visual order", () => {
    const targets = universeTargets(layoutUniverse(graph));
    const first = targets[0];
    expect(nextTarget("Home", targets[3].id, targets)).toBe(first);
    expect(nextTarget("End", first.id, targets)).toBe(targets.at(-1));
    const right = nextTarget("ArrowRight", first.id, targets);
    if (right) expect(right.x).toBeGreaterThan(first.x);
    expect(nextTarget("a", first.id, targets)).toBeUndefined();
    // Sectors first (13 with families), then the focusable families.
    expect(targets.filter((t) => t.id.startsWith("domain:"))).toHaveLength(13);
    expect(targets.filter((t) => t.id.startsWith("family:"))).toHaveLength(64);
  });

  it("walks the Universe as a ring of domains holding their families", () => {
    const targets = universeTargets(layoutUniverse(graph));
    const sectors = targets.filter((t) => t.sector);
    // Right from the first sector is the next sector clockwise (Software
    // engineering, then Agentic execution), and Left wraps to the last.
    expect(sectors[0].id).toBe("domain:coding");
    expect(ringTarget("ArrowRight", sectors[0].id, targets)?.id).toBe(
      "domain:agents",
    );
    expect(ringTarget("ArrowLeft", sectors[0].id, targets)?.id).toBe(
      sectors.at(-1)!.id,
    );
    // Down enters the sector's families; Up comes back out to the sector.
    const inside = ringTarget("ArrowDown", "domain:agents", targets)!;
    expect(inside.sector).toBe(false);
    expect(inside.group).toBe("agents");
    expect(ringTarget("ArrowUp", inside.id, targets)?.id).toBe("domain:agents");
    // Along the families, Right stays inside the domain and wraps there.
    const agents = targets.filter((t) => !t.sector && t.group === "agents");
    expect(agents.length).toBeGreaterThan(1);
    expect(ringTarget("ArrowRight", agents.at(-1)!.id, targets)?.id).toBe(
      agents[0].id,
    );
    expect(ringTarget("End", agents[0].id, targets)?.id).toBe(
      agents.at(-1)!.id,
    );
    expect(ringTarget("Home", sectors[4].id, targets)?.id).toBe(sectors[0].id);
    expect(ringTarget("ArrowUp", sectors[0].id, targets)).toBeNull();
    expect(ringTarget("a", sectors[0].id, targets)).toBeUndefined();
    // Every target is reachable: each sector by Right, each family by Down then Right.
    const seen = new Set<string>();
    let at = sectors[0].id;
    for (let i = 0; i < sectors.length; i += 1) {
      seen.add(at);
      let inner = ringTarget("ArrowDown", at, targets);
      for (let j = 0; inner && !seen.has(inner.id); j += 1) {
        seen.add(inner.id);
        inner = ringTarget("ArrowRight", inner.id, targets);
      }
      at = ringTarget("ArrowRight", at, targets)!.id;
    }
    expect(seen.size).toBe(targets.length);
  });
});

describe("the staged arrival's slice queue", () => {
  // The view spreads its work over short background slices (lineageState.ts).
  // Order and completion only: no wall-clock assertion here (SPEC R-19).
  const settle = async (done: () => boolean) => {
    for (let i = 0; i < 500 && !done(); i += 1)
      await new Promise((r) => setTimeout(r, 2));
  };

  it("runs jobs in order, resumes a job with more to do, and finishes one at once on demand", async () => {
    const g = globalThis as { window?: unknown };
    const had = "window" in g;
    const saved = g.window;
    // Neither scheduler.postTask nor requestIdleCallback here: plain timers.
    g.window = { setTimeout, clearTimeout };
    try {
      const log: string[] = [];
      let left = 5;
      const q = new SliceQueue(() => log.push("drained"));
      q.add("a", () => {
        log.push("a");
      });
      q.add("long", () => {
        log.push("long");
        return --left === 0;
      });
      q.add("b", () => void log.push("b"), true);
      await settle(() => log.length > 0);
      expect(log).toEqual([]); // nothing runs before start()
      q.start();
      await settle(() => log.includes("drained"));
      expect(log).toEqual([
        "a",
        "long",
        "long",
        "long",
        "long",
        "long",
        "b",
        "drained",
      ]);
      expect(q.has("long")).toBe(true);

      // runNow takes a queued job off the queue and runs it to its end.
      let more = 3;
      const r = new SliceQueue(() => undefined);
      r.add("x", () => (--more === 0 ? undefined : false));
      r.runNow("x");
      expect(more).toBe(0);
      expect(r.has("x")).toBe(true);
    } finally {
      if (had) g.window = saved;
      else delete g.window;
    }
  });
});
