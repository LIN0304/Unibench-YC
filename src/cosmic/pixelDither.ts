// Ported from LIN0304/ray-blog app/cosmic-scale/motion/pixelDither.ts @42a3fb2 (same owner).
// In UniBench the level masks are written out in src/cosmic/primitives.css
// ([data-px] rules); tests/pixel-dither.test.ts checks them against
// levelMask() byte for byte, as the reference checks pixel.module.css.
// PIXEL DITHER - the DOM half of the pixel grammar: ordered-dither levels for
// the scroll reveals and the hero boot, and the mask patterns that draw them.
//
// Contract
//   level     integer 0..16 (data-px). A block at level L shows exactly the
//             cells of each 4x4 Bayer tile whose threshold index is < L, so
//             every step adds one cell per tile and a rising level never
//             turns a lit cell off. 16 = solid with NO mask (a settled page
//             carries no mask at all); 0 = invisible, drawn as opacity 0
//             rather than an empty mask, so the blocks queued below the fold
//             are skipped by paint entirely yet stay focusable.
//   reveal    revealProgress(enter, i, timing) is the same math the reveal
//             rules in cosmic-scale.module.css use for --rv (MOTION CONTRACT,
//             no-preference block); revealLevel() quantizes it. Level 0 only
//             when the progress is 0, level 16 only when it is exactly 1.
//   enter     revealEnter() is the --enter the scroll engine writes on a
//             [data-scroll-reveal] parent: its top travelling up from the
//             viewport bottom through `enterWindow` of the viewport height,
//             a window that shrinks to end at max scroll, so a reveal near
//             the end of the page is always solid once the page bottoms out.
//             CSS --rv, the clip-path fallback and data-px all derive from
//             that one value, so they cannot drift apart.
//   travel    revealTravel() is the --travel the scroll engine writes on a
//             live [data-scroll-reveal] parent (motion only): 0 while its
//             top is below the viewport bottom, 1 once its bottom has left
//             the viewport top, in TRAVEL_STEPS (1/128) steps. Unlike
//             --enter, which saturates once the block is in, it keeps
//             moving for the block's whole time on screen - the clock the
//             scroll-scrubbed loops run on.
//   exit      exitLevel(exit, slot) dithers a chapter's blocks back out as
//             its frame unpins (the section's --exit), in reading order
//             under EXIT_REVEAL: the frame line leaves first, the Next
//             handle last, so the article compiles out toward its handle.
//             The engine takes the min of the entry and exit levels.
//   groups    PIXEL_REVEAL_GROUPS keys the levelled [data-scroll-reveal]
//             parents by an explicit data-px-reveal hook (finale | module).
//   boot      the hero's [data-px-boot=slot] blocks climb the same levels
//             in pure CSS (pixel.module.css): a stepped transition from
//             @starting-style each time a block starts rendering (first
//             paint, or re-shown after display: none), slot 1 a stagger behind
//             slot 0, drawn by the bootCellMask() / bootCellOffsets()
//             layers below. No script gates or steps it: nothing here runs
//             for it at runtime.
//   tile      cells are PX (4px) squares, four per side: one tile = 16px,
//             the mask-size every level pattern is drawn at.
//   patterns  pixel.module.css hand-writes the mask data URIs so the sheet
//             stays static and hydration-safe; the generators below are the
//             source of truth and pixelDither.test.ts checks every URI in
//             the sheet against them byte for byte.
//
// Laws: pure functions, no DOM, no allocation on the per-frame path
// (revealEnter / revealTravel / revealProgress / ditherLevel / revealLevel
// / exitLevel are arithmetic only; the generators run in tests and
// tooling, never per frame). ASCII output only.

import { BAYER4, PX } from "./pixelGrammar";

/** Levels between invisible and solid; one per Bayer cell. */
export const DITHER_LEVELS = BAYER4.length;
/** Cells per tile side. */
export const TILE_CELLS = 4;
/** One 4x4 tile of PX cells, in CSS px (the mask-size of a level pattern). */
export const DITHER_TILE = PX * TILE_CELLS;
/** The attribute the scroll engine writes and pixel.module.css reads. */
export const PX_ATTR = "data-px";
/** Pre-built attribute values, so level writes never build a string. */
export const PX_LEVEL_TEXT: readonly string[] = Array.from(
  { length: DITHER_LEVELS + 1 },
  (_, level) => String(level),
);

export type RevealTiming = {
  /** enter value at which slot 0 starts to arrive. */
  readonly lead: number;
  /** extra enter each stagger slot (--i) waits. */
  readonly step: number;
  /** enter travel from first cell to solid. */
  readonly span: number;
};

