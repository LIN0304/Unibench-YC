import type {
  FrontierModel,
  ScoreBenchmark,
  ScoreObservation,
} from "./modelScores";

export type SkillKind = "research" | "full-stack" | "visualization";
export type RoutingMode = "capability" | "value";
export type StepStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "blocked";
export interface PlanStep {
  id: string;
  title: string;
  task: string;
  output: string;
  acceptance: string;
  domains: string[];
  dependsOn: string[];
  column: number;
  lane: number;
}
export interface TaskPlan {
  version: "atlas-skills/1.0";
  skill: SkillKind;
  goal: string;
  steps: PlanStep[];
}
export interface ScenarioRate {
  input: number | null;
  output: number | null;
}
export interface Workload {
  inputTokens: number;
  outputTokens: number;
}
export interface Candidate {
  model: FrontierModel;
  capability: number | null;
  coverage: number;
  conservativeScore: number | null;
  cost: number | null;
  value: number | null;
  evidence: ScoreObservation[];
  measured: number;
  total: number;
  eligible: boolean;
}
export interface RoutingData {
  models: FrontierModel[];
  benchmarks: ScoreBenchmark[];
  observations: ScoreObservation[];
}
export interface StepRun {
  id: string;
  status: StepStatus;
  ticks: number;
  attempts: number;
}

export function attemptedScenarioCost(
  run: StepRun[],
  stepCosts: Record<string, number | null>,
): number | null {
  let total = 0;
  for (const step of run) {
    if (!step.attempts) continue;
    const cost = stepCosts[step.id];
    if (
      cost === null ||
      cost === undefined ||
      !Number.isFinite(cost) ||
      cost < 0
    )
      return null;
    total += step.attempts * cost;
  }
  return Number.isFinite(total) ? total : null;
}

export const SKILL_LABELS: Record<SkillKind, string> = {
  research: "Evidence research",
  "full-stack": "Full-stack delivery",
  visualization: "Interactive visualization",
};

