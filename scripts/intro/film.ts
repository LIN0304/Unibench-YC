/*
 * The intro film: 255 AI models, one dot each, in one shot without a cut.
 * They fly past, rise to their score, slide to their price; one fills a cell
 * and turns to show who measured it, all of them fill a honeycomb where the
 * untested stay empty, and close up into the company mark. The marks, their
 * numbers and their places are the
 * front page's own (src/front/blocks.ts), so the film cannot say anything
 * the site does not. Every picture is a function of the time `seek` is given.
 *
 *   scripts/build-intro.mjs films it. To look at a moment by hand, run
 *   `npm run dev`, open /scripts/intro/index.html and call seek(16).
 */
import {
  DARK,
  EMBER,
  HOT,
  RULE,
  SEAM,
  TILE,
  clamp,
  dollars,
  fit,
  formOn,
  gaps,
  leaders,
  lerp,
  luck,
  mark,
  mix,
  models,
  percent,
  price,
  priceAt,
  scores,
  smooth,
  source,
} from "../../src/front/blocks";
import type { Box, Ink, Look, Plan, Stand } from "../../src/front/blocks";
import { pair as same, tests } from "../../src/front/data.json";
import {
  BLOCK,
  CELL,
  COLUMN_FORM,
  DOT_FORM,
  GLOW,
  LINE,
  TILE_FORM,
  batch,
  createPainter,
  lookFrom,
} from "../../src/space/gl";
import { cellOf, comb, hive } from "../../src/space/comb";
import type { Camera, Scene } from "../../src/space/gl";
import timeline from "./timeline.json";

const FPS = 60;
/** The moments the pictures and the music share, in seconds. */
const CUT = timeline.cuts;
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const [W, H] = [innerWidth, innerHeight];
const wide = W > H;
const n = models.length;
const pair = [same.old, same.now];
const [old, now] = pair;

/* ---- Movement ---- */
const part = (t: number, from: number, long: number) =>
  clamp((t - from) / long);
