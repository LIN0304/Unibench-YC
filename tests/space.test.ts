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
  CAMPS,
  IN_OTHERS,
  OTHERS,
  behind,
  campInk,
  campOf,
  cheaper,
  countOf,
  makerWord,
  recent,
  records,
  recordsOf,
  streetOf,
  streets,
  tests,
  valueOn,
  valueWords,
  within,
} from "../src/space/data";
import type { AxisId, Range } from "../src/space/data";
import {
  LEVELS,
  acts,
  cheaperWords,
  minds,
  raceWords,
  rooms,
  story,
  winners,
  winnersWords,
} from "../src/space/acts";
import {
  FLAT_FOV,
  cityCell,
  fovAt,
  laneZ,
  lanes,
  layoutOf,
  priceScale,
  shelf,
  ticksOf,
  timeScale,
} from "../src/space/layout";
import type { Axes, Room } from "../src/space/layout";
import { COLUMN_FORM } from "../src/space/gl";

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

describe("the two camps", () => {
  it("counts every model once", () => {
    expect(countOf("closed") + countOf("open")).toBe(models.length);
    expect(CAMPS.every((camp) => countOf(camp) > 90)).toBe(true);
    expect(campInk.closed).not.toBe(campInk.open);
  });

  it("has a street for Kimi, GLM and MiniMax, none for Mistral AI or ByteDance", () => {
    const names = lanes.map(({ maker }) => maker && makerWord(maker));
    for (const name of ["Kimi", "GLM", "MiniMax", "SpaceXSI", "Anthropic"])
      expect(names).toContain(name);
    for (const maker of IN_OTHERS) {
      expect(makers).not.toContain(maker);
      expect(names).not.toContain(maker);
      // They are counted, under "Others".
      for (const model of models.filter((one) => one.maker === maker))
        expect(streets[streetOf(model)]).toMatchObject({
          camp: campOf(model),
          maker: OTHERS,
        });
    }
  });

  it("puts every model in a street of its own camp", () => {
    for (const model of models)
      expect(streets[streetOf(model)].camp, model.name).toBe(campOf(model));
    // A camp's streets lie together, one after the other.
    const order = streets.map(({ camp }) => camp).join();
    expect(order).toMatch(/^(closed,?)+(open,?)+$/);
  });

  it("counts how far the open camp is behind, for each test", () => {
    for (const { id } of tests) {
      const { open, first, months } = behind(id);
      const score = open.scores[id]![0];
      expect(campOf(open)).toBe("open");
      expect(score).toBe(
        Math.max(
          ...models
            .filter((model) => campOf(model) === "open")
            .map((model) => model.scores[id]?.[0] ?? -1),
        ),
      );
      if (months === 0) continue;
      // The first closed model that did as well, and none before it.
      expect(campOf(first)).toBe("closed");
      expect(first.scores[id]![0]).toBeGreaterThanOrEqual(score);
      for (const model of models)
        if (campOf(model) === "closed" && model.day < first.day)
          expect(model.scores[id]?.[0] ?? -1, model.name).toBeLessThan(score);
    }
  });

  it("follows a price down, never up", () => {
    for (const level of LEVELS) {
      const steps = cheaper("maths", level);
      expect(steps.length).toBeGreaterThan(1);
      steps.forEach((model, i) => {
        expect(model.scores.maths![0]).toBeGreaterThanOrEqual(level);
        if (!i) return;
        expect(model.day).toBeGreaterThanOrEqual(steps[i - 1].day);
        expect(model.price![0]).toBeLessThan(steps[i - 1].price![0]);
      });
    }
  });
});

describe("what the page says", () => {
  const short = ({ title, line }: { title: string; line: string }) => {
    expect(title.split(" ").length, title).toBeLessThanOrEqual(7);
    expect(line.split(" ").length, line).toBeLessThanOrEqual(30);
  };
  it("is short, whatever the reader chooses", () => {
    acts.forEach(short);
    for (const { id } of tests) short(raceWords(id));
    LEVELS.map(cheaperWords).forEach(short);
    (["all", ...CAMPS] as const).map(winnersWords).forEach(short);
    expect(rooms.map(({ shape }) => shape)).toEqual(["city", "room"]);
  });

  it("is true today", () => {
    const said = (id: string) => {
      const { title, line } = acts.find((act) => act.id === id)!;
      return `${title} ${line}`;
    };
    expect(said("all")).toContain(`${models.length} AI models`);
    const maths = recordsOf("maths", "closed");
    const at = (i: number) => Math.round(maths.at(i)!.scores.maths![0]);
    expect(said("race")).toContain(`from ${at(0)}% to ${at(-1)}%`);
    // "Months behind": the middle one of the ten.
    const lags = tests.map(({ id }) => behind(id).months).sort((a, b) => a - b);
    expect(story.usual).toBe(lags[5]);
    expect(said("behind")).toContain(`${story.usual} months behind`);
    const steps = cheaper("maths", LEVELS[0]);
    expect(said("cheaper")).toContain(
      `${Math.round(steps[0].price![0] / steps.at(-1)!.price![0])} times cheaper`,
    );
    // "Reasoning is not knowing."
    expect(story.gap.scores.maths![0]).toBeGreaterThan(70);
    expect(story.gap.scores.facts![0]).toBeLessThan(35);
    expect(said("know")).toContain(story.gap.name);
    expect(new Set(minds.map(({ maker }) => maker)).size).toBe(minds.length);
    // "No model wins all ten tests."
    expect(tests).toHaveLength(10);
    const best = winners("all").map(({ best }) => best);
    for (const model of recent)
      expect(best.every((ones) => ones.includes(model))).toBe(false);
    for (const camp of CAMPS)
      for (const { best } of winners(camp))
        expect(best.every((model) => campOf(model) === camp)).toBe(true);
  });
});

describe("the room", () => {
  const sizes: [string, Room][] = [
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

  it.each(sizes)("holds every block in the %s room", (_, room) => {
    const looks: [Parameters<typeof layoutOf>[0], Axes][] = [
      ...rooms.map(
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

  it.each(sizes)(
    "gives every model a plate of its own, large enough to see, in the %s room",
    (_, room) => {
      const { at, size, form } = layoutOf(
        "city",
        rooms[0].axes,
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
      // Every lane is inside the city, one before the other.
      const z = lanes.map((_, lane) => laneZ(lane, room));
      expect(z).toEqual([...z].sort((a, b) => a - b));
      expect(Math.max(...z.map(Math.abs))).toBeLessThan(room.d / 2);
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
      // Whichever way round, and however often.
      [180, 0],
      [-90, 0],
      [450, 0],
    ])
      expect(fovAt({ yaw, pitch, fov: 26 })).toBeCloseTo(FLAT_FOV);
    expect(fovAt({ yaw: 38, pitch: 20, fov: 26 })).toBeCloseTo(26);
  });
});
