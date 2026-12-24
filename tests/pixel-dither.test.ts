// Ported from LIN0304/ray-blog app/cosmic-scale/motion/pixelDither.test.ts
// @42a3fb2 (same owner). The level math, travel, exit, entry-window and
// pattern tests are the reference's, unchanged. Its stylesheet contract
// (pixel.module.css, cosmic-scale.module.css) and scroll-engine tests stay
// behind: here the masks live in src/cosmic/primitives.css and
// src/cosmic/motion.css, and the last block checks those instead.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BAYER4, PX } from "../src/cosmic/pixelGrammar";
import {
  DITHER_LEVELS,
  DITHER_TILE,
  EXIT_REVEAL,
  FINALE_REVEAL,
  FINALE_WINDOW,
  MODULE_REVEAL,
  PX_LEVEL_TEXT,
  REVEAL_WINDOW,
  type RevealTiming,
  SCENE_REVEAL,
  TRAVEL_STEPS,
  WIPE_LEAD_CELLS,
  WIPE_RAMP_CELLS,
  WIPE_STRIP,
  bootCellMask,
  bootCellOffsets,
  cellLit,
  cellPath,
  ditherLevel,
  exitLevel,
  levelMask,
  revealEnter,
  revealLevel,
  revealProgress,
  revealTravel,
  wipeLevelAt,
  wipeStripMask,
} from "../src/cosmic/pixelDither";

const PRIMITIVES_CSS = readFileSync("src/cosmic/primitives.css", "utf8");
const MOTION_CSS = readFileSync("src/cosmic/motion.css", "utf8");

