import { describe, expect, it } from "vitest";
import { rankingOf } from "../src/components/deck/ranking";
import type { DeckItem, DeckMeasure } from "../src/components/deck/ranking";
import { stretch } from "../src/components/deck/stretch";

// The order of a model board (src/components/deck/ranking.ts).
const item = (key: string, value: number | null): DeckItem => ({
  ...{ key, name: key, maker: "", values: { score: value } },
});
const measure = (low = false): DeckMeasure => ({
  ...{ id: "score", label: "Score", what: "", low, marks: [0, 50, 100] },
  say: String,
  share: (value) => value / 100,
});
const items = [
  ...[item("a", 40), item("none", null), item("b", 90)],
  ...[item("c", 40), item("d", 10)],
];

describe("a board's order", () => {
  it("puts the best first, equal ones on one place, no number last", () => {
    const { order, of } = rankingOf(items, measure());
    expect(order.map(({ item, rank }) => [item.key, rank])).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
      ["d", 4],
      ["none", null],
    ]);
    expect(of).toBe(4);
  });

  it("puts the smallest first where less is better", () => {
    const { order } = rankingOf(items, measure(true));
    expect(order.map(({ item }) => item.key)).toEqual([
      ...["d", "a", "c", "b", "none"],
    ]);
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
