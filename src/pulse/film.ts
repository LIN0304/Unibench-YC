/*
 * The facts behind the Frontier Pulse film: who sat which exam, who took each
 * point first, who holds a record on a given day. Nothing here is averaged or
 * estimated, and an exam nobody has sat yet stays empty.
 */
import { PARTS } from "../lib/inks";
import data from "./data.json";

export interface Exam {
  id: string;
  label: string;
  name: string;
  what: string;
  url: string;
}
export interface Model {
  name: string;
  maker: string;
  /** Which of the film's colours is its company's: a place in COMPANIES. */
  company: number;
  day: number;
  open: boolean;
  /** METR: minutes of expert work done half the time, and its range. */
  minutes: [number, number, number] | null;
  scores: (number | null)[];
}
export interface Result {
  model: Model;
  exam: number;
  score: number;
}

/** A colour each for the three that took nearly every point; one for the rest. */
export const COMPANIES = [
  { name: "Anthropic", ink: PARTS[0] },
  { name: "OpenAI", ink: PARTS[1] },
  { name: "Google", ink: PARTS[4] },
  { name: "Everyone else", ink: "#6a6059" },
] as const;
export const ELSE = COMPANIES.length - 1;
export const companyOf = (maker: string) => {
  const at = COMPANIES.findIndex(({ name }) => name === maker);
  return at < 0 ? ELSE : at;
};
/** Free to download, against the ones that are not. */
export const OPEN = "#a594f5";
export const CLOSED = "#776c64";

export const dayOf = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const words = (day: number, options: Intl.DateTimeFormatOptions) =>
  new Date(day * 86_400_000).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    ...options,
  });
export const dayWords = (day: number) =>
  words(day, { day: "numeric", month: "short", year: "numeric" });
export const monthWords = (day: number) =>
  words(day, { month: "long", year: "numeric" });

export const readAt = data.readAt;
export const exams: Exam[] = data.exams;
export const models: Model[] = data.models.map((line) => {
  const [name, maker, date, open, minutes, ...scores] = line.split("|");
  return {
    name,
    maker,
    company: companyOf(maker),
    day: dayOf(date),
    open: open === "open",
    minutes: minutes
      ? (minutes.split("~").map(Number) as [number, number, number])
      : null,
    scores: scores.map((score) => (score === "" ? null : Number(score))),
  };
});
/** Every result, oldest model first, its exams in their order. */
export const results: Result[] = models.flatMap((model) =>
  model.scores.flatMap((score, exam) =>
    score === null ? [] : [{ model, exam, score }],
  ),
);

/* ---- The companies' own reports ------------------------------------------- */
export interface Report {
  name: string;
  maker: string;
  /** When it came out; null where its page gives no day. */
  day: number | null;
  url: string;
  /** Results with a number, and boxes that have none. */
  numbers: number;
  without: number;
}
const { evidence } = data;
/** The largest first. */
export const reports: Report[] = evidence.reports.map((line) => {
  const [name, maker, date, url, numbers, without] = line.split("|");
  return {
    ...{ name, maker, url, day: date ? dayOf(date) : null },
    ...{ numbers: Number(numbers), without: Number(without) },
  };
});
/** Every box of every report, a report's numbers before its empty ones. */
export const boxes = reports.flatMap((report) =>
  Array.from({ length: report.numbers + report.without }, (_, i) => ({
    report,
    filled: i < report.numbers,
  })),
);
export const allBoxes = evidence.all;
export const filled = reports.reduce((sum, { numbers }) => sum + numbers, 0);

export interface Row {
  name: string;
  maker: string;
  values: number[];
}
const rowOf = (line: string): Row => {
  const [name, maker, ...values] = line.split("|");
  return { name, maker, values: values.map(Number) };
};
/** The same model in the same test, with another number two months later. */
export const twice = {
  reports: evidence.twice.reports.map((i) => reports[i]),
  rows: evidence.twice.rows.map((line) => {
    const [name, maker, test, was, now] = line.split("|");
    return { name, maker, test, was: Number(was), now: Number(now) };
  }),
};
/** The same models in the same report, in two versions of one test. */
export const versions = {
  ...evidence.versions,
  report: reports[evidence.versions.report],
  rows: evidence.versions.rows.map(rowOf),
};
/** The rows by one of the two versions, best first. */
export const ranked = (version: number) =>
  [...versions.rows].sort((a, b) => b.values[version] - a.values[version]);
