// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/glyphAtlas.ts @42a3fb2
// (same owner).
//
// GLYPH ATLAS. Every glyph the 2D field draws is blitted from one atlas
// built once: no fillText in a frame loop. Rows are size × colour; colours
// are the backdrop glyph ramp of src/lib/inks.ts (hot, gold, flare, ember),
// the only place gold may paint besides display ink. Cream is the cursor
// and is never in the atlas.
//
// The atlas is drawn in IBM Plex Mono once the face is ready (the caller
// awaits it), so a frame is the same on every load: a frame drawn before
// and after the font arrived would differ, and the reduced-motion frame
// must be byte-identical for the same inputs.

import { BACKDROP_GLYPH } from "../../lib/inks";

/** Ramp glyphs, uppercase words (rain tokens), digits and frame glyphs. */
export const GLYPH_CHARSET =
  " .':-~=+*#%@ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>_|[]()&!?,";
/** Colour rows: 0 hot, 1 gold, 2 flare, 3 ember (inks.ts BACKDROP_GLYPH). */
export const GLYPH_COLORS = BACKDROP_GLYPH;
export const HOT = 0;
export const GOLD = 1;
export const FLARE = 2;
export const EMBER = 3;

export const GLYPH_SIZES = [10, 13] as const;
export const GLYPH_CELL_W = [7, 9] as const;
export const GLYPH_CELL_H = [13, 16] as const;
const CELL_W = 9;
const ATLAS_SCALE = 2;
export const GLYPH_FONT = '"IBM Plex Mono", ui-monospace, Menlo, monospace';

const charIndex = new Int16Array(128).fill(-1);
for (let i = 0; i < GLYPH_CHARSET.length; i += 1)
  charIndex[GLYPH_CHARSET.charCodeAt(i)] = i;

let atlas: HTMLCanvasElement | null = null;
const rowY: number[] = [];

/** Builds the atlas once (an offscreen canvas, never in the DOM). */
export function initGlyphAtlas(): boolean {
  if (atlas) return true;
  if (typeof document === "undefined") return false;
  let total = 0;
  for (let size = 0; size < GLYPH_SIZES.length; size += 1)
    for (let color = 0; color < GLYPH_COLORS.length; color += 1) {
      rowY.push(total);
      total += GLYPH_CELL_H[size];
    }
  const canvas = document.createElement("canvas");
  canvas.width = GLYPH_CHARSET.length * CELL_W * ATLAS_SCALE;
  canvas.height = total * ATLAS_SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.scale(ATLAS_SCALE, ATLAS_SCALE);
  ctx.textBaseline = "top";
  let row = 0;
  for (let size = 0; size < GLYPH_SIZES.length; size += 1) {
    ctx.font = `400 ${GLYPH_SIZES[size]}px ${GLYPH_FONT}`;
    for (let color = 0; color < GLYPH_COLORS.length; color += 1) {
      ctx.fillStyle = GLYPH_COLORS[color];
      for (let i = 0; i < GLYPH_CHARSET.length; i += 1)
        ctx.fillText(GLYPH_CHARSET[i], i * CELL_W + 1, rowY[row] + 1);
      row += 1;
    }
  }
  atlas = canvas;
  return true;
}

// RECT GLYPHS. The low end of the ramp (. : - = +) and the two marks the
// floor and the web use most (* #) are drawn as a few fillRects at the ink
// of the atlas glyph (measured from the Plex Mono atlas at both sizes, CSS
// px inside the cell) instead of a drawImage: a rect costs about an eighth
// of a blit from a canvas, and these glyphs are most of what the horizon,
// the constellation and the forge's haze draw, which kept the field over
// its 4ms-a-frame budget under a 4× CPU throttle. The shapes sit on the
// same PX-crisp grid the rest of the field uses; * and # are drawn upright
// (the font's # leans a pixel), which reads the same at backdrop alpha.
const SHAPES: Record<string, readonly [number[], number[]]> = {
  //      size 0 (10px)                 size 1 (13px)
  ".": [
    [3, 8, 2, 1],
    [4, 9, 2, 3],
  ],
  ":": [
    [3, 3, 2, 2, 3, 8, 2, 1],
    [4, 4, 2, 3, 4, 9, 2, 3],
  ],
  "-": [
    [3, 5, 2, 2],
    [3, 7, 4, 1],
  ],
  "=": [
    [2, 4, 4, 1, 2, 6, 4, 1],
    [2, 5, 6, 2, 2, 8, 6, 1],
  ],
  "+": [
    [3, 4, 2, 4, 2, 5, 4, 1],
    [4, 4, 2, 7, 2, 7, 6, 1],
  ],
  "*": [
    [3, 3, 2, 4, 1, 5, 6, 1, 2, 7, 1, 1, 5, 7, 1, 1],
    [4, 4, 2, 5, 1, 6, 7, 1, 2, 9, 2, 1, 6, 9, 1, 1],
  ],
  "#": [
    [3, 1, 1, 8, 5, 1, 1, 8, 1, 4, 6, 1, 1, 6, 6, 1],
    [3, 2, 1, 10, 5, 2, 1, 10, 1, 5, 7, 1, 1, 8, 7, 1],
  ],
};
const shapeOf: (Int8Array | null)[][] = [[], []];
for (let i = 0; i < GLYPH_CHARSET.length; i += 1) {
  const shape = SHAPES[GLYPH_CHARSET[i]];
  shapeOf[0][i] = shape ? Int8Array.from(shape[0]) : null;
  shapeOf[1][i] = shape ? Int8Array.from(shape[1]) : null;
}

