import { describe, expect, it } from "vitest";
import { stretch, swarmOf } from "../src/components/deck/swarm";

// Where the cells of a model board stand (src/components/deck/swarm.ts).
const shares = [0, 0.02, 0.5, 0.5, 0.51, 0.93, 1, null];

describe("a board's cells", () => {
  it.each([320, 390, 700, 1080])("fit %s px and never overlap", (wide) => {
    const { spots, cell, high, foot } = swarmOf(shares, wide, 320);
    const there = spots.filter((spot) => spot !== null);
    expect(there).toHaveLength(7);
    expect(spots.at(-1)).toBeNull();
    for (const { x, y } of there) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + cell).toBeLessThanOrEqual(wide + 0.01);
      expect(y).toBeGreaterThanOrEqual(-0.01);
      expect(y + high).toBeLessThanOrEqual(foot);
    }
    // Two cells of a honeycomb are at least a flat side apart.
    there.forEach((a, i) =>
      there.slice(i + 1).forEach((b) => {
        const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
        expect(dx >= cell || dy >= high || dx * 0.577 + dy >= high).toBe(true);
      }),
    );
  });

  it("stand within half a column of their number", () => {
    const { spots, cell, along } = swarmOf(shares, 1080, 320);
    shares.forEach((share, i) => {
      const spot = spots[i];
      if (share === null || !spot) return;
      expect(Math.abs(spot.x + cell / 2 - along(share))).toBeLessThanOrEqual(
        (cell * 0.75 + 4) / 2 + 0.01,
      );
    });
  });

  it("shrink before they outgrow the room", () => {
    const many = Array.from({ length: 40 }, () => 0.5);
    const roomy = swarmOf(many.slice(0, 3), 700, 320);
    const tight = swarmOf(many, 700, 320);
    expect(tight.high).toBeLessThan(roomy.high);
    expect(tight.high).toBeGreaterThanOrEqual(28);
  });
});

describe("the stretch of an axis", () => {
  it("runs from the mark before the least to the mark after the most", () => {
    const { from, to, of } = stretch([0.42, 0.61], [0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect([from, to]).toEqual([0.4, 0.8]);
    expect(of(0.4)).toBe(0);
    expect(of(0.8)).toBe(1);
  });

  it("is never nothing", () => {
    const { from, to } = stretch([0.5], [0.5]);
    expect(to).toBeGreaterThan(from);
    expect(stretch([], [])).toMatchObject({ from: 0, to: 1 });
  });
});
