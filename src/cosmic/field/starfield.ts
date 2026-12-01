// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/starfield.ts @42a3fb2
// (same owner). Kept: three parallax planes seeded by hash, the scroll-exact
// dolly, the PX-grid near embers with Bayer-thinned velocity streaks and the
// stepped twinkle. Changed: the reference's decorative "every 29th star"
// beacons are gone; a UniBench beacon marks one real item the page passes in
// (a confirmed release), placed by a hash of its id. Cream left the ramp
// (it is the cursor); the near plane cools hot → gold → flare → ember.
//
// Draw cost: ≤ 220 points, ≤ 30 × 6 streak cells and ≤ 12 × 13 beacon
// cells, square fillRects batched by colour, no drawImage (the first blit in
// a frame costs about 40 µs on the software canvas) and no allocation per
// frame.
//
// The two far planes twinkle in the same stepped time as the near plane
// (≤ TWINKLE_STEPS changes a second, the pixel grammar's flicker law; the
// reference let them shimmer every frame), so a far star's alpha only
// changes when that step does: the plane's points are re-levelled then
// (alpha quantised to FAR_LEVELS steps and ordered by tone and level), and
// every frame draws them in that order as 1px fillRects slid by the dolly,
// one fillStyle per tone and one globalAlpha per level. They were sprites
// slid by drawImage before; on the software canvas the specs run on, two
// full-band sprite blits cost about 2.7 ms of raster a frame and a sprite
// repaint about 1 ms of script, against well under 0.1 ms for the points.
// The feather does not thin these dim points near copy; the copy cap still
// holds them under .12.

import { BACKDROP_GLYPH } from "../../lib/inks";
import { hashString01 } from "../hash01";
import { PX, bayerAt, hash01, pxWalk, snap } from "../pixelGrammar";
import type { Exclusion } from "./exclusion";
import type { Beacon, FrameState } from "./types";
import { COMPACT_WIDTH } from "./types";

const TOTAL = 220;
const DESKTOP = [120, 70, 30] as const;
const COMPACT = [60, 30, 24] as const;
const START = [0, 120, 190] as const;
const DEPTH = [0.35, 0.65, 1] as const;
const ALPHA_MIN = [0.14, 0.22, 0.3] as const;
const ALPHA_RANGE = [0.16, 0.22, 0.28] as const;
const PEAK = 0.62;
const WRAP_X = 120;
const WRAP_Y = 60;
const INSIDE = 0.25;
const HOT_EVERY = 7;
const STREAK_GAIN = 6;
const STREAK_MAX = 6;
const STREAK_PEAK = 0.4;
const TWINKLE_STEPS = 6;
const TWINKLE_GAIN = 4;
const REDUCED_TWINKLE = 0.6;
const MIN_ALPHA = 0.004;
/** Alpha steps of the far planes' points (0..PEAK). */
const FAR_LEVELS = 12;

export const BEACONS_MAX = 12;
const BEACON_PEAK = 0.72;

/** Near-plane colour bands, hottest first (inks.ts BACKDROP_GLYPH). */
const BANDS = BACKDROP_GLYPH.length;
const POINT_FILL = [BACKDROP_GLYPH[0], BACKDROP_GLYPH[3]] as const;

// The beacon: a 3×3 PX plus (hot core, flare arms) in a Bayer-thinned
// ember halo, as PX offsets with a band and an alpha share each.
const BEACON_DX: number[] = [];
const BEACON_DY: number[] = [];
const BEACON_BAND: number[] = [];
const BEACON_SHARE: number[] = [];
for (let dy = -2; dy <= 2; dy += 1)
  for (let dx = -2; dx <= 2; dx += 1) {
    const ring = Math.max(Math.abs(dx), Math.abs(dy));
    const plus = dx === 0 || dy === 0;
    let band = -1;
    let share = 1;
    if (ring === 0) band = 0;
    else if (ring === 1 && plus) band = 2;
    else if (bayerAt(dx + 2, dy + 2) < 0.25) {
      band = 3;
      share = 0.5;
    }
    if (band < 0) continue;
    BEACON_DX.push(dx);
    BEACON_DY.push(dy);
    BEACON_BAND.push(band);
    BEACON_SHARE.push(share);
  }

