import { describe, expect, it } from "vitest";
import { countScale, positionOn } from "../src/lib/cohort";

// Every count head (a count of records, reports or cells) is drawn on
// countScale. Its last tick must contain the largest count it measures, or
// the longest bar would clamp at the end of the scale and misstate its count.
describe("countScale", () => {
  // Each check collects its violations and asserts once, so 2,101 counts
  // stay one fast comparison on a busy machine.
  it("contains every count from 0 to 2,100 on whole-number ticks", () => {
    const violations: string[] = [];
    for (let n = 0; n <= 2100; n++) {
      const { max, ticks } = countScale(n);
      const step = ticks[1] - ticks[0];
      const problems = [
        max < n && "max below the largest count",
        ticks.at(-1) !== max && "last tick is not the max",
        ticks[0] !== 0 && "first tick is not 0",
        !ticks.every(Number.isInteger) && "a tick is not a whole number",
        ticks.length > 7 && "more than 7 ticks",
        ticks.length < 2 && "fewer than 2 ticks",
        // Even steps: a count head never skips or doubles a tick.
        !ticks.every((tick, i) => tick === i * step) && "uneven steps",
        // Bars never clamp: the largest count sits at or before the last tick.
        Math.abs(positionOn(countScale(n), n) - n / max) > 1e-10 &&
          "the largest bar is clamped",
      ].filter(Boolean);
      if (problems.length) violations.push(`n = ${n}: ${problems.join(", ")}`);
    }
    expect(violations).toEqual([]);
  });

  it("uses steps of 1, 2 or 5 × 10^k", () => {
    const violations: string[] = [];
    for (let n = 0; n <= 2100; n++) {
      const ticks = countScale(n).ticks;
      const step = ticks[1] - ticks[0];
      const mantissa = Math.round(step / 10 ** Math.floor(Math.log10(step)));
      if (![1, 2, 5].includes(mantissa))
        violations.push(`n = ${n}: step ${step}`);
    }
    expect(violations).toEqual([]);
  });

  it("gives the ticks the spec lists", () => {
    const table: [number, number[]][] = [
      [63, [0, 20, 40, 60, 80]],
      [72, [0, 20, 40, 60, 80]],
      [144, [0, 50, 100, 150]],
      [527, [0, 200, 400, 600]],
      [19, [0, 5, 10, 15, 20]],
      [11, [0, 5, 10, 15]],
      [7, [0, 2, 4, 6, 8]],
      [3, [0, 1, 2, 3]],
      [0, [0, 1]],
    ];
    for (const [n, ticks] of table)
      expect(countScale(n).ticks, `n = ${n}`).toEqual(ticks);
  });

  it("is a zero-based count scale with no unit, keyed by its maximum", () => {
    const scale = countScale(527);
    expect(scale).toMatchObject({
      kind: "zero",
      min: 0,
      max: 600,
      unit: "",
      direction: "higher",
      key: "count:0:600",
      caption: "",
    });
    // Fractional counts round up to the next whole record.
    expect(countScale(2.2).max).toBeGreaterThanOrEqual(3);
  });
});
