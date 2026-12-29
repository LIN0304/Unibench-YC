/*
 * What the Frontier Pulse film draws, from the same file as the model space.
 * scripts/build-front.mjs writes data.json with it when the data changes; the
 * page loads those few kilobytes. tests/pulse-film.test.ts fails when
 * data.json no longer says what this file says.
 */
import {
  frontierModelById,
  openObservations,
  scoreBenchmarkById,
  scoreObservations,
  scoreSources,
} from "../lib/modelScores";
import { models, readAt, tests } from "../space/data";

/*
 * The second half: the companies' own reports, every result in them once.
 */
const BY: [RegExp, string][] = [
  [/^mistral/, "Mistral AI"],
  [/^claude/, "Anthropic"],
  [/^openai/, "OpenAI"],
  [/^gemini/, "Google"],
  [/^kimi/, "Moonshot AI"],
  [/^qwen/, "Alibaba"],
  [/^glm/, "Z.ai"],
  [/^minimax/, "MiniMax"],
  [/^nvidia/, "NVIDIA"],
  [/^inkling/, "Thinking Machines Lab"],
  [/^grok/, "SpaceXSI"],
  [/^deepseek/, "DeepSeek"],
  [/^muse/, "Meta"],
];
const makerOf = (id: string) => {
  const maker = BY.find(([like]) => like.test(id))?.[1];
  if (!maker) throw new Error(`whose report is ${id}?`);
  return maker;
};
/** "OpenAI GPT-6 Astra release comparison" is the report on GPT-6 Astra. */
const reportName = (name: string) =>
  name
    .replace(/^(OpenAI|NVIDIA) /, "")
    .replace(/ (release|launch) comparison$/, "")
    .replace(/ official model card \(supplemental\)$/, " card")
    .replace(/ official model card$/, "")
    .replace(/ [+/] .*$/, "");
const reports = scoreSources
  .map(({ id, name, url, publishedAt }) => {
    const cells = openObservations.filter(({ sourceId }) => sourceId === id);
    const numbers = cells.filter(({ value }) => value !== null).length;
    return {
      ...{ id, url, cells, numbers },
      name: reportName(name),
      maker: makerOf(id),
      date: publishedAt?.slice(0, 10) ?? "",
    };
  })
  .filter(({ cells }) => cells.length)
  .sort((a, b) => b.cells.length - a.cells.length || a.id.localeCompare(b.id));
const placeOf = (id: string) => reports.findIndex((one) => one.id === id);
const modelOf = (id: string) => frontierModelById.get(id)!;
const testOf = (id: string) => scoreBenchmarkById.get(id)!.name;

/** One model in one test, with another number in OpenAI's next table. */
const [JULY, SEPTEMBER] = [
  "openai-gpt-5-6-2026-07-09",
  "openai-gpt-6-astra-2026-09-03",
];
const twice = openObservations
  .filter(({ sourceId, value }) => sourceId === JULY && value !== null)
  .flatMap((was) => {
    const now = openObservations.find(
      (one) =>
        one.sourceId === SEPTEMBER &&
        one.modelId === was.modelId &&
        one.benchmarkId === was.benchmarkId &&
        one.value !== null,
    );
    return now && now.displayValue !== was.displayValue ? [{ was, now }] : [];
  })
  .filter(({ was, now }) => Math.abs(now.value! - was.value!) >= 0.1)
  .sort(
    (a, b) =>
      Math.abs(b.now.value! - b.was.value!) -
      Math.abs(a.now.value! - a.was.value!),
  );

/** One report's results in one test. */
const inReport = (report: string, test: string) =>
  openObservations.filter(
    ({ sourceId, benchmarkId, value }) =>
      sourceId === report && benchmarkId === test && value !== null,
  );
const GOOGLE = "gemini-3-8-flash-flash-cyber";
const [EASY, HARD] = ["2-1", "4-0"].map(
  (version) => `terminal-bench-${version}-${GOOGLE}`,
);
const ATTACKS = `gray-swan-ipi-attack-success-rate-15-${GOOGLE}`;
const hard = new Map(
  inReport(GOOGLE, HARD).map(({ modelId, value }) => [modelId, value]),
);

const run = models.filter(({ scores }) => Object.keys(scores).length > 0);

export const pulseData = {
  readAt,
  exams: tests.map(({ id, label, name, what, url }) => ({
    ...{ id, label, name, what, url },
  })),
  /**
   * One line for each model, oldest first: name, maker, release day, "open"
   * when anyone can download it, METR's minutes with their range, then its
   * percent on each exam. An empty place is a number nobody published.
   */
  models: run.map((m) =>
    [
      m.name,
      m.maker,
      m.date,
      m.open ? "open" : "",
      m.minutes?.join("~") ?? "",
      ...tests.map(({ id }) => m.scores[id]?.[0] ?? ""),
    ].join("|"),
  ),
  evidence: {
    /** With the models that only a few can use, which the film leaves out. */
    all: scoreObservations.length,
    /** name, whose, day, page, results with a number, results without. */
    reports: reports.map(({ name, maker, date, url, cells, numbers }) =>
      [name, maker, date, url, numbers, cells.length - numbers].join("|"),
    ),
    twice: {
      reports: [placeOf(JULY), placeOf(SEPTEMBER)],
      rows: twice.map(({ was, now }) =>
        [
          modelOf(was.modelId).name,
          modelOf(was.modelId).provider,
          testOf(was.benchmarkId),
          was.value,
          now.value,
        ].join("|"),
      ),
    },
    /** The same models in the same report, in two versions of one test. */
    versions: {
      report: placeOf(GOOGLE),
      tests: [testOf(EASY), testOf(HARD)],
      rows: inReport(GOOGLE, EASY)
        .filter(({ modelId }) => hard.has(modelId))
        .map(({ modelId, value }) =>
          [
            modelOf(modelId).name,
            modelOf(modelId).provider,
            value,
            hard.get(modelId),
          ].join("|"),
        ),
    },
    /** How often an attack gets through: lower is better. */
    attacks: {
      report: placeOf(GOOGLE),
      test: testOf(ATTACKS),
      rows: inReport(GOOGLE, ATTACKS).map(({ modelId, value }) =>
        [modelOf(modelId).name, modelOf(modelId).provider, value].join("|"),
      ),
    },
  },
};
