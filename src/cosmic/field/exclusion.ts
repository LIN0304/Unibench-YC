// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/exclusion.ts @42a3fb2
// (same owner). The reference kept one module-level rect list for its one
// fixed canvas; a UniBench backdrop lives inside a page band, so each
// backdrop owns its own list.
//
// THE READING CONTRACT. Copy on a story band sits over the field, so the
// matter has to give way: every element the page marks [data-fx-exclude]
// becomes a rect (at most MAX_RECTS). Two mechanisms keep it readable:
//   - feather: each layer multiplies its alpha by sample(x, y, insideMult),
//     1 far from copy, easing (smoothstep over FEATHER px) down to the
//     layer's insideMult inside the padded rect, so matter thins as it
//     nears copy instead of stopping at a hard edge;
//   - cap: after every layer has drawn, cap(ctx) multiplies the canvas's own
//     alpha inside the unpadded rects by CAP_ALPHA (destination-out at
//     1 - CAP_ALPHA), so the matter under a copy rect is at most .12 opaque
//     whatever a layer drew. All the rects are one path filled once, so
//     each covered pixel is capped exactly once.
//     The cap is the guarantee the tests sample; the feather is the look.

import type { Rect } from "./types";

export const MAX_RECTS = 8;
/** Padding around a copy rect before the feather starts (CSS px). */
export const RECT_PAD = 16;
/** Width of the feather outside the padded rect (CSS px). */
export const FEATHER = 48;
/** Alpha ceiling of the matter under a copy rect (SPEC §8 U2, criterion 8). */
export const CAP_ALPHA = 0.12;
// .884, not .88: canvas alpha is 8-bit, and .88 rounds to 224/255, which
// would keep 31/255 (.1216) of an opaque pixel; 225/255 keeps 30/255.
const CAP_FILL = `rgba(0,0,0,${(1 - CAP_ALPHA + 0.004).toFixed(3)})`;

export type Exclusion = {
  set(rects: readonly Rect[]): void;
  count(): number;
  /** Alpha multiplier at (x, y): 1 in the open field, insideMult in copy. */
  sample(x: number, y: number, insideMult: number): number;
  /**
   * The first y below which no rect's feather reaches (sample is 1 there
   * for every x); -Infinity without rects. Layers drawn low in the band
   * (the horizon floor) skip the lookup under it.
   */
  reach(): number;
  /** True when a w×h box at (x, y) touches no padded rect. */
  clear(x: number, y: number, w: number, h: number): boolean;
  /** Caps the canvas alpha inside every unpadded rect at CAP_ALPHA. */
  cap(ctx: CanvasRenderingContext2D): void;
};

export function createExclusion(): Exclusion {
  // x, y, w, h of the padded rect, then x, y, w, h of the copy itself.
  const rects = new Float32Array(MAX_RECTS * 8);
  let n = 0;
  let reach = Number.NEGATIVE_INFINITY;
  return {
    set(list) {
      n = Math.min(MAX_RECTS, list.length);
      for (let i = 0; i < n; i += 1) {
        const r = list[i];
        const o = i * 8;
        rects[o] = r.x - RECT_PAD;
        rects[o + 1] = r.y - RECT_PAD;
        rects[o + 2] = r.width + RECT_PAD * 2;
        rects[o + 3] = r.height + RECT_PAD * 2;
        rects[o + 4] = r.x;
        rects[o + 5] = r.y;
        rects[o + 6] = r.width;
        rects[o + 7] = r.height;
      }
      reach = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < n; i += 1)
        reach = Math.max(reach, rects[i * 8 + 1] + rects[i * 8 + 3] + FEATHER);
    },
    count: () => n,
    reach: () => reach,
    sample(x, y, insideMult) {
      let mult = 1;
      for (let i = 0; i < n; i += 1) {
        const o = i * 8;
        const rx = rects[o];
        const ry = rects[o + 1];
        const dx = Math.max(rx - x, 0, x - (rx + rects[o + 2]));
        const dy = Math.max(ry - y, 0, y - (ry + rects[o + 3]));
        if (dx === 0 && dy === 0) {
          if (insideMult < mult) mult = insideMult;
          continue;
        }
        if (dx >= FEATHER || dy >= FEATHER) continue;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist >= FEATHER) continue;
        const t = dist / FEATHER;
        const m = insideMult + (1 - insideMult) * t * t * (3 - 2 * t);
        if (m < mult) mult = m;
      }
      return mult;
    },
    clear(x, y, w, h) {
      for (let i = 0; i < n; i += 1) {
        const o = i * 8;
        if (
          x < rects[o] + rects[o + 2] &&
          x + w > rects[o] &&
          y < rects[o + 1] + rects[o + 3] &&
          y + h > rects[o + 1]
        )
          return false;
      }
      return true;
    },
    cap(ctx) {
      if (n === 0) return;
      // destination-out with alpha 1 - CAP_ALPHA keeps CAP_ALPHA of what is
      // under the shape and leaves every pixel outside it alone, so no clip
      // (and no save/restore) is needed. The rects are one path filled once
      // with the non-zero rule: where two rects overlap, the pixel is still
      // capped exactly once.
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = CAP_FILL;
      ctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const o = i * 8;
        // One whole CSS pixel outward, so no half-covered edge pixel (the
        // backing store runs at up to 1.5 device pixels per CSS pixel)
        // keeps more than the cap.
        const x = Math.floor(rects[o + 4]) - 1;
        const y = Math.floor(rects[o + 5]) - 1;
        const w = Math.ceil(rects[o + 4] + rects[o + 6]) + 1 - x;
        const h = Math.ceil(rects[o + 5] + rects[o + 7]) + 1 - y;
        ctx.rect(x, y, w, h);
      }
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    },
  };
}
