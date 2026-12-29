import { describe, expect, it } from "vitest";
import { cellKey, cellOf, comb, hexPath, hive } from "../src/space/comb";

const A = 7;
const apart = (p: { u: number; v: number }, q: { u: number; v: number }) =>
  Math.hypot(p.u - q.u, p.v - q.v);

describe("the honeycomb", () => {
  it("puts a point into the cell whose middle is nearest", () => {
    const cells = comb(300, 300, A);
    for (let i = 0; i < 400; i += 1) {
      const p = { u: ((i * 37) % 200) - 100, v: ((i * 53) % 200) - 100 };
      const own = cellOf(p.u, p.v, A);
      const nearest = Math.min(...cells.map((cell) => apart(cell, p)));
      expect(apart(own, p)).toBeCloseTo(nearest, 6);
      // No point is farther from its cell than a corner is.
      expect(apart(own, p)).toBeLessThanOrEqual((2 * A) / Math.sqrt(3) + 1e-9);
    }
  });

  it("gives every cell of a room one place and one name", () => {
    const cells = comb(200, 120, A);
    expect(new Set(cells.map((cell) => cellKey(cell, A))).size).toBe(
      cells.length,
    );
    for (const cell of cells) {
      expect(cellOf(cell.u, cell.v, A)).toEqual(cell);
      expect(Math.abs(cell.u)).toBeLessThanOrEqual(100);
      expect(Math.abs(cell.v)).toBeLessThanOrEqual(60);
    }
  });

  it.each([1, 7, 19, 60, 358, 2022])("packs a hive of %i", (n) => {
    const cells = hive(n, A);
    expect(cells).toHaveLength(n);
    // Neighbours touch: their middles are one cell apart, never less.
    const some = cells.slice(0, 200);
    for (const [i, p] of some.entries())
      for (const q of some.slice(i + 1))
        expect(apart(p, q)).toBeGreaterThan(2 * A - 1e-6);
    // Nothing lies farther out than a full hive of that many must reach.
    const reach = Math.max(...cells.map((c) => Math.hypot(c.u, c.v)));
    expect(reach).toBeLessThanOrEqual(2 * A * (0.56 * Math.sqrt(n) + 0.75));
  });

  it("draws a cell lying on a side, as high as it is asked to be", () => {
    const points = hexPath(10, 20, 5)
      .slice(1, -1)
      .split("L")
      .map((pair) => pair.split(" ").map(Number));
    expect(points).toHaveLength(6);
    const [x, y] = [0, 1].map((d) => points.map((p) => p[d]));
    expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(10, 1);
    expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(20 / Math.sqrt(3), 1);
  });
});
