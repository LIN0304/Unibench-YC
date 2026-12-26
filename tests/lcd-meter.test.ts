import { describe, expect, it } from "vitest";
import { lcdFill, meterWords } from "../src/cosmic/LcdMeter";
import { longestWord } from "../src/cosmic/useLongWordGuard";

// The count meter (docs/COSMIC.md §2.6.14): counts only, never a measured
// value, never drawn when unknown, lit to its exact share.

describe("lcdFill", () => {
  it("is the count's share of its total", () => {
    expect(lcdFill(12, 36)).toBeCloseTo(1 / 3, 10);
    expect(lcdFill(0, 36)).toBe(0);
    expect(lcdFill(36, 36)).toBe(1);
  });

  it("draws nothing for an unknown value or total", () => {
    expect(lcdFill(null, 36)).toBeNull();
    expect(lcdFill(undefined, 36)).toBeNull();
    expect(lcdFill(12, null)).toBeNull();
    expect(lcdFill(12, 0)).toBeNull();
  });

  it("refuses what is not a count: fractions, negatives, more than the total", () => {
    expect(lcdFill(0.5, 36)).toBeNull();
    expect(lcdFill(12, 36.5)).toBeNull();
    expect(lcdFill(-1, 36)).toBeNull();
    expect(lcdFill(37, 36)).toBeNull();
    expect(lcdFill(Number.NaN, 36)).toBeNull();
  });
});

describe("meterWords", () => {
  it("says the same ratio in words", () => {
    expect(meterWords(36, 81)).toBe("36 of 81");
  });
});

describe("the long-word guard", () => {
  it("counts the longest word's glyphs", () => {
    expect(longestWord("Frontier intelligence, mapped.")).toBe(13);
    expect(longestWord("Overview")).toBe(8);
    expect(longestWord("")).toBe(1);
  });
});
