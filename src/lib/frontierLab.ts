import type {
  ScoreBenchmark,
  ScoreDataset,
  ScoreObservation,
} from "./modelScores";

export interface ReleaseRegistryEntry {
  id: string;
  name: string;
  provider: string;
  releasedAt: string | null;
  status: string;
  sourceUrl: string;
  sourceTitle: string;
  verifiedAt: string;
  scoreModelIds: string[];
  notes: string;
}

export interface ReleaseRegistry {
  schemaVersion: number;
  verifiedAt: string;
  scope: string;
  models: ReleaseRegistryEntry[];
}

export function releaseCoverage(
  release: ReleaseRegistryEntry,
  observations: ScoreObservation[],
) {
  const identities = new Set(release.scoreModelIds);
  const rows = observations.filter((row) => identities.has(row.modelId));
  return {
    rows,
    numeric: rows.filter(
      (row) => row.value !== null && Number.isFinite(row.value),
    ).length,
    missing: rows.filter(
      (row) => row.value === null || !Number.isFinite(row.value),
    ).length,
    reports: new Set(rows.map((row) => row.sourceId)).size,
    configurations: new Set(rows.map((row) => row.modelId)).size,
  };
}

export type ProtocolStatus = "SAME" | "DIFF" | "UNKNOWN";
export interface ProtocolField {
  key: string;
  label: string;
  a: string | null;
  b: string | null;
  status: ProtocolStatus;
}

export function compareRecordedFields(
  a: ScoreObservation | null,
  b: ScoreObservation | null,
  dataset: ScoreDataset,
): ProtocolField[] {
  const source = (row: ScoreObservation | null) =>
    dataset.sources.find((s) => s.id === row?.sourceId);
  const metric = (row: ScoreObservation | null) =>
    dataset.benchmarks.find((m) => m.id === row?.benchmarkId);
  const configuration = (row: ScoreObservation | null) =>
    dataset.models.find((m) => m.id === row?.modelId)?.name;
  const fields: [
    string,
    string,
    string | null | undefined,
    string | null | undefined,
    string | null | undefined,
    string | null | undefined,
  ][] = [
    [
      "source",
      "Source report",
      source(a)?.name,
      source(b)?.name,
      source(a)?.id,
      source(b)?.id,
    ],
    [
      "evaluation",
      "Evaluation identity",
      metric(a)?.name,
      metric(b)?.name,
      metric(a)?.id,
      metric(b)?.id,
    ],
    [
      "unit",
      "Reported unit",
      metric(a)?.unit,
      metric(b)?.unit,
      metric(a)?.unit,
      metric(b)?.unit,
    ],
    [
      "direction",
      "Optimization direction",
      metric(a)?.direction,
      metric(b)?.direction,
      metric(a)?.direction,
      metric(b)?.direction,
    ],
    [
      "configuration",
      "Model / configuration",
      configuration(a),
      configuration(b),
      a?.modelId,
      b?.modelId,
    ],
    [
      "conditions",
      "Recorded conditions",
      a?.conditions,
      b?.conditions,
      a?.conditions,
      b?.conditions,
    ],
    ["date", "Report date", a?.date, b?.date, a?.date, b?.date],
  ];
  return fields.map(([key, label, aValue, bValue, aIdentity, bIdentity]) => ({
    key,
    label,
    a: aValue?.trim() || null,
    b: bValue?.trim() || null,
    status:
      !aValue?.trim() ||
      !bValue?.trim() ||
      !aIdentity?.trim() ||
      !bIdentity?.trim()
        ? "UNKNOWN"
        : aIdentity === bIdentity
          ? "SAME"
          : "DIFF",
  }));
}

export function rawScoreDelta(
  a: ScoreObservation | null,
  b: ScoreObservation | null,
  benchmarks: ScoreBenchmark[],
) {
  if (
    !a ||
    !b ||
    !a.sourceId.trim() ||
    a.sourceId !== b.sourceId ||
    a.benchmarkId !== b.benchmarkId ||
    a.value === null ||
    b.value === null ||
    !Number.isFinite(a.value) ||
    !Number.isFinite(b.value)
  )
    return null;
  const metric = benchmarks.find((m) => m.id === a.benchmarkId);
  if (!metric || !metric.unit) return null;
  const difference = b.value - a.value;
  if (!Number.isFinite(difference)) return null;
  return {
    value: Number(difference.toPrecision(12)),
    unit: metric.unit === "%" ? "percentage points" : metric.unit,
    direction: metric.direction,
  };
}

