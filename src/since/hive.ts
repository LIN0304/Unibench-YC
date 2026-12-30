/*
 * The hive: one raised cell for each model that came out. Many of them stand
 * as a dial, one ring for each year around ChatGPT, January at the top and
 * on clockwise; a few stand close together, the first in the middle. This
 * file places the cells and draws them; what a cell stands for is
 * EveryRelease.tsx's business.
 *
 * A length is in cell radii until `arrange` turns it into pixels.
 */
import {
  CREAM,
  css,
  lockFrame,
  mixed,
  outline,
  prism,
  setting,
} from "../lib/crystal";
import type { Rgb } from "../lib/crystal";
import { ringAt, spiral } from "../lib/spiral";
import type { Point } from "../lib/spiral";

/** Looked down on from a little in front: a cell is lower than it is wide. */
export const TILT = 0.92;
const ROW = Math.sqrt(3) * TILT;
/** How far a cell stands up, for its radius. */
const DEEP = 0.62;
/** Clear of the edge, so the frame around an outer cell is whole, in pixels. */
const EDGE = 14;
/** A company's mark, name and count under its own hive, in pixels. */
const LABEL = 66;
const BETWEEN = 14;
/** A cell never grows past this, however few there are. */
export const BIGGEST = 44;
/** From here on a hive is a dial of years. */
export const DIAL = 90;
/** Half the gap for a year's name in its ring: clear of a frame beside it. */
const NAME_W = 25;

export interface Group {
  label: string;
  count: number;
  /** A ring for each: how many stand in it, and its name. */
  years?: readonly { text: string; count: number }[];
}
interface Shape {
  places: Point[];
  w: number;
  h: number;
  /** From the middle of its box to the middle of the first cell. */
  mid: Point;
  names: { text: string; y: number }[];
}
const tilted = ([x, y]: Point): Point => [x, y * TILT];
/** How far round the dial a place is, from the top, 0 to 1. */
export const roundOf = (x: number, y: number) => {
  const turn = Math.atan2(x, -y) / (Math.PI * 2);
  return turn < -1e-6 ? turn + 1 : Math.max(0, turn);
};
/**
 * A ring for each year, one row apart. Its cells run clockwise; the rows on
 * its outside are full, so the ring has a clean edge, and its name stands in
 * a gap at the top.
 */
function dialOf(years: NonNullable<Group["years"]>, size: number): Shape {
  const places: Point[] = [];
  const names: Shape["names"] = [];
  let row = 0;
  for (const { text, count } of years) {
    if (!count) continue;
    if (row === 0) {
      // The first year grows from the middle.
      const first: Point[] = [];
      while (first.length < count) first.push(...ringAt(row++));
      places.push(...first.slice(0, count).map(tilted));
      row += 1;
      continue;
    }
    const from = row;
    let rows: Point[][] = [];
    do {
      row += 1;
      rows = Array.from({ length: row - from }, (_, i) =>
        ringAt(from + i)
          .map(tilted)
          .filter(
            ([x, y]) =>
              y > 0 || Math.abs(x) * size > NAME_W + size * 0.8 || !text,
          ),
      );
    } while (rows.flat().length < count);
    // What is too much goes from the inside, a whole row where it can.
    while (rows.slice(1).flat().length >= count) rows.shift();
    rows[0] = rows[0].slice(0, count - rows.slice(1).flat().length);
    places.push(
      ...rows
        .flat()
        .sort(
          (a, b) =>
            roundOf(...a) - roundOf(...b) ||
            Math.hypot(...a) - Math.hypot(...b),
        ),
    );
    names.push({ text, y: (0.5 + rows.length / 2 - row) * ROW });
    row += 1;
  }
  const last = Math.max(0, row - 2);
  const [w, h] = [last * 3 + 2, (last * 2 + 1) * ROW];
  return { places, w, h, mid: [0, 0], names };
}
/**
 * Every cell stands on one lattice: nothing is pushed off its place. A hive
 * that has the box to itself keeps its first cell in the very middle.
 */
