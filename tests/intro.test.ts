import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import timeline from "../scripts/intro/timeline.json";
import { models, percent } from "../src/front/blocks";
import { from, pair, readAt, tests } from "../src/front/data.json";

const { cuts, lines, takes } = timeline;
const said = Object.fromEntries(lines.map((line) => [line.id, line]));
const [dear, cheap] = [models[pair.old], models[pair.now]];
const recent = models.filter((m) => m.recent);
const film = readFileSync("scripts/intro/film.ts", "utf8");
const footage = readFileSync("scripts/intro/takes.mjs", "utf8");

describe("the intro film tells the truth", () => {
  it("opens on two real prices for one score", () => {
    expect(said.dear.says).toContain("fifteen dollars");
    expect(dear.price).toBe(15);
    expect(said.cheap.says).toContain("fifty cents");
    expect(cheap.price).toBe(0.5);
    expect(said.same.says).toContain("the same score");
    expect(percent(cheap.scores[0]!)).toBe(percent(dear.scores[0]!));
    expect(tests[0].label).toBe("Hard maths");
    expect(film).toContain("on a hard maths test");
    // The voice says it short; the picture says for how much writing.
    expect(film).toContain("for the same amount of writing (a million tokens)");
    // What is written large comes from the data, not from the keyboard.
    expect(film).toContain("dollars(dear.price!)");
    expect(film).toContain("Math.round(dear.price! / cheap.price!)");
    expect(said.pair.says).toContain("thirty times the price");
    expect(dear.price! / cheap.price!).toBe(30);
  });

  it("counts the models, all of them and the newest", () => {
    expect(said.flood.says).toContain("hundreds of AI models");
    expect(models.length).toBeGreaterThanOrEqual(200);
    expect(said.count.says).toContain("Thirty-eight");
    expect(recent).toHaveLength(38);
    expect(said.count.says).toContain("last three months");
    const days = Date.parse(readAt) / 864e5 - from;
    expect(days).toBeGreaterThan(88);
    expect(days).toBeLessThan(96);
    // The number over the date bar follows the page's own handle.
    expect(film).toContain("models.filter((m) => m.day >= day).length");
  });

  it("names the tests in the order the hand touches them", () => {
    expect(said.tests.says).toBe("Maths. Coding. Science.");
    expect(tests.slice(0, 3).map((test) => test.label)).toEqual([
      "Hard maths",
      "Coding",
      "Science",
    ]);
    const touched = [
      ...footage.matchAll(/at: ([\d.]+), tap: button\(page, "(\w+)"\)/g),
    ];
    expect(touched.map(([, , name]) => name)).toEqual(["Coding", "Science"]);
    for (const [, at] of touched) {
      const seen = Number(at) - takes.pick.from + takes.pick.at;
      expect(seen).toBeGreaterThan(said.tests.at);
      expect(seen).toBeLessThan(said.tests.at + said.tests.for);
    }
  });

  it("shows who tested the number that is tapped", () => {
    expect(said.who.says).toContain("who tested it");
    expect(footage).toContain('page.locator(".front-number")');
    expect(new URL(tests[0].url).hostname).toBe("epoch.ai");
  });

  it("leaves real gaps", () => {
    expect(said.blank.says).toContain("We leave it blank.");
    expect(recent.some((m) => m.scores[0] === null)).toBe(true);
    expect(film).toContain("fresh.filter((m) => m.scores[0] === null)");
  });

  it("says each line in its own scene, one after the other", () => {
    const order = Object.entries(cuts);
    lines.forEach(({ id, at, for: long }, i) => {
      const scene = { old: "new", please: "trust" }[id] ?? id;
      const place = order.findIndex(([name]) => name === scene);
      expect(at, id).toBeGreaterThanOrEqual(order[place][1]);
      expect(at + long, id).toBeLessThanOrEqual(order[place + 1][1]);
      if (i) expect(at, id).toBeGreaterThan(lines[i - 1].at + lines[i - 1].for);
    });
    // Nobody waits for the point: the product is there in under 15 seconds.
    expect(cuts.one).toBeLessThan(15);
  });

  it("has footage for as long as the site is on the screen", () => {
    const seen = {
      pick: ["one", "new"],
      range: ["new", "trust"],
      proof: ["who", "blank"],
    } as const;
    for (const [name, [first, last]] of Object.entries(seen)) {
      const take = takes[name as keyof typeof takes];
      expect(footage).toContain(`${name}: {`);
      // It may stand still for a breath before a cut, never for longer.
      expect(take.at - cuts[first]).toBeLessThanOrEqual(0.35);
      const over = take.at + take.to - take.from;
      expect(cuts[last] - over, name).toBeLessThanOrEqual(1.5);
    }
  });

  it("has captions with the words of the voice", () => {
    const captions = readFileSync("public/intro/unibench-intro.vtt", "utf8");
    const words = captions
      .split("\n")
      .filter((line) => line && !/^WEBVTT|-->/.test(line))
      .join(" ");
    expect(words).toBe(lines.map((line) => line.says).join(" "));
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
