/*
 * The skyline: a tower for each month, a block for each model, a row for each
 * year. One plain canvas, seen through one lens. The towers are the same cut
 * stones as everywhere (crystal.ts), so a cap here and a cell in the hive are
 * one thing. The oldest year stands in front, where it hides nothing.
 */
import {
  CREAM,
  LAMP,
  crystal,
  css,
  facet,
  outline,
  shade,
} from "../lib/crystal";
import type { Rgb } from "../lib/crystal";

export interface Block {
  tone: Rgb;
  /** When it lands, 0 to 1. */
  at: number;
}
export interface Tower {
  id: string;
  /** Its month, and how many rows from the front. */
  col: number;
  row: number;
  blocks: Block[];
  /** Another year is being looked at. */
  dim: boolean;
}
export interface City {
  width: number;
  height: number;
  towers: Tower[];
  /** From the front row to the back. */
  years: string[];
  /** The most blocks a tower can have here. */
  most: number;
  /** A colour is a company: the chosen tower keeps its own. */
  told: boolean;
}
/** Where the reader stands, in degrees. */
export interface Stand {
  yaw: number;
  pitch: number;
  /** How plainly the counts stand on the caps. */
  counts: number;
  /** How much of its height a tower keeps. */
  tall: number;
}
export const STANDS = {
  corner: { yaw: 24, pitch: 27, counts: 0, tall: 1 },
  above: { yaw: 0, pitch: 90, counts: 1, tall: 0 },
} satisfies Record<string, Stand>;
export type StandId = keyof typeof STANDS;

export interface Skyline {
  set(city: City, still: boolean): void;
  stand(id: StandId): void;
  choose(id: string | null): void;
  /** Builds it again, block by block; `onAt` hears how far, 0 to 1. */
  rise(ms: number, onAt: (at: number) => void): void;
  awake(on: boolean): void;
  hit(x: number, y: number): string | null;
  destroy(): void;
}

/** A tower's reach, and the way from one row to the next, in columns. */
const REACH = 0.54;
const ROW = 1.5;
/** The tallest tower, in columns: higher where the page is narrow. */
const TALL = [5, 7.4];
const LENS = 0.012;
const MONTHS = "JFMAMJJASOND";
const [SWING, IDLE] = [700, 1000 / 24];
const [EVERY, RUN] = [6400, 1500];
const rad = Math.PI / 180;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: Stand, b: Stand, t: number): Stand => ({
  yaw: lerp(a.yaw, b.yaw, t),
  pitch: lerp(a.pitch, b.pitch, t),
  counts: lerp(a.counts, b.counts, t),
  tall: lerp(a.tall, b.tall, t),
});

interface Lens {
  at(x: number, y: number, z: number): { x: number; y: number; k: number };
  /** Bigger is nearer to the eye. */
  near(x: number, z: number): number;
}
function lensOf({ yaw, pitch }: Stand): Lens {
  const [c, s] = [Math.cos(yaw * rad), Math.sin(yaw * rad)];
  const [up, down] = [Math.cos(pitch * rad), Math.sin(pitch * rad)];
  return {
    near: (x, z) => z * c - x * s,
    at(x, y, z) {
      const near = z * c - x * s;
      const k = 1 / (1 - (near * up + y * down) * LENS);
      return { x: (x * c + z * s) * k, y: (near * down - y * up) * k, k };
    },
  };
}

