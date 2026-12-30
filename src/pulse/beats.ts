/*
 * The film's words, one beat after another: which scene is behind them, from
 * when to when its clock runs, and what the card says. Every number is worked
 * out from the records (film.ts), so the words stay true when the data moves.
 * The first half says how AI got better. The second says how we know: the
 * eight chapters of Pulse studio, each with a way into its full version.
 */
import {
  COMPANIES,
  LIMITS,
  THIS_YEAR,
  allBoxes,
  allRound,
  attacks,
  bestAt,
  boxes,
  endOf,
  exams,
  filled,
  full,
  holders,
  lagOf,
  models,
  num,
  percent,
  ranked,
  reports,
  results,
  tally,
  taken,
  timeWords,
  timed,
  twice,
  versions,
  within,
} from "./film";
import { followed } from "./proof";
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
  /** What can be chosen here: the exam, or what the check says. */
  choose?: "exam" | "check";
  /** The chapter of Pulse studio that tells this at full length. */
  chapter?: { act: string; say: string };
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

const monthOf = (day: number) =>
  new Date(day * 86_400_000).toLocaleDateString("en-GB", {
    month: "long",
    timeZone: "UTC",
  });
const moved = twice.rows[0];
const [easy, hard] = [ranked(0), ranked(1)];
const lasts = attacks.rows.slice(0, within(LIMITS[1]));

/** How we know: one beat or two for each chapter of Pulse studio. */
const proof: Beat[] = [
  {
    id: "field",
    scene: "field",
    clock: [0, 0],
    title: `${num(boxes.length)} results in ${reports.length} reports`,
    cell: "1 cell = 1 box in a report's table",
    key: "none",
    long: 1.8,
    head: () => "How do we know?",
    body: () =>
      `Companies print their results in their own reports. We read ${reports.length} of them, table by table: ${num(boxes.length)} boxes. Each cell is one.`,
    note: `The full chapter counts ${num(allBoxes)}: it also has the models only a few can use.`,
    chapter: { act: "opening", say: "Turn the whole field" },
  },
  {
    id: "origins",
    scene: "origins",
    clock: [0, 1],
    title: "Where the results are printed",
    cell: "1 cell = 1 box",
    key: "companies",
    long: 1.7,
    head: () => "Every result has a report",
    body: () =>
      `Each line is one report. ${reports[0].maker} prints the most, ${num(reports[0].numbers + reports[0].without)} boxes about ${reports[0].name} and its rivals. A long report is not a better model.`,
    chapter: { act: "origins", say: "Open any report" },
  },
  {
    id: "absence",
    scene: "absence",
    clock: [0, 1],
    title: "Printed, or left empty",
    cell: "1 cell = 1 box",
    key: "none",
    long: 1.6,
    head: () => "Empty is not zero",
    body: () =>
      `${num(boxes.length - filled)} boxes have no number: nobody ran the test, or nobody says how it went. We keep them empty: a zero would claim a result.`,
    chapter: { act: "absence", say: "See who left what out" },
  },
  {
    id: "twice",
    scene: "twice",
    clock: [0, 1],
    title: "One result, printed twice",
    cell: `Dim: ${monthOf(twice.reports[0].day!)}. Bright: ${monthOf(twice.reports[1].day!)}`,
    key: "companies",
    long: 1.8,
    head: () => "Same model, same test, another number",
    body: () =>
      `OpenAI printed ${moved.name} in ${moved.test} at ${moved.was}% in ${monthOf(twice.reports[0].day!)} and at ${moved.now}% in ${monthOf(twice.reports[1].day!)}. The later table takes the best of several settings; the first does not say which it took.`,
    chapter: { act: "context", say: "Read the small print" },
  },
  {
    id: "easy-test",
    scene: "version-1",
    clock: [0, 1],
    title: versions.tests[0],
    cell: "1 cell = 1 point",
    key: "companies",
    head: () => "An easy test makes them look alike",
    body: () =>
      `${Count(easy.length)} models in one report. The first ${count(4)} stand within ${(easy[0].values[0] - easy[3].values[0]).toFixed(1)} points of each other.`,
  },
  {
    id: "hard-test",
    scene: "version-2",
    clock: [0, 1],
    title: versions.tests[1],
    cell: "1 cell = 1 point",
    key: "companies",
    long: 1.6,
    head: () => "A harder one pulls them apart",
    body: () =>
      `The same ${count(hard.length)} models in the newer version of the test. ${hard[0].name} keeps ${hard[0].values[1]}%, ${hard.at(-1)!.name} ${hard.at(-1)!.values[1]}%.`,
    chapter: { act: "compare", say: "Compare any test" },
  },
  {
    id: "path",
    scene: "path",
    clock: [0, 1],
    title: "The way back to the page",
    cell: "",
    key: "none",
    long: 1.8,
    head: () => "Follow one number home",
    body: () =>
      `${followed.name} scores ${followed.values[0]}%. Behind it stands a test, behind the test a report, and behind that ${versions.report.maker}'s own page. Every number here has such a way back.`,
    chapter: { act: "lineage", say: "Trace any number" },
  },
  {
    id: "work",
    scene: "work",
    clock: [0, 1],
    title: "A job with a check in it",
    cell: "An example, not a measurement",
    key: "none",
    choose: "check",
    long: 2.1,
    head: () => "Then let it work, but check",
    body: ({ refused }) =>
      refused
        ? "A good score is not a finished job. Here a check stands before the last step. It says no once, the work goes back, and only the second try leaves."
        : "A good score is not a finished job. Here a check stands before the last step. It says yes, and the work leaves at the first try.",
    chapter: { act: "workflow", say: "Run the job yourself" },
  },
  {
    id: "limit",
    scene: "limit",
    clock: [0, 1],
    title: "How often an attack gets through",
    cell: "Lower is safer",
    key: "companies",
    long: 2.3,
    head: () => "Last, set your own limit",
    body: () =>
      `Gray Swan hid orders in what the models read and tried up to 15 times. Allow ${LIMITS[0]}% and all ${attacks.rows.length} models stay. Allow ${LIMITS[1]}% and ${lasts.length === 1 ? `only ${lasts[0].name} is` : `${count(lasts.length)} are`} left.`,
    chapter: { act: "horizon", say: "Set limits of your own" },
  },
];

const better: Beat[] = [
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
    choose: "exam",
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
    choose: "exam",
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

export const beats = [...better, ...proof];
/** Where the second half begins. */
export const HALF = better.length;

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
  { name: "The field", beat: "field" },
  { name: "Reports", beat: "origins" },
  { name: "Empty boxes", beat: "absence" },
  { name: "Printed twice", beat: "twice" },
  { name: "Easy and hard", beat: "easy-test" },
  { name: "The way back", beat: "path" },
  { name: "A job, checked", beat: "work" },
  { name: "Your limit", beat: "limit" },
].map((chapter) => ({
  ...chapter,
  at: beats.findIndex(({ id }) => id === chapter.beat),
}));
