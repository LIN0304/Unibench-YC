import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  useObservatory,
  useOntology,
  useReviews,
  useSources,
} from "../src/story/catalog";
import type { Area, Figure, View } from "../src/story/figures";
import { glide } from "../src/story/flight";
import type { Spot, Spots } from "../src/story/flight";
import { useMonitor } from "../src/story/operations";
import { useFrontier, useModels, useOverview } from "../src/story/results";
import { PART, run } from "../src/story/scenes";
import type { Story } from "../src/story/types";

const desktop: Area = {
  x: 54,
  y: 190,
  w: 1108,
  h: 618,
  W: 1216,
  H: 838,
  phone: false,
};
const phone: Area = {
  x: 18,
  y: 190,
  w: 354,
  h: 562,
  W: 390,
  H: 782,
  phone: true,
};

/** The scene of the front page, for any score. */
const exam = (score: number, area = desktop) =>
  run({ index: 3, score, value: `${score}%`, model: "A", test: "B" })(area, 8);

/** One filled cell: how high it is, and how much of that is filled. */
interface Filled {
  fill: string;
  side: number;
  share: number;
  alpha: number;
}

/** Draws a figure on a stage that only remembers which cells were set there. */
function painted(figure: Figure, t: number, color = "#abcdef") {
  const cells: Filled[] = [];
  const outlines: string[] = [];
  const places: number[][] = [];
  const view: View = {
    ink: new Proxy(
      {},
      { get: () => () => undefined, set: () => true },
    ) as unknown as CanvasRenderingContext2D,
    t,
    color: () => color,
    fade: () => undefined,
    glint: -1,
    hair: 1,
    cell: (x, y, side, fill, { alpha = 1, hollow } = {}) => {
      if (hollow) {
        outlines.push(fill);
        places.push([x, y, side]);
        return;
      }
      // A cell inside an outline is a part: as much of it as its ground.
      const round = places.at(-1);
      const part = round?.[0] === x && round[1] === y;
      cells.push({
        fill,
        side: part ? round[2] : side,
        share: part ? (side / (round[2] * PART)) ** 2 : 1,
        alpha,
      });
    },
  };
  figure.under?.(view);
  return { cells, outlines };
}

function tell(hook: () => Story): Story {
  let story: Story | undefined;
  const Page = () => {
    story = hook();
    return null;
  };
  renderToStaticMarkup(createElement(Page));
  return story!;
}

describe("how marks travel", () => {
  const n = 90;
  const a: Spots = new Float32Array(n * 4);
  const b: Spots = new Float32Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    a.set([40 + i * 11, 60 + (i % 9) * 70, 4 + (i % 5), 1], i * 4);
    b.set([1180 - i * 9, 700 - (i % 7) * 60, 9, i % 6 ? 1 : 0], i * 4);
  }
  // Two that have no way to go.
  b.set(a.subarray(0, 8), 0);
  const at = (i: number, p: number, from: Spots | null = a) => {
    const q: Spot = { x: 0, y: 0, side: 0, alpha: 0, done: 0 };
    glide(q, i, n, p, from, b);
    return q;
  };

  it("starts and ends exactly in place", () => {
    for (let i = 0; i < n; i += 1)
      for (const [p, there] of [
        [0, a],
        [1, b],
      ] as const) {
        const [x, y, side, alpha] = there.subarray(i * 4, i * 4 + 4);
        expect(at(i, p)).toEqual({ x, y, side, alpha, done: p });
      }
  });

  it("goes straight there, without turning back or jumping", () => {
    for (let i = 2; i < n; i += 1) {
      const [from, to] = [at(i, 0), at(i, 1)];
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      let last = from;
      for (let p = 0.01; p <= 1.001; p += 0.01) {
        const s = at(i, p);
        // On the line between the two places.
        const off =
          (s.x - from.x) * (to.y - from.y) - (s.y - from.y) * (to.x - from.x);
        expect(Math.abs(off) / far, `${i} at ${p}`).toBeLessThan(0.01);
        expect(s.done).toBeGreaterThanOrEqual(last.done);
        expect(Math.hypot(s.x - last.x, s.y - last.y)).toBeLessThan(far * 0.06);
        expect(s.alpha).toBeGreaterThanOrEqual(0);
        expect(s.alpha).toBeLessThanOrEqual(1);
        last = s;
      }
    }
  });

  it("leaves a mark alone that has nowhere to go", () => {
    for (let p = 0; p <= 1; p += 0.1) {
      const { done, ...s } = at(0, p);
      const { done: _, ...rest } = at(0, 0);
      expect(done).toBeLessThanOrEqual(1);
      expect(s).toEqual(rest);
    }
  });

  it("grows a new mark in its own place", () => {
    for (const p of [0, 0.4, 0.8, 1]) {
      const s = at(7, p, null);
      expect([s.x, s.y]).toEqual([b[28], b[29]]);
      expect(s.side).toBeCloseTo(b[30] * s.done, 5);
    }
    expect(at(7, 0, null).alpha).toBe(0);
  });

  it("sets off in the order of the story", () => {
    const order = Array.from({ length: n }, (_, i) => at(i, 0.45).done);
    expect(order).toEqual([...order].sort((x, y) => y - x));
    expect(order[0]).toBeGreaterThan(order[n - 1]);
  });
});

