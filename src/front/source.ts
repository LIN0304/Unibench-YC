/*
 * What the front door shows, worked out from the same records and with the
 * same helpers as the dashboard. This runs when the data changes
 * (npm run data:front), not in the browser: the front door loads the few
 * kilobytes it writes instead of every report. tests/front.test.ts fails
 * when data.json no longer says what this file says.
 */
import { domains } from "../data/ontology";
import { valueWithUnit } from "../lib/frontierLab";
import {
  collectionTotals,
  evaluationsForSource,
  PREFERRED_EVALUATION,
  resultScale,
  resultsFor,
  snapshotThrough,
  sourceSummaries,
} from "../lib/overview";
import {
  RECENT,
  makers,
  models,
  pricePages,
  readAt,
  recent,
  rowOf,
  testById,
} from "../space/data";
import type { TestId } from "../space/data";
import { resultDomain } from "../story/cells";
import type { Board, FrontData } from "./types";

/** The skills the story's first scene goes through, in this order. */
const SKILLS = ["coding", "science", "agents", "safety"];
const ROWS = 5;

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
      url: source.url,
      date: source.publishedAt!,
      of: set.ranked.length,
      rows: set.ranked.slice(0, ROWS).map(({ observation, model, value }) => ({
        modelId: observation.modelId,
        model: model?.name ?? observation.modelId,
        maker: model?.provider ?? "Unknown",
        value: valueWithUnit(observation.displayValue, benchmark.unit),
        share: Math.round((value / max) * 1e4) / 1e4,
      })),
    },
  ];
});

/* ---- The blocks ---------------------------------------------------------- */
/** The tests a visitor can switch between; the first one tells the story. */
const TESTS: TestId[] = ["maths", "program", "science", "facts"];
const [STORY] = TESTS;

/**
 * An older model and one from the last three months with the same score, to
 * the percent, where the older one costs the most times more.
 */
const [pair] = models
  .filter((m) => m.day < RECENT.from && m.price && m.scores[STORY])
  .flatMap((old) =>
    recent
      .filter(
        (now) =>
          now.price &&
          now.scores[STORY] &&
          now.scores[STORY][0] >= old.scores[STORY]![0] &&
          Math.round(now.scores[STORY][0]) ===
            Math.round(old.scores[STORY]![0]),
      )
      .map((now) => ({ old, now, times: old.price![0] / now.price![0] })),
  )
  .sort((a, b) => b.times - a.times);

export const frontData: FrontData = {
  numeric: collectionTotals.numeric,
  reports: collectionTotals.sources,
  through: snapshotThrough,
  boards,
  readAt,
  from: RECENT.from,
  makers: makers.length,
  tests: TESTS.map((id) => {
    const { label, name, url } = testById.get(id)!;
    return { label, name, url };
  }),
  models: models.map((m) =>
    [
      m.name,
      rowOf(m),
      m.day,
      m.price?.[0] ?? "",
      ...TESTS.map((id) => m.scores[id]?.[0] ?? ""),
    ].join("|"),
  ),
  pair: {
    old: pair.old.index,
    now: pair.now.index,
    maker: pair.now.maker,
    page: {
      name: pricePages[pair.now.price![1]].name,
      url: pricePages[pair.now.price![1]].url,
      readAt: pricePages[pair.now.price![1]].readAt,
    },
  },
};
