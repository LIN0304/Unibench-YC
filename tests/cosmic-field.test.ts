import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FLOW_DIST_GAIN,
  FLOW_IDLE,
  FORGE_BUDGET_MS,
  FORGE_PASS_FRAMES_MAX,
  FORGE_PASS_PROBE,
  IDLE_FRAME_MS,
  TRAIL_FRAME_MS,
  MAX_DPR,
  SETTLE_MS,
  advanceFlow,
  defaultLayers,
  forgeVeto,
  median,
} from "../src/cosmic/CosmicBackdrop";
import {
  CAP_ALPHA,
  FEATHER,
  MAX_RECTS,
  RECT_PAD,
  createExclusion,
} from "../src/cosmic/field/exclusion";
import { matterRect } from "../src/cosmic/field/nebula";
import { BEACONS_MAX, createStarfield } from "../src/cosmic/field/starfield";
import type { FrameState } from "../src/cosmic/field/types";
import { atomPlacement, cellInk, forgeRect } from "../src/cosmic/forge/runtime";
import { ELECTRONS_MAX, RINGS_MAX, drawnAtom } from "../src/cosmic/field/atom";
import { BACKDROP_GLYPH, LOCK } from "../src/lib/inks";
import { EMBER, FLARE, GOLD, HOT } from "../src/cosmic/field/glyphAtlas";
import {
  SHARD_MAX,
  SHARD_MIN,
  TRAIL_CAPACITY,
  createPixelTrail,
} from "../src/cosmic/pixelTrail";

// The story backdrop (SPEC §2.5, §8 U2; docs/COSMIC.md § Backdrop, § Forge):
// the rest rule, the forge's fallback rule, the reading contract and the
// determinism every frame depends on. The browser half of the contract
// (contexts, pausing, settling, the still frame, the alpha under copy) is
// tests/e2e/cosmic-backdrop.spec.ts.

