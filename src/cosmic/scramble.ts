// Ported from LIN0304/ray-blog app/cosmic-scale/interactions/scramble.ts @42a3fb2 (same owner).
// GLYPH TEXT - pure frame generators for the scramble / decode text effects,
// plus the ASCII readout sanitizer the target-lock chip speaks through.
//
// Contract:
//   - A frame is a pure function of (original, t, rng, profile). The runtime
//     passes Math.random (inside effects, never during render); tests pass a
//     seeded generator. t is normalised effect time, clamped to 0..1.
//   - Length is preserved and every character that is not an ASCII letter or
//     digit (spaces, punctuation, anything non-ASCII) passes through
//     untouched. In a monospace face that keeps the run's width exact, and it
//     keeps every punctuation-driven line-break opportunity where it was.
//   - t >= 1 returns the original string itself: an effect always lands on
//     exactly the text it started from.
//   - Resolution sweeps left to right. Each glyph "flickers in" (alternates
//     between noise and its true form with rising probability) over a short
//     window before it locks, so the front reads as a decode, not a wipe.
//   - Noise takes the case of the letter it replaces, so mixed-case display
//     type keeps its silhouette while it churns.
//
// Profiles:
//   SCRAMBLE  hover / focus feedback on short single-line labels: every
//             glyph is noise at t = 0 (instant response), then resolves.
//   DECODE    cinematic heading decode: a corruption front sweeps the resting
//             title into noise first, then the resolve front chases it, so
//             t = 0 is the untouched title and the effect never pops.
//
// Alphabets: SCRAMBLE uses the full instrument set. DECODE drops "%", "+",
// ":" and "/": those are numeric-affix / infix / solidus classes in the
// Unicode line-breaking algorithm (UAX #14), and "/" in particular opens a
// break opportunity after itself. Decode runs on wrapping display headings
// (text-wrap: balance), where a new mid-word break could reflow the title
// mid-effect; every glyph left in DECODE_GLYPHS is class AL or NU, which
// never breaks against a neighbouring letter or digit.
//
// Allocation: one string per call (the frame itself). Callers quantise calls
// to a tick rate, so this is a rare text change, not per-frame garbage.

export type GlyphProfile = {
  /** Noise alphabet (ASCII only). */
  readonly glyphs: string;
  /** Corruption front: 0 = everything is noise at t = 0, else the front
   *  reaches the last glyph at t = corrupt. */
  readonly corrupt: number;
  /** The first glyph locks at t = lockStart ... */
  readonly lockStart: number;
  /** ... and the last at t = lockStart + lockSpan (before jitter). */
  readonly lockSpan: number;
  /** Flicker-in window before a glyph locks, in normalised time. */
  readonly flicker: number;
  /** Per-glyph stagger, +-jitter / 2, from a stable hash of the index. */
  readonly jitter: number;
};

export const SCRAMBLE_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%*+=:/<>_";
export const DECODE_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#*=<>_";

// lockStart + lockSpan + jitter / 2 < 1 for both, so every glyph has locked
// before t reaches 1 and the final ticks already read as the true text.
// SCRAMBLE also keeps lockStart - jitter / 2 - flicker > 0: no flicker
// window is open at t = 0, so the first frame is pure noise.
export const SCRAMBLE_PROFILE: GlyphProfile = {
  glyphs: SCRAMBLE_GLYPHS,
  corrupt: 0,
  lockStart: 0.2,
  lockSpan: 0.7,
  flicker: 0.16,
  jitter: 0.06,
};

export const DECODE_PROFILE: GlyphProfile = {
  glyphs: DECODE_GLYPHS,
  corrupt: 0.22,
  lockStart: 0.28,
  lockSpan: 0.62,
  flicker: 0.14,
  jitter: 0.08,
};

const KIND_NONE = 0;
const KIND_UPPER = 1;
const KIND_LOWER = 2;
const KIND_DIGIT = 3;

function glyphKind(code: number): number {
  if (code >= 65 && code <= 90) return KIND_UPPER;
  if (code >= 97 && code <= 122) return KIND_LOWER;
  if (code >= 48 && code <= 57) return KIND_DIGIT;
  return KIND_NONE;
}

// Stable 0..1 hash of a glyph index (Knuth multiplicative on 32 bits): the
// stagger must not re-roll between frames or the resolve front would jitter.
function hash01(index: number): number {
  return (Math.imul(index + 1, 0x9e3779b1) >>> 0) / 4294967296;
}

// Reused between calls; only the final join allocates.
const scratch: string[] = [];

/** One frame of a glyph effect. Pure given `rng`; see the module contract. */
export function glyphFrame(
  original: string,
  t: number,
  rng: () => number,
  profile: GlyphProfile,
): string {
  if (t >= 1) return original;
  const length = original.length;
  if (length === 0) return original;
  const time = t > 0 ? t : 0;
  const last = length > 1 ? length - 1 : 1;
  const glyphs = profile.glyphs;
  const glyphCount = glyphs.length;
  scratch.length = length;

  for (let i = 0; i < length; i += 1) {
    const kind = glyphKind(original.charCodeAt(i));
    const source = original[i];
    if (kind === KIND_NONE) {
      scratch[i] = source;
      continue;
    }
    const u = i / last;
    const lockAt =
      profile.lockStart +
      u * profile.lockSpan +
      (hash01(i) - 0.5) * profile.jitter;
    const corrupted = profile.corrupt <= 0 || time > u * profile.corrupt;
    if (time >= lockAt || !corrupted) {
      scratch[i] = source;
      continue;
    }
    const open = lockAt - profile.flicker;
    if (time > open && rng() < (time - open) / profile.flicker) {
      scratch[i] = source;
      continue;
    }
    const pick = Math.min(glyphCount - 1, Math.floor(rng() * glyphCount));
    const glyph = glyphs[pick];
    scratch[i] = kind === KIND_LOWER ? glyph.toLowerCase() : glyph;
  }

  const frame = scratch.join("");
  scratch.length = 0;
  return frame;
}

/** Hover / focus label scramble (~450ms at the call site). */
export function scrambleFrame(
  original: string,
  t: number,
  rng: () => number,
): string {
  return glyphFrame(original, t, rng, SCRAMBLE_PROFILE);
}

/** Cinematic heading decode (~800ms at the call site). */
export function decodeFrame(
  original: string,
  t: number,
  rng: () => number,
): string {
  return glyphFrame(original, t, rng, DECODE_PROFILE);
}

/**
 * Readout token for instrument labels: uppercase ASCII words joined by "_",
 * at most `maxWords` whole words within `maxLength` characters (a single
 * over-long word is cut). Everything outside [A-Z0-9] is a separator, so
 * the result is always plain ASCII whatever the source text holds.
 */
export function readoutToken(
  text: string,
  maxWords = 2,
  maxLength = 18,
): string {
  const words = text.toUpperCase().split(/[^A-Z0-9]+/);
  let out = "";
  let taken = 0;
  for (const word of words) {
    if (word === "") continue;
    if (taken >= maxWords) break;
    const next = out === "" ? word : `${out}_${word}`;
    if (next.length > maxLength) {
      if (out === "") out = word.slice(0, maxLength);
      break;
    }
    out = next;
    taken += 1;
  }
  return out;
}
