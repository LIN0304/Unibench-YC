import { atlas, benchmarks } from "./catalog";
import { capabilityCount, domains } from "../data/ontology";
import {
  frontierModelById,
  frontierModels,
  isHeldModel,
  openModels,
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "./modelScores";
import type {
  FrontierModel,
  ScoreBenchmark,
  ScoreObservation,
  ScoreSource,
} from "./modelScores";
import { cellState, competitionRank, scaleFor } from "./cohort";
import type { CellState, RankEntry, ScaleSpec } from "./modelCard.types";

/** The evaluation the Model scores workspace opens with; preferred on ties. */
export const PREFERRED_EVALUATION = "terminal-bench-4-0";

export interface SourceSummary {
  source: ScoreSource;
  cells: number;
  numeric: number;
  missing: number;
  modelIds: string[];
  providers: string[];
  evaluations: number;
  /**
   * Cells by what the report printed (cellState): numeric, not reported,
   * plotted without a number, not applicable. `missing` is the last three
   * together; these keep them apart, so no surface calls a plotted point or
   * an N/A "missing".
   */
  kinds: Record<CellState, number>;
}

const summarize = (source: ScoreSource): SourceSummary => {
  const rows = scoreObservations.filter((o) => o.sourceId === source.id);
  const modelIds = [...new Set(rows.map((o) => o.modelId))];
  const providerCounts = new Map<string, number>();
  for (const id of modelIds) {
    const provider = frontierModelById.get(id)?.provider || "Unknown";
    providerCounts.set(provider, (providerCounts.get(provider) || 0) + 1);
  }
  const numeric = rows.filter((o) => o.value !== null).length;
  const kinds: Record<CellState, number> = {
    numeric: 0,
    "not-reported": 0,
    "unlabeled-chart-point": 0,
    "not-applicable": 0,
  };
  for (const o of rows) kinds[cellState(o)] += 1;
  return {
    source,
    cells: rows.length,
    numeric,
    missing: rows.length - numeric,
    kinds,
    modelIds,
    providers: [...providerCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([provider]) => provider),
    evaluations: new Set(rows.map((o) => o.benchmarkId)).size,
  };
};

/** Dated reports newest first, then undated reports by name. */
export const sourceSummaries: SourceSummary[] = scoreSources
  .map(summarize)
  .sort((a, b) => {
    const da = a.source.publishedAt;
    const db = b.source.publishedAt;
    if (da && db)
      return db.localeCompare(da) || a.source.name.localeCompare(b.source.name);
    if (da) return -1;
    if (db) return 1;
    return a.source.name.localeCompare(b.source.name);
  });

export const sourceSummaryById = new Map(
  sourceSummaries.map((s) => [s.source.id, s]),
);

/**
 * The newest dated report, whatever it holds: the one report the Overview's
 * bulk marks point at in amber (the feed's first row, the last publication
 * tick and the last Evidence-over-time column). One id, so two reports that
 * share a date never both claim it.
 */
export const newestSourceId = sourceSummaries.find((s) => s.source.publishedAt)
  ?.source.id;

/** The newest dated report that contains numeric results. */
export const latestSourceId =
  sourceSummaries.find((s) => s.source.publishedAt && s.numeric > 0)?.source
    .id || sourceSummaries[0]?.source.id;

export interface EvaluationOption {
  benchmark: ScoreBenchmark;
  numeric: number;
  total: number;
}

/** Evaluations in a report, best covered first. */
export function evaluationsForSource(sourceId: string): EvaluationOption[] {
  const counts = new Map<string, { numeric: number; total: number }>();
  for (const o of scoreObservations) {
    if (o.sourceId !== sourceId) continue;
    const entry = counts.get(o.benchmarkId) || { numeric: 0, total: 0 };
    entry.total += 1;
    if (o.value !== null) entry.numeric += 1;
    counts.set(o.benchmarkId, entry);
  }
  return [...counts.entries()]
    .flatMap(([id, count]) => {
      const benchmark = scoreBenchmarkById.get(id);
      return benchmark ? [{ benchmark, ...count }] : [];
    })
    .sort(
      (a, b) =>
        b.numeric - a.numeric ||
        Number(b.benchmark.id === PREFERRED_EVALUATION) -
          Number(a.benchmark.id === PREFERRED_EVALUATION) ||
        Number(b.benchmark.unit === "%") - Number(a.benchmark.unit === "%") ||
        a.benchmark.name.localeCompare(b.benchmark.name),
    );
}

export const defaultEvaluation = (sourceId: string) =>
  evaluationsForSource(sourceId)[0]?.benchmark.id;

export interface ResultRow {
  observation: ScoreObservation;
  model: FrontierModel | undefined;
  value: number;
}

export interface ResultSet {
  benchmark: ScoreBenchmark | undefined;
  ranked: ResultRow[];
  missing: ScoreObservation[];
  /** Cells of models nobody outside can use: counted here, never ranked. */
  held: number;
  min: number;
  max: number;
  signed: boolean;
}

/** Bar extent that never clamps negatives and keeps percentages on 0–100. */
export function barExtent(values: number[], unit: string) {
  const max = unit === "%" ? Math.max(100, ...values) : Math.max(1, ...values);
  const min = Math.min(0, ...values);
  return { min, max, signed: min < 0 };
}

const heldCells = (sourceId: string, benchmarkId: string) =>
  scoreObservations.filter(
    (o) =>
      o.sourceId === sourceId &&
      o.benchmarkId === benchmarkId &&
      isHeldModel(o.modelId),
  ).length;

/** "2 models in this report are not open to the public yet, so they are not listed." */
export const heldWords = (held: number) =>
  held
    ? `${held === 1 ? "1 model" : `${held} models`} in this report ${held === 1 ? "is" : "are"} not open to the public yet, so ${held === 1 ? "it is" : "they are"} not listed.`
    : "";

export function resultsFor(sourceId: string, benchmarkId: string): ResultSet {
  const benchmark = scoreBenchmarkById.get(benchmarkId);
  const rows = scoreObservations.filter(
    (o) =>
      o.sourceId === sourceId &&
      o.benchmarkId === benchmarkId &&
      !isHeldModel(o.modelId),
  );
  const direction = benchmark?.direction === "lower" ? 1 : -1;
  const ranked = rows
    .filter(
      (o): o is ScoreObservation & { value: number } =>
        o.value !== null && Number.isFinite(o.value),
    )
    .map((o) => ({
      observation: o,
      model: frontierModelById.get(o.modelId),
      value: o.value,
    }))
    .sort(
      (a, b) =>
        direction * (a.value - b.value) ||
        (a.model?.name || "").localeCompare(b.model?.name || ""),
    );
  const extent = barExtent(
    ranked.map((r) => r.value),
    benchmark?.unit || "",
  );
  return {
    benchmark,
    ranked,
    missing: rows.filter((o) => o.value === null),
    held: heldCells(sourceId, benchmarkId),
    ...extent,
  };
}

const modelName = (modelId: string) =>
  frontierModelById.get(modelId)?.name || modelId;

/**
 * Competition ranks for one result set, keyed by observation id. A result's
 * place is 1 + the results strictly better than it within this report and
 * evaluation only, so tied values share a place ("=2 of 9") and a row's
 * place never depends on where it happens to sit in the list. The `ranked`
 * order itself is left as it is; this only labels it.
 */
export function rankLabels(set: ResultSet): Map<string, RankEntry> {
  const labels = new Map<string, RankEntry>();
  const benchmark = set.benchmark;
  if (!benchmark) return labels;
  const cohort = [...set.ranked.map((r) => r.observation), ...set.missing];
  for (const row of set.ranked) {
    const rank = competitionRank(row.observation, cohort, benchmark, modelName);
    if (rank) labels.set(row.observation.id, rank);
  }
  return labels;
}

/** The numeral printed beside a row: "=2" for a tie, "" for a lone result. */
export const rankNumeral = (rank: RankEntry | undefined) =>
  rank?.rankable ? `${rank.tied ? "=" : ""}${rank.position}` : "";

/**
 * The scale a result set is drawn on: the shared cohort scale (nice ticks,
 * percentages on 0–100, Elo on this report's range), the same one the Model
 * Card uses for this report and evaluation.
 */
export function resultScale(set: ResultSet): ScaleSpec {
  return scaleFor(
    set.benchmark?.unit || "",
    set.benchmark?.direction ?? "higher",
    set.ranked.map((r) => r.value),
  );
}

export interface DomainCoverage {
  id: string;
  label: string;
  color: string;
  count: number;
  evidence: Record<string, number>;
}

/** Catalog records by primary capability, including unresolved identities. */
export const catalogCoverage: DomainCoverage[] = (() => {
  const rows = [
    ...domains.map((d) => ({ id: d.id, label: d.shortLabel, color: d.color })),
    { id: "unresolved", label: "Unresolved", color: "#998e84" },
  ].map((d) => {
    const records = benchmarks.filter((b) =>
      d.id === "unresolved"
        ? !domains.some((x) => x.id === b.classification.primaryDomain)
        : b.classification.primaryDomain === d.id,
    );
    const evidence: Record<string, number> = {};
    for (const b of records)
      evidence[b.verification_status] =
        (evidence[b.verification_status] || 0) + 1;
    return { ...d, count: records.length, evidence };
  });
  return rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
})();

export interface ModelDepth {
  model: FrontierModel;
  numeric: number;
  reports: number;
}

/** Models with the most published numeric results: reporting depth only. */
export const modelDepth: ModelDepth[] = openModels
  .map((model) => {
    const rows = scoreObservations.filter(
      (o) => o.modelId === model.id && o.value !== null,
    );
    return {
      model,
      numeric: rows.length,
      reports: new Set(rows.map((o) => o.sourceId)).size,
    };
  })
  .filter((d) => d.numeric > 0)
  .sort(
    (a, b) => b.numeric - a.numeric || a.model.name.localeCompare(b.model.name),
  );

const numeric = scoreObservations.filter((o) => o.value !== null).length;
const providerCounts = new Map<string, number>();
for (const m of frontierModels)
  providerCounts.set(m.provider, (providerCounts.get(m.provider) || 0) + 1);

export const collectionTotals = {
  records: benchmarks.length,
  domains: domains.length,
  capabilities: capabilityCount,
  models: frontierModels.length,
  providers: [...providerCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([provider, count]) => ({ provider, count })),
  cells: scoreObservations.length,
  numeric,
  missing: scoreObservations.length - numeric,
  sources: scoreSources.length,
  datedSources: scoreSources.filter((s) => s.publishedAt).length,
  evaluations: scoreBenchmarks.length,
  latestDate: sourceSummaries.find((s) => s.source.publishedAt)?.source
    .publishedAt,
  catalogSnapshot: String(atlas.stats.snapshot_date || ""),
  scoresRetrieved: [
    ...new Set(scoreSources.map((s) => s.retrievedAt.slice(0, 10))),
  ].sort(),
};

/**
 * Score dataset files that hold at least one observation: the evidence
 * atom's rings in the Overview hero (one ring per file). The same eager
 * modules modelScores already loads, so this adds nothing to the bundle.
 */
export const scoreDatasetFiles = Object.values(
  import.meta.glob("../../data/scores/*.json", {
    eager: true,
    import: "default",
  }) as Record<string, { observations?: unknown[] }>,
).filter(
  (d) => Array.isArray(d.observations) && d.observations.length > 0,
).length;

/**
 * The day the newest score report was retrieved: the status pill's
 * "Through" date on the Overview (App reads the same field), so the hero's
 * snapshot line and the ticker always agree.
 */
export const snapshotThrough =
  [...scoreSources]
    .map((s) => s.retrievedAt.slice(0, 10))
    .sort()
    .at(-1) || "";

/**
 * The shares the four collection modules meter. Each is a count of a
 * count (T-3), with the words printed beside it.
 */
export const collectionShares = {
  /** Catalog records whose source page was retrieved. */
  recordsRetrieved: benchmarks.filter(
    (b) => b.verification_status === "page-retrieved",
  ).length,
  /** Model configurations with at least one numeric result. */
  modelsWithNumeric: new Set(
    scoreObservations.filter((o) => o.value !== null).map((o) => o.modelId),
  ).size,
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2026-09-03" → "3 Sep" (or "3 Sep 2026" with the year). */
export function shortDate(date: string | null | undefined, withYear = false) {
  if (!date) return "Undated";
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return date;
  return `${day} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ""}`;
}

/** "2026-09-12" → "12 Sep 2026", the visible date style (SPEC §2.2). */
export function dayDate(date: string | null | undefined) {
  if (!date) return "Undated";
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return date;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}
