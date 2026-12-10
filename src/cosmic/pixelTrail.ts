// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/pixelTrail.ts @42a3fb2
// (same owner).
//
// PIXEL TRAIL. A fine pointer drags a comet of hot pixels through the story
// backdrop, and a click inside the band throws a burst of pixel shards.
//   Trail  The raw pointer is quantised to the PX grid. When its cell
//          changes, a grid line walk (pixelGrammar pxWalk) stamps every cell
//          between the previous sample and this one into a ring, with
//          births interpolated along the walk, so a fast flick still leaves
//          a continuous stroke that cools in the order it was drawn. A
//          stroke bridges samples at most STROKE_GAP s apart.
//   Cool   Each block lives TRAIL_LIFE s and walks the cooling ramp by age:
//          hot → gold → flare → ember → gone. Cream is the cursor and is
//          never in the ramp (SPEC §2.1.3). The newest hot stamps draw as
//          2×2 PX heads; older blocks rise up to RISE cells, slip sideways
//          and dissolve in Bayer order.
//   Burst  A click throws SHARD_MIN..SHARD_MAX shards (COMPACT_SHARDS on
//          phones): hashed angles and speeds, exponential drag and gravity,
//          closed-form in the shard's age; each trails a one-PX streak.
// Laws: square blocks on the PX grid; colour per cooling band set once per
// pass; no allocation per frame (fixed typed-array rings); no Math.random.
// Reduced motion draws nothing and evolves nothing. Near copy a block cools
// and dims (the exclusion feather), and the backdrop's final cap holds the
// matter under copy at ≤ .12 alpha whatever the trail drew.

import { BACKDROP_GLYPH, GROUND } from "../lib/inks";
import { PX, bayerAt, hash01, pxWalk } from "./pixelGrammar";

export const TRAIL_CAPACITY = 768;
export const TRAIL_LIFE = 0.72;
export const SHARD_CAPACITY = 192;
export const SHARD_MIN = 20;
export const SHARD_MAX = 32;
export const COMPACT_SHARDS = 12;
const SHARD_LIFE_MIN = 0.52;
const SHARD_LIFE_SPAN = 0.28;
const COMPACT_SHARD_LIFE = 0.42;
const COMPACT_THROW = 0.7;
export const STROKE_GAP = 0.12;
const HEAD_STAMPS = 12;
const TRAIL_DISSOLVE = 0.85;
const SHARD_DISSOLVE = 0.55;
const RISE = 5;
const SLIP = 2;
const SPEED_MIN = 260;
const SPEED_SPAN = 520;
const DRAG = 3.4;
const GRAVITY = 300;
const STREAK_LAG = 0.05;
const STREAK_CELLS = 6;
const INK_ALPHA = 0.7;
const INSIDE = 0.1;
/** Upper age edge of each cooling band (the last runs to 1). */
const BAND_EDGE = [0.16, 0.38, 0.62] as const;
const BAND_ALPHA = [0.92, 0.78, 0.62, 0.46] as const;
const BANDS = BACKDROP_GLYPH.length;
const INK = BANDS;
const STYLES: readonly string[] = [...BACKDROP_GLYPH, GROUND];
const TAU = Math.PI * 2;

/** A feather lookup: 1 in the open field, down to `inside` in copy. */
export type Feather = (x: number, y: number, inside: number) => number;

export type PixelTrailStats = {
  blocks: number;
  shards: number;
  bursts: number;
  stamped: number;
};

