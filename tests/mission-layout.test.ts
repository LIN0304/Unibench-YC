import { describe, expect, it } from "vitest";
import { createTaskPlan } from "../src/lib/taskPlan";
import {
  FOLD,
  FOLD_MIN_WIDTH,
  LADDER,
  buildMissionLayout,
  shortStepTitle,
} from "../src/components/monitor/missionLayout";
import type { MissionNodeBox } from "../src/components/monitor/missionLayout";

const overlap = (a: MissionNodeBox, b: MissionNodeBox) =>
  !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );

describe("Responsive mission graph", () => {
  const plan = createTaskPlan("Build the evidence workspace", "visualization");
  it.each([
    260, 286, 341, 590, 620, 643, 740, 820, 832, 857, 880, 1178, 1200, 1440,
  ])(
    "keeps all eight readable node boxes within the %ipx graph without overlaps",
    (width) => {
      const layout = buildMissionLayout(plan.steps, width);
      expect(layout.nodes.map((n) => n.id)).toEqual(
        plan.steps.map((s) => s.id),
      );
      for (const node of layout.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.x + node.width).toBeLessThanOrEqual(layout.width);
        expect(node.y + node.height).toBeLessThanOrEqual(layout.height);
        expect(node.width).toBeGreaterThanOrEqual(100);
        expect(node.height).toBeGreaterThanOrEqual(66);
        for (const other of layout.nodes.filter((n) => n.id !== node.id))
          expect(overlap(node, other)).toBe(false);
      }
    },
  );
  it.each([FOLD_MIN_WIDTH, 857, 880, 1178, 1440])(
    "folds into four columns and two rows with gutters of at least 48px at %ipx",
    (width) => {
      const layout = buildMissionLayout(plan.steps, width);
      expect(layout.mode).toBe("folded");
      const columns = [
        ...new Map(layout.nodes.map((n) => [Math.round(n.x), n.x])).values(),
      ].sort((a, b) => a - b);
      expect(columns).toHaveLength(4);
      const width0 = layout.nodes[0].width;
      for (let i = 1; i < columns.length; i++)
        expect(columns[i] - (columns[i - 1] + width0)).toBeGreaterThanOrEqual(
          48,
        );
      expect(width0).toBeLessThanOrEqual(FOLD.maxNode);
      expect(width0).toBeGreaterThanOrEqual(FOLD.minNode);
      // Every edge is a legible mark: at least 48px of line.
      for (const edge of layout.edges)
        expect(edge.length, `${edge.from}->${edge.to}`).toBeGreaterThanOrEqual(
          48,
        );
      // Both rows read left to right; handoff is last in reading order.
      const box = (id: string) => layout.nodes.find((n) => n.id === id)!;
      expect(box("verify").y).toBe(box("handoff").y);
      expect(box("verify").x).toBeLessThan(box("handoff").x);
      expect(box("verify").y).toBeGreaterThan(
        box("integrate").y + box("integrate").height,
      );
      const last = [...layout.nodes]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .at(-1);
      expect(last?.id).toBe("handoff");
      // The one edge between the rows enters its target's left edge.
      const wrap = layout.edges.find((e) => e.to === "verify")!;
      const tip = wrap.path.match(/L([\d.]+) ([\d.]+)$/)!;
      expect(Number(tip[1])).toBeLessThan(box("verify").x);
      expect(Number(tip[2])).toBeCloseTo(
        box("verify").y + box("verify").height / 2,
        1,
      );
    },
  );
  it.each([260, 341, 643, 820, FOLD_MIN_WIDTH - 1])(
    "uses the ladder with vertical gaps of at least 28px below the fold (%ipx)",
    (width) => {
      const layout = buildMissionLayout(plan.steps, width);
      expect(layout.mode).toBe("ladder");
      const rows = [...new Set(layout.nodes.map((n) => n.y))].sort(
        (a, b) => a - b,
      );
      expect(rows).toHaveLength(5);
      for (let i = 1; i < rows.length; i++) {
        const above = Math.max(
          ...layout.nodes
            .filter((n) => n.y === rows[i - 1])
            .map((n) => n.y + n.height),
        );
        expect(rows[i] - above).toBeGreaterThanOrEqual(28);
      }
      expect(LADDER.rowGap).toBeGreaterThanOrEqual(28);
      const handoff = layout.nodes.find((n) => n.id === "handoff")!;
      expect(layout.nodes.every((n) => n.y <= handoff.y)).toBe(true);
      // The one horizontal edge (verify to handoff) crosses a gap of at
      // least 28px too, so it is a line with a head, not a head alone.
      const verify = layout.nodes.find((n) => n.id === "verify")!;
      expect(handoff.x - (verify.x + verify.width)).toBeGreaterThanOrEqual(28);
      const across = layout.edges.find((e) => e.to === "handoff")!;
      expect(across.length).toBeGreaterThanOrEqual(26);
    },
  );
  it("preserves every dependency and its direction across folded and ladder layouts", () => {
    const expected = plan.steps.flatMap((step) =>
      step.dependsOn.map((id) => `${id}->${step.id}`),
    );
    for (const width of [341, 820, 1178]) {
      const layout = buildMissionLayout(plan.steps, width);
      expect(layout.edges.map((e) => `${e.from}->${e.to}`)).toEqual(expected);
      for (const e of layout.edges) {
        expect(`${e.path}${e.head}`).not.toMatch(/NaN|Infinity/);
        // The arrowhead's tip is the path's end.
        const end = e.path.match(/L([\d.-]+) ([\d.-]+)$/)!;
        expect(e.head).toContain(`L${end[1]} ${end[2]}L`);
      }
    }
  });
  it("grows a node that needs more room and moves the rows below", () => {
    const base = buildMissionLayout(plan.steps, 1178);
    const grown = buildMissionLayout(plan.steps, 1178, { evidence: 140 });
    const pick = (l: typeof base, id: string) =>
      l.nodes.find((n) => n.id === id)!;
    expect(pick(grown, "evidence").height).toBe(140);
    expect(pick(grown, "verify").y).toBeGreaterThan(pick(base, "verify").y);
    for (const node of grown.nodes)
      for (const other of grown.nodes.filter((n) => n.id !== node.id))
        expect(overlap(node, other)).toBe(false);
  });
  it("is deterministic and leaves the logical plan untouched", () => {
    const original = JSON.stringify(plan);
    expect(buildMissionLayout(plan.steps, 820)).toEqual(
      buildMissionLayout(plan.steps, 820),
    );
    expect(JSON.stringify(plan)).toBe(original);
  });
  it("renders every supported skill using short labels without changing the full title", () => {
    for (const skill of ["research", "full-stack", "visualization"] as const) {
      const candidate = createTaskPlan("Deliver the task", skill);
      expect(buildMissionLayout(candidate.steps, 341).nodes).toHaveLength(8);
      for (const step of candidate.steps)
        expect(shortStepTitle(step).length).toBeLessThanOrEqual(24);
      expect(candidate.steps.find((s) => s.id === "verify")?.title).toBe(
        "Challenge the result",
      );
    }
  });
});
