/*
 * How the marks get from one picture to the next. Each way is a pure
 * function of how far along the reader is, so it runs backwards when the
 * reader scrolls back, and every one starts and ends exactly on the two
 * pictures it joins (tests/story-motion.test.ts).
 */

/** One mark on its way. */
export interface Spot {
  x: number;
  y: number;
  side: number;
  alpha: number;
  /** How far it is stretched across and down as it falls. */
  wide: number;
  high: number;
  /** How far it has turned over, in radians. */
  spin: number;
  /** How near the eye it comes, 0 on the board to 1. */
  near: number;
  /** 1 while it is part of a tile of the company mark, which is square. */
  tile: number;
}
export interface Room {
  W: number;
  H: number;
}
/** x, y, side, alpha for each mark. */
export type Spots = Float32Array;

export type Way =
  /** Up towards the reader and down again, tumbling. */
  | "fly"
  /** The old picture rushes past; the new one comes from far away. */
  | "tunnel"
  /** Once around the middle, drawn together and let go. */
  | "vortex"
  /** Lifted one after the other, from left to right. */
  | "wave"
  /** Out through the floor, back in from above. */
  | "rain"
  /** Turned over in place, like a departures board. */
  | "fold"
  /** Through the company mark. */
  | "gather"
  /** Out of the company mark: a first visit. */
  | "burst";

const TURN = Math.PI * 2;
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Each mark's own number between 0 and 1, the same every time. */
export const hash = (i: number, k = 0.618034) => (i * k) % 1;

/** How far down the stage the company mark stands. */
export const MARK_AT = 0.54;
/** One tile of the mark, as a share of the stage's shorter side. */
export const MARK_TILE = 0.15;
/** The company mark's seven tiles, filled with the marks there are. */
export function mark(i: number, n: number, { W, H }: Room): number[] {
  const tiles = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
    [2, 1],
    [2, 0],
  ];
  const [column, row] = tiles[i % 7];
  const tile = Math.min(W, H) * MARK_TILE;
  const across = Math.max(1, Math.floor(Math.sqrt(n / 7)));
  const layer = Math.floor(i / 7 / across ** 2);
  const own = Math.floor(i / 7) % across ** 2;
  const pitch = (tile * 0.94) / across;
  const inside = (k: number) => (k - (across - 1) / 2) * pitch;
  return [
    W / 2 + (column - 1) * tile + inside(own % across),
    H * MARK_AT + (row - 1) * tile + inside(Math.floor(own / across)),
    pitch * 0.9,
    // Tiles stay full: what is left over waits behind the first layer.
    layer ? 0 : 1,
  ];
}

type Flight = (
  q: Spot,
  i: number,
  p: number,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  /** Where this square starts in a and b. */
  k: number,
  room: Room,
  n: number,
) => void;

function between(
  q: Spot,
  t: number,
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  k: number,
  l = k,
) {
  q.x = lerp(a[k], b[l], t);
  q.y = lerp(a[k + 1], b[l + 1], t);
  q.side = lerp(a[k + 2], b[l + 2], t);
  q.alpha = lerp(a[k + 3], b[l + 3], t);
}
/** Brought closer to the eye: larger, and further from the middle. */
function closer(q: Spot, depth: number, { W, H }: Room) {
  const m = 1 / (1 - depth);
  q.near = Math.max(q.near, depth);
  q.x = W / 2 + (q.x - W / 2) * m;
  q.y = H / 2 + (q.y - H / 2) * m;
  q.side *= m;
}
function tumble(q: Spot, i: number, t: number) {
  q.spin = TURN * t * (1 + (i % 2));
}
/** A mark's own share of the way: they do not all leave at once. */
const own = (p: number, i: number, spread = 0.34) =>
  ease(clamp((p - hash(i) * spread) / (1 - spread)));

