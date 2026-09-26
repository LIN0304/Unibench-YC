import { describe, expect, it } from "vitest";
import {
  attemptedScenarioCost,
  advanceRun,
  createTaskPlan,
  failRunStep,
  initialRun,
  rankCandidates,
  retryRunStep,
  scenarioCost,
} from "../src/lib/taskPlan";
import type { RoutingData, ScenarioRate } from "../src/lib/taskPlan";

const data: RoutingData = {
  models: ["a", "b", "c"].map((id) => ({
    id,
    name: id.toUpperCase(),
    provider: "Test",
    releasedAt: null,
  })),
  benchmarks: [
    {
      id: "accuracy",
      name: "Accuracy, protocol A",
      domain: "coding",
      unit: "%",
      direction: "higher",
      catalogIds: [],
    },
    {
      id: "latency",
      name: "Latency, protocol B",
      domain: "coding",
      unit: "seconds",
      direction: "lower",
      catalogIds: [],
    },
    {
      id: "reasoning",
      name: "Reasoning",
      domain: "reasoning",
      unit: "points",
      direction: "higher",
      catalogIds: [],
    },
  ],
  observations: [
    ["a", "accuracy", 90],
    ["b", "accuracy", 70],
    ["c", "accuracy", null],
    ["a", "latency", 30],
    ["b", "latency", 20],
    ["c", "latency", 10],
    ["a", "reasoning", 20],
    ["b", "reasoning", 10],
  ].map(([modelId, benchmarkId, value], index) => ({
    id: `o${index}`,
    modelId: String(modelId),
    benchmarkId: String(benchmarkId),
    sourceId: "source-a",
    date: "2026-09-08",
    value: value as number | null,
    displayValue: value === null ? "-" : String(value),
    conditions: `Exact original condition ${index}`,
  })),
};
const workload = { inputTokens: 8000, outputTokens: 2000 };
const rank = (dataset = data) =>
  rankCandidates(dataset, "source-a", ["coding"], "capability", {}, workload);

describe("Source-scoped task routing", () => {
  it("ranks only within native protocols and respects lower-is-better", () => {
    const results = rank();
    expect(results.find((r) => r.model.id === "a")).toMatchObject({
      capability: 50,
      conservativeScore: 50,
      coverage: 1,
      measured: 2,
      total: 2,
    });
    expect(results.find((r) => r.model.id === "b")).toMatchObject({
      capability: 25,
      conservativeScore: 25,
    });
    expect(results.find((r) => r.model.id === "c")).toMatchObject({
      capability: 100,
      conservativeScore: 50,
      coverage: 0.5,
      measured: 1,
    });
    expect(results[0].model.id).toBe("a");
  });
  it("retains nulls and exact raw evidence rather than filling a missing result", () => {
    const before = JSON.stringify(data);
    const result = rank().find((r) => r.model.id === "c")!;
    expect(result.evidence[0].value).toBeNull();
    expect(result.evidence[0].displayValue).toBe("-");
    expect(result.evidence[0].conditions).toBe("Exact original condition 2");
    expect(JSON.stringify(data)).toBe(before);
  });
  it("excludes a different source and domains outside this step", () => {
    const unrelated = {
      ...data.observations[0],
      id: "other",
      sourceId: "source-b",
      value: 9999,
    };
    expect(
      rank({ ...data, observations: [...data.observations, unrelated] }),
    ).toEqual(rank());
    expect(
      rank().every((r) =>
        r.evidence.every((o) => o.benchmarkId !== "reasoning"),
      ),
    ).toBe(true);
    expect(
      rankCandidates(data, "unknown", ["coding"], "capability", {}, workload),
    ).toEqual([]);
  });
  it("shares tied ranks without giving a false winner", () => {
    const tied = {
      ...data,
      observations: data.observations
        .filter((o) => o.benchmarkId === "accuracy")
        .map((o) => ({ ...o, value: 90 })),
    };
    expect(rank(tied).map((r) => r.capability)).toEqual([50, 50, 50]);
  });
  it("does not rank singleton protocols or ambiguous duplicate model cells", () => {
    const singleton = { ...data, observations: [data.observations[0]] };
    expect(rank(singleton)[0]).toMatchObject({
      capability: null,
      eligible: false,
      total: 0,
    });
    const duplicate = {
      ...data,
      observations: [
        data.observations[0],
        { ...data.observations[0], id: "duplicate" },
        data.observations[1],
      ],
    };
    expect(rank(duplicate).every((r) => r.capability === null)).toBe(true);
  });
  it("lists missing evidence candidates without making them eligible", () => {
    const missing = {
      ...data,
      observations: data.observations.map((o) => ({ ...o, value: null })),
    };
    expect(rank(missing)).toHaveLength(3);
    expect(
      rank(missing).every((r) => r.capability === null && !r.eligible),
    ).toBe(true);
  });
  it("requires valid positive cost for value mode and keeps unpriced candidates inspectable", () => {
    const rates: Record<string, ScenarioRate> = {
      a: { input: 10, output: 20 },
      b: { input: 0.1, output: 0.2 },
    };
    const result = rankCandidates(
      data,
      "source-a",
      ["coding"],
      "value",
      rates,
      workload,
    );
    expect(result[0].model.id).toBe("b");
    expect(result.find((r) => r.model.id === "a")?.cost).toBeCloseTo(0.12);
    expect(result.find((r) => r.model.id === "c")).toMatchObject({
      cost: null,
      value: null,
      eligible: false,
    });
    expect(result).toHaveLength(3);
  });
  it("capability mode remains independent of prices", () => {
    const priced = rankCandidates(
      data,
      "source-a",
      ["coding"],
      "capability",
      { b: { input: 0.00001, output: 0.00001 } },
      workload,
    );
    expect(priced.map((r) => r.model.id)).toEqual(
      rank().map((r) => r.model.id),
    );
  });
});

