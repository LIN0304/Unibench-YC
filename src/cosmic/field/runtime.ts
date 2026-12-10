// The cosmic 2D field (SPEC §2.5): the one visible canvas of a story band.
// Lazy chunk `cosmic-field`; CosmicBackdrop.tsx is its only importer.
//
// Draw order, back to front (from the reference's z-stack, LIN0304/ray-blog
// app/cosmic-scale/fx, @42a3fb2, same owner): starfield → glyph nebula or
// the forge composite → horizon floor → constellation → cipher rain →
// beacons (inside the starfield pass) → pixel trail → the copy cap.
//
// The canvas is transparent: the band's own CSS ground shows through, and
// the cap leaves at most .12 alpha of matter under every [data-fx-exclude]
// rect. The backing store runs at min(devicePixelRatio, 1.5).
//
// Nothing here owns a clock: the host passes one FrameState per frame (or
// one only, under reduced motion) and every layer is a function of it.

import { createPixelTrail } from "../pixelTrail";
import type { PixelTrailStats } from "../pixelTrail";
import { createConstellation } from "./constellation";
import { createExclusion } from "./exclusion";
import { initGlyphAtlas } from "./glyphAtlas";
import { createHorizon } from "./horizon";
import { createNebula } from "./nebula";
import { createRain } from "./rain";
import { createStarfield } from "./starfield";
import type {
  AtomCounts,
  Beacon,
  CompositeLayer,
  FieldLayer,
  FrameState,
  Rect,
} from "./types";

/** Px a copy rect must move or grow before the baked layers repaint. */
const REPAINT_GRAIN = 12;

export type FieldOptions = {
  layers: readonly FieldLayer[];
  beacons: readonly Beacon[];
  rainTokens: readonly string[];
  atom: AtomCounts | null;
};

export type FieldStats = {
  frames: number;
  lastMs: number;
  /** True when the last frame showed the composite (the forge), not its stand-in. */
  composed: boolean;
  /** The last frame's ms per stage: clear, stars, matter, horizon, constellation, rain, trail, cap. */
  stageMs: Float32Array;
  layers: string;
  near: number;
  beacons: number;
  trail: PixelTrailStats;
};

export type Field = {
  resize(width: number, height: number, dpr: number): void;
  setExclusion(rects: readonly Rect[]): void;
  setLayers(layers: readonly FieldLayer[]): void;
  setComposite(layer: CompositeLayer | null): void;
  draw(state: FrameState): void;
  pointer(x: number, y: number, t: number): void;
  pointerLeave(): void;
  burst(x: number, y: number, t: number, compact: boolean): void;
  /** True while the trail still has live pixels at time t (s). */
  trailLive(t: number): boolean;
  stats(): FieldStats;
  dispose(): void;
};

/**
 * Builds the glyph atlas ahead of createField (a few hundred fillTexts), so
 * the host can run it as a task of its own; false without a 2D canvas.
 */
export const prepareField = (): boolean => initGlyphAtlas();

/** Waits for the Plex Mono face the atlas is drawn in (at most 1.5 s). */
export async function fontsReady(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const load = document.fonts.load('400 13px "IBM Plex Mono"').then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([load, new Promise<void>((r) => setTimeout(r, 1500))]);
}

