/*
 * The picture that opens a Journal essay: a few steps that say what the
 * essay says, drawn from the records it cites. Loaded with the story chunk
 * when such an essay opens; Essay.tsx shows it. Every count and score below
 * is read from the snapshot, never typed in.
 */
import pricing from "../../data/pricing/models.json";
import {
  availabilityRows,
  FIRST_PARTY,
  isUnavailable,
} from "../lib/availability";
import { benchmarkReviews, reviewVerdictLabels } from "../lib/benchmarkReviews";
import type { ReviewVerdict } from "../lib/benchmarkReviews";
import { cellState } from "../lib/cohort";
import { MISSING } from "../lib/inks";
import { money } from "../lib/liveModels";
import {
  frontierModelById,
  providerColor,
  scoreBenchmarkById,
  scoreObservations,
  scoreSourceById,
} from "../lib/modelScores";
import type { ScoreObservation } from "../lib/modelScores";
import { collectionTotals } from "../lib/overview";
import { groupBy, num, reportGo, resultCells, top, words } from "./cells";
import { chain, clouds, heroes, rows, stems } from "./figures";
import type { Draw, Stem } from "./figures";
import type { Cell, StoryGo, StoryStep } from "./types";

export interface EssayStory {
  cells: Cell[];
  steps: StoryStep[];
  /** What one mark is, and where it was read. */
  note: string;
}

const place = new Map(scoreObservations.map((o, i) => [o.id, i]));
/** One cited result, by its id; a wrong id fails the tests, not the reader. */
const cited = (id: string) => {
  const index = place.get(id);
  if (index === undefined) throw new Error(`No result ${id}`);
  const o = scoreObservations[index];
  // "61.3 ± 0.46" and "1,747.8 Elo" are 61.3 and 1,747.8 in large type.
  const [large] = o.displayValue.split(" ");
  return { index, value: o.displayValue, large, go: reportGo(o), o };
};
const unit = (o: ScoreObservation) =>
  scoreBenchmarkById.get(o.benchmarkId)!.unit;
const lower = (o: ScoreObservation) =>
  scoreBenchmarkById.get(o.benchmarkId)!.direction === "lower";
const where = (test: (o: ScoreObservation) => boolean) =>
  scoreObservations.flatMap((o, i) => (test(o) ? [i] : []));
const stem = (id: string, label: string): Stem => {
  const { index, value, go, o } = cited(id);
  return { index, label, value, go, at: o.value! };
};
/** As tall as the picture needs to be, in the middle of the room. */
const middle =
  (draw: Draw, high: number): Draw =>
  (area, n) => {
    const h = Math.min(area.h, high);
    return draw({ ...area, y: area.y + (area.h - h) / 2, h }, n);
  };
const tracks = (
  items: readonly Stem[],
  options: Parameters<typeof stems>[1],
): Draw => middle(stems(items, options), items.length * 74 + 34);
const PERCENT = [0, 50, 100].map((at) => ({ at, label: `${at}%` }));
const RESULT = "Each mark is one published result. Tap one to open it.";

const numbers = where((o) => o.value !== null);
const gaps = where((o) => o.value === null);
const byReport = groupBy(scoreObservations, (o) => o.sourceId).map((g) => ({
  label: scoreSourceById.get(g.key)!.name,
  members: g.members,
  go: { to: "report", id: g.key } as StoryGo,
}));
const byUnit = groupBy(scoreObservations, unit).map((g) => ({
  label: g.key,
  members: g.members,
}));

const DEEPSEEK = "deepseek-v4-1-flash-2026-09-10";
const setup = (key: string) =>
  `${DEEPSEEK}-deepswe-v1-1-resolved-scaffolds-${DEEPSEEK}-deepseek-v4-1-flash-harness-${key}`;

const startHere = (): EssayStory => ({
  cells: resultCells,
  note: RESULT,
  steps: [
    {
      title: "Every score keeps its report.",
      line: `${num(scoreObservations.length)} results from ${words(collectionTotals.sources, "report")}. We copied them. We did not run the tests.`,
      draw: rows(top(byReport, 9, "Other reports")),
    },
    {
      title: "Units never mix.",
      line: `Percentages, ratings and dollars: ${byUnit.length} units in all. We never blend them into one rank.`,
      via: "wave",
      draw: clouds(top(byUnit, 6, "Other units")),
    },
    {
      title: "A gap stays a gap.",
      line: `${num(gaps.length)} results have no number. They stay hollow. None of them counts as zero.`,
      via: "fly",
      draw: clouds([
        { label: "Has a number", members: numbers },
        { label: "No number", members: gaps },
      ]),
    },
  ],
});

