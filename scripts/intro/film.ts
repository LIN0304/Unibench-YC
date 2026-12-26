/*
 * The intro film: 255 AI models, one light each, in one shot without a cut.
 * The reader flies through them; they come down on a black mirror and rise
 * into columns as tall as their score, slide to their price, and all but two
 * step back; the light of one shows who measured it, all of them fill a
 * honeycomb where the untested stay empty, and close up into the company
 * mark. The lights, their numbers and their places are the front page's own
 * (src/front/blocks.ts), so the film cannot say anything the site does not.
 * Every picture is a function of the time `seek` is given.
 *
 *   scripts/build-intro.mjs films it. To look at a moment by hand, run
 *   `npm run dev`, open /scripts/intro/index.html and call seek(16).
 */
import {
  EMBER,
  GLASS,
  HOT,
  PRICES,
  ROOM,
  RULE,
  SEAM,
  YEARS,
  along,
  clamp,
  dollars,
  fit,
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
} from "../../src/front/blocks";
import type { Box, Ink, Look, Plan, Stand } from "../../src/front/blocks";
import { pair as same, tests } from "../../src/front/data.json";
import { hive } from "../../src/space/comb";
import {
  BLOCK,
  COLUMN_FORM,
  DOT_FORM,
  GLOW,
  LINE,
  TILE_FORM,
  batch,
  createPainter,
  lookFrom,
} from "../../src/space/gl";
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
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-9 * x));
const inOut = (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2);
/** Something that happened at `from` and dies away. */
const fading = (t: number, from: number, long: number) =>
  t < from ? 0 : Math.exp((-3 * (t - from)) / long);
const during = (t: number, from: number, to: number, fade = 0.35) =>
  Math.min(part(t, from, fade), 1 - part(t, to - fade, fade));

/* ---- The places the lights stand in, in cells of the honeycomb ---- */
const box = (x: number, y: number, w: number, h: number): Box => ({
  x,
  y,
  w,
  h,
});
const views = wide
  ? [
      box(150, 176, 770, 320),
      box(30, 170, 900, 330),
      box(0, 0, W, H),
      box(210, 170, 730, 350),
      box(W / 2 - 165, 8, 330, 330),
    ]
  : [
      box(20, 370, 500, 440),
      box(0, 380, 540, 420),
      box(0, 0, W, H),
      box(0, 330, 540, 440),
      box(W / 2 - 180, 210, 360, 360),
    ];
const plan: Plan = { size: { w: W, h: H }, phone: !wide, views };
const chart = scores(0, plan);
const shop = price(plan, pair);
const city = gaps(plan);
const sign = mark(plan);

const put = (to: Float32Array, i: number, value: readonly number[]) =>
  to.set(value, i * 3);
const like = (stand: Stand): Stand => ({
  ...stand,
  at: stand.at.slice(),
  size: stand.size.slice(),
  ink: stand.ink.slice(),
  form: stand.form.slice(),
});
/** On the shelf of prices the newest still give light. */
const shelf = like(shop);
for (let i = 0; i < n; i += 1)
  if (!pair.includes(i))
    put(shelf.ink, i, [...chart.ink.subarray(i * 3, i * 3 + 3)]);
/** Lined up on the floor, before anyone says how high. */
const row = like(chart);
for (let i = 0; i < n; i += 1)
  if (row.size[i * 3]) {
    row.at[i * 3 + 1] = 0.15;
    row.size[i * 3 + 1] = 0.3;
  }

/** The two that score the same, side by side in front of all the others. */
const APART = wide ? 9.5 : 6.4;
const FRONT = ROOM.d / 2 + 9;
const HIGH = shop.size[now * 3 + 1];
const duel = like(shop);
duel.size.fill(0);
pair.forEach((i, k) => {
  put(duel.at, i, [k ? -APART : APART, HIGH / 2, FRONT]);
  put(duel.size, i, [2.2, HIGH, 2.2]);
});
duel.look = fit(
  { yaw: 0, pitch: 20, fov: 26 },
  {
    x: [-APART - 2.4, APART + 2.4],
    y: [0, HIGH],
    z: [FRONT - 2, FRONT + 2.6],
  },
  wide ? box(530, 184, 366, 300) : box(72, 450, 396, 300),
  plan.size,
);
duel.seams = 0.55;

