/*
 * The front door's picture: one column of glass for every model, and the five
 * places it stands in on the way down the page. All five stand on one floor of
 * honeycomb, one model to a cell, so the scroll is one walk through one room:
 * the columns slide to where their numbers put them. The unit is the width of
 * a cell and the floor lies at height 0. Everything here is a pure function of
 * the data and the page's measures, so the tests can hold it to the numbers.
 */
import { alloyAt } from "../cosmic/pixelAlloy";
import { EMBER_RAMP, GROUND, LINE_MARK, inkRgb01 } from "../lib/inks";
import { HOMES, inkOf } from "../lib/makers";
import { cellKey, cellOf } from "../space/comb";
import { COLUMN_FORM, DOT_FORM, TILE_FORM, lookFrom } from "../space/gl";
import { today, windowOn } from "../lib/sixtyDays";
import { models as lines, from as readFrom, makers, rows } from "./data.json";

export interface Model {
  name: string;
  maker: string;
  /** Where its maker stands; the last row is shared by the small ones. */
  row: number;
  day: number;
  /** Dollars for a million tokens written; null where nobody says. */
  price: number | null;
  /** Percent on each test of data.json; null where nobody measured. */
  scores: (number | null)[];
  recent: boolean;
}
/**
 * Current: out for sixty days at most, counted on the reader's own calendar.
 * When nothing here is that new, sixty days back from when it was read; a
 * clock that runs behind the newest model counts from that model's day.
 */
const from = (() => {
  const newest = Math.max(...lines.map((line) => Number(line.split("|")[2])));
  const now = windowOn(Math.max(today(), newest)).from;
  return newest >= now ? now : readFrom;
})();
const read = (text: string) => (text === "" ? null : Number(text));
export const models: Model[] = lines.map((line) => {
  const [name, maker, day, price, ...scores] = line.split("|");
  return {
    name,
    maker: makers[Number(maker)],
    row: Math.min(Number(maker), rows - 1),
    day: Number(day),
    price: read(price),
    scores: scores.map(read),
    recent: Number(day) >= from,
  };
});
const n = models.length;
export const dollars = (usd: number) => `$${usd % 1 ? usd.toFixed(2) : usd}`;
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

/** Between a column and a tile a mark travels as a point of light. */
export const formOn = (own: number, from: number, to: number) =>
  from === to
    ? from
    : own < 0.5
      ? lerp(from, DOT_FORM, smooth(clamp(own / 0.26)))
      : lerp(DOT_FORM, to, smooth(clamp((own - 0.74) / 0.26)));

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
/** A column has its maker's colour, as on every page (lib/makers.ts). */
export const inkFor = (i: number) => inkRgb01(inkOf(models[i].maker));
/** Dark glass: what stands behind the subject of a scene, and gives no light. */
export const glassOf = (i: number) => mix(DARK, inkFor(i), 0.42);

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
  /** The first scene's words: on a wide screen the picture stands behind them. */
  words: Box[];
}
/** Where the reader stands, in degrees: yaw 0 looks from the front. */
export interface Pose {
  yaw: number;
  pitch: number;
  fov: number;
}
export interface Look extends Pose {
  /** Px of the page to a cell, at the aim. */
  zoom: number;
  /** Where on the page the aim stands. */
  centre: { x: number; y: number };
  aim: Ink;
}
/** The part of the room a scene is about: from and to, along each side. */
export type Part = Record<"x" | "y" | "z", readonly [number, number]>;
/** One scene at rest: every mark's middle, sides, form and ink. */
export interface Stand {
  look: Look;
  part: Part;
  at: Float32Array;
  size: Float32Array;
  /** 0 a tile, 1 a honeycomb column (space/gl.ts). */
  form: Float32Array;
  ink: Float32Array;
  /** 0 where nothing is known: an empty outline. */
  filled: Float32Array;
  /** How much light it lays on the floor: only the subject of a scene does. */
  lit: Float32Array;
  haze: number;
  /** How well the floor mirrors, and how plainly its cells are drawn. */
  gloss: number;
  seams: number;
}
export const SCENES = ["scores", "price", "source", "gaps", "doors"] as const;

/** A column is a little slimmer than its cell. */
const WIDE = 0.92;
/** The current ones are stouter: they are what the reader came for. */
const STOUT = 1.6;
/** As high as a score of 100. */
export const TALL = 21;
export const ROOM = { w: 74, d: 23 };

