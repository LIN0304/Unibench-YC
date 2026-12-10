// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/waveGrid.ts @42a3fb2
// (same owner): the ASCII horizon floor. A one-point perspective grid of
// atlas glyphs whose vanishing line sits at HORIZON of the band's height:
// row gaps grow geometrically toward the viewer (a 1/z projection), columns
// fan out by the same scale, and a travelling sine bows the columns. Rows
// advance on the flow clock, so the floor idles while the reader reads and
// runs when they scroll. Under reduced motion every clock is 0 and the
// floor is a still frame.
//
// Depth tables are built on resize; a frame interpolates two slots per row
// and allocates nothing. At most ROWS × COLS = 11 × 26 glyphs per frame
// (fewer than the reference's floor: the 2D field's frame budget is 4ms
// under a 4× CPU throttle, SPEC §2.5), queued in a glyph batch and drawn as
// one path per colour and alpha step.

import type { Exclusion } from "./exclusion";
import {
  EMBER,
  FLARE,
  GOLD,
  HOT,
  createGlyphBatch,
  glyphIndex,
} from "./glyphAtlas";
import type { FrameState } from "./types";
import { COMPACT_WIDTH } from "./types";
import { hash01 } from "../pixelGrammar";

const ROWS = 11;
const COLS = 26;
const COMPACT_ROWS = 10;
const COMPACT_COLS = 22;
const ROW_PITCH = 40;
const COL_PITCH = 32;
const HORIZON = 0.6;
const FAR = 0.08;
const NEAR = 0.46;
const SPAN = 0.9;
const LUT = 96;
const ALPHA_FAR = 0.1;
const ALPHA_RANGE = 0.32;
const PEAK = 0.44;
const INSIDE = 0.05;
const ROW_RATE = 3.2;
const WAVE_FREQ = 8;
const ROW_WAVE = 5;
const AMP = 8;
const VEL_AMP = 16;
const RAMP = ".:-=+*#";
/** Rows of grain before the floor's pattern repeats (a power of two). */
const G_BANDS = 64;

const lerp = (lut: Float32Array, i: number, f: number) =>
  lut[i] + (lut[i + 1] - lut[i]) * f;

export type Horizon = {
  resize(width: number, height: number): void;
  draw(ctx: CanvasRenderingContext2D, s: FrameState, ex: Exclusion): void;
};

