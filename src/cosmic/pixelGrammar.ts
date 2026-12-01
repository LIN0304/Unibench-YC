// Ported from LIN0304/ray-blog app/cosmic-scale/fx/pixelGrammar.ts @42a3fb2 (same owner).
// PIXEL GRAMMAR - the one vocabulary every pixel layer speaks, so the DOM
// dither reveals, the canvas numerals / trail / sort, the 3D pixel storm
// and the probe sprite read as a single system rather than five effects.
//
//   unit     PX = 4 CSS px. Canvas blocks snap to a PX grid in screen space;
//            display-scale pixels (numerals) use whole multiples of PX.
//   dither   4x4 Bayer ordered dither. bayerAt(x, y) returns the cell's
//            threshold in [0, 1); a block is lit when level > threshold.
//   palette  the ember ramp plus white-hot, as pre-built rgb() strings;
//            brightness always rides globalAlpha, never new strings.
//   motion   positions snap to the grid every frame (stepped, never
//            tweened sub-pixel); time-based flicker stays <= 6 steps/s;
//            everything scroll-keyed is a pure function of scroll.
//   lines    pxWalk is the one grid line walk (8-connected Bresenham, both
//            ends inclusive) every layer draws a pixel line with: the
//            trail's strokes and spark streaks, the starfield's ember
//            streaks. It writes cells into caller-owned typed arrays.
//   laws     reduced motion renders the settled frame (no trails, no
//            glitch, no dissolves); no Math.random - hash01 only; no
//            per-frame allocation.

export const PX = 4;

// Classic 4x4 Bayer matrix, row-major, values 0..15.
export const BAYER4: readonly number[] = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
];

/** Ordered-dither threshold for grid cell (x, y), in [0, 1). */
export function bayerAt(x: number, y: number): number {
  return BAYER4[(((y & 3) << 2) | (x & 3)) >>> 0] / 16;
}

/** Snaps a coordinate to the pixel grid (default unit PX). */
export function snap(value: number, unit = PX): number {
  return Math.round(value / unit) * unit;
}

/** Deterministic hash in [0, 1) - the pixel layers' only noise source. */
export function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export const PIXEL_RGB = {
  hot: "rgb(255,246,232)",
  cream: "rgb(255,208,138)",
  gold: "rgb(255,176,87)",
  flare: "rgb(255,138,34)",
  ember: "rgb(255,122,26)",
  ink: "rgb(14,8,4)",
} as const;

/** Cooling ramp for decaying pixels: index 0 is hottest. */
export const PIXEL_COOLING: readonly string[] = [
  PIXEL_RGB.hot,
  PIXEL_RGB.cream,
  PIXEL_RGB.gold,
  PIXEL_RGB.flare,
  PIXEL_RGB.ember,
];

/** Caller-owned cell buffers a grid walk writes into (allocate once). */
export type PxWalkCells = { x: Int32Array; y: Int32Array };

/** Cells on the walk from (x0, y0) to (x1, y1), both ends included. */
export function pxWalkLength(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  return (dx > dy ? dx : dy) + 1;
}

/**
 * 8-connected grid line walk (Bresenham) from cell (x0, y0) to (x1, y1),
 * both inclusive, in walk order: consecutive cells touch by an edge or a
 * corner, and no cell repeats. Cells from walk index `skip` on are written
 * into `out` (as many as it holds); returns how many were written. Integer
 * cells in, integer cells out; no allocation.
 */
export function pxWalk(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  out: PxWalkCells,
  skip = 0,
): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  const steps = dx > dy ? dx : dy;
  const cap = out.x.length < out.y.length ? out.x.length : out.y.length;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  let written = 0;
  for (let i = 0; i <= steps; i += 1) {
    if (i >= skip) {
      if (written >= cap) break;
      out.x[written] = x;
      out.y[written] = y;
      written += 1;
    }
    if (i === steps) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return written;
}

// --- pixel numeral font ------------------------------------------------------
// Ported from LIN0304/ray-blog app/cosmic-scale/fx/pixelNumerals.ts (the font
// section only) @42a3fb2 (same owner). The reference draws its numeral on a
// canvas; UniBench draws it as a CSS grid of cells (<PixelNumeral>, U1). Both
// read this table, and numeralCells() lays a whole number out from it.

// --- font -----------------------------------------------------------------

export const GLYPH_COLS = 5;
export const GLYPH_ROWS = 7;
const SLOT_STRIDE = GLYPH_COLS + 1;
/** Columns of a two-digit numeral: digit, one blank column, digit. */
export const NUMERAL_COLS = SLOT_STRIDE + GLYPH_COLS;

// HD44780-style 5x7 digits (the LCD character ROM set, slashed zero), one
// 5-bit row per entry, most significant bit = left column.
export const DIGIT_FONT: readonly number[] = [
  // 0
  0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110,
  // 1
  0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110,
  // 2
  0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111,
  // 3
  0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110,
  // 4
  0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010,
  // 5
  0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110,
  // 6
  0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110,
  // 7
  0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000,
  // 8
  0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110,
  // 9
  0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100,
];

/** True when the digit's glyph lights cell (col, row); false off-glyph. */
export function digitBit(digit: number, col: number, row: number): boolean {
  if (
    digit < 0 ||
    digit > 9 ||
    col < 0 ||
    col >= GLYPH_COLS ||
    row < 0 ||
    row >= GLYPH_ROWS
  )
    return false;
  return (
    ((DIGIT_FONT[digit * GLYPH_ROWS + row] >> (GLYPH_COLS - 1 - col)) & 1) === 1
  );
}

/** Number of lit blocks in a digit's glyph. */
export function digitBlockCount(digit: number): number {
  let count = 0;
  for (let row = 0; row < GLYPH_ROWS; row += 1) {
    for (let col = 0; col < GLYPH_COLS; col += 1)
      if (digitBit(digit, col, row)) count += 1;
  }
  return count;
}

/**
 * Lit cells of a number written in pixel digits, row-major over
 * `digits * (GLYPH_COLS + 1) - 1` columns and GLYPH_ROWS rows: one
 * blank column between digits. A number with fewer digits than `minDigits`
 * is padded with leading zeros (the ghosted zero is the caller's to dim).
 * Only whole non-negative numbers have a pixel form; anything else is null
 * and the caller prints text instead.
 */
export function numeralCells(value: number, minDigits = 2): boolean[][] | null {
  if (!Number.isInteger(value) || value < 0) return null;
  const text = String(value).padStart(minDigits, "0");
  const cols = text.length * SLOT_STRIDE - 1;
  const rows: boolean[][] = [];
  for (let row = 0; row < GLYPH_ROWS; row += 1) {
    const line: boolean[] = [];
    for (let col = 0; col < cols; col += 1) {
      const slot = Math.floor(col / SLOT_STRIDE);
      const within = col % SLOT_STRIDE;
      line.push(
        within < GLYPH_COLS && digitBit(Number(text[slot]), within, row),
      );
    }
    rows.push(line);
  }
  return rows;
}
