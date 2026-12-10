import { cellState } from "./cohort";
import { splitIdentityName } from "./identityName";
import type { CellState } from "./modelCard.types";
import type {
  ScoreBenchmark,
  ScoreDataset,
  ScoreObservation,
} from "./modelScores";

/** "1 report", "18 reports": every count in the lab says its own noun. */
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/**
 * What a report printed in a cell, in the order the lab lists it: numbers
 * first, then each kind of missing on its own. The three missing kinds are
 * never merged into one "nonnumeric" figure, and none of them is a zero.
 */
export const KIND_ORDER: CellState[] = [
  "numeric",
  "not-reported",
  "unlabeled-chart-point",
  "not-applicable",
];
export const KIND_WORDS: Record<CellState, string> = {
  numeric: "numeric",
  "not-reported": "not reported",
  "unlabeled-chart-point": "plotted without a number",
  "not-applicable": "not applicable",
};

/** Cells by kind (cellState), counted from the rows alone. */
export function kindCounts(
  rows: ScoreObservation[],
): Record<CellState, number> {
  const counts: Record<CellState, number> = {
    numeric: 0,
    "not-reported": 0,
    "unlabeled-chart-point": 0,
    "not-applicable": 0,
  };
  for (const row of rows) counts[cellState(row)] += 1;
  return counts;
}

/** The missing kinds that are present, each with its own count and words. */
export function missingKinds(counts: Record<CellState, number>) {
  return KIND_ORDER.filter(
    (state) => state !== "numeric" && counts[state] > 0,
  ).map((state) => ({
    state,
    count: counts[state],
    words: `${counts[state].toLocaleString("en")} ${KIND_WORDS[state]}`,
  }));
}

/**
 * The fine print under a cell with no number, in the report's terms. N/A
 * keeps the report's own text; none of the kinds is ever read as zero.
 */
export function missingNote(row: ScoreObservation): string {
  const state = cellState(row);
  if (state === "numeric") return "";
  if (state === "not-reported") return "Not reported by this report. Not zero.";
  if (state === "unlabeled-chart-point")
    return "Plotted without a number in this report. Not zero.";
  return `Not applicable in this report (printed “${row.displayValue}”). Not zero.`;
}

/**
 * A value with its unit, appended only when the report's display value does
 * not already carry it: "84.1 score", "71.2%", "3471 Elo".
 */
export function valueWithUnit(displayValue: string, unit: string) {
  if (!unit) return displayValue;
  if (unit === "%")
    return /%\s*$/.test(displayValue) ? displayValue : `${displayValue}%`;
  return displayValue.toLowerCase().includes(unit.toLowerCase())
    ? displayValue
    : `${displayValue} ${unit}`;
}

/**
 * A raw difference as text: "+3.9 score", "−2.5 percentage points". The
 * minus is U+2212 so it reads as a sign, and the number is exactly the
 * difference rawScoreDelta computed, never rounded to look tidier.
 */
export function formatDelta(delta: { value: number; unit: string }) {
  const magnitude = Math.abs(delta.value).toLocaleString("en", {
    maximumFractionDigits: 6,
  });
  const sign = delta.value > 0 ? "+" : delta.value < 0 ? "−" : "";
  return `${sign}${magnitude} ${delta.unit}`;
}

/**
 * A configuration's short name: "Codex" from "DeepSeek V4.1 Flash · Codex".
 * Only a " · " configuration is shortened. A parenthesised one ("Claude
 * Mythos (Fable 5.1, fewer safeguards)") keeps its whole name: its model is
 * part of what the parenthesis qualifies, so dropping it would name a
 * different identity.
 */
export function configurationLabel(name: string) {
  const parts = splitIdentityName(name);
  return parts.config && parts.separator === " · " ? parts.config : name;
}

/**
 * The words for an A/B pair in one sentence. Two configurations of the same
 * model are named by their configurations, "A 84.1 (Codex) and B 88.0
 * (Claude Code)"; any other pair is named in full, "A 30.4% for Claude
 * Mythos (Fable 5.1, fewer safeguards) and B …", so no identity loses its
 * model and no name gains a stray bracket.
 */
export function pairWords(
  a: { name: string; displayValue: string },
  b: { name: string; displayValue: string },
) {
  const pa = splitIdentityName(a.name);
  const pb = splitIdentityName(b.name);
  if (
    pa.config &&
    pb.config &&
    pa.separator === " · " &&
    pb.separator === " · " &&
    pa.base === pb.base
  )
    return `A ${a.displayValue} (${pa.config}) and B ${b.displayValue} (${pb.config})`;
  return `A ${a.displayValue} for ${a.name} and B ${b.displayValue} for ${b.name}`;
}

