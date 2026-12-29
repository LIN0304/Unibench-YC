import "./clock";
import { describe, expect, it } from "vitest";
import { readAt } from "../src/front/data.json";
import { PUBLIC_DAYS } from "../src/lib/sixtyDays";
import {
  FIRST,
  LAST,
  NONE,
  RECENT,
  bestBuys,
  makers,
  models,
  outdone,
  recent,
  records,
  tests,
  valueOn,
  valueWords,
  within,
} from "../src/space/data";
import type { AxisId, Range } from "../src/space/data";
import { acts, story } from "../src/space/acts";
import {
  FLAT_FOV,
  LOOM,
  cityCell,
  cityRow,
  fovAt,
  layoutOf,
  priceScale,
  shelf,
  ticksOf,
  timeScale,
} from "../src/space/layout";
import type { Axes, Room } from "../src/space/layout";
import { COLUMN_FORM } from "../src/space/gl";
import { seenAt } from "../src/space/world";

const wide: Room = { w: 620, h: 560, d: 620, phone: false };
const phone: Room = { w: 360, h: 300, d: 360, phone: true };
const all: Range = { from: FIRST, to: LAST };
const half: Range = { from: LAST - 181, to: LAST };

describe("the numbers", () => {
  it("keeps a missing number missing", () => {
    const untested = models.filter((model) => !model.scores.facts);
    expect(untested.length).toBeGreaterThan(0);
    for (const model of untested) {
      expect(valueOn(model, "facts")).toBeNull();
      expect(valueWords(model, "facts")).toBe("Not tested");
    }
    const unpriced = models.find((model) => !model.price)!;
    expect(valueWords(unpriced, "price")).toBe("No price found");
  });

  it("opens on the last sixty days, counted from today", () => {
    // The day a model comes out is the first of its sixty.
    const day = Date.parse(readAt) / 864e5;
    expect(RECENT.from).toBe(day - PUBLIC_DAYS + 1);
    expect(day - RECENT.to).toBeLessThan(10);
    expect(recent.length).toBeGreaterThan(15);
    expect(recent.every((model) => within(model, RECENT))).toBe(true);
  });

  it("draws the best so far and the best for the money as rising steps", () => {
    const best = records("maths").map((model) => model.scores.maths![0]);
    expect([...best].sort((a, b) => a - b)).toEqual(best);
    expect(best.at(-1)).toBe(
      Math.max(...models.map((model) => model.scores.maths?.[0] ?? 0)),
    );
    const buys = bestBuys("maths", recent);
    for (const model of recent)
      if (model.price && model.scores.maths)
        // Nothing beats a step on both counts.
        for (const buy of buys)
          if (model !== buy)
            expect(
              model.price[0] <= buy.price![0] &&
                model.scores.maths[0] > buy.scores.maths![0],
              `${model.name} beats ${buy.name}`,
            ).toBe(false);
  });
});

describe("what the page says", () => {
  it("is short, and true today", () => {
    for (const { title, line } of acts) {
      expect(title.split(" ").length, title).toBeLessThanOrEqual(7);
      expect(line.split(" ").length, line).toBeLessThanOrEqual(30);
    }
    const said = (id: string) => {
      const { title, line } = acts.find((act) => act.id === id)!;
      return `${title} ${line}`;
    };
    expect(said("all")).toContain(`${models.length} AI models`);
    const [first, last] = [story.first, story.last];
    expect(said("scores")).toContain(
      `from ${Math.round(first.scores.maths![0])}% to ${Math.round(last.scores.maths![0])}%`,
    );
    // "Under three years".
    expect((last.day - first.day) / 365.25).toBeLessThan(3);
    // "Most old models cost more for less", counted here again.
    const old = models.filter(
      (model) => model.day < RECENT.from && model.price && model.scores.maths,
    );
    const beaten = old.filter((model) =>
      recent.some(
        (other) =>
          other.price &&
          other.scores.maths &&
          other.price[0] <= model.price![0] &&
          other.scores.maths[0] >= model.scores.maths![0],
      ),
    );
    expect(outdone("maths")).toEqual({
      older: old.length,
      beaten: beaten.length,
    });
    expect(said("price")).toContain(`${beaten.length} of ${old.length} older`);
    expect(beaten.length / old.length).toBeGreaterThan(0.55);
    // "Some can reason but know little."
    expect(story.gap.scores.maths![0]).toBeGreaterThan(70);
    expect(story.gap.scores.facts![0]).toBeLessThan(25);
    // "No model wins all ten tests", in any of the ranges on offer.
    expect(tests).toHaveLength(10);
    for (const range of [RECENT, half, all]) {
      const among = models.filter((model) => within(model, range));
      const sweeps = among.filter((model) =>
        tests.every(({ id }) => {
          const top = Math.max(
            ...among.map((other) => other.scores[id]?.[0] ?? -1),
          );
          return model.scores[id]?.[0] === top;
        }),
      );
      expect(sweeps.map(({ name }) => name)).toEqual([]);
    }
  });
});

