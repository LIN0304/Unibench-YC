import { describe, expect, it } from "vitest";
import {
  glideKeyframes,
  planFlip,
  resolveTiming,
  transformShift,
  translateShift,
} from "../src/lib/flip";
import type { Layout, Shown } from "../src/lib/flip";

// The pure parts of the shared keyed FLIP (src/lib/flip.ts): what each
// item does for a change, the keyframes it glides with, and how an
// interrupted item's drawn offset is read back.

const layout = (
  items: Record<string, [number, number]>,
  scroll: [number, number] = [0, 0],
): Layout => ({
  items: new Map(Object.entries(items).map(([id, [x, y]]) => [id, { x, y }])),
  scroll: { x: scroll[0], y: scroll[1] },
});

const shown = (items: Record<string, [number, number, number?]>) =>
  new Map<string, Shown>(
    Object.entries(items).map(([id, [x, y, opacity = 1]]) => [
      id,
      { x, y, opacity },
    ]),
  );

describe("planFlip", () => {
  it("matches items by id, never by position", () => {
    // b and c swap places; a keeps its place; d is new; e left.
    const steps = planFlip(
      layout({ a: [0, 0], b: [0, 40], c: [0, 80], e: [0, 120] }),
      layout({ a: [0, 0], c: [0, 40], b: [0, 80], d: [0, 120] }),
    );
    expect(steps).toEqual([
      { id: "c", dx: 0, dy: 40 },
      { id: "b", dx: 0, dy: -40 },
      { id: "d", enter: true },
    ]);
  });

  it("does nothing on a first placement", () => {
    expect(planFlip(layout({}), layout({ a: [0, 0], b: [0, 40] }))).toEqual([]);
  });

  it("ignores a move under half a pixel", () => {
    expect(planFlip(layout({ a: [0, 10] }), layout({ a: [0, 10.4] }))).toEqual(
      [],
    );
    expect(planFlip(layout({ a: [0, 10] }), layout({ a: [0, 10.5] }))).toEqual([
      { id: "a", dx: 0, dy: -0.5 },
    ]);
  });

  it("starts an interrupted item from where it is drawn (latest target wins)", () => {
    // `a` was laid out at y=0 and is drawn 30px lower by a glide in flight;
    // its new place is y=100, so it travels from 30, not from 0.
    const steps = planFlip(
      layout({ a: [0, 0] }),
      layout({ a: [0, 100] }),
      shown({ a: [0, 30] }),
    );
    expect(steps).toEqual([{ id: "a", dx: 0, dy: -70 }]);
    // Drawn exactly at its new place: nothing is left to travel.
    expect(
      planFlip(
        layout({ a: [0, 0] }),
        layout({ a: [0, 100] }),
        shown({ a: [0, 100] }),
      ),
    ).toEqual([]);
  });

  it("takes the container's own scroll out of every offset", () => {
    // Laid out at y=300 with the list scrolled 200px (shown at 100); after
    // the change it is laid out at y=120 and the scroll clamped to 0.
    const steps = planFlip(
      layout({ a: [0, 300] }, [0, 200]),
      layout({ a: [0, 120] }, [0, 0]),
    );
    expect(steps).toEqual([{ id: "a", dx: 0, dy: -20 }]);
  });

  it("travels only along the chosen axis", () => {
    const before = layout({ a: [0, 0] });
    const after = layout({ a: [50, 30] });
    expect(planFlip(before, after, undefined, { axis: "x" })).toEqual([
      { id: "a", dx: -50, dy: 0 },
    ]);
    expect(planFlip(before, after, undefined, { axis: "y" })).toEqual([
      { id: "a", dx: 0, dy: -30 },
    ]);
    // A move on the other axis alone is no move.
    expect(
      planFlip(layout({ a: [0, 0] }), layout({ a: [50, 0] }), undefined, {
        axis: "y",
      }),
    ).toEqual([]);
  });

  it("carries an interrupted fade into the glide when asked", () => {
    const before = layout({ a: [0, 0], b: [0, 40] });
    const after = layout({ a: [0, 0], b: [0, 80] });
    const fading = shown({ a: [0, 0, 0.4], b: [0, 0, 0.995] });
    // `a` has not moved but is still fading: it finishes the fade.
    expect(planFlip(before, after, fading, { carryOpacity: true })).toEqual([
      { id: "a", dx: 0, dy: 0, opacity: 0.4 },
      { id: "b", dx: 0, dy: -40, opacity: 1 },
    ]);
    // Without it, opacity plays no part.
    expect(planFlip(before, after, fading)).toEqual([
      { id: "b", dx: 0, dy: -40 },
    ]);
  });

  it("applies a list above maxItems without motion", () => {
    const before = layout({ a: [0, 0], b: [0, 40] });
    const after = layout({ b: [0, 0], a: [0, 40], c: [0, 80] });
    expect(planFlip(before, after, undefined, { maxItems: 2 })).toEqual([]);
    expect(planFlip(before, after, undefined, { maxItems: 3 })).toHaveLength(3);
  });

  it("lets items off screen at both ends snap, and bounds what moves", () => {
    const before = layout({ a: [0, 0], b: [0, 40], c: [0, 2000] });
    const after = layout({ b: [0, 0], a: [0, 40], c: [0, 3000], d: [0, 80] });
    const seen = (_id: string, from: number, to: number) =>
      from < 1000 || to < 1000;
    expect(planFlip(before, after, undefined, { seen })).toEqual([
      { id: "b", dx: 0, dy: 40 },
      { id: "a", dx: 0, dy: -40 },
      { id: "d", enter: true },
    ]);
    // Two travellers are one too many: nothing moves, nothing arrives.
    expect(planFlip(before, after, undefined, { seen, maxMoving: 1 })).toEqual(
      [],
    );
    // Arrivals over the bound do not arrive, but travellers still move.
    const crowd = layout({ a: [0, 40], d: [0, 0], e: [0, 80], f: [0, 120] });
    expect(
      planFlip(layout({ a: [0, 0] }), crowd, undefined, { maxMoving: 2 }),
    ).toEqual([{ id: "a", dx: 0, dy: -40 }]);
  });

  it("plans a budgeted list's glides before its arrivals", () => {
    const before = layout({ a: [0, 0], b: [0, 40] });
    const after = layout({ n: [0, 0], b: [0, 40], a: [0, 80], m: [0, 120] });
    // Without a budget: in page order.
    expect(planFlip(before, after).map((step) => step.id)).toEqual([
      "n",
      "a",
      "m",
    ]);
    // With one: the travellers, then whatever arrives.
    expect(
      planFlip(before, after, undefined, { maxMoving: 80 }).map(
        (step) => step.id,
      ),
    ).toEqual(["a", "n", "m"]);
  });
});

