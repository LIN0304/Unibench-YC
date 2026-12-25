import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seats } from "../src/front/field";
import data from "../src/front/data.json";
import { isFront } from "../src/front/route";
import { frontData } from "../src/front/source";
import { packDisc } from "../src/lib/disc";
import { scoreObservations } from "../src/lib/modelScores";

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
  it("are the reports' own", () => {
    expect(data).toEqual(JSON.parse(JSON.stringify(frontData)));
    const numeric = scoreObservations.filter((o) => o.value !== null).length;
    expect(data.numeric).toBe(numeric);
    expect(data.missing).toBe(scoreObservations.length - numeric);
    const letters = data.field.join("");
    expect(letters).toHaveLength(scoreObservations.length);
    expect(letters.replace(/[a-z]/g, "")).toHaveLength(data.missing);
  });

  it("put every score on the square of its own result", () => {
    const letters = data.field.join("");
    for (const board of data.boards) {
      expect(board.url).toMatch(/^https:\/\//);
      for (const row of board.rows) {
        expect(row.share).toBeGreaterThan(0);
        expect(row.share).toBeLessThanOrEqual(1);
        // A small letter: the square of a result with a number.
        expect(letters[row.square]).toMatch(/[a-z]/);
      }
      // Highest first, one test in one report, never an average.
      const shares = board.rows.map((row) => row.share);
      expect(shares).toEqual([...shares].sort((a, b) => b - a));
    }
  });

  it("are the ones index.html shows before any script", () => {
    const page = readFileSync("index.html", "utf8");
    expect(page).toContain(
      `${data.numeric.toLocaleString("en-US")} published test results, each linked to the report it came from.`,
    );
    expect(page).toContain(
      "<h1><span>AI model scores </span><span>you can check.</span></h1>",
    );
  });
});

describe("the disc", () => {
  it("seats every result, none on another", () => {
    const { tiles, pitch } = seats(data.field, data.inks);
    expect(tiles).toHaveLength(scoreObservations.length);
    expect(tiles.filter((tile) => tile.hollow)).toHaveLength(data.missing);
    const places = tiles.map(({ far, turn }) => [
      far * Math.cos(turn),
      far * Math.sin(turn),
    ]);
    let nearest = Infinity;
    places.forEach(([x, y], i) => {
      expect(Math.hypot(x, y)).toBeLessThan(1);
      for (let j = 0; j < i; j += 1)
        nearest = Math.min(
          nearest,
          Math.hypot(x - places[j][0], y - places[j][1]),
        );
    });
    expect(nearest).toBeGreaterThan(pitch * 0.9);
  });

  it("takes any number of groups", () => {
    for (const groups of [[1], [3, 1], [400], [0, 5]]) {
      const { seats: all } = packDisc(groups);
      expect(all).toHaveLength(groups.reduce((a, b) => a + b, 0));
      expect(all.every((seat) => seat.far < 1)).toBe(true);
    }
  });
});