export type PixelTrail = {
  /** Feeds the raw pointer (canvas CSS px) at wall time t (s). */
  pointer(x: number, y: number, t: number): void;
  /** Ends the current stroke (the pointer left the band). */
  lift(): void;
  /** Throws a burst at (x, y) born at t; returns the shard count. */
  burst(x: number, y: number, t: number, compact: boolean): number;
  /** True while a block or shard is still alive at time t. */
  live(t: number): boolean;
  draw(ctx: CanvasRenderingContext2D, t: number, feather: Feather): void;
  resize(width: number, height: number): void;
  reset(): void;
  stats(): PixelTrailStats;
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function coolingBand(age: number): number {
  for (let b = 0; b < BAND_EDGE.length; b += 1)
    if (age < BAND_EDGE[b]) return b;
  return BANDS - 1;
}

/** Bands a feather strength (INSIDE..1) cools a block by. */
export const featherCooling = (mult: number) =>
  Math.round((1 - mult) * (BANDS - 1));

export function createPixelTrail(): PixelTrail {
  const cellX = new Int32Array(TRAIL_CAPACITY);
  const cellY = new Int32Array(TRAIL_CAPACITY);
  const birth = new Float64Array(TRAIL_CAPACITY);
  const serialOf = new Uint32Array(TRAIL_CAPACITY);
  const lift = new Float32Array(TRAIL_CAPACITY);
  const slip = new Float32Array(TRAIL_CAPACITY);
  let head = 0;
  let count = 0;
  let serial = 0;
  const sx0 = new Float32Array(SHARD_CAPACITY);
  const sy0 = new Float32Array(SHARD_CAPACITY);
  const svx = new Float32Array(SHARD_CAPACITY);
  const svy = new Float32Array(SHARD_CAPACITY);
  const sBirth = new Float64Array(SHARD_CAPACITY);
  const sLife = new Float32Array(SHARD_CAPACITY);
  const sSlot = new Uint8Array(SHARD_CAPACITY);
  let sHead = 0;
  let sCount = 0;
  let bursts = 0;
  // Per-frame scratch: visible blocks resolved once, drawn twice.
  const fx = new Float32Array(
    TRAIL_CAPACITY + SHARD_CAPACITY * (1 + STREAK_CELLS),
  );
  const fy = new Float32Array(fx.length);
  const fs = new Uint8Array(fx.length);
  const fb = new Uint8Array(fx.length);
  const fa = new Float32Array(fx.length);
  const fi = new Float32Array(fx.length);
  const walk = {
    x: new Int32Array(TRAIL_CAPACITY),
    y: new Int32Array(TRAIL_CAPACITY),
  };
  const streak = {
    x: new Int32Array(STREAK_CELLS),
    y: new Int32Array(STREAK_CELLS),
  };
  let cols = 1;
  let rows = 1;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  let lastCellX = 0;
  let lastCellY = 0;
  let lastAt = Number.NEGATIVE_INFINITY;
  let stroking = false;
  let liveUntil = Number.NEGATIVE_INFINITY;

  const stamp = (x: number, y: number, t: number) => {
    const slot = head;
    head = (head + 1) % TRAIL_CAPACITY;
    if (count < TRAIL_CAPACITY) count += 1;
    cellX[slot] = x;
    cellY[slot] = y;
    birth[slot] = t;
    serialOf[slot] = serial;
    lift[slot] = 0.45 + 0.55 * hash01(serial * 0.618 + 3.1);
    slip[slot] = hash01(serial * 1.37 + 9.7) * 2 - 1;
    serial = (serial + 1) >>> 0;
    if (t + TRAIL_LIFE > liveUntil) liveUntil = t + TRAIL_LIFE;
  };

  const segment = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    t0: number,
    t1: number,
    first: boolean,
  ) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const ring = steps + 1 > TRAIL_CAPACITY ? steps + 1 - TRAIL_CAPACITY : 0;
    const skip = first || ring > 0 ? ring : 1;
    const cells = pxWalk(x0, y0, x1, y1, walk, skip);
    for (let j = 0; j < cells; j += 1) {
      const i = skip + j;
      stamp(
        walk.x[j],
        walk.y[j],
        steps === 0 ? t1 : t0 + ((t1 - t0) * i) / steps,
      );
    }
  };

  let visible = 0;
  const put = (
    x: number,
    y: number,
    size: number,
    band: number,
    alpha: number,
    ink: number,
  ) => {
    if (visible >= fx.length) return;
    fx[visible] = x;
    fy[visible] = y;
    fs[visible] = size;
    fb[visible] = band;
    fa[visible] = alpha;
    fi[visible] = ink;
    visible += 1;
  };

  const reset = () => {
    head = 0;
    count = 0;
    sHead = 0;
    sCount = 0;
    stroking = false;
    lastAt = Number.NEGATIVE_INFINITY;
    liveUntil = Number.NEGATIVE_INFINITY;
  };

  return {
    pointer(x, y, t) {
      if (x === lastX && y === lastY) return;
      lastX = x;
      lastY = y;
      const gx = Math.max(0, Math.min(cols - 1, Math.floor(x / PX)));
      const gy = Math.max(0, Math.min(rows - 1, Math.floor(y / PX)));
      if (stroking && t - lastAt <= STROKE_GAP)
        segment(lastCellX, lastCellY, gx, gy, lastAt, t, false);
      else segment(gx, gy, gx, gy, t, t, true);
      stroking = true;
      lastCellX = gx;
      lastCellY = gy;
      lastAt = t;
    },
    lift() {
      stroking = false;
      lastX = Number.NaN;
      lastY = Number.NaN;
    },
    burst(x, y, t, compact) {
      const key = t * 13.37 + x * 0.071 + y * 0.113;
      const n = compact
        ? COMPACT_SHARDS
        : SHARD_MIN + Math.floor(hash01(key) * (SHARD_MAX - SHARD_MIN + 1));
      const turn = hash01(key + 1.9) * TAU;
      const power = compact ? COMPACT_THROW : 1;
      for (let j = 0; j < n; j += 1) {
        const h1 = hash01(key + j * 3.17 + 0.37);
        const h2 = hash01(key + j * 5.03 + 0.71);
        const h3 = hash01(key + j * 7.91 + 0.13);
        const angle = turn + (TAU * (j + (h1 - 0.5) * 0.8)) / n;
        const speed = (SPEED_MIN + SPEED_SPAN * h2 * h2) * power;
        const slot = sHead;
        sHead = (sHead + 1) % SHARD_CAPACITY;
        if (sCount < SHARD_CAPACITY) sCount += 1;
        sx0[slot] = x;
        sy0[slot] = y;
        svx[slot] = Math.cos(angle) * speed;
        svy[slot] = Math.sin(angle) * speed - speed * 0.18;
        sBirth[slot] = t;
        sLife[slot] = compact
          ? COMPACT_SHARD_LIFE
          : SHARD_LIFE_MIN + SHARD_LIFE_SPAN * h3;
        sSlot[slot] = j & 15;
      }
      bursts += 1;
      const end =
        t + (compact ? COMPACT_SHARD_LIFE : SHARD_LIFE_MIN + SHARD_LIFE_SPAN);
      if (end > liveUntil) liveUntil = end;
      return n;
    },
    live: (t) => t < liveUntil,
    draw(ctx, t, feather) {
      if (t >= liveUntil) {
        count = 0;
        sCount = 0;
        return;
      }
      visible = 0;
      while (count > 0) {
        const tail = (head - count + TRAIL_CAPACITY) % TRAIL_CAPACITY;
        if (t - birth[tail] < TRAIL_LIFE) break;
        count -= 1;
      }
      let headX = -1;
      let headY = -1;
      for (let k = 0; k < count; k += 1) {
        const i = (head - count + k + TRAIL_CAPACITY) % TRAIL_CAPACITY;
        const age = clamp01((t - birth[i]) / TRAIL_LIFE);
        const s = serialOf[i];
        const fade = (1 - age) / TRAIL_DISSOLVE;
        if (fade < 1 && bayerAt(s & 3, (s >> 2) & 3) >= fade) continue;
        const band = coolingBand(age);
        let x: number;
        let y: number;
        let size: number;
        if (band === 0 && (serial - s) >>> 0 <= HEAD_STAMPS) {
          const hx = cellX[i] >> 1;
          const hy = cellY[i] >> 1;
          if (hx === headX && hy === headY) continue;
          headX = hx;
          headY = hy;
          x = hx * 2 * PX;
          y = hy * 2 * PX;
          size = 2 * PX;
        } else {
          const drift = age * Math.sqrt(age);
          x = (cellX[i] + Math.round(slip[i] * SLIP * drift)) * PX;
          y = (cellY[i] - Math.floor(drift * RISE * lift[i])) * PX;
          size = PX;
        }
        const mult = feather(x + size / 2, y + size / 2, INSIDE);
        put(
          x,
          y,
          size,
          Math.min(BANDS - 1, band + featherCooling(mult)),
          BAND_ALPHA[band] * mult,
          BAND_ALPHA[band] * INK_ALPHA * mult * mult,
        );
      }
      while (sCount > 0) {
        const tail = (sHead - sCount + SHARD_CAPACITY) % SHARD_CAPACITY;
        if (t - sBirth[tail] < SHARD_LIFE_MIN + SHARD_LIFE_SPAN) break;
        sCount -= 1;
      }
      for (let k = 0; k < sCount; k += 1) {
        const i = (sHead - sCount + k + SHARD_CAPACITY) % SHARD_CAPACITY;
        const age = t - sBirth[i];
        const life = sLife[i];
        if (age < 0 || age >= life) continue;
        const a01 = age / life;
        const fade = (1 - a01) / SHARD_DISSOLVE;
        const slot = sSlot[i];
        if (fade < 1 && bayerAt(slot & 3, slot >> 2) >= fade) continue;
        const band = coolingBand(a01);
        const f = (1 - Math.exp(-DRAG * age)) / DRAG;
        const hx = Math.floor((sx0[i] + svx[i] * f) / PX);
        const hy = Math.floor(
          (sy0[i] + svy[i] * f + (GRAVITY * (age - f)) / DRAG) / PX,
        );
        const size = band <= 1 ? 2 : 1;
        const x = Math.floor(hx / size) * size * PX;
        const y = Math.floor(hy / size) * size * PX;
        const mult = feather(x + PX, y + PX, INSIDE);
        const shown = Math.min(BANDS - 1, band + featherCooling(mult));
        put(
          x,
          y,
          size * PX,
          shown,
          BAND_ALPHA[band] * mult,
          BAND_ALPHA[band] * INK_ALPHA * mult * mult,
        );
        if (age > STREAK_LAG) {
          const g = (1 - Math.exp(-DRAG * (age - STREAK_LAG))) / DRAG;
          const tx = Math.floor((sx0[i] + svx[i] * g) / PX);
          const ty = Math.floor(
            (sy0[i] + svy[i] * g + (GRAVITY * (age - STREAK_LAG - g)) / DRAG) /
              PX,
          );
          const cells = pxWalk(hx, hy, tx, ty, streak, 1);
          const tailBand = Math.min(BANDS - 1, shown + 1);
          for (let c = 0; c < cells; c += 1)
            put(
              streak.x[c] * PX,
              streak.y[c] * PX,
              PX,
              tailBand,
              BAND_ALPHA[band] * 0.72 * mult,
              0,
            );
        }
      }
      // Ink drop shadows one PX down-right lift hot pixels off bright matter.
      ctx.fillStyle = STYLES[INK];
      for (let k = 0; k < visible; k += 1) {
        if (fi[k] < 0.01) continue;
        ctx.globalAlpha = fi[k];
        ctx.fillRect(fx[k] + PX, fy[k] + PX, fs[k], fs[k]);
      }
      // Coolest band first so the hot head lands on top.
      for (let band = BANDS - 1; band >= 0; band -= 1) {
        ctx.fillStyle = STYLES[band];
        for (let k = 0; k < visible; k += 1) {
          if (fb[k] !== band || fa[k] < 0.01) continue;
          ctx.globalAlpha = fa[k];
          ctx.fillRect(fx[k], fy[k], fs[k], fs[k]);
        }
      }
      ctx.globalAlpha = 1;
    },
    resize(width, height) {
      cols = Math.max(1, Math.ceil(width / PX));
      rows = Math.max(1, Math.ceil(height / PX));
      // Screen-space blocks from the old size would land in the wrong place.
      reset();
    },
    reset,
    stats: () => ({ blocks: count, shards: sCount, bursts, stamped: serial }),
  };
}