const blank = (look: Look, part: Part): Stand => ({
  look,
  part,
  at: new Float32Array(n * 3),
  size: new Float32Array(n * 3),
  form: new Float32Array(n).fill(COLUMN_FORM),
  ink: new Float32Array(n * 3),
  filled: new Float32Array(n).fill(1),
  lit: new Float32Array(n),
  haze: 0.6,
  gloss: 1,
  seams: 1,
});
const put = (to: Float32Array, i: number, value: readonly number[]) =>
  to.set(value, i * 3);
/** A column on the floor; without a height it is gone. */
const column = (
  stand: Stand,
  i: number,
  { u, v }: { u: number; v: number },
  tall: number,
  lit: boolean,
  wide = WIDE,
) => {
  put(stand.at, i, [u, tall / 2, v]);
  put(stand.size, i, tall ? [wide, tall, wide] : [0, 0, 0]);
  put(stand.ink, i, lit ? inkFor(i) : glassOf(i));
  // A coloured light tells; a white one would only be fog.
  stand.lit[i] = lit ? (models[i].maker in HOMES ? 0.7 : 0.15) : 0;
};
/**
 * A cell of its own for each: the nearest free one to where its numbers put
 * it. It gives way along the depth first, which only parts what would hide
 * each other; along the width it is a value the reader compares.
 */
function settle(places: ({ u: number; v: number; wide?: number } | null)[]) {
  const taken = new Set<string>();
  const stout: { u: number; v: number }[] = [];
  const found = places.map(() => ({ u: 0, v: 0 }));
  // The stout ones first: whoever comes after them keeps clear.
  const order = places
    .map((_, i) => i)
    .sort((a, b) => (places[b]?.wide ?? 0) - (places[a]?.wide ?? 0));
  for (const i of order) {
    const place = places[i];
    if (!place) continue;
    const apart = ((place.wide ?? WIDE) + STOUT) / 2;
    let least = Infinity;
    for (let dv = -8; dv <= 8; dv += 1)
      for (let du = -3; du <= 3; du += 1) {
        const at = cellOf(place.u + du, place.v + dv * 0.866, 0.5);
        const far = (at.u - place.u) ** 2 * 8 + (at.v - place.v) ** 2;
        if (
          far < least &&
          !taken.has(cellKey(at, 0.5)) &&
          stout.every((s) => Math.hypot(s.u - at.u, s.v - at.v) >= apart)
        )
          [found[i], least] = [at, far];
      }
    taken.add(cellKey(found[i], 0.5));
    if (place.wide) stout.push(found[i]);
  }
  return found;
}

/** Zooms and moves the camera until the part just fills the box. */
export function fit(
  pose: Pose,
  { x, y, z }: Part,
  box: Box,
  size: Plan["size"],
): Look {
  const middle = ([a, b]: readonly [number, number]) => (a + b) / 2;
  const aim: Ink = [middle(x), middle(y), middle(z)];
  let zoom = 1;
  let centre = { x: size.w / 2, y: size.h / 2 };
  for (let pass = 0; pass < 8; pass += 1) {
    const { project } = lookFrom(
      pose.yaw,
      pose.pitch,
      pose.fov,
      zoom,
      size,
      centre,
      1,
      0,
      aim,
    );
    const spots = x.flatMap((a) =>
      y.flatMap((b) => z.map((c) => project(a, b, c))),
    );
    const [xs, ys] = [spots.map((p) => p.x), spots.map((p) => p.y)];
    const [x1, x2] = [Math.min(...xs), Math.max(...xs)];
    const [y1, y2] = [Math.min(...ys), Math.max(...ys)];
    const grow = Math.min(box.w / (x2 - x1), box.h / (y2 - y1));
    centre = {
      x: box.x + box.w / 2 - ((x1 + x2) / 2 - centre.x) * grow,
      y: box.y + box.h / 2 - ((y1 + y2) / 2 - centre.y) * grow,
    };
    zoom *= grow;
  }
  return { ...pose, zoom, centre, aim };
}
const inset = (box: Box, l: number, t: number, r: number, b: number): Box => ({
  x: box.x + l,
  y: box.y + t,
  w: Math.max(40, box.w - l - r),
  h: Math.max(40, box.h - t - b),
});

