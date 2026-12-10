import type {
  FrontierModel,
  ScoreBenchmark,
  ScoreObservation,
} from "./modelScores";
import type { RankEntry } from "./modelCard.types";
import { competitionRank } from "./cohort";

export type SkillKind = "research" | "full-stack" | "visualization";
export type RoutingMode = "capability" | "value";
export type StepStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "blocked";

/**
 * One entry of a step's ordered routing declaration: the exact benchmark ids
 * (ScoreBenchmark.id, matched by equality, never by prefix) that stand for
 * one evaluation across reports, and why that evaluation fits the step.
 * Ids are never pooled: the first single id a report holds with at least two
 * numeric cells decides, and the cohort is exactly (sourceId, that id).
 */
export interface DecidingEvaluation {
  benchmarkIds: string[];
  rationale: string;
}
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
  decidingEvaluations: DecidingEvaluation[];
}
export interface TaskPlan {
  version: "atlas-skills/1.0";
  /** The routing rule's own version: one declared cohort per step. */
  routingVersion: "routing/1";
  skill: SkillKind;
  goal: string;
  steps: PlanStep[];
}
export interface ScenarioRate {
  input: number | null;
  output: number | null;
}
/** Tokens per step. A blank field is missing (null), never zero. */
export interface Workload {
  inputTokens: number | null;
  outputTokens: number | null;
}
export interface RoutingData {
  models: FrontierModel[];
  benchmarks: ScoreBenchmark[];
  observations: ScoreObservation[];
}

/* ---- Simulation --------------------------------------------------------- */

export type AttemptOutcome = "running" | "succeeded" | "failed" | "blocked";
/**
 * One span on the run ledger, in simulated ticks. A blocked span is a wait,
 * not an attempt: its attempt number is 0.
 */
export interface AttemptSpan {
  attempt: number;
  startTick: number;
  endTick: number | null;
  outcome: AttemptOutcome;
}
export interface StepRun {
  id: string;
  status: StepStatus;
  ticks: number;
  attempts: number;
  history: AttemptSpan[];
}

/** Ticks a step needs to complete in the local simulation. */
export const STEP_TICKS = 3;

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

/* ---- Declared deciding evaluations (routing/1) ---------------------------
   Each step names, in order, the evaluations that stand for its work. Every
   id is exact and belongs to one of the step's domains; none is an index or
   other composite. The lists are product decisions with a visible reason,
   chosen so the default report (OpenAI GPT-6 Astra) routes every step of
   every skill; a report holding none of them asks the reader to choose. */

const GDPVAL: DecidingEvaluation = {
  benchmarkIds: [
    "gdpval-aa-v2",
    "gdpval-aa-v2-claude-fable-5-1-mythos-5-1",
    "gdpval-aa-v2-elo-score-kimi-k3",
    "gdpval-aa-v2-glm-5-3",
    "gdpval-aa-v2-glm-5-3-flash",
    "gdpval-aa-v2-glm-5-3-flash-model-card",
    "gdpval-aa-v2-inkling-small",
    "gdpval-aa-v2-grok-4-6",
    "gdpval-aa-v2-muse-spark-1-3",
    "gdpval-aa-v2-gemini-3-8-flash-flash-cyber",
  ],
  rationale:
    "GDPval-AA v2: expert-judged work products across occupations, the closest measure of scoping a deliverable the way a professional would.",
};
const AGENTS_LAST_EXAM: DecidingEvaluation = {
  benchmarkIds: ["agents-last-exam"],
  rationale:
    "Agents' Last Exam: long professional tasks judged against explicit success criteria.",
};
/* A rationale is printed as the deciding reason, so it claims only what
   every id it covers says of itself: the runs whose reports name "no tools"
   are one entry, and the variants whose reports name only the set (full,
   verified, text only) are the next, with no claim about tools. */
