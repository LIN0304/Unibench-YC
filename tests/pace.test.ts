import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pacer } from "../src/space/pace";

beforeEach(() => vi.stubGlobal("window", { devicePixelRatio: 3 }));
afterEach(() => vi.unstubAllGlobals());

/** Draws for a while; `gap` says how long a frame takes at a ratio. */
const run = (gap: (ratio: number) => number, frames = 400) => {
  const pace = pacer();
  let time = 1000;
  for (let i = 0; i < frames; i += 1) {
    time += gap(pace.ratio());
    pace.frame(time);
  }
  return pace.ratio();
};

test("a quick picture stays at two pixels per CSS px", () => {
  expect(run(() => 16.7)).toBe(2);
});

test("a picture held back by its pixels is drawn with fewer", () => {
  expect(run((ratio) => 12 * ratio * ratio)).toBeLessThan(1.6);
  expect(run((ratio) => 200 * ratio * ratio)).toBeGreaterThanOrEqual(1);
});

test("fewer pixels that do not help are given back", () => {
  expect(run(() => 33.3)).toBe(2);
});

test("a picture that was at rest is not a slow one", () => {
  expect(run(() => 900)).toBe(2);
});

test("a plain screen is never drawn below its own pixels", () => {
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  expect(run((ratio) => 60 * ratio)).toBe(1);
});
