// Ported from LIN0304/ray-blog app/cosmic-scale/fx/pixelGrammar.ts and
// app/cosmic-scale (its glyph-text helper) @42a3fb2 (same owner).
//
// The cosmic layers' only noise sources. Layouts, backdrops and glyph
// effects must look the same on every load and in every test, so nothing
// under src/cosmic/** or src/lib/lineageLayout.ts calls Math.random: a
// position, a scatter point or a flicker is a pure function of a number or
// a string id. All three return a value in [0, 1).

export { hash01 } from "./pixelGrammar";

/**
 * Stable hash of an integer index (Knuth multiplicative on 32 bits), the
 * one the original used for its per-glyph stagger. Unlike hash01 it never
 * touches floating-point trigonometry, so it is identical on every engine.
 */
export function hashIndex01(index: number): number {
  return (Math.imul(index + 1, 0x9e3779b1) >>> 0) / 4294967296;
}

/**
 * Stable hash of a string id (FNV-1a, 32 bits): a family id or a model id
 * gives the same value on every load, so a layout keyed on ids never
 * reshuffles between visits.
 */
export function hashString01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}