const HLE_NO_TOOLS: DecidingEvaluation = {
  benchmarkIds: [
    "humanity-s-last-exam-no-tools-claude-fable-5-1-mythos-5-1",
    "hle-without-tools-deepseek-v4-pro-0813",
  ],
  rationale:
    "Humanity's Last Exam without tools: expert questions answered from knowledge and reasoning alone.",
};
const HLE_SETS: DecidingEvaluation = {
  benchmarkIds: [
    "hle-full-kimi-k3",
    "hle-pass-1-instruct-full-set-deepseek-v4-1-flash-2026-09-10",
    "hle-verified-gemini-3-8-flash-flash-cyber",
    "hle-text-only-inkling-small",
  ],
  rationale:
    "Humanity's Last Exam (full, verified or text-only set): expert questions across many fields, under each report's own conditions.",
};
const HLE_WITH_TOOLS: DecidingEvaluation = {
  benchmarkIds: [
    "humanity-s-last-exam-with-tools-claude-fable-5-1-mythos-5-1",
    "hle-full-w-tools-kimi-k3",
    "hle-w-tools-glm-5-3",
    "hle-with-tools-glm-5-3-flash",
    "hle-with-tools-glm-5-3-flash-model-card",
    "hle-with-tools-inkling-small",
    "hle-with-tools-deepseek-v4-pro-0813",
    "hle-w-tools-pass-1-instruct-deepseek-v4-1-flash-2026-09-10",
  ],
  rationale:
    "Humanity's Last Exam with tools: expert answers that must be checked with search and code before they are claimed.",
};
const SWE_BENCH_PRO: DecidingEvaluation = {
  benchmarkIds: [
    "swe-bench-pro",
    "swe-bench-pro-minimax-m3",
    "swebench-pro-public-inkling-small",
  ],
  rationale:
    "SWE-bench Pro: changes across real repositories, where the contracts between modules decide whether the work passes.",
};
const DEEPSWE: DecidingEvaluation = {
  benchmarkIds: [
    "deepswe-v1-1",
    "deepswe-v1-1-glm-5-3",
    "deepswe-v1-1-grok-4-6",
    "deepswe-v1-1-muse-spark-1-3",
    "deepswe-v1-1-gemini-3-8-flash-flash-cyber",
    "deepswe-v1-1-resolved-instruct-deepseek-v4-1-flash-2026-09-10",
    "deepswe-v1-1-glm-5-3-flash",
    "deepswe-v1-1-glm-5-3-flash-model-card",
    "deepswe-kimi-k3",
    "deepswe-deepseek-v4-pro-0813",
    "deepswe-deepseek-v4-flash-vision-exp",
  ],
  rationale:
    "DeepSWE: long software-engineering tasks resolved inside real codebases.",
};

