import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import timeline from "../scripts/intro/timeline.json";
import { leaders, models, percent } from "../src/front/blocks";
import { pair, tests } from "../src/front/data.json";

const { cuts, lines } = timeline;
const said = Object.fromEntries(lines.map((line) => [line.id, line]));
const [old, now] = [models[pair.old], models[pair.now]];
const film = readFileSync("scripts/intro/film.ts", "utf8");

describe("the intro film tells the truth", () => {
  it("counts the models it shows", () => {
    expect(said.ask.says).toContain("hundreds of AI models");
    expect(models.length).toBeGreaterThanOrEqual(200);
  });

  it("raises each block as high as its score on a maths test", () => {
    expect(said.line.says).toContain("better it is at maths");
    expect(tests[0].label).toBe("Hard maths");
    // The names it flies are the best three of the front page.
    expect(film).toContain("const best = leaders(0, 3);");
    const [first] = leaders(0, 3);
    const top = Math.max(
      ...models.filter((m) => m.recent).map((m) => m.scores[0] ?? 0),
    );
    expect(models[first].scores[0]).toBe(top);
  });

  it("names two real prices for one score", () => {
    expect(said.same.says).toContain("These two score the same.");
    expect(percent(now.scores[0]!)).toBe(percent(old.scores[0]!));
    expect(said.dear.says).toContain("fifteen dollars");
    expect(old.price).toBe(15);
    expect(said.cheap.says).toContain("fifty cents");
    expect(now.price).toBe(0.5);
    // "30 times the price." is worked out from the two, not typed.
    expect(film).toContain(
      "const times = models[old].price! / models[now].price!;",
    );
    expect(old.price! / now.price!).toBe(30);
    // The voice says "the same amount of writing"; the picture says how much.
    expect(film).toContain("Price for a million tokens");
  });

  it("shows who measured the number that turns", () => {
    expect(said.who.says).toContain("where it came from");
    expect(film).toContain('textContent = "Epoch AI"');
    expect(new URL(tests[0].url).hostname).toBe("epoch.ai");
  });

  it("leaves real gaps", () => {
    expect(said.empty.says).toContain("we leave it empty");
    expect(models.some((m) => m.scores[0] === null)).toBe(true);
  });

  it("says each line in its own scene, one after the other", () => {
    const scenes: [string, number, number][] = [
      ["ask", 0, cuts.line],
      ["line", cuts.line, cuts.price],
      ["same", cuts.price, cuts.dear],
      ["dear", cuts.pair, cuts.cheap],
      ["cheap", cuts.dear, cuts.source],
      ["who", cuts.source, cuts.gaps],
      ["empty", cuts.gaps, cuts.mark],
      ["end", cuts.mark, cuts.over],
    ];
    expect(lines.map((line) => line.id)).toEqual(scenes.map(([id]) => id));
    scenes.forEach(([id, from, to], i) => {
      const { at, for: long } = said[id];
      expect(at, id).toBeGreaterThanOrEqual(from);
      expect(at + long, id).toBeLessThanOrEqual(to);
      if (i) {
        const before = lines[i - 1];
        expect(at, id).toBeGreaterThan(before.at + before.for);
      }
    });
    // Each price lands while its own line is spoken.
    for (const id of ["dear", "cheap"] as const) {
      expect(cuts[id]).toBeGreaterThan(said[id].at);
      expect(cuts[id]).toBeLessThan(said[id].at + said[id].for);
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