export interface ScenarioAssumptions {
  threshold: number;
  workItems: number;
  fanOut: number;
  validationCalls: number;
  retryLimit: number;
  secondsPerCall: number;
  costPerCall: number;
  requireConditions: boolean;
}

export const scenarioPresets: Record<
  string,
  Omit<ScenarioAssumptions, "threshold">
> = {
  Lean: {
    workItems: 12,
    fanOut: 1,
    validationCalls: 0,
    retryLimit: 0,
    secondsPerCall: 30,
    costPerCall: 0.02,
    requireConditions: false,
  },
  Verified: {
    workItems: 12,
    fanOut: 2,
    validationCalls: 1,
    retryLimit: 1,
    secondsPerCall: 30,
    costPerCall: 0.02,
    requireConditions: true,
  },
  Redundant: {
    workItems: 12,
    fanOut: 4,
    validationCalls: 2,
    retryLimit: 2,
    secondsPerCall: 30,
    costPerCall: 0.02,
    requireConditions: true,
  },
};

const bounded = (
  value: number,
  minimum: number,
  maximum: number,
  fallback: number,
  integer = false,
) => {
  const finite = Number.isFinite(value) ? value : fallback;
  const limited = Math.max(minimum, Math.min(maximum, finite));
  return integer ? Math.floor(limited) : limited;
};

export function normalizeScenario(
  input: ScenarioAssumptions,
): ScenarioAssumptions {
  return {
    threshold: bounded(input.threshold, -1e9, 1e9, 0),
    workItems: bounded(input.workItems, 1, 10000, 12, true),
    fanOut: bounded(input.fanOut, 1, 32, 2, true),
    validationCalls: bounded(input.validationCalls, 0, 16, 1, true),
    retryLimit: bounded(input.retryLimit, 0, 10, 1, true),
    secondsPerCall: bounded(input.secondsPerCall, 0, 86400, 30),
    costPerCall: bounded(input.costPerCall, 0, 10000, 0.02),
    requireConditions: Boolean(input.requireConditions),
  };
}

export function calculateScenario(
  rows: ScoreObservation[],
  benchmark: ScoreBenchmark | undefined,
  sourceId: string,
  input: ScenarioAssumptions,
) {
  const assumptions = normalizeScenario(input);
  const qualified = benchmark
    ? rows.filter(
        (row) =>
          row.sourceId === sourceId &&
          row.benchmarkId === benchmark.id &&
          row.value !== null &&
          Number.isFinite(row.value) &&
          (benchmark.direction === "lower"
            ? row.value <= assumptions.threshold
            : row.value >= assumptions.threshold) &&
          (!assumptions.requireConditions || Boolean(row.conditions.trim())),
      )
    : [];
  const candidates = [...new Set(qualified.map((row) => row.modelId))];
  const activeFanOut = Math.min(assumptions.fanOut, candidates.length);
  const blocked = candidates.length === 0;
  const baseCalls = blocked
    ? 0
    : assumptions.workItems * (activeFanOut + assumptions.validationCalls);
  const maximumCalls = baseCalls * (1 + assumptions.retryLimit);
  return {
    assumptions,
    qualified,
    candidates,
    activeFanOut,
    blocked,
    baseCalls,
    maximumCalls,
    serialSeconds: [
      baseCalls * assumptions.secondsPerCall,
      maximumCalls * assumptions.secondsPerCall,
    ] as [number, number],
    hypotheticalCost: [
      baseCalls * assumptions.costPerCall,
      maximumCalls * assumptions.costPerCall,
    ] as [number, number],
  };
}

export const scenarioFormulas = {
  candidates:
    "Numeric original cells from the selected report and evaluation that meet the directional threshold, optionally requiring recorded condition text. Candidate identities are exact model/configuration IDs.",
  activeFanOut: "min(requested fan-out, distinct candidate configurations)",
  baseCalls: "work items × (active fan-out + validation calls per work item)",
  maximumCalls: "base calls × (1 + retry limit per call)",
  time: "call slots × assumed seconds per call (serial total; no concurrency model)",
  cost: "call slots × assumed USD per call (user assumption; no provider pricing)",
  blocked:
    "If no candidates qualify, no workload is allocated. Validation model selection is unspecified.",
};
