import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  useExplore,
  useObservatory,
  useOntology,
  useReleases,
  useReviews,
  useSources,
} from "../src/story/catalog";
import type { Area, Extra } from "../src/story/figures";
import { orderOf } from "../src/story/cells";
import { sceneOf } from "../src/story/sheets";
import { useLive, useMonitor } from "../src/story/operations";
import { useFrontier, useModels, useOverview } from "../src/story/results";
import { run } from "../src/story/scenes";
import type { Cell, Story } from "../src/story/types";
import { MARKS, STRIDE, between, poseOf } from "../src/pulse/sheet";
import type { Moment } from "../src/pulse/sheet";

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

function tell(hook: () => Story): Story {
  let story: Story | undefined;
  const Page = () => {
    story = hook();
    return null;
  };
  renderToStaticMarkup(createElement(Page));
  return story!;
}

/** What the painters are told of a step's picture. */
const sceneFor = (
  { cells, steps }: Pick<Story, "cells" | "steps">,
  step: number,
  area = phone,
  lit: ReadonlySet<number> | null = null,
) => {
  const figure = steps[step].draw(area, cells.length, orderOf(cells));
  return {
    figure,
    scene: sceneOf(figure, cells, { h: area.H, lit, first: false }),
  };
};
const moment = (t: number): Moment => ({
  ...{ t, clockA: 1, clockB: 1, turnA: 0.01, turnB: 0.01, phase: 0 },
  ...{ lean: 0, dive: false },
});

describe("how cells travel from step to step", () => {
  const story = tell(useOverview);
  const n = story.cells.length;
  const [a, b] = [2, 3].map((step) => sceneFor(story, step));
  const ends = between(a.scene.sheet, b.scene.sheet);
  const at = (i: number, t: number) => poseOf(i, ...ends, moment(t));

  it("starts and ends exactly where the two pictures have them", () => {
    for (let i = 0; i < n; i += 1)
      for (const [t, { figure }] of [
        [0, a],
        [1, b],
      ] as const) {
        const [x, y, side, alpha] = figure.spots.subarray(i * 4, i * 4 + 4);
        const pose = at(i, t);
        expect(pose.x).toBeCloseTo(x, 2);
        expect(pose.y).toBeCloseTo(y, 2);
        expect(pose.r).toBeCloseTo(side / 2, 3);
        expect(pose.alpha).toBe(alpha);
      }
  });

  it("goes there in one easy bend, without jumping or turning back", () => {
    for (let i = 0; i < n; i += 7) {
      const [from, to] = [at(i, 0), at(i, 1)];
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      let last = from;
      for (let t = 0.01; t <= 1.001; t += 0.01) {
        const here = at(i, Math.min(1, t));
        // Never far off the line between the two places, and always onwards.
        const off = Math.hypot(here.x - from.x, here.y - from.y);
        const left = Math.hypot(to.x - here.x, to.y - here.y);
        expect(off + left, `${i} at ${t}`).toBeLessThanOrEqual(far * 1.2 + 0.1);
        expect(left).toBeLessThanOrEqual(
          Math.hypot(to.x - last.x, to.y - last.y) + 0.1,
        );
        expect(Math.hypot(here.x - last.x, here.y - last.y)).toBeLessThan(
          far * 0.08 + 0.1,
        );
        last = here;
      }
    }
  });

  it("keeps a result's colour on the way", () => {
    const ink = (data: Float32Array, i: number) => [
      ...new Uint8Array(data.buffer, (i * STRIDE + 12) * 4, 3),
    ];
    for (let i = 0; i < n; i += 1)
      expect(ink(a.scene.sheet.data, i)).toEqual(ink(b.scene.sheet.data, i));
  });
});

