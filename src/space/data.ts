/*
 * What the model space draws: every model Epoch AI ran, its scores, what its
 * maker charges and, where METR measured it, how long a task it can finish.
 * scripts/build-independent.mjs writes the file; nothing here is averaged and
 * a missing number stays missing. A new model Epoch AI has not run yet
 * stands here too, without a score (data/releases/additions.json). One its
 * maker has not opened to everyone is left out (src/lib/publicModels.ts).
 */
import file from "../../data/independent/models.json";
import additions from "../../data/releases/additions.json";
import {
  isHeld,
  modelKey,
  plainName,
  today,
  windowOn,
} from "../lib/publicModels";

export type TestId =
  | "maths"
  | "research"
  | "contest"
  | "science"
  | "facts"
  | "program"
  | "chess"
  | "game"
  | "furniture"
  | "learning";
/** What an axis can carry. "stack" only counts blocks, for the first act. */
export type AxisId = "date" | "maker" | "price" | "job" | "stack" | TestId;
/** Percent, its standard error and the setting it ran at. */
export type Score = [value: number, error: number | null, setting: string];

export interface SpaceModel {
  name: string;
  maker: string;
  date: string;
  /** Anyone can download it. */
  open?: boolean;
  scores: Partial<Record<TestId, Score>>;
  /** US dollars for a million tokens written, and whose page says so. */
  price?: [number, string];
  priceNote?: string;
  /** METR: minutes of expert work done half the time, with its range. */
  minutes?: [number, number, number];
  /** Its page on UniBench. */
  id?: string;
  /** Where a model nobody has run yet was announced. */
  source?: string;
  day: number;
  index: number;
}
export interface SpaceTest {
  id: TestId;
  label: string;
  name: string;
  what: string;
  url: string;
}
interface PricePage {
  name: string;
  url: string;
  readAt: string;
}

export const dayOf = (date: string) =>
  Date.parse(`${date}T00:00:00Z`) / 86_400_000;
export const dateOf = (day: number) =>
  new Date(day * 86_400_000).toISOString().slice(0, 10);

const data = file as unknown as {
  readAt: string;
  pricePages: Record<string, PricePage>;
  tests: SpaceTest[];
  models: Omit<SpaceModel, "day" | "index">[];
};
export const readAt = data.readAt;
export const pricePages = data.pricePages;
export const tests = data.tests;
export const testById = new Map(tests.map((test) => [test.id, test]));
const run = new Set(data.models.map(({ name }) => plainName(name)));
const untested: typeof data.models = additions.models
  .filter(({ answers, name }) => answers && !run.has(plainName(name)))
  .map(({ name, maker, date, open, source }) => ({
    ...{ name, maker, date, open, source },
    scores: {},
  }));
export const models: SpaceModel[] = [...data.models, ...untested]
  .filter(({ name, id }) => !isHeld(name, id))
  .sort((a, b) => a.date.localeCompare(b.date))
  .map((model, index) => ({ ...model, day: dayOf(model.date), index }));
/** "Claude Opus 4.8", without the note a name can carry in brackets. */
export const shortName = (name: string) => name.replace(/ \([^)]*\)$/, "");
/**
 * What an added model is saved as (useMyModels). Two versions of one name
 * keep apart: "GPT-4o (May 2024)" is not the one of November.
 */
export const keyOf = ({ name }: { name: string }) => modelKey(name);

export interface Range {
  from: number;
  to: number;
}
export const FIRST = models[0].day;
export const LAST = models.at(-1)!.day;
/**
 * The sixty days a visitor sees without asking, counted back from `day`. When
 * hardly anything here is that new, no picture could be drawn of it: then the
 * newest sixty days of the file, and `late` says so.
 */
const FEW = 10;
export function sixtyDays(day: number): Range & { late: boolean } {
  // A clock that runs behind the newest model counts from that model's day.
  const { from } = windowOn(Math.max(day, LAST));
  const late = models.filter((model) => model.day >= from).length < FEW;
  return { from: late ? windowOn(LAST).from : from, to: LAST, late };
}
export const { late, ...RECENT } = sixtyDays(today());
export const within = (model: SpaceModel, range: Range) =>
  model.day >= range.from && model.day <= range.to;
