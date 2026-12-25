/*
 * The front door's picture: one block for every model, and the five places
 * it stands in on the way down the page. Lengths are CSS pixels. Everything
 * here is a pure function of the data and the page's measures, so the tests
 * can hold it to the numbers and the intro film can use the same scene.
 */
import { EMBER_RAMP, GROUND, LINE_MARK, inkRgb01 } from "../lib/inks";
import { lookFrom } from "../space/gl";
import { models as lines, from, makers } from "./data.json";

export interface Model {
  name: string;
  row: number;
  day: number;
  /** Dollars for a million tokens written; null where nobody says. */
  price: number | null;
  /** Percent on each test of data.json; null where nobody measured. */
  scores: (number | null)[];
  recent: boolean;
}
const read = (text: string) => (text === "" ? null : Number(text));
export const models: Model[] = lines.map((line) => {
  const [name, row, day, price, ...scores] = line.split("|");
  return {
    name,
    row: Number(row),
    day: Number(day),
    price: read(price),
    scores: scores.map(read),
    recent: Number(day) >= from,
  };
});
const n = models.length;
export const dollars = (usd: number) =>
  `$${usd % 1 ? usd.toFixed(2) : usd}`;
export const percent = (score: number) => `${Math.round(score)}%`;

export const clamp = (t: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, t));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** A steady number between 0 and 1 for each block. */
export const luck = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

export type Ink = [number, number, number];
export const EMBER = inkRgb01(EMBER_RAMP[2]);
export const HOT = inkRgb01(EMBER_RAMP[0]);
export const RULE = inkRgb01(LINE_MARK);
export const DARK = inkRgb01(GROUND);
export const mix = (a: Ink, b: Ink, t: number): Ink => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const OLD = mix(DARK, RULE, 0.62);
/** The older half of the pair: read as lit, never as new. */
const WAS = mix(DARK, HOT, 0.62);

/** A box on the page, from the top left of the picture. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Plan {
  size: { w: number; h: number };
  phone: boolean;
  /** The room each scene leaves for the picture. */
  views: Box[];
}
/**
 * Where the reader stands, in degrees: yaw 0 looks along the depth, 90 along
 * the dates. With almost no perspective a room reads as a flat chart.
 */
export interface Pose {
  yaw: number;
  pitch: number;
  fov: number;
}
export interface Look extends Pose {
  zoom: number;
  centre: { x: number; y: number };
}
export interface Room {
  w: number;
  h: number;
  d: number;
}
/** One scene at rest: every block's middle, sides, ink, body and rim. */
export interface Stand {
  look: Look;
  at: Float32Array;
  size: Float32Array;
  ink: Float32Array;
  filled: Float32Array;
  /** How wide a stem runs from the floor to the block, in its own widths. */
  stem: number;
  rim: number;
  room: Room;
  /** At rest these seven are drawn in place of the blocks they are made of. */
  tiles?: { at: Ink; side: number; ink: Ink }[];
}
const FLAT = 0.4;
export const SCENES = ["scores", "price", "source", "gaps", "doors"] as const;

const blank = (look: Look, room: Room): Stand => ({
  look,
  at: new Float32Array(n * 3),
  size: new Float32Array(n * 3),
  ink: new Float32Array(n * 3),
  filled: new Float32Array(n).fill(1),
  stem: 0,
  rim: 1,
  room,
});
const put = (to: Float32Array, i: number, value: readonly number[]) =>
  to.set(value, i * 3);

/** Zooms and moves the camera until the room just fills the box. */
export function fit(
  pose: Pose,
  { w, h, d }: Room,
  box: Box,
  size: Plan["size"],
): Look {
  const reach = Math.hypot(w, h, d) / 2;
  let zoom = 1;
  let centre = { x: size.w / 2, y: size.h / 2 };
  for (let pass = 0; pass < 6; pass += 1) {
    const { project } = lookFrom(
      pose.yaw,
      pose.pitch,
      pose.fov,
      zoom,
      size,
      centre,
      reach,
      0,
    );
    const [xs, ys]: number[][] = [[], []];
    for (const x of [-w / 2, w / 2])
      for (const y of [-h / 2, h / 2])
        for (const z of [-d / 2, d / 2]) {
          const p = project(x, y, z);
          xs.push(p.x);
          ys.push(p.y);
        }
    const [x1, x2] = [Math.min(...xs), Math.max(...xs)];
    const [y1, y2] = [Math.min(...ys), Math.max(...ys)];
    const grow = Math.min(box.w / (x2 - x1), box.h / (y2 - y1));
    centre = {
      x: box.x + box.w / 2 - ((x1 + x2) / 2 - centre.x) * grow,
      y: box.y + box.h / 2 - ((y1 + y2) / 2 - centre.y) * grow,
    };
    zoom *= grow;
  }
  return { ...pose, zoom, centre };
}
const inset = (box: Box, l: number, t: number, r: number, b: number): Box => ({
  x: box.x + l,
  y: box.y + t,
  w: Math.max(40, box.w - l - r),
  h: Math.max(40, box.h - t - b),
});

