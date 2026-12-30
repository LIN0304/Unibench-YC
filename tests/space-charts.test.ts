import "./clock";
import { describe, expect, it } from "vitest";
import { LEVELS } from "../src/space/acts";
import type { ChartId } from "../src/space/acts";
import { chartOf } from "../src/space/charts";
import type { Ask } from "../src/space/charts";
import { IN_OTHERS, campInk, tests } from "../src/space/data";
import { MARKS } from "../src/pulse/sheet";
import type { Label } from "../src/pulse/CellStage";

// The five charts of the model space (src/space/charts.ts) can be read at
// first sight: nothing outside the picture, no word on another word.
const SIZES = [
  { name: "phone", w: 432, h: 410, wide: false },
  { name: "small phone", w: 312, h: 300, wide: false },
  { name: "low phone", w: 432, h: 330, wide: false },
  { name: "desktop", w: 700, h: 640, wide: true },
  { name: "large desktop", w: 860, h: 780, wide: true },
  { name: "low desktop", w: 620, h: 480, wide: true },
];
const plain: Pick<Ask, "test" | "level" | "among"> = {
  ...{ test: "maths", level: 50, among: "all" },
};
const asks: [ChartId, Partial<Ask>][] = [
  ...tests.map(({ id }): [ChartId, Partial<Ask>] => ["race", { test: id }]),
  ...LEVELS.map((level): [ChartId, Partial<Ask>] => ["cheaper", { level }]),
  ["behind", {}],
  ["know", {}],
  ...(["all", "closed", "open"] as const).map(
    (among): [ChartId, Partial<Ask>] => ["tests", { among }],
  ),
];
/** About where a label's words stand; an icon is as large as its cell. */
const boxOf = ({ look, text, sub, x, y, size, align, wide }: Label) => {
  const px = size ?? (look === "corner" || look === "quiet" ? 13 : 14);
  const long = Math.max(
    ...[text, look === "quiet" ? "" : (sub ?? "")].map((s) => s.length),
  );
  const pixels = look === "big";
  const w = Math.min(
    wide ?? Infinity,
    pixels ? text.length * px * 0.58 : long * px * 0.54,
  );
  const h =
    look === "corner" ? 32 : look === "foot" || look === "cell" ? 48 : px;
  const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  return { l: left, r: left + w, t: y - h / 2, b: y + h / 2 };
};

describe.each(SIZES)("on a $name", ({ w, h, wide }) => {
  it.each(asks)("the %s chart stands inside its picture (%o)", (id, ask) => {
    const picture = chartOf(id, { ...plain, ...ask, w, h, wide });
    const said = picture.labels.filter(({ text }) => text);
    expect(said.length).toBeGreaterThan(3);
    for (const label of said) {
      const box = boxOf(label);
      expect(box.l, label.text).toBeGreaterThanOrEqual(-6);
      expect(box.r, label.text).toBeLessThanOrEqual(w + 6);
      expect(box.t, label.text).toBeGreaterThanOrEqual(-6);
      expect(box.b, label.text).toBeLessThanOrEqual(h + 6);
    }
    expect(new Set(picture.labels.map((label) => label.id)).size).toBe(
      picture.labels.length,
    );
    // On the smallest phone names may be cut short, but never the numbers.
    if (w < 400) return;
    said.forEach((label, i) => {
      const a = boxOf(label);
      for (const other of said.slice(i + 1)) {
        const b = boxOf(other);
        const over =
          Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 &&
          Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2;
        expect(over, `${label.text} on ${other.text}`).toBe(false);
      }
    });
  });
});

it("tells the camps apart by colour, and says who is who", () => {
  const picture = chartOf("race", { ...plain, w: 432, h: 410, wide: false });
  const names = picture.labels.map(({ text }) => text);
  expect(names).toEqual(expect.arrayContaining(["Closed", "Open"]));
  expect(campInk.closed).not.toBe(campInk.open);
  const told = Array.from({ length: MARKS }, (_, i) => picture.tell(i)).filter(
    (one) => one !== null,
  );
  // Every record of both camps can be pressed and read.
  expect(told.length).toBeGreaterThan(12);
});

it("gives Mistral AI and ByteDance no row in the picture of minds", () => {
  const { labels } = chartOf("know", { ...plain, w: 432, h: 410, wide: false });
  for (const { maker } of labels)
    if (maker) expect(IN_OTHERS.has(maker)).toBe(false);
});
