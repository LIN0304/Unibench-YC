/*
 * What the film is drawn with: flat shapes in the company's colours, words
 * whose letters rise from their own line, and solids seen from a corner. All
 * of it is drawn by hand on one canvas, at any size, for any moment.
 */
import { clamp, lerp } from "../../src/front/blocks";

export type Pen = CanvasRenderingContext2D;
export const [ORANGE, BLACK, CREAM] = ["#ff7a1a", "#050403", "#fff6e8"];
/** The brand orange with more light, and with less. */
export const [PEACH, RUST, DEEP] = ["#ffc797", "#bd4f08", "#5a2405"];

/* ---- Movement ---- */
export const part = (t: number, from: number, long: number) =>
  clamp((t - from) / long);
export const out = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
export const inOut = (x: number) =>
  x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2;
/** Lands a little past its place and settles, like a thing with weight. */
export const spring = (s: number, stiff = 10, turn = 13) =>
  s <= 0 ? 0 : 1 - Math.exp(-stiff * s) * Math.cos(turn * s);

/* ---- Colour ---- */
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mixes = new Map<string, string>();
export function mix(a: string, b: string, x: number) {
  if (x <= 0) return a;
  if (x >= 1) return b;
  const share = Math.round(x * 64) / 64;
  const key = `${a}${b}${share}`;
  let ink = mixes.get(key);
  if (!ink) {
    const [p, q] = [rgb(a), rgb(b)];
    ink = `#${p
      .map((v, i) =>
        Math.round(lerp(v, q[i], share))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
    mixes.set(key, ink);
  }
  return ink;
}

/* ---- Shapes ---- */
export type Dot = readonly [number, number];
/** A closed shape; `soft` rounds its corners. */
export function trace(pen: Pen, dots: readonly Dot[], soft = 0) {
  pen.beginPath();
  if (!soft) dots.forEach(([x, y]) => pen.lineTo(x, y));
  else {
    const n = dots.length;
    const half = (i: number): Dot => {
      const [a, b] = [dots[i % n], dots[(i + 1) % n]];
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    };
    pen.moveTo(...half(n - 1));
    for (let i = 0; i < n; i += 1) pen.arcTo(...dots[i], ...half(i), soft);
  }
  pen.closePath();
}
/** The corners of a honeycomb cell, `r` from its middle, point up. */
export const hexagon = (x: number, y: number, r: number, turn = 0): Dot[] =>
  Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 3) * k + Math.PI / 6 + turn;
    return [x + r * Math.cos(a), y + r * Math.sin(a)] as const;
  });
export function hex(
  pen: Pen,
  x: number,
  y: number,
  r: number,
  ink: string,
  turn = 0,
  soft = 0.16,
) {
  if (r <= 0.2) return;
  trace(pen, hexagon(x, y, r, turn), r * soft);
  pen.fillStyle = ink;
  pen.fill();
}
export function plate(
  pen: Pen,
  x: number,
  y: number,
  w: number,
  h: number,
  soft: number,
  ink: string,
) {
  if (w <= 0 || h <= 0) return;
  // Its corners are cut, never round: as deep as half its height, it is a
  // long hexagon.
  const [c, d] = [Math.min(soft, w / 2, h / 2) * 0.58, Math.min(soft, h / 2)];
  pen.beginPath();
  if (!d) pen.rect(x, y, w, h);
  else
    trace(pen, [
      [x + c, y],
      [x + w - c, y],
      [x + w, y + d],
      [x + w, y + h - d],
      [x + w - c, y + h],
      [x + c, y + h],
      [x, y + h - d],
      [x, y + d],
    ]);
  pen.fillStyle = ink;
  pen.fill();
}

/* ---- Words ---- */
export interface Type {
  size: number;
  weight?: number;
  /** Between the letters, in sizes. */
  tight?: number;
}
export function set(pen: Pen, { size, weight = 640, tight = -0.052 }: Type) {
  pen.font = `${weight} ${size}px Inter`;
  pen.letterSpacing = `${tight * size}px`;
  pen.textAlign = "left";
  pen.textBaseline = "alphabetic";
}
const measured = new Map<string, { x: number[]; wide: number }>();
/** Where each letter of a line begins. */
export function letters(pen: Pen, text: string, type: Type) {
  const key = `${text}|${type.size}|${type.weight}|${type.tight}`;
  let line = measured.get(key);
  if (!line) {
    set(pen, type);
    const tight = (type.tight ?? -0.052) * type.size;
    const wide = pen.measureText(text).width - tight;
    const x = [...text].map(
      (letter, i) =>
        pen.measureText(text.slice(0, i + 1)).width -
        pen.measureText(letter).width,
    );
    line = { x, wide };
    measured.set(key, line);
  }
  return line;
}
export interface Line extends Type {
  x: number;
  y: number;
  ink: string;
  align?: "left" | "center" | "right";
  /** When its first letter rises, and when it leaves. */
  at?: number;
  until?: number;
  /** Between one letter and the next. */
  step?: number;
}
/** One line whose letters rise from behind its foot, and leave over its head. */
export function say(pen: Pen, t: number, text: string, line: Line) {
  const { size, x, y, ink, at = -9, until = Infinity, step = 0.016 } = line;
  const { x: places, wide } = letters(pen, text, line);
  if (t < at || t > until + 0.2 + step * text.length) return;
  const left =
    line.align === "center"
      ? x - wide / 2
      : line.align === "right"
        ? x - wide
        : x;
  set(pen, line);
  pen.fillStyle = ink;
  const last = at + step * text.length + 0.7;
  if (t > last && t < until) {
    pen.fillText(text, left, y);
    return;
  }
  pen.save();
  pen.beginPath();
  pen.rect(left - size * 0.2, y - size * 0.98, wide + size * 0.4, size * 1.24);
  pen.clip();
  [...text].forEach((letter, i) => {
    if (letter === " ") return;
    const s = t - at - i * step;
    if (s <= 0) return;
    const up = 1 - spring(s, 13, 9);
    const gone = part(t, until + i * step * 0.5, 0.18) ** 2;
    pen.fillText(letter, left + places[i], y + size * 1.26 * (up - gone));
  });
  pen.restore();
}

/* ---- Solids, from a corner ---- */
/** From where: round and up in degrees; px to a step; where 0,0,0 stands. */
export interface Seat {
  yaw: number;
  pitch: number;
  zoom: number;
  x: number;
  y: number;
}
export function seen(seat: Seat) {
  const [a, b] = [seat.yaw, seat.pitch].map((d) => (d * Math.PI) / 180);
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const { zoom: z } = seat;
  return {
    at: (x: number, y: number, d: number): Dot => [
      seat.x + (x * ca - d * sa) * z,
      seat.y + ((x * sa + d * ca) * sb - y * cb) * z,
    ],
    /** How near the reader a place on the floor is. */
    near: (x: number, d: number) => x * sa + d * ca,
    /** Draws flat on a level `y` as if it were the page. */
    lay(pen: Pen, x: number, y: number, d: number) {
      const [ox, oy] = this.at(x, y, d);
      pen.transform(ca * z, sa * sb * z, -sa * z, ca * sb * z, ox, oy);
    },
    /** Which way a wall faces: how much to the reader, how much to the right. */
    facing(nx: number, nd: number) {
      return { front: nx * sa + nd * ca, right: nx * ca - nd * sa };
    },
  };
}
export type Eye = ReturnType<typeof seen>;
export interface Tones {
  top: string;
  /** The wall that catches the light, and the one that does not. */
  left: string;
  right: string;
}
/** A flat shape of the floor, raised from `low` to `high`. */
export function solid(
  pen: Pen,
  eye: Eye,
  floor: readonly Dot[],
  low: number,
  high: number,
  tones: Tones,
) {
  const n = floor.length;
  pen.lineJoin = "round";
  if (high - low > 1e-3)
    for (let i = 0; i < n; i += 1) {
      const [p, q] = [floor[i], floor[(i + 1) % n]];
      const [nx, nd] = [q[1] - p[1], p[0] - q[0]];
      const long = Math.hypot(nx, nd);
      if (long < 1e-6) continue;
      const { front, right } = eye.facing(nx / long, nd / long);
      if (front <= 0.001) continue;
      trace(pen, [
        eye.at(p[0], low, p[1]),
        eye.at(q[0], low, q[1]),
        eye.at(q[0], high, q[1]),
        eye.at(p[0], high, p[1]),
      ]);
      pen.fillStyle = pen.strokeStyle = mix(
        tones.left,
        tones.right,
        clamp(right * 0.75 + 0.5),
      );
      pen.fill();
      // Closes the hair between two walls.
      pen.lineWidth = 0.7;
      pen.stroke();
    }
  trace(
    pen,
    floor.map(([x, d]) => eye.at(x, high, d)),
  );
  pen.fillStyle = tones.top;
  pen.fill();
}
/** A plate with round corners, as a shape of the floor. */
export function rounded(
  x: number,
  d: number,
  w: number,
  h: number,
  soft: number,
) {
  const dots: Dot[] = [];
  const STEPS = 7;
  [
    [x + w - soft, d + soft, -Math.PI / 2],
    [x + w - soft, d + h - soft, 0],
    [x + soft, d + h - soft, Math.PI / 2],
    [x + soft, d + soft, Math.PI],
  ].forEach(([cx, cd, from]) => {
    for (let k = 0; k <= STEPS; k += 1) {
      const a = from + (Math.PI / 2) * (k / STEPS);
      dots.push([cx + soft * Math.cos(a), cd + soft * Math.sin(a)]);
    }
  });
  return dots;
}
