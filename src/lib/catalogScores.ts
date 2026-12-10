/*
 * Reported scores for a catalog record, one entry per report cohort.
 *
 * A cohort is one exact (sourceId, benchmarkId) pair: the models one report
 * compared on one evaluation. A catalog record reaches a cohort only through
 * the score benchmark's own catalogIds, and nothing here pools, averages or
 * ranks across cohorts. Counts are counts of cells in one cohort, split by
 * kind, so a missing value is never read as zero. No function here returns
 * a value, a total of values or anything computed from two cohorts: the
 * inspector lists cohorts side by side, and the Comparison lab counts them.
 */
import { cellState, cohortKey } from "./cohort";
import {
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreObservations,
  scoreSourceById,
} from "./modelScores";

export interface CatalogScoreCohort {
  sourceId: string;
  benchmarkId: string;
  sourceName: string;
  publishedAt: string | null; // null renders "Undated"
  benchmarkName: string;
  unit: string;
  direction: "higher" | "lower";
  counts: {
    numeric: number;
    notReported: number;
    plottedWithoutNumber: number;
    notApplicable: number;
  };
}

/*
 * Publication order, undated reports last (an undated report has no place
 * among dated ones, so it is never slotted as the oldest or the newest),
 * then the report's name, then the evaluation's name.
 */
function byPublication(a: CatalogScoreCohort, b: CatalogScoreCohort) {
  if (a.publishedAt !== b.publishedAt) {
    if (a.publishedAt === null) return 1;
    if (b.publishedAt === null) return -1;
    return a.publishedAt < b.publishedAt ? -1 : 1;
  }
  return (
    a.sourceName.localeCompare(b.sourceName, "en") ||
    a.benchmarkName.localeCompare(b.benchmarkName, "en")
  );
}

/*
 * Built once, on first use: the snapshot is static, and the inspector asks
 * for every record the reader selects. Each cohort's cells are tallied by
 * cellState, the same reading the Model Card and the strata use, so a
 * report's "—" stays "not reported" and a chart point without a number
 * stays "plotted without a number".
 */
let byCatalog: Map<string, CatalogScoreCohort[]> | null = null;

function index() {
  if (byCatalog) return byCatalog;
  const cohorts = new Map<string, CatalogScoreCohort>();
  for (const o of scoreObservations) {
    const benchmark = scoreBenchmarkById.get(o.benchmarkId);
    if (!benchmark || benchmark.catalogIds.length === 0) continue;
    const key = cohortKey(o.sourceId, o.benchmarkId);
    let cohort = cohorts.get(key);
    if (!cohort) {
      const source = scoreSourceById.get(o.sourceId);
      cohort = {
        sourceId: o.sourceId,
        benchmarkId: o.benchmarkId,
        sourceName: source?.name ?? o.sourceId,
        publishedAt: source?.publishedAt ?? null,
        benchmarkName: benchmark.name,
        unit: benchmark.unit,
        direction: benchmark.direction,
        counts: {
          numeric: 0,
          notReported: 0,
          plottedWithoutNumber: 0,
          notApplicable: 0,
        },
      };
      cohorts.set(key, cohort);
    }
    const state = cellState(o);
    if (state === "numeric") cohort.counts.numeric += 1;
    else if (state === "unlabeled-chart-point")
      cohort.counts.plottedWithoutNumber += 1;
    else if (state === "not-applicable") cohort.counts.notApplicable += 1;
    else cohort.counts.notReported += 1;
  }
  const built = new Map<string, CatalogScoreCohort[]>();
  for (const cohort of cohorts.values()) {
    const benchmark = scoreBenchmarkById.get(cohort.benchmarkId)!;
    for (const catalogId of new Set(benchmark.catalogIds)) {
      const list = built.get(catalogId);
      if (list) list.push(cohort);
      else built.set(catalogId, [cohort]);
    }
  }
  for (const list of built.values()) list.sort(byPublication);
  byCatalog = built;
  return built;
}

/** One entry per (sourceId, benchmarkId) whose benchmark lists catalogId in catalogIds.
    Ordered by publishedAt ascending, undated last, then sourceName, then benchmarkName. */
export function catalogScoreCohorts(catalogId: string): CatalogScoreCohort[] {
  // Copies, so a caller can never change what the next record reads.
  return (index().get(catalogId) ?? []).map((cohort) => ({
    ...cohort,
    counts: { ...cohort.counts },
  }));
}

/** The number of cohorts, never a number of observations. */
export function catalogScoreCohortCount(catalogId: string): number {
  return index().get(catalogId)?.length ?? 0;
}

/** How much of the score dataset the catalog mapping reaches: evaluations (distinct benchmark ids)
    with a non-empty catalogIds, and all evaluations. 165 and 316 in the snapshot. */
export function catalogMappingCoverage(): { linked: number; total: number } {
  const ids = new Set(scoreBenchmarks.map((b) => b.id));
  const linked = new Set(
    scoreBenchmarks.filter((b) => b.catalogIds.length > 0).map((b) => b.id),
  );
  return { linked: linked.size, total: ids.size };
}