/**
 * Identifiers inside a report's own notes ("qwen3.8-max-2026-09-02") as
 * separate pieces, so a view can set them as code: they are names, not
 * dates, and never reformatted.
 */
const IDENTIFIER = /\b[a-z][a-z0-9.]*(?:-[a-z0-9.]+)*-20\d\d-\d\d-\d\d\b/g;
export function noteParts(text: string) {
  const parts: { text: string; code: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(IDENTIFIER)) {
    const start = match.index ?? 0;
    if (start > last)
      parts.push({ text: text.slice(last, start), code: false });
    parts.push({ text: match[0], code: true });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), code: false });
  return parts;
}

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

/** One identity of a release with its own counts, never its group's. */
export interface IdentityCount {
  id: string;
  numeric: number;
  cells: number;
  reports: number;
}

/**
 * A release's identities split apart (docs/DESIGN.md: identities never
 * inherit). The primary identity is the registry's first; the others are
 * its separately identified configurations. When the release's own id is
 * one of its identities, the others are harness configurations of it: the
 * same rule the Model Card's family diagram draws from the registry.
 * Counts are of cells, so summing them across identities is a count of
 * cells, never a pooled value.
 */
export function releaseIdentities(
  release: ReleaseRegistryEntry,
  observations: ScoreObservation[],
) {
  const identities: IdentityCount[] = release.scoreModelIds.map((id) => {
    const rows = observations.filter((row) => row.modelId === id);
    return {
      id,
      numeric: rows.filter(
        (row) => row.value !== null && Number.isFinite(row.value),
      ).length,
      cells: rows.length,
      reports: new Set(rows.map((row) => row.sourceId)).size,
    };
  });
  const [primary = null, ...others] = identities;
  return {
    identities,
    primary,
    others: {
      configurations: others.length,
      numeric: others.reduce((sum, identity) => sum + identity.numeric, 0),
      harness: others.length > 0 && release.scoreModelIds.includes(release.id),
    },
    numeric: identities.reduce((sum, identity) => sum + identity.numeric, 0),
  };
}

/**
 * The per-identity split beside a release total, only when the release
 * groups several identities: "36 numeric across 9 configurations: 20 for
 * DeepSeek V4.1 Flash, 16 across 8 harness configurations".
 */
export function identitySplitWords(
  release: ReleaseRegistryEntry,
  observations: ScoreObservation[],
  nameOf: (id: string) => string,
): string | null {
  const split = releaseIdentities(release, observations);
  if (!split.primary || split.others.configurations === 0) return null;
  const kind = split.others.harness
    ? plural(split.others.configurations, "harness configuration")
    : plural(split.others.configurations, "other configuration");
  return `${split.numeric.toLocaleString("en")} numeric across ${plural(
    split.identities.length,
    "configuration",
  )}: ${split.primary.numeric.toLocaleString("en")} for ${nameOf(
    split.primary.id,
  )}, ${split.others.numeric.toLocaleString("en")} across ${kind}`;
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

/**
 * The threshold in words, for the ruler's range input and its summary:
 * "at least 88.1 score, 7 of 9 numeric cells qualify". The count is of the
 * report's own numeric cells in this evaluation; cells without a number are
 * never counted as failing the threshold, because they were never measured.
 */
export function thresholdWords(
  direction: "higher" | "lower",
  threshold: number,
  unit: string,
  qualified: number,
  numeric: number,
) {
  const magnitude = Math.abs(threshold).toLocaleString("en", {
    maximumFractionDigits: 6,
  });
  const value = valueWithUnit(`${threshold < 0 ? "−" : ""}${magnitude}`, unit);
  return `${direction === "lower" ? "at most" : "at least"} ${value}, ${qualified.toLocaleString("en")} of ${plural(numeric, "numeric cell")} ${qualified === 1 ? "qualifies" : "qualify"}`;
}

/**
 * The step a threshold slider moves by: one unit of the finest decimal the
 * report printed (0.1 for "84.1"), so every printed value can be reached.
 */
export function thresholdStep(values: number[]) {
  let decimals = 0;
  for (const value of values) {
    const text = String(value);
    const dot = text.indexOf(".");
    if (dot >= 0) decimals = Math.max(decimals, text.length - dot - 1);
  }
  return 10 ** -Math.min(decimals, 3);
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
