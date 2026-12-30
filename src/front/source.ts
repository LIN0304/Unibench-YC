/*
 * What the front door shows, worked out from the same records and with the
 * same helpers as the dashboard. This runs when the data changes
 * (npm run data:front), not in the browser: the front door loads the few
 * kilobytes it writes instead of every report. tests/front.test.ts fails
 * when data.json no longer says what this file says. The boards are the
 * simple Overview's and lie in a file of their own (src/story/boards.json).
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
import { isHeld } from "../lib/publicModels";
import {
  dayOf,
  makers,
  models as every,
  pricePages,
  readAt,
  sixtyDays,
  testById,
  within,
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
        // A model nobody outside can use is in the report, not on this board.
        const open = set.ranked.filter(
          ({ observation, model }) => !isHeld(observation.modelId, model?.name),
        );
        return {
          source,
          benchmark,
          set,
          open,
          makers: new Set(open.map((r) => r.model?.provider)).size,
          skill: resultDomain(set.ranked[0].observation),
        };
      })
      .filter((c) => c.open.length >= ROWS && c.makers >= 3),
  );

/**
 * One test for each skill: the site's preferred test where there is one,
 * else the one with the most companies in the newest report, from a report
 * that is not on the board yet if possible.
 */
const shown = new Set<string>();
export const boards = SKILLS.flatMap((skill): Board[] => {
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
  const { source, benchmark, set, open } = pick;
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
      of: open.length,
      rows: open.slice(0, ROWS).map(({ observation, model, value }) => ({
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

/** The blocks are as tall as a score: a model nobody has run has none here. */
const models = every.filter(({ scores }) => Object.keys(scores).length > 0);
const named = makers.slice(0, -1);
const companies = [...new Set([...named, ...models.map((m) => m.maker)])];
/** The sixty days up to the day the numbers were read. */
const window = sixtyDays(dayOf(readAt));
const current = models.filter((m) => within(m, window));
/**
 * Two current models with the same score, to the percent, where one costs the
 * most times more.
 */
const [pair] = current
  .filter((m) => m.price && m.scores[STORY])
  .flatMap((old) =>
    current
      .filter(
        (now) =>
          now !== old &&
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
  readAt,
  from: window.from,
  makers: companies,
  rows: makers.length,
  tests: TESTS.map((id) => {
    const { label, name, url } = testById.get(id)!;
    return { label, name, url };
  }),
  models: models.map((m) =>
    [
      m.name,
      companies.indexOf(m.maker),
      m.day,
      m.price?.[0] ?? "",
      ...TESTS.map((id) => m.scores[id]?.[0] ?? ""),
    ].join("|"),
  ),
  pair: {
    old: models.indexOf(pair.old),
    now: models.indexOf(pair.now),
    maker: pair.now.maker,
    page: {
      name: pricePages[pair.now.price![1]].name,
      url: pricePages[pair.now.price![1]].url,
      readAt: pricePages[pair.now.price![1]].readAt,
    },
  },
};