const [FIRST, LAST] = [models[0].day, models[n - 1].day];
/** The last three months take this share of the way, or they would be a sliver. */
const NEW = 0.46;
export const dateAt = (day: number) =>
  day < from
    ? ((day - FIRST) / (from - FIRST)) * (1 - NEW)
    : 1 - NEW + ((day - from) / (LAST - from)) * NEW;
export const YEARS = [2024, 2025, 2026].map((year) => ({
  text: String(year),
  at: dateAt(Date.UTC(year, 0, 1) / 86_400_000),
}));
export const SEAM = 1 - NEW;
/** Every step is as many times dearer as the one before it. */
export const priceAt = (usd: number) => Math.log(usd / 0.3) / Math.log(200 / 0.3);
export const PRICES = [0.5, 5, 50];

/** 1. Blocks on stems: the date runs right, makers stand behind each other. */
export function scores(test: number, { size, phone, views }: Plan): Stand {
  const pose: Pose = phone
    ? { yaw: 30, pitch: 15, fov: 24 }
    : { yaw: 31, pitch: 13, fov: 26 };
  const box = phone
    ? inset(views[0], 30, 74, 10, 24)
    : inset(views[0], 46, 108, 26, 34);
  const [a, b] = [pose.yaw, pose.pitch].map((deg) => (deg * Math.PI) / 180);
  const deep = 0.6;
  const across = Math.cos(a) + deep * Math.sin(a);
  const floor = (Math.sin(a) + deep * Math.cos(a)) * Math.sin(b);
  const high = clamp(
    ((box.h / box.w) * across - floor) / Math.cos(b),
    0.3,
    1.05,
  );
  const unit = box.w / across;
  const room = { w: unit, h: unit * high, d: unit * deep };
  const stand = blank(fit(pose, room, box, size), room);
  stand.stem = 0.42;
  models.forEach((model, i) => {
    const score = model.scores[test];
    const side = score === null ? 0 : model.recent ? 1 : 0.5;
    const wide = side * (phone ? 10 : 15);
    const top = ((score ?? 0) / 100) * room.h;
    put(stand.at, i, [
      (dateAt(model.day) - 0.5) * (room.w - wide * 1.4),
      -room.h / 2 + top - wide / 2,
      ((model.row + 0.5) / makers - 0.5) * -room.d,
    ]);
    put(stand.size, i, [wide, wide, wide]);
    put(stand.ink, i, model.recent ? EMBER : OLD);
  });
  return stand;
}

/** The chart of score against price, seen from the side. */
function market(
  { size, phone }: Plan,
  view: Box,
  pair: readonly number[],
): Stand {
  const box = phone ? inset(view, 40, 34, 14, 52) : inset(view, 56, 44, 40, 66);
  const room = { w: box.w * 0.8, h: box.h, d: box.w };
  const stand = blank(fit({ yaw: 90, pitch: 0, fov: FLAT }, room, box, size), room);
  models.forEach((model, i) => {
    const [score, price] = [model.scores[0], model.price];
    const one = pair.includes(i);
    const side =
      score === null || price === null
        ? 0
        : one
          ? phone
            ? 20
            : 28
          : model.recent
            ? phone
              ? 9
              : 12
            : phone
              ? 5
              : 7;
    put(stand.at, i, [
      (dateAt(model.day) - 0.5) * room.w,
      ((score ?? 0) / 100 - 0.5) * room.h,
      (0.5 - priceAt(price ?? 1)) * room.d,
    ]);
    put(stand.size, i, [side, side, side]);
    const ink = model.recent ? EMBER : one ? WAS : OLD;
    put(stand.ink, i, one || !model.recent ? ink : mix(DARK, ink, 0.56));
  });
  return stand;
}
/** 2. The same score, at both ends of the prices. */
export const price = (plan: Plan, pair: readonly number[]) =>
  market(plan, plan.views[1], pair);

/** 3. The newer one of the pair steps forward; its number is printed on it. */
export const TILE = { phone: 0.86, wide: 0.52 };
export function source(plan: Plan, pair: readonly number[]): Stand {
  const view = plan.views[2];
  const stand = market(plan, view, pair);
  const { zoom, centre } = stand.look;
  const share = plan.phone ? TILE.phone : TILE.wide;
  const side = (Math.min(view.w, view.h) * share) / zoom;
  for (let i = 0; i < n; i += 1)
    put(
      stand.ink,
      i,
      mix(DARK, [...stand.ink.subarray(i * 3, i * 3 + 3)] as Ink, 0.5),
    );
  const [, now] = pair;
  put(stand.at, now, [
    stand.room.w / 2 + side,
    -(view.y + view.h / 2 - centre.y) / zoom,
    -(view.x + view.w / 2 - centre.x) / zoom,
  ]);
  put(stand.size, now, [side, side, side]);
  put(stand.ink, now, EMBER);
  return stand;
}