export function createHorizon(): Horizon {
  const lutY = new Float32Array(LUT + 1);
  const lutSpan = new Float32Array(LUT + 1);
  const lutPersp = new Float32Array(LUT + 1);
  const lutAlpha = new Float32Array(LUT + 1);
  const lutDepth = new Float32Array(LUT + 1);
  const colNorm = new Float32Array(COLS);
  // sin and cos of each column's wave angle: a glyph's wave is then
  // sin(col + row) = sin(col)cos(row) + cos(col)sin(row), two products
  // instead of a sine per glyph.
  const colSin = new Float32Array(COLS);
  const colCos = new Float32Array(COLS);
  // Each glyph's grain (which ramp step and colour it takes) by column and
  // by the row's identity, in a table that repeats every G_BANDS rows.
  const grain = new Float32Array(G_BANDS * COLS);
  for (let b = 0; b < G_BANDS; b += 1)
    for (let c = 0; c < COLS; c += 1)
      grain[b * COLS + c] = hash01((c + 1) * 13.1 + b * 7.7);
  const ramp = Int16Array.from(RAMP, (c) => glyphIndex(c.charCodeAt(0)));
  const batch = createGlyphBatch(ROWS * COLS);
  let rows = 0;
  let cols = 0;
  let horizonY = 0;

  const build = (w: number, h: number) => {
    const compact = w < COMPACT_WIDTH;
    rows = Math.max(
      5,
      Math.min(compact ? COMPACT_ROWS : ROWS, Math.round(h / ROW_PITCH)),
    );
    cols = Math.max(
      8,
      Math.min(compact ? COMPACT_COLS : COLS, Math.round(w / COL_PITCH)),
    );
    horizonY = h * HORIZON;
    const ratio = NEAR / FAR;
    for (let i = 0; i <= LUT; i += 1) {
      const t = i / LUT;
      const gap = FAR * Math.pow(ratio, t);
      const persp = gap / NEAR;
      const depth = (gap - FAR) / (NEAR - FAR);
      lutY[i] = horizonY + gap * h;
      lutSpan[i] = w * SPAN * persp;
      lutPersp[i] = persp;
      lutAlpha[i] = ALPHA_FAR + ALPHA_RANGE * Math.pow(depth, 1.25);
      lutDepth[i] = depth;
    }
    for (let c = 0; c < cols; c += 1) {
      colNorm[c] = cols > 1 ? (c / (cols - 1)) * 2 - 1 : 0;
      colSin[c] = Math.sin(colNorm[c] * WAVE_FREQ);
      colCos[c] = Math.cos(colNorm[c] * WAVE_FREQ);
    }
  };

  return {
    resize: build,
    draw(ctx, s, ex) {
      const { width: w, height: h } = s;
      if (w < 8 || h < 8) return;
      if (rows === 0) build(w, h);
      // Flow carries the floor; velocity adds swell. Both 0 when reduced.
      const scroll = s.flow * ROW_RATE;
      const amp = AMP + Math.abs(s.vel) * VEL_AMP;
      const slot = Math.floor(scroll);
      const frac = scroll - slot;
      const cx = w * 0.5;
      const phase = s.flow * 0.9;
      // Below this line no copy rect's feather reaches: no lookup needed.
      const open = ex.reach();
      for (let r = 0; r < rows; r += 1) {
        const fi = ((r + frac) / rows) * LUT;
        const i0 = Math.min(LUT - 1, Math.max(0, fi | 0));
        const f = fi - i0;
        const y = lerp(lutY, i0, f);
        if (y > h + 20) continue;
        const half = lerp(lutSpan, i0, f);
        const persp = lerp(lutPersp, i0, f);
        const baseA = lerp(lutAlpha, i0, f);
        const depth = lerp(lutDepth, i0, f);
        // The row's own identity walks back as the floor advances, so its
        // glyphs travel with it instead of strobing in place.
        const band = ((r - slot) & (G_BANDS - 1)) * COLS;
        const rowPhase = (r / rows) * ROW_WAVE + phase;
        const rowSin = Math.sin(rowPhase);
        const rowCos = Math.cos(rowPhase);
        const size: 0 | 1 = depth > 0.55 ? 1 : 0;
        const rampBase = depth * 4;
        for (let c = 0; c < cols; c += 1) {
          const wave = colSin[c] * rowCos + colCos[c] * rowSin;
          const gx = cx + colNorm[c] * half + wave * 10 * persp;
          if (gx < -12 || gx > w + 12) continue;
          const gy = y + wave * amp * persp;
          if (gy < horizonY || gy > h) continue;
          let a = baseA * (0.82 + 0.17 * (1 + wave));
          if (a > PEAK) a = PEAK;
          if (gy < open) a *= ex.sample(gx, gy, INSIDE);
          // Fainter than this a glyph is not seen on the ground; skipping it
          // keeps the floor inside the field's 4ms frame.
          if (a < 0.045) continue;
          const g = grain[band + c];
          const ri = Math.min(RAMP.length - 1, (rampBase + g * 2.6) | 0);
          // Hot sparkle rides the crests; ember carries the floor with a
          // thin seam of flare and gold.
          const color =
            wave > 0.74 ? HOT : g < 0.16 ? FLARE : g < 0.24 ? GOLD : EMBER;
          batch.add(ramp[ri], gx, gy, size, color, a);
        }
      }
      batch.flush(ctx);
    },
  };
}
