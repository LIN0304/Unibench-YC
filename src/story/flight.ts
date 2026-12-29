/*
 * How the marks get from one picture to the next: each goes straight to its
 * new place, slows down as it gets there, and stays. They set off in order,
 * so a picture is seen to be taken apart and put together again.
 */

/** One mark on its way. */
export interface Spot {
  x: number;
  y: number;
  side: number;
  alpha: number;
  /** How much of its way is behind it, 0 to 1. */
  done: number;
}
/** x, y, side, alpha for each mark. */
export type Spots = Float32Array;

export const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Quick to leave and slow to arrive. */
export const settle = (t: number) => 1 - (1 - clamp(t)) ** 4;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** The last mark sets off this far into the move. */
const SPREAD = 0.28;

/**
 * Puts mark i of n where it is on its way from a to b, into q. A mark that
 * was not there before (a is null or has no such mark) grows in its place.
 */
export function glide(
  q: Spot,
  i: number,
  n: number,
  p: number,
  a: Spots | null,
  b: Spots,
) {
  const k = i * 4;
  const late = (SPREAD * i) / Math.max(1, n);
  const t = ease(clamp((clamp(p) - late) / (1 - SPREAD)));
  const [x, y, side, alpha] = [b[k], b[k + 1], b[k + 2], b[k + 3]];
  const known = a !== null && k + 3 < a.length && a[k + 3] > 0;
  q.done = t;
  q.x = known ? a[k] + (x - a[k]) * t : x;
  q.y = known ? a[k + 1] + (y - a[k + 1]) * t : y;
  q.side = known ? a[k + 2] + (side - a[k + 2]) * t : side * t;
  q.alpha = known ? a[k + 3] + (alpha - a[k + 3]) * t : alpha * t;
}
