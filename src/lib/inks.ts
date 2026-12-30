/*
 * Canvas and WebGL colours (docs/COSMIC.md, data palettes). A canvas cannot
 * read a CSS custom property per pixel, so the few colours a scene paints
 * itself live here, once, with the same values as src/cosmic/tokens.css
 * (tests/cosmic-tokens.test.ts keeps the two equal). Each page unit
 * replaces its own constants with these: the Observatory's amber and
 * ground, the galaxy's selected ring, the score stage's selection.
 */

/** The page ground: html, body and every canvas clear. */
export const GROUND = "#050403";
/** Opaque label plates on charts and canvases. */
export const PLATE = "#1a1613";
/** LOCK, the cursor: the selected mark only, always with a shape too. */
export const LOCK = "#ffe0c4";
/** The ring round the one mark that is chosen, in every map (--ember-text). */
export const CHOSEN = "#ff8f3a";
/** Informative lines a reader must see (axes, edges, baselines): ≥ 3:1. */
export const LINE_MARK = "#a35a22";
/** Missing values, "Undated", "Not surveyed". */
export const MISSING = "#8f867f";
/** What stands beside the subject of a picture: grey, and 3:1 or more. */
export const REST = "#776c64";

/**
 * The parts of a whole, when what matters is which part is which: one colour
 * each, in this order, as far as eight, and grey for the rest. Neighbours stay
 * apart for colour-blind readers too (worst pair ΔE 10.7, OKLab × 100), every
 * one clears 3:1 on a panel, and a key names them all.
 * tests/parts.test.ts checks it.
 */
export const PARTS = [
  "#f26a1b",
  "#00a888",
  "#d28e05",
  "#e24d8b",
  "#338ced",
  "#eb6263",
  "#9887ef",
  "#0aac23",
] as const;
export const PART_REST = "#776c64";
export const PART_OWN = "#cfc6be";

/** The chrome ramp, hottest first: hot, flare, ember. Never a data series. */
export const EMBER_RAMP = ["#fff6e8", "#ff8a22", "#ff7a1a"] as const;

/**
 * The simple pages paint every record in one of these, by its maker or its
 * skill: neighbours differ, and the name beside a group says which it is.
 * Each clears 3:1 on the ground.
 */
export const GLOW = [
  "#ff7a1a",
  "#ffb27d",
  "#e0520c",
  "#ff9650",
  "#c4470f",
] as const;

/**
 * Backdrop glyph colours, hottest first: hot, gold, flare, ember. Gold is
 * allowed here and in background-clip:text ink only; it never paints a
 * box, because it sits 7.9 ΔE from the cursor.
 */
export const BACKDROP_GLYPH = [
  "#fff6e8",
  "#ffb057",
  "#ff8a22",
  "#ff7a1a",
] as const;

/** "#rrggbb" → [r, g, b] in 0..1, for WebGL uniforms. */
export function inkRgb01(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
}
