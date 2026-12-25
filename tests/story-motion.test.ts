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
import { flight, mark } from "../src/story/flight";
import type { Spot, Way } from "../src/story/flight";
import { useMonitor } from "../src/story/operations";
import { useFrontier, useModels, useOverview } from "../src/story/results";
import { run } from "../src/story/scenes";
import type { Story } from "../src/story/types";

const WAYS: Way[] = [
  "fly",
  "tunnel",
  "vortex",
  "wave",
  "rain",
  "fold",
  "gather",
  "burst",
];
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
const room = { W: desktop.W, H: desktop.H };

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

/** Draws a figure on paper that only remembers which cells were painted. */
function painted(figure: Figure, t: number, color = "#abcdef") {
  const cells: Filled[] = [];
  const outlines: string[] = [];
  /** The corners of the path as it stands, and of the clip when one is set. */
  let path: number[][] = [];
  let clip: number[][] | null = null;
  const reach = (points: number[][]) => {
    const down = points.map(([, y]) => y);
    return [Math.min(...down), Math.max(...down)];
  };
  const ink = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => void path.push([x, y]),
    lineTo: (x: number, y: number) => void path.push([x, y]),
    rect: (x: number, y: number, w: number, h: number) =>
      void path.push([x, y], [x + w, y], [x + w, y + h], [x, y + h]),
    clip: () => void (clip = path),
    restore: () => void (clip = null),
    fill() {
      if (!clip) expect(path).toHaveLength(6);
      const [top, foot] = reach(clip ?? path);
      const [from, to] = reach(path);
      cells.push({
        fill: ink.fillStyle,
        side: foot - top,
        share: (Math.min(foot, to) - Math.max(top, from)) / (foot - top),
        alpha: ink.globalAlpha,
      });
    },
    stroke() {
      // Six corners are a cell; the belt between the stops is not one.
      if (path.length === 6) outlines.push(ink.strokeStyle);
    },
  };
  const paper = new Proxy(ink, {
    get: (own, key) => Reflect.get(own, key) ?? (() => undefined),
  }) as unknown as CanvasRenderingContext2D;
  const view: View = {
    t,
    seconds: 1,
    moves: t < 1,
    spots: figure.spots,
    color: () => color,
    fade: (alpha) => void (ink.globalAlpha = alpha),
  };
  figure.under?.(paper, view);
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
  const a = new Float32Array(n * 4);
  const b = new Float32Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    a.set([40 + i * 11, 60 + (i % 9) * 70, 4 + (i % 5), 1], i * 4);
    b.set([1180 - i * 9, 700 - (i % 7) * 60, 9, i % 6 ? 1 : 0], i * 4);
  }
  // Two that have no way to go.
  b.set(a.subarray(0, 8), 0);
  const q: Spot = {
    x: 0,
    y: 0,
    side: 0,
    alpha: 0,
    wide: 1,
    high: 1,
    tile: 0,
  };
  const at = (way: Way, i: number, p: number) => {
    flight(way, q, i, p, a, b, room);
    return { ...q };
  };

  it.each(WAYS)("%s starts and ends exactly in place", (way) => {
    for (let i = 0; i < n; i += 1)
      for (const [p, there] of [
        [0, a],
        [1, b],
      ] as const) {
        const [x, y, side, alpha] = there.subarray(i * 4, i * 4 + 4);
        expect(at(way, i, p)).toEqual({
          x,
          y,
          side,
          alpha,
          wide: 1,
          high: 1,
          tile: 0,
        });
      }
  });

  it.each(WAYS)("%s never jumps, vanishes into nowhere or flashes", (way) => {
    for (let i = 0; i < n; i += 1)
      for (let p = 0; p <= 1; p += 0.01) {
        const s = at(way, i, p);
        expect(Object.values(s).every(Number.isFinite), `${i} at ${p}`).toBe(
          true,
        );
        expect(s.side).toBeGreaterThanOrEqual(0);
        expect(s.alpha).toBeGreaterThanOrEqual(0);
        expect(s.alpha).toBeLessThanOrEqual(1);
      }
  });

  it.each(WAYS)("%s leaves a mark alone that has nowhere to go", (way) => {
    const rest = at(way, 0, 0);
    for (let p = 0; p <= 1; p += 0.1) expect(at(way, 0, p)).toEqual(rest);
  });

  it("builds the company mark out of full tiles only", () => {
    for (const n of [7, 44, 527, 2022]) {
      const tiles = Array.from({ length: n }, (_, i) => mark(i, n, room));
      const shown = tiles.filter(([, , , alpha]) => alpha);
      expect(shown.length % 7).toBe(0);
      expect(new Set(shown.map(([x, y]) => `${x} ${y}`)).size).toBe(
        shown.length,
      );
    }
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
        // Every point not won is an outline: nothing is left out.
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
      const waiting = cells.filter(
        (c) => c.alpha === 0.9 && c.fill !== INK,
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
          const { scene, live, spots } = figure;
          if (scene) {
            expect(scene.seconds).toBeLessThanOrEqual(8);
            const out = spots.slice();
            scene.move?.(1, out);
            for (let i = 0; i < out.length; i += 1)
              expect(Math.abs(out[i] - spots[i])).toBeLessThan(0.01);
          }
          // Nothing waits for a moment that never comes.
          for (const label of figure.labels)
            if (label.at !== undefined) {
              expect(scene, label.text).toBeDefined();
              expect(label.at).toBeLessThan(1);
            }
          if (live) {
            const out = spots.slice();
            for (const seconds of [0, 3.3, 977]) {
              live(seconds, out, { x: 1, y: -1 });
              expect(out.every(Number.isFinite), step.title).toBe(true);
            }
          }
        }
    },
  );
});
