// Ported from LIN0304/ray-blog app/cosmic-scale/interactions/scramble.test.ts
// @42a3fb2 (same owner): the glyph-frame and readout-token tests, unchanged.
// The spring and DOM-runtime tests stay behind with useInteractions.ts,
// which UniBench does not port (U1 writes its own decode and scramble
// hooks against these pure frames).
import { describe, expect, it } from "vitest";
import {
  DECODE_GLYPHS,
  DECODE_PROFILE,
  type GlyphProfile,
  SCRAMBLE_GLYPHS,
  SCRAMBLE_PROFILE,
  decodeFrame,
  glyphFrame,
  readoutToken,
  scrambleFrame,
} from "../src/cosmic/scramble";

// mulberry32: a tiny seeded generator, so every frame below is reproducible.
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLES = [
  "Cosmic Scale",
  "Boot Sequence",
  "PROFILE BOOT SEQUENCE",
  "Hugging Face",
  "HSU-JUI (Ray) LIN",
  "X",
  "2023.11",
  "",
];
const TIMES = [
  -0.5, 0, 0.05, 0.13, 0.27, 0.4, 0.5, 0.66, 0.8, 0.93, 0.99, 1, 1.4,
];
const ALNUM = /[A-Za-z0-9]/;

function isAlnum(char: string): boolean {
  return ALNUM.test(char);
}