describe("glideKeyframes", () => {
  it("writes each site's transform in its own form", () => {
    expect(glideKeyframes({ dx: 0, dy: -12 }, "transform", "y")).toEqual([
      { transform: "translateY(-12px)" },
      { transform: "none" },
    ]);
    expect(glideKeyframes({ dx: 39.5, dy: 0 }, "transform", "x")).toEqual([
      { transform: "translateX(39.5px)" },
      { transform: "none" },
    ]);
    expect(glideKeyframes({ dx: 3, dy: -4 })).toEqual([
      { transform: "translate(3px, -4px)" },
      { transform: "none" },
    ]);
  });

  it("uses the individual translate property so hover transforms compose", () => {
    expect(glideKeyframes({ dx: 3, dy: -4 }, "translate")).toEqual([
      { translate: "3px -4px" },
      { translate: "0 0" },
    ]);
  });

  it("ends at full opacity when the glide carries a fade", () => {
    expect(glideKeyframes({ dx: 0, dy: 8, opacity: 0.3 })).toEqual([
      { transform: "translate(0px, 8px)", opacity: 0.3 },
      { transform: "none", opacity: 1 },
    ]);
  });
});

describe("reading what is drawn", () => {
  it("reads the offset of a computed transform", () => {
    expect(transformShift("none")).toEqual({ x: 0, y: 0 });
    expect(transformShift("matrix(1, 0, 0, 1, 12.5, -3.25)")).toEqual({
      x: 12.5,
      y: -3.25,
    });
    expect(
      transformShift(
        "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, -9, 2, 1)",
      ),
    ).toEqual({ x: 7, y: -9 });
  });

  it("reads the offset of a computed translate", () => {
    expect(translateShift("none")).toEqual({ x: 0, y: 0 });
    expect(translateShift("12px")).toEqual({ x: 12, y: 0 });
    expect(translateShift("12px -3.5px")).toEqual({ x: 12, y: -3.5 });
    expect(translateShift("1px 2px 3px")).toEqual({ x: 1, y: 2 });
  });
});

describe("resolveTiming", () => {
  it("takes durations and easings from the motion tokens", () => {
    const tokens: Record<string, string> = {
      "--motion-continuity": "340ms",
      "--ease-standard": "cubic-bezier(0.2, 0, 0, 1)",
    };
    const read = (token: string, fallback: string) => tokens[token] ?? fallback;
    expect(resolveTiming({}, read)).toEqual({
      duration: 340,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
    // Plain values pass through; an unset token falls back to polish.css.
    expect(resolveTiming({ duration: 460, easing: "ease-out" }, read)).toEqual({
      duration: 460,
      easing: "ease-out",
    });
    expect(
      resolveTiming({ duration: "--motion-disclose", easing: "--ease-enter" }),
    ).toEqual({ duration: 200, easing: "cubic-bezier(0.05, 0.7, 0.1, 1)" });
  });
});