describe("the cells a picture adds to the records", () => {
  const pages = {
    ...{ dashboard: useOverview, models: useModels, explore: useExplore },
    ...{ live: useLive, releases: useReleases },
  };
  it.each(Object.entries(pages))(
    "of %s never take the place of a record on stage",
    (_, hook) => {
      const story = tell(hook);
      const n = story.cells.length;
      story.steps.forEach((step, k) => {
        for (const area of [desktop, phone]) {
          const { figure, scene } = sceneFor(story, k, area);
          const own = (figure.next ?? figure.extra ?? []) as Extra[];
          let added = 0;
          for (let i = 0; i < MARKS; i += 1) {
            const on = i < n && figure.spots[i * 4 + 3] > 0;
            if (on && figure.spots[i * 4 + 2] > 0)
              expect(scene.whose(i), step.title).toBe(i);
            else if ((scene.then ?? scene).sheet.has(i)) added += 1;
          }
          // The painters have room for all of them.
          expect(added, `${step.title} at ${area.W}px`).toBe(own.length);
          // One that belongs to a record can be pointed at in its place.
          const of = own.filter((cell) => cell.of !== undefined).length;
          let told = 0;
          for (let i = 0; i < MARKS; i += 1)
            if (scene.whose(i) !== undefined && scene.whose(i) !== i) told += 1;
          expect(told, step.title).toBeLessThanOrEqual(of);
          expect(told, step.title).toBeGreaterThanOrEqual(of - 100);
        }
      });
    },
  );

  it("step back with the others when a name is pointed at", () => {
    const story = tell(useModels);
    const step = story.steps.findIndex(({ title }) => title.startsWith("One"));
    const { figure } = sceneFor(story, step);
    const [only] = figure.labels.find((label) => label.rank)!.members!;
    const { scene } = sceneFor(story, step, phone, new Set([only]));
    for (let i = 0; i < MARKS; i += 1) {
      if (!scene.sheet.has(i)) continue;
      const alpha = scene.sheet.data[i * STRIDE + 7];
      if (scene.whose(i) === only) expect(alpha).toBe(1);
      else expect(alpha).toBeLessThan(0.5);
    }
  });
});

describe("the test run on the front page", () => {
  /** What landed: how much of the hundred is filled, and how many are not. */
  const landed = (cells: readonly Extra[]) => {
    // The empty seats at the test belong to nobody.
    const own = cells.filter((cell) => cell.of !== undefined);
    const won = own.filter((cell) => !cell.hollow);
    return {
      won,
      share: won.reduce((sum, { level = 1 }) => sum + level, 0),
      lost: own.length - won.length,
    };
  };

  it.each([0, 12.5, 57.9, 59.3, 74, 100])(
    "ends with exactly %s of 100 cells filled",
    (score) => {
      for (const area of [desktop, phone]) {
        const { won, share, lost } = landed(exam(score, area).next!);
        // All of one size, so their shares add up to the score.
        for (const cell of won) expect(cell.side).toBeCloseTo(won[0].side, 6);
        expect(share).toBeCloseTo(score, 6);
        expect(won.length + lost).toBe(100);
      }
    },
  );

  it("asks every question before it shows a score", () => {
    const figure = exam(57.9);
    // All hundred stand at the test first, and none has been answered.
    expect(figure.extra).toHaveLength(100);
    expect(figure.extra!.some((cell) => cell.hollow)).toBe(false);
    expect(new Set(figure.extra!.map((cell) => cell.ink)).size).toBe(1);
    const score = figure.labels.find((label) => label.tone === "score")!;
    expect(score.value).toBe("57.9%");
    expect(score.at).toBeGreaterThan(0.9);
  });

  it("replays a published result of a named report", () => {
    const step = tell(useOverview).steps[1];
    const figure = step.draw(desktop, 5000);
    const shown = figure.labels.map((label) => label.value ?? label.text);
    expect(shown.at(-1)).toMatch(/^\d+(\.\d+)?%$/);
    expect(landed(figure.next!).share).toBeCloseTo(
      Number.parseFloat(shown.at(-1)!),
      6,
    );
  });
});

describe("a picture of parts", () => {
  it("stands cells of one colour together, the empty ones last", () => {
    const cells: Cell[] = ["#8d8177", "#ff6f1a", "#8d8177", "#ff6f1a"].map(
      (color, i) => ({ name: "", note: "", color, hollow: i === 1 }),
    );
    const order = orderOf(cells);
    expect([0, 1, 2, 3].sort((a, b) => order(a) - order(b))).toEqual([
      3, 0, 2, 1,
    ]);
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
          if (figure.seconds)
            expect(figure.under ?? figure.next, step.title).toBeDefined();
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
