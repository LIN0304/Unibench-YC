// Shared shapes of the cosmic backdrop (docs/COSMIC.md § Backdrop; SPEC
// §2.5). Types only, so the eager host (CosmicBackdrop.tsx) can name them
// without pulling the lazy field chunk into the entry.

/** Layers the 2D field can draw, back to front. */
export type FieldLayer =
  | "stars"
  | "nebula"
  | "horizon"
  | "constellation"
  | "rain"
  | "trail";

/**
 * A beacon: one real item the page wants marked in the field (Model
 * releases: a confirmed release of the last 30 days). Its place is a pure
 * function of its id, so it never moves between visits. The canvas draws
 * no words: the page lists the same items as text.
 */
export type Beacon = { id: string };

/** The forge's real counts: rings = score dataset files, electrons = source reports. */
export type AtomCounts = { rings: number; electrons: number };

/** A copy rect the matter must stay out of, in canvas CSS pixels. */
export type Rect = { x: number; y: number; width: number; height: number };

/**
 * One frame's inputs. Every layer is a pure function of this record plus
 * its own seeded tables, and under reduced motion every clock, velocity and
 * pointer value is 0, so a frame is a pure function of size and scroll.
 */
export type FrameState = {
  /** Canvas size in CSS pixels and the backing-store ratio (≤ 1.5). */
  width: number;
  height: number;
  dpr: number;
  /** Wall seconds since the backdrop started (0 under reduced motion). */
  clock: number;
  /** Scroll-geared flow clock in seconds (0 under reduced motion). */
  flow: number;
  /** Smoothed scroll velocity, -1..1 (0 under reduced motion). */
  vel: number;
  /** Page progress 0..1, a pure function of scroll. */
  progress: number;
  /** Raw pointer in canvas CSS pixels; pointerIn is false off the canvas. */
  pointerX: number;
  pointerY: number;
  pointerIn: boolean;
  reduced: boolean;
  /** Narrower than 860px: phone counts and the forge behind the copy. */
  compact: boolean;
  frame: number;
};

/** Narrower than this, layers run their phone counts. */
export const COMPACT_WIDTH = 860;

/** A feather lookup: 1 in the open field, down to `inside` under copy. */
export type Feather = (x: number, y: number, inside: number) => number;

/**
 * Something drawn in the nebula's slot, between the stars and the horizon
 * (the forge). It draws straight onto the field's context, already scaled
 * to CSS pixels; returns false when it drew nothing.
 */
export type CompositeLayer = {
  draw(
    ctx: CanvasRenderingContext2D,
    state: FrameState,
    feather: Feather,
  ): boolean;
  /** Repaints on the next draw: the copy rects moved (they are passed in). */
  invalidate?(rects?: readonly Rect[]): void;
};