const [FIRST, LAST] = [models[0].day, models[n - 1].day];
/** The last sixty days take this share of the way, or they would be a sliver. */
const NEW = 0.5;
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
export const priceAt = (usd: number) =>
  Math.log(usd / 0.3) / Math.log(200 / 0.3);
export const PRICES = [0.5, 5, 50];
/** A share of the way, from left to right. */
export const along = (share: number) => (share - 0.5) * ROOM.w;

/** 1. The date runs right, makers stand behind each other, higher is better. */
export function scores(test: number, { size, phone, views }: Plan): Stand {
  // A phone looks at the newest; the older ones lead up to them.
  const part: Part = {
    x: phone ? [-9, ROOM.w / 2] : [-ROOM.w / 2, ROOM.w / 2],
    y: [0, TALL * 0.95],
    z: [-ROOM.d / 2, ROOM.d / 2],
  };
  const pose: Pose = phone
    ? { yaw: 24, pitch: 16, fov: 36 }
    : { yaw: 20, pitch: 13, fov: 34 };
  const stand = blank(fit(pose, part, views[0], size), part);
  const cells = settle(
    models.map((model) =>
      model.scores[test] === null
        ? null
        : {
            u: along(dateAt(model.day)),
            v: (0.5 - (model.row + 0.5) / rows) * ROOM.d,
            ...(model.recent && { wide: STOUT }),
          },
    ),
  );
  models.forEach((model, i) => {
    const score = model.scores[test];
    const tall = score === null ? 0 : Math.max(0.3, (score / 100) * TALL);
    const wide = model.recent ? STOUT : WIDE;
    column(stand, i, cells[i], tall, model.recent, wide);
  });
  return stand;
}

/** The same columns, slid to their price: the newest stand in front. */
function market(
  { size, phone }: Plan,
  view: Box,
  pair: readonly number[],
): Stand {
  const part: Part = {
    x: [-ROOM.w / 2, ROOM.w / 2],
    y: [0, TALL * 0.95],
    z: [-ROOM.d / 2, ROOM.d / 2],
  };
  const pose: Pose = phone
    ? { yaw: 0, pitch: 20, fov: 34 }
    : { yaw: 9, pitch: 15, fov: 32 };
  const stand = blank(fit(pose, part, view, size), part);
  const thick = phone ? 2.2 : STOUT;
  const cells = settle(
    models.map((model) =>
      model.scores[0] === null || model.price === null
        ? null
        : {
            u: along(priceAt(model.price)),
            v: (dateAt(model.day) - 0.5) * ROOM.d,
          },
    ),
  );
  models.forEach((model, i) => {
    const [score, price] = [model.scores[0], model.price];
    const tall =
      score === null || price === null
        ? 0
        : Math.max(0.3, (score / 100) * TALL);
    // Two are lit; the rest are the dark they stand out from.
    const one = pair.includes(i);
    column(stand, i, cells[i], tall, one, one ? thick : WIDE);
  });
  return stand;
}
/** 2. The same score, at both ends of the prices. */
export const price = (plan: Plan, pair: readonly number[]) =>
  market(
    plan,
    plan.phone
      ? inset(plan.views[1], -26, 40, -26, 34)
      : inset(plan.views[1], -30, 60, -60, 50),
    pair,
  );

/** 3. A step closer to the newer of the two: this one number, and its source. */
export function source(plan: Plan, pair: readonly number[]): Stand {
  const view = plan.views[2];
  const stand = market(plan, view, pair);
  const [old, now] = pair;
  put(stand.ink, old, glassOf(old));
  stand.lit[old] = 0;
  const [x, , z] = stand.at.subarray(now * 3, now * 3 + 3);
  const top = stand.size[now * 3 + 1];
  const near = plan.phone ? 3.1 : 4.6;
  const part: Part = {
    x: [x - near, x + near],
    y: [top - 5.4, top + (plan.phone ? 0.4 : 0.8)],
    z: [z - 0.5, z + 0.5],
  };
  // The number stands over the light, so the light keeps to the lower half.
  const box = plan.phone
    ? inset(view, 0, view.h * 0.52, 0, -view.h * 0.4)
    : inset(view, view.w * 0.1, view.h * 0.5, view.w * 0.1, -view.h * 0.3);
  stand.look = fit({ yaw: 28, pitch: 9, fov: 30 }, part, box, plan.size);
  stand.part = part;
  stand.seams = 0.7;
  return stand;
}

