/*
 * The film's words, one beat after another: which scene is behind them, from
 * when to when its clock runs, and what the card says. Every number is worked
 * out from the records (film.ts), so the words stay true when the data moves.
 */
import {
  COMPANIES,
  THIS_YEAR,
  allRound,
  bestAt,
  endOf,
  exams,
  full,
  holders,
  lagOf,
  models,
  num,
  percent,
  results,
  tally,
  taken,
  timeWords,
  timed,
} from "./film";
import { clockAt } from "./scenes";
import type { Choice, SceneId } from "./scenes";

/** What the colours mean while a scene is on. */
export type Key = "companies" | "kinds" | "none";
export interface Beat {
  id: string;
  scene: SceneId;
  /** The part of the scene's clock that runs while this beat is read. */
  clock: [number, number];
  /** The name of the picture, on top of it. */
  title: string | ((choice: Choice) => string);
  /** What one cell is now. */
  cell: string;
  key: Key;
  head?: (choice: Choice) => string;
  body?: (choice: Choice) => string;
  note?: string;
  /** How long it takes to pass, in screens. */
  long?: number;
  /** The exam can be chosen here. */
  choose?: boolean;
}

const words = "no one two three four five six seven eight nine ten".split(" ");
export const count = (n: number) => words[n] ?? num(n);
const Count = (n: number) => count(n).replace(/^./, (c) => c.toUpperCase());
/** "a, b and c" */
const list = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const low = (label: string) => label.replace(/^./, (c) => c.toLowerCase());
const label = (exam: number) => low(exams[exam].label);

const year = (y: number, say: string): Beat => ({
  id: `year-${y}`,
  scene: "blocks",
  clock: [clockAt(endOf(y - 1)), clockAt(endOf(y))],
  title: "The best score so far",
  cell: "1 cell = 1 point",
  key: "companies",
  head: () => `${y}: ${num(taken(endOf(y)))} points`,
  body: () => say,
  long: 1.45,
});
const leap = (y: number) => {
  const all = exams.flatMap((_, exam) => {
    const [from, to] = [bestAt(exam, endOf(y - 1)), bestAt(exam, endOf(y))];
    return from && to ? [{ exam, from: from.score, to: to.score }] : [];
  });
  return all.sort((a, b) => b.to - b.from - (a.to - a.from));
};
const leapWords = (y: number) => {
  const [first, second] = leap(y);
  const say = ({ exam, from, to }: typeof first) =>
    `${label(exam)} from ${percent(from)} to ${percent(to)}`;
  return `In twelve months the best score in ${say(first)}${second ? `, and in ${say(second)}` : ""}.`;
};
const begun = exams.filter((_, exam) => bestAt(exam, endOf(2023))).length;

