import { describe, expect, it } from "vitest";
import { inkOf } from "../src/agents/pictures";
import { YOU } from "../src/agents/play";
import { proofs, whys } from "../src/evidence/facts";
import { PARTS, PART_OWN, PART_REST } from "../src/lib/inks";
import { campInk } from "../src/space/data";
import { BLUE, EMBER } from "../src/studio/pictures";

// The colours of the parts of a whole (src/lib/inks.ts): the Sources bar, the
// companies side by side, the reports of one matrix. Unlike the rest of the
// page they are told apart by hue, so they are held to numbers here: on a
// dark panel, and for readers who do not see red or green.
const PANEL = "#0d0b0a";
type RGB = [number, number, number];
const lin = (hex: string) =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
const luminance = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(lin(a)), luminance(lin(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const oklab = ([r, g, b]: RGB): RGB => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
/** Machado, Oliveira and Fernandes (2009), full strength, on linear light. */
const SIGHT: Record<string, RGB[]> = {
  usual: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
};
const seen = (hex: string, sight: RGB[]) => {
  const c = lin(hex);
  return oklab(
    sight.map((row) =>
      Math.min(
        1,
        Math.max(
          0,
          row.reduce((sum, k, i) => sum + k * c[i], 0),
        ),
      ),
    ) as RGB,
  );
};
const deltaE = (a: string, b: string, sight: RGB[]) => {
  const [x, y] = [seen(a, sight), seen(b, sight)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const pairs = PARTS.slice(1).map((ink, i) => [PARTS[i], ink] as const);

describe("the colours of parts", () => {
  it("are eight, none twice", () => {
    expect(PARTS).toHaveLength(8);
    expect(new Set([...PARTS, PART_REST, PART_OWN]).size).toBe(10);
  });

  it("stand out from the panel", () => {
    for (const ink of [...PARTS, PART_REST, PART_OWN])
      expect(contrast(ink, PANEL), ink).toBeGreaterThanOrEqual(3);
  });

  it("keep neighbours apart for every reader", () => {
    for (const [a, b] of pairs) {
      expect(deltaE(a, b, SIGHT.usual), `${a} ${b}`).toBeGreaterThan(15);
      for (const sight of ["protan", "deutan"])
        expect(
          deltaE(a, b, SIGHT[sight]),
          `${sight} ${a} ${b}`,
        ).toBeGreaterThan(8);
    }
  });

  // Colours that stand anywhere beside each other, not only next to the last.
  it.each([
    ["the two camps", Object.values(campInk)],
    ["the two sides of a duel", [EMBER, BLUE]],
    ["the agents and the reader", [0, 1, 2, 3, YOU].map(inkOf)],
    ["what a limit is about", whys.map(({ ink }) => ink)],
    ["how sure we are", proofs.map(({ ink }) => ink)],
  ])("keep %s apart, whichever two meet", (_, inks) => {
    for (const [i, a] of inks.entries()) {
      expect(contrast(a, PANEL), a).toBeGreaterThanOrEqual(3);
      for (const b of inks.slice(i + 1)) {
        expect(deltaE(a, b, SIGHT.usual), `${a} ${b}`).toBeGreaterThan(15);
        for (const sight of ["protan", "deutan"])
          expect(
            deltaE(a, b, SIGHT[sight]),
            `${sight} ${a} ${b}`,
          ).toBeGreaterThan(8);
      }
    }
  });
});
