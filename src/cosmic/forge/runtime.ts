// The ASCII forge (SPEC §2.5, D-30): the Overview hero's matter. Lazy chunk
// `cosmic-forge`; CosmicBackdrop is its only importer.
//
// The forge has two halves. The world (a particle nebula and the evidence
// atom: one ring per score dataset file, one electron per source report)
// is a three.js scene that lives in a worker (worker.ts, scene.ts) with the
// forge's one WebGL context, so no GL step can be a main-thread long task
// (SPEC §8 U2, acceptance 7). This half, on the main thread, asks the
// worker for a world at each flow step and paints what comes back as
// glyphs on the band's one visible 2D canvas:
//
// THE ASCII PASS. The worker renders one texel per 8×14 CSS-px character
// cell and posts the cells back. Each cell's brightness picks a glyph off
// the ramp " .':-~=+*#%@" and its own hue picks the ink (ember, flare, gold
// or hot); the ink's strength follows the cell's brightness (the reference
// pass: src × (mask × 1.9 + 0.1) × gain), and the matter fades out toward
// every edge of its slot and round the atom, over a warm bloom, as the
// reference's hero does. While the reader scrolls fast, cells flip to inset
// LCD blocks in Bayer order (the reference's pixel storm).
//
// Clocks: everything moves on the host's flow clock and the scroll position;
// under reduced motion both are 0, so the forge draws one still frame. No
// Math.random (hash01); the glyph pass reuses its buffers and canvases.

import { BACKDROP_GLYPH } from "../../lib/inks";
import { bayerAt, hash01 } from "../pixelGrammar";
import { RECT_PAD } from "../field/exclusion";
import {
  CACHE_CONTEXT,
  EMBER,
  FLARE,
  GOLD,
  HOT,
  blitGlyph,
  glyphIndex,
  settleCache,
} from "../field/glyphAtlas";
import type {
  AtomCounts,
  CompositeLayer,
  Feather,
  FrameState,
  Rect,
} from "../field/types";
import { CELL_H, CELL_W, RAMP, WORLD_STEPS, drawnAtom } from "./shared";
import type { ForgeView, FromWorker, ToWorker } from "./shared";

export {
  CELL_H,
  CELL_W,
  ELECTRONS_MAX,
  RAMP,
  RINGS_MAX,
  WORLD_STEPS,
  drawnAtom,
} from "./shared";

const COMPACT_WIDTH = 860;
const INSIDE = 0.1;
/** Brightness below this draws no glyph (the ramp's space). */
const FLOOR = 0.06;
/**
 * As the reference's ASCII pass colours a cell (src × (mask × STROKE +
 * BASE) × gain): a glyph's ink strength follows its cell's own brightness,
 * so dim haze stays dim and the bright matter burns, and a cell also gets
 * a faint fill of warm ink (the base glow), which is what makes the matter
 * read as lit volume rather than loose type.
 */
const STROKE = 2.3;
const BASE = 0.16;
/** Brightness to ramp step: above 1 more cells reach the dense end of the
 *  ramp (# % @), the reference hero's packed gold-cream mass. */
const LEVEL_GAIN = 1.42;
/** Main-thread ms a frame may spend on the next glyph pass. */
export const SLICE_MS = 2;
/** The storm's strength is quantised to this many levels (a cache key). */
const STORM_LEVELS = 8;
/** How long the worker may take to build the world before the 2D field stays. */
export const READY_TIMEOUT_MS = 12_000;

/** Where the forge sits: the right ~48% on desktops, everywhere on phones.
 *  Must equal field/nebula.ts matterRect (tests/cosmic-field.test.ts). */
export function forgeRect(width: number, height: number): Rect {
  if (width < COMPACT_WIDTH) return { x: 0, y: 0, width, height };
  const x = Math.round(width * 0.52);
  return { x, y: 0, width: width - x, height };
}

/**
 * Where the atom sits in the forge's slot and how big it is (in px). On a
 * desktop the slot is clear of the copy, so the atom is centred. On a phone
 * the slot is the whole band and the copy covers its top, so the atom moves
 * to the open strip under the copy (`copy`: the copy rects, band px); when
 * that strip is thin, the atom straddles it and its top half thins under
 * the copy's feather.
 */