const BRIEF = [GDPVAL, AGENTS_LAST_EXAM, HLE_NO_TOOLS, HLE_SETS];
const EVIDENCE: DecidingEvaluation[] = [
  {
    benchmarkIds: ["browsecomp", "browsecomp-kimi-k3", "browsecomp-minimax-m3"],
    rationale:
      "BrowseComp: locating hard-to-find facts on the open web, the core of an evidence inventory.",
  },
  {
    benchmarkIds: [
      "deepsearchqa-f1-score-kimi-k3",
      "deepsearchqa-muse-spark-1-3",
    ],
    rationale:
      "DeepSearchQA: multi-step search that must return the complete set of answers, not one.",
  },
  {
    benchmarkIds: ["browsecomp-with-context-management-inkling-small"],
    rationale:
      "BrowseComp with context management: the same search task under that report's longer-context harness.",
  },
  {
    benchmarkIds: [
      "simpleqa-verified-inkling-small",
      "simpleqa-verified-em-base-deepseek-v4-1-flash-2026-09-10",
    ],
    rationale:
      "SimpleQA Verified: short factual answers checked against a verified key.",
  },
  {
    benchmarkIds: ["humanity-s-last-exam-w-tools"],
    rationale:
      "Humanity's Last Exam with tools: expert questions answered with search, as that report files it under knowledge.",
  },
];
const DESIGN_RESEARCH: DecidingEvaluation[] = [
  {
    benchmarkIds: [
      "gpqa-diamond",
      "gpqa-diamond-kimi-k3",
      "gpqa-diamond-inkling-small",
      "gpqa-diamond-pass-1-instruct-deepseek-v4-1-flash-2026-09-10",
    ],
    rationale:
      "GPQA Diamond: graduate-level science questions, where choosing the method comes before any calculation.",
  },
  HLE_NO_TOOLS,
  HLE_SETS,
  {
    benchmarkIds: ["critpt-inkling-small"],
    rationale:
      "CritPt: research-level physics problems set by working researchers.",
  },
];
const DESIGN_INTERFACES: DecidingEvaluation[] = [
  SWE_BENCH_PRO,
  {
    benchmarkIds: ["frontiercode-1-1-main-score"],
    rationale:
      "FrontierCode 1.1 Main: repository-scale coding tasks graded on working code.",
  },
  DEEPSWE,
];
const DESIGN_VISUAL: DecidingEvaluation[] = [
  {
    benchmarkIds: [
      "charxiv-rq-kimi-k3",
      "charxiv-rq-original-inkling-small",
      "charxiv-reasoning-no-tools-gemini-3-8-flash-flash-cyber",
    ],
    rationale:
      "CharXiv reasoning: reading scientific charts and reasoning about what they encode.",
  },
  {
    benchmarkIds: [
      "chartography-deepseek-v4-flash-vision-exp",
      "chartography-w-tools-pass-1-instruct-deepseek-v4-1-flash-2026-09-10",
    ],
    rationale: "Chartography: understanding charts as data, not pictures.",
  },
  {
    benchmarkIds: ["arc-agi-2", "arc-agi-2-inkling-small"],
    rationale:
      "ARC-AGI-2: abstraction over visual grids, used only when a report has no chart-reading evaluation.",
  },
];
const DATA_LAYER: DecidingEvaluation[] = [
  {
    benchmarkIds: ["terminal-bench-4-0"],
    rationale:
      "Terminal-Bench 4.0: data and systems work in a real terminal, filed under coding in that report.",
  },
  {
    benchmarkIds: ["terminal-bench-2-1"],
    rationale:
      "Terminal-Bench 2.1: the earlier terminal task set, filed under coding in that report.",
  },
  {
    benchmarkIds: [
      "nl2repo-glm-5-3",
      "nl2repo-deepseek-v4-pro-0813",
      "nl2repo-deepseek-v4-flash-vision-exp",
      "nl2repo-bench-score-instruct-deepseek-v4-1-flash-2026-09-10",
      "nl2repo-glm-5-3-flash",
    ],
    rationale:
      "NL2Repo: building a working repository from a written specification.",
  },
  DEEPSWE,
];
const BUILD_RESEARCH: DecidingEvaluation[] = [
  {
    benchmarkIds: ["frontiermath-tier-4-v2"],
    rationale:
      "FrontierMath Tier 4: research mathematics carried through to a checkable answer.",
  },
  {
    benchmarkIds: ["frontiermath-tier-1-3-v2"],
    rationale:
      "FrontierMath Tiers 1–3: advanced mathematics with checkable answers.",
  },
  {
    benchmarkIds: ["hmmt-feb-2026-inkling-small"],
    rationale:
      "HMMT February 2026: competition mathematics with exact answers.",
  },
  {
    benchmarkIds: ["aime-2026-inkling-small"],
    rationale: "AIME 2026: competition mathematics with exact answers.",
  },
];
const BUILD_WORKSPACE: DecidingEvaluation[] = [SWE_BENCH_PRO, DEEPSWE];
const BUILD_VISUAL: DecidingEvaluation[] = [
  {
    benchmarkIds: ["svg-bench-minimax-m3"],
    rationale:
      "SVG-Bench: generating correct vector graphics from a description.",
  },
  {
    benchmarkIds: [
      "frontiercode-1-1-extended-score",
      "frontiercode-v1-1-extended-grok-4-6",
    ],
    rationale:
      "FrontierCode 1.1 Extended: longer repository-scale coding tasks graded on working code.",
  },
  DEEPSWE,
];
const INTEGRATE: DecidingEvaluation[] = [
  {
    benchmarkIds: [
      "toolathlon",
      "toolathlon-verified-kimi-k3",
      "toolathlon-verified-glm-5-3",
      "toolathlon-verified-inkling-small",
      "toolathlon-verified-deepseek-v4-pro-0813",
      "toolathlon-verified-deepseek-v4-flash-vision-exp",
      "toolathlon-verified-glm-5-3-flash",
    ],
    rationale:
      "Toolathlon: long tasks that chain many tools and applications into one result.",
  },
  {
    benchmarkIds: [
      "mcp-atlas-kimi-k3",
      "mcp-atlas-minimax-m3",
      "mcp-atlas-public-inkling-small",
    ],
    rationale: "MCP Atlas: connecting a model to real tool servers.",
  },
  {
    benchmarkIds: [
      "automationbench",
      "automationbench-claude-fable-5-1-mythos-5-1",
      "automation-bench-kimi-k3",
      "automationbench-v1-0-6-glm-5-3",
      "automationbench-v1-0-6-glm-5-3-flash",
      "automationbench-v1-0-6-glm-5-3-flash-model-card",
      "automationbench-public-deepseek-v4-pro-0813",
      "automationbench-public-deepseek-v4-flash-vision-exp",
      "automationbench-public-v3-muse-spark-1-3",
      "automationbench-pass-1-instruct-deepseek-v4-1-flash-2026-09-10",
    ],
    rationale:
      "AutomationBench: joining applications and data into working automations.",
  },
];
const VERIFY: DecidingEvaluation[] = [
  {
    benchmarkIds: ["internal-hallucination-benchmark-lower-is-better"],
    rationale:
      "Hallucination rate: how often claims outrun the evidence. Lower is better.",
  },
  {
    benchmarkIds: ["swebench-verified-inkling-small"],
    rationale:
      "SWE-bench Verified: changes accepted only when the repository's own tests pass.",
  },
  HLE_WITH_TOOLS,
];
const HANDOFF: DecidingEvaluation[] = [
  {
    benchmarkIds: ["ifbench-nvidia-nemotron-3-ultra", "ifbench-inkling-small"],
    rationale:
      "IFBench: following precise written instructions, as a runbook and its limits must.",
  },
  GDPVAL,
  {
    ...AGENTS_LAST_EXAM,
    benchmarkIds: [
      "agents-last-exam",
      "agent-s-last-exam-pass-1-instruct-deepseek-v4-1-flash-2026-09-10",
    ],
  },
];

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
      decidingEvaluations: BRIEF,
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
      decidingEvaluations: EVIDENCE,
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
      decidingEvaluations: research
        ? DESIGN_RESEARCH
        : visual
          ? DESIGN_VISUAL
          : DESIGN_INTERFACES,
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
      decidingEvaluations: DATA_LAYER,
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
      decidingEvaluations: research
        ? BUILD_RESEARCH
        : visual
          ? BUILD_VISUAL
          : BUILD_WORKSPACE,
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
      decidingEvaluations: INTEGRATE,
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
      decidingEvaluations: VERIFY,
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
      decidingEvaluations: HANDOFF,
    },
  ];
  return {
    version: "atlas-skills/1.0",
    routingVersion: "routing/1",
    skill,
    goal: clean,
    steps,
  };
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
      (v) => v !== null && Number.isFinite(v) && v >= 0,
    )
  )
    return null;
  const cost =
    (rate.input! * workload.inputTokens! +
      rate.output! * workload.outputTokens!) /
    1_000_000;
  return cost > 0 && Number.isFinite(cost) ? cost : null;
}