// Mirrors of the --rv expressions in cosmic-scale.module.css. The unit test
// parses those rules and fails if either side drifts.
/** .sceneCopy > [data-reveal], keyed to the section's --enter. */
export const SCENE_REVEAL: RevealTiming = { lead: 0.2, step: 0.03, span: 0.4 };
/** .finaleInner[data-scroll-reveal] > *, keyed to the card's --enter (FINALE_WINDOW). */
export const FINALE_REVEAL: RevealTiming = { lead: 0, step: 0.06, span: 0.55 };
/** .opsMatrix / .signalGrid [data-scroll-reveal] modules. */
export const MODULE_REVEAL: RevealTiming = { lead: 0, step: 0.06, span: 0.6 };
/**
 * A chapter's exit compile-out, keyed to the section's --exit: slot 0 (the
 * frame line) starts leaving at 0.06 and is gone by 0.36; slot 11 (the Next
 * handle) holds solid until 0.5 and is gone by 0.8, ahead of the handoff.
 */
export const EXIT_REVEAL: RevealTiming = { lead: 0.06, step: 0.04, span: 0.3 };

/** Quantum of --travel: 128 steps over a block's whole time on screen. */
export const TRAVEL_STEPS = 128;

/** Chapter reveal blocks, queried inside each section[data-cosmic-scene]. */
export const SCENE_REVEAL_SELECTOR = "[data-reveal]";

/**
 * Entry window of a [data-scroll-reveal] parent, as a fraction of the
 * viewport height: its --enter runs 0 -> 1 while its top rises this far
 * above the viewport bottom. Dashboard modules and token panels deal in
 * over the bottom 30%.
 */
export const REVEAL_WINDOW = 0.3;
/**
 * The finale card's longer window: its title wipe (slot 2) completes with
 * the card's top at about 1 - 0.75 * 0.67 = 50% of the viewport, the title
 * a line below it, so the closing moment dithers in on screen rather than
 * under the fold.
 */
export const FINALE_WINDOW = 0.75;

export type PixelRevealGroup = {
  /** Selector a [data-scroll-reveal] parent matches to join the group. */
  readonly parent: string;
  readonly timing: RevealTiming;
  /** The parent's entry window (fraction of the viewport height). */
  readonly enterWindow: number;
};

/**
 * [data-scroll-reveal] parents whose direct children dither in, keyed by
 * the explicit data-px-reveal hook (the class names are CSS-module hashed):
 * "finale" on the finale card, "module" on the ops matrix and the signal
 * grid.
 */
export const PIXEL_REVEAL_GROUPS: readonly PixelRevealGroup[] = [
  {
    parent: '[data-px-reveal="finale"]',
    timing: FINALE_REVEAL,
    enterWindow: FINALE_WINDOW,
  },
  {
    parent: '[data-px-reveal="module"]',
    timing: MODULE_REVEAL,
    enterWindow: REVEAL_WINDOW,
  },
];

/**
 * --enter of a [data-scroll-reveal] parent whose top sits `top` px below
 * the viewport top, 0..1. `lastTop` is where that top sits at max scroll:
 * the window ends there if it would otherwise end past the bottom of the
 * page, so every reveal is complete (enter 1) once the page bottoms out.
 */
export function revealEnter(
  top: number,
  viewHeight: number,
  enterWindow: number,
  lastTop: number,
): number {
  const travel = Math.max(
    1,
    Math.min(viewHeight * enterWindow, viewHeight - lastTop),
  );
  const t = (viewHeight - top) / travel;
  return t > 0 ? (t < 1 ? t : 1) : 0;
}

/**
 * --travel of a block whose document top is `top` and height `height`, at
 * scroll position `scrollY` in a `viewHeight` viewport: 0 while the top is
 * at or below the viewport bottom, 1 once the bottom is at or above the
 * viewport top, linear between, in whole 1/TRAVEL_STEPS steps.
 */
export function revealTravel(
  top: number,
  height: number,
  scrollY: number,
  viewHeight: number,
): number {
  const t = (scrollY + viewHeight - top) / Math.max(1, height + viewHeight);
  return (
    Math.round((t > 0 ? (t < 1 ? t : 1) : 0) * TRAVEL_STEPS) / TRAVEL_STEPS
  );
}

/** Continuous arrival of stagger slot `index`, 0..1 (the CSS --rv). */
export function revealProgress(
  enter: number,
  index: number,
  timing: RevealTiming,
): number {
  const t = (enter - timing.lead - index * timing.step) / timing.span;
  return t > 0 ? (t < 1 ? t : 1) : 0;
}

/**
 * Quantizes a 0..1 progress to a dither level. The open interval (0, 1)
 * maps evenly onto 1..15, so any arrival shows at least one cell per tile
 * and only a finished arrival drops the mask. NaN reads as 0.
 */
export function ditherLevel(progress: number): number {
  if (!(progress > 0)) return 0;
  if (progress >= 1) return DITHER_LEVELS;
  return 1 + Math.floor(progress * (DITHER_LEVELS - 1));
}

export function revealLevel(
  enter: number,
  index: number,
  timing: RevealTiming,
): number {
  return ditherLevel(revealProgress(enter, index, timing));
}

