/*
 * Where the models stand. The room is measured in CSS pixels, so a dot of 12
 * is 12 px wide when a wall is seen face on. Three axes carry three facts:
 * x to the right, y up, z towards the reader's left when they look from the
 * side. Pure functions, so the tests can hold them to the data.
 */
import { FIRST, LAST, NONE, inView, makers, models, valueOn } from "./data";
import type { Added, AxisId, Range, SpaceModel, TestId } from "./data";
import { COLUMN_FORM, DOT_FORM } from "./gl";

/**
 * In the first act a model is a plate of a tower: how thick, for its width.
 * A phone is higher than it is wide, so its towers may be too.
 */
export const cityThick = (room: Room) => (room.phone ? 0.72 : 0.5);
/** The dark seam between two plates. */
const SEAM = 0.1;

export interface Room {
  /** Half-lengths would hide the units: whole sides, in px. */
  w: number;
  h: number;
  d: number;
  phone: boolean;
}
export interface Axes {
  x: AxisId;
  y: AxisId;
  z: AxisId;
}
/**
 * Where the reader stands, in degrees: yaw 0 faces the back wall, 90 the left
 * one, pitch 90 the floor. `fov` is the perspective away from those faces;
 * straight in front of a wall it fades out, so a wall reads as a flat chart.
 */
export interface Pose {
  yaw: number;
  pitch: number;
  fov: number;
}
export const FLAT_FOV = 0.4;
/** The nearer to a wall's front, the flatter. */
export function fovAt({ yaw, pitch, fov }: Pose): number {
  const off = (angle: number) =>
    Math.min(Math.abs(angle), Math.abs(angle - 90));
  const away = pitch > 45 ? 90 - pitch : Math.max(pitch, off(yaw));
  return FLAT_FOV + (fov - FLAT_FOV) * smooth(clamp(away / 18));
}
export type Shape = "city" | "room" | "loom";
export type Dim = "x" | "y" | "z";

export interface Tick {
  /** 0 to 1 along the axis. */
  at: number;
  text: string;
  /** Set where two ticks can share a word: July of two years. */
  id?: string;
  /** A line across the walls; without it only the word stands there. */
  line?: boolean;
}

export const clamp = (n: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, n));
/** A steady number between 0 and 1 for each block. */
export const luck = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** The chosen months take at least this share of a stretched time axis. */
const STRETCH = 0.62;
/**
 * Day to 0..1. Stretched, the chosen range gets most of the axis and the time
 * around it is squeezed: straight within each part, so order never changes.
 */
export function timeScale(range: Range, stretched: boolean) {
  const span = LAST - FIRST;
  const wide = (range.to - range.from) / span;
  if (!stretched || wide >= STRETCH)
    return (day: number) => (day - FIRST) / span;
  const [before, after] = [range.from - FIRST, LAST - range.to];
  const rest = (1 - STRETCH) / (before + after || 1);
  return (day: number) =>
    day < range.from
      ? (day - FIRST) * rest
      : day <= range.to
        ? before * rest +
          ((day - range.from) / (range.to - range.from)) * STRETCH
        : before * rest + STRETCH + (day - range.to) * rest;
}
const logScale = (low: number, high: number) => (value: number) =>
  Math.log(value / low) / Math.log(high / low);
export const priceScale = logScale(0.4, 200);
export const jobScale = logScale(1, 24 * 60);

export function scaleOf(axis: AxisId, range: Range, stretched = true) {
  if (axis === "date") return timeScale(range, stretched);
  if (axis === "maker") return (row: number) => (row + 0.5) / makers.length;
  if (axis === "price") return priceScale;
  if (axis === "job") return jobScale;
  return (value: number) => value / 100;
}

const MONTH = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const firstOf = (year: number, month: number) =>
  Date.UTC(year, month, 1) / 86_400_000;

export function ticksOf(axis: AxisId, range: Range, stretched = true): Tick[] {
  const at = scaleOf(axis, range, stretched);
  if (axis === "stack") return [];
  if (axis === "maker")
    return makers.map((text, row) => ({ at: at(row), text }));
  if (axis === "price")
    return [0.5, 1, 5, 10, 50, 100].map((usd) => ({
      at: at(usd),
      text: `$${usd === 0.5 ? "0.50" : usd}`,
      line: true,
    }));
  if (axis === "job")
    return (
      [
        [1, "1 min"],
        [10, "10 min"],
        [60, "1 hour"],
        [240, "4 hours"],
        [960, "16 hours"],
      ] as const
    ).map(([minutes, text]) => ({ at: at(minutes), text, line: true }));
  if (axis === "date") {
    const ticks: Tick[] = [];
    const [start, end] = [new Date(FIRST * 86_400_000), LAST];
    const wide = at(range.to) - at(range.from);
    const months = Math.max(1, (range.to - range.from) / 30.4);
    // A month gets its own word only where the axis gives it room.
    const every = [1, 2, 3, 6].find((n) => (wide * n) / months > 0.085) ?? 12;
    for (let year = start.getUTCFullYear(); ; year += 1)
      for (let month = 0; month < 12; month += 1) {
        const day = firstOf(year, month);
        if (day > end) return ticks;
        if (day < FIRST) continue;
        const inside = day >= range.from && day <= range.to;
        if (month === 0)
          ticks.push({ at: at(day), text: String(year), line: true });
        else if (inside && month % every === 0)
          ticks.push({
            at: at(day),
            text: MONTH[month],
            id: `${year}-${month}`,
            line: true,
          });
      }
  }
  return [0, 25, 50, 75, 100].map((share) => ({
    at: share / 100,
    text: `${share}%`,
    line: true,
  }));
}