function shapeOf(count: number, alone: boolean): Shape {
  const places = spiral(count).map(tilted);
  const [xs, ys] = [places.map(([x]) => x), places.map(([, y]) => y)];
  let [x1, x2] = [Math.min(...xs) - 1, Math.max(...xs) + 1];
  let [y1, y2] = [Math.min(...ys) - ROW / 2, Math.max(...ys) + ROW / 2];
  if (alone) {
    x1 = -(x2 = Math.max(x2, -x1));
    y1 = -(y2 = Math.max(y2, -y1));
  }
  return {
    places,
    w: x2 - x1,
    h: y2 - y1,
    mid: [(x1 + x2) / 2, (y1 + y2) / 2],
    names: [],
  };
}

export interface Arrangement {
  /** Pixels from the middle of a cell to its corner. */
  size: number;
  height: number;
  /** One list of places for each group, in its order. */
  cells: Point[][];
  labels: { x: number; y: number; text: string; count: number }[];
  /** Where a year's name stands on the dial. */
  names: { x: number; y: number; text: string }[];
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
  const apart = groups.length > 1;
  const fixed = groups.map(({ count, years }) =>
    years ? null : shapeOf(count, !apart),
  );
  const shapesAt = (size: number) =>
    groups.map(({ years }, i) => fixed[i] ?? dialOf(years!, size));
  const label = apart ? LABEL : 0;
  const inside = width - EDGE * 2;
  const room = groups.map(({ label: text }) =>
    apart ? Math.min(inside, text.length * 7.4 + 14) : 0,
  );
  const shelve = (size: number) => {
    const shapes = shapesAt(size);
    const rows: { at: number[]; w: number; h: number }[] = [];
    for (let i = 0; i < shapes.length; i += 1) {
      const w = Math.max(shapes[i].w * size, room[i]);
      const h = shapes[i].h * size;
      const row = rows.at(-1);
      if (row && row.w + BETWEEN + w <= inside) {
        row.at.push(i);
        row.w += BETWEEN + w;
        row.h = Math.max(row.h, h);
      } else rows.push({ at: [i], w, h });
    }
    const height = rows.reduce(
      (sum, row) => sum + row.h + size * DEEP + label + (apart ? BETWEEN : 0),
      EDGE * 2,
    );
    return { shapes, rows, height };
  };
  const fits = (size: number) => {
    const { shapes, height } = shelve(size);
    return height <= most && shapes.every((s) => s.w * size <= inside);
  };
  let [low, high] = [2, BIGGEST];
  if (fits(high)) low = high;
  else
    for (let i = 0; i < 24; i += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
  const size = low;
  const { shapes, rows, height } = shelve(size);
  const cells: Point[][] = groups.map(() => []);
  const labels: Arrangement["labels"] = [];
  const names: Arrangement["names"] = [];
  let top = EDGE;
  for (const row of rows) {
    let left = (width - row.w) / 2;
    for (const i of row.at) {
      const shape = shapes[i];
      const w = Math.max(shape.w * size, room[i]);
      // Each stands on its row's floor, so the names line up.
      const cx = left + w / 2 - shape.mid[0] * size;
      const cy = apart
        ? top + row.h - (shape.h / 2) * size - shape.mid[1] * size
        : height / 2;
      cells[i] = shape.places.map(([x, y]) => [cx + x * size, cy + y * size]);
      names.push(
        ...shape.names.map(({ text, y }) => ({
          text,
          x: cx,
          y: cy + y * size,
        })),
      );
      if (apart)
        labels.push({
          x: left + w / 2,
          y: top + row.h + size * DEEP + 8,
          text: groups[i].label,
          count: groups[i].count,
        });
      left += w + BETWEEN;
    }
    top += row.h + size * DEEP + label + (apart ? BETWEEN : 0);
  }
  return { size, height, cells, labels, names };
}

/**
 * The places of a hive's own lattice, taken or not: the ground and the cells
 * can never be out of step.
 */
export function paperOf(
  [x, y]: Point,
  size: number,
  width: number,
  height: number,
): { x: number; y: number; far: number }[] {
  const reach = Math.hypot(width, height) / 2;
  const rings = Math.ceil(reach / (size * 1.5)) + 1;
  return spiral(1 + 3 * rings * (rings + 1))
    .map(tilted)
    .map(([u, v]) => ({
      x: x + u * size,
      y: y + v * size,
      far: Math.hypot(u, v) * size,
    }))
    .filter(
      (at) =>
        at.x > -size &&
        at.x < width + size &&
        at.y > -size &&
        at.y < height + size,
    );
}

/** How far a chosen cell rises, and its frame's reach, in pixels. */
export const riseOf = (size: number) => Math.min(size * 1.5, 16);
export const frameOf = (size: number) => Math.max(size * 1.62, 21);

/* ---- Drawing ------------------------------------------------------------- */
export type { Rgb };
export interface Cell {
  key: string;
  name: string;
  x: number;
  y: number;
  /** The cell's own colour. */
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
  /** The lattice behind one hive; none where there are several. */
  paper: ReturnType<typeof paperOf>;
  /** The names in the dial's rings; none where it is no dial. */
  names: Arrangement["names"];
}
export interface Hive {
  set(scene: Scene, reduced: boolean): void;
  choose(key: string | null): void;
  /** Grows it again from the first cell; `onAt` hears how far, 0 to 1. */
  replay(ms: number, onAt: (at: number) => void): void;
  /** Whether it is on the screen: only then does light run over it. */
  awake(on: boolean): void;
  /** Where the lamp stands, in pixels; null puts it back. */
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

const LIT: Rgb = [250, 247, 244];
/** What an amber cell turns in the light, and what it burns with once chosen. */
const FLAME: Rgb = [255, 226, 164];
const CHOSEN: Rgb = [255, 122, 16];
const isWarm = ([r, g, b]: Rgb) => r > g * 1.2 && g > b;
const MOVE = 620;
const WAVE = 900;
/** From this size on a cell has its name on it. */
const NAMED = 27;
/** The lamp of the reader: how far it reaches, in pixels. */
const REACH = 90;
/** At rest the light still walks: a frame as often as this, in ms. */
const IDLE = 1000 / 24;
/** Light goes over the hive this often, and takes this long. */
const [EVERY, RUN] = [6800, 2600];
/** How long the frame takes to close around a chosen cell. */
const LOCK = 420;
const ease = (t: number) => 1 - (1 - t) ** 3;
const channel = (v: number) =>
  v <= 10.31 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4;
export const brightness = ([r, g, b]: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function createHive(canvas: HTMLCanvasElement): Hive {
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(canvas).fontFamily;
  let scene: Scene = {
    width: 0,
    height: 0,
    size: 1,
    cells: [],
    paper: [],
    names: [],
  };
  let live: Live[] = [];
  let chosen: string | null = null;
  let frame = 0;
  let rest = 0;
  let still = false;
  let awake = false;
  let shown = false;
  let waves: { x: number; y: number; start: number }[] = [];
  let play: { start: number; ms: number; onAt(at: number): void } | null = null;

  let lamp: Point | null = null;
  /** When the frame began to close, and the cell it closes on. */
  let lock = -1e9;

  /**
   * A cell of each tone is drawn once and then only copied: a hive draws
   * hundreds of them a frame. A little over a pixel stands free around it.
   */
  const stamps = new Map<string, HTMLCanvasElement>();
  const stampOf = (tone: Rgb | null) => {
    const near = tone?.map((v) => Math.min(255, Math.round(v / 6) * 6));
    const key = near ? near.join() : "none";
    let own = stamps.get(key);
    if (own) return own;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const r = scene.size * 0.95;
    own = document.createElement("canvas");
    own.width = Math.ceil((r * 2 + 3) * ratio);
    own.height = Math.ceil((r * ROW + scene.size * DEEP + 3) * ratio);
    const ink = own.getContext("2d")!;
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [x, y] = [r + 1.5, (r * ROW) / 2 + 1.5];
    if (near)
      prism(ink, x, y, r, scene.size * DEEP, near as unknown as Rgb, {
        tilt: TILT,
        words: scene.size > NAMED ? 0.8 : 0,
      });
    else setting(ink, x, y, r, 1, true, TILT);
    if (stamps.size > 500) stamps.clear();
    stamps.set(key, own);
    return own;
  };
  const stamp = (tone: Rgb | null, x: number, y: number, scale: number) => {
    const image = stampOf(tone);
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const r = scene.size * 0.95;
    // On whole pixels where it stands, so its edges stay sharp.
    const snap = (v: number) =>
      scale === 1 ? Math.round(v * ratio) / ratio : v;
    ctx.drawImage(
      image,
      snap(x - (r + 1.5) * scale),
      snap(y - ((r * ROW) / 2 + 1.5) * scale),
      (image.width / ratio) * scale,
      (image.height / ratio) * scale,
    );
  };

  /** The lattice, fainter the further out, drawn once for each scene. */
  const ground = document.createElement("canvas");
  const layPaper = (ratio: number) => {
    ground.width = canvas.width;
    ground.height = canvas.height;
    if (!scene.paper.length) return;
    const ink = ground.getContext("2d")!;
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.lineWidth = 1;
    const reach = Math.hypot(scene.width, scene.height) / 2;
    const STEPS = 6;
    const by = Array.from({ length: STEPS }, () => new Path2D());
    for (const { x, y, far } of scene.paper)
      outline(
        by[Math.min(STEPS - 1, Math.floor((far / reach) * STEPS))],
        x,
        y,
        scene.size * 0.94,
        true,
        TILT,
      );
    by.forEach((path, i) => {
      ink.strokeStyle = css(CREAM, 0.2 * (1 - i / STEPS) ** 1.2);
      ink.stroke(path);
    });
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

  const write = (name: string, x: number, y: number, tone: Rgb) => {
    ctx.font = `500 12px ${font}`;
    const rows = lines(name, scene.size * 1.5);
    // Cream while it reads on the glass, ink from there on.
    ctx.fillStyle =
      0.98 / (brightness(mixed(tone, CREAM, 0.12)) + 0.05) >= 4.5
        ? "#faf7f4"
        : "#140700";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    rows.forEach((row, i) =>
      ctx.fillText(row, x, y + (i - (rows.length - 1) / 2) * 13.5 + 0.5),
    );
  };

  /**
   * The chosen cell: it rises out of the hive, and a frame of six corners
   * turns in and closes around it; a line runs on to its name.
   */
  const lockOn = (cell: Live, shut: number, now: number) => {
    const { x } = cell;
    const rise = riseOf(scene.size) * shut;
    const y = cell.y - rise;
    const r = scene.size * 0.95;
    // What is inside the frame steps back.
    ctx.beginPath();
    outline(ctx, x, y + rise / 2, frameOf(scene.size), true, TILT);
    ctx.fillStyle = `rgba(5,4,3,${0.62 * shut})`;
    ctx.fill();
    const tone = isWarm(cell.tone) ? mixed(cell.tone, CHOSEN, shut) : cell.tone;
    prism(ctx, x, y, r, scene.size * DEEP + rise, tone, {
      tilt: TILT,
      words: scene.size > NAMED ? 0.8 : 0,
    });
    // Its face burns through to a bright middle.
    ctx.beginPath();
    outline(ctx, x, y, r * (scene.size > NAMED ? 0.86 : 0.7), true, TILT);
    ctx.fillStyle = css([255, 240, 210], 0.92 * shut);
    ctx.fill();
    if (scene.size > NAMED) write(cell.name, x, y, [255, 240, 210]);
    // One corner after the other catches the light, round and round.
    lockFrame(ctx, x, y + rise / 2, frameOf(scene.size), {
      ...{ shut, tilt: TILT },
      hot: still ? -1 : Math.floor(now / 170) % 6,
    });
  };

  const draw = (now: number) => {
    frame = 0;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, scene.width, scene.height);
    if (scene.paper.length)
      ctx.drawImage(ground, 0, 0, scene.width, scene.height);
    let busy = false;
    let at = 1;
    if (play) {
      at = Math.min(1, Math.max(0, (now - play.start) / play.ms));
      play.onAt(at);
      if (at >= 1) play = null;
      else busy = true;
    }
    waves = waves.filter(({ start }) => now - start < WAVE);
    if (waves.length) busy = true;

    let picked: Live | undefined;
    // On a dial the light goes round it like a hand; elsewhere it is a band
    // from corner to corner. Between two runs it is away.
    const wide = scene.width + scene.height;
    const run = still ? 2 : (now % EVERY) / RUN;
    const round = scene.names.length > 0;
    const [mx, my] = [scene.width / 2, scene.height / 2];
    if (round && run < 1 && !play) {
      const turn = run * Math.PI * 2;
      const [dx, dy] = [Math.sin(turn), -Math.cos(turn) * TILT];
      const far = Math.min(mx, my) * 1.04;
      ctx.beginPath();
      ctx.moveTo(mx + dx * scene.size * 1.4, my + dy * scene.size * 1.4);
      ctx.lineTo(mx + dx * far, my + dy * far);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = css(CREAM, 0.5 * Math.sin(run * Math.PI) ** 0.4);
      ctx.stroke();
    }
    const lifted = (x: number, y: number) => {
      if (run > 1.2) return 0;
      if (!round) {
        const off = Math.abs((x + y) / wide - (run * 1.3 - 0.15)) / 0.045;
        return off < 1 ? 0.75 : 0;
      }
      const behind = run - roundOf(x - mx, (y - my) / TILT);
      return behind < 0 || behind > 0.09 ? 0 : (1 - behind / 0.09) * 0.7;
    };
    for (const cell of live) {
      const t = still ? 1 : Math.min(1, Math.max(0, (now - cell.start) / MOVE));
      if (t < 1) busy = true;
      const k = ease(t);
      const mix = (a: number, b: number) => a + (b - a) * k;
      const x = mix(cell.from.x, cell.x);
      const y = mix(cell.from.y, cell.y);
      cell.size = mix(cell.from.size, scene.size);
      cell.scale = mix(cell.from.scale, cell.leaving ? 0 : 1);
      cell.tone = [0, 1, 2].map((i) =>
        mix(cell.from.tone[i], cell.color[i]),
      ) as Live["tone"];
      let up = 0;
      let flash = 0;
      let scale = (cell.scale * cell.size) / scene.size;
      if (play || at < 1) {
        // Each comes down on its place, bright, on the day it came out.
        const since = (at - cell.at) * (play?.ms ?? 1);
        if (since < 0) continue;
        const land = Math.min(1, since / 320);
        up = (1 - ease(land)) * 46;
        flash = 1 - land;
      }
      for (const wave of waves) {
        const age = (now - wave.start) / WAVE;
        const front = age * Math.hypot(scene.width, scene.height) * 0.8;
        const off = (Math.hypot(x - wave.x, y - wave.y) - front) / 30;
        const high = Math.exp(-off * off) * (1 - age);
        up += high * 15;
        flash = Math.max(flash, high * 0.7);
      }
      if (scale <= 0.01) continue;
      if (cell.key === chosen && !cell.leaving) {
        picked = cell;
        continue;
      }
      if (cell.dim && k > 0.5 && !play) {
        stamp(null, x, y, scale);
        continue;
      }
      const held = lamp ? Math.hypot(x - lamp[0], y - lamp[1]) / REACH : 9;
      const light = Math.max(flash, lifted(x, y), Math.min(0.4, 1.2 - held));
      // A raised cell stands on others like it, down to its own place.
      const step = scene.size * DEEP * 0.9 * scale;
      if (up > 0.5 && !play)
        for (let low = 0; low < up; low += step)
          stamp(cell.tone, x, y - low, scale);
      stamp(cell.tone, x, y - up, scale);
      if (light > 0.04) {
        ctx.beginPath();
        outline(ctx, x, y - up, scene.size * 0.95 * scale, true, TILT);
        ctx.fillStyle = css(isWarm(cell.tone) ? FLAME : CREAM, light * 0.8);
        ctx.fill();
      }
      if (cell.size > NAMED && t === 1 && !cell.leaving)
        write(cell.name, x, y - up, cell.tone);
    }
    if (round) {
      ctx.font = `600 13px ${font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#faf7f4";
      for (const { text, x, y } of scene.names) ctx.fillText(text, x, y + 0.5);
    }
    if (picked && !play) {
      const shut = still ? 1 : Math.min(1, Math.max(0, (now - lock) / LOCK));
      if (shut < 1) busy = true;
      lockOn(picked, ease(shut), now);
    } else if (picked) stamp(picked.tone, picked.x, picked.y, 1);
    if (live.some((c) => c.leaving && c.scale < 0.02))
      live = live.filter((c) => !(c.leaving && c.scale < 0.02));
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
      if (next.size !== scene.size) stamps.clear();
      scene = next;
      layPaper(ratio);
      // From the back to the front: a raised cell covers what is behind it.
      live = [...gone, ...placed].sort((a, b) => a.y - b.y);
      shown = true;
      ask();
    },
    choose(key) {
      if (key !== chosen) lock = performance.now();
      chosen = key;
      ask();
    },
    replay(ms, onAt) {
      play = { start: performance.now(), ms, onAt };
      ask();
    },
    awake(on) {
      awake = on;
      if (on) ask();
      else clearTimeout(rest);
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
      clearTimeout(rest);
      awake = false;
      play = null;
      live = [];
    },
  };
}