/** Cells covered by a cellPath() string, as "x,y" keys in PX units. */
function pathCells(d: string): Set<string> {
  const cells = new Set<string>();
  const run = /M(\d+) (\d+)h(\d+)v(\d+)h-(\d+)z/g;
  let consumed = 0;
  for (let match = run.exec(d); match; match = run.exec(d)) {
    const [x, y, w, h, back] = match.slice(1).map(Number);
    // Runs must tile the string: nothing unparsed between them.
    expect(match.index).toBe(consumed);
    consumed += match[0].length;
    expect(h).toBe(PX);
    expect(back).toBe(w);
    for (let cx = x / PX; cx < (x + w) / PX; cx += 1)
      cells.add(`${cx},${y / PX}`);
  }
  expect(consumed).toBe(d.length);
  return cells;
}

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `missing rule ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

const TIMINGS: [string, RevealTiming, number][] = [
  // [name, timing, number of stagger slots the page renders]
  ["scene", SCENE_REVEAL, 11],
  ["finale", FINALE_REVEAL, 7],
  ["modules", MODULE_REVEAL, 7],
];

describe("dither level math", () => {
  it("has exact ends: 0 only at no progress, 16 only at full progress", () => {
    expect(ditherLevel(0)).toBe(0);
    expect(ditherLevel(-0.5)).toBe(0);
    expect(ditherLevel(Number.NaN)).toBe(0);
    expect(ditherLevel(1)).toBe(DITHER_LEVELS);
    expect(ditherLevel(1.5)).toBe(DITHER_LEVELS);
    expect(ditherLevel(1e-9)).toBe(1);
    expect(ditherLevel(1 - 1e-9)).toBe(DITHER_LEVELS - 1);
  });

  it("is monotonic and visits every level on the way up", () => {
    const seen = new Set<number>();
    let last = 0;
    for (let i = 0; i <= 3000; i += 1) {
      const level = ditherLevel(i / 3000);
      expect(level).toBeGreaterThanOrEqual(last);
      expect(Number.isInteger(level)).toBe(true);
      last = level;
      seen.add(level);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(
      Array.from({ length: DITHER_LEVELS + 1 }, (_, i) => i),
    );
  });

  it.each(TIMINGS)(
    "%s reveal is monotonic in enter and staggered by index",
    (_name, timing, slots) => {
      for (let slot = 0; slot < slots; slot += 1) {
        let last = 0;
        for (let step = 0; step <= 1000; step += 1) {
          const enter = step / 1000;
          const level = revealLevel(enter, slot, timing);
          expect(level).toBeGreaterThanOrEqual(last);
          last = level;
          if (slot > 0)
            expect(level).toBeLessThanOrEqual(
              revealLevel(enter, slot - 1, timing),
            );
        }
        // Every rendered slot settles solid (no mask) once its parent has
        // fully entered, and is invisible before its own start.
        expect(revealLevel(1, slot, timing)).toBe(DITHER_LEVELS);
        expect(
          revealLevel(timing.lead + slot * timing.step - 1e-9, slot, timing),
        ).toBe(0);
        expect(
          revealLevel(timing.lead + slot * timing.step + 1e-6, slot, timing),
        ).toBe(1);
        expect(
          revealProgress(
            timing.lead + slot * timing.step + timing.span / 2,
            slot,
            timing,
          ),
        ).toBeCloseTo(0.5, 10);
      }
    },
  );

  it("pre-builds every attribute value", () => {
    expect(PX_LEVEL_TEXT).toEqual(
      Array.from({ length: DITHER_LEVELS + 1 }, (_, i) => String(i)),
    );
  });
});

describe("travel: a block's whole time on screen", () => {
  const VH = 844;

  it("runs 0 -> 1 from top entering to bottom leaving, in 1/128 steps", () => {
    expect(TRAVEL_STEPS).toBe(128);
    for (const [top, height] of [
      [2000, 300],
      [5400, 1200],
      [900, 0],
    ]) {
      expect(revealTravel(top, height, top - VH, VH)).toBe(0);
      expect(revealTravel(top, height, top - VH - 500, VH)).toBe(0);
      expect(revealTravel(top, height, top + height, VH)).toBe(1);
      expect(revealTravel(top, height, top + height + 900, VH)).toBe(1);
      const seen = new Set<number>();
      let last = 0;
      for (let y = top - VH - 10; y <= top + height + 10; y += 1) {
        const travel = revealTravel(top, height, y, VH);
        expect(travel).toBeGreaterThanOrEqual(last);
        expect(Number.isInteger(travel * TRAVEL_STEPS)).toBe(true);
        last = travel;
        seen.add(travel);
      }
      expect(seen.size).toBeLessThanOrEqual(TRAVEL_STEPS + 1);
      expect(seen.size).toBeGreaterThan(TRAVEL_STEPS / 2);
    }
  });
});

describe("exit compile-out", () => {
  it("leaves in reading order: solid at exit 0, gone at exit 1, the handle last", () => {
    expect(EXIT_REVEAL).toEqual({ lead: 0.06, step: 0.04, span: 0.3 });
    for (let slot = 0; slot <= 11; slot += 1) {
      expect(exitLevel(0, slot)).toBe(DITHER_LEVELS);
      expect(exitLevel(1, slot)).toBe(0);
      let last = DITHER_LEVELS;
      for (let step = 0; step <= 1000; step += 1) {
        const exit = step / 1000;
        const level = exitLevel(exit, slot);
        expect(level).toBeLessThanOrEqual(last);
        last = level;
        for (let later = slot + 1; later <= 11; later += 1)
          expect(level).toBeLessThanOrEqual(exitLevel(exit, later));
      }
    }
    // The frame line starts at 0.06 and is gone by 0.36; the handle holds
    // until 0.5 and is gone by 0.8.
    expect(exitLevel(0.06, 0)).toBe(DITHER_LEVELS);
    expect(exitLevel(0.07, 0)).toBeLessThan(DITHER_LEVELS);
    expect(exitLevel(0.36, 0)).toBe(0);
    expect(exitLevel(0.5, 11)).toBe(DITHER_LEVELS);
    expect(exitLevel(0.8, 11)).toBe(0);
  });
});

describe("reveal entry window", () => {
  const VH = 900;
  const FAR = -1e6; // a top that never nears the bottom of the page

  it("runs 0 -> 1 while the top rises through the window, clamped and monotonic", () => {
    for (const w of [REVEAL_WINDOW, FINALE_WINDOW]) {
      expect(revealEnter(VH, VH, w, FAR)).toBe(0);
      expect(revealEnter(VH + 50, VH, w, FAR)).toBe(0);
      expect(revealEnter(VH * (1 - w / 2), VH, w, FAR)).toBeCloseTo(0.5, 10);
      expect(revealEnter(VH * (1 - w), VH, w, FAR)).toBe(1);
      expect(revealEnter(-200, VH, w, FAR)).toBe(1);
      let last = 0;
      for (let top = VH + 10; top >= -10; top -= 7) {
        const enter = revealEnter(top, VH, w, FAR);
        expect(enter).toBeGreaterThanOrEqual(last);
        last = enter;
      }
    }
  });

  it("ends at max scroll when the window would run past the bottom of the page", () => {
    // Top at max scroll sits at 60% of the view: a 75% window would end
    // below reach, so it shrinks to the 40% of travel that exists.
    const lastTop = VH * 0.6;
    expect(revealEnter(lastTop, VH, FINALE_WINDOW, lastTop)).toBe(1);
    expect(revealEnter(VH * 0.8, VH, FINALE_WINDOW, lastTop)).toBeCloseTo(
      0.5,
      10,
    );
    // Every finale slot is solid at max scroll.
    for (let slot = 0; slot < 7; slot += 1) {
      expect(
        revealLevel(
          revealEnter(lastTop, VH, FINALE_WINDOW, lastTop),
          slot,
          FINALE_REVEAL,
        ),
      ).toBe(DITHER_LEVELS);
    }
    // A generous page leaves the window alone.
    expect(revealEnter(VH * 0.8, VH, FINALE_WINDOW, 0)).toBeCloseTo(
      0.2 / FINALE_WINDOW,
      10,
    );
  });

  it("lands the finale title wipe in the middle of the screen, not under the fold", () => {
    // The title is stagger slot 2 of the finale card; the card's top is
    // the reveal's top. Solid by the time the card top reaches about half
    // the viewport, still dithering a little below that.
    const titleAt = (topFraction: number) =>
      revealLevel(
        revealEnter(VH * topFraction, VH, FINALE_WINDOW, FAR),
        2,
        FINALE_REVEAL,
      );
    expect(titleAt(0.49)).toBe(DITHER_LEVELS);
    expect(titleAt(0.55)).toBeLessThan(DITHER_LEVELS);
    expect(titleAt(0.55)).toBeGreaterThan(DITHER_LEVELS / 2);
    expect(titleAt(0.92)).toBe(0);
    // The old 30% window finished it with the card top still at 80%.
    expect(
      revealLevel(
        revealEnter(VH * 0.79, VH, REVEAL_WINDOW, FAR),
        2,
        FINALE_REVEAL,
      ),
    ).toBe(DITHER_LEVELS);
  });
});

describe("dither patterns", () => {
  it("adds exactly one cell per tile per level, never removing one", () => {
    for (let level = 0; level <= DITHER_LEVELS; level += 1) {
      let lit = 0;
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          if (cellLit(x, y, level)) {
            lit += 1;
            expect(cellLit(x, y, level + 1)).toBe(true);
          }
        }
      }
      expect(lit).toBe(level);
    }
  });

  it("encodes each level's lit cells exactly, as crisp ASCII SVG", () => {
    expect(levelMask(0)).toBe("none");
    expect(levelMask(DITHER_LEVELS)).toBe("none");
    for (let level = 1; level < DITHER_LEVELS; level += 1) {
      const mask = levelMask(level);
      expect(mask).toMatch(
        /^url\("data:image\/svg\+xml,%3Csvg [^"<>]*%3C\/svg%3E"\)$/,
      );
      expect(mask).toContain(`width='${DITHER_TILE}' height='${DITHER_TILE}'`);
      expect(mask).toContain("shape-rendering='crispEdges'");
      expect(/[^\x20-\x7e]/.test(mask)).toBe(false);
      const d = /d='([^']*)'/.exec(mask)?.[1] ?? "";
      const expected = new Set<string>();
      for (let y = 0; y < 4; y += 1)
        for (let x = 0; x < 4; x += 1)
          if (cellLit(x, y, level)) expected.add(`${x},${y}`);
      expect(pathCells(d)).toEqual(expected);
    }
  });

  it("merges horizontal runs into one rect", () => {
    expect(cellPath(8, 1, () => true)).toBe("M0 0h32v4h-32z");
    expect(cellPath(3, 1, (x) => x !== 1)).toBe("M0 0h4v4h-4zM8 0h4v4h-4z");
    expect(cellPath(2, 2, () => false)).toBe("");
  });

  it("builds the wipe strip as a solid lead-in then a 16 -> 1 threshold ramp", () => {
    expect(WIPE_STRIP).toBe((WIPE_LEAD_CELLS + WIPE_RAMP_CELLS) * PX);
    expect(WIPE_STRIP % DITHER_TILE).toBe(0);
    expect((WIPE_LEAD_CELLS * PX) % DITHER_TILE).toBe(0);
    expect(wipeLevelAt(0)).toBe(DITHER_LEVELS);
    expect(wipeLevelAt(WIPE_RAMP_CELLS - 1)).toBe(1);
    for (let col = 1; col < WIPE_RAMP_CELLS; col += 1)
      expect(wipeLevelAt(col)).toBeLessThanOrEqual(wipeLevelAt(col - 1));
    const d = /d='([^']*)'/.exec(wipeStripMask())?.[1] ?? "";
    const cells = pathCells(d);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < WIPE_LEAD_CELLS + WIPE_RAMP_CELLS; x += 1) {
        const expected =
          x < WIPE_LEAD_CELLS ||
          cellLit(x, y, wipeLevelAt(x - WIPE_LEAD_CELLS));
        expect(cells.has(`${x},${y}`)).toBe(expected);
      }
    }
  });

  it("places boot layer k on the cell whose Bayer threshold is k", () => {
    const offsets = bootCellOffsets();
    expect(offsets).toHaveLength(DITHER_LEVELS);
    expect(new Set(offsets).size).toBe(DITHER_LEVELS);
    offsets.forEach((offset, k) => {
      const [x, y] = offset.split(" ").map((part) => Number.parseFloat(part));
      expect(x % PX).toBe(0);
      expect(y % PX).toBe(0);
      expect(BAYER4[(y / PX) * 4 + x / PX]).toBe(k);
    });
    expect(pathCells(/d='([^']*)'/.exec(bootCellMask())?.[1] ?? "")).toEqual(
      new Set(["0,0"]),
    );
  });
});

describe("stylesheet contract (UniBench)", () => {
  it("primitives.css carries the generated level masks byte for byte", () => {
    for (let level = 1; level < DITHER_LEVELS; level += 1)
      expect(ruleBody(PRIMITIVES_CSS, `[data-px="${level}"]`)).toContain(
        `mask-image: ${levelMask(level)};`,
      );
    // The ends carry no mask: 0 is opacity 0, 16 has no rule at all.
    const empty = ruleBody(PRIMITIVES_CSS, '[data-px="0"]');
    expect(empty).toContain("opacity: 0;");
    expect(empty).not.toContain("mask");
    expect(PRIMITIVES_CSS).not.toContain('[data-px="16"] {');
    const tile = ruleBody(PRIMITIVES_CSS, "[data-px]");
    expect(tile).toContain(`mask-size: ${DITHER_TILE}px ${DITHER_TILE}px;`);
    const focus = ruleBody(PRIMITIVES_CSS, "[data-px]:focus-within");
    expect(focus).toContain("mask-image: none;");
    expect(focus).toContain("opacity: 1;");
  });

  it("the dither arrival steps through levels 1-15 in order and ends unmasked", () => {
    const start = MOTION_CSS.indexOf("@keyframes cs-dither-in {");
    expect(start).toBeGreaterThanOrEqual(0);
    const frames = MOTION_CSS.slice(start, MOTION_CSS.indexOf("\n}\n", start));
    const masks = [
      ...frames.matchAll(/mask-image: (url\("[^"]+"\)|none);/g),
    ].map((m) => m[1]);
    expect(masks).toEqual([
      ...Array.from({ length: DITHER_LEVELS - 1 }, (_, i) => levelMask(i + 1)),
      "none",
    ]);
    const stops = [...frames.matchAll(/\n {2}([\d.]+)% \{/g)].map((m) =>
      Number(m[1]),
    );
    expect(stops).toEqual([
      ...Array.from(
        { length: DITHER_LEVELS - 1 },
        (_, i) => Math.round((i * 100 * 100) / DITHER_LEVELS) / 100,
      ),
      100,
    ]);
    const rule = ruleBody(MOTION_CSS, ':root .reveal-in[data-reveal="dither"]');
    expect(rule).toContain("animation-timing-function: steps(1, end);");
    expect(rule).toContain(`mask-size: ${DITHER_TILE}px ${DITHER_TILE}px;`);
  });

  it("drops every mask under both reduced-motion triggers", () => {
    const media = MOTION_CSS.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(media).toBeGreaterThanOrEqual(0);
    expect(MOTION_CSS.slice(media)).toContain("mask-image: none !important;");
    const switched = MOTION_CSS.indexOf(":root.motion-reduced");
    expect(switched).toBeGreaterThan(media);
    expect(MOTION_CSS.slice(switched)).toContain(
      "mask-image: none !important;",
    );
    // A block parked at level 0 is drawn whole under both triggers: content
    // never waits for motion that will not come.
    const parked = MOTION_CSS.slice(media).match(
      /\[data-px="0"\] \{\s*opacity: 1 !important;/g,
    );
    expect(parked).toHaveLength(2);
    expect(MOTION_CSS.slice(switched)).toContain(
      ':root.motion-reduced [data-px="0"] {\n  opacity: 1 !important;',
    );
    // Nothing keys on [data-motion] (comments aside).
    expect(MOTION_CSS.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(
      /\[data-motion/,
    );
  });
});