/** One of them, close: this one number, and the others far behind it. */
const said = like(duel);
put(said.size, old, [0, 0, 0]);
for (let i = 0; i < n; i += 1)
  if (!pair.includes(i)) {
    const [x, , z] = shop.at.subarray(i * 3, i * 3 + 3);
    const side = models[i].recent ? 1.3 : 0.8;
    // Too far off to read, they are only lights over the floor.
    put(said.at, i, [
      x * 1.7 + (luck(i) - 0.5) * 30,
      0.8 + luck(i + 60) * 5,
      z * 1.6 - 14 - luck(i + 90) * 34,
    ]);
    put(said.size, i, [side, side, side]);
    put(said.ink, i, [...chart.ink.subarray(i * 3, i * 3 + 3)]);
    said.form[i] = DOT_FORM;
  }
said.look = fit(
  { yaw: -18, pitch: 13, fov: 30 },
  {
    x: [-APART - 3, -APART + 3],
    y: [HIGH - 4.6, HIGH],
    z: [FRONT - 0.5, FRONT + 0.5],
  },
  wide ? box(350, 366, 260, 200) : box(110, 610, 320, 330),
  plan.size,
);
said.focus = { reach: 34, blur: 1 };
said.haze = 0.75;
said.seams = 0.7;

/* ---- The crowd: lights over the mirror, and the reader flies through ---- */
const YAW = -26;
/** Px to a cell, and how far the eye is from what it looks at. */
const NEAR = 11;
const FOV = 58;
const FAR = H / Math.tan((FOV * Math.PI) / 360) / 2 / NEAR;
const LONG = 175;
const EYE_HIGH = wide ? 21 : 34;
/** Those who lead a test have a name in the crowd, and a seat near the way. */
const known = [
  ...new Set([0, 1, 2, 3].flatMap((test) => leaders(test, wide ? 9 : 7))),
];
const seat = models.map((model, i) => {
  const k = known.indexOf(i);
  const turn = k < 0 ? luck(i + 40) * Math.PI * 2 : k * 2.4 + 0.5;
  const away = k < 0 ? 20 + luck(i + 400) ** 0.7 * 70 : 27 + (k % 3) * 5;
  // On the wide screen the names pass above and below the question.
  const [x, y] =
    k >= 0 && wide
      ? [(((k * 0.618) % 1) - 0.5) * 112, (k % 2 ? 1 : -1) * (18 + (k % 3) * 3)]
      : [
          Math.cos(turn) * away * (wide ? 1.2 : 0.62),
          Math.sin(turn) * away * (wide ? 0.66 : 1.2),
        ];
  return {
    x,
    y: Math.max(1.4 + luck(i + 77) * 3, EYE_HIGH + y),
    z: k < 0 ? luck(i + 800) * LONG : ((k + 0.5) / known.length) * LONG,
    side: k >= 0 ? 2.4 : model.recent ? 2 : 1.35,
  };
});
/** How far the reader has flown: fast at first, then only drifting. */
const flown = (t: number) =>
  (190 * t + 1750 * (1 - Math.exp(-2.1 * Math.max(-0.1, t)))) / NEAR;
/** The flight ends where the lights come down. */
const LANDS = CUT.line + 1.2;
const left = (t: number) => flown(LANDS) - flown(Math.min(t, LANDS));
const [cosY, sinY] = [
  Math.cos((YAW * Math.PI) / 180),
  Math.sin((YAW * Math.PI) / 180),
];
/** From across, up and along the way to the room's own three. */
const onWay = (x: number, y: number, along_: number): Ink => [
  cosY * x - sinY * along_,
  y,
  -sinY * x - cosY * along_,
];
const crowdAt = (i: number, t: number): Ink => {
  const { x, y, z } = seat[i];
  const eye = -left(t) - FAR;
  // One the reader has passed comes round again at the far end.
  return onWay(x, y, eye + ((((z - eye) % LONG) + LONG) % LONG));
};

