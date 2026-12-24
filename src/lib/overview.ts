import { atlas, benchmarks } from "./catalog";
import { capabilityCount, domains } from "../data/ontology";
import {
  frontierModelById,
  frontierModels,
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
  return {
    source,
    cells: rows.length,
    numeric,
    missing: rows.length - numeric,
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
  min: number;
  max: number;
  signed: boolean;
}

export interface ResultLabel {
  /** The row's bold line. */
  title: string;
  /** The muted line beneath it. */
  detail: string;
}

/**
 * Labels for result rows. A model name can carry the configuration it ran in
 * ("DeepSeek V4.1 Flash · Codex"). When every row is one model in different
 * configurations, the configuration leads and the model sits beneath it, so
 * rows never truncate to the same words. Otherwise the model leads and its
 * configuration joins the provider beneath it.
 */
export function resultLabels(
  rows: { name: string; provider: string }[],
): ResultLabel[] {
  const parts = rows.map(({ name }) => {
    const at = name.indexOf(" · ");
    return at < 0
      ? { model: name, configuration: "" }
      : { model: name.slice(0, at), configuration: name.slice(at + 3) };
  });
  const oneModel =
    parts.length > 1 &&
    parts.every((p) => p.configuration && p.model === parts[0].model);
  return parts.map((p, i) =>
    oneModel
      ? { title: p.configuration, detail: p.model }
      : {
          title: p.model,
          detail: [p.configuration, rows[i].provider]
            .filter(Boolean)
            .join(" · "),
        },
  );
}

/** Bar extent that never clamps negatives and keeps percentages on 0–100. */
export function barExtent(values: number[], unit: string) {
  const max = unit === "%" ? Math.max(100, ...values) : Math.max(1, ...values);
  const min = Math.min(0, ...values);
  return { min, max, signed: min < 0 };
}

export function resultsFor(sourceId: string, benchmarkId: string): ResultSet {
  const benchmark = scoreBenchmarkById.get(benchmarkId);
  const rows = scoreObservations.filter(
    (o) => o.sourceId === sourceId && o.benchmarkId === benchmarkId,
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
    ...extent,
  };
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
    { id: "unresolved", label: "Unresolved", color: "#8a909c" },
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
export const modelDepth: ModelDepth[] = frontierModels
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

/** "2026-09-03" → "Sep 3" (or "Sep 3, 2026" with the year). */
export function shortDate(date: string | null | undefined, withYear = false) {
  if (!date) return "Undated";
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return date;
  return `${MONTHS[month - 1]} ${day}${withYear ? `, ${year}` : ""}`;
}
