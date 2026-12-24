/*
 * The figures on the three reference views (Ontology, Sources, Evidence),
 * each derived from the snapshot it describes: the catalog (atlas.json),
 * the ontology, each report's own capture state and the merged score files.
 *
 * Everything here is a count of catalog records, reports, mentions or score
 * observations, or a remainder of one of those counts. Nothing adds,
 * averages or ranks values across reports or evaluations, and nothing is
 * typed in by hand: when the snapshot changes, the views change with it
 * (tests/reference-data.test.ts pins today's numbers).
 */
import { domains, ontologyFacets } from "../data/ontology";
import type { Benchmark } from "./catalog";
import { atlas, benchmarks, evidenceLabels } from "./catalog";
import { dayOf, dayRangeLabel, formatDay } from "./modelCardLayout";
import {
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "./modelScores";
import { releaseCaptureState } from "./releaseCoverage";

/* ---- Words ----------------------------------------------------------- */

const SMALL = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];

/**
 * A count as the page prints it in a sentence or a head: under ten in
 * words ("six"), from ten as grouped digits ("1,084"), so a small count is
 * never a lone display digit.
 */
export function countWords(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < 10
    ? SMALL[n]
    : n.toLocaleString("en");
}

/** "1 catalog record", "527 catalog records". */
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** The catalog snapshot's own date, "6 Sep 2026". */
export function snapshotDay(): string {
  return formatDay(String(atlas.stats.snapshot_date ?? ""));
}

/**
 * When the score layer's primary publisher reports were retrieved, as one
 * range over every score source ("7–12 Sep 2026").
 */
export function scoreRetrievalRange(): string {
  const days = scoreSources
    .map((source) => dayOf(source.retrievedAt))
    .filter((day): day is number => day != null);
  if (!days.length) return "on an unrecorded date";
  return dayRangeLabel(Math.min(...days), Math.max(...days));
}

/* ---- Evidence status ------------------------------------------------- */

/** The catalog's four evidence statuses, strongest reference first. */
const STATUS_ORDER = [
  "page-retrieved",
  "search-indexed-primary",
  "source-linked",
  "report-only",
];

export interface StatusGroup {
  status: string;
  label: string;
  count: number;
  /** The report names it, but no public benchmark reference was established. */
  reportOnly: boolean;
}

/**
 * Every record counted once, under its own verification status, in the
 * order above. A status the order does not know is kept, after the four,
 * rather than dropped, so the groups always sum to the catalog.
 */
export function evidenceStatusPartition(
  items: readonly Benchmark[] = benchmarks,
): StatusGroup[] {
  const counts = new Map<string, number>();
  for (const item of items)
    counts.set(
      item.verification_status,
      (counts.get(item.verification_status) ?? 0) + 1,
    );
  const order = [
    ...STATUS_ORDER.filter((status) => counts.has(status)),
    ...[...counts.keys()].filter((status) => !STATUS_ORDER.includes(status)),
  ];
  return order.map((status) => ({
    status,
    label: evidenceLabels[status] ?? status.replaceAll("-", " "),
    count: counts.get(status) ?? 0,
    reportOnly: status === "report-only",
  }));
}

/**
 * Where each group of the evidence field sits, in cells of 8px on a 10px
 * pitch. From a wide enough frame the groups stand side by side on one
 * baseline, all `rows` cells tall, so each group's width is its count;
 * narrower, they stack and each wraps at the frame's width. A group whose
 * last row is short puts that short row on top, so every group stands on
 * the baseline with full rows.
 */
export interface FieldLayout {
  mode: "row" | "stack";
  rows: number;
  groups: { columns: number; rows: number; lead: number }[];
}

export const FIELD = {
  pitch: 10,
  cell: 8,
  groupGap: 28,
  /** A group's head never gets less room than this, however few its cells. */
  headMin: 112,
  /** Shortest and tallest side-by-side field. The layout takes the fewest
   *  rows that fit, so on a wide frame the field spans the cover. */
  minRows: 4,
  maxRows: 9,
};

export function statusFieldLayout(
  counts: readonly number[],
  width: number,
): FieldLayout {
  const shape = (count: number, columns: number) => {
    const cols = Math.max(1, Math.min(columns, count || 1));
    const rows = Math.max(1, Math.ceil(count / cols));
    // Cells before the first full row: the short row sits on top.
    const lead = count % cols === 0 ? 0 : count % cols;
    return { columns: cols, rows, lead };
  };
  for (let rows = FIELD.minRows; rows <= FIELD.maxRows; rows++) {
    const groups = counts.map((count) =>
      shape(count, Math.ceil(Math.max(1, count) / rows)),
    );
    const needed =
      groups.reduce(
        (sum, group) =>
          sum +
          Math.max(
            FIELD.headMin,
            group.columns * FIELD.pitch - (FIELD.pitch - FIELD.cell),
          ),
        0,
      ) +
      FIELD.groupGap * Math.max(0, counts.length - 1);
    if (needed <= width) return { mode: "row", rows, groups };
  }
  const columns = Math.max(
    1,
    Math.floor((width + (FIELD.pitch - FIELD.cell)) / FIELD.pitch),
  );
  const groups = counts.map((count) => shape(count, columns));
  return {
    mode: "stack",
    rows: Math.max(...groups.map((group) => group.rows)),
    groups,
  };
}

/* ---- Ontology -------------------------------------------------------- */

export interface LeafCount {
  domainId: string;
  id: string;
  label: string;
  description: string;
  count: number;
}