/* ---- Who moves when ---- */
interface Move {
  to: Stand;
  at: number;
  /** One light's way, and how long after the first the last one leaves. */
  long: number;
  late: number;
  order: (i: number) => number;
  /** Over the floor as a spark, this high; 0 slides on the floor. */
  high: number;
  ease: (x: number) => number;
}
const byDate = (i: number) => i / n;
const MOVES: Move[] = [
  {
    to: row,
    at: CUT.line - 0.35,
    long: 1.05,
    late: 0.5,
    order: luck,
    high: 3,
    ease: inOut,
  },
  {
    to: chart,
    at: CUT.rise - 0.1,
    long: 1.15,
    late: 1.05,
    order: byDate,
    high: 0,
    ease: outExpo,
  },
  {
    to: shelf,
    at: CUT.price - 0.35,
    long: 1.05,
    late: 0.35,
    order: luck,
    high: 0,
    ease: inOut,
  },
  {
    to: duel,
    at: CUT.pair - 0.2,
    long: 1.1,
    late: 0.3,
    order: (i) => (pair.includes(i) ? 0 : luck(i)),
    high: 0,
    ease: inOut,
  },
  {
    to: said,
    at: CUT.source - 0.35,
    long: 1.1,
    late: 0.5,
    order: (i) => (i === now ? 0 : luck(i)),
    high: 0,
    ease: inOut,
  },
  {
    to: city,
    at: CUT.gaps - 0.5,
    long: 1.2,
    late: 0.55,
    order: (i) => (i === now ? 0.4 : luck(i)),
    high: 11,
    ease: inOut,
  },
  {
    to: sign,
    at: CUT.mark - 0.75,
    long: 1.05,
    late: 0.62,
    order: (i) => Math.max(0, i - 3) / n,
    high: 7,
    ease: inOut,
  },
];
const own = ({ at, long, late, order }: Move, i: number, t: number) =>
  part(t, at + order(i) * late, long);

/* ---- The camera: one way through, and never still ---- */
interface Shot extends Look {
  reach: number;
  haze: number;
  gloss: number;
  seams: number;
  sharp: number;
  blur: number;
}
const shot = (stand: Stand, look: Look = stand.look, haze = stand.haze) => ({
  ...look,
  reach: ROOM.w * 0.62,
  haze,
  gloss: stand.gloss,
  seams: stand.seams,
  sharp: stand.focus.reach,
  blur: stand.focus.blur,
});
/** The same room from another side, still filling its place, or closer. */
const from = (stand: Stand, yaw: number, pitch = 0, closer = 1): Look => {
  const { look } = stand;
  return {
    ...look,
    yaw: look.yaw + yaw,
    pitch: look.pitch + pitch,
    zoom: look.zoom * closer,
  };
};
const TURN = { at: CUT.turn, long: 1.5 };
const SHOTS: { at: number; long: number; to: Shot }[] = [
  {
    at: CUT.line - 0.45,
    long: 1.9,
    to: shot(chart, from(chart, -34, 9, 0.94)),
  },
  { at: CUT.rise - 0.3, long: 4, to: shot(chart, from(chart, 4, 0, 1.02)) },
  {
    at: CUT.price - 0.35,
    long: 1.5,
    to: shot(shop, from(shop, -4, 0, wide ? 1.14 : 1)),
  },
  { at: CUT.pair - 0.25, long: 1.5, to: shot(duel) },
  { at: CUT.pair + 1, long: 7.4, to: shot(duel, from(duel, -4, 5, 1.05)) },
  { at: CUT.source - 0.35, long: 1.3, to: shot(said) },
  { at: TURN.at, long: TURN.long, to: shot(said, from(said, 44, 3)) },
  { at: CUT.gaps - 0.5, long: 1.7, to: shot(city, from(city, -20, 7, 1)) },
  {
    at: CUT.gaps + 0.7,
    long: 4.4,
    to: shot(city, from(city, 12, -1, wide ? 1.16 : 1.06)),
  },
  { at: CUT.mark - 0.75, long: 1.7, to: shot(sign) },
];
const START: Omit<Shot, "aim"> = {
  yaw: YAW,
  pitch: 3,
  fov: FOV,
  zoom: NEAR,
  centre: { x: W / 2, y: H / 2 },
  reach: 170,
  haze: 0.95,
  gloss: 1,
  seams: 0.3,
  sharp: 110,
  blur: 0.9,
};
/** Where a ring of light starts on the floor, and when. */
const WAVES = [
  { x: 0, z: 0, at: CUT.line + 0.75 },
  { x: along(1), z: 0, at: CUT.rise },
  { x: APART, z: FRONT, at: CUT.dear },
  { x: -APART, z: FRONT, at: CUT.cheap },
  { x: 0, z: 0, at: CUT.gaps + 0.8 },
];
function cameraAt(t: number) {
  const start: Shot = { ...START, aim: onWay(0, EYE_HIGH, -left(t)) };
  const s = SHOTS.reduce((a, { at, long, to }) => {
    const x = (long > 3 ? smooth : inOut)(part(t, at, long));
    if (x <= 0) return a;
    const m = (p: number, q: number) => lerp(p, q, x);
    return {
      yaw: m(a.yaw, to.yaw),
      pitch: m(a.pitch, to.pitch),
      fov: m(a.fov, to.fov),
      zoom: Math.exp(m(Math.log(a.zoom), Math.log(to.zoom))),
      centre: { x: m(a.centre.x, to.centre.x), y: m(a.centre.y, to.centre.y) },
      aim: a.aim.map((p, d) => m(p, to.aim[d])) as Ink,
      reach: m(a.reach, to.reach),
      haze: m(a.haze, to.haze),
      gloss: m(a.gloss, to.gloss),
      seams: m(a.seams, to.seams),
      sharp: m(a.sharp, to.sharp),
      blur: m(a.blur, to.blur),
    };
  }, start);
  // A breath in the crowd: the reader leans into the turns.
  const free = 1 - smooth(part(t, CUT.line - 0.6, 1));
  const camera = lookFrom(
    s.yaw + Math.sin(t * 0.6) * 1.6 * free,
    s.pitch,
    s.fov,
    s.zoom,
    plan.size,
    {
      x: s.centre.x + Math.sin(t * 0.9) * 16 * free,
      y: s.centre.y + Math.cos(t * 0.7) * 11 * free,
    },
    s.reach,
    s.haze,
    s.aim,
  );
  const more: Partial<Camera> = {
    seconds: t,
    focus: {
      at: lerp(camera.far, FAR * 1.7, free),
      reach: s.sharp,
      blur: s.blur,
    },
    edge: 0.9 * (1 - smooth(part(t, CUT.mark, 1))),
    // The mark itself wears no glow.
    glow:
      (1 - smooth(part(t, shut(6), 0.9))) *
      (1 +
        0.5 * fading(t, CUT.dear, 0.7) +
        0.5 * fading(t, CUT.cheap, 0.7) +
        0.35 * fading(t, shut(6), 0.8)),
    floor: {
      y: 0,
      half: 0.5,
      // The mark stands alone in the end, over nothing but the dark.
      power:
        (0.55 + 0.45 * smooth(part(t, CUT.line - 0.2, 1.4))) *
        (1 - smooth(part(t, CUT.mark - 0.25, 0.85))),
      gloss: s.gloss,
      seams: s.seams,
      spread: 13,
      waves: WAVES.filter(({ at }) => t > at && t < at + 3)
        .slice(-3)
        .map(({ x, z, at }) => ({ x, z, age: t - at })),
    },
  };
  return { ...camera, ...more, zoom: s.zoom };
}