export function createTaskPlan(goal: string, skill: SkillKind): TaskPlan {
  const clean = goal.trim().slice(0, 2000);
  if (!clean) throw new Error("Write a mission goal before generating a plan.");
  const research = skill === "research";
  const visual = skill === "visualization";
  const steps: PlanStep[] = [
    {
      id: "brief",
      title: "Define the question",
      task: `Turn the mission into a bounded question and measurable acceptance criteria: ${clean}`,
      output: "Scope and acceptance contract",
      acceptance:
        "Inputs, exclusions, intended audience and success criteria are explicit.",
      domains: ["reasoning", "professional"],
      dependsOn: [],
      column: 0,
      lane: 0,
    },
    {
      id: "evidence",
      title: "Map the evidence",
      task: "Inventory primary sources, capture dates, missing fields and exact provenance before drawing conclusions.",
      output: "Source and evidence ledger",
      acceptance:
        "Every included source has a locator; absent evidence remains marked as missing.",
      domains: ["retrieval", "knowledge", "science"],
      dependsOn: ["brief"],
      column: 1,
      lane: -1,
    },
    {
      id: "design",
      title: research
        ? "Design the analysis"
        : visual
          ? "Specify visual encodings"
          : "Design the interfaces",
      task: research
        ? "Choose the comparison protocol, confounders and analysis boundaries."
        : visual
          ? "Map each analytical question to an encoding, interaction and accessible table alternative."
          : "Define component responsibilities, data contracts and interfaces.",
      output: research
        ? "Analysis protocol"
        : "Design and interface specification",
      acceptance:
        "The design names units, constraints, failure states and a reproducible validation method.",
      domains: research
        ? ["reasoning", "science"]
        : ["coding", "reasoning", "multimodal"],
      dependsOn: ["brief"],
      column: 1,
      lane: 1,
    },
    {
      id: "data",
      title: research ? "Extract the observations" : "Build the data layer",
      task: "Convert the source inventory into typed observations while retaining native values, conditions and unknowns.",
      output: "Validated observation dataset",
      acceptance:
        "Identities are unique; units and source conditions are retained; null never becomes zero.",
      domains: ["coding", "retrieval"],
      dependsOn: ["evidence"],
      column: 2,
      lane: -1,
    },
    {
      id: "build",
      title: research
        ? "Run the analysis"
        : visual
          ? "Build the visual scene"
          : "Implement the workspace",
      task: research
        ? "Apply the chosen protocol and record intermediate results and uncertainty."
        : "Implement the specified interaction with keyboard support, responsive layout and reduced-motion behavior.",
      output: research
        ? "Reproducible analysis"
        : "Working interaction prototype",
      acceptance:
        "Each result or interface state traces back to the agreed design and evidence.",
      domains: research
        ? ["reasoning", "mathematics", "science"]
        : ["coding", "multimodal"],
      dependsOn: ["design"],
      column: 2,
      lane: 1,
    },
    {
      id: "integrate",
      title: "Connect the evidence",
      task: "Join the observations to the analysis or interface; expose source-level inspection for every result.",
      output: "Integrated review candidate",
      acceptance:
        "Selecting a result reveals its exact source, unit, date and conditions.",
      domains: ["agents", "coding"],
      dependsOn: ["data", "build"],
      column: 3,
      lane: 0,
    },
    {
      id: "verify",
      title: "Challenge the result",
      task: "Check missing data, contradictory evidence, boundary cases and the acceptance contract; record actual verification outcomes.",
      output: "Validation and issue report",
      acceptance:
        "Checks have observed results, failures are resolved or disclosed, and claims match the evidence.",
      domains: ["reasoning", "coding", "safety"],
      dependsOn: ["integrate"],
      column: 4,
      lane: 0,
    },
    {
      id: "handoff",
      title: "Package the handoff",
      task: "Prepare the reproducible artifact, concise operating instructions and explicit limitations for human review.",
      output: "Reviewable artifact and runbook",
      acceptance:
        "Another person can reproduce the result and distinguish verified behavior from assumptions.",
      domains: ["professional", "language", "knowledge"],
      dependsOn: ["verify"],
      column: 5,
      lane: 0,
    },
  ];
  return { version: "atlas-skills/1.0", skill, goal: clean, steps };
}

export function scenarioCost(
  rate: ScenarioRate | undefined,
  workload: Workload,
): number | null {
  if (
    !rate ||
    ![rate.input, rate.output].every(
      (v) => v !== null && Number.isFinite(v) && v >= 0,
    )
  )
    return null;
  if (
    ![workload.inputTokens, workload.outputTokens].every(
      (v) => Number.isFinite(v) && v >= 0,
    )
  )
    return null;
  const cost =
    (rate.input! * workload.inputTokens +
      rate.output! * workload.outputTokens) /
    1_000_000;
  return cost > 0 && Number.isFinite(cost) ? cost : null;
}