/** How often an attack got through, the safest first. */
export const attacks = {
  ...evidence.attacks,
  report: reports[evidence.attacks.report],
  rows: evidence.attacks.rows
    .map(rowOf)
    .sort((a, b) => a.values[0] - b.values[0]),
};
/** The limit the last scene begins with and the one it ends with. */
export const LIMITS = [65, 5] as const;
export const within = (limit: number) =>
  attacks.rows.filter(({ values }) => values[0] <= limit).length;

/** ChatGPT came out: day one of the film. */
export const FIRST = dayOf("2022-11-30");
export const LAST = models.at(-1)!.day;
export const THIS_YEAR = new Date(LAST * 86_400_000).getUTCFullYear();
/** The last day of a year, or of the file where the year is not over. */
export const endOf = (year: number) => Math.min(LAST, dayOf(`${year}-12-31`));

/** The results that beat every one before them, oldest first. */
export function recordsOf(exam: number, among: readonly Model[] = models) {
  let best = -1;
  return among.flatMap((model): Result[] => {
    const score = model.scores[exam];
    if (score === null || score <= best) return [];
    best = score;
    return [{ model, exam, score }];
  });
}
export const records = exams.map((_, exam) => recordsOf(exam));
/** The best result on an exam by the end of a day, if anyone sat it by then. */
export const bestAt = (exam: number, day: number) =>
  records[exam].filter(({ model }) => model.day <= day).at(-1);
export const best = (exam: number) => records[exam].at(-1)!;

/** An exam is a hundred points; a score takes as many as it rounds to. */
export const POINTS = 100;
/** Who reached each point first: exam × 100 + point, null where nobody has. */
export const takers: (Model | null)[] = exams.flatMap((_, exam) =>
  Array.from(
    { length: POINTS },
    (_, point) =>
      records[exam].find(({ score }) => Math.round(score) > point)?.model ??
      null,
  ),
);
export const taken = (day = LAST) =>
  takers.filter((model) => model && model.day <= day).length;
/** How many points each company was the first to take. */
export const tally = COMPANIES.map(
  (_, company) => takers.filter((model) => model?.company === company).length,
);
/** Exams with a perfect score, as the test's owner prints it. */
export const full = exams
  .map((_, exam) => exam)
  .filter((exam) => best(exam).score === 100);

/** The newest model that sat every exam. */
export const allRound = models
  .filter((model) => model.scores.every((score) => score !== null))
  .at(-1)!;

/** The exam that gained most in a year, from one 31 December to the next. */
export function leapOf(year: number) {
  return exams
    .flatMap((_, exam) => {
      const from = bestAt(exam, endOf(year - 1))?.score;
      const to = bestAt(exam, endOf(year))?.score;
      return from === undefined || to === undefined ? [] : [{ exam, from, to }];
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from))[0];
}

/** The company that holds each exam's record on a day; -1 where nobody does. */
export const holders = (day: number) =>
  exams.map((_, exam) => bestAt(exam, day)?.model.company ?? -1);

/** How far the best model you can download is behind the best of all. */
export function lagOf(exam: number) {
  const open = recordsOf(
    exam,
    models.filter((model) => model.open),
  ).at(-1);
  if (!open) return null;
  const first = records[exam].find(({ score }) => score >= open.score)!;
  const days = open.model.day - first.model.day;
  return { open, first, months: Math.round(days / 30.44) };
}

/** METR's measurements, oldest first, and the longest so far. */
export const timed = models.filter(({ minutes }) => minutes);
export const timeWords = (minutes: number) => {
  if (minutes < 90) return `${Math.round(minutes)} min`;
  return `${Math.round(minutes / 60)} hours`;
};

export const percent = (score: number) =>
  `${score % 1 && score < 10 ? score.toFixed(1) : Math.round(score)}%`;
export const num = (n: number) => n.toLocaleString("en-US");