describe("Scenario cost boundaries", () => {
  it("counts only attempted steps so unpriced future work does not erase known attempted cost", () => {
    const run = initialRun(createTaskPlan("Build evidence", "research"));
    run[0].attempts = 1;
    expect(attemptedScenarioCost(run, { brief: 0.01 })).toBe(0.01);
    run[0].attempts = 2;
    expect(attemptedScenarioCost(run, { brief: 0.01 })).toBe(0.02);
    run[1].attempts = 1;
    expect(attemptedScenarioCost(run, { brief: 0.01 })).toBeNull();
    expect(
      attemptedScenarioCost(
        initialRun(createTaskPlan("Fresh mission", "research")),
        {},
      ),
    ).toBe(0);
  });
  it("computes per-million-token cost from explicit assumptions", () => {
    expect(scenarioCost({ input: 2, output: 8 }, workload)).toBeCloseTo(0.032);
    expect(scenarioCost({ input: 0, output: 8 }, workload)).toBeCloseTo(0.016);
  });
  it.each([
    undefined,
    { input: null, output: 4 },
    { input: 4, output: null },
    { input: -1, output: 4 },
    { input: Infinity, output: 4 },
    { input: NaN, output: 4 },
    { input: 0, output: 0 },
  ])(
    "rejects missing, non-finite, negative and zero-cost assumptions: %s",
    (rate) => {
      expect(scenarioCost(rate, workload)).toBeNull();
    },
  );
  it("rejects invalid workloads without assigning free value", () => {
    expect(
      scenarioCost(
        { input: 2, output: 8 },
        { inputTokens: -1, outputTokens: 2000 },
      ),
    ).toBeNull();
    expect(
      scenarioCost(
        { input: 2, output: 8 },
        { inputTokens: 0, outputTokens: 0 },
      ),
    ).toBeNull();
    expect(
      scenarioCost(
        { input: 2, output: 8 },
        { inputTokens: Infinity, outputTokens: 0 },
      ),
    ).toBeNull();
  });
});

describe("Versioned local skills and dependency simulation", () => {
  const plan = createTaskPlan(
    "Build an evidence visualization",
    "visualization",
  );
  it("produces deterministic plans with explicit outputs, acceptance and valid dependency order", () => {
    expect(
      createTaskPlan("Build an evidence visualization", "visualization"),
    ).toEqual(plan);
    expect(plan.version).toBe("atlas-skills/1.0");
    expect(plan.steps).toHaveLength(8);
    const seen = new Set<string>();
    for (const step of plan.steps) {
      expect(step.dependsOn.every((id) => seen.has(id))).toBe(true);
      expect(step.output.length).toBeGreaterThan(8);
      expect(step.acceptance.length).toBeGreaterThan(20);
      seen.add(step.id);
    }
    expect(() => createTaskPlan("  ", "research")).toThrow(/goal/);
  });
  it("selects skill-specific work while preserving the stated mission", () => {
    const research = createTaskPlan(
      "Compare the published results",
      "research",
    );
    expect(research.steps.find((s) => s.id === "build")?.title).toBe(
      "Run the analysis",
    );
    expect(research.steps[0].task).toContain("Compare the published results");
    expect(
      createTaskPlan("Build an API", "full-stack").steps.find(
        (s) => s.id === "build",
      )?.title,
    ).toBe("Implement the workspace");
  });
  it("starts no step before all dependencies succeed and allows independent branches", () => {
    let run = advanceRun(plan, initialRun(plan));
    expect(run.filter((r) => r.status === "running").map((r) => r.id)).toEqual([
      "brief",
    ]);
    for (let i = 0; i < 3; i++) run = advanceRun(plan, run);
    expect(run.filter((r) => r.status === "running").map((r) => r.id)).toEqual([
      "evidence",
      "design",
    ]);
    expect(run.find((r) => r.id === "integrate")?.status).toBe("queued");
  });
  it("blocks all downstream work on a branch failure and retries without rerunning successful predecessors", () => {
    let run = initialRun(plan);
    for (let i = 0; i < 4; i++) run = advanceRun(plan, run);
    run = failRunStep(plan, run, "evidence");
    expect(run.find((r) => r.id === "evidence")?.status).toBe("failed");
    expect(run.filter((r) => r.status === "blocked").map((r) => r.id)).toEqual([
      "data",
      "integrate",
      "verify",
      "handoff",
    ]);
    for (let i = 0; i < 10; i++) run = advanceRun(plan, run);
    expect(run.find((r) => r.id === "integrate")?.status).toBe("blocked");
    run = retryRunStep(run, "evidence");
    for (let i = 0; i < 22; i++) run = advanceRun(plan, run);
    expect(run.every((r) => r.status === "succeeded")).toBe(true);
    expect(run.find((r) => r.id === "brief")?.attempts).toBe(1);
    expect(run.find((r) => r.id === "evidence")?.attempts).toBe(2);
  });
  it("leaves invalid failure and retry actions unchanged", () => {
    const original = initialRun(plan);
    expect(failRunStep(plan, original, "brief")).toBe(original);
    expect(retryRunStep(original, "brief")).toBe(original);
  });
  it("completes the entire graph deterministically without mutating the prior state", () => {
    const original = initialRun(plan);
    let run = original;
    for (let i = 0; i < 24; i++) run = advanceRun(plan, run);
    expect(run.every((r) => r.status === "succeeded" && r.attempts === 1)).toBe(
      true,
    );
    expect(
      original.every((r) => r.status === "queued" && r.attempts === 0),
    ).toBe(true);
  });
});
