// The 2D glyph nebula: the forge's fallback (SPEC D-30), drawn without
// WebGL. New for UniBench; it borrows the forge's idea (ASCII post pass:
// one glyph per 8×14 cell, chosen by brightness off the ramp " .':-~=+*#%@")
// from LIN0304/ray-blog app/cosmic-scale/fx3d/asciiPost.ts @42a3fb2 (same
// owner), but computes the brightness on the CPU from a few drifting
// gaussian clouds and a two-arm spiral.
//
// It carries the same real counts as the forge's atom: one tilted orbit per
// score dataset file and one electron per source report, so the fallback
// says what the forge says. Electrons are spread round their orbits by
// index; nothing about them is invented.
//
// Cost: the cells are drawn into an offscreen canvas only when the flow
// clock crosses a 1/8 s step (instrument steps, never a smooth tween), and
// each frame composites that canvas once. A full repaint is a few thousand
// glyph blits (~12ms here, ~60ms under a 4× CPU throttle), so a new step is
// painted into a back canvas a slice at a time (SLICE_MS per frame) while
// the front one stays on screen, and the two swap when the step is whole:
// no frame is a long task. Before the first pass is whole (and after a
// resize) the nebula shows nothing; when the copy moves, the old front
// stays until a repaint begun after the move is whole (a pass in flight is
// finished first, so copy that moves every frame cannot starve the swap).
// Only the reduced-motion still frame is painted whole at once (no later
// frame would finish a pass; its flow is 0, so it is painted once).

import { BACKDROP_GLYPH } from "../../lib/inks";
import { hash01 } from "../pixelGrammar";
import type { Exclusion } from "./exclusion";
import { RINGS_MAX, drawnAtom } from "./atom";
import {
  CACHE_CONTEXT,
  EMBER,
  FLARE,
  GOLD,
  HOT,
  blitGlyph,
  glyphIndex,
  settleCache,
} from "./glyphAtlas";
import type { AtomCounts, FrameState, Rect } from "./types";
import { COMPACT_WIDTH } from "./types";

const CELL_W = 8;
const CELL_H = 14;
const STEPS_PER_FLOW = 8;
const RAMP = " .':-~=+*#%@";
const BLOBS = 5;
const INSIDE = 0.1;
/** Main-thread ms a frame may spend on the next step's cells (the 2D
 *  field's whole frame must stay under 4ms at a 4× CPU throttle). */
export const SLICE_MS = 0.8;

export type Nebula = {
  resize(width: number, height: number, dpr: number): void;
  setAtom(atom: AtomCounts | null): void;
  draw(ctx: CanvasRenderingContext2D, s: FrameState, ex: Exclusion): void;
  /** Repaints on the next draw (the copy rects moved). */
  invalidate(): void;
  /** The region the nebula fills, in canvas CSS pixels. */
  rect: Rect;
};

/** Where the matter sits: the right ~48% on desktops, everywhere on phones. */
export function matterRect(width: number, height: number): Rect {
  if (width < COMPACT_WIDTH) return { x: 0, y: 0, width, height };
  const x = Math.round(width * 0.52);
  return { x, y: 0, width: width - x, height };
}

