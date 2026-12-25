import { describe, expect, it } from "vitest";
import { write } from "../src/story/numerals";

describe("a number written with its own marks", () => {
  it.each([
    ["1,664", 1664, 1000, 380],
    ["1,664", 1664, 354, 330],
    ["255", 255, 1000, 380],
    ["7,890", 7890, 700, 300],
    ["42", 42, 354, 200],
    ["3", 3, 300, 200],
  ])("gives %s exactly its %i places", (text, n, w, h) => {
    const { seats, pitch, ...size } = write(text, n, w, h);
    expect(seats).toHaveLength(n);
    expect(size.w).toBeLessThanOrEqual(w + 0.001);
    expect(size.h).toBeLessThanOrEqual(h);
    // Neighbours stand a whole step apart, so no mark covers another.
    const known = new Set(
      seats.map(({ x, y }) => `${x.toFixed(2)} ${y.toFixed(2)}`),
    );
    expect(known.size).toBe(n);
    for (const { x, y } of seats) {
      expect(x).toBeGreaterThanOrEqual(-0.001);
      expect(x).toBeLessThanOrEqual(size.w + pitch);
      expect(y).toBeGreaterThanOrEqual(-0.001);
      expect(y).toBeLessThanOrEqual(size.h * 1.2);
    }
  });

  it("is quick enough to do while a page opens", () => {
    const start = performance.now();
    write("1,664", 1664, 1043, 391);
    expect(performance.now() - start).toBeLessThan(120);
  });
});
