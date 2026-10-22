import { describe, expect, it } from "vitest";
import { lcdCells, lcdFill } from "../src/cosmic/LcdMeter";
import { longestWord } from "../src/cosmic/useLongWordGuard";

// The LCD count meter (docs/COSMIC.md §2.6.14): counts only, never a
// measured value, never drawn when unknown, never rounded to full or empty
// by its 4px cells.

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

describe("lcdCells", () => {
  it("lights whole 4px cells, rounded down, inside a whole-cell track", () => {
    expect(lcdCells(160, 12 / 36)).toBe(52);
    expect(lcdCells(161, 1)).toBe(160);
    for (const width of [48, 97, 160, 203])
      for (const fill of [0.01, 0.2, 1 / 3, 0.5, 0.99, 1]) {
        const lit = lcdCells(width, fill);
        expect(lit % 4).toBe(0);
        expect(lit).toBeLessThanOrEqual(width);
      }
  });

  it("lights nothing for zero, a negative or no track", () => {
    expect(lcdCells(160, 0)).toBe(0);
    expect(lcdCells(160, -0.2)).toBe(0);
    expect(lcdCells(0, 0.5)).toBe(0);
  });
});

describe("the long-word guard", () => {
  it("counts the longest word's glyphs", () => {
    expect(longestWord("Frontier intelligence, mapped.")).toBe(13);
    expect(longestWord("Overview")).toBe(8);
    expect(longestWord("")).toBe(1);
  });
});
