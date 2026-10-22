import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { asciiMeter, METER_SLOTS, meterWords } from "../src/cosmic/asciiMeter";
import { hash01, hashIndex01, hashString01 } from "../src/cosmic/hash01";
import {
  BAYER4,
  DIGIT_FONT,
  GLYPH_COLS,
  GLYPH_ROWS,
  NUMERAL_COLS,
  snap,
  bayerAt,
  digitBit,
  digitBlockCount,
  numeralCells,
  pxWalk,
  pxWalkLength,
} from "../src/cosmic/pixelGrammar";

// The pure cosmic primitives (docs/COSMIC.md): the ASCII meter that only
// ever shows a real count ratio, the 5 x 7 LCD digit table the pixel
// numerals draw from, the grid grammar, and the deterministic hashes that
// stand in for Math.random everywhere under src/cosmic.

describe("asciiMeter", () => {
  it("draws a count of a total in 18 slots by default", () => {
    expect(METER_SLOTS).toBe(18);
    expect(asciiMeter(0, 81)).toBe(`[${"-".repeat(18)}]`);
    expect(asciiMeter(81, 81)).toBe(`[${"#".repeat(18)}]`);
    expect(asciiMeter(36, 81)).toBe(`[${"#".repeat(8)}${"-".repeat(10)}]`);
    expect(asciiMeter(18, 527, 10)).toBe("[----------]".replace("-", "#"));
    for (let n = 0; n <= 81; n += 1) {
      const meter = asciiMeter(n, 81)!;
      expect(meter).toMatch(/^\[#*-*\]$/);
      expect(meter).toHaveLength(18 + 2);
    }
  });

  it("never rounds a real count to nothing or to everything", () => {
    expect(asciiMeter(1, 527)).toBe(`[#${"-".repeat(17)}]`);
    expect(asciiMeter(526, 527)).toBe(`[${"#".repeat(17)}-]`);
  });

  it("is monotonic in the count", () => {
    let last = -1;
    for (let n = 0; n <= 527; n += 1) {
      const lit = asciiMeter(n, 527)!.split("#").length - 1;
      expect(lit).toBeGreaterThanOrEqual(last);
      last = lit;
    }
  });

  it("draws nothing for an unknown ratio: no total, a fraction, a negative", () => {
    expect(asciiMeter(3, 0)).toBeNull();
    expect(asciiMeter(1.5, 10)).toBeNull();
    expect(asciiMeter(-1, 10)).toBeNull();
    expect(asciiMeter(11, 10)).toBeNull();
    expect(asciiMeter(Number.NaN, 10)).toBeNull();
    expect(asciiMeter(1, 10, 1)).toBeNull();
  });

  it("says the same ratio in words", () => {
    expect(meterWords(36, 81)).toBe("36 of 81");
  });
});

/** "#" for lit cells, "." for dark ones, one string per row. */
const glyphRows = (digit: number) =>
  Array.from({ length: GLYPH_ROWS }, (_, row) =>
    Array.from({ length: GLYPH_COLS }, (_, col) =>
      digitBit(digit, col, row) ? "#" : ".",
    ).join(""),
  );

describe("pixel numeral glyph table", () => {
  it("is a 5x7 table of ten digits, one 5-bit row per entry", () => {
    expect(GLYPH_COLS).toBe(5);
    expect(GLYPH_ROWS).toBe(7);
    expect(NUMERAL_COLS).toBe(11);
    expect(DIGIT_FONT).toHaveLength(10 * GLYPH_ROWS);
    for (const row of DIGIT_FONT) {
      expect(Number.isInteger(row)).toBe(true);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(1 << GLYPH_COLS);
    }
  });

  it("draws the LCD-ROM shapes (slashed zero, flag-footed one)", () => {
    expect(glyphRows(0)).toEqual([
      ".###.",
      "#...#",
      "#..##",
      "#.#.#",
      "##..#",
      "#...#",
      ".###.",
    ]);
    expect(glyphRows(1)).toEqual([
      "..#..",
      ".##..",
      "..#..",
      "..#..",
      "..#..",
      "..#..",
      ".###.",
    ]);
    expect(glyphRows(8)).toEqual([
      ".###.",
      "#...#",
      "#...#",
      ".###.",
      "#...#",
      "#...#",
      ".###.",
    ]);
  });

  it("gives every digit the full height and the font the full width", () => {
    let columns = 0;
    for (let digit = 0; digit <= 9; digit += 1) {
      expect(DIGIT_FONT[digit * GLYPH_ROWS]).toBeGreaterThan(0);
      expect(DIGIT_FONT[digit * GLYPH_ROWS + GLYPH_ROWS - 1]).toBeGreaterThan(
        0,
      );
      for (let row = 0; row < GLYPH_ROWS; row += 1)
        columns |= DIGIT_FONT[digit * GLYPH_ROWS + row];
      expect(digitBlockCount(digit)).toBe(
        glyphRows(digit).join("").split("#").length - 1,
      );
    }
    expect(columns).toBe(0b11111);
  });

  it("reads nothing outside the glyph box or the digit range", () => {
    expect(digitBit(0, -1, 0)).toBe(false);
    expect(digitBit(0, GLYPH_COLS, 0)).toBe(false);
    expect(digitBit(0, 0, GLYPH_ROWS)).toBe(false);
    expect(digitBit(10, 1, 0)).toBe(false);
  });

  it("lays two digits out as 11 x 7 with one blank column, zero-padded", () => {
    const cells = numeralCells(7)!;
    expect(cells).toHaveLength(GLYPH_ROWS);
    expect(cells[0]).toHaveLength(NUMERAL_COLS);
    for (let row = 0; row < GLYPH_ROWS; row += 1) {
      expect(cells[row][GLYPH_COLS]).toBe(false);
      for (let col = 0; col < GLYPH_COLS; col += 1) {
        expect(cells[row][col]).toBe(digitBit(0, col, row));
        expect(cells[row][col + GLYPH_COLS + 1]).toBe(digitBit(7, col, row));
      }
    }
    expect(numeralCells(527)![0]).toHaveLength(3 * 6 - 1);
    expect(numeralCells(-1)).toBeNull();
    expect(numeralCells(2.5)).toBeNull();
  });
});

describe("pixel grammar", () => {
  it("uses every Bayer threshold exactly once per 4x4 tile", () => {
    expect([...BAYER4].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i),
    );
    expect(bayerAt(4, 4)).toBe(bayerAt(0, 0));
    expect(snap(9)).toBe(8);
    expect(snap(10)).toBe(12);
  });

  it("walks 8-connected cells end to end with no repeats", () => {
    const out = { x: new Int32Array(128), y: new Int32Array(128) };
    const n = pxWalk(3, 4, 11, 9, out);
    expect(n).toBe(pxWalkLength(3, 4, 11, 9));
    expect([out.x[0], out.y[0]]).toEqual([3, 4]);
    expect([out.x[n - 1], out.y[n - 1]]).toEqual([11, 9]);
  });
});

describe("deterministic hashes", () => {
  it("are pure functions into [0, 1)", () => {
    for (let i = 0; i < 500; i += 1) {
      for (const h of [
        hash01(i * 1.37),
        hashIndex01(i),
        hashString01(`B${i}`),
      ]) {
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(1);
      }
      expect(hash01(i * 1.37)).toBe(hash01(i * 1.37));
      expect(hashIndex01(i)).toBe(hashIndex01(i));
      expect(hashString01(`B${i}`)).toBe(hashString01(`B${i}`));
    }
  });

  it("give fixed values, so a layout keyed on them never reshuffles", () => {
    expect(hashIndex01(0)).toBe(0x9e3779b1 / 4294967296);
    expect(hashString01("")).toBe(0x811c9dc5 / 4294967296);
    expect(hashString01("terminal-bench")).toBe(hashString01("terminal-bench"));
    expect(hashString01("terminal-bench")).not.toBe(hashString01("arc-agi"));
    // Spread: 1,000 ids fill all ten deciles.
    const deciles = new Set(
      Array.from({ length: 1000 }, (_, i) =>
        Math.floor(hashString01(`id-${i}`) * 10),
      ),
    );
    expect(deciles.size).toBe(10);
  });

  it("are the only noise under src/cosmic: no Math.random in code", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
      });
    const offenders = walk("src/cosmic")
      .filter((file) => /\.(ts|tsx)$/.test(file))
      .filter((file) =>
        /Math\.random\s*\(/.test(
          readFileSync(file, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/\/\/.*$/gm, ""),
        ),
      );
    expect(offenders).toEqual([]);
  });
});