const readScore = (): EssayStory => {
  const setups = where((o) => o.id.startsWith(setup("")) && o.value !== null)
    .map((index) => {
      const o = scoreObservations[index];
      const name = frontierModelById.get(o.modelId)!.name;
      return {
        index,
        label: /\(([^)]+)\)/.exec(name)?.[1] ?? name.split(" · ").at(-1)!,
        value: o.displayValue,
        at: o.value!,
        go: reportGo(o),
      };
    })
    .sort((a, b) => b.at - a.at);
  return {
    cells: resultCells,
    note: RESULT,
    steps: [
      {
        title: "Who reported it?",
        line: `Every number comes from one of ${collectionTotals.sources} reports. A maker's own report is a claim, not a proof.`,
        draw: rows(top(byReport, 9, "Other reports")),
      },
      {
        title: "Which test, exactly?",
        line: "Same model, same family name, two versions. Almost sixty points apart.",
        via: "tunnel",
        draw: tracks(
          [
            stem(
              `${DEEPSEEK}-terminal-bench-2-1-pass-1-instruct-${DEEPSEEK}-deepseek-v4-1-flash`,
              "Terminal-Bench 2.1",
            ),
            stem(
              `${DEEPSEEK}-terminal-bench-4-0-pass-1-instruct-${DEEPSEEK}-deepseek-v4-1-flash`,
              "Terminal-Bench 4.0",
            ),
          ],
          { max: 100, ticks: PERCENT },
        ),
      },
      {
        title: "Which setup?",
        line: `One model, one test, ${words(setups.length, "tool")} to run it in. The tool alone moves the score.`,
        via: "fly",
        draw: tracks(setups, { max: 100, ticks: PERCENT }),
      },
      {
        title: "Is higher better?",
        line: "Not always. For some tests, like how often an attack works, less is better.",
        via: "wave",
        draw: clouds([
          { label: "Higher is better", members: where((o) => !lower(o)) },
          { label: "Lower is better", members: where(lower) },
        ]),
      },
      {
        title: "What is missing?",
        line: `${num(gaps.length)} results have no number. A gap tells you about the report, not about the model.`,
        via: "fly",
        draw: clouds([
          { label: "Has a number", members: numbers },
          { label: "No number", members: gaps },
        ]),
      },
    ],
  };
};

const neverAverage = (): EssayStory => {
  const elo = cited("openai-gpt-5-6-2026-07-09--gdpval-aa-v2--gpt-5-6-sol");
  const rating = cited(
    `${DEEPSEEK}-codeforces-rating-instruct-${DEEPSEEK}-deepseek-v4-1-flash`,
  );
  const share = cited(
    "openai-gpt-6-astra-2026-09-03--terminal-bench-4-0--gpt-6-astra",
  );
  const score = cited(
    "inkling-small-prophet-arena-brier-score-inkling-small-inkling-small",
  );
  const index = cited(
    "inkling-small-forecastbench-no-search-brier-index-inkling-small-inkling-small",
  );
  const same = where(
    (o) =>
      o.benchmarkId === share.o.benchmarkId &&
      o.sourceId === share.o.sourceId &&
      o.value !== null,
  )
    .map((i) => {
      const o = scoreObservations[i];
      return {
        index: i,
        label: frontierModelById.get(o.modelId)!.name,
        value: o.displayValue,
        at: o.value!,
        go: reportGo(o),
      };
    })
    .sort((a, b) => b.at - a.at);
  return {
    cells: resultCells,
    note: RESULT,
    steps: [
      {
        title: "Add these up?",
        line: "A match rating, a coding rating and a share of tasks. The sum would mean nothing.",
        draw: heroes([
          { ...elo, value: elo.large, label: "An Elo rating" },
          { ...rating, value: rating.large, label: "A coding rating" },
          { ...share, value: share.large, label: "Tasks solved" },
        ]),
      },
      {
        title: `${byUnit.length} units.`,
        line: "Each hive is one unit. No sum turns one into another.",
        via: "burst",
        draw: clouds(top(byUnit, 7, "Other units")),
      },
      {
        title: "Two scores, two directions.",
        line: "Inkling-Small in one report. Both tests say Brier, and they point opposite ways.",
        via: "fly",
        draw: heroes([
          {
            ...score,
            value: score.large,
            label: "Brier score: lower is better",
          },
          {
            ...index,
            value: index.large,
            label: "Brier index: higher is better",
          },
        ]),
      },
      {
        title: "One test at a time.",
        line: "Same report, same test, same unit. Now the numbers can stand side by side.",
        via: "tunnel",
        draw: tracks(same, { max: 100, ticks: PERCENT, mark: share.index }),
      },
    ],
  };
};