/** True when a workload field was left blank: its cost is missing, not zero. */
export const workloadMissing = (workload: Workload) =>
  workload.inputTokens === null || workload.outputTokens === null;

/* ---- routing/1: one declared cohort per step ----------------------------- */

/** Aggregates never decide or appear as a choice. */
export const AGGREGATE = /index/i;
/** A cohort needs at least this many numeric cells to rank anything. */
export const MIN_COHORT = 2;
/** The value route's rank window: 1–5, default 3. */
export const DEFAULT_K = 3;
export const clampK = (k: number) =>
  Math.min(5, Math.max(1, Math.round(Number.isFinite(k) ? k : DEFAULT_K)));

const isNumeric = (o: ScoreObservation) =>
  o.value !== null && Number.isFinite(o.value);

/** One cohort the reader may choose when no declared evaluation is present. */
export interface CohortOption {
  benchmarkId: string;
  name: string;
  unit: string;
  direction: "higher" | "lower";
  /** Numeric cells in this exact cohort (its n). */
  numeric: number;
  /** Every cell, with or without a number. */
  cells: number;
}

/** Where a candidate stands in the deciding cohort. */
export type Standing =
  | "routed" // the step's route
  | "eligible" // could route (a tie at rank 1, or inside rank K and priced)
  | "not-first" // capability: numeric, but not rank 1
  | "outside-k" // value: numeric, rank above K
  | "unpriced" // value: inside rank K, but no valid scenario cost
  | "no-number" // a cell in the cohort without a number
  | "not-in-cohort"; // evidence in the step's domains, none in this cohort

