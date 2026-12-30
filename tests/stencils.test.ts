import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MASKS } from "../src/cosmic/stencils";

// The stencils every bar, meter and legend mark is cut with (docs/DESIGN.md).
// They stand in the sheets as plain data URIs, so the sheets are held to the
// module that draws them.
const TOKENS = readFileSync("src/cosmic/tokens.css", "utf8");
const MOTION = readFileSync("src/cosmic/motion.css", "utf8");
const COMB = readFileSync("src/cosmic/comb.css", "utf8");
const plain = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Width and height of a stencil. */
const sizeOf = (mask: string) => {
  const svg = decodeURIComponent(mask);
  return [/ width='([\d.]+)'/, / height='([\d.]+)'/].map((size) =>
    Number(size.exec(svg)![1]),
  );
};

describe("the sheets", () => {
  it("the Pulse story carries the same stencils", () => {
    const pulse = readFileSync("public/continuum/pulse/95-cosmic.css", "utf8");
    const carried = Object.keys(MASKS).filter((name) =>
      pulse.includes(`  ${name}: `),
    ) as (keyof typeof MASKS)[];
    expect(carried).toContain("--ticks");
    expect(carried).toContain("--ring");
    for (const name of carried)
      expect(pulse).toContain(`  ${name}: ${MASKS[name]};`);
    // It uses none that it does not carry.
    for (const [, name] of pulse.matchAll(/mask: var\((--[\w-]+)\)/g))
      expect(pulse).toMatch(new RegExp(`  ${name}: `));
  });

  it.each(Object.entries(MASKS))(
    "tokens.css carries %s as drawn",
    (name, mask) => expect(TOKENS).toContain(`  ${name}: ${mask};`),
  );

  it("a bar is ticks that can be counted, and a mark is round", () => {
    // One whole tick in each tile, with air after it, so that a bar of any
    // length starts with a tick and never shows a half one inside.
    const [pitch] = sizeOf(MASKS["--ticks"]);
    const tick = Number(/M0 0h([\d.]+)v/.exec(MASKS["--ticks"])![1]);
    expect(tick).toBeLessThan(pitch);
    expect(tick / pitch).toBeGreaterThan(0.5);
    for (const name of ["--dot", "--ring", "--ring-dash"] as const) {
      const [width, height] = sizeOf(MASKS[name]);
      expect(width).toBe(height);
      expect(MASKS[name].match(/a[\d.]+ /g)).toHaveLength(2);
    }
  });

  it("a block comes into focus in one smooth move, never in steps", () => {
    const start = MOTION.indexOf("@keyframes cs-dither-in {");
    const frames = MOTION.slice(start, MOTION.indexOf("\n}\n", start));
    expect(start).toBeGreaterThanOrEqual(0);
    for (const part of ["opacity: 0", "transform: translateY("])
      expect(frames).toContain(part);
    // Its edges are sharp all the way: no blur, and no light around it.
    expect(frames).not.toMatch(/blur|shadow/);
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
    // The company's icon is no mark of a chart, and no control or bar is cut
    // to a honeycomb cell: those stand in charts and grounds only.
    expect(plain(COMB)).not.toMatch(/company-mark|brand|polygon\(/);
  });
});
