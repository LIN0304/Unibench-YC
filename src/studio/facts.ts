/*
 * Pulse studio: eight questions, and what each one's picture needs to answer
 * it. No two of them use the same facts, and none is told on another page.
 */
import history from "../../data/history/lives.json";
import { releases } from "../lib/sinceChatGPT";
import type { Release } from "../lib/sinceChatGPT";
import { luck } from "../pulse/sheet";
import {
  dayOf,
  makerWord,
  makers,
  recent,
  shortName,
  testById,
} from "../space/data";
import type { SpaceModel, TestId } from "../space/data";

export const median = (list: readonly number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
};
/** A day everyone agrees on; a month alone has none. */
const dated = (list: readonly Release[]) =>
  list.filter(({ date }) => date.length === 10);

/* ---- 1. Who is due next ----------------------------------------------------- */
export interface Pulse {
  maker: string;
  /** The launches on the strip, oldest first. */
  beats: Release[];
  silent: number;
  usual: number;
}
export const STRIP = 120;
/** Every company's launches up to `now`, the most overdue first. */
export function pulses(all: readonly Release[], now: number): Pulse[] {
  return makers
    .flatMap((maker): Pulse[] => {
      const mine = dated(all).filter(
        (one) => one.maker === maker && one.day <= now && one.day > now - 365,
      );
      const days = [...new Set(mine.map(({ day }) => day))];
      if (days.length < 5) return [];
      return [
        {
          maker,
          beats: mine.filter(({ day }) => day > now - STRIP),
          silent: now - days.at(-1)!,
          usual: Math.max(
            1,
            Math.round(median(days.slice(1).map((day, i) => day - days[i]))),
          ),
        },
      ];
    })
    .sort((a, b) => b.silent / b.usual - a.silent / a.usual);
}

/* ---- 2. The day of the week --------------------------------------------------- */
export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const FULL_WEEK =
  "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ");
/** 1 January 1970 was a Thursday. */
export const weekday = (day: number) => (day + 3) % 7;
export function byWeekday(all: readonly Release[], maker: string) {
  const days: number[][] = WEEK.map(() => []);
  for (const [i, one] of all.entries())
    if (one.date.length === 10 && (!maker || one.maker === maker))
      days[weekday(one.day)].push(i);
  return days;
}

/* ---- 3. What the small words mean ---------------------------------------------- */
export interface Word {
  word: string;
  means: string;
  names: string[];
}
const small: [string, string][] = [
  ["Flash", "fast and cheap"],
  ["Mini", "a smaller version"],
  ["Small", "the light one"],
  ["Nano", "the smallest"],
  ["Turbo", "a faster version"],
];
const large: [string, string][] = [
  ["Pro", "the stronger one"],
  ["Opus", "Claude, large"],
  ["Max", "top of its line"],
  ["Large", "the big one"],
  ["Ultra", "bigger still"],
];
const special: [string, string][] = [
  ["Image", "makes pictures"],
  ["Realtime", "talks live"],
  ["Transcribe", "speech to text"],
  ["Codex", "writes code"],
  ["OCR", "reads scans"],
];
/** The words makers put behind a name, by what they promise. */
export const groups = [
  { id: "small", say: "Small", ink: "#338ced", words: small },
  { id: "large", say: "Large", ink: "#f26a1b", words: large },
  { id: "special", say: "One job", ink: "#5fdcc0", words: special },
];
export function wordsOf(all: readonly Release[], group: number): Word[] {
  return groups[group].words
    .map(([word, means]) => {
      const has = new RegExp(`(^|[^a-z])${word}([^a-z]|$)`, "i");
      const names = all.filter(({ name }) => has.test(name));
      return { word, means, names: names.map(({ name }) => name) };
    })
    .sort((a, b) => b.names.length - a.names.length);
}

/* ---- 4. How many questions ------------------------------------------------------- */
/** How many questions a test asks, from what it says of itself. */
export const papers = (
  ["contest", "chess", "game", "science", "facts"] as TestId[]
).map((id) => {
  const test = testById.get(id)!;
  return {
    ...{ id, label: test.label, name: test.name },
    asks: Number(test.what.match(/^([\d,]+) /)![1].replace(",", "")),
  };
});
export const ASKED = papers.reduce((sum, { asks }) => sum + asks, 0);
/** The newest models that sat all five, the newest first. */
export const sitters = [...recent]
  .reverse()
  .filter((model) => papers.every(({ id }) => model.scores[id]));