export interface RouteCandidate {
  model: FrontierModel;
  /** This model's cells in the deciding cohort, in report order. */
  cells: ScoreObservation[];
  /** The cell its rank refers to (its best numeric cell), else its first cell. */
  cell: ScoreObservation | null;
  /** Competition rank of that cell inside the exact deciding cohort. */
  rank: RankEntry | null;
  /** The report lists this model more than once in the cohort. */
  conditionsDiffer: boolean;
  cost: number | null;
  eligible: boolean;
  standing: Standing;
  /** Every cell of this model in the step's domains in this report. */
  evidence: ScoreObservation[];
}

export type RouteState =
  | "routed" // a deciding cohort and a route
  | "no-route" // a deciding cohort, but no eligible candidate (value, unpriced)
  | "choose" // no declared evaluation present; the reader picks a cohort
  | "no-evidence"; // no cohort in the step's domains at all

export interface StepRoute {
  stepId: string;
  sourceId: string;
  mode: RoutingMode;
  k: number;
  state: RouteState;
  /** The one evaluation that decides, or null. */
  deciding: {
    benchmark: ScoreBenchmark;
    /** Index of the declared entry that matched, or null for a reader's choice. */
    entry: number | null;
    rationale: string | null;
    chosen: boolean;
  } | null;
  /** Exactly the (sourceId, deciding benchmarkId) cells. */
  cohort: ScoreObservation[];
  /** Cohorts in the step's domains with at least MIN_COHORT numeric cells. */
  options: CohortOption[];
  candidates: RouteCandidate[];
  routed: RouteCandidate | null;
  /** Several models share rank 1 and the route took the first by name. */
  tieBrokenByName: boolean;
}

export interface RouteOptions {
  mode: RoutingMode;
  rates: Record<string, ScenarioRate>;
  workload: Workload;
  k?: number;
  /** The reader's cohort for a step with no declared evaluation present. */
  choice?: string | null;
}

