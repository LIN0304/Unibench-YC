import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EMBER,
  HOT,
  TALL,
  along,
  models,
  percent,
  priceAt,
  standsOf,
} from "../src/front/blocks";
import type { Plan } from "../src/front/blocks";
import data from "../src/front/data.json";
import { isFront } from "../src/front/route";
import { frontData } from "../src/front/source";
import { packDisc } from "../src/lib/disc";
import { scoreObservations } from "../src/lib/modelScores";
import { RECENT, models as records, tests } from "../src/space/data";

const at = (href: string) => isFront(new URL(href, "https://example.com"));

describe("the front door's address", () => {
  it("stands at / and leaves every other address to the product", () => {
    expect(at("/")).toBe(true);
    expect(at("/?campaign=release-notes")).toBe(true);
    expect(at("/?view=unknown")).toBe(true);
    for (const href of [
      "/dashboard",
      "/pulse",
      "/pulse#v=4&act=compare",
      // Links saved before the story and the dashboard had their own.
      "/#v=4&act=compare",
      "/?view=models",
    ])
      expect(at(href), href).toBe(false);
  });
});

describe("the front door's figures", () => {
  it("are the records' own", () => {
    expect(data).toEqual(JSON.parse(JSON.stringify(frontData)));
    expect(data.numeric).toBe(
      scoreObservations.filter((o) => o.value !== null).length,
    );
    expect(models).toHaveLength(records.length);
    const ids = data.tests.map(
      ({ name }) => tests.find((test) => test.name === name)!.id,
    );
    models.forEach((model, i) => {
      const record = records[i];
      expect(model.name).toBe(record.name);
      expect(model.price).toBe(record.price?.[0] ?? null);
      expect(model.recent).toBe(record.day >= RECENT.from);
      // A number nobody published stays missing; it is never a zero.
      expect(model.scores).toEqual(
        ids.map((id) => record.scores[id]?.[0] ?? null),
      );
    });
  });

  it("have a source each", () => {
    for (const { url } of [...data.tests, data.pair.page])
      expect(url).toMatch(/^https:\/\//);
    const { price } = records[data.pair.now];
    expect(price![1]).toBeTruthy();
  });

  it("set two models with the same score at the furthest prices", () => {
    const [old, now] = [models[data.pair.old], models[data.pair.now]];
    expect(old.recent).toBe(false);
    expect(now.recent).toBe(true);
    expect(percent(now.scores[0]!)).toBe(percent(old.scores[0]!));
    // "30 times the price", whole and not rounded up.
    const times = old.price! / now.price!;
    expect(times).toBe(Math.round(times));
    for (const a of models)
      for (const b of models)
        if (
          !a.recent &&
          b.recent &&
          a.price &&
          b.price &&
          a.scores[0] !== null &&
          b.scores[0] !== null &&
          b.scores[0] >= a.scores[0] &&
          percent(a.scores[0]) === percent(b.scores[0])
        )
          expect(a.price / b.price).toBeLessThanOrEqual(times);
  });

  it("are the ones index.html shows before any script", () => {
    const page = readFileSync("index.html", "utf8");
    const front = readFileSync("src/front/Front.tsx", "utf8").replace(
      /\s+/g,
      " ",
    );
    const line =
      "See who scores best, what it costs and where each number comes from.";
    expect(page).toContain(`<p>${line}</p>`);
    expect(front).toContain(line);
    expect(page).toContain(
      "<h1><span>AI model scores </span><span>you can check.</span></h1>",
    );
  });
});

describe("the blocks", () => {
  const plan = (phone: boolean): Plan => ({
    size: phone ? { w: 440, h: 764 } : { w: 1440, h: 900 },
    phone,
    views: Array.from({ length: 5 }, () =>
      phone
        ? { x: 20, y: 250, w: 400, h: 340 }
        : { x: 620, y: 140, w: 760, h: 660 },
    ),
  });
  const pair = [data.pair.old, data.pair.now];
  for (const phone of [false, true]) {
    const name = phone ? "a phone" : "a desktop";
    const [scores, price, source, gaps, mark] = standsOf(0, plan(phone), pair);

    it(`stand as high as their score, on ${name}`, () => {
      for (const { at, size } of [scores, price])
        models.forEach(({ scores: [score], price: usd }, i) => {
          const tall = size[i * 3 + 1];
          if (score === null || (size === price.size && usd === null))
            return expect(tall).toBe(0);
          expect(tall).toBeCloseTo(Math.max(0.3, (score / 100) * TALL), 4);
          // They all stand on the floor, so their tops can be compared.
          expect(at[i * 3 + 1] - tall / 2).toBeCloseTo(0, 5);
        });
    });

    it(`give every column a cell of its own, on ${name}`, () => {
      for (const { at, size } of [scores, price]) {
        const shown = models.flatMap((_, i) =>
          size[i * 3]
            ? [`${at[i * 3].toFixed(2)},${at[i * 3 + 2].toFixed(2)}`]
            : [],
        );
        expect(shown.length).toBeGreaterThan(40);
        expect(new Set(shown).size).toBe(shown.length);
      }
    });

    it(`lie dearer to the right, and only with a price, on ${name}`, () => {
      const shown = models
        .map((model, i) => ({ model, i }))
        .filter(({ i }) => price.size[i * 3] > 0);
      expect(shown.length).toBeGreaterThan(40);
      for (const { model, i } of shown) {
        expect(model.price).not.toBeNull();
        expect(model.scores[0]).not.toBeNull();
        // Its cell is the one its price falls in, or the next.
        expect(
          Math.abs(price.at[i * 3] - along(priceAt(model.price!))),
        ).toBeLessThan(1.01);
      }
    });

    it(`leave an empty outline where there is no score, on ${name}`, () => {
      const places = new Set<string>();
      models.forEach(({ scores: [score] }, i) => {
        expect(gaps.filled[i]).toBe(score === null ? 0 : 1);
        places.add(`${gaps.at[i * 3]},${gaps.at[i * 3 + 2]}`);
      });
      expect(places.size).toBe(models.length);
    });

    it(`close up into the company mark, on ${name}`, () => {
      expect(mark.tiles).toHaveLength(7);
      expect(mark.tiles!.map((tile) => tile.ink)).toEqual([
        ...Array(6).fill(EMBER),
        HOT,
      ]);
      // Every block lies inside the tile it helps to build, in its ink.
      models.forEach((_, i) => {
        if (!mark.size[i * 3]) return;
        const at = [...mark.at.subarray(i * 3, i * 3 + 3)];
        const home = mark.tiles!.filter((tile) =>
          [0, 1].every((d) => Math.abs(tile.at[d] - at[d]) < tile.side / 2),
        );
        expect(home).toHaveLength(1);
        [...mark.ink.subarray(i * 3, i * 3 + 3)].forEach((part, d) =>
          expect(part).toBeCloseTo(home[0].ink[d], 5),
        );
      });
    });

    it(`step up to the newer one, the only one lit, on ${name}`, () => {
      const { now } = data.pair;
      expect(source.look.aim[0]).toBeCloseTo(source.at[now * 3], 4);
      expect(source.look.aim[2]).toBeCloseTo(source.at[now * 3 + 2], 4);
      expect(source.look.zoom).toBeGreaterThan(price.look.zoom * 2);
      const lit = models.flatMap((_, i) =>
        source.size[i * 3] &&
        EMBER.every(
          (part, d) => Math.abs(source.ink[i * 3 + d] - part) < 1e-5,
        )
          ? [i]
          : [],
      );
      expect(lit).toEqual([now]);
    });
  }
});

describe("the disc", () => {
  it("takes any number of groups", () => {
    for (const groups of [[1], [3, 1], [400], [0, 5]]) {
      const { seats: all } = packDisc(groups);
      expect(all).toHaveLength(groups.reduce((a, b) => a + b, 0));
      expect(all.every((seat) => seat.far < 1)).toBe(true);
    }
  });
});