describe("glyph frames", () => {
  it("preserves length and every non-alphanumeric character at every t", () => {
    const rng = seeded(7);
    for (const frameOf of [scrambleFrame, decodeFrame]) {
      for (const text of SAMPLES) {
        for (const t of TIMES) {
          const frame = frameOf(text, t, rng);
          expect(frame).toHaveLength(text.length);
          for (let i = 0; i < text.length; i += 1) {
            if (!isAlnum(text[i])) expect(frame[i]).toBe(text[i]);
          }
        }
      }
    }
  });

  it("resolves exactly to the original at t >= 1", () => {
    const rng = seeded(11);
    for (const text of SAMPLES) {
      expect(scrambleFrame(text, 1, rng)).toBe(text);
      expect(decodeFrame(text, 1, rng)).toBe(text);
      expect(scrambleFrame(text, 3, rng)).toBe(text);
      expect(decodeFrame(text, 1.0001, rng)).toBe(text);
    }
  });

  it("scramble starts as pure noise at t = 0", () => {
    // No flicker window may be open at t = 0 ...
    expect(
      SCRAMBLE_PROFILE.lockStart -
        SCRAMBLE_PROFILE.jitter / 2 -
        SCRAMBLE_PROFILE.flicker,
    ).toBeGreaterThan(0);
    // ... so rng() === 0 always lands on glyph "A" (case-matched to "a"),
    // which no source glyph below equals.
    expect(scrambleFrame("Boot Sequence", 0, () => 0)).toBe("Aaaa Aaaaaaaa");
    const noisy = scrambleFrame("PROFILE BOOT SEQUENCE", 0, seeded(23));
    expect(noisy.split(" ").map((word) => word.length)).toEqual([7, 4, 8]);
  });

  it("decode starts from the untouched text at t = 0 and t < 0", () => {
    const rng = seeded(3);
    for (const text of SAMPLES) {
      expect(decodeFrame(text, 0, rng)).toBe(text);
      expect(decodeFrame(text, -1, rng)).toBe(text);
    }
  });

  it("decode passes through full noise between the corruption and resolve fronts", () => {
    // Just after the corruption front has crossed the whole string and
    // before the first glyph can flicker in, nothing reads as the source.
    const t = DECODE_PROFILE.corrupt + 0.001;
    const frame = decodeFrame("Boot Sequence", t, () => 0.999);
    for (let i = 0; i < frame.length; i += 1) {
      if (frame[i] === " ") continue;
      expect(frame[i]).not.toBe("Boot Sequence"[i]);
    }
  });

  it("draws noise only from the profile alphabet, case-matched to the source", () => {
    const rng = seeded(19);
    for (let step = 0; step < 40; step += 1) {
      const scrambled = scrambleFrame("Harness Orbit 2027", step / 40, rng);
      const decoded = decodeFrame("Harness Orbit 2027", step / 40, rng);
      for (let i = 0; i < scrambled.length; i += 1) {
        expect(
          SCRAMBLE_GLYPHS.includes(scrambled[i].toUpperCase()) ||
            scrambled[i] === " ",
        ).toBe(true);
        expect(
          DECODE_GLYPHS.includes(decoded[i].toUpperCase()) ||
            decoded[i] === " ",
        ).toBe(true);
      }
      // "arness" is lowercase: its noise stays lowercase (symbols have no case).
      expect(scrambled.slice(1, 7)).toBe(scrambled.slice(1, 7).toLowerCase());
    }
  });

  it("keeps line-break-sensitive glyphs out of the decode alphabet", () => {
    for (const glyph of ["%", "+", ":", "/"])
      expect(DECODE_GLYPHS).not.toContain(glyph);
    for (const glyph of ["%", "+", ":", "/"])
      expect(SCRAMBLE_GLYPHS).toContain(glyph);
    expect(/^[\x21-\x7e]+$/.test(SCRAMBLE_GLYPHS + DECODE_GLYPHS)).toBe(true);
  });

  it("resolves left to right", () => {
    // Without flicker or jitter the resolved glyphs always form a prefix.
    const strict: GlyphProfile = {
      ...SCRAMBLE_PROFILE,
      flicker: 0.0001,
      jitter: 0,
    };
    const text = "PRIMARY SATELLITE LOCK";
    let lastResolved = 0;
    for (let step = 0; step <= 100; step += 1) {
      const frame = glyphFrame(text, step / 100, () => 0.999, strict);
      let resolved = 0;
      while (resolved < text.length && frame[resolved] === text[resolved])
        resolved += 1;
      for (let i = resolved; i < text.length; i += 1) {
        if (text[i] !== " ") expect(frame[i]).not.toBe(text[i]);
      }
      expect(resolved).toBeGreaterThanOrEqual(lastResolved);
      lastResolved = resolved;
    }
    expect(lastResolved).toBe(text.length);
  });

  it("locks every glyph before t = 1 in both profiles", () => {
    for (const profile of [SCRAMBLE_PROFILE, DECODE_PROFILE]) {
      expect(
        profile.lockStart + profile.lockSpan + profile.jitter / 2,
      ).toBeLessThan(1);
      const text = "UniBench Vector";
      expect(glyphFrame(text, 0.97, () => 0.5, profile)).toBe(text);
    }
  });

  it("is deterministic for a given rng sequence", () => {
    expect(scrambleFrame("Dashboard", 0.4, seeded(5))).toBe(
      scrambleFrame("Dashboard", 0.4, seeded(5)),
    );
    expect(decodeFrame("Cosmic Scale", 0.5, seeded(9))).toBe(
      decodeFrame("Cosmic Scale", 0.5, seeded(9)),
    );
  });

  it("leaves non-ASCII characters untouched", () => {
    const text = "caf\u00e9 \u2192 ok";
    const frame = scrambleFrame(text, 0, () => 0);
    expect(frame[3]).toBe("\u00e9");
    expect(frame[5]).toBe("\u2192");
    expect(frame).toHaveLength(text.length);
  });
});

describe("readoutToken", () => {
  it("uppercases, joins words with underscores and caps word count", () => {
    expect(readoutToken("Boot Sequence telemetry")).toBe("BOOT_SEQUENCE");
    expect(readoutToken("Hugging Face")).toBe("HUGGING_FACE");
    expect(readoutToken("Boot chapter", 1)).toBe("BOOT");
    expect(readoutToken("Current orbit")).toBe("CURRENT_ORBIT");
  });

  it("treats every non-alphanumeric run as a separator", () => {
    expect(readoutToken("+-- RAY_OS :: OPERATOR_TERMINAL v2.7 --+")).toBe(
      "RAY_OS",
    );
    expect(readoutToken("#dashboard", 1)).toBe("DASHBOARD");
    expect(readoutToken("caf\u00e9 \u2192 bar")).toBe("CAF_BAR");
  });

  it("keeps whole words inside the length budget and cuts a lone long word", () => {
    expect(readoutToken("OPERATOR TERMINAL", 2, 12)).toBe("OPERATOR");
    expect(readoutToken("SUPERCALIFRAGILISTIC", 2, 8)).toBe("SUPERCAL");
    expect(readoutToken("   ")).toBe("");
  });
});