/** Blocks without a number on x or z wait on a shelf beside the axis. */
export const shelf = (room: Room) => (room.phone ? 42 : 74);
export const hasShelf = (axis: AxisId) =>
  axis !== "date" && axis !== "maker" && axis !== "stack";

/** 0..1 on an axis to px from the room's centre. */
export function along(dim: Dim, axis: AxisId, room: Room, at: number): number {
  const side = { x: room.w, y: room.h, z: room.d }[dim];
  const tray = dim !== "y" && hasShelf(axis) ? shelf(room) : 0;
  // A little air, so nothing at 0 or 100% is cut by the edge.
  const air = dim === "y" ? 0 : 10;
  const px = tray + air + at * (side - tray - air * 2);
  return dim === "z" ? side / 2 - px : px - side / 2;
}

/** How large a result is on its lane, for a model's size elsewhere. */
export const LANE = 0.6;
/** The tests from top to bottom of the last chart, one lane each. */
export const LOOM: TestId[] = [
  "maths",
  "research",
  "contest",
  "science",
  "facts",
  "program",
  "chess",
  "game",
  "furniture",
  "learning",
];
/** The middle of a test's lane; a little air above the first, for its names. */
export const laneY = (test: TestId, room: Room) =>
  room.h / 2 - ((LOOM.indexOf(test) + 0.62) / LOOM.length) * room.h;
/** Where a score stands on its lane. */
export const laneX = (score: number, room: Room) =>
  -room.w / 2 + 12 + (score / 100) * (room.w - 24);

/** Every score as a knot of its model's thread. */
export const knots = models.flatMap((model) =>
  LOOM.flatMap((test) => (model.scores[test] ? [{ model, test }] : [])),
);
/** The test a model's own block stands on when the threads are out. */
export const homeTest = (model: SpaceModel): TestId | undefined =>
  model.scores.maths ? "maths" : LOOM.find((test) => model.scores[test]);

export interface Layout {
  /** x, y, z for every model. */
  at: Float32Array;
  /** Its width; 0 when an axis has no number for it to stand on. */
  size: Float32Array;
  /** A dot where it says a number, a honeycomb plate where it is counted. */
  form: number;
}
/** Half a cell of the honeycomb. */
export const combHalf = (room: Room) => ({
  floor: room.phone ? 9 : 11,
  wall: room.phone ? 10 : 15,
});
export const blockSizes = (room: Room) =>
  room.phone ? { lit: 21, old: 9 } : { lit: 24, old: 10 };

/** Quarters since the year 0: a column of the first act is a quarter wide. */
const quarterOf = (day: number) => {
  const date = new Date(day * 86_400_000);
  return date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3);
};
export function cityCell(room: Room) {
  const first = quarterOf(FIRST);
  const quarters = quarterOf(LAST) - first + 1;
  return { first, quarters, wide: (room.w - 20) / quarters };
}
/** The towers of the maker with the most models stand at the back. */
export const cityRow = (row: number, room: Room) =>
  -along("z", "maker", room, (row + 0.5) / makers.length);

export function layoutOf(
  shape: Shape,
  axes: Axes,
  range: Range,
  room: Room,
  added: Added = NONE,
): Layout {
  const at = new Float32Array(models.length * 3);
  const size = new Float32Array(models.length);
  const { lit, old } = blockSizes(room);
  if (shape === "city") {
    const { first, wide } = cityCell(room);
    const lane = room.d / makers.length;
    const side = Math.min(wide * 0.92, lane * 0.8);
    const thick = cityThick(room);
    const stacks = new Map<string, number>();
    for (const model of models) {
      const quarter = quarterOf(model.day) - first;
      const row = valueOn(model, "maker")!;
      const key = `${quarter}:${row}`;
      const below = stacks.get(key) ?? 0;
      stacks.set(key, below + 1);
      const i = model.index * 3;
      at[i] = -room.w / 2 + 10 + (quarter + 0.5) * wide;
      at[i + 1] =
        -room.h / 2 + (below * (thick + SEAM) + thick / 2 + 0.04) * side;
      at[i + 2] = cityRow(row, room);
      size[model.index] = side;
    }
    return { at, size, form: COLUMN_FORM };
  }
  if (shape === "loom") {
    const time = timeScale(range, true);
    for (const model of models) {
      const test = homeTest(model);
      // Nobody has run it yet: it has no result to stand on.
      if (!test) continue;
      const i = model.index * 3;
      at[i] = laneX(model.scores[test]![0], room);
      at[i + 1] = laneY(test, room);
      at[i + 2] = -along("z", "date", room, time(model.day));
      // An older model is not in it until the reader adds it.
      size[model.index] = inView(model, range, added) ? lit * LANE : 0;
    }
    return { at, size, form: DOT_FORM };
  }
  const scale = {
    x: scaleOf(axes.x, range),
    y: scaleOf(axes.y, range),
    z: scaleOf(axes.z, range),
  };
  for (const model of models) {
    const i = model.index * 3;
    let stands = true;
    (["x", "y", "z"] as const).forEach((dim, d) => {
      const axis = axes[dim];
      const value = valueOn(model, axis);
      if (value === null) {
        if (dim === "y") stands = false;
        const side = dim === "z" ? room.d : room.w;
        at[i + d] =
          dim === "y"
            ? -room.h / 2
            : (dim === "z" ? 1 : -1) *
              (side / 2 - 8 - luck(model.index + d * 311) * (shelf(room) - 22));
      } else at[i + d] = along(dim, axis, room, scale[dim](value));
    });
    size[model.index] = !stands ? 0 : inView(model, range, added) ? lit : old;
  }
  return { at, size, form: DOT_FORM };
}
