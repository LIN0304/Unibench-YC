import { describe, expect, it } from "vitest";
import { createTaskPlan } from "../src/lib/taskPlan";
import {
  buildMissionLayout,
  shortStepTitle,
} from "../src/components/monitor/missionLayout";

describe("Responsive mission graph", () => {
  const plan = createTaskPlan("Build the evidence workspace", "visualization");
  it.each([260, 286, 341, 590, 620, 740, 820, 1200])(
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
        for (const other of layout.nodes.filter((n) => n.id !== node.id)) {
          expect(
            node.x + node.width <= other.x ||
              other.x + other.width <= node.x ||
              node.y + node.height <= other.y ||
              other.y + other.height <= node.y,
          ).toBe(true);
        }
      }
    },
  );
  it("preserves every dependency and its direction across folded and ladder layouts", () => {
    const expected = plan.steps.flatMap((step) =>
      step.dependsOn.map((id) => `${id}->${step.id}`),
    );
    for (const width of [341, 820]) {
      const layout = buildMissionLayout(plan.steps, width);
      expect(layout.edges.map((e) => `${e.from}->${e.to}`)).toEqual(expected);
      expect(
        layout.edges.every(
          (e) => !e.path.includes("NaN") && !e.path.includes("Infinity"),
        ),
      ).toBe(true);
    }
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
