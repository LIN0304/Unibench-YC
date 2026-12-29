/*
 * The journey through the space: seven stops of one scene. Each says what the
 * three axes carry and where the reader stands; the scroll does the rest.
 * Every number in the words is counted from the data (tests/space.test.ts).
 */
import { beatenBy, models, outdone, recent, records, testById } from "./data";
import type { Axes, Pose, Shape } from "./layout";

export interface Act {
  id: string;
  title: string;
  line: string;
  shape: Shape;
  axes: Axes;
  pose: Pose;
  /** A narrow screen looks from elsewhere. */
  phone?: Pose;
  /** How plainly the honeycomb on the walls lights up under the dots. */
  shadows?: number;
  /** Lines on the walls: the best so far, and the best for the money. */
  trace?: ("records" | "buys")[];
}

const top = records("maths");
const [first, last] = [top[0], top.at(-1)!];
const { older, beaten } = outdone("maths");
/** Reasons well, knows least: the widest gap among the recent models. */
const gap = recent
  .filter((model) => model.scores.maths && model.scores.facts)
  .sort(
    (a, b) =>
      b.scores.maths![0] -
      b.scores.facts![0] -
      (a.scores.maths![0] - a.scores.facts![0]),
  )[0];
const whole = (n: number) => `${Math.round(n)}%`;
const years = Math.ceil((last.day - first.day) / 365.25);
const counted = ["no", "one", "two", "three", "four", "five"][years] ?? years;

const FRONT: Pose = { yaw: 0, pitch: 0, fov: 26 };
const SIDE: Pose = { yaw: 90, pitch: 0, fov: 26 };

export const acts: Act[] = [
  {
    id: "all",
    title: `${models.length} AI models, in one space.`,
    line: "A tower is one company in one quarter, a plate is one model. The bright ones came out in the last 60 days. Press a dark one to add it.",
    shape: "city",
    axes: { x: "date", y: "stack", z: "maker" },
    pose: { yaw: 24, pitch: 27, fov: 30 },
    phone: { yaw: 20, pitch: 42, fov: 28 },
  },
  {
    id: "scores",
    title: `Hard maths went from ${whole(first.scores.maths![0])} to ${whole(last.scores.maths![0])}.`,
    line: `The same models, now at their score on ${testById.get("maths")!.name}. It took under ${counted} years. The steps follow the best so far.`,
    shape: "room",
    axes: { x: "date", y: "maths", z: "maker" },
    pose: FRONT,
    trace: ["records"],
  },
  {
    id: "walls",
    title: "Three charts are one shape.",
    line: "A hexagon holds three facts: when it came out, what it solves, what it costs. Each wall is a chart of two of them.",
    shape: "room",
    axes: { x: "date", y: "maths", z: "price" },
    pose: { yaw: 40, pitch: 22, fov: 26 },
    phone: { yaw: 42, pitch: 24, fov: 24 },
    shadows: 1,
    trace: ["records", "buys"],
  },
  {
    id: "price",
    title: "Most old models cost more for less.",
    line: `${beaten} of ${older} older models are beaten on both maths and price by one from the last 60 days. The steps show the best score for the money.`,
    shape: "room",
    axes: { x: "date", y: "maths", z: "price" },
    pose: SIDE,
    trace: ["buys"],
  },
  {
    id: "facts",
    title: "Some can reason but know little.",
    line: `${gap.name} solved ${whole(gap.scores.maths![0])} of the hard maths and got ${whole(gap.scores.facts![0])} of the facts right. Hollow ones are models anyone can download.`,
    shape: "room",
    axes: { x: "date", y: "maths", z: "facts" },
    pose: SIDE,
  },
  {
    id: "tests",
    title: "No model wins all ten tests.",
    line: "A row is a test, a hexagon is a model from the last 60 days, and the best one is named. Press one to see all its results.",
    shape: "loom",
    axes: { x: "maths", y: "maths", z: "date" },
    pose: FRONT,
  },
  {
    id: "yours",
    title: "Now turn it yourself.",
    line: "Choose what each side shows, then drag the room.",
    shape: "room",
    axes: { x: "price", y: "maths", z: "facts" },
    pose: { yaw: 38, pitch: 20, fov: 26 },
    shadows: 0.8,
  },
];

/** What the words above count on, for the tests. */
export const story = { first, last, older, beaten, gap, beatenBy };