/**
 * Routes one step by one exact cohort. Walk the step's declared entries in
 * order and each entry's ids in order; the first single id this report holds
 * with at least two numeric cells decides. Ranks follow that benchmark's own
 * direction (standard competition rank). Capability routes the model at rank
 * 1 (a tie goes to the first by name, and says so); Value routes the cheapest
 * priced model at rank K or better. No number here comes from two cohorts.
 */
export function routeStep(
  data: RoutingData,
  step: Pick<PlanStep, "id" | "domains" | "decidingEvaluations">,
  sourceId: string,
  options: RouteOptions,
): StepRoute {
  const k = clampK(options.k ?? DEFAULT_K);
  const { mode } = options;
  const benchmarkById = new Map(data.benchmarks.map((b) => [b.id, b]));
  const modelById = new Map(data.models.map((m) => [m.id, m]));
  const nameOf = (id: string) => modelById.get(id)?.name ?? id;
  const report = data.observations.filter((o) => o.sourceId === sourceId);
  const inDomains = report.filter((o) => {
    const b = benchmarkById.get(o.benchmarkId);
    return Boolean(b && step.domains.includes(b.domain));
  });
  const cellsOf = (benchmarkId: string) =>
    report.filter((o) => o.benchmarkId === benchmarkId);
  const numericIn = (benchmarkId: string) =>
    cellsOf(benchmarkId).filter(isNumeric).length;

  // Cohorts the reader could choose: in the step's domains, not aggregates,
  // with enough numbers to rank. Ordered by name, never by size.
  const optionIds = [...new Set(inDomains.map((o) => o.benchmarkId))];
  const choices: CohortOption[] = optionIds
    .map((id) => benchmarkById.get(id)!)
    .filter((b) => !AGGREGATE.test(b.id) && !AGGREGATE.test(b.name))
    .map((b) => ({
      benchmarkId: b.id,
      name: b.name,
      unit: b.unit,
      direction: b.direction,
      numeric: numericIn(b.id),
      cells: cellsOf(b.id).length,
    }))
    .filter((c) => c.numeric >= MIN_COHORT)
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.benchmarkId.localeCompare(b.benchmarkId),
    );

  // The declared walk: exact ids, in order, never pooled.
  let deciding: StepRoute["deciding"] = null;
  walk: for (const [entry, declared] of step.decidingEvaluations.entries())
    for (const id of declared.benchmarkIds) {
      const benchmark = benchmarkById.get(id);
      if (!benchmark || !step.domains.includes(benchmark.domain)) continue;
      if (AGGREGATE.test(id) || AGGREGATE.test(benchmark.name)) continue;
      if (numericIn(id) >= MIN_COHORT) {
        deciding = {
          benchmark,
          entry,
          rationale: declared.rationale,
          chosen: false,
        };
        break walk;
      }
    }
  if (!deciding && options.choice) {
    const chosen = choices.find((c) => c.benchmarkId === options.choice);
    if (chosen)
      deciding = {
        benchmark: benchmarkById.get(chosen.benchmarkId)!,
        entry: null,
        rationale: null,
        chosen: true,
      };
  }

  const cohort = deciding ? cellsOf(deciding.benchmark.id) : [];
  const evidenceModels = [...new Set(inDomains.map((o) => o.modelId))];
  const candidates: RouteCandidate[] = evidenceModels
    .filter((id) => modelById.has(id))
    .map((modelId) => {
      const model = modelById.get(modelId)!;
      const cells = cohort.filter((o) => o.modelId === modelId);
      const ranked = deciding
        ? cells
            .filter(isNumeric)
            .map((cell) => ({
              cell,
              rank: competitionRank(cell, cohort, deciding!.benchmark, nameOf),
            }))
            .filter((r): r is { cell: ScoreObservation; rank: RankEntry } =>
              Boolean(r.rank),
            )
            .sort((a, b) => a.rank.position - b.rank.position)
        : [];
      const best = ranked[0] ?? null;
      return {
        model,
        cells,
        cell: best?.cell ?? cells[0] ?? null,
        rank: best?.rank ?? null,
        conditionsDiffer: cells.length > 1,
        cost: scenarioCost(options.rates[modelId], options.workload),
        eligible: false,
        standing: "not-in-cohort" as Standing,
        evidence: inDomains.filter((o) => o.modelId === modelId),
      };
    });

  for (const c of candidates) {
    if (!c.cells.length) c.standing = "not-in-cohort";
    else if (!c.rank) c.standing = "no-number";
    else if (mode === "capability") {
      c.eligible = c.rank.position === 1;
      c.standing = c.eligible ? "eligible" : "not-first";
    } else if (c.rank.position > k) c.standing = "outside-k";
    else if (c.cost === null) c.standing = "unpriced";
    else {
      c.eligible = true;
      c.standing = "eligible";
    }
  }

  // Rows: ranked cells first (best first, then by name), then the cohort's
  // cells without a number, then models this cohort does not list.
  const group = (c: RouteCandidate) => (c.rank ? 0 : c.cells.length ? 1 : 2);
  candidates.sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.rank && b.rank ? a.rank.position - b.rank.position : 0) ||
      a.model.name.localeCompare(b.model.name),
  );

  const eligible = candidates.filter((c) => c.eligible);
  const routed =
    mode === "capability"
      ? (eligible[0] ?? null)
      : ([...eligible].sort(
          (a, b) =>
            a.cost! - b.cost! ||
            a.rank!.position - b.rank!.position ||
            a.model.name.localeCompare(b.model.name),
        )[0] ?? null);
  if (routed) routed.standing = "routed";
  const tieBrokenByName =
    mode === "capability" &&
    Boolean(routed) &&
    candidates.filter((c) => c.rank?.position === 1).length > 1;

  const state: RouteState = deciding
    ? routed
      ? "routed"
      : "no-route"
    : choices.length
      ? "choose"
      : "no-evidence";
  return {
    stepId: step.id,
    sourceId,
    mode,
    k,
    state,
    deciding,
    cohort,
    options: choices,
    candidates,
    routed,
    tieBrokenByName,
  };
}

