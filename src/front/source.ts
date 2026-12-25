/*
 * What the front door shows, worked out from the same records and with the
 * same helpers as the dashboard. This runs when the data changes
 * (npm run data:front), not in the browser: the front door loads the few
 * kilobytes it writes instead of every report. tests/front.test.ts fails
 * when data.json no longer says what this file says.
 */
import { domains } from "../data/ontology";
import { valueWithUnit } from "../lib/frontierLab";
import { REPORT_SHADES } from "../lib/inks";
import { scoreObservations } from "../lib/modelScores";
import type { ScoreObservation } from "../lib/modelScores";
import {
  collectionTotals,
  evaluationsForSource,
  PREFERRED_EVALUATION,
  resultScale,
  resultsFor,
  snapshotThrough,
  sourceSummaries,
} from "../lib/overview";
import { resultDomain } from "../story/cells";
import type { Board, FrontData } from "./types";

/** The skills a visitor can switch between, in this order. */
const SKILLS = ["coding", "science", "agents", "safety"];
const ROWS = 5;

/** A report per ring, smallest inside, so no ring is crowded. */
const rings = sourceSummaries
  .filter((s) => s.cells)
  .sort((a, b) => a.cells - b.cells);
const cells = rings.map(({ source }) =>
  scoreObservations.filter((o) => o.sourceId === source.id),
);
const squares = new Map(cells.flat().map((o, i) => [o.id, i]));

/** The companies are named by their marks, not by the colour of a square. */
const inks = [...REPORT_SHADES];
const shadeOf = (o: ScoreObservation) =>
  rings.findIndex((r) => r.source.id === o.sourceId) % inks.length;
const letter = (o: ScoreObservation) => {
  const small = String.fromCharCode(97 + shadeOf(o));
  return o.value === null ? small.toUpperCase() : small;
};

/**
 * The tests that can stand on the board: percentages where more is better,
 * from a dated report that sets at least three companies side by side.
 */
const candidates = sourceSummaries
  .filter(({ source }) => source.publishedAt)
  .flatMap(({ source }) =>
    evaluationsForSource(source.id)
      .filter((e) => e.benchmark.unit === "%")
      .filter((e) => e.benchmark.direction === "higher")
      .map(({ benchmark }) => {
        const set = resultsFor(source.id, benchmark.id);
        return {
          source,
          benchmark,
          set,
          makers: new Set(set.ranked.map((r) => r.model?.provider)).size,
          skill: resultDomain(set.ranked[0].observation),
        };
      })
      .filter((c) => c.set.ranked.length >= ROWS && c.makers >= 3),
  );

/**
 * One test for each skill: the site's preferred test where there is one,
 * else the one with the most companies in the newest report, from a report
 * that is not on the board yet if possible.
 */
const shown = new Set<string>();
const boards = SKILLS.flatMap((skill): Board[] => {
  const [pick] = candidates
    .filter((c) => c.skill === skill)
    .sort(
      (a, b) =>
        Number(b.benchmark.id === PREFERRED_EVALUATION) -
          Number(a.benchmark.id === PREFERRED_EVALUATION) ||
        Number(shown.has(a.source.id)) - Number(shown.has(b.source.id)) ||
        b.source.publishedAt!.localeCompare(a.source.publishedAt!) ||
        b.makers - a.makers ||
        a.benchmark.name.localeCompare(b.benchmark.name),
    );
  if (!pick) return [];
  const { source, benchmark, set } = pick;
  shown.add(source.id);
  const { max } = resultScale(set);
  return [
    {
      skill: domains.find((d) => d.id === skill)!.shortLabel,
      test: benchmark.name,
      testId: benchmark.id,
      report: source.name,
      reportId: source.id,
      ring: rings.findIndex((r) => r.source.id === source.id),
      url: source.url,
      date: source.publishedAt!,
      of: set.ranked.length,
      rows: set.ranked.slice(0, ROWS).map(({ observation, model, value }) => ({
        square: squares.get(observation.id)!,
        modelId: observation.modelId,
        model: model?.name ?? observation.modelId,
        maker: model?.provider ?? "Unknown",
        value: valueWithUnit(observation.displayValue, benchmark.unit),
        share: Math.round((value / max) * 1e4) / 1e4,
      })),
    },
  ];
});

export const frontData: FrontData = {
  numeric: collectionTotals.numeric,
  missing: collectionTotals.missing,
  reports: collectionTotals.sources,
  through: snapshotThrough,
  boards,
  inks,
  field: cells.map((row) => row.map(letter).join("")),
};