const missing = (): EssayStory => {
  const zero = cited(
    "openai-gpt-6-astra-2026-09-03--internal-circumvention-benchmark-lower-is-better--gpt-6-astra",
  );
  const kind = (state: string) => where((o) => cellState(o) === state);
  return {
    cells: resultCells,
    note: "Each cell is one place in a published table. Hollow means no number.",
    steps: [
      {
        title: "Launch tables have holes.",
        line: `Of ${num(scoreObservations.length)} places in the tables, ${num(gaps.length)} have no number.`,
        draw: clouds([{ label: "Every place", members: where(() => true) }]),
      },
      {
        title: "Most people drop them.",
        line: "Or they write a zero. We keep them, hollow, beside the numbers.",
        via: "fly",
        draw: clouds([
          { label: "Has a number", members: numbers },
          { label: "No number", members: gaps },
        ]),
      },
      {
        title: "Three kinds of empty.",
        line: "Left out of the table, drawn in a chart without a number, or a test that does not apply.",
        via: "wave",
        draw: clouds([
          { label: "Not reported", members: kind("not-reported") },
          { label: "Drawn, no number", members: kind("unlabeled-chart-point") },
          { label: "Does not apply", members: kind("not-applicable") },
        ]),
      },
      {
        title: "Zero is a number.",
        line: "This zero is real. Here lower is better, so it is the best score there is.",
        via: "tunnel",
        draw: heroes([
          {
            ...zero,
            value: zero.large,
            label: "GPT-6 Astra, getting around its limits",
          },
        ]),
      },
    ],
  };
};

const price = (): EssayStory => {
  const astra = pricing.models.find((m) => m.modelId === "gpt-6-astra")!;
  const tiers = astra.tiers.filter((t) => t.input !== null);
  const color = providerColor(astra.provider);
  const open: StoryGo = {
    to: "everything",
    view: "live",
    params: { liveTab: "pricing" },
  };
  const cells: Cell[] = [
    ...tiers.map((t) => ({
      name: `${astra.modelName}, ${t.label}`,
      note: `${money(t.input)} per million tokens read, ${money(t.output)} per million written`,
      color,
      go: open,
    })),
    ...pricing.models.map((m) => ({
      name: m.modelName,
      note: m.conditions,
      color: m.priceStatus === "verified" ? providerColor(m.provider) : MISSING,
      hollow: m.priceStatus !== "verified",
      go: open,
    })),
  ];
  const of = (status: string) =>
    pricing.models.flatMap((m, i) =>
      m.priceStatus === status ? [i + tiers.length] : [],
    );
  const most = Math.max(...tiers.map((t) => t.input!));
  return {
    cells,
    note: "Read on each maker's own price page.",
    steps: [
      {
        title: "One model, many prices.",
        line: `GPT-6 Astra has ${tiers.length}. This is what a million tokens cost to read, in dollars.`,
        draw: tracks(
          tiers
            .map((t, index) => ({
              index,
              label: t.label.replace(" context", ""),
              at: t.input!,
              value: money(t.input),
              go: open,
            }))
            .sort((a, b) => a.at - b.at),
          {
            max: most,
            ticks: [0, most].map((at) => ({ at, label: `$${at}` })),
          },
        ),
      },
      {
        title: "No price is not free.",
        line: "A hollow cell means nobody lists a price for exactly this model.",
        via: "fly",
        draw: clouds(
          [
            { label: "Checked price", members: of("verified") },
            { label: "No listed price", members: of("unavailable") },
            { label: "Not published", members: of("not-published") },
          ],
          { cap: 44 },
        ),
      },
    ],
  };
};