// GLYPH CACHES. The forge and the 2D nebula paint a glyph pass into an
// offscreen canvas a slice at a time, then show it. A 2D canvas records
// draw calls and rasterises them later, all at once: when the recording
// grows past the browser's limit, or when the canvas is first drawn
// somewhere. A whole pass (thousands of glyphs) rasterised in one go took
// 15-28 ms of one frame here, ~4× that on a busy machine, so a pass's
// slices settle as they go: settleCache() makes the canvas rasterise what
// it has recorded so far (a one-pixel read), inside the slice's own time
// budget. The caches are read back that way on purpose, hence
// willReadFrequently (CPU-backed: no GPU readback per settle).
export const CACHE_CONTEXT: CanvasRenderingContext2DSettings = {
  willReadFrequently: true,
};

/** Rasterises a glyph cache's recorded draws now (see GLYPH CACHES). */
export function settleCache(ctx: CanvasRenderingContext2D): void {
  ctx.getImageData(0, 0, 1, 1);
}

/** Atlas index of a character code, or -1 when the atlas lacks it. */
export const glyphIndex = (code: number) => (code < 128 ? charIndex[code] : -1);

/** Draws atlas glyph `index` with its top-left at (x, y), whole pixels. */
export function blitGlyph(
  ctx: CanvasRenderingContext2D,
  index: number,
  x: number,
  y: number,
  size: 0 | 1,
  color: number,
): void {
  if (!atlas || index <= 0) return; // 0 is the space: nothing to draw
  const shape = shapeOf[size][index];
  if (shape) {
    const gx = x | 0;
    const gy = y | 0;
    ctx.fillStyle = GLYPH_COLORS[color];
    for (let r = 0; r < shape.length; r += 4)
      ctx.fillRect(
        gx + shape[r],
        gy + shape[r + 1],
        shape[r + 2],
        shape[r + 3],
      );
    return;
  }
  const h = GLYPH_CELL_H[size];
  ctx.drawImage(
    atlas,
    index * CELL_W * ATLAS_SCALE,
    rowY[size * GLYPH_COLORS.length + color] * ATLAS_SCALE,
    CELL_W * ATLAS_SCALE,
    h * ATLAS_SCALE,
    x | 0,
    y | 0,
    CELL_W,
    h,
  );
}

// GLYPH BATCH. A layer that draws hundreds of glyphs a frame (the horizon
// floor, the constellation) adds them to a batch and flushes it once: the
// glyphs are grouped by colour and by alpha (quantised to ALPHA_LEVELS
// steps, finer than the eye separates at backdrop alpha), so each group
// sets one fillStyle and one globalAlpha and then only fills its rects.
// Measured on the software canvas the specs run on (one frame per
// animation frame, 1×): a fillRect costs about 0.15 µs, a fillStyle or
// globalAlpha change about 0.05 µs more each, a path rect plus a fill per
// group no less than a fillRect, and a drawImage about 1.5 µs (40 µs for the
// first in a frame), so a frame's cost is its count of primitives and state
// changes (SPEC §2.5: ≤ 4 ms of script a frame under a 4× CPU throttle).
// Glyphs without a rect shape are blitted from the atlas inside their
// group. No allocation per frame: the batch's arrays are sized once.
export const ALPHA_LEVELS = 32;
const KEYS = GLYPH_COLORS.length * (ALPHA_LEVELS + 1);

export type GlyphBatch = {
  /** Queues glyph `index` at (x, y) in colour row `color` at `alpha`. */
  add(
    index: number,
    x: number,
    y: number,
    size: 0 | 1,
    color: number,
    alpha: number,
  ): void;
  /** Draws every queued glyph and empties the batch. */
  flush(ctx: CanvasRenderingContext2D): void;
};

export function createGlyphBatch(max: number): GlyphBatch {
  const gx = new Int16Array(max);
  const gy = new Int16Array(max);
  const gi = new Int16Array(max);
  const gs = new Uint8Array(max);
  const gk = new Uint16Array(max);
  const order = new Uint16Array(max);
  const starts = new Uint16Array(KEYS + 1);
  let n = 0;
  return {
    add(index, x, y, size, color, alpha) {
      if (n >= max || index <= 0) return;
      const level = Math.round((alpha > 1 ? 1 : alpha) * ALPHA_LEVELS);
      if (level <= 0) return;
      gx[n] = x | 0;
      gy[n] = y | 0;
      gi[n] = index;
      gs[n] = size;
      gk[n] = color * (ALPHA_LEVELS + 1) + level;
      n += 1;
    },
    flush(ctx) {
      if (n === 0 || !atlas) {
        n = 0;
        return;
      }
      // Counting sort by group key.
      starts.fill(0);
      for (let k = 0; k < n; k += 1) starts[gk[k] + 1] += 1;
      for (let k = 1; k <= KEYS; k += 1) starts[k] += starts[k - 1];
      for (let k = 0; k < n; k += 1) order[starts[gk[k]]++] = k;
      let key = -1;
      let color = -1;
      for (let o = 0; o < n; o += 1) {
        const k = order[o];
        if (gk[k] !== key) {
          key = gk[k];
          const c = (key / (ALPHA_LEVELS + 1)) | 0;
          if (c !== color) {
            color = c;
            ctx.fillStyle = GLYPH_COLORS[c];
          }
          ctx.globalAlpha = (key - c * (ALPHA_LEVELS + 1)) / ALPHA_LEVELS;
        }
        const size = gs[k] as 0 | 1;
        const shape = shapeOf[size][gi[k]];
        if (shape) {
          const x = gx[k];
          const y = gy[k];
          for (let r = 0; r < shape.length; r += 4)
            ctx.fillRect(
              x + shape[r],
              y + shape[r + 1],
              shape[r + 2],
              shape[r + 3],
            );
        } else blitGlyph(ctx, gi[k], gx[k], gy[k], size, color);
      }
      ctx.globalAlpha = 1;
      n = 0;
    },
  };
}