const flights: Record<Way, Flight> = {
  fly(q, i, p, a, b, k, room) {
    const t = own(p, i);
    between(q, t, a, b, k);
    const up = Math.sin(Math.PI * t);
    closer(q, up * (0.08 + 0.62 * hash(i, 0.754877) ** 3), room);
    tumble(q, i, t);
  },
  tunnel(q, i, p, a, b, k, room) {
    const t = clamp((p - hash(i) * 0.3) / 0.7);
    if (t < 0.5) {
      between(q, 0, a, b, k);
      const u = (t * 2) ** 2;
      closer(q, u * 0.91, room);
      q.alpha *= (1 - u) ** 1.2;
    } else {
      between(q, 1, a, b, k);
      const u = 1 - (2 - t * 2) ** 3;
      q.x = lerp(room.W / 2, q.x, u);
      q.y = lerp(room.H / 2, q.y, u);
      q.side *= 0.1 + 0.9 * u;
      q.alpha *= clamp(u * 1.5);
    }
  },
  vortex(q, i, p, a, b, k, room) {
    const t = own(p, i, 0.24);
    between(q, t, a, b, k);
    const [cx, cy] = [room.W / 2, room.H * 0.56];
    const from = Math.atan2(a[k + 1] - cy, a[k] - cx);
    let turn = Math.atan2(b[k + 1] - cy, b[k] - cx) - from;
    while (turn < Math.PI) turn += TURN;
    const far =
      lerp(
        Math.hypot(a[k] - cx, a[k + 1] - cy),
        Math.hypot(b[k] - cx, b[k + 1] - cy),
        t,
      ) *
      (1 - 0.6 * Math.sin(Math.PI * t));
    q.x = cx + far * Math.cos(from + turn * t);
    q.y = cy + far * Math.sin(from + turn * t);
    tumble(q, i, t);
  },
  wave(q, i, p, a, b, k, room) {
    const late = clamp((a[k] + b[k]) / 2 / room.W) * 0.5;
    const t = ease(clamp((p - late) / 0.5));
    between(q, t, a, b, k);
    q.y -= Math.sin(Math.PI * t) * room.H * 0.2 * (0.5 + hash(i, 0.754877));
    tumble(q, i, t);
  },
  rain(q, i, p, a, b, k, room) {
    const late = hash(i) * 0.24 + clamp(b[k] / room.W) * 0.16;
    const t = clamp((p - late) / 0.6);
    if (t < 0.4) {
      between(q, 0, a, b, k);
      const u = (t / 0.4) ** 2;
      q.y = lerp(q.y, room.H + 90, u);
      q.high = 1 + 2.4 * u;
    } else {
      between(q, 1, a, b, k);
      const u = (t - 0.4) / 0.6;
      const landed = u > 0.62;
      const fall = landed
        ? 1 - 0.07 * Math.sin((Math.PI * (u - 0.62)) / 0.38)
        : (u / 0.62) ** 2;
      q.y = lerp(-60 - hash(i, 0.754877) * room.H * 0.5, q.y, fall);
      q.high = landed ? 1 : 1 + 2.4 * (u / 0.62);
    }
  },
  fold(q, _i, p, a, b, k, room) {
    const late = clamp((b[k] + b[k + 1]) / (room.W + room.H)) * 0.5;
    const t = clamp((p - late) / 0.5);
    between(q, t < 0.5 ? 0 : 1, a, b, k);
    q.spin = Math.PI * (t < 0.5 ? t : t - 1);
    closer(q, Math.sin(Math.PI * t) * 0.12, room);
  },
  gather(q, i, p, a, b, k, room, n) {
    const tile = mark(i, n, room);
    if (p < 0.5) {
      const t = own(clamp(p / 0.42), i);
      q.tile = t;
      between(q, t, a, tile, k, 0);
      closer(q, Math.sin(Math.PI * t) * 0.34 * hash(i, 0.754877), room);
      tumble(q, i, t);
    } else {
      const t = own(clamp((p - 0.58) / 0.42), i);
      q.tile = 1 - t;
      between(q, t, tile, b, 0, k);
      closer(q, Math.sin(Math.PI * t) * 0.34 * hash(i, 0.754877), room);
      tumble(q, i, t);
    }
  },
  burst(q, i, p, a, b, k, room) {
    const t = 1 - (1 - clamp((p - 0.3 - hash(i) * 0.12) / 0.58)) ** 3;
    q.tile = 1 - t;
    between(q, t, a, b, k);
    if (p < 0.3) q.alpha *= clamp(p * 9 - hash(i, 0.754877));
    closer(q, Math.sin(Math.PI * t) * 0.72 * hash(i, 0.754877) ** 2, room);
    tumble(q, i, t);
  },
};

/** Puts mark i where it is on its way from a to b, into q. */
export function flight(
  way: Way,
  q: Spot,
  i: number,
  p: number,
  a: Spots,
  b: Spots,
  room: Room,
) {
  const k = i * 4;
  q.wide = 1;
  q.high = 1;
  q.spin = 0;
  q.near = 0;
  q.tile = 0;
  const stays =
    Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) < 1.5 &&
    Math.abs(a[k + 2] - b[k + 2]) < 1;
  if (p <= 0 || p >= 1 || stays) between(q, clamp(p), a, b, k);
  else flights[way](q, i, p, a, b, k, room, a.length / 4);
}