export function createField(
  canvas: HTMLCanvasElement,
  options: FieldOptions,
): Field | null {
  // `desynchronized`: the canvas reaches the screen without riding the
  // page's compositor commit. Measured here (vite preview, SwiftShader,
  // 5 s idle): the main thread's commit time fell from 400-600 ms to
  // 25-33 ms and its worst commit from 16-38 ms to under 4 ms, which is
  // what stretched frames past the 50ms long-task line on a busy machine.
  // A slow ambient field cannot show tearing; browsers that ignore the
  // hint draw it the ordinary way.
  const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
  if (!ctx || !initGlyphAtlas()) return null;
  const ex = createExclusion();
  const stars = createStarfield();
  const nebula = createNebula();
  const horizon = createHorizon();
  const constellation = createConstellation();
  const rain = createRain();
  const trail = createPixelTrail();
  stars.setBeacons(options.beacons);
  rain.setTokens(options.rainTokens);
  nebula.setAtom(options.atom);
  const on = new Set<FieldLayer>(options.layers);
  let composite: CompositeLayer | null = null;
  let copyRects: readonly Rect[] = [];
  /** The rects the nebula and the forge last repainted for, coarsely. */
  let bakedKey = "";
  let dpr = 1;
  let width = 0;
  let height = 0;
  const stats: FieldStats = {
    frames: 0,
    lastMs: 0,
    composed: false,
    stageMs: new Float32Array(8),
    layers: [...on].join(","),
    near: 0,
    beacons: 0,
    trail: trail.stats(),
  };

  return {
    resize(w, h, ratio) {
      width = w;
      height = h;
      dpr = ratio;
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      stars.resize(w, h);
      nebula.resize(w, h, ratio);
      horizon.resize(w, h);
      constellation.resize(w, h);
      rain.resize(w, h);
      trail.resize(w, h);
    },
    setExclusion(rects) {
      // The cap and the live layers' feather follow the rects exactly.
      ex.set(rects);
      copyRects = rects;
      // The nebula and the forge bake the feather into a glyph pass, so
      // they repaint only when a rect has moved or grown by a feather grain
      // (REPAINT_GRAIN px): copy that drifts a few px a frame (a heading
      // that rides the scroll) does not keep restarting their passes, and
      // the cap holds the copy under .12 meanwhile.
      let key = "";
      for (const r of rects)
        key += `${Math.round(r.x / REPAINT_GRAIN)},${Math.round(r.y / REPAINT_GRAIN)},${Math.round(r.width / REPAINT_GRAIN)},${Math.round(r.height / REPAINT_GRAIN)};`;
      if (key === bakedKey) return;
      bakedKey = key;
      nebula.invalidate();
      composite?.invalidate?.(rects);
    },
    setLayers(layers) {
      on.clear();
      for (const layer of layers) on.add(layer);
      stats.layers = [...on].join(",");
    },
    setComposite(layer) {
      composite = layer;
      layer?.invalidate?.(copyRects);
    },
    draw(s) {
      const started = performance.now();
      // Stage times (the dev probe and the frame-cost checks): a clock
      // read between stages, nothing allocated.
      const ms = stats.stageMs;
      let mark = started;
      const lap = (stage: number) => {
        const now = performance.now();
        ms[stage] = now - mark;
        mark = now;
      };
      ms.fill(0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (width < 2 || height < 2) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lap(0);
      if (on.has("stars")) stars.draw(ctx, s, ex);
      lap(1);
      // The forge, or (until its first glyph pass is whole, or without it)
      // the 2D nebula that carries the same atom.
      const composed = composite ? composite.draw(ctx, s, ex.sample) : false;
      if (!composed && (composite || on.has("nebula"))) nebula.draw(ctx, s, ex);
      stats.composed = composed;
      lap(2);
      if (on.has("horizon")) horizon.draw(ctx, s, ex);
      lap(3);
      if (on.has("constellation")) constellation.draw(ctx, s, ex);
      lap(4);
      if (on.has("rain")) rain.draw(ctx, s, ex);
      lap(5);
      if (on.has("trail") && !s.reduced) trail.draw(ctx, s.clock, ex.sample);
      lap(6);
      ex.cap(ctx);
      lap(7);
      stats.frames += 1;
      stats.near = stars.stats.near;
      stats.beacons = stars.stats.beacons;
      stats.lastMs = performance.now() - started;
    },
    pointer(x, y, t) {
      if (on.has("trail")) trail.pointer(x, y, t);
    },
    pointerLeave() {
      trail.lift();
    },
    burst(x, y, t, compact) {
      if (on.has("trail")) trail.burst(x, y, t, compact);
    },
    trailLive: (t) => on.has("trail") && trail.live(t),
    stats() {
      stats.trail = trail.stats();
      return stats;
    },
    dispose() {
      composite = null;
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}
