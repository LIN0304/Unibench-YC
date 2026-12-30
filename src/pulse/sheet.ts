/*
 * One scene's sheet: where each mark of the film stands in it, how large, in
 * which colour and from which moment on. Moving between two scenes is one
 * sheet blending into the next, by the scroll, in the shader (marks.ts); the
 * same sum stands here for the finger that points at a mark, and for a
 * device without WebGL.
 */
export type Rgb = readonly [number, number, number];

/** Marks in the film: one for each result in the reports, and a few to spare. */
export const MARKS = 2100;
/** Floats for one mark; the last two are two colours of four bytes. */
export const STRIDE = 14;

/** A mark's place, in CSS px from the picture's top left corner. */
export interface Mark {
  x: number;
  y: number;
  /** Half its width. */
  r: number;
  /** How far it rises out of the ground where the scene leans back. */
  high?: number;
  /** It travels from (x, y) to here, starting `phase` (0 to 1) of the way. */
  to?: { x: number; y: number; phase: number };
  alpha?: number;
  /** The moment of the scene, 0 to 1, when it turns over to its colour. */
  when?: number;
  /** Filled this far with small cells, and how many stand side by side. */
  level?: number;
  cells?: number;
  /** A square plate in place of a hexagon; on its way it turns into one. */
  square?: boolean;
  /** 0 leaves for this scene first, 1 last. */
  lag?: number;
  on: Rgb;
  /** Before `when`: another colour, or an empty cell when `hollow`. */
  off?: Rgb;
  hollow?: boolean;
}

/** The camera's distance from the board (solid.ts), in CSS px. */
export const distanceOf = (w: number, h: number) => 1.3 * Math.max(h, w * 0.72);

export const rgbOf = (hex: string): Rgb => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
export const clamp = (v: number, from = 0, to = 1) =>
  Math.min(to, Math.max(from, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Slow at both ends. */
export const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** The part `t` has come between two moments. */
export const span = (t: number, from: number, to: number) =>
  clamp((t - from) / (to - from));
/** The same scatter every time. */
export const luck = (i: number) => {
  const v = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

export class Sheet {
  data = new Float32Array(MARKS * STRIDE);
  bytes = new Uint8Array(this.data.buffer);
  /** Where a mark comes from when the scene before has no place for it. */
  born = new Map<number, { x: number; y: number; r: number }>();
  /** Where it goes when the next one has none. */
  gone = new Map<number, { x: number; y: number; r: number }>();
  /** 0 seen from above, 1 leaning back like a landscape. */
  lean = 0;
  /** How fast the board turns about its own middle, in radians a minute. */
  spin = 0;
  /** How far down the picture that middle is, where the scene leans back. */
  hub = 0.46;
  /** Leaves and arrives as one, like a camera coming closer. */
  dive = false;
  /** How long a mark takes to turn over, as a part of the scene. */
  turn = 0.06;

  put(i: number, mark: Mark) {
    const { on, off = on, to } = mark;
    const at = i * STRIDE;
    this.data.set(
      [
        ...[mark.x, mark.y, mark.r, mark.high ?? 0],
        ...[to?.x ?? 0, to?.y ?? 0, to?.phase ?? -1, mark.alpha ?? 1],
        ...[mark.when ?? -1, mark.level ?? 1],
        ...[mark.square ? -1 : (mark.cells ?? 0), mark.lag ?? 0.5],
      ],
      at,
    );
    this.bytes.set([...on, 255, ...off, mark.hollow ? 0 : 255], (at + 12) * 4);
  }
  has(i: number) {
    return this.data[i * STRIDE + 7] > 0;
  }
}

/** The two ends of a move: every mark has a place at both. */
export function between(a: Sheet, b: Sheet): [Float32Array, Float32Array] {
  const from = a.data.slice();
  const to = b.data.slice();
  const lend = (
    target: Float32Array,
    source: Float32Array,
    i: number,
    place?: { x: number; y: number; r: number },
  ) => {
    const at = i * STRIDE;
    // Colours are bytes: they are copied as such, never as numbers.
    new Uint8Array(target.buffer).set(
      new Uint8Array(source.buffer, at * 4, STRIDE * 4),
      at * 4,
    );
    target[at + 7] = 0;
    if (!place) {
      target[at + 2] = 0;
      return;
    }
    [target[at], target[at + 1], target[at + 2]] = [place.x, place.y, place.r];
    target[at + 6] = -1;
  };
  for (let i = 0; i < MARKS; i += 1) {
    const [here, there] = [a.has(i), b.has(i)];
    if (here && !there) lend(to, a.data, i, a.gone.get(i));
    if (there && !here) lend(from, b.data, i, b.born.get(i));
  }
  return [from, to];
}

/** What the scroll says about a move between two scenes. */
export interface Moment {
  /** How far from the one to the other. */
  t: number;
  /** The clock of each. */
  clockA: number;
  clockB: number;
  turnA: number;
  turnB: number;
  /** How far marks that travel have come. */
  phase: number;
  /** 0 to 1: how far the picture leans back. */
  lean: number;
  dive: boolean;
}

export interface Pose {
  x: number;
  y: number;
  r: number;
  alpha: number;
  /** 0 before it turned over, 1 after. */
  on: number;
}
/** How much later than the first the last mark leaves. */
export const SPREAD = 0.62;
export const own = (t: number, i: number, lag: number, dive: boolean) =>
  ease(
    dive ? t : clamp(t * (1 + SPREAD) - (lag * 0.72 + luck(i) * 0.28) * SPREAD),
  );

const end = (data: Float32Array, i: number, phase: number) => {
  const at = i * STRIDE;
  const start = data[at + 6];
  if (start < 0) return [data[at], data[at + 1], data[at + 2]] as const;
  const s = (start + phase) % 1;
  return [
    lerp(data[at], data[at + 4], s),
    lerp(data[at + 1], data[at + 5], ease(s)),
    data[at + 2] * span(s, 0, 0.05) * span(s, 1, 0.95),
  ] as const;
};
/** Where a mark is at that moment: the same sum as in marks.ts. */
export function poseOf(
  i: number,
  a: Float32Array,
  b: Float32Array,
  m: Moment,
): Pose {
  const at = i * STRIDE;
  const t = own(m.t, i, b[at + 11], m.dive);
  const [ax, ay, ar] = end(a, i, m.phase);
  const [bx, by, br] = end(b, i, m.phase);
  const [dx, dy] = [bx - ax, by - ay];
  const swing = m.dive ? 0 : Math.sin(Math.PI * t) * (luck(i + 7) - 0.5) * 0.5;
  const turned = (when: number, clock: number, turn: number) =>
    when < 0 ? 1 : clamp((clock - when) / turn);
  return {
    x: ax + dx * t - dy * swing,
    y: ay + dy * t + dx * swing,
    r: lerp(ar, br, t),
    alpha: lerp(a[at + 7], b[at + 7], t),
    on: lerp(
      turned(a[at + 8], m.clockA, m.turnA),
      turned(b[at + 8], m.clockB, m.turnB),
      t,
    ),
  };
}