export function createSkyline(canvas: HTMLCanvasElement): Skyline {
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(canvas).fontFamily;
  let city: City = {
    width: 0,
    height: 0,
    towers: [],
    years: [],
    most: 1,
    told: false,
  };
  let from: Stand = STANDS.corner;
  let to: Stand = STANDS.corner;
  let turned = -SWING;
  let chosen: string | null = null;
  let still = false;
  let awake = false;
  let frame = 0;
  let rest = 0;
  let play: { start: number; ms: number; onAt(at: number): void } | null = null;
  /** What the last picture put where, front first, for a press. */
  let seen: { id: string; x: number; r: number; top: number; foot: number }[] =
    [];

  const tall = () => TALL[city.width < 560 ? 1 : 0];
  const xOf = (col: number) => col - 5.5;
  const zOf = (row: number) => ((city.years.length - 1) / 2 - row) * ROW;
  /** How large, and where, so that all of it fits: names, months and towers. */
  const fitOf = (stand: Stand) => {
    const lens = lensOf(stand);
    const step = (tall() / city.most) * stand.tall;
    let [x1, x2, y1, y2] = [Infinity, -Infinity, Infinity, -Infinity];
    const take = (x: number, y: number, z: number) => {
      const at = lens.at(x, y, z);
      x1 = Math.min(x1, at.x);
      x2 = Math.max(x2, at.x);
      y1 = Math.min(y1, at.y);
      y2 = Math.max(y2, at.y);
    };
    for (const row of city.years.keys())
      for (const col of [0, 11])
        for (const side of [-REACH, REACH])
          take(xOf(col) + side, 0, zOf(row) + side);
    for (const { col, row, blocks } of city.towers)
      take(xOf(col), blocks.length * step + 0.3, zOf(row));
    const edge = { left: 40, right: 8, top: 26, foot: 24 };
    const size = Math.min(
      (city.width - edge.left - edge.right) / (x2 - x1),
      (city.height - edge.top - edge.foot) / (y2 - y1),
    );
    return {
      size,
      x: (city.width + edge.left - edge.right) / 2 - ((x1 + x2) / 2) * size,
      y: (city.height + edge.top - edge.foot) / 2 - ((y1 + y2) / 2) * size,
    };
  };

  const draw = (now: number) => {
    frame = 0;
    const { width, height, towers, years, most } = city;
    if (!width) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const turn = still ? 1 : Math.min(1, Math.max(0, (now - turned) / SWING));
    const base = blend(from, to, ease(turn));
    let busy = turn < 1;
    let share = 1;
    if (play) {
      share = Math.min(1, Math.max(0, (now - play.start) / play.ms));
      play.onAt(share);
      busy = true;
    }
    const [a, b] = [fitOf(from), fitOf(to)];
    const k = ease(turn);
    const [size, ox, oy] = [
      lerp(a.size, b.size, k),
      lerp(a.x, b.x, k),
      lerp(a.y, b.y, k),
    ];
    // It sways as if the reader breathed; head on and from above it is still.
    const free = Math.min(1, base.yaw / 24);
    const stand = {
      ...base,
      yaw: base.yaw + (still ? 0 : Math.sin(now / 2600) * 3 * free),
    };
    const lens = lensOf(stand);
    const put = (x: number, y: number, z: number) => {
      const at = lens.at(x, y, z);
      return { x: ox + at.x * size, y: oy + at.y * size, k: at.k * size };
    };
    const down = Math.sin(stand.pitch * rad);
    const yaw = stand.yaw * rad;
    const step = (tall() / most) * stand.tall;
    const run = still ? -1 : ((now % EVERY) / RUN) * 1.3 - 0.15;
    /** The six ways a wall can face, and which of them the reader sees. */
    const walls = Array.from({ length: 6 }, (_, i) => {
      const turnTo = (at: number) => (at * Math.PI) / 3 - yaw;
      const way = turnTo(i + 0.5);
      return {
        seen: Math.sin(way) > 0.001,
        lit: -0.78 * Math.cos(way) + 0.16 * Math.sin(way) - 0.2,
        a: [Math.cos(turnTo(i)), Math.sin(turnTo(i)) * down],
        b: [Math.cos(turnTo(i + 1)), Math.sin(turnTo(i + 1)) * down],
      };
    }).filter((wall) => wall.seen);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const letter = Math.max(11, Math.min(14, size * 0.42));
    ctx.font = `400 ${letter}px ${font}`;
    ctx.fillStyle = "#a8a09a";
    for (let col = 0; col < 12; col += 1) {
      const { x, y } = put(xOf(col), 0, zOf(0) + 1.05);
      ctx.fillText(MONTHS[col], x, y + (1 - down) * 6);
    }
    ctx.textAlign = "right";
    years.forEach((year, row) => {
      const { x, y } = put(xOf(0) - 0.85, 0, zOf(row));
      ctx.fillStyle = "#cfc6be";
      ctx.fillText(year, x, y);
    });
    ctx.textAlign = "center";

    const order = [...towers].sort(
      (p, q) =>
        lens.near(xOf(p.col), zOf(p.row)) - lens.near(xOf(q.col), zOf(q.row)),
    );
    seen = [];
    let crown: (() => void) | null = null;
    for (const tower of order) {
      const [x, z] = [xOf(tower.col), zOf(tower.row)];
      const own = tower.id === chosen;
      const landed = play
        ? tower.blocks.filter(({ at }) => at <= share).length
        : tower.blocks.length;
      const foot = put(x, 0, z);
      const r = REACH * foot.k;
      const flat = (px: number, py: number, ink: () => void) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(1, Math.max(down, 0.02));
        ctx.rotate(-yaw);
        ink();
        ctx.restore();
      };
      // Its plot on the ground, on the same lattice as the tower itself.
      flat(foot.x, foot.y, () => {
        ctx.beginPath();
        outline(ctx, 0, 0, r * 0.96);
        ctx.fillStyle = "rgba(255,232,210,0.035)";
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(255,214,178,${own ? 0.9 : 0.24})`;
        ctx.stroke();
      });
      const inkOf = (tone: Rgb) => (tower.dim ? shade(tone, 0.34) : tone);
      const box = (y1: number, y2: number, tone: Rgb) => {
        const [low, high] = [put(x, y1, z), put(x, y2, z)];
        const [rl, rh] = [REACH * low.k, REACH * high.k];
        for (const { a: p, b: q, lit } of walls) {
          ctx.fillStyle = css(facet(tone, lit));
          ctx.beginPath();
          ctx.moveTo(low.x + p[0] * rl, low.y + p[1] * rl);
          ctx.lineTo(low.x + q[0] * rl, low.y + q[1] * rl);
          ctx.lineTo(high.x + q[0] * rh, high.y + q[1] * rh);
          ctx.lineTo(high.x + p[0] * rh, high.y + p[1] * rh);
          ctx.fill();
        }
        return { x: high.x, y: high.y, r: rh };
      };
      const cap = (at: { x: number; y: number; r: number }, tone: Rgb) => {
        const band = Math.abs((at.x + at.y) / (width + height) - run) < 0.05;
        flat(at.x, at.y, () =>
          crystal(ctx, 0, 0, at.r, tone, {
            lamp: LAMP + yaw,
            lift: own ? 1 : band ? 0.9 : 0,
            words: stand.counts,
          }),
        );
      };
      let top = { x: foot.x, y: foot.y, r };
      if (landed) {
        const tones = tower.blocks.slice(0, landed).map(({ tone }) => tone);
        // The whole tower in its seams' dark, then a stone for each model.
        if (step > 0.002) {
          box(0, landed * step, facet(shade(inkOf(tones[0]), 0.5), -1));
          tones.forEach((tone, i) => {
            top = box(
              i * step + step * 0.14,
              (i + 1) * step,
              inkOf(own && !city.told ? CREAM : tone),
            );
          });
        }
        cap(top, inkOf(own ? CREAM : tones[landed - 1]));
      }
      const next = play && tower.blocks[landed];
      if (next && play) {
        // On its way down: it lands on its day.
        const left = ((next.at - share) * play.ms) / 420;
        if (left < 1) {
          const y = landed * step + left * left * 2.4;
          cap(box(y + step * 0.14, y + step, next.tone), CREAM);
        }
      }
      seen.unshift({ id: tower.id, x: foot.x, r, top: top.y, foot: foot.y });
      if (stand.counts > 0.02 && landed) {
        ctx.globalAlpha = stand.counts;
        ctx.font = `600 ${Math.max(11, r * 0.72)}px ${font}`;
        ctx.fillStyle = tower.dim ? "#faf7f4" : "#140700";
        ctx.fillText(String(landed), top.x, top.y + 0.5);
        ctx.globalAlpha = 1;
      }
      if (own && !play && stand.counts < 0.98) {
        const { y } = top;
        crown = () => {
          ctx.globalAlpha = 1 - stand.counts;
          ctx.font = `600 15px ${font}`;
          ctx.fillStyle = "#faf7f4";
          ctx.fillText(String(landed), foot.x, Math.max(11, y - r * down - 13));
          ctx.globalAlpha = 1;
        };
      }
    }
    crown?.();
    if (play && share >= 1) play = null;
    if (still) return;
    if (busy) ask();
    else if (awake) rest = window.setTimeout(ask, IDLE);
  };
  const ask = () => {
    clearTimeout(rest);
    frame ||= requestAnimationFrame(draw);
  };

  return {
    set(next, reduced) {
      city = next;
      still = reduced;
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      const [w, h] = [next.width * ratio, next.height * ratio].map(Math.round);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ask();
    },
    stand(id) {
      const now = performance.now();
      const at = ease(Math.min(1, (now - turned) / SWING));
      from = still ? STANDS[id] : blend(from, to, at);
      to = STANDS[id];
      turned = now;
      ask();
    },
    choose(id) {
      chosen = id;
      ask();
    },
    rise(ms, onAt) {
      play = { start: performance.now(), ms, onAt };
      ask();
    },
    awake(on) {
      awake = on;
      if (on) ask();
      else clearTimeout(rest);
    },
    hit(x, y) {
      let [best, near] = [null as string | null, 14];
      for (const { id, x: at, r, top, foot } of seen) {
        const side = Math.max(0, Math.abs(x - at) - r);
        const over = Math.max(0, top - r * 0.6 - y, y - foot - r * 0.6);
        const far = Math.hypot(side, over);
        if (far === 0) return id;
        if (far < near) [best, near] = [id, far];
      }
      return best;
    },
    destroy() {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      awake = false;
      play = null;
    },
  };
}