const review = (): EssayStory => {
  const ink: Record<ReviewVerdict, string> = {
    verified: "#f8f0ed",
    flawed: "#bb6a51",
    "not-enough-information": "#928474",
  };
  const go: StoryGo = { to: "everything", view: "reviews" };
  const cells: Cell[] = benchmarkReviews.map((r) => ({
    name: r.benchmarkName,
    note: `${reviewVerdictLabels[r.verdict]}. ${r.summary}`,
    color: ink[r.verdict],
    sign:
      r.verdict === "verified"
        ? "checked"
        : r.verdict === "flawed"
          ? "cracked"
          : undefined,
    hollow: r.verdict === "not-enough-information",
    go,
  }));
  const of = (verdict: ReviewVerdict) =>
    benchmarkReviews.flatMap((r, i) => (r.verdict === verdict ? [i] : []));
  const named = (part: string) => {
    const index = benchmarkReviews.findIndex((r) =>
      r.benchmarkName.startsWith(part),
    );
    if (index < 0) throw new Error(`No review of ${part}`);
    return { index, label: benchmarkReviews[index].benchmarkName, go };
  };
  return {
    cells,
    note: "Verdicts are Epoch AI's own.",
    steps: [
      {
        title: "Someone tested the tests.",
        line: `Epoch AI looked at ${benchmarkReviews.length}. Only ${of("verified").length} passed.`,
        draw: clouds(
          [
            { label: "Verified", members: of("verified") },
            { label: "Flawed", members: of("flawed") },
            { label: "Can't tell", members: of("not-enough-information") },
          ],
          { cap: 74 },
        ),
      },
      {
        title: "Verified, in name only.",
        line: "Two tests are called Verified. One passed the check. The other did not.",
        via: "tunnel",
        draw: heroes([
          { ...named("SimpleQA Verified"), value: "Passed" },
          { ...named("SWE-bench Verified"), value: "Flawed" },
        ]),
      },
    ],
  };
};

const trace = (): EssayStory => {
  const cell = cited("minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7");
  const { sourceId, modelId, benchmarkId } = cell.o;
  const report = where((o) => o.sourceId === sourceId);
  const model = report.filter((i) => scoreObservations[i].modelId === modelId);
  const test = report.filter(
    (i) => scoreObservations[i].benchmarkId === benchmarkId,
  );
  const step = (index: number, label: string, column: number) => ({
    index,
    label,
    column,
    lane: 0,
    from: column ? [column - 1] : [],
    go: cell.go,
  });
  // The three stops before the number are not results: they get marks of
  // their own.
  const first = resultCells.length;
  const stops = [
    scoreSourceById.get(sourceId)!.name,
    frontierModelById.get(modelId)!.name,
    scoreBenchmarkById.get(benchmarkId)!.name,
  ].map((name, i) => ({
    name,
    note: ["The report", "The model", "The test"][i],
    color: "#ff7a1a",
    go: cell.go,
  }));
  return {
    cells: [...resultCells, ...stops],
    note: RESULT,
    steps: [
      {
        title: "Start with the report.",
        line: `${scoreSourceById.get(sourceId)!.name}. We keep a copy of the page as we read it.`,
        draw: clouds([{ label: "In this report", members: report }], {
          cap: 60,
        }),
      },
      {
        title: "Then the model.",
        line: `${words(model.length, "result")} of ${report.length} belong to ${frontierModelById.get(modelId)!.name}.`,
        via: "fly",
        draw: clouds(
          [{ label: frontierModelById.get(modelId)!.name, members: model }],
          { cap: 74 },
        ),
      },
      {
        title: "Then the test.",
        line: `BankerToolBench, as this report ran it, with ${words(test.length, "model")} in it.`,
        via: "wave",
        draw: tracks(
          test
            .flatMap((index) => {
              const o = scoreObservations[index];
              return o.value === null
                ? []
                : [
                    {
                      index,
                      label: frontierModelById.get(o.modelId)!.name,
                      at: o.value,
                      value: o.displayValue,
                      go: reportGo(o),
                    },
                  ];
            })
            .sort((a, b) => b.at - a.at),
          {
            max: 100,
            ticks: [0, 50, 100].map((at) => ({ at, label: `${at}` })),
            mark: cell.index,
          },
        ),
      },
      {
        title: `One number: ${cell.value}.`,
        line: "Four stops, and you can walk them again tomorrow. It says who claimed it, not that it is true.",
        via: "tunnel",
        draw: chain(
          [
            step(first, "Report", 0),
            step(first + 1, "Model", 1),
            step(first + 2, "Test", 2),
            { ...step(cell.index, "Number", 3), value: cell.value },
          ],
          { grow: true },
        ),
      },
    ],
  };
};

