/*
 * What the Comparison lab sets side by side: for each chosen test, one
 * report's results at a time, the skills it checks, the reports that use it
 * and the facts on its record.
 *
 * A column shows exactly one report's cohort. Numbers are ordered inside
 * that cohort only; nothing here averages, sums or ranks across tests, and
 * a cell without a number keeps the report's own words.
 */
import type { Benchmark } from "./catalog";
import {
  atlas,
  benchmarks,
  domainFor,
  evidenceLabels,
  leafLabel,
  safeUrl,
} from "./catalog";
import { domains } from "../data/ontology";
import { catalogScoreCohorts } from "./catalogScores";
import type { CatalogScoreCohort } from "./catalogScores";
import {
  cellState,
  cellStateLabel,
  cohortConditionsNote,
  positionOn,
  scaleFor,
} from "./cohort";
import { formatDay } from "./modelCardLayout";
import {
  frontierModelById,
  openObservations as scoreObservations,
} from "./modelScores";
import { isOlder } from "./modelRange";

export const MAX_TESTS = 6;

/** Ready-made sets: tests one report covers together, so models line up. */
export const STARTING_SETS: { label: string; ids: string[] }[] = [
  { label: "Coding", ids: ["B0125", "B0128", "B0129"] },
  { label: "Agents", ids: ["B0139", "B0138", "B0444"] },
  { label: "Reasoning", ids: ["B0443", "B0149", "B0010"] },
  { label: "Science", ids: ["B0048", "B0152", "B0153"] },
  { label: "Security", ids: ["B0155", "B0156", "B0158"] },
];

export const cohortId = (c: { sourceId: string; benchmarkId: string }) =>
  `${c.sourceId}|${c.benchmarkId}`;

/** A test's reports with results, newest first, undated last. */
export function reportsOf(testId: string): CatalogScoreCohort[] {
  return catalogScoreCohorts(testId).sort((a, b) =>
    a.publishedAt === b.publishedAt
      ? 0
      : a.publishedAt === null
        ? 1
        : b.publishedAt === null
          ? -1
          : a.publishedAt < b.publishedAt
            ? 1
            : -1,
  );
}

/**
 * The report each column opens on. When one report covers several of the
 * tests, those columns open on it (the newest such report), so the reader
 * compares one publisher's table; the others open on their newest report.
 */
export function openingReports(testIds: string[]): Map<string, string> {
  const reports = new Map(testIds.map((id) => [id, reportsOf(id)]));
  const covers = new Map<string, { tests: number; date: string }>();
  for (const list of reports.values())
    for (const sourceId of new Set(list.map((c) => c.sourceId))) {
      const seen = covers.get(sourceId);
      covers.set(sourceId, {
        tests: (seen?.tests ?? 0) + 1,
        date: list.find((c) => c.sourceId === sourceId)?.publishedAt ?? "",
      });
    }
  const widest = [...covers]
    .filter(([, c]) => c.tests > 1)
    .sort(
      ([, a], [, b]) => b.tests - a.tests || b.date.localeCompare(a.date),
    )[0]?.[0];
  const chosen = new Map<string, string>();
  for (const [id, list] of reports) {
    const cohort = list.find((c) => c.sourceId === widest) ?? list[0];
    if (cohort) chosen.set(id, cohortId(cohort));
  }
  return chosen;
}

export interface ResultRow {
  modelId: string;
  name: string;
  provider: string;
  /** The report's own text for the cell, or words for a missing one. */
  text: string;
  value: number | null;
  /** 0…1 on the cohort's scale; null without a number or a scale. */
  at: number | null;
  best: boolean;
}
export interface Results {
  rows: ResultRow[];
  /** False when the scale has no true zero, so a bar would mislead. */
  fromZero: boolean;
  scale: string;
  note: string | null;
}

const built = new Map<string, Results>();

/** One report's results on one test, best first, cells without numbers last. */
export function resultsOf(cohort: CatalogScoreCohort): Results {
  const key = cohortId(cohort);
  const known = built.get(key);
  if (known) return known;
  const cells = scoreObservations.filter(
    (o) =>
      o.sourceId === cohort.sourceId && o.benchmarkId === cohort.benchmarkId,
  );
  const values = cells.flatMap((o) =>
    cellState(o) === "numeric" ? [o.value!] : [],
  );
  const scale = scaleFor(cohort.unit, cohort.direction, values);
  const best = values.length
    ? cohort.direction === "higher"
      ? Math.max(...values)
      : Math.min(...values)
    : null;
  const rows = cells
    .map((o): ResultRow => {
      const state = cellState(o);
      const value = state === "numeric" ? o.value : null;
      const model = frontierModelById.get(o.modelId);
      return {
        modelId: o.modelId,
        name: model?.name ?? o.modelId,
        provider: model?.provider ?? "",
        text:
          value === null
            ? cellStateLabel(state, o.displayValue)
            : o.displayValue,
        value,
        at:
          value === null || scale.kind === "none"
            ? null
            : positionOn(scale, value),
        best: value !== null && value === best && values.length > 1,
      };
    })
    .sort((a, b) => {
      if (a.value === null || b.value === null)
        return (
          Number(a.value === null) - Number(b.value === null) ||
          a.name.localeCompare(b.name, "en")
        );
      const gap =
        cohort.direction === "higher" ? b.value - a.value : a.value - b.value;
      return gap || a.name.localeCompare(b.name, "en");
    });
  const results: Results = {
    rows,
    fromZero: scale.kind === "percent" || scale.kind === "zero",
    scale: `${cohort.unit === "%" ? "Percent" : cohort.unit === "score" ? "Score" : cohort.unit} · ${cohort.direction} is better`,
    note: cohortConditionsNote(cells),
  };
  built.set(key, results);
  return results;
}