export const wrongOf = (model: SpaceModel) =>
  papers.map(({ id, asks }) =>
    Math.round(asks * (1 - model.scores[id]![0] / 100)),
  );

/* ---- 5. Skill or luck --------------------------------------------------------------- */
export const TRIES = 120;
export interface Close {
  test: TestId;
  /** The better score first. */
  pair: [SpaceModel, SpaceModel];
}
/** Of the leaders of a test, the two whose scores are closest without a tie. */
export const close: Close[] = (
  ["chess", "furniture", "facts"] as TestId[]
).flatMap((test) => {
  const top = recent
    .filter((model) => (model.scores[test]?.[1] ?? 0) > 0)
    .sort((a, b) => b.scores[test]![0] - a.scores[test]![0])
    .slice(0, 5);
  const pairs = top
    .slice(1)
    .map((model, i): Close["pair"] => [top[i], model])
    .filter(
      ([a, b]) =>
        a.maker !== b.maker && a.scores[test]![0] > b.scores[test]![0],
    );
  return pairs.length ? [{ test, pair: pairs[0] }] : [];
});
/** One draw round a score, within its printed margin; the same for a seed. */
function again(
  [value, error]: readonly [number, number | null, string],
  seed: number,
) {
  const [u, v] = [Math.max(1e-6, luck(seed)), luck(seed + 0.5)];
  const draw = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.min(100, Math.max(0, value + draw * (error ?? 0)));
}
/** Both sit the test again, `TRIES` times: simulated, never measured. */
export function retry({ test, pair }: Close, turn: number) {
  const scores = pair.map((model, side) =>
    Array.from({ length: TRIES }, (_, i) =>
      again(model.scores[test]!, 1 + i * 2 + side * 977 + turn * 7919),
    ),
  );
  const upset = scores[0].filter((score, i) => scores[1][i] > score).length;
  return { scores, upset };
}

/* ---- 6. One dollar --------------------------------------------------------------------- */
/** 1,000 tokens are about 750 words, and a page has 500 of them. */
export const PAGES = (1_000_000 * 0.75) / 500;
/** Pages each current model writes for one dollar, the most first. */
export const dollar = recent
  .filter((model) => model.price)
  .map((model) => ({ model, pages: PAGES / model.price![0] }))
  .sort((a, b) => b.pages - a.pages);

/* ---- 7. How long a model lives ------------------------------------------------------------ */
export interface Life {
  name: string;
  maker: string;
  from: number;
  to: number;
}
export const lives: Life[] = history.lives.map((one) => ({
  ...{ name: one.name, maker: one.maker },
  from: dayOf(one.from),
  to: dayOf(one.to),
}));
export const livesAt = history.checkedAt;
export const MONTH = 30.44;
export const usualLife = Math.round(
  median(lives.map(({ from, to }) => to - from)) / MONTH,
);

/* ---- 8. Your turn ------------------------------------------------------------------------- */
export interface Round {
  test: TestId;
  pair: [SpaceModel, SpaceModel];
}
/** Pairs worth a guess: two companies, one test, and a clear answer. */
export const rounds: Round[] = (() => {
  const tests: TestId[] = ["chess", "facts", "furniture", "game", "maths"];
  const all: Round[] = [];
  for (let i = 0; all.length < 12 && i < 400; i += 1) {
    const test = tests[all.length % tests.length];
    const known = recent.filter((model) => model.scores[test]);
    const [a, b] = [luck(i * 3 + 1), luck(i * 3 + 2)].map(
      (at) => known[Math.floor(at * known.length)],
    );
    if (!a || !b || a.maker === b.maker) continue;
    const gap = Math.abs(a.scores[test]![0] - b.scores[test]![0]);
    const seen = all.some(
      (one) =>
        one.test === test && one.pair.includes(a) && one.pair.includes(b),
    );
    if (gap >= 4 && gap <= 45 && !seen) all.push({ test, pair: [a, b] });
  }
  // The first pair is of two companies every reader knows.
  const known = ["OpenAI", "Anthropic", "Google"];
  const first = all.findIndex(({ pair }) =>
    pair.every(({ maker }) => known.includes(maker)),
  );
  return [
    ...all.slice(Math.max(0, first)),
    ...all.slice(0, Math.max(0, first)),
  ];
})();
export const nameOf = (model: SpaceModel) => shortName(model.name);
export { makerWord, releases };
