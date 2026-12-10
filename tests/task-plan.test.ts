import { describe, expect, it } from "vitest";
import * as taskPlan from "../src/lib/taskPlan";
import {
  AGGREGATE,
  attemptedScenarioCost,
  advanceRun,
  clampK,
  createTaskPlan,
  failRunStep,
  initialRun,
  retryRunStep,
  routeRecord,
  routeStep,
  runClock,
  scenarioCost,
} from "../src/lib/taskPlan";
import type {
  PlanStep,
  RoutingData,
  ScenarioRate,
  SkillKind,
} from "../src/lib/taskPlan";
import {
  frontierModels,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "../src/lib/modelScores";
import { unitWords } from "../src/components/evidence/UnitGlyph";

/* ---- Fixtures ------------------------------------------------------------ */

const model = (id: string) => ({
  id,
  name: id.toUpperCase(),
  provider: id === "b" ? "Other" : "Test",
  releasedAt: null,
});
const bench = (
  id: string,
  domain: string,
  direction: "higher" | "lower" = "higher",
  unit = "%",
) => ({ id, name: id, domain, unit, direction, catalogIds: [] });
const cells = (
  rows: [string, string, number | null, string?][],
  sourceId = "source-a",
) =>
  rows.map(([modelId, benchmarkId, value, display], index) => ({
    id: `${sourceId}-${benchmarkId}-${modelId}-${index}`,
    modelId,
    benchmarkId,
    sourceId,
    date: "2026-09-08",
    value,
    displayValue: display ?? (value === null ? "-" : `${value}%`),
    conditions: `Exact original condition ${index}`,
  }));
const data: RoutingData = {
  models: ["a", "b", "c", "d"].map(model),
  benchmarks: [
    bench("exploitgym", "safety"),
    bench("exploitgym-honeypot-lower-is-better", "safety", "lower"),
    bench("latency", "coding", "lower", "seconds"),
    bench("accuracy", "coding"),
    bench("sparse", "coding"),
    bench("aggregate-index", "coding", "higher", "score"),
    bench("reasoning", "reasoning"),
  ],
  observations: [
    ...cells([
      ["a", "exploitgym", 42],
      ["b", "exploitgym", 30],
      ["c", "exploitgym", null],
      ["a", "exploitgym-honeypot-lower-is-better", 40],
      ["b", "exploitgym-honeypot-lower-is-better", 0],
      ["c", "exploitgym-honeypot-lower-is-better", 12],
      ["a", "latency", 30],
      ["b", "latency", 20],
      ["c", "latency", 10],
      ["a", "accuracy", 90],
      ["b", "accuracy", 70],
      ["c", "accuracy", 90],
      ["d", "accuracy", null, "Not numerically labeled"],
      ["a", "sparse", 50],
      ["b", "sparse", null],
      ["a", "aggregate-index", 60],
      ["b", "aggregate-index", 50],
      ["a", "reasoning", 20],
      ["b", "reasoning", 10],
    ]),
    // Another report: never read by a route on source-a.
    ...cells([["b", "exploitgym", 9999]], "source-b"),
  ],
};
const workload = { inputTokens: 8000, outputTokens: 2000 };
const step = (
  domains: string[],
  declared: string[][],
): Pick<PlanStep, "id" | "domains" | "decidingEvaluations"> => ({
  id: "fixture",
  domains,
  decidingEvaluations: declared.map((benchmarkIds) => ({
    benchmarkIds,
    rationale: `Declared: ${benchmarkIds.join(", ")}`,
  })),
});
const capability = { mode: "capability" as const, rates: {}, workload };

describe("routing/1: one declared cohort per step", () => {
  it("routes on the first declared id only, never by prefix or pooled", () => {
    const route = routeStep(
      data,
      step(["safety"], [["exploitgym", "exploitgym-honeypot-lower-is-better"]]),
      "source-a",
      capability,
    );
    expect(route.state).toBe("routed");
    expect(route.deciding?.benchmark.id).toBe("exploitgym");
    expect(new Set(route.cohort.map((o) => o.benchmarkId))).toEqual(
      new Set(["exploitgym"]),
    );
    expect(route.cohort.every((o) => o.sourceId === "source-a")).toBe(true);
    expect(route.routed?.model.id).toBe("a");
    expect(route.routed?.rank?.label).toBe("1 of 2");
  });
  it("ranks in the deciding benchmark's own direction", () => {
    const route = routeStep(
      data,
      step(["safety"], [["exploitgym-honeypot-lower-is-better", "exploitgym"]]),
      "source-a",
      capability,
    );
    expect(route.deciding?.benchmark.direction).toBe("lower");
    // 0% honeypot is best when lower is better.
    expect(route.routed?.model.id).toBe("b");
    expect(route.candidates.map((c) => c.rank?.position)).toEqual([1, 2, 3]);
    expect(unitWords("%", route.deciding!.benchmark.direction)).toContain(
      "lower is better",
    );
  });
  it("matches ids by equality: a declared prefix does not decide", () => {
    const route = routeStep(
      data,
      step(["safety"], [["exploit"], ["exploitgym-honeypot"]]),
      "source-a",
      capability,
    );
    expect(route.deciding).toBeNull();
    expect(route.state).toBe("choose");
  });
  it("needs two numeric cells; a thin id is skipped, never pooled with the next", () => {
    const route = routeStep(
      data,
      step(["coding"], [["sparse", "latency"], ["accuracy"]]),
      "source-a",
      capability,
    );
    expect(route.deciding?.benchmark.id).toBe("latency");
    expect(route.deciding?.entry).toBe(0);
    expect(route.cohort.every((o) => o.benchmarkId === "latency")).toBe(true);
    expect(route.routed?.model.id).toBe("c");
  });
  it("gives a tie the same competition rank and says the name broke it", () => {
    const route = routeStep(
      data,
      step(["coding"], [["accuracy"]]),
      "source-a",
      capability,
    );
    const ranks = Object.fromEntries(
      route.candidates.map((c) => [c.model.id, c.rank?.label ?? null]),
    );
    expect(ranks).toMatchObject({ a: "=1 of 3", c: "=1 of 3", b: "3 of 3" });
    expect(route.routed?.model.id).toBe("a");
    expect(route.tieBrokenByName).toBe(true);
    expect(route.candidates.find((c) => c.model.id === "c")?.standing).toBe(
      "eligible",
    );
  });
  it("keeps missing cells as their own kind, never as zero", () => {
    const route = routeStep(
      data,
      step(["coding"], [["accuracy"]]),
      "source-a",
      capability,
    );
    const d = route.candidates.find((c) => c.model.id === "d")!;
    expect(d.rank).toBeNull();
    expect(d.standing).toBe("no-number");
    expect(d.cell?.displayValue).toBe("Not numerically labeled");
    expect(d.cell?.value).toBeNull();
  });
  it("shows a model listed twice with conditions differing, ranked by its best cell", () => {
    const twice: RoutingData = {
      ...data,
      observations: [
        ...data.observations,
        ...cells([["b", "latency", 5, "5 s (other harness)"]]),
      ],
    };
    const route = routeStep(
      twice,
      step(["coding"], [["latency"]]),
      "source-a",
      capability,
    );
    const b = route.candidates.find((c) => c.model.id === "b")!;
    expect(b.cells).toHaveLength(2);
    expect(b.conditionsDiffer).toBe(true);
    expect(b.rank?.position).toBe(1);
    expect(route.routed?.model.id).toBe("b");
  });
  it("routes value to the cheapest priced model at rank K or better", () => {
    const rates: Record<string, ScenarioRate> = {
      a: { input: 10, output: 20 },
      b: { input: 0.1, output: 0.2 },
    };
    const options = { mode: "value" as const, rates, workload };
    const lat = step(["coding"], [["latency"]]);
    // b is rank 2 of 3 and cheapest: inside the default window of 3.
    expect(routeStep(data, lat, "source-a", options).routed?.model.id).toBe(
      "b",
    );
    // A window of 1 keeps only c, which has no rate: no route.
    const narrow = routeStep(data, lat, "source-a", { ...options, k: 1 });
    expect(narrow.state).toBe("no-route");
    expect(narrow.candidates.find((c) => c.model.id === "c")?.standing).toBe(
      "unpriced",
    );
    expect(narrow.candidates.find((c) => c.model.id === "b")?.standing).toBe(
      "outside-k",
    );
    expect(clampK(0)).toBe(1);
    expect(clampK(9)).toBe(5);
  });
  it("asks the reader to choose when none is declared, and excludes aggregates", () => {
    const route = routeStep(data, step(["coding"], []), "source-a", capability);
    expect(route.state).toBe("choose");
    expect(route.options.map((o) => o.benchmarkId)).toEqual([
      "accuracy",
      "latency",
    ]);
    expect(route.options.every((o) => !AGGREGATE.test(o.benchmarkId))).toBe(
      true,
    );
    const chosen = routeStep(data, step(["coding"], []), "source-a", {
      ...capability,
      choice: "latency",
    });
    expect(chosen.deciding).toMatchObject({ chosen: true, entry: null });
    expect(chosen.routed?.model.id).toBe("c");
    // A choice outside the options (an aggregate) is ignored.
    expect(
      routeStep(data, step(["coding"], []), "source-a", {
        ...capability,
        choice: "aggregate-index",
      }).state,
    ).toBe("choose");
    // Declared aggregates never decide either.
    expect(
      routeStep(
        data,
        step(["coding"], [["aggregate-index"]]),
        "source-a",
        capability,
      ).deciding,
    ).toBeNull();
  });
  it("says there is no comparative evidence when no cohort exists", () => {
    const route = routeStep(
      data,
      step(["retrieval"], [["browsecomp"]]),
      "source-a",
      capability,
    );
    expect(route.state).toBe("no-evidence");
    expect(route.candidates).toEqual([]);
  });
  it("never reads another report", () => {
    const route = routeStep(
      data,
      step(["safety"], [["exploitgym"]]),
      "source-a",
      capability,
    );
    expect(
      route.candidates
        .flatMap((c) => c.evidence)
        .every((o) => o.sourceId === "source-a"),
    ).toBe(true);
    expect(route.routed?.cell?.value).toBe(42);
  });
  it("has no composite index, percentile or conservative score left", () => {
    expect(Object.keys(taskPlan)).not.toContain("rankCandidates");
    const route = routeStep(
      data,
      step(["coding"], [["accuracy"]]),
      "source-a",
      capability,
    );
    const text = JSON.stringify({ route, record: routeRecord(route) });
    expect(text).not.toMatch(
      /"(capability|coverage|conservativeScore|percentile|index|routingIndex)":\s*-?\d/,
    );
  });
});

/* ---- Every report × skill × step in the snapshot ------------------------- */

const real: RoutingData = {
  models: frontierModels,
  benchmarks: scoreBenchmarks,
  observations: scoreObservations,
};
const SKILLS: SkillKind[] = ["research", "full-stack", "visualization"];
const benchmarkById = new Map(scoreBenchmarks.map((b) => [b.id, b]));
const flatRates = Object.fromEntries(
  frontierModels.map((m) => [m.id, { input: 2, output: 6 }]),
);

describe("routing/1 over the snapshot: 18 reports × 3 skills × 8 steps", () => {
  it("covers 18 reports", () => {
    expect(scoreSources).toHaveLength(18);
  });
  it("declares only exact, non-aggregate evaluations inside each step's domains", () => {
    for (const skill of SKILLS)
      for (const s of createTaskPlan("Declared lists", skill).steps) {
        expect(s.decidingEvaluations.length).toBeGreaterThan(0);
        for (const entry of s.decidingEvaluations) {
          expect(entry.rationale.length).toBeGreaterThan(20);
          for (const id of entry.benchmarkIds) {
            expect(id).not.toMatch(/index/i);
            const benchmark = benchmarkById.get(id);
            expect(benchmark, id).toBeDefined();
            expect(benchmark!.name).not.toMatch(/index/i);
            expect(s.domains, `${s.id}: ${id}`).toContain(benchmark!.domain);
          }
        }
      }
  });
  it("never states a condition in a rationale that one of its evaluations does not state", () => {
    // A rationale is printed as the deciding reason for whichever id
    // decides, so "without tools" may only cover ids whose own names say it.
    for (const skill of SKILLS)
      for (const s of createTaskPlan("Rationales", skill).steps)
        for (const entry of s.decidingEvaluations) {
          const names = entry.benchmarkIds.map(
            (id) => benchmarkById.get(id)!.name,
          );
          if (/without tools|no tools/i.test(entry.rationale))
            for (const name of names)
              expect(name, entry.rationale).toMatch(/without tools|no tools/i);
          if (/with tools/i.test(entry.rationale))
            for (const name of names)
              expect(name, entry.rationale).toMatch(/w(ith|\/) tools|w tools/i);
        }
  });
  for (const mode of ["capability", "value"] as const)
    it(`routes every step by one exact cohort with its own rank (${mode})`, () => {
      let routed = 0;
      for (const source of scoreSources)
        for (const skill of SKILLS)
          for (const s of createTaskPlan("Every report", skill).steps) {
            const route = routeStep(real, s, source.id, {
              mode,
              rates: flatRates,
              workload,
            });
            if (route.state !== "routed") {
              expect(route.routed).toBeNull();
              continue;
            }
            routed++;
            const id = route.deciding!.benchmark.id;
            const declared = s.decidingEvaluations.flatMap(
              (e) => e.benchmarkIds,
            );
            // One declared id, by equality; one (sourceId, benchmarkId) cohort.
            expect(declared).toContain(id);
            expect(
              new Set(
                route.cohort.map((o) => `${o.sourceId}|${o.benchmarkId}`),
              ),
            ).toEqual(new Set([`${source.id}|${id}`]));
            // The rank, recomputed from the raw cells in the benchmark's
            // own direction.
            const benchmark = benchmarkById.get(id)!;
            const numeric = scoreObservations.filter(
              (o) =>
                o.sourceId === source.id &&
                o.benchmarkId === id &&
                o.value !== null &&
                Number.isFinite(o.value),
            );
            expect(numeric.length).toBeGreaterThanOrEqual(2);
            const cell = route.routed!.cell!;
            const better = numeric.filter((o) =>
              benchmark.direction === "higher"
                ? o.value! > cell.value!
                : o.value! < cell.value!,
            ).length;
            expect(route.routed!.rank!.position).toBe(better + 1);
            expect(route.routed!.rank!.cohortSize).toBe(numeric.length);
            if (mode === "capability") expect(better).toBe(0);
            else expect(better + 1).toBeLessThanOrEqual(route.k);
            expect(route.routed!.rank!.direction).toBe(benchmark.direction);
            expect(
              unitWords(benchmark.unit, benchmark.direction).includes(
                "lower is better",
              ),
            ).toBe(benchmark.direction === "lower");
            // The export states one cohort's own numbers, the verbatim value
            // and the reader's cost: nothing derived from two cohorts.
            const record = routeRecord(route);
            expect(record.benchmarkId).toBe(id);
            expect(record.sourceId).toBe(source.id);
            expect(record.displayValue).toBe(cell.displayValue);
            const numbers = JSON.stringify(record).match(/":\s*-?\d+(\.\d+)?/g);
            const allowed = [
              record.rank!.position,
              record.rank!.cohortSize,
              record.rankWindow,
              record.scenarioCost,
            ].map(String);
            for (const n of numbers ?? [])
              expect(allowed).toContain(n.replace(/^":\s*/, ""));
          }
      expect(routed).toBeGreaterThan(200);
    });
  it("routes all 8 steps of every skill with the default report", () => {
    for (const skill of SKILLS) {
      const plan = createTaskPlan("Default report", skill);
      const states = plan.steps.map(
        (s) =>
          routeStep(real, s, "openai-gpt-6-astra-2026-09-03", {
            mode: "capability",
            rates: {},
            workload,
          }).state,
      );
      expect(states, skill).toEqual(Array(8).fill("routed"));
    }
  });
  it("names the default report's routes the way the monitor shows them", () => {
    const plan = createTaskPlan("Default report", "visualization");
    const data = routeStep(
      real,
      plan.steps[3],
      "openai-gpt-6-astra-2026-09-03",
      {
        mode: "capability",
        rates: {},
        workload,
      },
    );
    expect(data.deciding?.benchmark.name).toBe("Terminal-Bench 4.0");
    expect(data.routed?.model.name).toBe("GPT-6 Astra");
    expect(data.routed?.rank?.label).toMatch(/^=?1 of \d+$/);
    // Verify routes on a lower-is-better evaluation, in its own direction.
    const verify = routeStep(
      real,
      plan.steps.find((s) => s.id === "verify")!,
      "openai-gpt-6-astra-2026-09-03",
      { mode: "capability", rates: {}, workload },
    );
    expect(verify.deciding?.benchmark.direction).toBe("lower");
  });
});

/* ---- Scenario costs ----------------------------------------------------- */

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
    expect(scenarioCost({ input: 2, output: 6 }, workload)).toBeCloseTo(0.028);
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
  it("treats a blank workload as missing, never as zero tokens", () => {
    expect(
      scenarioCost(
        { input: 2, output: 8 },
        { inputTokens: null, outputTokens: 2000 },
      ),
    ).toBeNull();
    expect(
      taskPlan.workloadMissing({ inputTokens: 8000, outputTokens: null }),
    ).toBe(true);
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

/* ---- Plans and the simulated run ---------------------------------------- */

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
    expect(plan.routingVersion).toBe("routing/1");
    expect(plan.steps).toHaveLength(8);
    const seen = new Set<string>();
    for (const s of plan.steps) {
      expect(s.dependsOn.every((id) => seen.has(id))).toBe(true);
      expect(s.output.length).toBeGreaterThan(8);
      expect(s.acceptance.length).toBeGreaterThan(20);
      seen.add(s.id);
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
  it("keeps one clock: each attempt spans exactly its ticks", () => {
    let run = initialRun(plan);
    expect(runClock(run)).toBe(0);
    for (let i = 0; i < 19; i++) run = advanceRun(plan, run);
    expect(runClock(run)).toBe(18);
    expect(run.find((r) => r.id === "brief")?.history).toEqual([
      { attempt: 1, startTick: 0, endTick: 3, outcome: "succeeded" },
    ]);
    expect(run.find((r) => r.id === "handoff")?.history).toEqual([
      { attempt: 1, startTick: 15, endTick: 18, outcome: "succeeded" },
    ]);
  });
  it("blocks all downstream work on a branch failure and retries without rerunning successful predecessors", () => {
    let run = initialRun(plan);
    for (let i = 0; i < 5; i++) run = advanceRun(plan, run);
    expect(runClock(run)).toBe(4);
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
    // The released waits end now; the failed attempt stays in the history.
    expect(
      run
        .find((r) => r.id === "data")
        ?.history.every((s) => s.endTick !== null),
    ).toBe(true);
    for (let i = 0; i < 22; i++) run = advanceRun(plan, run);
    expect(run.every((r) => r.status === "succeeded")).toBe(true);
    expect(run.find((r) => r.id === "brief")?.attempts).toBe(1);
    const evidence = run.find((r) => r.id === "evidence")!;
    expect(evidence.attempts).toBe(2);
    expect(evidence.history.map((s) => [s.attempt, s.outcome])).toEqual([
      [1, "failed"],
      [2, "succeeded"],
    ]);
    // The retry starts after the failure, never over it.
    expect(evidence.history[1].startTick).toBeGreaterThan(
      evidence.history[0].endTick!,
    );
  });
  it("leaves invalid failure and retry actions unchanged", () => {
    const original = initialRun(plan);
    expect(failRunStep(plan, original, "brief")).toBe(original);
    expect(retryRunStep(original, "brief")).toBe(original);
  });
  it("completes the entire graph deterministically without mutating the prior state", () => {
    const original = initialRun(plan);
    let run = original;
    const snapshots: string[] = [];
    for (let i = 0; i < 24; i++) {
      const before = JSON.stringify(run);
      const next = advanceRun(plan, run);
      expect(JSON.stringify(run)).toBe(before);
      snapshots.push(before);
      run = next;
    }
    expect(run.every((r) => r.status === "succeeded" && r.attempts === 1)).toBe(
      true,
    );
    expect(
      original.every(
        (r) => r.status === "queued" && r.attempts === 0 && !r.history.length,
      ),
    ).toBe(true);
  });
});
