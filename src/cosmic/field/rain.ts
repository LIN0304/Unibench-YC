// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/cipherRain.ts @42a3fb2
// (same owner): glyph trains falling down a 28px lane grid, one bright
// head and an exponential tail. Changed: the reference hashed letters out
// of a made-up agent vocabulary; here every column spells one real token
// the page passes in (the Journal's category names, uppercased), read top
// to bottom, so the rain only ever says words that exist on the page. Fall
// is closed-form in the flow clock (seed + speed × flow, wrapped), so the
// rain idles while the reader reads, pours when they scroll, and stands
// still under reduced motion.
//
// 22–30 columns (20 on phones), ≤ 9 glyphs each in the atlas's 13px row, so
// the words are legible as words, all blitted from the atlas.

import type { Exclusion } from "./exclusion";
import { EMBER, FLARE, GOLD, HOT, blitGlyph, glyphIndex } from "./glyphAtlas";
import type { FrameState } from "./types";
import { COMPACT_WIDTH } from "./types";
import { hash01 } from "../pixelGrammar";

export const LANE = 28;
const ROW = 16;
const COLS_MAX = 30;
const INSIDE = 0.08;
const HEAD_PEAK = 0.86;
/** Tail inks. No hot: a part-strength hot glyph reads grey on the dark
 *  ground (src/lib/inks.ts), so tails burn ember, flare and gold. */
const TONES = [EMBER, FLARE, GOLD] as const;

export type Rain = {
  resize(width: number, height: number): void;
  setTokens(tokens: readonly string[]): void;
  draw(ctx: CanvasRenderingContext2D, s: FrameState, ex: Exclusion): void;
};

export function createRain(): Rain {
  const laneX = new Float32Array(COLS_MAX);
  const speed = new Float32Array(COLS_MAX);
  const seedY = new Float32Array(COLS_MAX);
  const tail = new Uint8Array(COLS_MAX);
  const tone = new Uint8Array(COLS_MAX);
  const bright = new Uint8Array(COLS_MAX);
  const phase = new Float32Array(COLS_MAX);
  // Token glyphs, flattened: column c spells tokens[c % n].
  let glyphs = new Int16Array(0);
  let starts = new Int32Array(0);
  let lengths = new Int32Array(0);
  let cols = 0;

  const seed = (w: number) => {
    cols =
      w < COMPACT_WIDTH
        ? 20
        : Math.min(COLS_MAX, 22 + Math.floor(Math.max(0, w - 860) / 130));
    const lanes = Math.max(1, Math.floor(w / LANE));
    cols = Math.min(cols, lanes);
    for (let i = 0; i < cols; i += 1) {
      const n = i + 1;
      laneX[i] =
        (Math.floor(((i + hash01(n * 91.7)) / cols) * lanes) % lanes) * LANE +
        10;
      speed[i] = 24 + hash01(n * 53.3) * 36;
      seedY[i] = hash01(n * 191.3);
      tail[i] = 5 + Math.floor(hash01(n * 17.9) * 3.999);
      const t = hash01(n * 29.5);
      tone[i] = t < 0.2 ? 0 : t < 0.62 ? 1 : 2;
      bright[i] = i % Math.max(1, Math.ceil(cols / 5)) === 0 ? 1 : 0;
      phase[i] = hash01(n * 71.3) * Math.PI * 2;
    }
  };

  return {
    resize: (w) => seed(w),
    setTokens(tokens) {
      const words = tokens
        .map((t) => t.toUpperCase().trim())
        .filter((t) => t.length > 0);
      const flat: number[] = [];
      starts = new Int32Array(words.length);
      lengths = new Int32Array(words.length);
      words.forEach((word, i) => {
        starts[i] = flat.length;
        for (const ch of word) {
          const g = glyphIndex(ch.charCodeAt(0));
          // A character the atlas lacks is a gap, never a substitute.
          flat.push(g < 0 ? 0 : g);
        }
        lengths[i] = word.length;
      });
      glyphs = Int16Array.from(flat);
    },
    draw(ctx, s, ex) {
      const words = starts.length;
      if (words === 0 || cols === 0) return;
      const h = s.height;
      for (let i = 0; i < cols; i += 1) {
        const word = i % words;
        const len = lengths[word];
        const start = starts[word];
        const t = tail[i];
        const span = h + (t + 2) * ROW;
        const raw = seedY[i] * span + s.flow * speed[i];
        const head = ((raw % span) + span) % span;
        const headRow = Math.floor(head / ROW);
        const headA = bright[i]
          ? Math.min(
              HEAD_PEAK,
              0.6 + 0.26 * (0.5 + 0.5 * Math.sin(s.flow * 0.9 + phase[i])),
            )
          : 0.56 + 0.14 * (0.5 + 0.5 * Math.sin(s.flow * 1.3 + phase[i]));
        const gx = laneX[i];
        for (let k = 0; k <= t; k += 1) {
          const gy = head - k * ROW;
          if (gy < -ROW || gy > h) continue;
          // The glyph a row shows is fixed by the row, so the word reads
          // down the lane and the train slides over it.
          const row = headRow - k;
          const letter = glyphs[start + (((row % len) + len) % len)];
          if (letter <= 0) continue;
          // The tail fades from the head down to a third of it, so every
          // letter of the word stays legible (no pow per glyph).
          const fade = 1 - k / (t + 1);
          let alpha = k === 0 ? headA : headA * (0.3 + 0.62 * fade * fade);
          alpha *= ex.sample(gx, gy, INSIDE);
          if (alpha < 0.015) continue;
          ctx.globalAlpha = alpha;
          // The head of a bright lane burns hot; every other head is gold
          // (hot at part strength would read grey).
          const ink = k > 0 ? TONES[tone[i]] : bright[i] ? HOT : GOLD;
          blitGlyph(ctx, letter, gx, row * ROW, 1, ink);
        }
      }
      ctx.globalAlpha = 1;
    },
  };
}
