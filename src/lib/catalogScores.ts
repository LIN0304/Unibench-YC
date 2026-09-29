/*
 * Reported scores for a catalog record, one entry per report cohort.
 *
 * A cohort is one exact (sourceId, benchmarkId) pair: the models one report
 * compared on one evaluation. A catalog record reaches a cohort only through
 * the score benchmark's own catalogIds, and nothing here pools, averages or
 * ranks across cohorts. Counts are counts of cells in one cohort, split by
 * kind, so a missing value is never read as zero.
 *
 * The signatures are frozen for the units that read them (the inspector owns
 * the bodies; the Comparison lab counts cohorts). Until the inspector fills
 * them in, every record reports no cohorts and the mapping reports no reach.
 */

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

/** One entry per (sourceId, benchmarkId) whose benchmark lists catalogId in catalogIds.
    Ordered by publishedAt ascending, undated last, then sourceName, then benchmarkName. */
export function catalogScoreCohorts(catalogId: string): CatalogScoreCohort[] {
  void catalogId;
  return [];
}

/** The number of cohorts, never a number of observations. */
export function catalogScoreCohortCount(catalogId: string): number {
  void catalogId;
  return 0;
}

/** How much of the score dataset the catalog mapping reaches: evaluations (distinct benchmark ids)
    with a non-empty catalogIds, and all evaluations. 165 and 316 in the snapshot. */
export function catalogMappingCoverage(): { linked: number; total: number } {
  return { linked: 0, total: 0 };
}