export function createNebula(): Nebula {
  const ramp = Int16Array.from(RAMP, (c) => glyphIndex(c.charCodeAt(0)));
  const blobX = new Float32Array(BLOBS);
  const blobY = new Float32Array(BLOBS);
  const blobR = new Float32Array(BLOBS);
  const blobW = new Float32Array(BLOBS);
  const blobP = new Float32Array(BLOBS);
  for (let k = 0; k < BLOBS; k += 1) {
    const n = k + 1;
    blobX[k] = 0.2 + hash01(n * 3.3) * 0.6;
    blobY[k] = 0.2 + hash01(n * 7.1) * 0.6;
    blobR[k] = 0.16 + hash01(n * 1.7) * 0.2;
    blobW[k] = 0.35 + hash01(n * 5.9) * 0.45;
    blobP[k] = hash01(n * 2.9) * Math.PI * 2;
  }
  const ringTilt = new Float32Array(RINGS_MAX);
  for (let i = 0; i < RINGS_MAX; i += 1)
    ringTilt[i] = (hash01((i + 1) * 4.7) - 0.5) * 1.6;
  let rings = 0;
  let electrons = 0;
  let level = new Float32Array(0);
  let cols = 0;
  let rows = 0;
  // front: the step on screen; back: the step being painted.
  let front: HTMLCanvasElement | null = null;
  let fctx: CanvasRenderingContext2D | null = null;
  let back: HTMLCanvasElement | null = null;
  let bctx: CanvasRenderingContext2D | null = null;
  /** The step the front shows; NaN when it shows nothing valid. */
  let frontStep = Number.NaN;
  /** The copy rects moved since the front was painted. */
  let stale = false;
  /** Bumped by each invalidate; a pass remembers the one it began under. */
  let version = 0;
  let passVersion = 0;
  /** The step being painted into the back, NaN when none; and how far. */
  let passStep = Number.NaN;
  let passPhase = 0; // 0 cloud rows, 1 the atom, 2 painting rows
  let passRow = 0;
  const rect: Rect = { x: 0, y: 0, width: 0, height: 0 };

  const stamp = (cx: number, cy: number, value: number) => {
    const c = Math.floor(cx);
    const r = Math.floor(cy);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (value > level[i]) level[i] = value;
  };

  // The clouds and the spiral, one row of cells.
  const computeRow = (r: number, flow: number) => {
    const aspect = (cols * CELL_W) / Math.max(1, rows * CELL_H);
    const v = (r + 0.5) / rows;
    for (let c = 0; c < cols; c += 1) {
      const u = (c + 0.5) / cols;
      let sum = 0;
      for (let k = 0; k < BLOBS; k += 1) {
        const bx = blobX[k] + 0.05 * Math.sin(flow * 0.21 + blobP[k]);
        const by = blobY[k] + 0.04 * Math.cos(flow * 0.17 + blobP[k]);
        const dx = (u - bx) * aspect;
        const dy = v - by;
        sum +=
          blobW[k] * Math.exp(-(dx * dx + dy * dy) / (blobR[k] * blobR[k]));
      }
      // Two spiral arms round the atom at the centre.
      const dx = (u - 0.5) * aspect;
      const dy = v - 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const arm =
        0.5 + 0.5 * Math.cos(2 * Math.atan2(dy, dx) - dist * 9 + flow * 0.3);
      const grain = hash01(r * 131.7 + c * 17.3) * 0.16;
      level[r * cols + c] = Math.min(
        0.62,
        sum * (0.45 + 0.55 * arm) * 0.56 + grain * sum,
      );
    }
  };

  // The atom over the clouds (it can touch any row, so it goes after them).
  const stampAtom = (flow: number, compact: boolean) => {
    // The atom: a nucleus, one tilted orbit per dataset file, one electron
    // per source report spread evenly round its orbit.
    const ccx = cols * 0.5;
    const ccy = rows * 0.5;
    const unit = Math.min(cols, rows * (CELL_H / CELL_W)) * 0.5;
    const nucleus = unit * 0.16;
    // Only the cells round the nucleus (its box), not the whole grid.
    const r0 = Math.max(0, Math.floor(ccy - (nucleus * CELL_W) / CELL_H) - 1);
    const r1 = Math.min(rows, Math.ceil(ccy + (nucleus * CELL_W) / CELL_H) + 1);
    const c0 = Math.max(0, Math.floor(ccx - nucleus) - 1);
    const c1 = Math.min(cols, Math.ceil(ccx + nucleus) + 1);
    for (let r = r0; r < r1; r += 1)
      for (let c = c0; c < c1; c += 1) {
        const dx = (c + 0.5 - ccx) / nucleus;
        const dy = ((r + 0.5 - ccy) * (CELL_H / CELL_W)) / nucleus;
        const d = dx * dx + dy * dy;
        if (d < 1) stamp(c, r, 0.8 + 0.2 * (1 - d));
      }
    const orbitSpeed = compact ? 0.5 : 0.6;
    for (let i = 0; i < rings; i += 1) {
      const a = unit * (0.34 + (0.56 * (i + 1)) / (rings + 1));
      const b = a * 0.34;
      const tilt = ringTilt[i];
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const steps = Math.max(24, Math.round(a * 2.4));
      for (let k = 0; k < steps; k += 1) {
        const t = (k / steps) * Math.PI * 2;
        const ex = Math.cos(t) * a;
        const ey = Math.sin(t) * b;
        stamp(
          ccx + ex * ct - ey * st,
          ccy + (ex * st + ey * ct) * (CELL_W / CELL_H),
          0.8,
        );
      }
    }
    for (let j = 0; j < electrons && rings > 0; j += 1) {
      const ring = j % rings;
      const onRing = Math.ceil((electrons - ring) / rings);
      const slot = Math.floor(j / rings);
      const a = unit * (0.34 + (0.56 * (ring + 1)) / (rings + 1));
      const b = a * 0.34;
      const tilt = ringTilt[ring];
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      for (let g = 0; g < 3; g += 1) {
        // The electron, then two cooling ghosts behind it.
        const t =
          (slot / onRing) * Math.PI * 2 +
          flow * orbitSpeed * (1 + ring * 0.12) -
          g * 0.07;
        const ex = Math.cos(t) * a;
        const ey = Math.sin(t) * b;
        stamp(
          ccx + ex * ct - ey * st,
          ccy + (ex * st + ey * ct) * (CELL_W / CELL_H),
          1 - g * 0.18,
        );
      }
    }
  };

  const clear = (
    target: HTMLCanvasElement,
    tctx: CanvasRenderingContext2D,
    dpr: number,
  ) => {
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, target.width, target.height);
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  // Paints cell row r of `level` into tctx (already cleared and scaled).
  const paintRow = (
    tctx: CanvasRenderingContext2D,
    r: number,
    s: FrameState,
    ex: Exclusion,
  ) => {
    // Fade in from the left edge of the region on desktops, so the matter
    // has no hard boundary toward the reading column.
    const fadeCols = s.compact ? 0 : Math.max(1, Math.round(cols * 0.3));
    const gain = s.compact ? 0.55 : 1;
    for (let c = 0; c < cols; c += 1) {
      const value = level[r * cols + c];
      if (value < 0.14) continue;
      const idx = Math.min(
        RAMP.length - 1,
        Math.round(value * (RAMP.length - 1)),
      );
      if (idx <= 0) continue;
      const x = c * CELL_W;
      const y = r * CELL_H;
      // As the forge: ink strength follows brightness (dim clouds stay dim,
      // the atom burns) over a faint fill of the cell in its ink.
      let alpha = Math.min(1, 1.5 * value) * gain;
      if (c < fadeCols) alpha *= (c + 0.5) / fadeCols;
      alpha *= ex.sample(rect.x + x + 4, rect.y + y + 7, INSIDE);
      if (alpha < 0.02) continue;
      const color =
        value > 0.92 ? HOT : value > 0.7 ? GOLD : value > 0.4 ? FLARE : EMBER;
      if (value > 0.3) {
        tctx.globalAlpha = 0.1 * value * (alpha / Math.min(1, 1.5 * value));
        tctx.fillStyle = BACKDROP_GLYPH[color];
        tctx.fillRect(x, y, CELL_W, CELL_H);
      }
      tctx.globalAlpha = alpha;
      blitGlyph(tctx, ramp[idx], x, y, 0, color);
    }
    tctx.globalAlpha = 1;
  };

  // The whole step at once, into the front (nothing valid was on it).
  const paintWhole = (step: number, s: FrameState, ex: Exclusion) => {
    if (!front || !fctx) return;
    const flow = step / STEPS_PER_FLOW;
    for (let r = 0; r < rows; r += 1) computeRow(r, flow);
    stampAtom(flow, s.compact);
    clear(front, fctx, s.dpr);
    for (let r = 0; r < rows; r += 1) paintRow(fctx, r, s, ex);
    frontStep = step;
    passStep = Number.NaN;
    stale = false;
  };

  // Advances the back pass by at most SLICE_MS; swaps when it is whole.
  const paintSlice = (s: FrameState, ex: Exclusion) => {
    if (!back || !bctx) return;
    const flow = passStep / STEPS_PER_FLOW;
    const until = performance.now() + SLICE_MS;
    while (performance.now() < until) {
      if (passPhase === 0) {
        computeRow(passRow, flow);
        passRow += 1;
        if (passRow >= rows) {
          passPhase = 1;
          passRow = 0;
        }
      } else if (passPhase === 1) {
        stampAtom(flow, s.compact);
        clear(back, bctx, s.dpr);
        settleCache(bctx);
        passPhase = 2;
      } else {
        paintRow(bctx, passRow, s, ex);
        // Rasterised now, inside the slice (see glyphAtlas GLYPH CACHES).
        settleCache(bctx);
        passRow += 1;
        if (passRow >= rows) {
          [front, back] = [back, front];
          [fctx, bctx] = [bctx, fctx];
          frontStep = passStep;
          passStep = Number.NaN;
          // Fresh only if no invalidate came after this pass began;
          // otherwise the next pass picks up the current rects.
          stale = passVersion !== version;
          return;
        }
      }
    }
  };

  return {
    rect,
    resize(width, height, dpr) {
      Object.assign(rect, matterRect(width, height));
      cols = Math.max(1, Math.floor(rect.width / CELL_W));
      rows = Math.max(1, Math.floor(rect.height / CELL_H));
      level = new Float32Array(cols * rows);
      if (!front && typeof document !== "undefined") {
        front = document.createElement("canvas");
        fctx = front.getContext("2d", CACHE_CONTEXT);
        back = document.createElement("canvas");
        bctx = back.getContext("2d", CACHE_CONTEXT);
      }
      for (const target of [front, back]) {
        if (!target) continue;
        target.width = Math.max(1, Math.round(rect.width * dpr));
        target.height = Math.max(1, Math.round(rect.height * dpr));
      }
      frontStep = Number.NaN;
      passStep = Number.NaN;
    },
    setAtom(atom) {
      ({ rings, electrons } = drawnAtom(atom));
      frontStep = Number.NaN;
      passStep = Number.NaN;
    },
    invalidate() {
      // The pass in flight is finished (it keeps the front moving); the
      // one after it uses the new rects.
      stale = true;
      version += 1;
    },
    draw(ctx, s, ex) {
      if (!front || cols < 2 || rows < 2) return;
      const step = Math.floor(s.flow * STEPS_PER_FLOW);
      const blank = Number.isNaN(frontStep);
      if (s.reduced && (blank || stale)) paintWhole(step, s, ex);
      else if (blank || stale || step !== frontStep) {
        // The newest step when a pass starts; a pass is never restarted for
        // a newer step, so the front keeps moving even while the flow surges.
        if (Number.isNaN(passStep)) {
          passStep = step;
          passVersion = version;
          passPhase = 0;
          passRow = 0;
        }
        paintSlice(s, ex);
      }
      if (!Number.isNaN(frontStep))
        ctx.drawImage(front!, rect.x, rect.y, rect.width, rect.height);
    },
  };
}
