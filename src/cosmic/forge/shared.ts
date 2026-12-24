// What the forge's two halves share: the main-thread client (runtime.ts,
// which paints the glyphs) and the worker that owns the WebGL context and
// renders the world (worker.ts + scene.ts). Constants, the drawn atom's
// counts and the message shapes only: nothing here imports three or
// touches the DOM, so both sides can import it.

import type { AtomCounts } from "../field/types";

export type { AtomCounts } from "../field/types";

/** The glyph ramp, dimmest first (the space draws nothing). */
export const RAMP = " .':-~=+*#%@";
/** One world texel per character cell of this many CSS px. */
export const CELL_W = 8;
export const CELL_H = 14;
/**
 * The world turns in instrument steps: it is rendered and read back only
 * when the flow clock crosses a 1/WORLD_STEPS s step (3 a second at rest,
 * more as scroll surges the flow).
 */
export const WORLD_STEPS = 12;
// The atom's caps and drawn counts live with the field (field/atom.ts), so
// the 2D stand-in draws exactly the atom the forge draws.
export { ELECTRONS_MAX, RINGS_MAX, drawnAtom } from "../field/atom";
/** World radius that holds the outermost ring (see scene.ts ringRadius). */
export const ATOM_RADIUS = 4;

/** How the world is framed: its cell grid and where the atom sits. */
export type ForgeView = {
  cols: number;
  rows: number;
  /** Narrower than 860px (phones): half the nebula. */
  compact: boolean;
  /** The atom's centre, as a fraction of the band height (0 top, 1 bottom). */
  centerY: number;
  /** The outermost ring's radius, in cell rows. */
  atomRows: number;
};

/** Main thread → worker. */
export type ToWorker =
  | { type: "init"; atom: AtomCounts }
  | {
      type: "render";
      id: number;
      step: number;
      progress: number;
      view: ForgeView;
      /** A spent readback buffer handed back for reuse (transferred), or null. */
      buffer: ArrayBuffer | null;
    }
  | { type: "dispose" };

/** Worker → main thread. */
export type FromWorker =
  | { type: "ready"; contexts: number; buildMs: number }
  | { type: "fail"; reason: string }
  | {
      type: "frame";
      id: number;
      step: number;
      cols: number;
      rows: number;
      /** cols × rows RGBA, GL row order (bottom-up), linear light. */
      pixels: ArrayBuffer;
      renderMs: number;
    }
  | { type: "lost" };