export function atomPlacement(
  slot: Rect,
  compact: boolean,
  copy: readonly Rect[],
): { centerY: number; radius: number } {
  const { width, height } = slot;
  if (!compact)
    return { centerY: 0.5, radius: Math.min(height * 0.43, width * 0.45) };
  let copyBottom = 0;
  for (const r of copy)
    if (r.y < height && r.width > 0 && r.height > 0)
      copyBottom = Math.max(copyBottom, r.y + r.height + RECT_PAD);
  const free = height - Math.min(height, copyBottom);
  if (copyBottom === 0)
    return { centerY: 0.5, radius: Math.min(width, height) * 0.4 };
  if (free >= height * 0.26)
    return {
      centerY: (height - free / 2) / height,
      // A little short of half the strip: the whole atom shows, clear of
      // the copy's feather above and the band's edge below.
      radius: Math.min(width * 0.44, free * 0.42),
    };
  return {
    centerY: Math.min(0.82, (height - free / 2) / height),
    radius: Math.min(width * 0.42, height * 0.3),
  };
}

/** Gamma-encodes a linear 0..255 channel (the target holds linear light). */
const GAMMA = Float32Array.from({ length: 256 }, (_, i) =>
  Math.pow(i / 255, 1 / 2.2),
);

/**
 * The ink a cell is drawn in, from its own colour: the green-to-red ratio
 * separates the ramp (ember .48, flare .54, gold .69, hot .96), and the
 * brightest cells always burn hot.
 */
export function cellInk(red: number, green: number, level: number): number {
  if (level > 0.96) return HOT;
  const ratio = red > 0 ? green / red : 0;
  return ratio > 0.82
    ? HOT
    : ratio > 0.62
      ? GOLD
      : ratio > 0.51
        ? FLARE
        : EMBER;
}

/** Smoothstep 0→1 as x goes from a to b. */
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export type ForgeCounts = {
  /** Worlds the worker rendered and read back. */
  renders: number;
  /** Glyph passes painted. */
  paints: number;
  /** WebGL contexts the worker made (1 once it is ready). */
  contexts: number;
  /** The last world's render + readback time in the worker (ms). */
  renderMs: number;
  /** The worker's build: context, renderer, scene, compile (ms). */
  buildMs: number;
  /** Frames the last whole glyph pass took (its slices), 0 before one. */
  passFrames: number;
};

export type Forge = CompositeLayer & {
  resize(width: number, height: number): void;
  /** Called when a world lands and a frame drawn now would show it. */
  onFresh: (() => void) | null;
  /** Milliseconds the last frame took on the main thread (glyphs + blit). */
  lastMs(): number;
  counts(): ForgeCounts;
  /** The counts the atom draws (a page with more must say so). */
  atom: ReturnType<typeof drawnAtom>;
  dispose(): void;
};

/**
 * Starts the forge's worker and waits for its world. `pause` resolves in a
 * later task, to true when the host no longer wants the forge (it
 * unmounted). Resolves to null when there is no worker, no OffscreenCanvas
 * or no WebGL 2 there, when the world is not ready in READY_TIMEOUT_MS, or
 * when the host left; the host then draws the 2D field (D-30).
 */
