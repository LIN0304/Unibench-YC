import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fall } from "../scripts/intro/fall";
import timeline from "../scripts/intro/timeline.json";
import { dollars, models, percent } from "../src/front/blocks";
import { from, pair, readAt, tests } from "../src/front/data.json";

const { cuts, lines } = timeline;
const [dear, cheap] = [models[pair.old], models[pair.now]];
const recent = models.filter((m) => m.day >= from);
const film = readFileSync("scripts/intro/film.ts", "utf8");
/** The film's source without the breaks a formatter chooses. */
const bare = film.replace(/\s+/g, "").replace(/,([)\]}])/g, "$1");
const says = (words: string) => lines.some((line) => line.says === words);
const number = (label: string) =>
  tests.findIndex((test) => test.label === label);
const best = (test: number) =>
  Math.max(...recent.map((m) => m.scores[test] ?? 0));
const winners = (test: number) =>
  recent.filter((m) => m.scores[test] === best(test)).map((m) => m.name);

describe("the intro film tells the truth", () => {
  it("counts the newest models, and drops one name for each", () => {
    expect(says("23 new models in 60 days.")).toBe(true);
    expect(recent).toHaveLength(23);
    // Sixty days, the first and the last of them counted.
    expect(Date.parse(readAt) / 864e5 - from + 1).toBe(60);
    // The names that fall and the number that counts up are the data's own.
    expect(bare).toContain(
      "constfresh=models.filter((model)=>model.day>=from)",
    );
    expect(bare).toContain("constnames=[...fresh].sort(");
    expect(bare).toContain("String(fresh.length)");
  });

  it("stands one block for each of them, as tall as its score", () => {
    expect(says("Every block is an AI model.")).toBe(true);
    expect(says("Taller is better.")).toBe(true);
    expect(bare).toContain("hive(fresh.length,1)");
    expect(bare).toContain("(HIGH*score*grow(i))/100");
    // Nobody published a score for some: they stay an empty cell.
    expect(recent.some((m) => m.scores[number("Facts")] === null)).toBe(true);
    expect(bare).toContain("hollow:now===null");
    const hops = film.match(/const HOPS = \[([^\]]+)\]/)![1];
    const named = [...hops.matchAll(/"([^"]+)"/g)].map(([, name]) => name);
    expect(named.length).toBeGreaterThan(3);
    for (const name of named) expect(recent.map((m) => m.name)).toContain(name);
  });

  it("has a new winner on the new test", () => {
    expect(says("New test. New winner.")).toBe(true);
    const [facts, science] = [number("Facts"), number("Science")];
    expect(facts).toBeGreaterThanOrEqual(0);
    expect(science).toBeGreaterThanOrEqual(0);
    expect(winners(facts)).toHaveLength(1);
    // Two share the first place, and both get a name tag.
    expect(winners(science)).toHaveLength(2);
    expect(winners(science)).not.toContain(winners(facts)[0]);
    expect(bare).toContain(
      ".filter(({model})=>model.scores[SCIENCE]===best(SCIENCE))",
    );
    // The keys are the four tests of the front page.
    for (const [text, label] of [
      ["Maths", "Hard maths"],
      ["Coding", "Coding"],
    ])
      expect(film).toContain(`{ text: "${text}", test: ${number(label)} }`);
  });

  it("shows two real prices for one score", () => {
    expect(says("Two models. Same score.")).toBe(true);
    expect(percent(cheap.scores[0]!)).toBe(percent(dear.scores[0]!));
    expect(says("4× the price.")).toBe(true);
    expect(dear.price! / cheap.price!).toBe(4);
    expect([dollars(dear.price!), dollars(cheap.price!)]).toEqual([
      "$40",
      "$10",
    ]);
    // Four cells against one, each worth the cheap one's price.
    expect(bare).toContain("times=Math.round(dear.price!/cheap.price!)");
    expect(bare).toContain("Array.from({length:times}");
    expect(bare).toContain("sum=there*cheap.price!");
    expect(film).toContain("for a million tokens written");
  });

  it("says who tested each score it shows", () => {
    expect(says("Every score says who tested it.")).toBe(true);
    expect(film).toContain("Tested by Epoch AI");
    for (const test of tests)
      expect(new URL(test.url).hostname).toBe("epoch.ai");
    expect(bare).toContain('tests[test].url.replace("https://","")');
  });

  it("types no score and no price by hand", () => {
    const words = film.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(words).not.toMatch(/["'`][^"'`\n]*\d%/);
    expect(words).not.toMatch(/["'`]\$\d/);
  });

  it("says one thing at a time, and gives each time to be read", () => {
    lines.forEach(({ at, until, says: words }, i) => {
      if (i) expect(at, words).toBeGreaterThanOrEqual(lines[i - 1].until);
      const reading = words.split(" ").length / (until - at);
      expect(reading, words).toBeLessThan(5);
    });
    expect(lines.at(-1)!.until).toBeLessThanOrEqual(cuts.over);
    // Nobody waits for the point: the name is there in under ten seconds.
    expect(cuts.name).toBeLessThan(10);
  });

  it("has the same words for anyone who has them read out", () => {
    const captions = readFileSync("public/intro/unibench-intro.vtt", "utf8");
    const words = captions
      .split("\n")
      .filter((line) => line && !/^WEBVTT|-->/.test(line));
    expect(words).toEqual(lines.map((line) => line.says));
  });

  it("is there in both shapes, as long as the page says", () => {
    for (const shape of ["wide", "tall"]) {
      const file = `public/intro/unibench-intro-${shape}`;
      expect(existsSync(`${file}.jpg`)).toBe(true);
      // The movie's own header: ticks a second, then its length in ticks.
      const movie = readFileSync(`${file}.mp4`);
      const head = movie.indexOf("mvhd") + 4;
      const seconds =
        movie.readUInt32BE(head + 16) / movie.readUInt32BE(head + 12);
      expect(Math.abs(seconds - cuts.over)).toBeLessThan(0.1);
    }
    const page = readFileSync("src/front/Front.tsx", "utf8");
    expect(page).toContain(`UniBench in ${Math.round(cuts.over)} seconds`);
  });
});

describe("things that fall", () => {
  const room = { left: 0, right: 400, floor: 300 };
  const box = (x: number, y: number, more = {}) => ({
    ...{ x, y, a: 0, hw: 40, hh: 15 },
    ...more,
  });

  it("come to rest on the floor and on each other", () => {
    const pile = fall([box(200, 0), box(210, -120)], room, 3);
    expect(pile.at(0, 3).y).toBeCloseTo(285, -0.5);
    expect(pile.at(1, 3).y).toBeCloseTo(255, -0.5);
    expect(pile.hits.length).toBeGreaterThan(1);
    expect(pile.hits.every(({ at, hard }) => at > 0 && hard > 0)).toBe(true);
  });

  it("stay inside the picture, and fall the same way every time", () => {
    const many = Array.from({ length: 24 }, (_, i) =>
      box(60 + ((i * 97) % 280), -60, { at: i * 0.08, a: i * 0.7 }),
    );
    const [one, two] = [fall(many, room, 4), fall(many, room, 4)];
    many.forEach((_, i) => {
      const { x, y } = one.at(i, 4);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(400);
      expect(y).toBeLessThan(300);
      expect(two.at(i, 4)).toEqual(one.at(i, 4));
    });
  });

  it("hang where they are until something hits them", () => {
    const pile = fall(
      [box(200, 100, { hangs: true }), box(200, -60, { at: 0.5 })],
      room,
      3,
    );
    expect(pile.at(0, 0.5).y).toBe(100);
    expect(pile.at(0, 3).y).toBeGreaterThan(200);
  });
});
