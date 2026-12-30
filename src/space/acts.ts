/*
 * The journey through the space: a city that turns in the hand, five charts
 * of one question each, and a room to look around in. Every number in the
 * words is counted from the data (tests/space.test.ts).
 */
import {
  IN_OTHERS,
  behind,
  campOf,
  cheaper,
  knowing,
  leaders,
  models,
  recent,
  recordsOf,
  shortName,
  testById,
  tests,
} from "./data";
import type { Camp, TestId } from "./data";
import type { Axes, Pose, Shape } from "./layout";

/** A place in the 3D room. */
export interface RoomLook {
  shape: Shape;
  axes: Axes;
  pose: Pose;
  /** A narrow screen looks from elsewhere. */
  phone?: Pose;
  /** How plainly the honeycomb on the walls lights up under the dots. */
  shadows?: number;
}
export type ChartId = "race" | "behind" | "cheaper" | "know" | "tests";
interface Said {
  title: string;
  line: string;
}
export type Act = Said &
  ({ id: "all" | "yours"; room: RoomLook } | { id: ChartId; room?: undefined });

const whole = (n: number) => `${Math.round(n)}%`;
const months = (n: number) => `${n} month${n === 1 ? "" : "s"}`;

/** What the race says for the test the reader has chosen. */
export function raceWords(test: TestId): Said {
  const [closed, open] = [recordsOf(test, "closed"), recordsOf(test, "open")];
  const at = (list: typeof closed, i: number) =>
    whole(list.at(i)!.scores[test]![0]);
  const { months: late } = behind(test);
  return {
    title: `${testById.get(test)!.label} went from ${at(closed, 0)} to ${at(closed, -1)}.`,
    line: `The best closed model, and the best one anyone can download: ${at(open, -1)}. ${late ? `That is ${months(late)} behind.` : "It has caught up."}`,
  };
}

/** The scores a reader can ask the price of. */
export const LEVELS = [50, 70, 85, 90] as const;
export type Level = (typeof LEVELS)[number];
export function cheaperWords(level: Level): Said {
  const steps = cheaper("maths", level);
  const [first, last] = [steps[0], steps.at(-1)!];
  const [was, is] = [first.price![0], last.price![0]];
  return {
    title: `The same score, ${Math.round(was / is)} times cheaper.`,
    line: `The least a million tokens cost from a model that solves ${level}% of the hard maths. One cell is 50 cents.`,
  };
}

const lags = tests.map(({ id }) => behind(id).months).sort((a, b) => a - b);
/** The one in the middle; of two, the longer. */
const usual = lags[Math.floor(lags.length / 2)];
/** The model that knows most, from each company with a new one. */
export const minds = knowing(
  recent.filter(({ maker }) => !IN_OTHERS.has(maker)),
).filter(
  (model, i, all) => all.findIndex((one) => one.maker === model.maker) === i,
);
/** Reasons well and knows little: the widest gap among them. */
const gap = [...minds].sort(
  (a, b) =>
    b.scores.maths![0] -
    b.scores.facts![0] -
    (a.scores.maths![0] - a.scores.facts![0]),
)[0];

/** Who is best at each test, among the newest: of all, or of one camp. */
export type Among = "all" | Camp;
export const winners = (among: Among) =>
  tests.map(({ id }) => ({
    test: id,
    best: leaders(
      id,
      recent.filter((model) => among === "all" || campOf(model) === among),
    ),
  }));
export function winnersWords(among: Among): Said {
  if (among === "all")
    return {
      title: "No model wins all ten tests.",
      line: "The best new model at each. Press one for its score.",
    };
  const counts = new Map<string, number>();
  for (const { best } of winners(among))
    for (const { name } of best) counts.set(name, (counts.get(name) ?? 0) + 1);
  const [name, wins] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return {
    title: `Best ${among} model: ${shortName(name)}.`,
    line: `It leads ${wins} of the ten tests among the new ${among} models.`,
  };
}

export const acts: Act[] = [
  {
    id: "all",
    title: `${models.length} AI models, in two camps.`,
    line: "Closed ones you rent, open ones anyone can download. A tower is one company in one quarter, a plate is one model.",
    room: {
      shape: "city",
      axes: { x: "date", y: "stack", z: "maker" },
      pose: { yaw: 24, pitch: 27, fov: 30 },
      phone: { yaw: 20, pitch: 50, fov: 26 },
    },
  },
  { id: "race", ...raceWords("maths") },
  {
    id: "behind",
    title: `Open models are ${months(usual)} behind.`,
    line: "How long ago a closed model first did what the best open one does now. One cell is one month.",
  },
  { id: "cheaper", ...cheaperWords(50) },
  {
    id: "know",
    title: "Reasoning is not knowing.",
    line: `${gap.name} solves ${whole(gap.scores.maths![0])} of the hard maths, but gets only ${whole(gap.scores.facts![0])} of the facts right.`,
  },
  { id: "tests", ...winnersWords("all") },
  {
    id: "yours",
    title: "Now turn it yourself.",
    line: "Choose what each side shows, then drag the room, all the way round.",
    room: {
      shape: "room",
      axes: { x: "price", y: "maths", z: "facts" },
      pose: { yaw: 38, pitch: 20, fov: 26 },
      shadows: 0.8,
    },
  },
];
/** The two acts the room is on; the others are charts. */
export const rooms = acts.flatMap(({ room }) => (room ? [room] : []));

/** What the words above count on, for the tests. */
export const story = { usual, gap };