describe("the test run on the front page", () => {
  const INK = "#abcdef";

  it.each([0, 12.5, 57.9, 59.3, 74, 100])(
    "ends with exactly %s of 100 cells filled",
    (score) => {
      for (const area of [desktop, phone]) {
        const { cells, outlines } = painted(exam(score, area), 1, INK);
        const won = cells.filter((c) => c.fill === INK);
        // All of one size, so their shares add up to the score.
        for (const c of won) expect(c.side).toBeCloseTo(won[0].side, 6);
        expect(won.reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(score, 6);
        // Every point not won in full is an outline: nothing is left out.
        const whole = won.filter((c) => c.share === 1).length;
        expect(whole + outlines.length).toBe(100);
      }
    },
  );

  it("asks every question before it shows a score", () => {
    const figure = exam(57.9);
    const score = figure.labels.find((label) => label.tone === "score")!;
    expect(score.value).toBe("57.9%");
    for (let t = 0; t < 1; t += 0.05) {
      const { cells, outlines } = painted(figure, t, INK);
      // The faint marks are the places the questions left.
      const waiting = cells.filter(
        (c) => c.fill !== INK && c.alpha === 1,
      ).length;
      if (waiting) expect(t).toBeLessThan(score.at!);
      expect(outlines.length).toBeLessThanOrEqual(43);
    }
  });

  it("replays a published result of a named report", () => {
    const step = tell(useOverview).steps[1];
    const figure = step.draw(desktop, 5000);
    const shown = figure.labels.map((label) => label.value ?? label.text);
    expect(shown.at(-1)).toMatch(/^\d+(\.\d+)?%$/);
    const { cells } = painted(figure, 1, INK);
    const won = cells.filter((c) => c.fill === INK);
    expect(won.reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(
      Number.parseFloat(shown.at(-1)!),
      6,
    );
  });
});

describe("scenes", () => {
  const stories = {
    dashboard: useOverview,
    frontier: useFrontier,
    models: useModels,
    observatory: useObservatory,
    ontology: useOntology,
    reviews: useReviews,
    sources: useSources,
    monitor: useMonitor,
  };
  it.each(Object.entries(stories))(
    "of %s end on the plain picture",
    (_, hook) => {
      const { cells, steps } = tell(hook);
      for (const area of [desktop, phone])
        for (const step of steps) {
          const figure = step.draw(area, cells.length);
          const { live, spots } = figure;
          expect(spots.every(Number.isFinite), step.title).toBe(true);
          // A drawing of its own is short, and nothing is moved by it.
          if (figure.under && figure.seconds)
            expect(figure.seconds, step.title).toBeLessThanOrEqual(4);
          if (figure.seconds) expect(figure.under, step.title).toBeDefined();
          // Nothing waits for a moment that never comes.
          for (const label of figure.labels)
            if (label.at !== undefined) {
              expect(figure.seconds, label.text).toBeGreaterThan(0);
              expect(label.at).toBeLessThan(1);
            }
          if (live) {
            const out = spots.slice();
            for (const seconds of [0, 3.3, 977]) {
              live(seconds, out);
              expect(out.every(Number.isFinite), step.title).toBe(true);
            }
          }
        }
    },
  );
});
