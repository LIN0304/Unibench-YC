/*
 * The one hexagon of the site: amber glass in an alloy edge. The lamp stands
 * up and to the left; the glass goes from light to deep away from it, one
 * reflection is cut hard across its middle, and the edges that face the lamp
 * catch a line. Raised, it is a prism with three walls. No halo.
 *
 * Every picture made of cells takes its cell from here: the hives, the simple
 * pages, the 3D charts, and the WebGL scenes through crystalGlsl.ts, which
 * also holds the numbers both share. To change the look of all of them,
 * change these two files.
 */
import { TO_DARK, TO_LIGHT } from "./crystalGlsl";

export type Rgb = readonly [number, number, number];

/** Where the lamp stands, in radians, y downwards. */
export const LAMP = -2.2;
export const CREAM: Rgb = [255, 242, 224];
/** What an amber face catches of it; one of another colour catches cream. */
const GOLD: Rgb = [255, 214, 148];
const isWarm = ([r, g, b]: Rgb) => r > g && g > b;

/** Embers to a flame: the ramp of everything that grows. */
const HEAT: Rgb[] = [
  [172, 34, 6],
  [214, 56, 6],
  [244, 86, 8],
  [255, 118, 18],
  [255, 156, 44],
  [255, 204, 104],
];
export const mixed = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
export function heat(share: number): Rgb {
  const at = Math.max(0, Math.min(1, share)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(at));
  return mixed(HEAT[i], HEAT[i + 1], at - i);
}
export const shade = (tone: Rgb, k: number): Rgb => [
  tone[0] * k,
  tone[1] * k,
  tone[2] * k,
];
export const css = ([r, g, b]: Rgb, a = 1) =>
  a >= 1
    ? `rgb(${r | 0},${g | 0},${b | 0})`
    : `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** One facet's own tone: `lit` from -1, away from the lamp, to 1. */
export const facet = (tone: Rgb, lit: number): Rgb => {
  const warm = isWarm(tone);
  if (lit > 0) return mixed(tone, warm ? GOLD : CREAM, TO_LIGHT * lit);
  const k = 1 + TO_DARK * lit;
  return warm
    ? [tone[0] * k ** 0.8, tone[1] * k ** 1.5, tone[2] * k ** 1.9]
    : shade(tone, k);
};

/** Corners of a cell 1 from its middle to a corner; side k lies between k and k + 1. */
const ring = (from: number) =>
  Array.from({ length: 7 }, (_, k) => {
    const at = ((k + from) * Math.PI) / 3;
    return [Math.cos(at), Math.sin(at)] as const;
  });
const FLAT = ring(-2);
const POINTY = ring(-1.5);

export interface Cut {
  /** A flat side on top, or a corner. */
  flat?: boolean;
  lamp?: number;
  /** A light that passes over it, 0 to 1. */
  lift?: number;
  /** How far words stand on it, 0 to 1: the reflection makes way for them. */
  words?: number;
  /** Its height for its width: a cell that is looked down on is lower. */
  tilt?: number;
}
/** The outline of a cell, `r` from its middle to a corner. */
export function outline(
  ctx: Pick<Path2D, "moveTo" | "lineTo" | "closePath">,
  x: number,
  y: number,
  r: number,
  flat = true,
  tilt = 1,
) {
  const at = flat ? FLAT : POINTY;
  ctx.moveTo(x + at[0][0] * r, y + at[0][1] * r * tilt);
  for (let k = 1; k < 6; k += 1)
    ctx.lineTo(x + at[k][0] * r, y + at[k][1] * r * tilt);
  ctx.closePath();
}
/** One cell, `r` from its middle to a corner. */
export function crystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  tone: Rgb,
  { flat = true, lamp = LAMP, lift = 0, words = 0, tilt = 1 }: Cut = {},
) {
  const lit = lift > 0 ? mixed(tone, CREAM, Math.min(1, lift) * 0.55) : tone;
  ctx.beginPath();
  outline(ctx, x, y, r, flat, tilt);
  if (r < 2.4) {
    ctx.fillStyle = css(lit);
    ctx.fill();
    return;
  }
  const [dx, dy] = [Math.cos(lamp) * r * 0.9, Math.sin(lamp) * r * 0.9 * tilt];
  const body = ctx.createLinearGradient(x + dx, y + dy, x - dx, y - dy);
  body.addColorStop(0, css(facet(lit, 0.7)));
  body.addColorStop(0.5, css(lit));
  body.addColorStop(1, css(facet(lit, -0.5)));
  ctx.fillStyle = body;
  ctx.fill();
  const at = flat ? FLAT : POINTY;
  const catches = isWarm(tone) ? mixed(GOLD, CREAM, 0.4) : CREAM;
  const glint = mixed(lit, catches, 0.5);
  const edge = css(mixed(lit, catches, 0.62));
  const line = Math.max(0.7, r * 0.09);
  const inner = r - line / 2;
  for (let k = 0; k < 6; k += 1) {
    const [a, b] = [at[k], at[k + 1]];
    const faces = Math.cos(((k + (flat ? -1.5 : -1)) * Math.PI) / 3 - lamp);
    const shine = Math.min(1, Math.max(0, (faces - 0.35) / 0.3));
    if (shine > 0.02 && words < 1) {
      ctx.fillStyle = css(glint, 0.38 * shine * (1 - words));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + a[0] * r, y + a[1] * r * tilt);
      ctx.lineTo(x + b[0] * r, y + b[1] * r * tilt);
      ctx.fill();
    }
    if (faces > -0.2) {
      ctx.globalAlpha = Math.min(1, (faces + 0.2) / 0.3);
      ctx.strokeStyle = edge;
      ctx.lineWidth = line;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x + a[0] * inner, y + a[1] * inner * tilt);
      ctx.lineTo(x + b[0] * inner, y + b[1] * inner * tilt);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}
/** The three walls a raised cell shows below its face, `deep` high. */
const WALLS = [0.3, 0.46, 0.62];
export function prism(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  deep: number,
  tone: Rgb,
  cut: Cut = {},
) {
  const { tilt = 1 } = cut;
  WALLS.forEach((k, i) => {
    // Corners 2 to 5 of the flat ring are its right, its feet and its left.
    const [a, b] = [FLAT[i + 2], FLAT[i + 3]];
    const [ax, ay] = [x + a[0] * r, y + a[1] * r * tilt];
    const [bx, by] = [x + b[0] * r, y + b[1] * r * tilt];
    const wall = ctx.createLinearGradient(0, y, 0, y + r * tilt + deep);
    wall.addColorStop(0, css(facet(tone, (k + 0.12 - 1) / TO_DARK)));
    wall.addColorStop(1, css(facet(tone, (k * 0.6 - 1) / TO_DARK)));
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx, by + deep);
    ctx.lineTo(ax, ay + deep);
    ctx.fill();
  });
  crystal(ctx, x, y, r, tone, cut);
}
/** An empty setting: a place with no cell in it. */
export function setting(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  alpha = 1,
  flat = true,
  tilt = 1,
) {
  const line = Math.max(1, r * 0.08);
  ctx.beginPath();
  outline(ctx, x, y, r - line / 2, flat, tilt);
  ctx.fillStyle = `rgba(255,232,210,${0.035 * alpha})`;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = `rgba(255,214,178,${0.3 * alpha})`;
  ctx.stroke();
}

/**
 * The frame that closes on a chosen cell: six corners, and a stroke out from
 * the middle of each side along the lattice. `shut` goes from 0 to 1 while it
 * turns in; `hot` is the corner that has the light, -1 for none, and `up` a
 * frame for cells that stand on a corner.
 */
export function lockFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  far: number,
  { shut = 1, hot = -1, tilt = 1, up = false } = {},
) {
  const reach = far * (2.4 - 1.4 * shut);
  const turn = ((1 - shut) * Math.PI) / 2 + (up ? Math.PI / 6 : 0);
  const at = (k: number, out = reach) =>
    [
      x + Math.cos((k * Math.PI) / 3 + turn) * out,
      y + Math.sin((k * Math.PI) / 3 + turn) * out * tilt,
    ] as const;
  type Spot = readonly [number, number];
  const toward = ([ax, ay]: Spot, [bx, by]: Spot, k: number) =>
    [ax + (bx - ax) * k, ay + (by - ay) * k] as const;
  ctx.save();
  ctx.lineJoin = "miter";
  ctx.lineCap = "butt";
  ctx.globalAlpha = Math.min(1, shut * 2);
  // First the dark under each line, so that it reads on any colour.
  for (const under of [true, false])
    for (let k = 0; k < 6; k += 1) {
      const corner = at(k);
      ctx.beginPath();
      ctx.moveTo(...toward(corner, at(k - 1), 0.27));
      ctx.lineTo(...corner);
      ctx.lineTo(...toward(corner, at(k + 1), 0.27));
      ctx.lineWidth = under ? 6 : 2.5;
      ctx.strokeStyle = under ? "#050403" : k === hot ? "#ff8a22" : "#fff3e4";
      ctx.stroke();
      const side = toward(corner, at(k + 1), 0.5);
      ctx.beginPath();
      ctx.moveTo(...toward([x, y], side, 1.12));
      ctx.lineTo(...toward([x, y], side, 1.12 + 0.3 * shut));
      ctx.lineWidth = under ? 4.5 : 2;
      ctx.strokeStyle = under ? "#050403" : "#fff3e4";
      ctx.stroke();
    }
  ctx.restore();
}
