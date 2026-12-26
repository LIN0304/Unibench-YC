import { describe, expect, it } from "vitest";
import { honeycombMap } from "../src/lib/honeycombMap";

const COUNTS = [108, 91, 71, 41, 40, 32, 31, 26, 25, 23, 18, 16, 5];
const groups = (counts: number[]) =>
  counts.map((count, i) => ({ id: `d${i}`, count }));

describe("the honeycomb map", () => {
  it.each([
    [COUNTS, 840, 524],
    [COUNTS, 360, 560],
    [[3], 840, 524],
    [[1, 1, 400], 840, 524],
  ])("gives every group one cell per record: %j in %i by %i", (counts, w, h) => {
    const { hives } = honeycombMap(groups(counts), w, h, 30);
    const taken = new Set<string>();
    counts.forEach((count, i) => {
      const { cells } = hives.get(`d${i}`)!;
      expect(cells).toHaveLength(count);
      for (const { x, y } of cells) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(w);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(h);
        taken.add(`${x.toFixed(2)},${y.toFixed(2)}`);
      }
    });
    // No cell belongs to two groups.
    expect(taken.size).toBe(counts.reduce((a, b) => a + b));
  });

  it("keeps a group in one piece", () => {
    const { hives } = honeycombMap(groups(COUNTS), 840, 524, 30);
    for (const [id, { cells }] of hives) {
      const pitch = Math.min(
        ...cells.slice(1).map((c) => Math.hypot(c.x - cells[0].x, c.y - cells[0].y)),
      );
      const seen = new Set([0]);
      const queue = [0];
      while (queue.length) {
        const from = cells[queue.pop()!];
        cells.forEach((cell, i) => {
          if (seen.has(i) || Math.hypot(cell.x - from.x, cell.y - from.y) > pitch * 1.05) return;
          seen.add(i);
          queue.push(i);
        });
      }
      expect(seen.size, id).toBe(cells.length);
    }
  });

  it("draws nothing for nothing", () => {
    expect(honeycombMap([], 840, 524, 30)).toEqual({
      regions: [],
      hives: new Map(),
    });
  });
});