export async function createForge(
  atom: AtomCounts,
  pause: () => Promise<boolean>,
): Promise<Forge | null> {
  if (
    typeof document === "undefined" ||
    typeof Worker === "undefined" ||
    typeof OffscreenCanvas === "undefined"
  )
    return null;
  if (await pause()) return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    return null;
  }
  const drawn = drawnAtom(atom);
  const send = (message: ToWorker, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer);
  const ready = await new Promise<FromWorker | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), READY_TIMEOUT_MS);
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      if (event.data.type !== "ready" && event.data.type !== "fail") return;
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    send({
      type: "init",
      atom: { rings: drawn.rings, electrons: drawn.electrons },
    });
  });
  if (!ready || ready.type !== "ready" || (await pause())) {
    worker.terminate();
    return null;
  }

  const ramp = Int16Array.from(RAMP, (ch) => glyphIndex(ch.charCodeAt(0)));
  const rect: Rect = { x: 0, y: 0, width: 0, height: 0 };
  let cols = 1;
  let rows = 1;
  let compact = false;
  let copy: readonly Rect[] = [];
  const view: ForgeView = {
    cols: 1,
    rows: 1,
    compact: false,
    centerY: 0.5,
    atomRows: 4,
  };
  let viewKey = "";
  /** The atom's centre and radius in slot px (the bloom). */
  let bloomY = 0;
  let bloomR = 0;
  /** Per-cell edge and vignette reach, rebuilt with the view. */
  let edge = new Float32Array(1);
  // The newest world's cells (GL rows, bottom-up) and a spent buffer to
  // hand back to the worker with the next request.
  let pixels = new Uint8Array(0);
  let spare: ArrayBuffer | null = null;
  let pixelCols = 0;
  let pixelRows = 0;
  /** The world step the current `pixels` were rendered at (the shimmer). */
  let pixelStep = 0;
  let inFlight = false;
  let requestId = 0;
  let renderedStep = Number.NaN;
  let renderedProgress = Number.NaN;
  let renderedKey = "";
  let ms = 0;
  const counts: ForgeCounts = {
    renders: 0,
    paints: 0,
    contexts: ready.contexts,
    renderMs: 0,
    buildMs: ready.buildMs,
    passFrames: 0,
  };
  /** Frames the pass in progress has used so far. */
  let passUsed = 0;
  let lost = false;
  // The glyph cache, double-buffered: `front` holds the glyph pass of one
  // (world, storm, copy rects) state and is composited each frame; a new
  // state is painted into `back` a slice of rows per frame (SLICE_MS) from
  // a snapshot of its cells, and the two swap when it is whole, so no frame
  // carries a whole pass (~4,000 blits: 15-30ms here). Until the front holds
  // a whole pass (the first world, a resize), the field draws its 2D
  // stand-in; only the reduced-motion still frame is painted whole at once.
  let front = document.createElement("canvas");
  let fctx = front.getContext("2d", CACHE_CONTEXT);
  let back = document.createElement("canvas");
  let bctx = back.getContext("2d", CACHE_CONTEXT);
  /** Bumped when a world lands or the copy rects move. */
  let version = 0;
  let frontKey = "";
  let passKey = "";
  let passRow = 0;
  let passStorm = 0;
  let passShimmer = 0;
  let passPixels = new Uint8Array(0);

  const rebuildView = () => {
    const place = atomPlacement(rect, compact, copy);
    view.cols = cols;
    view.rows = rows;
    view.compact = compact;
    view.centerY = Math.round(place.centerY * 1000) / 1000;
    view.atomRows = Math.round((place.radius / CELL_H) * 10) / 10;
    viewKey = `${cols} ${rows} ${compact} ${view.centerY} ${view.atomRows}`;
    bloomY = view.centerY * rect.height;
    bloomR = place.radius;
    // Edge and vignette reach per cell: desktops fade the slot's left third
    // into the copy column and its other edges into the ground; phones fade
    // all four edges; both thin the matter far from the atom.
    if (edge.length !== cols * rows) edge = new Float32Array(cols * rows);
    const cx = cols / 2;
    const cy = view.centerY * rows;
    const left = compact ? cols * 0.1 : cols * 0.36;
    for (let r = 0; r < rows; r += 1)
      for (let c = 0; c < cols; c += 1) {
        // Canvas rows run top-down; `edge` is indexed in canvas rows.
        const x = c + 0.5;
        const y = r + 0.5;
        // The far edges fade over a fifth of the slot (desktop) so the
        // matter never shows the slot's rectangle; on a phone the atom sits
        // in the strip under the copy, so the bottom fades less.
        const right = compact ? 0.12 : 0.3;
        const bottom = compact ? 0.1 : 0.24;
        let k = ease(0, left, x) * ease(cols, cols - cols * right, x);
        k *= ease(0, rows * 0.18, y) * ease(rows, rows - rows * bottom, y);
        const dx = (x - cx) / (cols * 0.62);
        const dy = (y - cy) / (rows * 0.7);
        // Round the matter off: far from the atom it thins to nothing at
        // the slot's corners, so the cloud reads round, not boxed.
        k *= 1 - 0.85 * ease(0.4, 1.05, Math.sqrt(dx * dx + dy * dy));
        edge[r * cols + c] = k;
      }
  };

  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (message.type === "lost") {
      lost = true;
      return;
    }
    if (message.type !== "frame") return;
    inFlight = false;
    counts.renders += 1;
    counts.renderMs = message.renderMs;
    // A world from before a resize is dropped (its buffer is reused).
    if (message.cols !== cols || message.rows !== rows) {
      spare = message.pixels;
      return;
    }
    if (pixels.byteLength) spare = pixels.buffer as ArrayBuffer;
    pixels = new Uint8Array(message.pixels);
    pixelCols = message.cols;
    pixelRows = message.rows;
    pixelStep = message.step;
    version += 1;
    forge.onFresh?.();
  };
  worker.onerror = () => {
    lost = true;
  };

  const request = (step: number, progress: number) => {
    renderedStep = step;
    renderedProgress = progress;
    renderedKey = viewKey;
    inFlight = true;
    requestId += 1;
    const buffer = spare;
    spare = null;
    send(
      {
        type: "render",
        id: requestId,
        step,
        progress,
        view: { ...view },
        buffer,
      },
      buffer ? [buffer] : [],
    );
  };

  const forge: Forge = {
    onFresh: null,
    atom: drawn,
    resize(width, height) {
      Object.assign(rect, forgeRect(width, height));
      compact = width < COMPACT_WIDTH;
      cols = Math.max(1, Math.floor(rect.width / CELL_W));
      rows = Math.max(1, Math.floor(rect.height / CELL_H));
      pixelCols = 0;
      pixelRows = 0;
      frontKey = "";
      passKey = "";
      rebuildView();
    },
    draw(ctx: CanvasRenderingContext2D, s: FrameState, feather) {
      if (lost || cols < 4 || rows < 4) return false;
      const started = performance.now();
      const worldStep = Math.floor(s.flow * WORLD_STEPS);
      if (
        !inFlight &&
        (worldStep !== renderedStep ||
          s.progress !== renderedProgress ||
          viewKey !== renderedKey)
      )
        request(worldStep, s.progress);
      if (pixelCols !== cols || pixelRows !== rows || !fctx || !bctx) {
        // No world at this size yet (the first frame, a resize).
        ms = performance.now() - started;
        return false;
      }
      const storm = s.reduced
        ? 0
        : Math.round(
            Math.min(1, Math.max(0, Math.abs(s.vel) * 1.6 - 0.15)) *
              STORM_LEVELS,
          ) / STORM_LEVELS;
      const key = `${version} ${storm}`;
      const w = Math.max(1, Math.round(rect.width * s.dpr));
      const h = Math.max(1, Math.round(rect.height * s.dpr));
      if (front.width !== w || front.height !== h) {
        for (const canvas of [front, back]) {
          canvas.width = w;
          canvas.height = h;
        }
        frontKey = "";
        passKey = "";
      }
      if (s.reduced && key !== frontKey) {
        // The still frame (reduced motion) is painted whole at once: no
        // later frame would finish a pass.
        beginPass(bctx, w, h, s.dpr);
        for (let r = 0; r < rows; r += 1)
          paintRow(bctx, r, pixels, pixelStep, storm, feather);
        [front, back] = [back, front];
        [fctx, bctx] = [bctx, fctx];
        frontKey = key;
        passKey = "";
        counts.paints += 1;
      } else if (key !== frontKey) {
        if (passKey === "") {
          // A pass paints the newest state from a snapshot of its cells,
          // so a world that lands mid-pass cannot tear it.
          passKey = key;
          passRow = 0;
          passStorm = storm;
          passShimmer = pixelStep;
          if (passPixels.length !== pixels.length)
            passPixels = new Uint8Array(pixels.length);
          passPixels.set(pixels);
          beginPass(bctx, w, h, s.dpr);
          settleCache(bctx);
          passUsed = 0;
        }
        passUsed += 1;
        const until = performance.now() + SLICE_MS;
        while (passRow < rows && performance.now() < until) {
          paintRow(bctx, passRow, passPixels, passShimmer, passStorm, feather);
          // Rasterised now, inside the slice (see glyphAtlas GLYPH CACHES).
          settleCache(bctx);
          passRow += 1;
        }
        if (passRow >= rows) {
          [front, back] = [back, front];
          [fctx, bctx] = [bctx, fctx];
          frontKey = passKey;
          passKey = "";
          counts.paints += 1;
          counts.passFrames = passUsed;
        }
      }
      ms = performance.now() - started;
      // Until its first pass is whole the forge draws nothing, and the
      // field shows its 2D stand-in in this slot.
      if (frontKey === "") return false;
      ctx.drawImage(front, rect.x, rect.y, rect.width, rect.height);
      return true;
    },
    invalidate(rects) {
      // The copy rects moved: the feather is baked into the glyphs, so the
      // state is new and the next pass paints it. A pass in flight is
      // finished first (the front keeps moving, and copy that moves every
      // frame cannot keep restarting it); the cap holds the copy under .12
      // meanwhile. On phones the atom also moves to the strip the copy
      // leaves open.
      if (rects) {
        copy = rects.map((r) => ({ ...r }));
        if (cols > 1) rebuildView();
      }
      version += 1;
    },
    lastMs: () => ms,
    counts: () => ({ ...counts }),
    dispose() {
      worker.onmessage = null;
      try {
        send({ type: "dispose" });
      } catch {
        /* a dead worker needs no goodbye */
      }
      // The worker releases its context and closes itself; terminate is the
      // backstop for one that is busy or hung.
      setTimeout(() => worker.terminate(), 1000);
      lost = true;
    },
  };

  // Clears a glyph canvas and lays the warm bloom the matter sits in: a
  // soft flare glow round the atom (the reference's hero core), so the
  // slot has no hard edge and the hottest cells read gold, not grey.
  function beginPass(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    dpr: number,
  ) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // An ellipse that reaches zero before every edge of the slot, so the
    // glow never shows the slot's rectangle.
    const cx = rect.width / 2;
    const rx = Math.max(8, Math.min(bloomR * 1.9, cx - 2));
    const ry = Math.max(
      8,
      Math.min(bloomR * 1.6, bloomY - 2, rect.height - bloomY - 2),
    );
    const strength = compact ? 0.14 : 0.2;
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    glow.addColorStop(0, `rgba(255,138,34,${strength})`);
    glow.addColorStop(0.45, `rgba(255,122,26,${strength * 0.38})`);
    glow.addColorStop(1, "rgba(255,122,26,0)");
    c.save();
    c.translate(cx, bloomY);
    c.scale(1, ry / rx);
    c.fillStyle = glow;
    c.fillRect(-rx, -rx, rx * 2, rx * 2);
    c.restore();
  }

  // One cell row of the glyph pass, from `cells` (a world), in slot-relative
  // CSS px; GL rows run bottom-up, canvas rows top-down. Glyphs first; while
  // the reader scrolls fast, the storm's cells draw as inset LCD blocks
  // instead, one ink at a time.
  function paintRow(
    c2d: CanvasRenderingContext2D,
    r: number,
    cells: Uint8Array,
    step: number,
    storm: number,
    feather: Feather,
  ) {
    const gain = compact ? 0.82 : 1;
    const shimmerStep = Math.floor(step / 2);
    const canvasRow = rows - 1 - r;
    const y = canvasRow * CELL_H;
    for (let pass = 0; pass < (storm > 0 ? 5 : 1); pass += 1) {
      if (pass > 0) c2d.fillStyle = BACKDROP_GLYPH[pass - 1];
      for (let c = 0; c < cols; c += 1) {
        const o = (r * cols + c) * 4;
        const red = GAMMA[cells[o]];
        const green = GAMMA[cells[o + 1]];
        const blue = GAMMA[cells[o + 2]];
        let level =
          (0.2126 * red + 0.7152 * green + 0.0722 * blue - FLOOR) * LEVEL_GAIN;
        if (level <= 0) continue;
        const shimmer = hash01(c * 12.9898 + r * 78.233 + shimmerStep * 1.7);
        level = Math.min(1, level * (1 + (shimmer - 0.5) * 0.12));
        const stormy = storm > 0 && level > 0.1 && storm > bayerAt(c, r);
        const x = c * CELL_W;
        // Every ramp ink is full red, so the cell's red is its strength.
        let reach = gain * edge[canvasRow * cols + c];
        if (reach < 0.02) continue;
        reach *= feather(
          rect.x + x + CELL_W / 2,
          rect.y + y + CELL_H / 2,
          INSIDE,
        );
        const alpha = Math.min(1, STROKE * red) * reach;
        if (alpha < 0.02) continue;
        let ink = cellInk(red, green, level);
        // White-hot only where it burns at full strength: a part-strength
        // hot glyph reads grey on the dark ground, so it cools to gold.
        if (ink === HOT && alpha < 0.8) ink = GOLD;
        if (pass === 0 ? stormy : !stormy || ink !== pass - 1) continue;
        if (pass === 0) {
          const glow = BASE * red * reach;
          if (glow >= 0.012) {
            // The base glow is flare (ember for ember cells): warm volume,
            // and gold never paints a box (src/lib/inks.ts).
            c2d.globalAlpha = glow;
            c2d.fillStyle = BACKDROP_GLYPH[ink === EMBER ? EMBER : FLARE];
            c2d.fillRect(x, y, CELL_W, CELL_H);
          }
          c2d.globalAlpha = alpha;
          const idx = Math.min(
            RAMP.length - 1,
            Math.round(level * (RAMP.length - 1)),
          );
          blitGlyph(c2d, ramp[idx], x, y, 0, ink);
        } else {
          c2d.globalAlpha = alpha;
          // An inset LCD block: the cell, one px of ink seam each side.
          c2d.fillRect(x + 1, y + 1, CELL_W - 2, CELL_H - 2);
        }
      }
    }
    c2d.globalAlpha = 1;
  }

  return forge;
}
