/*
 * The hive: one cell for each model that came out, growing outwards from
 * ChatGPT like the rings of a tree. This file places the cells and draws
 * them; what a cell stands for is EveryRelease.tsx's business.
 *
 * A length is in cell radii until `arrange` turns it into pixels.
 */
import { spiral } from "../lib/spiral";
import type { Point } from "../lib/spiral";

const SQ3 = Math.sqrt(3);
/** The space between one year's ring and the next, once there are ten. */
const GAP = 0.62;
/** A company's name and count under its own hive, in pixels. */
const LABEL = 40;
const BETWEEN = 14;
/** A cell never grows past this, however few there are. */
export const BIGGEST = 44;

export interface Group {
  label: string;
  /** Which ring each cell belongs to, first cell first: 0, 0, 1, 1, 2… */
  rings: number[];
}
interface Shape {
  places: Point[];
  w: number;
  h: number;
  /** From the middle of its box to the middle of the first cell. */
  mid: Point;
}
function shapeOf(rings: readonly number[]): Shape {
  const first = rings[0] ?? 0;
  // A few cells with the full gap between years would fall apart.
  const gap = GAP * Math.min(1, Math.sqrt(rings.length / 3) / 10);
  const places = spiral(rings.length).map(([x, y], i): Point => {
    const far = Math.hypot(x, y) || 1;
    const out = 1 + ((rings[i] - first) * gap) / far;
    return [x * out, y * out];
  });
  const [xs, ys] = [places.map(([x]) => x), places.map(([, y]) => y)];
  const [x1, x2] = [Math.min(...xs) - 1, Math.max(...xs) + 1];
  const [y1, y2] = [Math.min(...ys) - SQ3 / 2, Math.max(...ys) + SQ3 / 2];
  return {
    places,
    w: x2 - x1,
    h: y2 - y1,
    mid: [(x1 + x2) / 2, (y1 + y2) / 2],
  };
}

export interface Arrangement {
  /** Pixels from the middle of a cell to its corner. */
  size: number;
  height: number;
  /** One list of places for each group, in its order. */
  cells: Point[][];
  labels: { x: number; y: number; text: string; count: number }[];
}
/**
 * All groups in a box `width` wide, the cells as large as they can be with
 * the whole no higher than `most`. One group has no label: the page says it.
 */