/** Rows of results before "Show all". */
export const LEADING = 5;
/**
 * The rows a column opens on: its best recent models, in the report's own
 * order. Older ones wait under "Show all", but one that still holds the best
 * score stays in view, and a report with nothing recent opens on its first.
 */
export function openingRows({ rows }: Results): ResultRow[] {
  const recent = rows.filter((row) => row.best || !isOlder(row.modelId));
  return (recent.length ? recent : rows).slice(0, LEADING);
}

/** Models that have a number in two or more of the results on screen. */
export function sharedModels(shown: Results[]) {
  const seen = new Map<
    string,
    { name: string; provider: string; tests: number }
  >();
  for (const { rows } of shown)
    for (const row of rows) {
      if (row.value === null) continue;
      const model = seen.get(row.modelId);
      if (model) model.tests += 1;
      else
        seen.set(row.modelId, {
          name: row.name,
          provider: row.provider,
          tests: 1,
        });
    }
  return [...seen]
    .filter(([, m]) => m.tests > 1)
    .map(([modelId, m]) => ({ modelId, ...m }))
    .sort((a, b) => b.tests - a.tests || a.name.localeCompare(b.name, "en"));
}

/** The skills of a test, grouped under their domain, in the domain's order. */
export function skillsIn(b: Benchmark, domainId: string): string[] | null {
  if (!b.classification.domains.includes(domainId)) return null;
  const children = domainFor(domainId)?.children.map((c) => c.id) ?? [];
  return b.classification.leaves
    .filter((leaf) => children.includes(leaf))
    .map(leafLabel);
}

/** Releases whose own report names the test, once each, with its address. */
export function mentionsOf(testId: string) {
  const releases = new Map<string, string | null>();
  for (const row of atlas.crosswalk)
    if (row.catalog_id === testId && !releases.has(row.release))
      releases.set(row.release, safeUrl(row.source_url));
  return [...releases].map(([name, url]) => ({ name, url }));
}

export const linksOf = (b: Benchmark) =>
  (
    [
      ["Official page", b.canonical_url],
      ["Paper", b.paper_url],
      ["Code", b.code_url],
      ["Data", b.dataset_url],
    ] as const
  ).flatMap(([label, address]) => {
    const url = safeUrl(address);
    return url ? [{ label, url }] : [];
  });

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The facts on a record, in reading order. Every one is always shown. */
export const FACTS: { label: string; of: (b: Benchmark) => string }[] = [
  { label: "Source", of: (b) => b.source },
  { label: "Kind", of: (b) => capital(b.kind) },
  { label: "Subject", of: (b) => b.category || "Not specified" },
  { label: "Family", of: (b) => b.family || "Not specified" },
  { label: "Version", of: (b) => b.version_or_track || "Not specified" },
  { label: "Access", of: (b) => b.availability || "Not specified" },
  {
    label: "Evidence",
    of: (b) => evidenceLabels[b.verification_status] || b.verification_status,
  },
  { label: "Checked", of: (b) => formatDay(b.checked_on) },
  {
    label: "Skills assigned by",
    of: (b) =>
      ({
        inferred: "Inference from the record",
        reviewed: "Review",
        unresolved: "Not assigned yet",
      })[b.classification.confidence],
  },
  { label: "Note", of: (b) => b.notes || "None" },
];

/**
 * Facts split into the ones that tell the tests apart, which get a row, and
 * the ones that read the same for all of them, which are said once.
 */
export function factsOf(tests: Benchmark[]) {
  // A test that is its own family says nothing new under its own name.
  const rows = FACTS.map(({ label, of }) => ({
    label,
    values: tests.map(of),
  })).filter(({ values }) => values.some((v, i) => v !== tests[i].name));
  const same = (values: string[]) =>
    values.length > 1 && values.every((value) => value === values[0]);
  return {
    differ: rows.filter((row) => !same(row.values)),
    same: rows
      .filter((row) => same(row.values))
      .map((row) => ({ label: row.label, value: row.values[0] })),
  };
}

const reportCount = new Map(
  benchmarks.map((b) => [b.id, catalogScoreCohorts(b.id).length]),
);

/** Tests for the picker: every word must match; tests with results lead. */
export function findTests(
  query: string,
): { test: Benchmark; reports: number }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return benchmarks
    .filter((b) => {
      const text = [
        b.name,
        b.family,
        b.source,
        b.category,
        ...b.classification.leaves.map(leafLabel),
      ]
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .map((test) => ({ test, reports: reportCount.get(test.id) ?? 0 }))
    .sort(
      (a, b) =>
        b.reports - a.reports || a.test.name.localeCompare(b.test.name, "en"),
    );
}

export const allDomains = domains;