/**
 * What the export states about a route: one report, one evaluation, one
 * rank in it. Every number here is a count of that one cohort, the reported
 * value as printed, or the reader's own scenario cost.
 */
export function routeRecord(route: StepRoute) {
  const r = route.routed;
  return {
    stepId: route.stepId,
    state: route.state,
    modelId: r?.model.id ?? null,
    sourceId: route.sourceId,
    benchmarkId: route.deciding?.benchmark.id ?? null,
    decidedBy: route.deciding
      ? route.deciding.chosen
        ? "reader choice"
        : `declared entry ${route.deciding.entry! + 1}`
      : null,
    unit: route.deciding?.benchmark.unit ?? null,
    direction: route.deciding?.benchmark.direction ?? null,
    displayValue: r?.cell?.displayValue ?? null,
    observationId: r?.cell?.id ?? null,
    rank: r?.rank
      ? {
          label: r.rank.label,
          position: r.rank.position,
          tied: r.rank.tied,
          cohortSize: r.rank.cohortSize,
        }
      : null,
    tieBrokenByName: route.tieBrokenByName,
    rankWindow: route.mode === "value" ? route.k : null,
    scenarioCost: r?.cost ?? null,
  };
}

/* ---- Simulation clock ---------------------------------------------------- */

export const initialRun = (plan: TaskPlan): StepRun[] =>
  plan.steps.map((s) => ({
    id: s.id,
    status: "queued",
    ticks: 0,
    attempts: 0,
    history: [],
  }));

/**
 * The simulated clock, read from the run itself: a running attempt stands at
 * its start plus its ticks; every other span at its end (or start, while a
 * wait is open). A fresh run stands at 0.
 */
