// Adapted from LIN0304/ray-blog app/cosmic-scale/fx/constellation.ts
// @42a3fb2 (same owner): a drifting web of small cells with hairline
// survey links between near neighbours. Changed: the reference labelled its
// particles with made-up agent words; here a particle is a cell of honeycomb only
// (T-1: the canvas says nothing that is not data), and drift is closed-form
// in the flow clock (base + velocity × flow, wrapped), so a frame is a pure
// function of the clock and reduced motion holds the seeded positions.
//
// ≤ 72 particles (36 on phones; SPEC §2.5 allows 90, fewer keeps the 2D
// field inside its 4ms frame), links within LINK px found by a brute-force
// pass (≤ 2,556 distance checks), stroked as one path per alpha bucket.

import type { Exclusion } from "./exclusion";
import { BACKDROP_GLYPH } from "../../lib/inks";
import { EMBER, GOLD, HOT, cellPath } from "./cells";
import type { FrameState } from "./types";
import { COMPACT_WIDTH } from "./types";
import { hash01 } from "../pixelGrammar";

export const PARTICLES_MAX = 72;
const COMPACT = 36;
const LINK = 100;
const LINK2 = LINK * LINK;
const LINKS_MAX = 140;
const WRAP = 24;
const INSIDE = 0.1;
const DRIFT = 22; // px of drift per second of flow
/** Half a particle's width, px. */
const SIZES = [1.6, 2.2, 3];
/** Hairlines are decoration (ember below .55 alpha), in three steps. */
const LINK_STYLE = [
  "rgba(255,122,26,0.07)",
  "rgba(255,122,26,0.11)",
  "rgba(255,138,34,0.16)",
] as const;

export type Constellation = {
  resize(width: number, height: number): void;
  draw(ctx: CanvasRenderingContext2D, s: FrameState, ex: Exclusion): void;
};

export function createConstellation(): Constellation {
  const bx = new Float32Array(PARTICLES_MAX);
  const by = new Float32Array(PARTICLES_MAX);
  const vx = new Float32Array(PARTICLES_MAX);
  const vy = new Float32Array(PARTICLES_MAX);
  const size = new Float32Array(PARTICLES_MAX);
  const color = new Uint8Array(PARTICLES_MAX);
  const x = new Float32Array(PARTICLES_MAX);
  const y = new Float32Array(PARTICLES_MAX);
  const a = new Float32Array(PARTICLES_MAX);
  const la = new Int16Array(LINKS_MAX);
  const lb = new Int16Array(LINKS_MAX);
  const lk = new Uint8Array(LINKS_MAX);
  let spanX = 1;
  let spanY = 1;

  const seed = (w: number, h: number) => {
    spanX = Math.max(1, w) + WRAP * 2;
    spanY = Math.max(1, h) + WRAP * 2;
    for (let i = 0; i < PARTICLES_MAX; i += 1) {
      const n = i + 1;
      bx[i] = hash01(n * 3.17) * spanX;
      by[i] = hash01(n * 5.71 + 0.3) * spanY;
      const angle = hash01(n * 9.13) * Math.PI * 2;
      const speed = 0.4 + hash01(n * 2.39) * 0.6;
      vx[i] = Math.cos(angle) * speed;
      vy[i] = Math.sin(angle) * speed * 0.6;
      size[i] = SIZES[(hash01(n * 1.93) * SIZES.length) | 0];
      const tone = hash01(n * 4.41);
      color[i] = tone < 0.62 ? EMBER : tone < 0.86 ? GOLD : HOT;
    }
  };

  return {
    resize: seed,
    draw(ctx, s, ex) {
      const { width: w, height: h } = s;
      if (w < 8 || h < 8) return;
      const n = w < COMPACT_WIDTH ? COMPACT : PARTICLES_MAX;
      const drift = s.flow * DRIFT;
      for (let i = 0; i < n; i += 1) {
        let px = (bx[i] + vx[i] * drift) % spanX;
        if (px < 0) px += spanX;
        let py = (by[i] + vy[i] * drift) % spanY;
        if (py < 0) py += spanY;
        x[i] = px - WRAP;
        y[i] = py - WRAP;
        a[i] = 0.5 * ex.sample(x[i], y[i], INSIDE);
      }
      // Links between near neighbours, both ends in the open field.
      let links = 0;
      for (let i = 0; i < n && links < LINKS_MAX; i += 1) {
        if (a[i] < 0.2) continue;
        for (let j = i + 1; j < n && links < LINKS_MAX; j += 1) {
          if (a[j] < 0.2) continue;
          const dx = x[i] - x[j];
          const dy = y[i] - y[j];
          const d2 = dx * dx + dy * dy;
          if (d2 > LINK2) continue;
          la[links] = i;
          lb[links] = j;
          lk[links] = d2 < LINK2 * 0.2 ? 2 : d2 < LINK2 * 0.55 ? 1 : 0;
          links += 1;
        }
      }
      ctx.lineWidth = 1;
      ctx.globalAlpha = 1;
      for (let k = 0; k < LINK_STYLE.length; k += 1) {
        ctx.strokeStyle = LINK_STYLE[k];
        ctx.beginPath();
        for (let l = 0; l < links; l += 1) {
          if (lk[l] !== k) continue;
          ctx.moveTo((x[la[l]] | 0) + 0.5, (y[la[l]] | 0) + 0.5);
          ctx.lineTo((x[lb[l]] | 0) + 0.5, (y[lb[l]] | 0) + 0.5);
        }
        ctx.stroke();
      }
      for (let i = 0; i < n; i += 1) {
        if (a[i] < 0.012) continue;
        ctx.globalAlpha = a[i];
        ctx.fillStyle = BACKDROP_GLYPH[color[i]];
        ctx.beginPath();
        cellPath(ctx, x[i], y[i], size[i]);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}
