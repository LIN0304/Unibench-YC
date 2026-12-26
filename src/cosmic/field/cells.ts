// THE CELLS OF THE BACKDROP. Everything the field and the forge draw is a
// cell of the site's honeycomb (src/space/comb.ts), lying on a side, or a
// dot. A brighter place is a fuller cell, never another shape.
//
// Two ways to paint one, for two costs. A whole world of cells (the forge,
// the 2D nebula) stamps pictures of them, each drawn once here at every size
// and colour. A handful a frame (the constellation, the near stars) is a path.

import { BACKDROP_GLYPH } from "../../lib/inks";

/** Colour rows: 0 hot, 1 gold, 2 flare, 3 ember (inks.ts BACKDROP_GLYPH). */
export const HOT = 0;
export const GOLD = 1;
export const FLARE = 2;
export const EMBER = 3;

/** The honeycomb the matter is drawn on: half a cell's width, and what that
 *  makes the step between columns and between rows, in CSS px. */
export const CELL_A = 8;
export const CELL_W = CELL_A * 1.5;
export const CELL_H = 14;
/** Sizes a cell is drawn at, smallest first (0 draws nothing). */
export const CELL_STEPS = 12;

const TALL = Math.sqrt(3) / 2;
const SPRITE = CELL_A * 2 + 2;
const SCALE = 2;

/** Adds a cell of half width `a` round (x, y) to the path being drawn. */
export function cellPath(ctx: CanvasRenderingContext2D, x: number, y: number, a: number): void {
  const h = a * TALL;
  ctx.moveTo(x + a, y);
  ctx.lineTo(x + a / 2, y + h);
  ctx.lineTo(x - a / 2, y + h);
  ctx.lineTo(x - a, y);
  ctx.lineTo(x - a / 2, y - h);
  ctx.lineTo(x + a / 2, y - h);
}

let sheet: HTMLCanvasElement | null = null;

/** Draws every size and colour once (an offscreen canvas, never in the DOM). */
export function initCells(): boolean {
  if (sheet) return true;
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  canvas.width = CELL_STEPS * SPRITE * SCALE;
  canvas.height = BACKDROP_GLYPH.length * SPRITE * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.scale(SCALE, SCALE);
  BACKDROP_GLYPH.forEach((ink, row) => {
    ctx.fillStyle = ink;
    for (let step = 1; step < CELL_STEPS; step += 1) {
      ctx.beginPath();
      // The fullest cell leaves the same thin gap as the wall's.
      const a = (CELL_A - 0.7) * (0.2 + (0.8 * step) / (CELL_STEPS - 1));
      cellPath(ctx, (step + 0.5) * SPRITE, (row + 0.5) * SPRITE, a);
      ctx.fill();
    }
  });
  sheet = canvas;
  return true;
}

/** Stamps a cell round (x, y): `full` is 0 to 1 of a whole one. */
export function stampCell(ctx: CanvasRenderingContext2D, full: number, x: number, y: number, color: number): void {
  const step = Math.min(CELL_STEPS - 1, Math.round(full * (CELL_STEPS - 1)));
  if (!sheet || step <= 0) return;
  ctx.drawImage(
    sheet,
    step * SPRITE * SCALE,
    color * SPRITE * SCALE,
    SPRITE * SCALE,
    SPRITE * SCALE,
    x - SPRITE / 2,
    y - SPRITE / 2,
    SPRITE,
    SPRITE,
  );
}

/** Where column `c`, row `r` sits: every other column is half a cell lower. */
export const cellX = (c: number) => (c + 0.5) * CELL_W;
export const cellY = (c: number, r: number) => (r + 0.5 + (c & 1) / 2) * CELL_H;