/** 4. A cell for every model, the newest in front; no number, no column. */
export const COLUMNS = 17;
export function gaps({ size, phone, views }: Plan): Stand {
  const rows = Math.ceil(n / COLUMNS);
  const deep = Math.sin(Math.PI / 3);
  const high = phone ? 6.4 : 5.6;
  const part: Part = {
    x: [-COLUMNS / 2, COLUMNS / 2 + 0.5],
    y: [0, high],
    z: [(-rows * deep) / 2, (rows * deep) / 2],
  };
  const pose: Pose = phone
    ? { yaw: -30, pitch: 38, fov: 30 }
    : { yaw: -30, pitch: 33, fov: 32 };
  const box = phone
    ? inset(views[3], -14, 10, -14, 10)
    : inset(views[3], -10, 20, 10, 30);
  const stand = blank(fit(pose, part, box, size), part);
  models.forEach((model, i) => {
    const [score] = model.scores;
    const lot = n - 1 - i;
    const row = Math.floor(lot / COLUMNS);
    column(
      stand,
      i,
      {
        // Every other row is half a cell along, so six neighbours touch.
        u: (lot % COLUMNS) - (COLUMNS - 1) / 2 + (row & 1 ? 0.5 : 0),
        v: (Math.floor(rows / 2) - row) * deep,
      },
      score === null ? 0.06 : Math.max(0.12, (score / 100) * high),
      score !== null && model.recent,
    );
    stand.filled[i] = score === null ? 0 : 1;
  });
  // These cells are the only honeycomb here: round them it is one mirror.
  stand.seams = 0;
  return stand;
}

/** The seven tiles in the order a pen writes the U (components/BrandMark). */
export const TILES = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [2, 1],
  [2, 0],
];
const SIDE = Math.floor(Math.sqrt(n / TILES.length));
/**
 * 5. The light closes up into the company mark: small square plates cut from
 * one piece of metal, like every orange number (cosmic/pixelAlloy.ts). The
 * last tile is the light one.
 */
export function mark({ size, phone, views }: Plan): Stand {
  // Four parts tile and one part air, three times over, less the last air.
  const [across, lift] = [14, 1.6];
  const part: Part = {
    x: [-across / 2, across / 2],
    y: [lift, lift + across],
    z: [0, 0.01],
  };
  const view = views[4];
  const most = Math.min(view.w, view.h) * (phone ? 0.72 : 0.62);
  const box = {
    x: view.x + (view.w - most) / 2,
    y: view.y + (view.h - most) / 2 - (phone ? view.h * 0.08 : 0),
    w: most,
    h: most,
  };
  const look = fit({ yaw: 0, pitch: 3, fov: 13 }, part, box, size);
  const stand = blank(look, part);
  stand.form.fill(TILE_FORM);
  stand.seams = 0.22;
  const each = SIDE * SIDE;
  const spare = n - each * TILES.length;
  const small = 4 / SIDE;
  models.forEach((_, i) => {
    const k = Math.max(0, i - spare);
    const tile = Math.floor(k / each);
    const [x, y] = TILES[tile];
    const [col, row] = [(k % each) % SIDE, Math.floor((k % each) / SIDE)];
    const [left, down] = [
      x * 5 + (col + 0.5) * small,
      y * 5 + (row + 0.5) * small,
    ];
    put(stand.at, i, [left - across / 2, lift + across - down, 0]);
    const side = i < spare ? 0 : small * 0.84;
    put(stand.size, i, [side, side, side && 0.5]);
    const alloy = inkRgb01(alloyAt(left / across, down / across, i));
    const last = tile === TILES.length - 1;
    put(stand.ink, i, last ? mix(HOT, alloy, 0.12) : alloy);
  });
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

/** The best current models on a test, one for each maker. */
export function leaders(test: number, most: number): number[] {
  const seen = new Set<string>();
  return models
    .map((model, i) => ({ i, model, score: model.scores[test] }))
    .filter(({ model, score }) => model.recent && score !== null)
    .sort((a, b) => b.score! - a.score! || b.model.day - a.model.day)
    .filter(({ model }) => {
      // The last row is shared by the small makers: each counts for itself.
      const key = model.row === rows - 1 ? model.name : String(model.row);
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .slice(0, most)
    .map(({ i }) => i);
}