/** 4. A lot for every model, the newest at the back; no number, no tower. */
export const COLUMNS = 17;
export function gaps({ size, phone, views }: Plan): Stand {
  const pose: Pose = phone
    ? { yaw: 146, pitch: 36, fov: 22 }
    : { yaw: 150, pitch: 32, fov: 26 };
  const rows = Math.ceil(n / COLUMNS);
  const box = phone
    ? inset(views[3], 6, 20, 6, 26)
    : inset(views[3], 10, 30, 10, 40);
  const cell = 30;
  const room = { w: COLUMNS * cell, h: cell * (phone ? 9 : 7), d: rows * cell };
  const stand = blank(fit(pose, room, box, size), room);
  models.forEach((model, i) => {
    const [score] = model.scores;
    const lot = n - 1 - i;
    const tall = score === null ? 2 : Math.max(2, (score / 100) * room.h);
    put(stand.at, i, [
      ((lot % COLUMNS) + 0.5 - COLUMNS / 2) * cell,
      -room.h / 2 + tall / 2,
      (rows / 2 - 0.5 - Math.floor(lot / COLUMNS)) * cell,
    ]);
    const side = cell * 0.72;
    put(stand.size, i, [side, tall, side]);
    stand.filled[i] = score === null ? 0 : 1;
    put(
      stand.ink,
      i,
      score === null ? RULE : model.recent ? EMBER : mix(DARK, EMBER, 0.5),
    );
  });
  return stand;
}

/** The seven tiles in the order a pen writes the U (components/BrandMark). */
const TILES = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [2, 1],
  [2, 0],
];
const SIDE = Math.floor(Math.sqrt(n / TILES.length));
/** 5. The blocks close up into the company mark, the newest white-hot. */
export function mark({ size, views }: Plan): Stand {
  const view = views[4];
  const across = Math.min(view.w, view.h);
  // Four parts tile and one part air, three times over, less the last air.
  const part = (across * 0.98) / 14;
  const room = { w: part * 4, h: part * 14, d: part * 14 };
  const look: Look = {
    yaw: 270,
    pitch: 0,
    fov: 18,
    zoom: 1,
    centre: { x: view.x + view.w / 2, y: view.y + view.h / 2 },
  };
  look.zoom = fit(
    look,
    { ...room, w: 0.01 },
    {
      x: look.centre.x - part * 7,
      y: look.centre.y - part * 7,
      w: part * 14,
      h: part * 14,
    },
    size,
  ).zoom;
  const stand = blank(look, room);
  stand.rim = 0;
  const each = SIDE * SIDE;
  const spare = n - each * TILES.length;
  const small = (part * 4) / SIDE;
  models.forEach((_, i) => {
    const k = Math.max(0, i - spare);
    const [x, y] = TILES[Math.floor(k / each)];
    const [col, row] = [(k % each) % SIDE, Math.floor((k % each) / SIDE)];
    put(stand.at, i, [
      0,
      part * 7 - (y * 5 * part + (row + 0.5) * small),
      // Seen from yaw 270 the depth runs to the right.
      x * 5 * part + (col + 0.5) * small - part * 7,
    ]);
    const side = i < spare ? 0 : small;
    put(stand.size, i, [side && part * 4, side, side]);
    put(stand.ink, i, Math.floor(k / each) === TILES.length - 1 ? HOT : EMBER);
  });
  stand.tiles = TILES.map(([x, y], i) => ({
    at: [0, (5 - y * 5) * part, (x * 5 - 5) * part],
    side: part * 4,
    ink: i === TILES.length - 1 ? HOT : EMBER,
  }));
  return stand;
}

/** All five, for one page and one chosen test. */
export const standsOf = (
  test: number,
  plan: Plan,
  pair: readonly number[],
): Stand[] => [
  scores(test, plan),
  price(plan, pair),
  source(plan, pair),
  gaps(plan),
  mark(plan),
];

/** The best of the last three months on a test, one for each maker. */
export function leaders(test: number, most: number): number[] {
  const seen = new Set<string>();
  return models
    .map((model, i) => ({ i, model, score: model.scores[test] }))
    .filter(({ model, score }) => model.recent && score !== null)
    .sort((a, b) => b.score! - a.score! || b.model.day - a.model.day)
    .filter(({ model }) => {
      // The last row is shared by the small makers: each counts for itself.
      const key = model.row === makers - 1 ? model.name : String(model.row);
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .slice(0, most)
    .map(({ i }) => i);
}