/* ---- The lights, at one instant ---- */
const [EMPTY, THREAD] = [CUT.gaps + 1.65, CUT.pair + 1];
const SPARK = 0.5;
const place = (i: number, t: number) => {
  const k = i * 3;
  let at = crowdAt(i, t);
  let size = Array<number>(3).fill(seat[i].side);
  let ink = models[i].recent ? EMBER : GLASS;
  let [filled, form, spark] = [1, DOT_FORM as number, 0];
  for (const move of MOVES) {
    const raw = own(move, i, t);
    if (raw <= 0) break;
    const x = move.ease(raw);
    const { to, high } = move;
    // One without a place here goes into the floor where it is.
    const has = to.size[k] > 0;
    const [here, sides] = [to.at, to.size].map((all, which) =>
      has
        ? [...all.subarray(k, k + 3)]
        : which
          ? [size[0], 0, size[2]]
          : [at[0], 0, at[2]],
    );
    // One that comes from nowhere rises where it is wanted.
    if (has && size[1] < 0.01) {
      at = [here[0], 0, here[2]];
      size = [sides[0], 0, sides[2]];
    }
    at = at.map((p, d) => lerp(p, here[d], x)) as Ink;
    size = size.map((p, d) => lerp(p, sides[d], x));
    ink = mix(ink, [...to.ink.subarray(k, k + 3)] as Ink, clamp(x));
    filled = lerp(filled, to.filled[i], clamp(x));
    spark = 0;
    if (high) {
      // On its way it is a point of light, on an arc of its own.
      spark = Math.min(
        smooth(part(raw, 0, 0.25)),
        1 - smooth(part(raw, 0.74, 0.26)),
      );
      at[1] += Math.sin(raw * Math.PI) * high * (0.25 + luck(i + 900));
      size = size.map((p) => lerp(p, SPARK, spark));
      ink = mix(ink, EMBER, spark * 0.8);
      filled = Math.max(filled, spark);
      if (raw < 0.5 && form !== DOT_FORM) form = lerp(form, DOT_FORM, spark);
      else form = lerp(to.form[i], DOT_FORM, raw < 0.74 ? 1 : spark);
    } else form = to.form[i];
  }
  return { at, size, ink, filled, form, spark };
};

/** The dearer price is as many cells of light as it is times the cheaper. */
const times = models[old].price! / models[now].price!;
const CHIPS = CUT.cheap + 0.32;
/** They lie round the foot of their column, from the middle out. */
const FOOT = 7;
const NEST = hive(times + FOOT, 0.5).slice(FOOT);