/** Catalog records per detailed capability, every leaf in ontology order. */
export function leafCounts(
  items: readonly Benchmark[] = benchmarks,
): LeafCount[] {
  const counts = new Map<string, number>();
  for (const item of items)
    for (const leaf of new Set(item.classification.leaves))
      counts.set(leaf, (counts.get(leaf) ?? 0) + 1);
  return domains.flatMap((domain) =>
    domain.children.map((leaf) => ({
      domainId: domain.id,
      id: leaf.id,
      label: leaf.label,
      description: leaf.description,
      count: counts.get(leaf.id) ?? 0,
    })),
  );
}

/** Records with no detailed capability: the unresolved and those with a domain only. */
export function recordsWithoutLeaf(
  items: readonly Benchmark[] = benchmarks,
): Benchmark[] {
  return items.filter((item) => item.classification.leaves.length === 0);
}

/** Records whose primary domain is not resolved; no domain card counts them. */
export function unresolvedRecords(
  items: readonly Benchmark[] = benchmarks,
): Benchmark[] {
  return items.filter(
    (item) => item.classification.primaryDomain === "unresolved",
  );
}

export interface FacetCoverage {
  values: {
    value: string;
    label: string;
    description: string;
    count: number;
  }[];
  /** Records with at least one value other than "Unspecified". */
  specified: number;
  /** Records whose only value is "Unspecified" (or that carry none). */
  unspecified: number;
  total: number;
}

/**
 * How much of the catalog one facet actually describes. A facet can hold
 * several values per record, so value counts may overlap; specified and
 * unspecified never do, and together they are every record.
 */
export function facetCoverage(
  facetId: string,
  items: readonly Benchmark[] = benchmarks,
): FacetCoverage {
  const facet = ontologyFacets.find((item) => item.id === facetId);
  const known = (values: readonly string[] | undefined) =>
    (values ?? []).filter((value) => value !== "unknown");
  const values = (facet?.values ?? [])
    .filter((value) => value.id !== "unknown")
    .map((value) => ({
      value: value.id,
      label: value.label,
      description: value.description,
      count: items.filter((item) =>
        (item.classification.facets[facetId] ?? []).includes(value.id),
      ).length,
    }));
  const specified = items.filter(
    (item) => known(item.classification.facets[facetId]).length > 0,
  ).length;
  return {
    values,
    specified,
    unspecified: items.length - specified,
    total: items.length,
  };
}

/* ---- Sources --------------------------------------------------------- */

/** The catalog's name for records found through their author, not a hub. */
export const AUTHOR_SOURCE = "Author / primary source";

export interface DiscoverySegment {
  name: string;
  count: number;
  /** False for the author / primary source segment. */
  hub: boolean;
}

/**
 * Where each record was found: one segment per hub with records, largest
 * first (ties by name), then the records found through their own author or
 * primary source. Every record sits in exactly one segment.
 */
export function discoveryPartition(
  items: readonly Benchmark[] = benchmarks,
): DiscoverySegment[] {
  const counts = new Map<string, number>();
  for (const item of items)
    counts.set(item.source, (counts.get(item.source) ?? 0) + 1);
  const hubs = [...counts.entries()]
    .filter(([name]) => name !== AUTHOR_SOURCE)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count, hub: true }));
  const author = counts.get(AUTHOR_SOURCE);
  return author
    ? [...hubs, { name: AUTHOR_SOURCE, count: author, hub: false }]
    : hubs;
}

/** Every registered hub with the records discovered through it (often none). */
export function hubRecordCounts(
  items: readonly Benchmark[] = benchmarks,
): { platform: (typeof atlas.platforms)[number]; count: number }[] {
  return atlas.platforms.map((platform) => ({
    platform,
    count: items.filter((item) => item.discovery_platform === platform.name)
      .length,
  }));
}

/* ---- The evidence chain ---------------------------------------------- */

export interface ChainSubsets {
  records: number;
  mentionedRecords: number;
  mentions: number;
  reportsWithRows: number;
  reportsTotal: number;
  /** Reports with no crosswalk rows, each in its own record's words. */
  uncountedReports: { name: string; words: string }[];
  scoreObservations: number;
  observationsOnLinkedBenchmarks: number;
  benchmarksLinked: number;
  benchmarksTotal: number;
}

/**
 * The three objects a reader might mistake for one another, and how much of
 * each reaches the next: which catalog records a report names, and which
 * score observations sit on an evaluation the catalog mapping links. Each is
 * a subset with a remainder, never a total that implies every observation
 * descends from the catalog.
 */
export function chainSubsets(): ChainSubsets {
  const catalogIds = new Set(benchmarks.map((item) => item.id));
  const mentioned = new Set(
    atlas.crosswalk
      .map((row) => row.catalog_id)
      .filter((id) => catalogIds.has(id)),
  );
  const states = atlas.releases.map((release) => ({
    name: release.name,
    state: releaseCaptureState(release.name),
  }));
  const linked = new Set(
    scoreBenchmarks
      .filter((benchmark) => benchmark.catalogIds.length > 0)
      .map((benchmark) => benchmark.id),
  );
  return {
    records: benchmarks.length,
    mentionedRecords: mentioned.size,
    mentions: atlas.crosswalk.length,
    reportsWithRows: states.filter(({ state }) => state.state === "captured")
      .length,
    reportsTotal: atlas.releases.length,
    uncountedReports: states.flatMap(({ name, state }) =>
      state.state === "captured" ? [] : [{ name, words: state.words }],
    ),
    scoreObservations: scoreObservations.length,
    observationsOnLinkedBenchmarks: scoreObservations.filter((row) =>
      linked.has(row.benchmarkId),
    ).length,
    benchmarksLinked: linked.size,
    benchmarksTotal: scoreBenchmarks.length,
  };
}