/**
 * Level of chapter block `slot` while its frame unpins: 16 until its turn
 * under EXIT_REVEAL, 0 once it has left. Non-increasing in exit, and an
 * earlier slot never shows more than a later one.
 */
export function exitLevel(exit: number, slot: number): number {
  return ditherLevel(1 - revealProgress(exit, slot, EXIT_REVEAL));
}

/* ------------------------------------------------------------------ */
/* Pattern generators (tests / tooling only)                            */
/* ------------------------------------------------------------------ */

/** Is cell (x, y) lit at `level`? Cells are addressed in PX units. */
export function cellLit(x: number, y: number, level: number): boolean {
  return BAYER4[((y & 3) << 2) | (x & 3)] < level;
}

/**
 * SVG path of the lit cells of a cols x rows grid: one closed subpath per
 * horizontal run, so a solid row costs one rect whatever its length.
 */
export function cellPath(
  cols: number,
  rows: number,
  lit: (x: number, y: number) => boolean,
): string {
  let d = "";
  for (let y = 0; y < rows; y += 1) {
    let x = 0;
    while (x < cols) {
      if (!lit(x, y)) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < cols && lit(end, y)) end += 1;
      const w = (end - x) * PX;
      d += `M${x * PX} ${y * PX}h${w}v${PX}h-${w}z`;
      x = end;
    }
  }
  return d;
}

/** Crisp-edged SVG (single quotes only, so it nests in a url("...")). */
export function svgMarkup(width: number, height: number, path: string): string {
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' shape-rendering='crispEdges'><path d='${path}'/></svg>`;
}

/** CSS url() of an SVG data URI; only the angle brackets need escaping. */
export function svgUrl(markup: string): string {
  return `url("data:image/svg+xml,${markup.replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}

/**
 * The mask-image of a partial level (1..15): one 16px tile. The ends take
 * no mask - 16 is solid and 0 is opacity 0 - so they return "none".
 */
export function levelMask(level: number): string {
  if (level <= 0 || level >= DITHER_LEVELS) return "none";
  return svgUrl(
    svgMarkup(
      DITHER_TILE,
      DITHER_TILE,
      cellPath(TILE_CELLS, TILE_CELLS, (x, y) => cellLit(x, y, level)),
    ),
  );
}

// Heading wipe. One repeat-y strip carries a solid lead-in followed by a
// threshold ramp: two cell columns per level, 16 (solid) down to 1, so the
// wipe edge is an ordered-dither gradient. The strip only ever moves in
// whole tiles (16px), which keeps every cell on the element's Bayer grid:
// a cell turns on exactly once as the edge passes and never flickers.
export const WIPE_LEAD_CELLS = 64;
export const WIPE_RAMP_CELLS = 32;
/** Strip width in px (lead-in + ramp). */
export const WIPE_STRIP = (WIPE_LEAD_CELLS + WIPE_RAMP_CELLS) * PX;
/** Ramp width in px: the dithered edge. */
export const WIPE_RAMP = WIPE_RAMP_CELLS * PX;

/** Level of ramp column `col` (0 = leading, solid edge). */
export function wipeLevelAt(col: number): number {
  return DITHER_LEVELS - Math.floor((col * DITHER_LEVELS) / WIPE_RAMP_CELLS);
}

export function wipeStripMask(): string {
  const cols = WIPE_LEAD_CELLS + WIPE_RAMP_CELLS;
  const lit = (x: number, y: number) =>
    x < WIPE_LEAD_CELLS || cellLit(x, y, wipeLevelAt(x - WIPE_LEAD_CELLS));
  return svgUrl(
    svgMarkup(WIPE_STRIP, DITHER_TILE, cellPath(cols, TILE_CELLS, lit)),
  );
}

// Hero boot. Sixteen layers of one single-cell tile, layer k shifted onto
// the cell whose Bayer threshold is k; a stepped integer (--px-boot) sizes
// layer k to 0 (not drawn) until it passes k, drawing the same levels as
// the dissolve patterns. Driving the mask this way needs no `animation`, so
// the banner's and title's own loops survive.
export function bootCellMask(): string {
  return svgUrl(
    svgMarkup(
      DITHER_TILE,
      DITHER_TILE,
      cellPath(TILE_CELLS, TILE_CELLS, (x, y) => x === 0 && y === 0),
    ),
  );
}

function pxLength(value: number): string {
  return value === 0 ? "0" : `${value}px`;
}

/** mask-position of boot layer k (k = 0..15): the cell with threshold k. */
export function bootCellOffsets(): string[] {
  const offsets: string[] = [];
  for (let k = 0; k < DITHER_LEVELS; k += 1) {
    const index = BAYER4.indexOf(k);
    offsets.push(
      `${pxLength((index % TILE_CELLS) * PX)} ${pxLength(Math.floor(index / TILE_CELLS) * PX)}`,
    );
  }
  return offsets;
}
