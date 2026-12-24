import { describe, expect, it } from "vitest";
import { strideLabels } from "../src/components/evidence/labelStride";
import type { LabelSpan } from "../src/components/evidence/labelStride";

/**
 * Labels `width` wide, centred on ticks `step` apart, with the two ends
 * anchored inward as DimensionHead draws them.
 */
const head = (count: number, step: number, width: number): LabelSpan[] =>
  Array.from({ length: count }, (_, i) => {
    const x = i * step;
    if (i === 0) return { left: x, right: x + width };
    if (i === count - 1) return { left: x - width, right: x };
    return { left: x - width / 2, right: x + width / 2 };
  });

describe("strideLabels", () => {
  it("prints every label when they all clear the gap", () => {
    expect(strideLabels(head(6, 60, 34), 9)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("thins at an even stride, never greedily", () => {
    // A 50-step range scale at phone width: greedy thinning printed
    // 3,250 · 3,350 · 3,400 · 3,500. The stride prints every other value.
    const kept = strideLabels(head(6, 40, 34), 9);
    expect(kept).toEqual([0, 2, 4]);
    const steps = kept.slice(1).map((i, j) => i - kept[j]);
    expect(new Set(steps).size).toBe(1);
  });

  it("drops a last label that falls between strides", () => {
    // Six ticks at stride 2 end on the fifth; the sixth is not squeezed in.
    expect(strideLabels(head(6, 40, 34), 9)).not.toContain(5);
    // Five ticks at stride 2 end on the last one, so it prints.
    expect(strideLabels(head(5, 40, 34), 9)).toEqual([0, 2, 4]);
  });

  it("treats labels closer than the gap as colliding", () => {
    // 6px apart reads as one run ("3,250 3,300"); a 9px gap thins them.
    const tight: LabelSpan[] = [
      { left: 0, right: 34 },
      { left: 40, right: 74 },
      { left: 90, right: 124 },
      { left: 140, right: 174 },
    ];
    expect(strideLabels(tight, 9)).toEqual([0, 2]);
    expect(strideLabels(tight, 4)).toEqual([0, 1, 2, 3]);
  });

  it("counts the stride from a signed scale's zero", () => {
    // Ticks -10, -5, 0, 5, 10, 15: zero is index 2 and always prints.
    const kept = strideLabels(head(6, 40, 34), 9, 2);
    expect(kept).toContain(2);
    expect(kept).toEqual([0, 2, 4]);
    expect(strideLabels(head(6, 40, 34), 9, 3)).toEqual([1, 3, 5]);
  });

  it("falls back to the anchor alone when nothing else fits", () => {
    expect(strideLabels(head(3, 10, 34), 9)).toEqual([0]);
    expect(strideLabels(head(3, 10, 34), 9, 1)).toEqual([1]);
    expect(strideLabels([], 9)).toEqual([]);
  });
});