const scene: Scene = {
  panels: batch(BLOCK, 1),
  walls: batch(LINE, 16),
  blocks: batch(BLOCK, n + 48),
  large: batch(BLOCK, n),
  threads: batch(LINE, n * 2 + 16),
  glows: batch(GLOW, 16),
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
/** The last light of tile `k` has come: from here on the tile is one piece. */
const shut = (k: number) => {
  const { at, long, late } = MOVES[MOVES.length - 1];
  return at + long + (late * ((k + 1) * 36)) / n;
};
const BRIGHT: Ink = [1.35, 1.1, 0.9];

function build(t: number) {
  for (const kit of Object.values(scene)) kit.count = 0;
  const { project, zoom } = cameraAt(t);
  const flash = Math.sin(Math.PI * part(t, EMPTY, 0.9));
  const tiled = sign.tiles!.map((_, k) => t >= shut(k));

  for (let i = 0; i < n; i += 1) {
    const b = place(i, t);
    const { at, size } = b;
    let { ink } = b;
    if (size[0] < 0.02 || size[1] < 0.02) continue;
    // The lights of a finished tile are the tile.
    if (tiled[Math.floor(Math.max(0, i - 3) / 36)]) continue;
    // All the empty ones answer at once.
    if (b.filled < 0.5 && flash > 0) ink = mix(ink, HOT, flash);
    if (i === old || i === now)
      ink = mix(
        ink,
        HOT,
        0.5 * fading(t, i === old ? CUT.dear : CUT.cheap, 0.8),
      );
    const p = project(...at);
    if (p.near < 0) continue;
    if (b.spark > 0.02 && t > CUT.line) {
      // A streak is as long as it is quick, but never crosses the picture.
      const was = place(i, t - 0.04).at;
      const q = project(...was);
      const far = Math.hypot(q.x - p.x, q.y - p.y);
      const short = Math.min(1, 70 / Math.max(1, far));
      if (q.near > 0)
        line(
          "threads",
          at,
          at.map((c, d) => lerp(c, was[d], short)),
          EMBER,
          b.spark * 0.7,
          size[0] * zoom * 0.6,
          -1,
        );
    }
    add(size[0] * zoom * p.near > 40 ? "large" : "blocks", [
      ...at,
      ...size,
      ...ink,
      b.filled,
      0,
      0,
      b.form,
      0,
    ]);
  }

  // What one costs in cells of the other: thirty round one foot, one at the other.
  const rest = 1 - smooth(part(t, CUT.source - 0.45, 0.4));
  if (t > CHIPS && rest > 0)
    pair.forEach((i, side) => {
      const [x0, , z0] = place(i, t).at;
      for (let k = 0; k < (side ? 1 : times); k += 1) {
        const x = outExpo(part(t, CHIPS + k * 0.022, 0.6)) * rest;
        if (x <= 0) continue;
        const { u, v } = NEST[side ? 2 : k];
        const high = 0.7 * x;
        add("blocks", [
          x0 + u * 1.12,
          high / 2,
          z0 + v * 1.12,
          0.92 * x,
          high,
          0.92 * x,
          ...mix(HOT, EMBER, part(t, CHIPS + k * 0.022 + 0.1, 0.5)),
          1,
          0,
          0,
          COLUMN_FORM,
          0,
        ]);
      }
    });

  sign.tiles!.forEach(({ at, side, ink }, k) => {
    if (!tiled[k]) return;
    // Each one locks with a beat of its own.
    const beat = 1 - out(part(t, shut(k), 0.5));
    const big = side * (1 + 0.07 * beat);
    add("blocks", [...at, big, big, 0.9, ...ink, 1, -1, 0, TILE_FORM, 0]);
  });

  /* The front edge of the floor says what is measured along it. */
  const edge = ROOM.d / 2 + 1.4;
  const charted = during(t, CUT.line + 0.7, CUT.price, 0.4);
  line(
    "walls",
    [along(SEAM), 0.02, edge],
    [lerp(along(SEAM), ROOM.w / 2, smooth(charted)), 0.02, edge],
    EMBER,
    charted,
    2,
  );
  const priced = during(t, CUT.price + 0.35, CUT.pair + 0.1, 0.3);
  line(
    "walls",
    [-ROOM.w / 2, 0.02, edge],
    [ROOM.w / 2, 0.02, edge],
    RULE,
    priced * 0.9,
    1.4,
  );
  const lead = leading(t);
  if (lead > 0)
    for (const { top, p, lift } of flags(t, project)) {
      const up = p.y - project(top[0], top[1] + 1, top[2]).y;
      line(
        "threads",
        [top[0], top[1] + 0.3, top[2]],
        [top[0], top[1] + (lift - 25) / up, top[2]],
        HOT,
        0.6 * lead,
        1.2,
      );
    }
  // The two that score the same, joined at the height of their score.
  const join =
    out(part(t, THREAD, 0.8)) * (1 - part(t, CUT.source - 0.45, 0.25));
  if (join > 0) {
    const [a, b] = [place(now, t).at, place(old, t).at];
    line(
      "threads",
      [a[0] + 1, HIGH, a[2]],
      [lerp(a[0] + 1, b[0] - 1, join), HIGH, b[2]],
      BRIGHT,
      1,
      2,
    );
  }
}

/* ---- Words that stand in the picture ---- */
/** The best three fly their names over their columns. */
const best = leaders(0, 3);
const leading = (t: number) => during(t, CUT.rise + 1.5, CUT.price - 0.15, 0.3);
const flags = (t: number, project: ReturnType<typeof cameraAt>["project"]) =>
  best
    .map((i) => {
      const { at, size } = place(i, t);
      const top: Ink = [at[0], at[1] + size[1] / 2, at[2]];
      return { i, top, p: project(...top) };
    })
    .sort((a, b) => a.p.x - b.p.x)
    // The one in the middle flies highest, and the one before it keeps to the
    // left of its line, so that no two names touch.
    .map((flag, k, all) => {
      const half = models[flag.i].name.length * (wide ? 4 : 4.5);
      const most = k ? W - 14 - half : all[1].p.x - 12 - half;
      return {
        ...flag,
        lift: (wide ? 44 : 48) + (k === 1 ? (wide ? 66 : 76) : 0),
        left: Math.min(flag.p.x, most),
      };
    });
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
    over = "",
  }: {
    alpha?: number;
    tone?: string;
    scale?: number;
    shift?: number;
    /** A number that stands over the words, larger. */
    over?: string;
  } = {},
) {
  if (alpha < 0.01) return;
  let span = tags.get(key);
  if (!span) {
    span = document.createElement("span");
    span.dataset.tone = tone;
    span.textContent = text;
    if (over) {
      const big = document.createElement("b");
      big.textContent = over;
      span.prepend(big);
    }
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
  words: { node: HTMLElement; at: number }[];
  /** When a line steps back for the one after it. */
  dims: { node: HTMLElement; at: number }[];
}[] = [];
/** Each line comes at its own time; the one before it turns quiet. */
const head = (
  start: number,
  end: number,
  y: number,
  x: number | null,
  size: number,
  ...rows: (string | [number, string])[]
) => {
  const node = document.createElement("div");
  node.className = x === null ? "head middle" : "head";
  node.style.top = `${y}px`;
  if (x !== null) node.style.left = `${x}px`;
  node.style.fontSize = `${size}px`;
  const words: { node: HTMLElement; at: number }[] = [];
  const dims: { node: HTMLElement; at: number }[] = [];
  let count = 0;
  let began = start;
  rows.forEach((entry) => {
    const [at, text] = typeof entry === "string" ? [began, entry] : entry;
    if (at > began) {
      dims.push(
        ...[...node.children].map((row_) => ({
          node: row_ as HTMLElement,
          at,
        })),
      );
      [began, count] = [at, 0];
    }
    const row_ = document.createElement("div");
    text.split(" ").forEach((word) => {
      const b = document.createElement("b");
      b.textContent = word;
      row_.append(b, " ");
      words.push({ node: b, at: at + count * 0.07 });
      count += 1;
    });
    node.append(row_);
  });
  el("#heads").append(node);
  heads.push({ node, from: start, to: end, words, dims });
};
const WHICH = 3.15;
const TIMES = CUT.cheap + 0.35;
if (wide) {
  head(0.25, WHICH - 0.05, 226, null, 76, "Hundreds of AI models.");
  head(WHICH, CUT.line - 0.1, 178, null, 92, "Which one", "should I use?");
  head(
    CUT.rise - 0.05,
    CUT.price - 0.15,
    36,
    48,
    62,
    "Taller light,",
    "better at maths.",
  );
  head(CUT.price, CUT.pair + 0.1, 36, 48, 62, "Now the price.");
  head(
    CUT.pair + 0.2,
    CUT.source - 0.25,
    172,
    48,
    60,
    "Same score.",
    [TIMES, `${times} times`],
    [TIMES, "the price."],
  );
  head(CUT.source + 0.45, CUT.gaps - 0.4, 34, null, 44, "Says who?");
  head(CUT.gaps + 0.35, CUT.mark - 0.6, 36, 48, 62, "Nobody tested it?", [
    CUT.gaps + 1.5,
    "We leave it empty.",
  ]);
} else {
  head(0.25, WHICH - 0.05, 398, null, 78, "Hundreds of", "AI models.");
  head(WHICH, CUT.line - 0.1, 398, null, 76, "Which one", "should I use?");
  head(
    CUT.rise - 0.05,
    CUT.price - 0.15,
    104,
    36,
    64,
    "Taller light,",
    "better at maths.",
  );
  head(CUT.price, CUT.pair + 0.1, 92, 36, 70, "Now the price.");
  head(
    CUT.pair + 0.2,
    CUT.source - 0.25,
    92,
    36,
    70,
    "Same score.",
    [TIMES, `${times} times`],
    [TIMES, "the price."],
  );
  head(CUT.source + 0.45, CUT.gaps - 0.4, 130, null, 54, "Says who?");
  head(CUT.gaps + 0.35, CUT.mark - 0.6, 104, 36, 56, "Nobody tested it?", [
    CUT.gaps + 1.5,
    "We leave it empty.",
  ]);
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
      const y = p.y + (seat[i].side * NEAR * p.near) / 2 + 15 * scale;
      const half = (models[i].name.length * 8.6 * scale) / 2;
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

  // When they came, and who is highest.
  const edge = ROOM.d / 2 + 1.4;
  const seen = during(t, CUT.line + 0.95, CUT.price - 0.15, 0.3);
  const low = wide ? 17 : 19;
  for (const { text, at } of YEARS) {
    const p = project(along(at), 0, edge);
    const inside = clamp((p.x - 24) / 20);
    tag(
      `year:${text}`,
      text,
      { x: p.x, y: p.y + low },
      { alpha: seen * inside },
    );
  }
  const months = project(along(SEAM + (1 - SEAM) * 0.42), 0, edge);
  tag(
    "new",
    "Last 3 months",
    { x: months.x, y: months.y + low + 3 },
    { tone: "name", alpha: seen },
  );
  const lead = leading(t);
  if (lead > 0)
    for (const { i, p, lift, left: x } of flags(t, project))
      tag(
        `lead:${i}`,
        models[i].name,
        { x, y: p.y - lift },
        {
          tone: "name",
          alpha: lead,
          over: percent(models[i].scores[0]!),
        },
      );

  // From cheap to expensive.
  const scale = during(t, CUT.price + 0.5, CUT.pair + 0.05, 0.25);
  PRICES.forEach((usd, k) => {
    const p = project(along(priceAt(usd)), 0, edge);
    tag(
      `usd:${usd}`,
      `${dollars(usd)}${["  cheap", "", "  expensive"][k]}`,
      { x: clamp(p.x, wide ? 60 : 68, W - 90), y: p.y + low + 3 },
      { tone: "name", alpha: scale },
    );
  });
  const sold = during(t, CUT.pair + 0.55, CUT.source - 0.25, 0.3);
  if (sold > 0) {
    const tops = pair.map((i) => {
      const [x, , z] = place(i, t).at;
      return { top: project(x, HIGH, z), foot: project(x, 0, z + 3.4) };
    });
    pair.forEach((i, k) => {
      const { top, foot } = tops[k];
      tag(
        `pair:${i}`,
        models[i].name,
        { x: foot.x, y: foot.y + 22 },
        { tone: "name", scale: wide ? 1.15 : 1.25, alpha: sold },
      );
      const at = i === old ? CUT.dear : CUT.cheap;
      const hit = part(t, at - 0.1, 0.6);
      tag(
        `cost:${i}`,
        dollars(models[i].price!),
        { x: top.x, y: top.y - (wide ? 56 : 58) },
        {
          tone: "usd",
          alpha: Math.min(sold, part(t, at - 0.1, 0.12)),
          scale: lerp(1.35, 1, outExpo(hit)),
        },
      );
    });
    tag(
      "same",
      `Both ${percent(models[now].scores[0]!)}`,
      {
        x: (tops[0].top.x + tops[1].top.x) / 2,
        y: (tops[0].top.y + tops[1].top.y) / 2 + 24,
      },
      {
        tone: "name",
        scale: wide ? 1.15 : 1.25,
        alpha: Math.min(sold, part(t, THREAD + 0.4, 0.3)),
      },
    );
    tag(
      "unit",
      wide
        ? "Price for a million tokens (pieces of words) written"
        : "Price for a million tokens written",
      { x: wide ? 48 : W / 2, y: wide ? 502 : 868 },
      {
        shift: wide ? 0 : -0.5,
        alpha: Math.min(sold, part(t, CUT.dear - 1.2, 0.4)),
      },
    );
  }
  for (const [key, span] of tags) if (!used.has(key)) span.hidden = true;

  /* One number, and who measured it. */
  const proof = el("#proof");
  const leaves = part(t, CUT.gaps - 0.5, 0.2);
  proof.hidden = t < CUT.source + 0.3 || leaves >= 1;
  if (!proof.hidden) {
    proof.style.opacity = (1 - leaves).toFixed(3);
    (
      [
        ["#number", CUT.source + 0.35],
        ["#whose", CUT.source + 0.6],
        ["#origin", TURN.at + 0.15],
        ["#link", TURN.at + 0.5],
      ] as const
    ).forEach(([id, at]) => arrive(el(id), part(t, at, 0.7), 0.3));
  }

  /* The big words come one by one and leave together. */
  for (const { node, from: start, to, words, dims } of heads) {
    node.hidden = t < start || t > to;
    if (node.hidden) continue;
    node.style.opacity = (1 - part(t, to - 0.2, 0.2)).toFixed(3);
    for (const { node: word, at } of words)
      arrive(word, part(t, at, 0.65), 0.36);
    for (const { node: row_, at } of dims)
      row_.style.color = `color-mix(in srgb, var(--quiet) ${(smooth(part(t, at, 0.4)) * 100).toFixed(1)}%, var(--unibench-text))`;
  }
  el("#scrim").style.opacity = (crowd * part(t, 0.1, 0.5)).toFixed(3);

  const end = el("#end");
  end.hidden = t < CUT.mark + 0.4;
  if (!end.hidden)
    [...end.children].forEach((node, i) =>
      arrive(
        node as HTMLElement,
        part(t, [CUT.mark + 0.7, CUT.mark + 1.75, CUT.last + 0.1][i], 0.9),
        0.4,
      ),
    );
}
/** Up a little, out of a blur, and at once almost there. */
function arrive(node: HTMLElement, x: number, up: number) {
  const y = outExpo(x);
  node.style.opacity = clamp(x * 3).toFixed(3);
  node.style.filter = y < 0.995 ? `blur(${((1 - y) * 10).toFixed(2)}px)` : "";
  node.style.transform = `translateY(${((1 - y) * up).toFixed(4)}em)`;
}

/* ---- The picture: the shutter stays open for half a frame ---- */
const RATIO = devicePixelRatio;
const lens = document.createElement("canvas");
const painter = createPainter(lens)!;
painter.resize(W, H, RATIO);
const picture = el<HTMLCanvasElement>("#picture");
[picture.width, picture.height] = [W * RATIO, H * RATIO];
const film2d = picture.getContext("2d")!;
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
  const steps = clamp(Math.ceil(speed(t) / 2.4), 1, 6);
  for (let k = 0; k < steps; k += 1) {
    const at = t + (k / steps) * SHUTTER;
    build(at);
    painter.draw(scene, cameraAt(at));
    film2d.globalAlpha = 1 / (k + 1);
    film2d.drawImage(lens, 0, 0);
  }
  // At rest the mark is printed flat, in the company's own two colours.
  const { project } = cameraAt(t);
  film2d.globalAlpha = smooth(part(t, shut(6) + 0.15, 0.7));
  if (film2d.globalAlpha > 0)
    for (const { at, side, ink } of sign.tiles!) {
      const [a, b] = [-1, 1].map((k) =>
        project(at[0] + (k * side) / 2, at[1] - (k * side) / 2, at[2] + 0.45),
      );
      film2d.fillStyle = `rgb(${ink.map((c) => Math.round(c * 255)).join(" ")})`;
      const [x, y, w, h] = [a.x, a.y, b.x - a.x, b.y - a.y].map((px) =>
        Math.round(px * RATIO),
      );
      film2d.fillRect(x, y, w, h);
    }
  film2d.globalAlpha = 1;
  write(t, project);
}

el("#number").textContent = percent(models[now].scores[0]!);
el("#whose").textContent =
  `${models[now].name}, ${tests[0].label.toLowerCase()}`;
const [by] = tests; // Every test of the front page is one that Epoch AI ran.
el("#origin strong").textContent = "Epoch AI";
el("#link").textContent = `${new URL(by.url).hostname} ↗`;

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
  /** Every light that has a score arrives with a note as high as it stands. */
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
  [400, 540].map((weight) => document.fonts.load(`${weight} 19px Inter`)),
).then(() => seek(0));