const out = (x: number) => 1 - (1 - x) ** 4;
const inOut = (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
const soft = (x: number) => x * x * (3 - 2 * x);
/** Arrives a little too far and comes back, once. */
const spring = (x: number) =>
  x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(9 * x) * (1 - x);

/* ---- The places the marks stand in ---- */
/** The cell that turns is as large as the faces printed on it. */
const FACE = el("#number").offsetWidth;
const PRINT = { wide: FACE / TILE.wide, tall: FACE / TILE.phone };
const box = (
  x: number,
  y: number,
  w: number,
  h: number,
): Box & { soft: number } => ({
  x,
  y,
  w,
  h,
  soft: 1,
});
const views = wide
  ? [
      box(70, 20, 860, 500),
      box(60, 20, 860, 470),
      box(0, 322 - PRINT.wide / 2, W, PRINT.wide),
      box(60, 128, 840, 396),
      box(W / 2 - 100, 84, 200, 200),
    ]
  : [
      box(6, 190, 520, 640),
      box(14, 250, 512, 560),
      box(0, 530 - PRINT.tall / 2, W, PRINT.tall),
      box(10, 270, 520, 580),
      box(W / 2 - 130, 256, 260, 260),
    ];
const plan: Plan = { size: { w: W, h: H }, phone: !wide, views };

const chart = scores(0, plan);
for (let i = 0; i < n; i += 1)
  for (let d = 0; d < 3; d += 1) chart.size[i * 3 + d] *= wide ? 1.1 : 1.4;
/** Lined up on the floor, before anyone says how high. */
const row: Stand = { ...chart, at: chart.at.slice(), stem: 0 };
for (let i = 0; i < n; i += 1)
  row.at[i * 3 + 1] = (chart.size[i * 3 + 1] - chart.room.h) / 2;
const shop = price(plan, pair);
for (const i of pair) {
  shop.size.fill(wide ? 44 : 38, i * 3, i * 3 + 3);
  // In front of the others: seen from this side, nearer does not mean larger.
  shop.at[i * 3] += shop.room.w;
}
const said = source(plan, pair);
// The honeycomb fades out before it reaches the words above and below.
said.window = wide ? box(-200, 96, W + 400, 412) : box(-200, 218, W + 400, 588);
said.window.soft = wide ? 60 : 70;
const city = gaps(plan);
const sign = mark(plan);

/* The crowd: a tunnel of blocks around the reader, who flies through it. */
const YAW = -26;
const LENS = 1 / Math.tan((58 * Math.PI) / 360);
const FAR = (H * LENS) / 2;
const LONG = 2900;
/** Those who lead a test have a name in the crowd, and a seat near the way. */
const known = [
  ...new Set([0, 1, 2, 3].flatMap((test) => leaders(test, wide ? 9 : 7))),
];
const seat = models.map((model, i) => {
  const k = known.indexOf(i);
  const turn = k < 0 ? luck(i + 40) * Math.PI * 2 : k * 2.4 + 0.5;
  const away = k < 0 ? 240 + luck(i + 400) ** 0.7 * 760 : 300 + (k % 3) * 60;
  // On the wide screen the names pass above and below the question.
  const [x, y] =
    k >= 0 && wide
      ? [
          (((k * 0.618) % 1) - 0.5) * 1250,
          (k % 2 ? 1 : -1) * (215 + (k % 3) * 35),
        ]
      : [
          Math.cos(turn) * away * (wide ? 1.2 : 0.62),
          Math.sin(turn) * away * (wide ? 0.66 : 1.2),
        ];
  return {
    x,
    y,
    z: k < 0 ? luck(i + 800) * LONG : ((k + 0.5) / known.length) * LONG,
    side: model.recent ? 62 : 36,
  };
});
/** How far the reader has flown: fast at first, then only drifting. */
const flown = (t: number) =>
  190 * t + 1750 * (1 - Math.exp(-2.1 * Math.max(-0.1, t)));
const [cosY, sinY] = [
  Math.cos((YAW * Math.PI) / 180),
  Math.sin((YAW * Math.PI) / 180),
];
const crowdAt = (i: number, t: number): Ink => {
  const { x, y, z } = seat[i];
  // How far in front of the eye; from behind it, round again to the far end.
  const deep = LONG - ((z + flown(t)) % LONG);
  const near = FAR - deep;
  return [cosY * x + sinY * near, y, -sinY * x + cosY * near];
};

/* ---- Who moves when ---- */
interface Move {
  to: Stand;
  at: number;
  /** One block's way, and how long after the first the last one leaves. */
  long: number;
  late: number;
  order: (i: number) => number;
  /** How far they swing out on the way, in px. */
  wild: number;
  ease: (x: number) => number;
}
const flight = Math.min(W, H) * 0.32;
const byDate = (i: number) => i / n;
const MOVES: Move[] = [
  {
    to: row,
    at: CUT.line - 0.35,
    long: 0.95,
    late: 0.5,
    order: luck,
    wild: 0,
    ease: inOut,
  },
  {
    to: chart,
    at: CUT.rise - 0.1,
    long: 0.75,
    late: 1.05,
    order: byDate,
    wild: 0,
    ease: (x) => 1 - (1 - x) ** 3 * (1 - 1.1 * x),
  },
  {
    to: shop,
    at: CUT.price - 0.35,
    long: 0.95,
    late: 0.35,
    order: luck,
    wild: flight * 0.5,
    ease: inOut,
  },
  {
    to: said,
    at: CUT.source - 0.35,
    long: 0.85,
    late: 0,
    order: () => 0,
    wild: 0,
    ease: inOut,
  },
  {
    to: city,
    at: CUT.gaps - 0.5,
    long: 1.1,
    late: 0.5,
    order: (i) => (i === now ? 0 : luck(i)),
    wild: flight,
    ease: inOut,
  },
  {
    to: sign,
    at: CUT.mark - 0.75,
    long: 0.95,
    late: 0.62,
    order: (i) => Math.max(0, i - 3) / n,
    wild: flight * 1.2,
    ease: inOut,
  },
];
const own = ({ at, long, late, order }: Move, i: number, t: number) =>
  part(t, at + order(i) * late, long);

/* ---- The camera: one way through, and never still ---- */
interface Shot extends Look {
  reach: number;
  haze: number;
}
const reachOf = ({ room }: Stand) => Math.hypot(room.w, room.h, room.d) * 0.8;
const shot = (stand: Stand, haze: number, more: Partial<Look> = {}): Shot => ({
  ...stand.look,
  ...more,
  reach: reachOf(stand),
  haze,
});
const middle = { x: W / 2, y: H / 2 };
/** The same room, turned, and still filling its place. */
const turned = (stand: Stand, view: Box, by: number, lift = 0): Partial<Look> =>
  fit(
    { ...stand.look, yaw: stand.look.yaw + by, pitch: stand.look.pitch + lift },
    stand.room,
    view,
    plan.size,
  );
const chartBox = wide ? box(170, 158, 740, 340) : box(56, 330, 424, 440);
/** Close to the pair: both ends of the prices, in the middle of the picture. */
const close = (more: number) => {
  const { look, room } = shop;
  const zoom = look.zoom * (wide ? 1.12 : 1.24) * more;
  const right =
    -(0.5 - (priceAt(models[old].price!) + priceAt(models[now].price!)) / 2) *
    room.d;
  const up = (models[now].scores[0]! / 100 - 0.5) * room.h;
  return {
    zoom,
    centre: {
      x: (wide ? W / 2 : W / 2 + 10) - right * zoom,
      y: (wide ? 238 : 404) + up * zoom,
    },
  };
};
const SHOTS: { at: number; long: number; to: Shot }[] = [
  {
    at: CUT.line - 0.45,
    long: 1.7,
    to: shot(chart, 0.5, turned(chart, chartBox, -24, 5)),
  },
  { at: CUT.rise, long: 3.4, to: shot(chart, 0.5, turned(chart, chartBox, 3)) },
  { at: CUT.price - 0.35, long: 1.35, to: shot(shop, 0) },
  { at: CUT.pair - 0.25, long: 1.3, to: shot(shop, 0, close(1)) },
  { at: CUT.pair + 0.9, long: 7, to: shot(shop, 0, close(1.12)) },
  { at: CUT.source - 0.35, long: 1.1, to: shot(said, 0) },
  {
    at: CUT.gaps - 0.5,
    long: 1.6,
    to: shot(city, 0.42, turned(city, views[3], -16, 4)),
  },
  {
    at: CUT.gaps + 0.6,
    long: 4.2,
    to: shot(city, 0.42, turned(city, views[3], 12)),
  },
  { at: CUT.mark - 0.75, long: 1.5, to: shot(sign, 0) },
];
const START: Shot = {
  yaw: YAW,
  pitch: 0,
  fov: 58,
  zoom: 1,
  centre: middle,
  reach: 2150,
  haze: 1,
};
/** The honeycomb behind the prices ends above the words. */
const shelfWindow: Camera["window"] = {
  ...(wide ? box(-300, -200, W + 600, 600) : box(-300, 40, W + 600, 556)),
  soft: wide ? 70 : 90,
};
function cameraAt(t: number) {
  const s = SHOTS.reduce((a, { at, long, to }) => {
    const x = (long > 3 ? soft : inOut)(part(t, at, long));
    if (x <= 0) return a;
    const m = (p: number, q: number) => lerp(p, q, x);
    return {
      yaw: m(a.yaw, to.yaw),
      pitch: m(a.pitch, to.pitch),
      fov: m(a.fov, to.fov),
      zoom: Math.exp(m(Math.log(a.zoom), Math.log(to.zoom))),
      centre: { x: m(a.centre.x, to.centre.x), y: m(a.centre.y, to.centre.y) },
      reach: m(a.reach, to.reach),
      haze: m(a.haze, to.haze),
    };
  }, START);
  // A breath in the crowd: the reader leans into the turns.
  const free = 1 - soft(part(t, CUT.line - 0.6, 1));
  const drift = {
    x: s.centre.x + Math.sin(t * 0.9) * 16 * free,
    y: s.centre.y + Math.cos(t * 0.7) * 11 * free,
  };
  return {
    ...lookFrom(
      s.yaw + Math.sin(t * 0.6) * 1.6 * free,
      s.pitch,
      s.fov,
      s.zoom,
      plan.size,
      drift,
      s.reach,
      s.haze,
    ),
    zoom: s.zoom,
    window:
      t < CUT.price ? undefined : t < CUT.source ? shelfWindow : said.window,
    // The site's own wall. It steps back while the prices have a honeycomb of
    // their own, and leaves with the last cell: the company mark stands alone.
    wall: {
      power:
        0.95 *
        soft(part(t, 0, 1.6)) *
        (1 - 0.88 * during(t, CUT.price - 0.4, CUT.gaps, 0.7)) *
        (1 - soft(part(t, CUT.mark - 0.6, 1.2))),
      seconds: t,
      drift: { x: s.yaw * 7 + t * 5, y: s.pitch * 6 },
      lamp: {
        x: W * (0.5 + 0.3 * Math.sin(t * 0.55)),
        y: H * (0.42 + 0.12 * Math.cos(t * 0.4)),
        power: 1.2,
      },
      quiet: { x: 0, y: 0 },
      waves: [0.3, CUT.line + 0.3, CUT.gaps - 0.5].map((from) => ({
        x: W / 2,
        y: H * 0.4,
        age: Math.max(0, t - from),
      })),
    },
  };
}

/* ---- The marks, at one instant ---- */
const TURN = { at: CUT.turn, long: 0.9 };
/** The cell turns over like a coin: the number in front, its source behind. */
const turnOf = (t: number) =>
  Math.PI *
  (inOut(part(t, TURN.at, TURN.long)) + inOut(part(t, CUT.gaps - 0.42, 0.7)));
const [EMPTY, THREAD] = [CUT.gaps + 1.65, CUT.pair + 0.15];
const inkOf = ({ ink }: Stand, i: number) =>
  [...ink.subarray(i * 3, i * 3 + 3)] as Ink;
const place = (i: number, t: number) => {
  let at = crowdAt(i, t);
  let size: number[] = Array(3).fill(seat[i].side);
  let ink = models[i].recent ? EMBER : mix(DARK, EMBER, 0.5);
  let [filled, stem, rim, form, lay, zoom] = [1, 0, 1, DOT_FORM, 0, 1];
  let going = 0;
  for (const move of MOVES) {
    const raw = own(move, i, t);
    if (raw <= 0) break;
    const x = move.ease(raw);
    const share = clamp(x);
    const { to } = move;
    const swing = Math.sin(clamp(x) * Math.PI) * move.wild;
    at = at.map(
      (from, d) =>
        lerp(from, to.at[i * 3 + d], x) +
        swing * (luck(i * 3 + d + 900) - (d === 1 ? 0.2 : 0.5)),
    ) as Ink;
    zoom = lerp(zoom, to.look.zoom, share);
    // Whatever it is at either end, it travels as a dot.
    const dot = Math.max(
      form === DOT_FORM ? size[0] : 0,
      to.form[i] === DOT_FORM ? to.size[i * 3] : 0,
      (wide ? 9 : 8) / zoom,
    );
    form = formOn(raw, form, to.form[i]);
    size = size.map((from, d) => lerp(from, to.size[i * 3 + d], share));
    const across = Math.min(dot, [...size].sort((p, q) => p - q)[1]);
    size = size.map((from) => lerp(from, across, clamp(form - 1)));
    ink = mix(ink, inkOf(to, i), share);
    filled = lerp(filled, to.filled[i], share);
    stem = lerp(stem, to.stem, move.to === chart ? 1 : clamp(raw * 2.5));
    rim = lerp(rim, to.rim, soft(part(raw, 0.86, 0.14)));
    lay = lerp(lay, to.lay[i], share);
    going = raw < 1 ? raw : 0;
  }
  return { at, size, ink, filled, stem, rim, form, lay, going };
};

/** The dearer price breaks into pieces as large as the cheaper one. */
const times = models[old].price! / models[now].price!;
const CHIPS = CUT.cheap + 0.32;
const CHIP = wide ? { step: 14, under: 69 } : { step: 19, under: 76 };
/** Where the pieces lie, from the middle out, one cell of 2 across. */
const NEST = hive(times, 1);
const NEST_TOP = Math.min(...NEST.map(({ u }) => u));

const scene: Scene = {
  panels: batch(BLOCK, n),
  walls: batch(LINE, n + 64),
  cells: batch(CELL, 6000),
  blocks: batch(BLOCK, n + 48),
  large: batch(BLOCK, n),
  threads: batch(LINE, n * 2 + 16),
  glows: batch(GLOW, n),
};
const add = (to: keyof Scene, values: number[]) => {
  const kit = scene[to]!;
  kit.data.set(values, kit.count * values.length);
  kit.count += 1;
};
const line = (
  to: "walls" | "threads",
  a: readonly number[],
  b: readonly number[],
  ink: Ink,
  alpha: number,
  width = 1,
  dash = 0,
) => {
  if (alpha > 0.01) add(to, [...a, ...b, ...ink, alpha, width, dash]);
};
/** The honeycomb of one scene: its rims come first, then its light, in a wave. */
const lay = (stand: Stand, seen: number, lit: number) => {
  if (seen <= 0) return;
  for (const { at, half, ink, fill, rim, late } of stand.cells) {
    const [rims, light] = [seen, lit].map((x) =>
      smooth(clamp((x * 1.6 - late * 0.6) / 0.6)),
    );
    // A bright front runs ahead of the light.
    const front = clamp(1 - Math.abs(lit * 1.3 - late) * 7) * clamp(lit * 9);
    const glow = front * (lit < 1 ? 1 : 0);
    add("cells", [
      ...at,
      half,
      ...mix(ink, EMBER, glow),
      fill * light + glow * 0.22 * rims,
      Math.min(1, rim * rims + glow * 0.4 * rims),
      stand.facing,
    ]);
  }
};
/** The way the reader flies runs between two honeycombs that reach the dark. */
const HALF = 92;
const TUNNEL = comb(LONG * 1.5, LONG * 1.5, HALF);
const tunnel = (t: number, alpha: number) => {
  if (alpha < 0.01) return;
  const gone = flown(t);
  const near = cellOf(sinY * gone, cosY * gone, HALF);
  const [x, z] = [sinY * gone - near.u, cosY * gone - near.v];
  const high = wide ? 430 : 640;
  for (const { u, v } of TUNNEL)
    for (const y of [-high, high]) {
      const far = Math.hypot(u, v) / (LONG * 0.75);
      const rim = 0.5 * alpha * clamp(1.15 - far);
      if (rim > 0.01)
        add("cells", [u + x, y, v + z, HALF, ...EMBER, 0, rim, 0]);
    }
};
/** The last block of tile `k` has come: from here on the tile is one piece. */
const shut = (k: number) => {
  const { at, long, late } = MOVES[MOVES.length - 1];
  return at + long + (late * ((k + 1) * 36)) / n;
};
const during = (t: number, from: number, to: number, fade = 0.35) =>
  Math.min(part(t, from, fade), 1 - part(t, to - fade, fade));

function build(t: number) {
  for (const kit of Object.values(scene)) kit.count = 0;
  const camera = cameraAt(t);
  const { project, zoom } = camera;
  const charted = during(t, CUT.line + 0.2, CUT.price + 0.2, 0.5);
  const floor = -chart.room.h / 2;
  const turn = turnOf(t);
  const flash = Math.sin(Math.PI * part(t, EMPTY, 0.7));
  const tiled = sign.tiles!.map((_, k) => t >= shut(k));

  tunnel(t, during(t, 0, CUT.line + 0.1, 0.6));
  lay(
    chart,
    part(t, CUT.line - 0.1, 1) * (1 - part(t, CUT.price - 0.4, 0.5)),
    part(t, CUT.rise, 1.5),
  );
  lay(
    shop,
    part(t, CUT.price + 0.15, 0.9) * (1 - part(t, CUT.source - 0.45, 0.35)),
    part(t, CUT.price + 0.35, 0.9),
  );
  lay(said, during(t, CUT.source + 0.05, CUT.gaps - 0.05, 0.7), 0);

  for (let i = 0; i < n; i += 1) {
    const b = place(i, t);
    const { at, size } = b;
    let { ink } = b;
    if (size[0] < 0.2 || size[1] < 0.2) continue;
    // The marks of a finished tile are the tile.
    const k = Math.floor(Math.max(0, i - 3) / 36);
    if (tiled[k]) continue;
    if (b.filled < 0.5 && flash > 0) ink = mix(ink, HOT, flash);
    // While two are spoken of, the others step back.
    if (i !== now && i !== old)
      ink = mix(ink, DARK, 0.72 * during(t, CUT.pair, CUT.gaps - 0.1, 0.5));
    if (i === old)
      ink = mix(
        ink,
        DARK,
        0.92 * during(t, CUT.source - 0.2, CUT.gaps - 0.1, 0.4),
      );
    const lit =
      i === now && t > THREAD
        ? soft(part(t, CUT.cheap - 0.05, 0.12)) *
          (1 - soft(part(t, CUT.cheap + 0.1, 0.9)))
        : 0;
    if (lit) ink = mix(ink, HOT, lit * 0.7);
    const spin = i === now && t > CUT.source ? turn : 0;
    const p = project(...at);
    if (p.near < 0) continue;
    add(size[0] * zoom * p.near > 70 ? "large" : "blocks", [
      ...at,
      ...size,
      ...ink,
      b.filled,
      b.rim - 1,
      spin,
      b.form,
      b.lay,
    ]);
    const foot = at[1] - size[1] / 2;
    const long = foot - floor;
    const standing = b.stem > 0.02 && long > 1;
    const strong = models[i].recent ? 0.46 : 0.25;
    if (standing)
      line(
        "threads",
        [at[0], floor, at[2]],
        [at[0], foot, at[2]],
        ink,
        strong * b.stem,
        models[i].recent ? 1.5 : 1,
      );
    // The floor is polished: it gives back what stands on it, for a little.
    if (charted > 0.02 && at[1] > floor) {
      const deep = chart.room.h * 0.3;
      if (standing)
        line(
          "walls",
          [at[0], floor, at[2]],
          [at[0], floor - Math.min(long, deep) * 0.7, at[2]],
          ink,
          0.1 * strong * charted,
          1.3,
        );
      const left = 1 - long / deep;
      if (left > 0)
        add("panels", [
          at[0],
          2 * floor - at[1],
          at[2],
          ...size,
          ...mix(DARK, ink, 0.2 * charted * left),
          1,
          0,
          0,
          DOT_FORM,
          0,
        ]);
    }
    const shine = models[i].recent ? 0.13 : 0;
    const glow = shine * (1 - part(t, CUT.source - 0.4, 0.5)) + lit * 0.9;
    if (glow > 0.01)
      add("glows", [...at, size[0] * (1.9 + lit * 2), ...ink, glow]);
    if (b.going > 0.03 && b.going < 0.97 && t > CUT.line) {
      const tail = place(i, t - 0.035).at;
      line("threads", at, tail, ink, models[i].recent ? 0.4 : 0.14, 1.4);
    }
  }
  // What one costs in pieces of the other: a hive of thirty beside one cell.
  const rest = 1 - part(t, CUT.source - 0.3, 0.25);
  if (t > CHIPS && rest > 0) {
    const under = project(...place(now, t).at).y + CHIP.under;
    for (const i of pair) {
      const from = place(i, t).at;
      const p = project(...from);
      const all = i === old ? times : 1;
      for (let k = 0; k < all; k += 1) {
        const x = inOut(part(t, CHIPS + k * 0.022, 0.42));
        if (x <= 0) continue;
        // Both begin at one height, right under the names.
        const { u, v } = all > 1 ? NEST[k] : { u: NEST_TOP, v: 0 };
        const to = {
          x: (v * CHIP.step) / 2,
          y: under - p.y + ((u - NEST_TOP + 1) * CHIP.step) / 2,
        };
        const side = (CHIP.step * 0.9 * Math.min(1, x * 3) * rest) / zoom;
        // From this side the depth runs to the left.
        const at = [
          from[0] + 2,
          from[1] - (to.y * x) / zoom,
          from[2] - (to.x * x) / zoom,
        ];
        add("blocks", [
          ...at,
          side,
          side * 0.3,
          side,
          ...inkOf(shop, i),
          1,
          -1,
          0,
          COLUMN_FORM,
          1,
        ]);
      }
    }
  }
  sign.tiles!.forEach(({ at, side, ink }, k) => {
    if (!tiled[k]) return;
    // Each one locks with a beat of its own.
    const beat = 1 - out(part(t, shut(k), 0.5));
    const big = side * (1 + 0.07 * beat);
    add("blocks", [...at, big, big, big, ...ink, 1, -1, 0, TILE_FORM, 0]);
    if (beat > 0.02) add("glows", [...at, side * 1.5, ...ink, beat * 0.55]);
  });

  /* The floor and the wall of the two charts. */
  const { room } = chart;
  const [L, R, B, T, K, F] = [
    -room.w / 2,
    room.w / 2,
    -room.h / 2,
    room.h / 2,
    -room.d / 2,
    room.d / 2,
  ];
  for (const share of [0, 0.5, 1]) {
    const y = lerp(B, T, share);
    line("walls", [L, y, K], [L, y, F], RULE, charted * (share ? 0.3 : 0.7));
    line("walls", [L, y, K], [R, y, K], RULE, charted * (share ? 0.3 : 0.7));
  }
  line("walls", [L, B, F], [R, B, F], RULE, charted * 0.7);
  line("walls", [R, B, F], [R, B, K], RULE, charted * 0.7);
  line("walls", [L + SEAM * room.w, B, F], [R, B, F], EMBER, charted, 2.4);
  const lead = leading(t);
  if (lead > 0) {
    for (const { top, p, lift } of flags(t, project)) {
      const up = p.y - project(top[0], top[1] + 10, top[2]).y;
      line(
        "threads",
        top,
        [top[0], top[1] + ((lift - 13) / up) * 10, top[2]],
        HOT,
        0.6 * lead,
        1.2,
      );
    }
  }
  // The axis of prices leaves with its two words, "cheap" and "expensive".
  const priced = during(t, CUT.price + 0.35, CUT.pair + 0.25, 0.3);
  const shelf = shop.room;
  line(
    "walls",
    [-shelf.w / 2, -shelf.h / 2, shelf.d / 2],
    [-shelf.w / 2, -shelf.h / 2, -shelf.d / 2],
    RULE,
    priced * 0.8,
    1.4,
  );
  // The two that score the same, joined.
  const join =
    out(part(t, THREAD, 0.7)) * (1 - part(t, CUT.source - 0.35, 0.3));
  if (join > 0) {
    const [a, b] = [place(now, t).at, place(old, t).at];
    const gap = shop.size[now * 3] * 0.9;
    const [from, to] = [a[2] - gap, b[2] + gap];
    line(
      "threads",
      [a[0], a[1], from],
      [a[0], a[1], lerp(from, to, join)],
      HOT,
      0.85,
      2.2,
      5,
    );
  }
}

/* ---- Words that stand in the picture ---- */
/** The best three fly their names on poles, the leftmost highest. */
const best = leaders(0, 3);
const leading = (t: number) =>
  during(t, CUT.rise + 1.45, CUT.price - 0.15, 0.3);
const flags = (t: number, project: ReturnType<typeof cameraAt>["project"]) =>
  best
    .map((i) => {
      const { at, size } = place(i, t);
      const top: Ink = [at[0], at[1] + size[1] / 2, at[2]];
      return { i, top, p: project(...top) };
    })
    .sort((a, b) => a.p.x - b.p.x)
    // The others start at their pole, so that no pole crosses a name.
    .map((flag, k, all) => ({
      ...flag,
      lift: 42 + (all.length - 1 - k) * 27,
      shift: k ? 0 : -0.5,
    }));
const tags = new Map<string, HTMLSpanElement>();
let used = new Set<string>();
function tag(
  key: string,
  text: string,
  p: { x: number; y: number },
  {
    alpha = 1,
    tone = "tick",
    scale = 1,
    shift = -0.5,
  }: { alpha?: number; tone?: string; scale?: number; shift?: number } = {},
) {
  if (alpha < 0.01) return;
  let span = tags.get(key);
  if (!span) {
    span = document.createElement("span");
    span.dataset.tone = tone;
    span.textContent = text;
    tags.set(key, span);
    el("#tags").append(span);
  }
  used.add(key);
  span.hidden = false;
  span.style.opacity = alpha.toFixed(3);
  span.style.transformOrigin = `${-shift * 100}% 50%`;
  span.style.transform = `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) translate(${shift * 100}%, -50%) scale(${scale.toFixed(4)})`;
}

const heads: {
  node: HTMLElement;
  from: number;
  to: number;
  words: HTMLElement[];
}[] = [];
const head = (
  from: number,
  to: number,
  y: number,
  x: number | null,
  size: number,
  ...rows: string[]
) => {
  const node = document.createElement("div");
  node.className = x === null ? "head middle" : "head";
  node.style.top = `${y}px`;
  if (x !== null) node.style.left = `${x}px`;
  node.style.fontSize = `${size}px`;
  node.innerHTML = rows
    .map((text) => {
      const hot = text.startsWith("*");
      return `<div${hot ? ' class="hot"' : ""}>${text
        .replace("*", "")
        .split(" ")
        .map((word) => `<b>${word}</b>`)
        .join(" ")}</div>`;
    })
    .join("");
  el("#heads").append(node);
  heads.push({ node, from, to, words: [...node.querySelectorAll("b")] });
};
const WHICH = 3.15;
if (wide) {
  head(0.25, WHICH - 0.05, 232, null, 66, "Hundreds of AI models.");
  head(WHICH, CUT.line - 0.1, 188, null, 82, "Which one", "*should I use?");
  head(
    CUT.rise - 0.05,
    CUT.price - 0.15,
    40,
    52,
    50,
    "Higher dot,",
    "*better at maths.",
  );
  head(CUT.pair + 0.1, CUT.cheap - 0.2, 420, null, 54, "Same score.");
  head(
    CUT.cheap + 0.35,
    CUT.source - 0.25,
    420,
    null,
    54,
    `*${times} times the price.`,
  );
  head(CUT.source + 0.45, CUT.gaps - 0.4, 44, null, 62, "Says who?");
  head(CUT.gaps + 0.35, CUT.gaps + 1.5, 44, null, 58, "Nobody tested it?");
  head(CUT.gaps + 1.5, CUT.mark - 0.6, 44, null, 58, "*We leave it empty.");
} else {
  head(0.25, WHICH - 0.05, 408, null, 68, "Hundreds of", "AI models.");
  head(WHICH, CUT.line - 0.1, 400, null, 66, "Which one", "*should I use?");
  head(
    CUT.rise - 0.05,
    CUT.price - 0.15,
    118,
    40,
    50,
    "Higher dot,",
    "*better at maths.",
  );
  head(CUT.pair + 0.1, CUT.cheap - 0.2, 618, null, 60, "Same score.");
  head(
    CUT.cheap + 0.35,
    CUT.source - 0.25,
    618,
    null,
    60,
    `*${times} times`,
    "*the price.",
  );
  head(CUT.source + 0.45, CUT.gaps - 0.4, 142, null, 76, "Says who?");
  head(CUT.gaps + 0.35, CUT.mark - 0.6, 128, null, 47, "Nobody tested it?");
  head(CUT.gaps + 1.4, CUT.mark - 0.6, 184, null, 47, "*We leave it empty.");
}

function write(t: number, project: ReturnType<typeof cameraAt>["project"]) {
  used = new Set();
  // The crowd says its names as it goes by.
  const crowd = 1 - part(t, CUT.line - 0.5, 0.35);
  if (crowd > 0) {
    const quiet = { x: wide ? 440 : 262, y: wide ? 118 : 108 };
    const boxes: number[][] = [];
    for (const i of known) {
      const at = place(i, t).at;
      const p = project(...at);
      if (p.near < 0.24 || p.near > 3.2) continue;
      const scale = clamp(0.8 + p.near * 0.5, 1, 2.1);
      const y = p.y + seat[i].side * p.near * 0.8 + 12 * scale;
      const half = (models[i].name.length * 10 * scale) / 2;
      const b = [p.x - half, y - 12 * scale, p.x + half, y + 12 * scale];
      const calm =
        Math.abs(p.x - W / 2) < quiet.x + half && Math.abs(y - H / 2) < quiet.y;
      if (calm || b[0] < 6 || b[2] > W - 6 || b[1] < 6 || b[3] > H - 6)
        continue;
      if (
        boxes.some(
          (o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1],
        )
      )
        continue;
      boxes.push(b);
      const edge = Math.min(b[0], W - b[2], b[1], H - b[3]) / 40;
      const clear = Math.min(
        1,
        edge,
        (Math.abs(y - H / 2) - quiet.y) / 24,
        Math.abs(p.x - W / 2) - quiet.x - half > 0 ? 1 : 9,
      );
      tag(
        `crowd:${i}`,
        models[i].name,
        { x: p.x, y },
        {
          tone: "name",
          scale,
          alpha:
            crowd *
            clamp(clear) *
            clamp((p.near - 0.24) / 0.16) *
            clamp((3.2 - p.near) / 0.6) *
            clamp(t * 6),
        },
      );
    }
  }

  // How high is how good, and who is highest.
  const { room } = chart;
  const [L, B, F] = [-room.w / 2, -room.h / 2, room.d / 2];
  const seen = during(t, CUT.line + 0.75, CUT.price - 0.15, 0.3);
  for (const share of [0, 0.5, 1]) {
    const p = project(L, lerp(B, -B, share), F);
    tag(
      `share:${share}`,
      `${share * 100}%`,
      { x: p.x - 10, y: p.y },
      { shift: -1, alpha: seen },
    );
  }
  const months = project(L + ((SEAM + 1) / 2) * room.w, B, F);
  tag(
    "new",
    "Last 3 months",
    { x: months.x, y: months.y + 22 },
    { tone: "name", alpha: seen },
  );
  const first = project(L, B, F);
  tag("old", "2023", { x: first.x + 34, y: first.y + 24 }, { alpha: seen });
  const lead = leading(t);
  if (lead > 0)
    for (const { i, p, lift, shift } of flags(t, project))
      tag(
        `lead:${i}`,
        `${models[i].name} ${percent(models[i].scores[0]!)}`,
        { x: p.x - (shift ? 0 : 5), y: p.y - lift },
        { tone: "name", shift, alpha: lead },
      );

  // The same score, and two prices.
  const shelf = during(t, CUT.price + 0.55, CUT.pair + 0.25, 0.3);
  for (const [text, side] of [
    ["cheap", 1],
    ["expensive", -1],
  ] as const) {
    const p = project(
      -shop.room.w / 2,
      -shop.room.h / 2,
      (side * shop.room.d) / 2,
    );
    tag(
      text,
      text,
      { x: p.x, y: p.y + 24 },
      { tone: "name", shift: side > 0 ? 0 : -1, alpha: shelf },
    );
  }
  const sold = during(t, CUT.pair + 0.1, CUT.source - 0.25, 0.3);
  if (sold > 0) {
    const side = shop.size[now * 3];
    const spots = pair.map((i) => project(...place(i, t).at));
    const { zoom } = cameraAt(t);
    pair.forEach((i, k) => {
      const p = spots[k];
      tag(
        `pair:${i}`,
        models[i].name,
        { x: p.x, y: p.y + side * zoom * 0.5 + 24 },
        { tone: "name", scale: wide ? 1.15 : 1.1, alpha: sold },
      );
      const from = i === old ? CUT.dear : CUT.cheap;
      const hit = part(t, from - 0.1, 0.55);
      tag(
        `cost:${i}`,
        dollars(models[i].price!),
        { x: p.x, y: p.y - side * zoom * 0.5 - (wide ? 62 : 58) },
        {
          tone: "usd",
          alpha: Math.min(sold, part(t, from - 0.1, 0.1)),
          scale: lerp(1.55, 1, spring(hit)),
        },
      );
    });
    const p = { x: (spots[0].x + spots[1].x) / 2, y: spots[0].y - 20 };
    tag("same", `both ${percent(models[now].scores[0]!)}`, p, {
      tone: "name",
      scale: 1.15,
      alpha: Math.min(sold, part(t, THREAD + 0.4, 0.3)),
    });
    tag(
      "unit",
      "Price for a million tokens (pieces of words) written",
      { x: W / 2, y: wide ? 512 : 800 },
      {
        scale: wide ? 0.95 : 0.9,
        alpha: Math.min(sold, part(t, CUT.dear - 1.2, 0.4)),
      },
    );
  }
  const mine = during(t, CUT.source + 0.5, CUT.gaps - 0.4, 0.3);
  tag(
    "whose",
    `${models[now].name}, ${tests[0].label.toLowerCase()}`,
    { x: W / 2, y: wide ? 506 : 792 },
    { tone: "name", scale: wide ? 1.1 : 1.3, alpha: mine },
  );

  for (const [key, span] of tags) if (!used.has(key)) span.hidden = true;

  /* The two faces of the cell that turns. */
  const on = t > CUT.source + 0.5 && t < CUT.gaps - 0.42;
  el("#faces").hidden = !on;
  if (on) {
    const turn = turnOf(t);
    const p = project(...place(now, t).at);
    const print = soft(part(t, CUT.source + 0.5, 0.25));
    // Half as far from the middle of the cell as it is thick.
    const lean = (0.3 / 2) * 2 * Math.sin(turn);
    const put = (node: HTMLElement, x: number, flat: number) => {
      node.hidden = flat < 0.02;
      node.style.opacity = print.toFixed(3);
      node.style.transform = `translate(${(p.x - FACE / 2 + (x * FACE) / 2).toFixed(2)}px, ${(p.y - FACE / 2).toFixed(2)}px) scaleX(${flat.toFixed(4)})`;
    };
    put(el("#number"), lean, Math.cos(turn));
    put(el("#origin"), -lean, -Math.cos(turn));
  }

  /* The big words come one by one and leave together. */
  for (const { node, from, to, words } of heads) {
    node.hidden = t < from || t > to;
    if (node.hidden) continue;
    const gone = part(t, to - 0.2, 0.2);
    node.style.opacity = (1 - gone).toFixed(3);
    words.forEach((word, i) => {
      const x = part(t, from + i * 0.07, 0.5);
      word.style.opacity = clamp(x * 3).toFixed(3);
      word.style.transform = `translateY(${((1 - out(x)) * 0.42).toFixed(4)}em)`;
    });
  }
  el("#scrim").style.opacity = (crowd * part(t, 0.1, 0.5)).toFixed(3);

  const end = el("#end");
  end.hidden = t < CUT.mark + 0.4;
  [...end.children].forEach((node, i) => {
    const x = part(
      t,
      [CUT.mark + 0.7, CUT.mark + 1.75, CUT.last + 0.1][i],
      0.7,
    );
    (node as HTMLElement).style.opacity = clamp(x * 2.2).toFixed(3);
    (node as HTMLElement).style.transform =
      `translateY(${((1 - out(x)) * 22).toFixed(2)}px)`;
  });
}

/* ---- The picture: the shutter stays open for half a frame ---- */
const RATIO = devicePixelRatio;
const lens = document.createElement("canvas");
const painter = createPainter(lens)!;
painter.resize(W, H, RATIO);
const picture = el<HTMLCanvasElement>("#picture");
[picture.width, picture.height] = [W * RATIO, H * RATIO];
const film2d = picture.getContext("2d")!;
const haze = document.createElement("canvas");
[haze.width, haze.height] = [Math.round(W / 2), Math.round(H / 2)];
const haze2d = haze.getContext("2d")!;
const SHUTTER = 0.6 / FPS;

/** How far the fastest thing goes while the shutter is open, in px. */
function speed(t: number) {
  const [a, b] = [cameraAt(t), cameraAt(t + SHUTTER)];
  let most = 0;
  for (let i = 0; i < n; i += 5) {
    const [p, q] = [
      a.project(...place(i, t).at),
      b.project(...place(i, t + SHUTTER).at),
    ];
    if (
      p.near < 0 ||
      q.near < 0 ||
      p.x < -200 ||
      p.x > W + 200 ||
      p.y < -200 ||
      p.y > H + 200
    )
      continue;
    most = Math.max(most, Math.hypot(p.x - q.x, p.y - q.y));
  }
  return most;
}

function seek(t: number) {
  const steps = clamp(Math.ceil(speed(t) / 1.6), 1, 10);
  for (let k = 0; k < steps; k += 1) {
    const at = t + (k / steps) * SHUTTER;
    build(at);
    painter.draw(scene, cameraAt(at));
    film2d.globalAlpha = 1 / (k + 1);
    film2d.drawImage(lens, 0, 0);
  }
  film2d.globalAlpha = 1;
  // Bright things light the air around them; the mark itself stays pure.
  const air =
    0.8 *
    (1 - part(t, CUT.mark + 0.9, 0.8)) *
    (1 - 0.7 * during(t, CUT.source, CUT.gaps, 0.5));
  if (air > 0.01) {
    haze2d.globalCompositeOperation = "copy";
    haze2d.filter = "none";
    haze2d.drawImage(picture, 0, 0, haze.width, haze.height);
    haze2d.globalCompositeOperation = "multiply";
    haze2d.drawImage(haze, 0, 0);
    haze2d.globalCompositeOperation = "copy";
    haze2d.filter = "blur(9px)";
    haze2d.drawImage(haze, 0, 0);
    // Only the dark takes the light, so the orange stays the company's own.
    film2d.globalCompositeOperation = "lighten";
    film2d.globalAlpha = air;
    film2d.drawImage(haze, 0, 0, picture.width, picture.height);
    film2d.globalCompositeOperation = "source-over";
    film2d.globalAlpha = 1;
  }
  write(t, cameraAt(t).project);
}

el("#number").textContent = `${models[now].scores[0]!.toFixed(1)}%`;
const [by] = tests; // Every test of the front page is one that Epoch AI ran.
el("#origin strong").textContent = "Epoch AI";
el("#origin span").textContent = by.name;
el("#origin em").textContent = `${new URL(by.url).hostname} ↗`;

const film = {
  fps: FPS,
  end: CUT.over,
  /** For the sound: when the camera flies, and when each tile locks. */
  whoosh: [
    CUT.line - 0.45,
    CUT.price - 0.35,
    CUT.source - 0.35,
    CUT.gaps - 0.5,
    CUT.mark - 0.75,
  ],
  /** Every dot that has a score arrives with a note as high as it stands. */
  notes: models.flatMap(({ scores: [score] }, i) =>
    score === null
      ? []
      : [
          [
            MOVES[1].at + byDate(i) * MOVES[1].late + MOVES[1].long * 0.55,
            score,
          ],
        ],
  ),
  /** The pile of the dearer one: when each of its pieces lands. */
  chips: Array.from({ length: times }, (_, k) => CHIPS + k * 0.022 + 0.3),
  empty: EMPTY,
  turn: TURN.at,
  locks: sign.tiles!.map((_, k) => shut(k)),
};
declare global {
  interface Window {
    film: typeof film;
    filmReady: Promise<unknown>;
    seek: typeof seek;
  }
}
window.film = film;
window.seek = seek;
window.filmReady = Promise.all(
  [
    "500 17px 'IBM Plex Mono'",
    "700 58px 'IBM Plex Mono'",
    "600 19px Inter",
  ].map((font) => document.fonts.load(font)),
).then(() => seek(0));