export type Starfield = {
  resize(width: number, height: number): void;
  setBeacons(beacons: readonly Beacon[]): void;
  draw(ctx: CanvasRenderingContext2D, s: FrameState, ex: Exclusion): void;
  stats: { near: number; streaks: number; beacons: number };
};

export function createStarfield(): Starfield {
  const baseX = new Float32Array(TOTAL);
  const baseY = new Float32Array(TOTAL);
  const rate = new Float32Array(TOTAL);
  const phase = new Float32Array(TOTAL);
  const tone = new Uint8Array(TOTAL);
  const bandOf = new Uint8Array(TOTAL);
  const hot = new Uint8Array(TOTAL);
  // Beacon anchors as fractions of the field, from the ids.
  const beaconU = new Float32Array(BEACONS_MAX);
  const beaconV = new Float32Array(BEACONS_MAX);
  let beaconCount = 0;
  // Per-frame block scratch (position, size, band, alpha).
  const MAX = DESKTOP[2] * (1 + STREAK_MAX) + BEACONS_MAX * BEACON_DX.length;
  const bx = new Float32Array(MAX);
  const by = new Float32Array(MAX);
  const bs = new Uint8Array(MAX);
  const bb = new Uint8Array(MAX);
  const ba = new Float32Array(MAX);
  let blocks = 0;
  // Each far plane takes the twinkle every fourth step (plane 0 on steps
  // 0 mod 4, plane 1 on 2 mod 4), so no frame re-levels both planes.
  const planeTw = new Float32Array(2);
  const planeKey = new Float64Array([Number.NaN, Number.NaN]);
  // Far points of each plane in draw order (by tone, then alpha level),
  // their level, and how many are lit.
  const farOrder = [new Uint16Array(DESKTOP[0]), new Uint16Array(DESKTOP[0])];
  const farLevel = new Uint8Array(TOTAL);
  const farLit = new Uint16Array(2);
  const farCount = new Uint16Array(2 * (FAR_LEVELS + 1) + 1);
  const farKey = new Uint8Array(DESKTOP[0]);
  const walk = { x: new Int32Array(STREAK_MAX), y: new Int32Array(STREAK_MAX) };
  let twinkleStep = 0;
  let twinkleAt = Number.NEGATIVE_INFINITY;
  const stats = { near: 0, streaks: 0, beacons: 0 };

  const seed = (width: number, height: number) => {
    const spanX = Math.max(1, width) + WRAP_X;
    const spanY = Math.max(1, height) + WRAP_Y;
    for (let i = 0; i < TOTAL; i += 1) {
      const n = i + 1;
      baseX[i] = hash01(n * 1.317) * spanX;
      baseY[i] = hash01(n * 2.411 + 0.5) * spanY;
      rate[i] = 0.6 + hash01(n * 74.7) * 1.8;
      phase[i] = hash01(n * 269.5) * Math.PI * 2;
      tone[i] = hash01(n * 419.2) < 0.3 ? 1 : 0;
      hot[i] = hash01(n * 7.77 + 0.31) < 1 / HOT_EVERY ? 1 : 0;
      // A big ember burns gold (flat hot at low alpha would read grey).
      bandOf[i] = hot[i]
        ? 1
        : tone[i]
          ? BANDS - 1
          : 1 + Math.floor(hash01(n * 3.91 + 0.7) * 2);
    }
  };

  const push = (
    x: number,
    y: number,
    size: number,
    band: number,
    alpha: number,
  ) => {
    if (blocks >= MAX || alpha < MIN_ALPHA) return;
    bx[blocks] = x;
    by[blocks] = y;
    bs[blocks] = size;
    bb[blocks] = band;
    ba[blocks] = alpha;
    blocks += 1;
  };

  // One colour band at a time, coolest first, so hotter blocks land on top.
  // (globalAlpha is set only when it changes: beacons in the open field
  // share one alpha.)
  const flush = (ctx: CanvasRenderingContext2D) => {
    let alpha = -1;
    for (let band = BANDS - 1; band >= 0; band -= 1) {
      let styled = false;
      for (let i = 0; i < blocks; i += 1) {
        if (bb[i] !== band) continue;
        if (!styled) {
          ctx.fillStyle = BACKDROP_GLYPH[band];
          styled = true;
        }
        if (ba[i] !== alpha) {
          alpha = ba[i];
          ctx.globalAlpha = alpha;
        }
        ctx.fillRect(bx[i], by[i], bs[i], bs[i]);
      }
    }
    blocks = 0;
  };

  const twinkle = (s: FrameState) => {
    if (s.reduced) return 0;
    // At most TWINKLE_STEPS changes per wall second, whatever the flow does.
    const step = Math.floor(s.flow * TWINKLE_STEPS);
    if (step !== twinkleStep && s.clock - twinkleAt >= 1 / TWINKLE_STEPS) {
      twinkleStep = step;
      twinkleAt = s.clock;
    }
    return (twinkleStep / TWINKLE_STEPS) * TWINKLE_GAIN;
  };

  // Re-levels far plane `plane` for twinkle `tw`: each point's alpha level,
  // then the lit points ordered by (tone, level) with a counting sort.
  const levelPlane = (
    plane: number,
    count: number,
    tw: number,
    reduced: boolean,
  ) => {
    const start = START[plane];
    const order = farOrder[plane];
    farCount.fill(0);
    for (let k = 0; k < count; k += 1) {
      const i = start + k;
      const t = reduced
        ? REDUCED_TWINKLE
        : 0.5 + 0.5 * Math.sin(tw * rate[i] + phase[i]);
      let a = ALPHA_MIN[plane] + ALPHA_RANGE[plane] * t;
      if (a > PEAK) a = PEAK;
      const level = Math.round((a / PEAK) * FAR_LEVELS);
      farLevel[i] = level;
      farKey[k] = level <= 0 ? 0 : tone[i] * (FAR_LEVELS + 1) + level;
      if (level > 0) farCount[farKey[k] + 1] += 1;
    }
    for (let l = 1; l < farCount.length; l += 1) farCount[l] += farCount[l - 1];
    let lit = 0;
    for (let k = 0; k < count; k += 1) {
      if (farLevel[start + k] <= 0) continue;
      order[farCount[farKey[k]]++] = start + k;
      lit += 1;
    }
    farLit[plane] = lit;
  };

  // Draws far plane `plane` at dolly offset `off` (whole px, 0..spanX).
  const drawPlane = (
    ctx: CanvasRenderingContext2D,
    plane: number,
    off: number,
    spanX: number,
    spanY: number,
  ) => {
    const order = farOrder[plane];
    let tone_ = -1;
    let level = -1;
    for (let o = 0; o < farLit[plane]; o += 1) {
      const i = order[o];
      if (tone[i] !== tone_) {
        tone_ = tone[i];
        ctx.fillStyle = POINT_FILL[tone_];
      }
      if (farLevel[i] !== level) {
        level = farLevel[i];
        ctx.globalAlpha = (level / FAR_LEVELS) * PEAK;
      }
      let x = (baseX[i] | 0) + off;
      if (x >= spanX) x -= spanX;
      ctx.fillRect(
        x - WRAP_X * 0.5,
        (baseY[i] % spanY | 0) - WRAP_Y * 0.5,
        1,
        1,
      );
    }
  };

  return {
    stats,
    resize: seed,
    setBeacons(list) {
      beaconCount = Math.min(BEACONS_MAX, list.length);
      for (let i = 0; i < beaconCount; i += 1) {
        const h = hashString01(list[i].id);
        beaconU[i] = 0.06 + hashString01(`${list[i].id}#u`) * 0.88;
        beaconV[i] = 0.1 + h * 0.62;
      }
    },
    draw(ctx, s, ex) {
      const { width: w, height: h, reduced } = s;
      if (w <= 0 || h <= 0) return;
      stats.near = 0;
      stats.streaks = 0;
      stats.beacons = 0;
      blocks = 0;
      const compact = w < COMPACT_WIDTH;
      const counts = compact ? COMPACT : DESKTOP;
      // The dolly is scroll-exact: a resting page is a still sky.
      const cam = s.progress * w * 0.42;
      const spanX = w + WRAP_X;
      const spanY = h + WRAP_Y;
      const tw = twinkle(s);
      const vel = reduced ? 0 : s.vel;
      const speed = Math.abs(vel);
      const streakLen = Math.min(STREAK_MAX, Math.round(speed * STREAK_GAIN));
      const dir = vel < 0 ? -1 : 1;

      for (let plane = 0; plane < 3; plane += 1) {
        const start = START[plane];
        const count = counts[plane];
        const depth = DEPTH[plane];
        const shift = -cam * depth;
        const near = plane === 2;
        if (!near) {
          // A far plane: re-levelled on its twinkle step, slid by the dolly.
          if ((twinkleStep & 3) === plane * 2 || Number.isNaN(planeKey[plane]))
            planeTw[plane] = tw;
          const ptw = planeTw[plane];
          const key = reduced ? -1 - count : ptw * 1000 + count;
          if (planeKey[plane] !== key) {
            levelPlane(plane, count, ptw, reduced);
            planeKey[plane] = key;
          }
          let off = Math.round(shift) % spanX;
          if (off < 0) off += spanX;
          drawPlane(ctx, plane, off, spanX, spanY);
          continue;
        }
        for (let k = 0; k < count; k += 1) {
          const i = start + k;
          let px = (baseX[i] + shift) % spanX;
          if (px < 0) px += spanX;
          px -= WRAP_X * 0.5;
          const py = (baseY[i] % spanY) - WRAP_Y * 0.5;
          const t = reduced
            ? REDUCED_TWINKLE
            : 0.5 + 0.5 * Math.sin(tw * rate[i] + phase[i]);
          const base = ALPHA_MIN[plane] + ALPHA_RANGE[plane] * t;
          const x = snap(px);
          const y = snap(py);
          let a = base * ex.sample(x, y, INSIDE);
          if (a > PEAK) a = PEAK;
          if (a < MIN_ALPHA) continue;
          push(x, y, hot[i] ? 2 * PX : PX, bandOf[i], a);
          stats.near += 1;
          if (streakLen === 0) continue;
          // A grid walk along the scroll, leaning out from the centre line;
          // tail cell c survives while its Bayer threshold is under 1 - c/L.
          const cx = x / PX;
          const cy = y / PX;
          const lean = Math.round(((x - w * 0.5) / w) * streakLen);
          const cells = pxWalk(
            cx,
            cy,
            cx + lean,
            cy + dir * streakLen,
            walk,
            1,
          );
          for (let c = 0; c < cells; c += 1) {
            const sx = walk.x[c];
            const sy = walk.y[c];
            if (bayerAt(sx, sy) >= 1 - c / streakLen) continue;
            const band = Math.min(
              BANDS - 1,
              Math.floor(((c + 1) * BANDS) / (streakLen + 1)),
            );
            let sa = base * ex.sample(sx * PX, sy * PX, INSIDE);
            if (sa > STREAK_PEAK) sa = STREAK_PEAK;
            push(sx * PX, sy * PX, PX, band, sa);
            stats.streaks += 1;
          }
        }
        flush(ctx);
      }

      // Beacons: real items, a steady plus (they mark, they do not blink).
      for (let i = 0; i < beaconCount; i += 1) {
        const x = snap(beaconU[i] * w);
        const y = snap(beaconV[i] * h);
        const a = BEACON_PEAK * ex.sample(x, y, INSIDE);
        if (a < MIN_ALPHA) continue;
        for (let c = 0; c < BEACON_DX.length; c += 1)
          push(
            x + BEACON_DX[c] * PX,
            y + BEACON_DY[c] * PX,
            PX,
            BEACON_BAND[c],
            a * BEACON_SHARE[c],
          );
        stats.beacons += 1;
      }
      flush(ctx);
      ctx.globalAlpha = 1;
    },
  };
}
