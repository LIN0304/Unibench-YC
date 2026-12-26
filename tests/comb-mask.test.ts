import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MASKS, cellPath } from "../src/cosmic/combMask";

// The stencils every bar, meter, legend mark and arriving block is cut with
// (docs/DESIGN.md). They stand in the sheets as plain data URIs, so the
// sheets are held to the module that draws them.
const TOKENS = readFileSync("src/cosmic/tokens.css", "utf8");
const MOTION = readFileSync("src/cosmic/motion.css", "utf8");
const COMB = readFileSync("src/cosmic/comb.css", "utf8");
const plain = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The corners of every cell in a path, as [x, y]. */
const corners = (d: string) =>
  d
    .split("M")
    .slice(1)
    .map((cell) => {
      const [start, ...rest] = cell.replace("z", "").split(/(?=[lh])/);
      let [x, y] = start.split(" ").map(Number);
      return [
        [x, y],
        ...rest.map((step) => {
          const [dx, dy = 0] = step.slice(1).split(" ").map(Number);
          return [(x += dx), (y += dy)];
        }),
      ];
    });

describe("a cell", () => {
  it("is a regular hexagon that lies on a side", () => {
    const [cell] = corners(cellPath(10, 10, 6));
    expect(cell).toHaveLength(6);
    for (const [x, y] of cell)
      expect(Math.hypot(x - 10, y - 10)).toBeCloseTo(6, 1);
    // Its top is an edge, not a corner.
    const top = Math.min(...cell.map(([, y]) => y));
    expect(cell.filter(([, y]) => Math.abs(y - top) < 0.05)).toHaveLength(2);
  });
});

describe("the sheets", () => {
  it("the Pulse story carries the same stencils", () => {
    const pulse = readFileSync("public/continuum/pulse/95-cosmic.css", "utf8");
    for (const name of ["--comb", "--cell-full", "--cell-line", "--cell-dash"] as const)
      expect(pulse).toContain(`  ${name}: ${MASKS[name]};`);
  });

  it.each(Object.entries(MASKS))("tokens.css carries %s as drawn", (name, mask) =>
    expect(TOKENS).toContain(`  ${name}: ${mask};`),
  );

  it("a row is whole cells and nothing of the rows beside it", () => {
    const svg = decodeURIComponent(MASKS["--comb"]);
    expect(svg.match(/M/g)).toHaveLength(1);
    const [width, height] = [/ width='([\d.]+)'/, / height='([\d.]+)'/].map(
      (size) => Number(size.exec(svg)![1]),
    );
    // Side by side on their flat sides: as wide as such a cell is, exactly.
    expect(width).toBeCloseTo((height * Math.sqrt(3)) / 2, 1);
  });

  it("a block comes into focus in one smooth move, never in steps", () => {
    const start = MOTION.indexOf("@keyframes cs-dither-in {");
    const frames = MOTION.slice(start, MOTION.indexOf("\n}\n", start));
    expect(start).toBeGreaterThanOrEqual(0);
    for (const part of ["opacity: 0", "filter: blur(", "transform: translateY("])
      expect(frames).toContain(part);
    // Only where it comes from is written: it always ends as the block itself.
    expect(frames).not.toMatch(/\bto \{|100%|mask/);
    expect(MOTION.slice(0, start)).not.toMatch(/steps\(/);
  });

  it("drops the opening under both reduced-motion triggers", () => {
    const media = MOTION.indexOf("@media (prefers-reduced-motion: reduce)");
    const switched = MOTION.indexOf(":root.motion-reduced");
    expect(media).toBeGreaterThanOrEqual(0);
    expect(switched).toBeGreaterThan(media);
    for (const net of [MOTION.slice(media, switched), MOTION.slice(switched)])
      expect(net).toContain("animation: none !important;");
    // No block wears a mask, so one that does not move is whole.
    expect(plain(MOTION)).not.toMatch(/mask-image/);
    expect(plain(MOTION)).not.toMatch(/\[data-motion/);
  });

  it("cuts marks with the stencils and nothing else", () => {
    for (const mask of COMB.matchAll(/mask(?:-image)?:\s*([^;\s]+)/g))
      expect(Object.keys(MASKS).map((name) => `var(${name})`)).toContain(
        mask[1],
      );
    // The company's icon is the one thing left with square tiles.
    expect(plain(COMB)).not.toMatch(/company-mark|brand/);
  });
});