export function arrange(
  groups: readonly Group[],
  width: number,
  most: number,
): Arrangement {
  const shapes = groups.map(({ rings }) => shapeOf(rings));
  const apart = groups.length > 1;
  const label = apart ? LABEL : 0;
  const room = groups.map(({ label: text }) =>
    apart ? Math.min(width, text.length * 7.4 + 12) : 0,
  );
  const shelve = (size: number) => {
    const rows: { at: number[]; w: number; h: number }[] = [];
    for (let i = 0; i < shapes.length; i += 1) {
      const w = Math.max(shapes[i].w * size, room[i]);
      const h = shapes[i].h * size;
      const row = rows.at(-1);
      if (row && row.w + BETWEEN + w <= width) {
        row.at.push(i);
        row.w += BETWEEN + w;
        row.h = Math.max(row.h, h);
      } else rows.push({ at: [i], w, h });
    }
    const height = rows.reduce(
      (sum, row) => sum + row.h + label + (apart ? BETWEEN : 0),
      0,
    );
    return { rows, height };
  };
  const fits = (size: number) =>
    shelve(size).height <= most && shapes.every((s) => s.w * size <= width);
  let [low, high] = [2, BIGGEST];
  if (fits(high)) low = high;
  else
    for (let i = 0; i < 24; i += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
  const size = low;
  const { rows, height } = shelve(size);
  const cells: Point[][] = groups.map(() => []);
  const labels: Arrangement["labels"] = [];
  let top = 0;
  for (const row of rows) {
    let left = (width - row.w) / 2;
    for (const i of row.at) {
      const shape = shapes[i];
      const w = Math.max(shape.w * size, room[i]);
      // Each stands on its row's floor, so the names line up.
      const cx = left + w / 2 - shape.mid[0] * size;
      const cy = top + row.h - (shape.h / 2) * size - shape.mid[1] * size;
      cells[i] = shape.places.map(([x, y]) => [cx + x * size, cy + y * size]);
      if (apart)
        labels.push({
          x: left + w / 2,
          y: top + row.h + 16,
          text: groups[i].label,
          count: groups[i].rings.length,
        });
      left += w + BETWEEN;
    }
    top += row.h + label + (apart ? BETWEEN : 0);
  }
  return { size, height, cells, labels };
}

/* ---- Drawing ------------------------------------------------------------- */
export type Rgb = readonly [number, number, number];
export interface Cell {
  key: string;
  name: string;
  x: number;
  y: number;
  /** The glass and the metal round it. */
  color: Rgb;
  /** Not in the chosen year: an empty cell, still there. */
  dim: boolean;
  /** When it appears in a replay, 0 to 1. */
  at: number;
}
export interface Scene {
  width: number;
  height: number;
  size: number;
  cells: Cell[];
  labels: Arrangement["labels"];
}
export interface Hive {
  set(scene: Scene, reduced: boolean): void;
  choose(key: string | null): void;
  /** Grows it again from the first cell; `onAt` hears how far, 0 to 1. */
  replay(ms: number, onAt: (at: number) => void): void;
  /** Where the light on the metal stands, in pixels; null puts it back. */
  light(at: Point | null): void;
  /** A ring that runs outwards from a point, in pixels. */
  ripple(x: number, y: number): void;
  /** The cell a point is on or right beside. */
  hit(x: number, y: number): string | null;
  destroy(): void;
}

interface Live extends Cell {
  scale: number;
  tone: [number, number, number];
  from: { x: number; y: number; scale: number; tone: Rgb; size: number };
  size: number;
  start: number;
  leaving: boolean;
}

const EMPTY: Rgb = [74, 62, 53];
const LIT: Rgb = [250, 247, 244];
const MOVE = 620;
const WAVE = 900;
/** How far the light reaches along the metal, in pixels. */
const REACH = 110;
const ease = (t: number) => 1 - (1 - t) ** 3;
const mixed = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
/**
 * The six bevels of a frame, clockwise from the top one: how far each leans
 * from the cell's own colour to the light (above 0) or into the dark.
 */
const BEVELS = [0.46, 0, -0.55, -0.68, -0.38, 0.24];
const SHINE: Rgb = [255, 236, 214];
const DARK: Rgb = [16, 9, 5];
const css = ([r, g, b]: Rgb, a = 1) => `rgb(${r | 0} ${g | 0} ${b | 0} / ${a})`;
const channel = (v: number) =>
  v <= 10.31 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4;
export const brightness = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function createHive(canvas: HTMLCanvasElement): Hive {
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(canvas).fontFamily;
  let scene: Scene = { width: 0, height: 0, size: 1, cells: [], labels: [] };
  let live: Live[] = [];
  let chosen: string | null = null;
  let frame = 0;
  let still = false;
  let shown = false;
  let waves: { x: number; y: number; start: number }[] = [];
  let play: { start: number; ms: number; onAt(at: number): void } | null = null;

  let lamp: Point | null = null;

  const hexagon = (x: number, y: number, r: number) => {
    const [w, h] = [r / 2, (r * SQ3) / 2];
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - w, y - h);
    ctx.lineTo(x + w, y - h);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x - w, y + h);
    ctx.closePath();
  };
  /** Amber glass, clearer at the top than at its foot, in an alloy frame. */
  const cellAt = (
    x: number,
    y: number,
    r: number,
    tone: Rgb,
    empty: number,
    lit: number,
    full: boolean,
  ) => {
    const rim = Math.max(1.1, r * 0.085);
    const pane = r - rim * 1.15;
    const high = (pane * SQ3) / 2;
    const glass = ctx.createLinearGradient(0, y - high, 0, y + high);
    const thick = 1 - empty;
    glass.addColorStop(0, css(tone, 0.12 + (full ? 0.72 : 0.16) * thick));
    glass.addColorStop(0.5, css(tone, 0.1 + (full ? 0.84 : 0.42) * thick));
    glass.addColorStop(1, css(tone, 0.12 + 0.82 * thick));
    hexagon(x, y, pane);
    ctx.fillStyle = glass;
    ctx.fill();
    if (r > 17) {
      // The sheen, and the finer edge inside the groove.
      ctx.save();
      ctx.clip();
      ctx.fillStyle = css(SHINE, 0.07);
      for (const [from, wide] of [
        [-0.62, 0.42],
        [-0.1, 0.1],
      ]) {
        ctx.beginPath();
        ctx.moveTo(x + (from + 0.46) * pane, y - high);
        ctx.lineTo(x + (from + wide + 0.46) * pane, y - high);
        ctx.lineTo(x + (from + wide - 0.46) * pane, y + high);
        ctx.lineTo(x + (from - 0.46) * pane, y + high);
        ctx.fill();
      }
      ctx.restore();
      hexagon(x, y, pane - rim * 1.1);
      ctx.lineWidth = 1;
      ctx.strokeStyle = css(mixed(tone, SHINE, 0.3), 0.42);
      ctx.stroke();
    }
    // The frame: each side its own bevel, mitred at the corners.
    const inner = r - rim;
    const ring = (k: number, reach: number): Point => {
      const at = ((k - 2) * Math.PI) / 3;
      return [x + Math.cos(at) * reach, y + Math.sin(at) * reach];
    };
    for (let k = 0; k < 6; k += 1) {
      const lean = BEVELS[k];
      const metal = mixed(tone, lean > 0 ? SHINE : DARK, Math.abs(lean));
      ctx.fillStyle = css(
        mixed(metal, SHINE, lit * 0.85),
        1 - empty * (1 - lit) * 0.45,
      );
      const [a, b, c, d] = [
        ring(k, r),
        ring(k + 1, r),
        ring(k + 1, inner),
        ring(k, inner),
      ];
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]);
      ctx.fill();
    }
  };
  /** A name in at most three lines inside a cell, or nothing at all. */
  const lines = (name: string, wide: number) => {
    const rows: string[] = [];
    for (const word of name.split(/[\s]+/)) {
      const last = rows.at(-1);
      if (last && ctx.measureText(`${last} ${word}`).width <= wide)
        rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    return rows.length <= 3 &&
      rows.every((r) => ctx.measureText(r).width <= wide)
      ? rows
      : [];
  };

  const draw = (now: number) => {
    frame = 0;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, scene.width, scene.height);
    let busy = false;
    let at = 1;
    if (play) {
      at = Math.min(1, (now - play.start) / play.ms);
      play.onAt(at);
      if (at >= 1) play = null;
      else busy = true;
    }
    waves = waves.filter(({ start }) => now - start < WAVE);
    if (waves.length) busy = true;

    let picked: Live | undefined;
    const light = lamp ?? [scene.width * 0.3, scene.height * 0.12];
    for (const cell of live) {
      const t = still ? 1 : Math.min(1, Math.max(0, (now - cell.start) / MOVE));
      if (t < 1) busy = true;
      const k = ease(t);
      const mix = (a: number, b: number) => a + (b - a) * k;
      const goal: Rgb = cell.dim ? EMPTY : cell.color;
      const x = mix(cell.from.x, cell.x);
      const y = mix(cell.from.y, cell.y);
      cell.size = mix(cell.from.size, scene.size);
      cell.scale = mix(cell.from.scale, cell.leaving ? 0 : 1);
      cell.tone = [0, 1, 2].map((i) =>
        mix(cell.from.tone[i], goal[i]),
      ) as Live["tone"];
      let scale = cell.scale;
      let tone: Rgb = cell.tone;
      if (play || at < 1) {
        // Each lands with a flash, on the day it came out.
        const since = (at - cell.at) * (play?.ms ?? 1);
        if (since < 0) continue;
        const land = Math.min(1, since / 260);
        scale *= 1.7 - 0.7 * ease(land);
        tone = tone.map((v, i) => LIT[i] + (v - LIT[i]) * land) as Live["tone"];
      }
      for (const wave of waves) {
        const age = (now - wave.start) / WAVE;
        const front = age * Math.hypot(scene.width, scene.height) * 0.8;
        const off = (Math.hypot(x - wave.x, y - wave.y) - front) / 34;
        scale *= 1 + 0.42 * Math.exp(-off * off) * (1 - age);
      }
      if (scale <= 0.01) continue;
      const r = Math.max(0.5, (cell.size - 0.9) * scale);
      if (cell.key === chosen && !cell.leaving) {
        picked = cell;
        tone = LIT;
      }
      const off = Math.hypot(x - light[0], y - light[1]) / REACH;
      cellAt(
        x,
        y,
        r,
        tone,
        cell.dim ? k : 0,
        Math.exp(-off * off),
        cell === picked,
      );
      if (cell.size > 27 && t === 1 && !cell.leaving) {
        ctx.font = `500 12px ${font}`;
        const rows = lines(cell.name, r * 1.5);
        // Cream while it reads on the glass, ink from there on.
        ctx.fillStyle =
          cell !== picked &&
          0.98 / (brightness(mixed([0, 0, 0], tone, 0.6)) + 0.05) >= 4.5
            ? "#faf7f4"
            : "#140700";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        rows.forEach((row, i) =>
          ctx.fillText(row, x, y + (i - (rows.length - 1) / 2) * 13.5 + 0.5),
        );
      }
    }
    if (picked) {
      // The cursor stands around the cell, clear of its neighbours.
      const r = Math.max(picked.size * 1.45, 9);
      hexagon(picked.x, picked.y, r);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffe0c4";
      ctx.stroke();
    }
    if (!play) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const { x, y, text, count } of scene.labels) {
        ctx.font = `600 16px ${font}`;
        ctx.fillStyle = "#faf7f4";
        ctx.fillText(String(count), x, y);
        ctx.font = `400 12px ${font}`;
        ctx.fillStyle = "#a8a09a";
        ctx.fillText(text, x, y + 16);
      }
    }
    if (live.some((c) => c.leaving && c.scale < 0.02))
      live = live.filter((c) => !(c.leaving && c.scale < 0.02));
    if (busy && !still) ask();
  };
  const ask = () => {
    frame ||= requestAnimationFrame(draw);
  };

  return {
    set(next, reduced) {
      const now = performance.now();
      still = reduced;
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      const [w, h] = [next.width * ratio, next.height * ratio].map(Math.round);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const old = new Map(live.map((cell) => [cell.key, cell]));
      const middle = [next.width / 2, next.height / 2];
      const t = (cell: Live) =>
        still ? 1 : ease(Math.min(1, Math.max(0, (now - cell.start) / MOVE)));
      const placed = next.cells.map((cell, i): Live => {
        const was = old.get(cell.key);
        old.delete(cell.key);
        const start = shown ? now + Math.min(260, i * 0.9) : now - MOVE;
        const from = was
          ? {
              x: was.from.x + (was.x - was.from.x) * t(was),
              y: was.from.y + (was.y - was.from.y) * t(was),
              scale: was.scale,
              tone: was.tone,
              size: was.size,
            }
          : {
              // A new one comes in from outside the hive.
              x: cell.x + (cell.x - middle[0]) * 0.7,
              y: cell.y + (cell.y - middle[1]) * 0.7,
              scale: 0,
              tone: LIT,
              size: next.size,
            };
        return {
          ...cell,
          from,
          start,
          scale: from.scale,
          tone: [...from.tone],
          size: from.size,
          leaving: false,
        };
      });
      const gone = still
        ? []
        : [...old.values()].map((cell) => ({
            ...cell,
            from: {
              x: cell.from.x + (cell.x - cell.from.x) * t(cell),
              y: cell.from.y + (cell.y - cell.from.y) * t(cell),
              scale: cell.scale,
              tone: cell.tone,
              size: cell.size,
            },
            start: now,
            leaving: true,
          }));
      scene = next;
      live = [...gone, ...placed];
      shown = true;
      ask();
    },
    choose(key) {
      chosen = key;
      ask();
    },
    replay(ms, onAt) {
      play = { start: performance.now(), ms, onAt };
      ask();
    },
    light(at) {
      lamp = at;
      ask();
    },
    ripple(x, y) {
      if (still) return;
      waves = [...waves.slice(-2), { x, y, start: performance.now() }];
      ask();
    },
    hit(x, y) {
      let [best, near] = [
        null as string | null,
        Math.max(scene.size * 1.3, 12),
      ];
      for (const cell of scene.cells) {
        const far = Math.hypot(cell.x - x, cell.y - y);
        if (far < near) [best, near] = [cell.key, far];
      }
      return best;
    },
    destroy() {
      cancelAnimationFrame(frame);
      play = null;
      live = [];
    },
  };
}