/** Models a visitor added, by index: drawn like the ones of the sixty days. */
export type Added = ReadonlySet<number>;
export const NONE: Added = new Set();
export const inView = (model: SpaceModel, range: Range, added: Added) =>
  within(model, range) || added.has(model.index);
export const recent = models.filter((model) => within(model, RECENT));

/** The two camps: weights anyone can download, and models only for rent. */
export type Camp = "closed" | "open";
export const CAMPS: readonly Camp[] = ["closed", "open"];
export const campOf = (model: SpaceModel): Camp =>
  model.open ? "open" : "closed";
export const campWord: Record<Camp, string> = {
  closed: "Closed",
  open: "Open",
};
/** Orange and blue: told apart by every eye (tests/parts.test.ts). */
export const campInk: Record<Camp, string> = {
  closed: "#f26a1b",
  open: "#1fa9cf",
};
export const countOf = (camp: Camp) =>
  models.filter((model) => campOf(model) === camp).length;

export const OTHERS = "Others";
/** The companies with a street of their own, by the camp they are known for. */
const HOME: Record<Camp, readonly string[]> = {
  closed: ["OpenAI", "Anthropic", "Google", "SpaceXSI"],
  open: ["Alibaba", "DeepSeek", "Meta", "Moonshot AI", "Z.ai", "MiniMax"],
};
/** The same companies have a row of their own; the rest share one. */
export const makers = [...HOME.closed, ...HOME.open, OTHERS];
/** Two of them go by the name of their models. */
const KNOWN_AS: Record<string, string> = {
  "Moonshot AI": "Kimi",
  "Z.ai": "GLM",
};
/** These have no place of their own in the pictures: they are in "Others". */
export const IN_OTHERS: ReadonlySet<string> = new Set([
  "Mistral AI",
  "ByteDance",
]);
export const makerWord = (maker: string) => KNOWN_AS[maker] ?? maker;
export const rowOf = (model: SpaceModel) => {
  const row = makers.indexOf(model.maker);
  return row < 0 ? makers.length - 1 : row;
};
/** The streets of the city, from the back: each camp's companies, then the rest. */
export const streets = CAMPS.flatMap((camp) =>
  [...HOME[camp], OTHERS].map((maker) => ({ camp, maker })),
);
export const streetOf = (model: SpaceModel) => {
  const camp = campOf(model);
  const maker = HOME[camp].includes(model.maker) ? model.maker : OTHERS;
  return streets.findIndex((one) => one.camp === camp && one.maker === maker);
};

/** The number an axis reads off a model, or null when nobody published it. */
export function valueOn(model: SpaceModel, axis: AxisId): number | null {
  if (axis === "date") return model.day;
  if (axis === "maker") return rowOf(model);
  if (axis === "price") return model.price?.[0] ?? null;
  if (axis === "job") return model.minutes?.[0] ?? null;
  if (axis === "stack") return 0;
  return model.scores[axis]?.[0] ?? null;
}

export const dollars = (usd: number) =>
  `$${usd < 1 || usd % 1 ? usd.toFixed(2) : usd}`;
export function timeWords(minutes: number): string {
  if (minutes < 1) return `${Math.round(minutes * 60)} sec`;
  if (minutes < 90) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  return `${hours < 10 ? Number(hours.toFixed(1)) : Math.round(hours)} hours`;
}
const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );
export function dayWords(day: number, short = false): string {
  const [year, month, date] = dateOf(day).split("-").map(Number);
  const name = MONTHS[month - 1];
  return `${date} ${short ? name.slice(0, 3) : name} ${year}`;
}
export function valueWords(model: SpaceModel, axis: AxisId): string {
  const value = valueOn(model, axis);
  if (axis === "maker") return makerWord(model.maker);
  if (value === null)
    return axis === "price"
      ? "No price found"
      : axis === "job"
        ? "Not measured"
        : "Not tested";
  if (axis === "date") return dayWords(value, true);
  if (axis === "price") return dollars(value);
  if (axis === "job") return timeWords(value);
  return `${value}%`;
}
export const axisLabel = (axis: AxisId): string =>
  axis === "date"
    ? "Release date"
    : axis === "maker"
      ? "Maker"
      : axis === "price"
        ? "Price"
        : axis === "job"
          ? "Task length"
          : axis === "stack"
            ? "Models"
            : testById.get(axis)!.label;