/** A source-scoped ranking heuristic. Native scores never cross protocol boundaries. */
export function rankCandidates(
  data: RoutingData,
  sourceId: string,
  domains: string[],
  mode: RoutingMode,
  rates: Record<string, ScenarioRate>,
  workload: Workload,
): Candidate[] {
  const source = data.observations.filter((o) => o.sourceId === sourceId);
  const present = new Set(source.map((o) => o.modelId));
  const variants = data.benchmarks.filter(
    (b) =>
      domains.includes(b.domain) && source.some((o) => o.benchmarkId === b.id),
  );
  const ranked = new Map<string, number[]>();
  let total = 0;
  for (const variant of variants) {
    const cells = source.filter(
      (o) =>
        o.benchmarkId === variant.id &&
        o.value !== null &&
        Number.isFinite(o.value),
    );
    const counts = new Map<string, number>();
    cells.forEach((o) =>
      counts.set(o.modelId, (counts.get(o.modelId) || 0) + 1),
    );
    const peers = cells.filter((o) => counts.get(o.modelId) === 1);
    if (peers.length < 2) continue;
    total++;
    for (const cell of peers) {
      const betterThan = peers.filter((p) =>
        variant.direction === "lower"
          ? p.value! > cell.value!
          : p.value! < cell.value!,
      ).length;
      const tied = peers.filter((p) => p.value === cell.value).length;
      const percentile =
        ((betterThan + (tied - 1) / 2) / (peers.length - 1)) * 100;
      ranked.set(cell.modelId, [
        ...(ranked.get(cell.modelId) || []),
        percentile,
      ]);
    }
  }
  return data.models
    .filter((m) => present.has(m.id))
    .map((model): Candidate => {
      const ranks = ranked.get(model.id) || [];
      const sum = ranks.reduce((a, b) => a + b, 0);
      const capability = ranks.length ? sum / ranks.length : null;
      const conservativeScore = ranks.length && total ? sum / total : null;
      const cost = scenarioCost(rates[model.id], workload);
      return {
        model,
        capability,
        conservativeScore,
        coverage: total ? ranks.length / total : 0,
        cost,
        value:
          cost !== null && conservativeScore !== null
            ? conservativeScore / cost
            : null,
        evidence: source.filter(
          (o) =>
            o.modelId === model.id &&
            variants.some((b) => b.id === o.benchmarkId),
        ),
        measured: ranks.length,
        total,
        eligible:
          conservativeScore !== null &&
          (mode === "capability" || cost !== null),
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        (mode === "value"
          ? (b.value ?? -1) - (a.value ?? -1)
          : (b.conservativeScore ?? -1) - (a.conservativeScore ?? -1)) ||
        b.coverage - a.coverage ||
        a.model.name.localeCompare(b.model.name),
    );
}

export const initialRun = (plan: TaskPlan): StepRun[] =>
  plan.steps.map((s) => ({
    id: s.id,
    status: "queued",
    ticks: 0,
    attempts: 0,
  }));
export function advanceRun(plan: TaskPlan, current: StepRun[]): StepRun[] {
  const next = current.map(
    (s): StepRun =>
      s.status === "running"
        ? {
            ...s,
            ticks: s.ticks + 1,
            status: s.ticks + 1 >= 3 ? "succeeded" : "running",
          }
        : { ...s },
  );
  for (const step of plan.steps) {
    const state = next.find((s) => s.id === step.id)!;
    if (state.status !== "queued") continue;
    const dependencies = step.dependsOn.map(
      (id) => next.find((s) => s.id === id)!,
    );
    if (
      dependencies.some((d) => d.status === "failed" || d.status === "blocked")
    )
      state.status = "blocked";
    else if (dependencies.every((d) => d.status === "succeeded")) {
      state.status = "running";
      state.attempts++;
    }
  }
  return next;
}
export function failRunStep(
  plan: TaskPlan,
  current: StepRun[],
  id: string,
): StepRun[] {
  if (current.find((s) => s.id === id)?.status !== "running") return current;
  const next = current.map(
    (s): StepRun => (s.id === id ? { ...s, status: "failed" } : { ...s }),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of plan.steps) {
      const state = next.find((s) => s.id === step.id)!;
      if (
        state.status === "queued" &&
        step.dependsOn.some((id) =>
          ["failed", "blocked"].includes(next.find((s) => s.id === id)!.status),
        )
      ) {
        state.status = "blocked";
        changed = true;
      }
    }
  }
  return next;
}
export function retryRunStep(current: StepRun[], id: string): StepRun[] {
  if (current.find((s) => s.id === id)?.status !== "failed") return current;
  return current.map(
    (s): StepRun =>
      s.id === id || s.status === "blocked"
        ? { ...s, status: "queued", ticks: 0 }
        : { ...s },
  );
}