/** A 2D context that records what was painted, for layers that fillRect. */
function recorder() {
  const calls: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    lineWidth: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push(
        `rect ${String(this.fillStyle)} ${this.globalAlpha.toFixed(3)} ${x},${y},${w},${h}`,
      );
    },
    drawImage() {
      calls.push("image");
    },
    save() {},
    restore() {},
    beginPath() {},
    rect(x: number, y: number, w: number, h: number) {
      calls.push(`path ${x},${y},${w},${h}`);
    },
    fill() {
      calls.push(
        `fill ${this.globalCompositeOperation} ${String(this.fillStyle)} ${this.globalAlpha.toFixed(3)}`,
      );
    },
    clip() {
      calls.push(`clip ${this.globalCompositeOperation}`);
    },
    moveTo() {},
    lineTo() {},
    stroke() {},
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const frame = (over: Partial<FrameState> = {}): FrameState => ({
  width: 1200,
  height: 600,
  dpr: 1,
  clock: 0,
  flow: 0,
  vel: 0,
  progress: 0,
  pointerX: 0,
  pointerY: 0,
  pointerIn: false,
  reduced: true,
  compact: false,
  frame: 1,
  ...over,
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

describe("the rest rule (D-4)", () => {
  it("settles 8 s after the last input and paces itself at 15 fps at rest (30 with the trail)", () => {
    expect(SETTLE_MS).toBe(8000);
    expect(IDLE_FRAME_MS).toBeGreaterThanOrEqual(33);
    expect(IDLE_FRAME_MS).toBe(66);
    expect(TRAIL_FRAME_MS).toBeGreaterThanOrEqual(33);
    expect(MAX_DPR).toBe(1.5);
  });

  it("idles the flow clock slowly and surges it with scroll", () => {
    const idle = advanceFlow(0, 1 / 30, 0, 0);
    expect(idle).toBeCloseTo(FLOW_IDLE / 30, 6);
    const scrolled = advanceFlow(0, 1 / 30, 0.5, 120);
    expect(scrolled).toBeGreaterThan(idle * 2.5);
    expect(scrolled).toBeCloseTo(
      (FLOW_IDLE + 2.5 * 0.5) / 30 + 120 * FLOW_DIST_GAIN,
      6,
    );
    // A tab that slept is not one long frame, and a jump is not a fling.
    expect(advanceFlow(0, 30, 0, 0)).toBeCloseTo(0.1 * FLOW_IDLE, 6);
    expect(advanceFlow(0, 0, 0, 100000)).toBeCloseTo(400 * FLOW_DIST_GAIN, 6);
    // Never backwards.
    expect(advanceFlow(5, -1, 0, 0)).toBe(5);
  });
});

describe("the forge rule (D-30)", () => {
  it("vetoes the forge on Save-Data and on four cores or fewer", () => {
    expect(forgeVeto({ saveData: true, cores: 16 })).toBe("save-data");
    expect(forgeVeto({ cores: 4 })).toBe("cores");
    expect(forgeVeto({ cores: 2 })).toBe("cores");
    expect(forgeVeto({ cores: 8 })).toBeNull();
    // An engine that hides its core count is not vetoed for it.
    expect(forgeVeto({})).toBeNull();
  });

  it("judges the budget on the median frame, so one slow frame does not fail it", () => {
    expect(median([1, 2, 300])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(median([1, 1, 1, 1, 1, 90, 90, 1, 1, 1, 1, 1])).toBeLessThanOrEqual(
      FORGE_BUDGET_MS,
    );
    // The lag half: one slow pass among three does not fail it, two do.
    expect(median([3, 4, 200])).toBeLessThanOrEqual(FORGE_PASS_FRAMES_MAX);
    expect(median([3, 90, 200])).toBeGreaterThan(FORGE_PASS_FRAMES_MAX);
    expect(FORGE_PASS_PROBE).toBe(3);
  });

  it("draws the same atom in 2D when the forge cannot run", () => {
    expect(defaultLayers("forge", true, false)).toEqual(["stars", "trail"]);
    expect(defaultLayers("forge", false, false)).toContain("nebula");
    expect(defaultLayers("field", false, false)).toEqual([
      "stars",
      "horizon",
      "constellation",
    ]);
    expect(defaultLayers("field", false, true)).toEqual(["stars", "rain"]);
    // The trail is the Overview hero's alone.
    expect(defaultLayers("field", false, false)).not.toContain("trail");
  });

  it("puts the forge and its 2D fallback in the same place", () => {
    for (const [w, h] of [
      [1440, 600],
      [1024, 560],
      [859, 600],
      [390, 607],
      [320, 460],
    ])
      expect(forgeRect(w, h)).toEqual(matterRect(w, h));
    // Desktops keep the left of the band for the copy; phones put the
    // matter behind it at half strength.
    expect(matterRect(1440, 600).x).toBeGreaterThan(700);
    expect(matterRect(390, 600).x).toBe(0);
  });

  it("inks a forge cell from its own hue, never in the cursor's cream", () => {
    expect(cellInk(1, 0.48, 0.5)).toBe(EMBER);
    expect(cellInk(1, 0.54, 0.5)).toBe(FLARE);
    expect(cellInk(1, 0.69, 0.5)).toBe(GOLD);
    expect(cellInk(1, 0.96, 0.5)).toBe(HOT);
    expect(cellInk(1, 0.48, 0.98)).toBe(HOT);
    expect(BACKDROP_GLYPH).not.toContain(LOCK);
  });
});

describe("the evidence atom", () => {
  it("draws one ring per dataset file and one electron per report, and says when it capped", () => {
    expect(drawnAtom({ rings: 3, electrons: 18 })).toEqual({
      rings: 3,
      electrons: 18,
      capped: false,
    });
    expect(drawnAtom({ rings: 0, electrons: 18 })).toEqual({
      rings: 0,
      electrons: 0,
      capped: false,
    });
    expect(drawnAtom(null)).toEqual({ rings: 0, electrons: 0, capped: false });
    const big = drawnAtom({
      rings: RINGS_MAX + 5,
      electrons: ELECTRONS_MAX + 1,
    });
    expect(big).toEqual({
      rings: RINGS_MAX,
      electrons: ELECTRONS_MAX,
      capped: true,
    });
  });

  it("centres the atom on desktops and moves it under the copy on phones", () => {
    const desk = forgeRect(1440, 600);
    expect(atomPlacement(desk, false, []).centerY).toBe(0.5);
    // A phone band whose copy ends at 330px: the atom sits in the strip
    // below it, clear of the copy's padded rect.
    const phone = forgeRect(390, 607);
    const copy = [{ x: 16, y: 40, width: 358, height: 290 }];
    const { centerY, radius } = atomPlacement(phone, true, copy);
    const centre = centerY * 607;
    expect(centre - radius).toBeGreaterThanOrEqual(330);
    expect(centre + radius).toBeLessThanOrEqual(607);
    // No copy at all: centred.
    expect(atomPlacement(phone, true, []).centerY).toBe(0.5);
  });
});

describe("the reading contract", () => {
  it("feathers matter toward copy and caps it inside", () => {
    const ex = createExclusion();
    ex.set([{ x: 100, y: 100, width: 200, height: 50 }]);
    expect(ex.count()).toBe(1);
    expect(ex.sample(150, 120, 0.1)).toBe(0.1);
    expect(ex.sample(100 - RECT_PAD + 1, 120, 0.1)).toBe(0.1);
    const near = ex.sample(100 - RECT_PAD - FEATHER / 2, 120, 0.1);
    expect(near).toBeGreaterThan(0.1);
    expect(near).toBeLessThan(1);
    expect(ex.sample(100 - RECT_PAD - FEATHER - 1, 120, 0.1)).toBe(1);
    expect(ex.clear(0, 0, 50, 50)).toBe(true);
    expect(ex.clear(90, 90, 30, 30)).toBe(false);
    expect(CAP_ALPHA).toBe(0.12);
  });

  it("caps every copy rect with one destination-out fill that keeps .12", () => {
    const ex = createExclusion();
    ex.set(
      Array.from({ length: 12 }, (_, i) => ({
        x: i * 10,
        y: 0,
        width: 5,
        height: 5,
      })),
    );
    expect(ex.count()).toBe(MAX_RECTS);
    const { ctx, calls } = recorder();
    ex.cap(ctx);
    // Every rect (one px outward) is in one path, filled once in
    // destination-out at 1 - .12 (rounded up a step for 8-bit alpha), so a
    // pixel keeps at most .12 of its matter and overlaps are capped once;
    // the context is back in source-over after.
    const paths = calls.filter((c) => c.startsWith("path"));
    expect(paths).toHaveLength(MAX_RECTS);
    expect(paths[0]).toBe("path -1,-1,7,7");
    const fills = calls.filter((c) => c.startsWith("fill"));
    expect(fills).toEqual(["fill destination-out rgba(0,0,0,0.884) 1.000"]);
    expect(Math.round(0.884 * 255)).toBeGreaterThanOrEqual(
      255 - Math.floor(255 * CAP_ALPHA),
    );
    expect(calls.filter((c) => c.startsWith("rect"))).toHaveLength(0);
    expect(calls.indexOf(fills[0])).toBeGreaterThan(
      calls.indexOf(paths[MAX_RECTS - 1]),
    );
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });
});

describe("determinism (no Math.random; frames are functions of their inputs)", () => {
  it("has no Math.random under src/cosmic", () => {
    const code = (text: string) =>
      text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    const hits = walk("src/cosmic")
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /Math\.random\s*\(/.test(code(readFileSync(f, "utf8"))));
    expect(hits).toEqual([]);
  });

  it("draws the same star field for the same state, and a still sky at rest", () => {
    const a = createStarfield();
    const b = createStarfield();
    a.resize(1200, 600);
    b.resize(1200, 600);
    const ex = createExclusion();
    const one = recorder();
    const two = recorder();
    a.draw(one.ctx, frame(), ex);
    b.draw(two.ctx, frame(), ex);
    // The near plane's embers (the far planes are canvas sprites, which
    // need a DOM; the browser half is the e2e still-frame check).
    expect(one.calls.length).toBeGreaterThan(20);
    expect(one.calls).toEqual(two.calls);
    // Under reduced motion velocity is 0: no streaks, whatever the engine says.
    expect(a.stats.streaks).toBe(0);
  });

  it("places beacons from their ids only, never more than 12, never in cream", () => {
    const ids = Array.from({ length: 20 }, (_, i) => ({ id: `release-${i}` }));
    const s = createStarfield();
    s.resize(1200, 600);
    s.setBeacons(ids);
    const { ctx, calls } = recorder();
    s.draw(ctx, frame(), createExclusion());
    expect(s.stats.beacons).toBe(BEACONS_MAX);
    const again = createStarfield();
    again.resize(1200, 600);
    again.setBeacons([...ids].slice(0, 12));
    const second = recorder();
    again.draw(second.ctx, frame(), createExclusion());
    expect(second.calls).toEqual(calls);
    for (const call of calls) expect(call).not.toContain(LOCK);
  });
});

describe("pixel trail", () => {
  it("stamps a continuous stroke, cools hot to ember, and never paints cream", () => {
    const trail = createPixelTrail();
    trail.resize(1200, 600);
    trail.pointer(100, 100, 1);
    trail.pointer(300, 140, 1.05);
    const stamped = trail.stats().stamped;
    // A 200px move is one continuous walk of 4px cells.
    expect(stamped).toBeGreaterThanOrEqual(50);
    expect(stamped).toBeLessThan(TRAIL_CAPACITY);
    const { ctx, calls } = recorder();
    trail.draw(ctx, 1.1, () => 1);
    expect(calls.length).toBeGreaterThan(0);
    const inks = new Set(calls.map((c) => c.split(" ")[1]));
    for (const ink of inks)
      expect([...BACKDROP_GLYPH, "#0e0804"]).toContain(ink);
    expect(inks.has(LOCK)).toBe(false);
    expect(trail.live(1.1)).toBe(true);
    // It ends: nothing is alive a second later, and nothing is drawn.
    expect(trail.live(3)).toBe(false);
    const late = recorder();
    trail.draw(late.ctx, 3, () => 1);
    expect(late.calls).toEqual([]);
  });

  it("throws a burst of 20–32 shards (12 on phones) that is the same every time", () => {
    const one = createPixelTrail();
    const two = createPixelTrail();
    const n = one.burst(400, 200, 2, false);
    expect(n).toBeGreaterThanOrEqual(SHARD_MIN);
    expect(n).toBeLessThanOrEqual(SHARD_MAX);
    expect(two.burst(400, 200, 2, false)).toBe(n);
    expect(createPixelTrail().burst(400, 200, 2, true)).toBe(12);
    const a = recorder();
    const b = recorder();
    one.draw(a.ctx, 2.2, () => 1);
    two.draw(b.ctx, 2.2, () => 1);
    expect(a.calls).toEqual(b.calls);
  });

  it("dims under copy: a block in a copy rect is drawn at a tenth or less", () => {
    const trail = createPixelTrail();
    trail.resize(1200, 600);
    trail.pointer(100, 100, 1);
    const { ctx, calls } = recorder();
    trail.draw(ctx, 1.01, (_x, _y, inside) => inside);
    const alphas = calls.map((c) => Number(c.split(" ")[2]));
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.1);
  });
});