const leaves = (): EssayStory => {
  const tracked = availabilityRows().filter(
    (row) => row.platform === FIRST_PARTY,
  );
  const go: StoryGo = {
    to: "everything",
    view: "live",
    params: { liveTab: "availability" },
  };
  const name = (row: (typeof tracked)[number]) =>
    row.apiIds[0] ?? row.modelId ?? row.key;
  const cells: Cell[] = tracked.map((row) => ({
    name: name(row),
    note: `${row.provider}. ${isUnavailable(row) ? "No longer served by its maker." : "As its maker's pages last said."}`,
    color: isUnavailable(row) ? MISSING : providerColor(row.provider),
    hollow: isUnavailable(row),
    go,
  }));
  const of = (test: (row: (typeof tracked)[number]) => boolean) =>
    tracked.flatMap((row, i) => (test(row) ? [i] : []));
  const gone = of(isUnavailable);
  return {
    cells,
    note: "Each cell is one entry on its maker's own API.",
    steps: [
      {
        title: "Models retire.",
        line: `We follow ${num(tracked.length)} entries. ${num(gone.length)} can no longer be used.`,
        draw: clouds([
          { label: "Gone", members: gone },
          { label: "Leaving", members: of((r) => r.status === "deprecated") },
          { label: "Working", members: of((r) => r.status === "available") },
          {
            label: "Not checked",
            members: of(
              (r) =>
                !isUnavailable(r) &&
                r.status !== "deprecated" &&
                r.status !== "available",
            ),
          },
        ]),
      },
      {
        title: "Their scores stay.",
        line: "A retired model keeps its page and its results. Nothing is deleted.",
        via: "wave",
        draw: rows(
          top(
            groupBy(tracked, (row) =>
              isUnavailable(row) ? row.provider : null,
            ).map((g) => ({ label: g.key, members: g.members })),
            7,
            "Other makers",
          ),
        ),
      },
    ],
  };
};

const scenario = (): EssayStory => {
  const [tasks, tries, checks] = [12, 2, 1];
  const calls = tasks * (tries + checks);
  const cohort = where(
    (o) =>
      o.sourceId ===
        cited("minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7").o
          .sourceId &&
      /bankertoolbench/i.test(o.benchmarkId) &&
      o.value !== null,
  ).map((i) => scoreObservations[i]);
  const cells: Cell[] = [
    ...cohort.map((o) => resultCells[place.get(o.id)!]),
    ...Array.from({ length: calls * 2 }, (_, i) => ({
      name: i < calls ? `Call ${i + 1}` : `Second try ${i - calls + 1}`,
      note: "An example you can change. Nothing runs.",
      color: i < calls ? "#ff7a1a" : "#c98b52",
      hollow: i >= calls,
    })),
  ];
  const span = (from: number, many: number) =>
    Array.from({ length: many }, (_, i) => i + from);
  return {
    cells,
    note: "A worked example with the studio's own starting numbers.",
    steps: [
      {
        title: "Pick who may do the job.",
        line: "One test, four published scores. You choose how good is good enough.",
        draw: tracks(
          cohort
            .map((o, index) => ({
              index,
              label: frontierModelById.get(o.modelId)!.name,
              at: o.value!,
              value: o.displayValue,
              go: reportGo(o),
            }))
            .sort((a, b) => b.at - a.at),
          {
            max: 100,
            ticks: [0, 50, 100].map((at) => ({ at, label: `${at}` })),
          },
        ),
      },
      {
        title: "Count the calls.",
        line: `${tasks} tasks, ${tries} models each, ${checks} check: ${calls} calls.`,
        via: "burst",
        draw: clouds(
          [{ label: "Calls", members: span(cohort.length, calls) }],
          { cap: 60 },
        ),
      },
      {
        title: "Then count the retries.",
        line: `Try everything twice and it is ${calls * 2}. That is a sum, not a promise that it works.`,
        via: "wave",
        draw: clouds(
          [
            { label: "Calls", members: span(cohort.length, calls) },
            { label: "Retries", members: span(cohort.length + calls, calls) },
          ],
          { cap: 60 },
        ),
      },
    ],
  };
};

/** The essays that open with a picture, by slug. */
export const essays: Record<string, () => EssayStory> = {
  "start-here": startHere,
  "how-to-read-a-benchmark-score": readScore,
  "never-average-across-benchmarks": neverAverage,
  "missing-is-a-value": missing,
  "what-an-api-price-tells-you": price,
  "a-review-has-a-version": review,
  "trace-a-number-to-its-source": trace,
  "when-a-model-leaves-the-api": leaves,
  "what-a-scenario-can-tell-you": scenario,
};