describe("the room", () => {
  const rooms: [string, Room][] = [
    ["wide", wide],
    ["phone", phone],
  ];
  const choices: AxisId[] = [
    "date",
    "price",
    "maker",
    "job",
    ...tests.map(({ id }) => id),
  ];

  it.each(rooms)("holds every block in the %s room", (_, room) => {
    const looks: [Parameters<typeof layoutOf>[0], Axes][] = [
      ...acts.map(
        ({ shape, axes }) =>
          [shape, axes] as [Parameters<typeof layoutOf>[0], Axes],
      ),
      ...choices.map(
        (axis) =>
          ["room", { x: axis, y: axis, z: axis }] as [
            Parameters<typeof layoutOf>[0],
            Axes,
          ],
      ),
    ];
    for (const range of [RECENT, half, all])
      for (const [shape, axes] of looks) {
        const { at, size } = layoutOf(shape, axes, range, room);
        for (const { index } of models) {
          if (!size[index]) continue;
          const [x, y, z] = at.subarray(index * 3, index * 3 + 3);
          expect(Math.abs(x)).toBeLessThanOrEqual(room.w / 2);
          expect(Math.abs(z)).toBeLessThanOrEqual(room.d / 2);
          // A city's towers may stand taller than the charts' room.
          if (shape !== "city")
            expect(Math.abs(y)).toBeLessThanOrEqual(room.h / 2);
          expect(y).toBeGreaterThanOrEqual(-room.h / 2);
        }
      }
  });

  it("sets a block without a price on the shelf, never at zero", () => {
    const { at } = layoutOf(
      "room",
      { x: "price", y: "maths", z: "price" },
      RECENT,
      wide,
    );
    for (const model of models) {
      const [x, , z] = at.subarray(model.index * 3, model.index * 3 + 3);
      const edge = -wide.w / 2 + shelf(wide);
      expect(x < edge, model.name).toBe(!model.price);
      expect(-z < edge, model.name).toBe(!model.price);
    }
  });

  it("leaves out a block the upright axis has no score for", () => {
    const { size } = layoutOf(
      "room",
      { x: "date", y: "facts", z: "maker" },
      RECENT,
      wide,
    );
    for (const model of models)
      expect(size[model.index] > 0, model.name).toBe(!!model.scores.facts);
  });

  it("gives the chosen dates the most room and keeps time in order", () => {
    for (const range of [RECENT, half, { from: FIRST + 200, to: LAST - 300 }]) {
      const at = timeScale(range, true);
      expect(at(FIRST)).toBeCloseTo(0);
      expect(at(LAST)).toBeCloseTo(1);
      expect(at(range.to) - at(range.from)).toBeGreaterThan(0.5);
      let before = -1;
      for (let day = FIRST; day <= LAST; day += 7) {
        expect(at(day)).toBeGreaterThanOrEqual(before);
        before = at(day);
      }
    }
    expect(priceScale(5) - priceScale(0.5)).toBeCloseTo(
      priceScale(50) - priceScale(5),
    );
  });

  it.each(rooms)(
    "gives every model a plate of its own, large enough to see, in the %s room",
    (_, room) => {
      const { at, size, form } = layoutOf(
        "city",
        acts[0].axes,
        RECENT,
        room,
        NONE,
      );
      expect(form).toBe(COLUMN_FORM);
      const { quarters, wide } = cityCell(room);
      const spots = new Set<string>();
      for (const model of models) {
        const [x, y, z] = at.subarray(model.index * 3, model.index * 3 + 3);
        // On the phone a month was 7 px wide, and nobody could see it.
        expect(size[model.index], model.name).toBeGreaterThan(
          room.phone ? 18 : 30,
        );
        expect(size[model.index]).toBeLessThan(wide);
        // The first day of its quarter is not after it, the next one is.
        const quarter = Math.floor((x + room.w / 2 - 10) / wide);
        const date = new Date(model.day * 864e5);
        const first = new Date(FIRST * 864e5);
        expect(quarter, model.name).toBe(
          (date.getUTCFullYear() - first.getUTCFullYear()) * 4 +
            Math.floor(date.getUTCMonth() / 3) -
            Math.floor(first.getUTCMonth() / 3),
        );
        expect(quarter).toBeLessThan(quarters);
        spots.add([x, y, z].map((n) => n.toFixed(2)).join());
      }
      expect(spots.size).toBe(models.length);
      // The tall rows stand at the back, so they hide no other.
      expect(cityRow(0, room)).toBeLessThan(cityRow(makers.length - 1, room));
    },
  );

  it("names every tick once", () => {
    for (const axis of choices)
      for (const range of [RECENT, half, all]) {
        const names = ticksOf(axis, range).map((tick) => tick.id ?? tick.text);
        expect(new Set(names).size, axis).toBe(names.length);
      }
  });

  it("flattens to a plain chart in front of a wall", () => {
    for (const [yaw, pitch] of [
      [0, 0],
      [90, 0],
      [0, 90],
    ])
      expect(fovAt({ yaw, pitch, fov: 26 })).toBeCloseTo(FLAT_FOV);
    expect(fovAt({ yaw: 38, pitch: 20, fov: 26 })).toBeCloseTo(26);
  });

  it("has a thread stop for each test and a row for each large maker", () => {
    expect([...LOOM].sort()).toEqual(tests.map(({ id }) => id).sort());
    expect(makers).toHaveLength(10);
  });

  it("shows one stop's words at a time", () => {
    for (let p = 0; p <= acts.length - 1; p += 0.05) {
      const plain = acts.filter((_, i) => seenAt(p, i) > 0.02);
      expect(plain.length, `at ${p.toFixed(2)}`).toBeLessThanOrEqual(1);
    }
    acts.forEach((_, i) => expect(seenAt(i, i)).toBe(1));
  });
});