export function runClock(run: StepRun[]): number {
  let clock = 0;
  for (const step of run)
    for (const span of step.history) {
      const at =
        span.outcome === "running"
          ? span.startTick + step.ticks
          : (span.endTick ?? span.startTick);
      if (at > clock) clock = at;
    }
  return clock;
}

const started = (run: StepRun[]) => run.some((s) => s.history.length > 0);

/** Close the step's open span with an outcome at a tick. */
function closeSpan(
  step: StepRun,
  tick: number,
  outcome: AttemptOutcome,
): AttemptSpan[] {
  const history = step.history.map((span) => ({ ...span }));
  const open = [...history].reverse().find((span) => span.endTick === null);
  if (open) {
    open.endTick = tick;
    open.outcome = outcome;
  }
  return history;
}

/**
 * One simulated tick. The first call starts the run at tick 0; each later
 * call is the next tick. Running steps advance; a step reaching
 * STEP_TICKS succeeds; queued steps start once every dependency succeeded, or
 * wait blocked when one failed or is blocked.
 */
export function advanceRun(
  plan: TaskPlan,
  current: StepRun[],
  tick = started(current) ? runClock(current) + 1 : 0,
): StepRun[] {
  const next = current.map((s): StepRun => {
    // A step the tick does not touch keeps its object, so a view that
    // memoises on it (the step details) does not re-render every tick.
    if (s.status !== "running") return s;
    const ticks = s.ticks + 1;
    return ticks >= STEP_TICKS
      ? {
          ...s,
          ticks,
          status: "succeeded",
          history: closeSpan(s, tick, "succeeded"),
        }
      : { ...s, ticks };
  });
  for (const step of plan.steps) {
    const index = next.findIndex((s) => s.id === step.id);
    const state = next[index];
    if (state.status !== "queued") continue;
    const dependencies = step.dependsOn.map(
      (id) => next.find((s) => s.id === id)!,
    );
    if (
      dependencies.some((d) => d.status === "failed" || d.status === "blocked")
    )
      next[index] = {
        ...state,
        status: "blocked",
        history: [
          ...state.history,
          { attempt: 0, startTick: tick, endTick: null, outcome: "blocked" },
        ],
      };
    else if (dependencies.every((d) => d.status === "succeeded")) {
      const attempts = state.attempts + 1;
      next[index] = {
        ...state,
        status: "running",
        attempts,
        history: [
          ...state.history,
          {
            attempt: attempts,
            startTick: tick,
            endTick: null,
            outcome: "running",
          },
        ],
      };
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
  const tick = runClock(current);
  const next = current.map(
    (s): StepRun =>
      s.id === id
        ? { ...s, status: "failed", history: closeSpan(s, tick, "failed") }
        : { ...s },
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of plan.steps) {
      const index = next.findIndex((s) => s.id === step.id);
      const state = next[index];
      if (
        state.status === "queued" &&
        step.dependsOn.some((d) =>
          ["failed", "blocked"].includes(next.find((s) => s.id === d)!.status),
        )
      ) {
        next[index] = {
          ...state,
          status: "blocked",
          history: [
            ...state.history,
            { attempt: 0, startTick: tick, endTick: null, outcome: "blocked" },
          ],
        };
        changed = true;
      }
    }
  }
  return next;
}
/**
 * Requeue the failed step and release every blocked step. The failed attempt
 * stays in the history beside the retry; a released wait ends now.
 */
export function retryRunStep(current: StepRun[], id: string): StepRun[] {
  if (current.find((s) => s.id === id)?.status !== "failed") return current;
  const tick = runClock(current);
  return current.map((s): StepRun => {
    if (s.id === id) return { ...s, status: "queued", ticks: 0 };
    if (s.status === "blocked")
      return {
        ...s,
        status: "queued",
        ticks: 0,
        history: closeSpan(s, tick, "blocked"),
      };
    return { ...s };
  });
}