/** "OpenAI holds all six", or who holds how many. */
const holding = (y: number) => {
  const held = holders(endOf(y));
  const run = held.filter((company) => company >= 0).length;
  const each = COMPANIES.map(({ name }, company) => ({
    name,
    n: held.filter((one) => one === company).length,
  }))
    .filter(({ n }) => n)
    .sort((a, b) => b.n - a.n);
  const say =
    each.length === 1
      ? `${each[0].name} holds all ${count(run)}.`
      : `${list(each.map(({ name, n }) => `${name} holds ${count(n)}`))}.`;
  return { say, run };
};
const longest = timed.reduce((a, b) => (b.minutes![0] > a.minutes![0] ? b : a));
const plain = (name: string) => name.replace(/ \(.*/, "");
const [first, second, third] = COMPANIES.map(({ name }, i) => ({
  name,
  n: tally[i],
})).sort((a, b) => b.n - a.n);
const reached = (exam: number) =>
  new Date(lagOf(exam)!.first.model.day * 86_400_000).toLocaleDateString(
    "en-GB",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );

export const beats: Beat[] = [
  {
    id: "start",
    scene: "hero",
    clock: [0, 0],
    title: "",
    cell: "",
    key: "none",
    long: 1.15,
  },
  {
    id: "results",
    scene: "wall",
    clock: [0, 0.7],
    title: `${num(results.length)} exam results`,
    cell: "1 cell = 1 result",
    key: "companies",
    head: () => "One cell is one exam result",
    body: () =>
      `Epoch AI gave ${num(models.length)} public models up to ten exams. The colour is the company that made the model.`,
  },
  {
    id: "one-model",
    scene: "one",
    clock: [0, 1],
    title: allRound.name,
    cell: "1 cell = 1 exam",
    key: "none",
    head: () => "One model, ten exams",
    body: () =>
      `${allRound.name} is the newest model that sat all ten. Each cell fills up to its score.`,
  },
  {
    id: "points",
    scene: "blocks",
    clock: [0, 0],
    title: "The best score so far",
    cell: "1 cell = 1 point",
    key: "companies",
    head: () => "Now count the points",
    body: () =>
      "Each exam is a block of 100 cells, one for each point. An empty cell is a point no model has reached. We start in November 2022, when ChatGPT came out.",
  },
  year(
    2023,
    `Only ${count(begun)} of the ten exams have a result from a model of that year. The rest of the wall is dark.`,
  ),
  ...Array.from({ length: THIS_YEAR - 2023 }, (_, i) =>
    year(2024 + i, leapWords(2024 + i)),
  ),
  {
    id: "who",
    scene: "who",
    clock: [0, 1],
    title: "Who got there first",
    cell: "1 cell = 1 point",
    key: "companies",
    head: () => "Who took the points",
    body: () =>
      `Every cell keeps the colour of the company that reached it first: ${first.name} ${num(first.n)}, ${second.name} ${num(second.n)}, ${third.name} ${num(third.n)}. Everyone else has ${num(tally.reduce((a, b) => a + b) - first.n - second.n - third.n)}.`,
  },
  {
    id: "every-model",
    scene: "every",
    clock: [0, 1],
    title: ({ exam }) => `${exams[exam].label}, every model`,
    cell: "1 cell = 1 model",
    key: "companies",
    choose: true,
    long: 2,
    head: () => "Behind each record, everyone else",
    body: () =>
      "Now a cell is a model, placed by its release day and its score. The line is the best so far. Choose another exam on top.",
  },
  {
    id: "open",
    scene: "open",
    clock: [0, 1],
    title: ({ exam }) => `${exams[exam].label}, open and closed`,
    cell: "1 cell = 1 model",
    key: "kinds",
    choose: true,
    long: 1.7,
    head: ({ exam }) => {
      const lag = lagOf(exam)!;
      return `Free to download, ${lag.months} months behind`;
    },
    body: ({ exam }) => {
      const { open } = lagOf(exam)!;
      return `The best model you can download, ${open.model.name}, scores ${percent(open.score)} in ${label(exam)}. A closed one was that good in ${reached(exam)}.`;
    },
  },
  {
    id: "ten-charts",
    scene: "ten",
    clock: [0, 1],
    title: "Ten exams, one climb",
    cell: "1 cell = 1 model",
    key: "companies",
    long: 1.7,
    head: () => "The same climb, ten times",
    body: () =>
      `All ${num(results.length)} results are back on the screen, each in the chart of its exam. An exam that came later starts later.`,
  },
  ...[2, 1, 0].map((back, i): Beat => {
    const y = THIS_YEAR - back;
    const { say, run } = holding(y);
    return {
      id: `records-${y}`,
      scene: `holders-${i + 1}` as SceneId,
      clock: [0, 1],
      title: "Who holds the record",
      cell: "1 ribbon = 1 exam",
      key: "companies",
      long: 1.45,
      head: () => (back ? `End of ${y}` : "Records change hands"),
      body: () =>
        back
          ? `${say}${run < exams.length ? ` The other ${count(exams.length - run)} exams have no result yet.` : ""}`
          : `Today ${say} Every ribbon runs from the company to the exam it leads.`,
    };
  }),
  {
    id: "full",
    scene: "full",
    clock: [0, 1],
    title: "Full marks",
    cell: `${num(full.length * 100)} cells: ${full.length} exams of 100 points`,
    key: "none",
    head: () =>
      `${Count(full.length)} exam${full.length === 1 ? " is" : "s are"} full`,
    body: () =>
      `The best models now get everything right in ${list(full.map(label))}. A full exam cannot tell you which model is better.`,
  },
  {
    id: "time",
    scene: "time",
    clock: [0, 1],
    title: "How long a job AI can finish",
    cell: "1 cell = 1 model, and its range",
    key: "companies",
    long: 1.8,
    head: () => "So measure time instead",
    body: () =>
      `METR times experts at a job, then lets a model try it. ${plain(timed[0].name)} could do ${timeWords(timed[0].minutes![0])} of their work. ${plain(longest.name)} can do ${timeWords(longest.minutes![0])}.`,
    note: `Done half of the time. METR's list ends in ${new Date(timed.at(-1)!.day * 86_400_000).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}.`,
  },
  {
    id: "since",
    scene: "since",
    clock: [0, 1],
    title: "Every model since ChatGPT",
    cell: "1 cell = 1 release",
    key: "companies",
    long: 2.5,
    head: () => "And they come faster",
    body: ({ releases }) => {
      const of = (y: number) =>
        releases.filter(({ date }) => date.startsWith(String(y))).length;
      return `${num(releases.length)} models since ChatGPT: ${num(of(2023))} in 2023, ${num(of(2024))} in 2024, ${num(of(2025))} in 2025 and ${num(of(THIS_YEAR))} in ${THIS_YEAR}.`;
    },
  },
];

/** The parts of the film, for the menu: a name and the beat it begins with. */
export const chapters = [
  { name: "Start", beat: "start" },
  { name: "The results", beat: "results" },
  { name: "Ten exams", beat: "points" },
  { name: "Who got there first", beat: "who" },
  { name: "Every model", beat: "every-model" },
  { name: "Open and closed", beat: "open" },
  { name: "Who leads", beat: `records-${THIS_YEAR - 2}` },
  { name: "Full marks", beat: "full" },
  { name: "Time", beat: "time" },
  { name: "Since ChatGPT", beat: "since" },
].map((chapter) => ({
  ...chapter,
  at: beats.findIndex(({ id }) => id === chapter.beat),
}));