/** Every model whose score no earlier one had reached: the best so far. */
export function records(
  test: TestId,
  among: readonly SpaceModel[] = models,
): SpaceModel[] {
  let best = -1;
  return among.filter((model) => {
    const score = model.scores[test]?.[0];
    if (score === undefined || score <= best) return false;
    best = score;
    return true;
  });
}
/** Best score for the money: no other in `among` is as good for as little. */
export function bestBuys(
  test: TestId,
  among: readonly SpaceModel[],
): SpaceModel[] {
  let best = -1;
  return among
    .filter((model) => model.price && model.scores[test])
    .sort(
      (a, b) =>
        a.price![0] - b.price![0] || b.scores[test]![0] - a.scores[test]![0],
    )
    .filter((model) => {
      const score = model.scores[test]![0];
      if (score <= best) return false;
      best = score;
      return true;
    });
}
/** The cheapest of `among` that scores at least as well for no more money. */
export function beatenBy(
  model: SpaceModel,
  test: TestId,
  among: readonly SpaceModel[],
): SpaceModel | undefined {
  const [score, price] = [model.scores[test]?.[0], model.price?.[0]];
  if (score === undefined || price === undefined) return undefined;
  return bestBuys(test, among).find(
    (other) =>
      other !== model &&
      other.price![0] <= price &&
      other.scores[test]![0] >= score,
  );
}
const MONTH_DAYS = 30.44;
export const monthsBetween = (from: number, to: number) =>
  (to - from) / MONTH_DAYS;
/** The best so far within one camp. */
export const recordsOf = (test: TestId, camp: Camp) =>
  records(
    test,
    models.filter((model) => campOf(model) === camp),
  );

export interface Behind {
  test: TestId;
  /** The best open model, and the closed one that was first as good. */
  open: SpaceModel;
  first: SpaceModel;
  /** Whole months since then; 0 where the open camp has caught up. */
  months: number;
}
/** How long ago a closed model first did what the best open one does now. */
export function behind(test: TestId): Behind {
  const open = recordsOf(test, "open").at(-1)!;
  const closed = recordsOf(test, "closed");
  const score = open.scores[test]![0];
  const first = closed.find((model) => model.scores[test]![0] >= score);
  const level = !first || closed.at(-1)!.scores[test]![0] <= score;
  return {
    ...{ test, open, first: first ?? open },
    months: level ? 0 : Math.round(monthsBetween(first.day, LAST)),
  };
}
/** What a score of at least `level` cost, each time it got cheaper. */
export function cheaper(test: TestId, level: number): SpaceModel[] {
  let least = Infinity;
  return models.filter((model) => {
    const [score, price] = [model.scores[test]?.[0], model.price?.[0]];
    if (score === undefined || price === undefined) return false;
    if (score < level || price >= least) return false;
    least = price;
    return true;
  });
}
/** Recent models with both scores: what they know, and what they work out. */
export const knowing = (among: readonly SpaceModel[]) =>
  among
    .filter((model) => model.scores.maths && model.scores.facts)
    .sort((a, b) => b.scores.facts![0] - a.scores.facts![0]);
/** The leaders of a test among `among`; ties share it. */
export function leaders(test: TestId, among: readonly SpaceModel[]) {
  const scored = among.filter((model) => model.scores[test]);
  const top = Math.max(...scored.map((model) => model.scores[test]![0]));
  return scored.filter((model) => model.scores[test]![0] === top);
}
