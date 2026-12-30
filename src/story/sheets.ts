/*
 * A figure as the painters see it: its marks and its own cells on one sheet
 * of the Pulse film, its rules under them, its signs and words over them.
 * Every record keeps its number from step to step, so its cell flies there.
 */
import { lockFrame } from "../lib/crystal";
import { GROUND } from "../lib/inks";
import { FLY } from "../pulse/player";
import type { Scene } from "../pulse/player";
import { MARKS, STRIDE, Sheet, rgbOf, span } from "../pulse/sheet";
import type { Mark, Rgb } from "../pulse/sheet";
import type { Extra, Figure } from "./figures";
import type { Cell } from "./types";

/** A rule: there to be followed, not looked at. */
const RULE = "#2b2520";
/** Dark alloy: a cell before it has turned over to its colour. */
const ALLOY: Rgb = [104, 90, 79];
/** What a pointed-at name does not speak for steps back this far. */
const BACK = 0.2;
/** A picture's own cells are a shade darker than the record they measure. */
const SHADE = 0.72;
/** The clock starts here, in ms from the start of the move. */
const FROM = 430;

/** A tick, or a crack from top to foot: the verdict on a cell. */
function sign(
  ink: CanvasRenderingContext2D,
  kind: NonNullable<Cell["sign"]>,
  x: number,
  y: number,
  side: number,
) {
  ink.strokeStyle = GROUND;
  ink.lineWidth = side * 0.13;
  ink.beginPath();
  const line =
    kind === "checked"
      ? [
          [-0.25, 0.01],
          [-0.06, 0.2],
          [0.27, -0.2],
        ]
      : [
          [0.06, -0.55],
          [-0.1, -0.22],
          [0.12, 0],
          [-0.12, 0.26],
          [0, 0.55],
        ];
  for (const [u, v] of line) ink.lineTo(x + side * u, y + side * v);
  ink.stroke();
}

/** A scene that knows whose every mark is. */
export interface Told extends Scene {
  /** The record a mark stands for, or belongs to. */
  whose: (mark: number) => number | undefined;
}

export function sceneOf(
  figure: Figure,
  cells: readonly Cell[],
  {
    h,
    lit,
    first,
  }: {
    h: number;
    /** The marks a pointed-at name speaks for. */
    lit: ReadonlySet<number> | null;
    /** Nothing stood here before: the cells turn over to their colours. */
    first: boolean;
  },
): Told {
  const { spots, inks, levels, square, extra = [], next, mark } = figure;
  const n = cells.length;
  const color = (index: number) =>
    inks?.get(index) ?? cells[index]?.color ?? RULE;
  const seen = (index?: number) =>
    lit && !(index !== undefined && lit.has(index)) ? BACK : 1;
  const bottom = Math.max(1, h);
  // The picture's own cells are marks to spare, then records that are not on
  // stage: they come over from where the last picture had them.
  const shown = (i: number) => spots[i * 4 + 2] > 0 && spots[i * 4 + 3] > 0;
  const free: number[] = [];
  if (extra.length || next)
    for (let k = 0; k < MARKS; k += 1) {
      const i = (n + k) % MARKS;
      if (i >= n || !shown(i)) free.push(i);
    }
  const lent = new Map(
    (next ?? extra).slice(0, free.length).map(({ of }, k) => [free[k], of]),
  );
  const whose = (i: number) =>
    lent.has(i) ? lent.get(i) : i < n ? i : undefined;
  const face = (own: string, hollow?: boolean, lag = 0): Partial<Mark> =>
    hollow
      ? { off: rgbOf(own), hollow: true, when: 9 }
      : first
        ? { off: ALLOY, when: 0.04 + lag * 0.6 }
        : {};
  const sheetOf = (own: readonly Extra[], ordered: boolean) => {
    const sheet = new Sheet();
    sheet.turn = 0.2;
    for (let i = 0; i < Math.min(n, MARKS); i += 1) {
      const [x, y, side, alpha] = spots.subarray(i * 4, i * 4 + 4);
      if (alpha <= 0 || side <= 0) continue;
      const lag = Math.min(1, Math.max(0, y / bottom));
      const level = levels?.get(i);
      sheet.put(i, {
        ...{ x, y, r: side / 2, alpha: alpha * seen(i), square, lag },
        ...{ on: rgbOf(color(i)), ...face(color(i), cells[i].hollow, lag) },
        ...(level !== undefined && { level, cells: 5, when: undefined }),
      });
    }
    own.slice(0, free.length).forEach((cell, k) => {
      const { x, y, side, of, level, same } = cell;
      const lag = ordered
        ? k / own.length
        : Math.min(1, Math.max(0, y / bottom));
      const ink = cell.ink || color(of!);
      const on = rgbOf(ink);
      sheet.put(free[k], {
        ...{ x, y, r: side / 2, lag, square: cell.square },
        alpha: (cell.alpha ?? 1) * seen(of),
        on: (cell.ink || same
          ? on
          : on.map((v) => v * SHADE)) as unknown as Rgb,
        ...face(ink, cell.hollow, lag),
        ...(level !== undefined && { level, cells: 5, when: undefined }),
      });
    });
    return sheet;
  };
  const rules = figure.lines.length > 0 || Boolean(figure.under);
  const signs = cells.some((cell) => cell.sign);
  const seconds = figure.seconds ?? 0.5;
  const { live } = figure;
  const pose = live && spots.slice();
  return {
    h,
    sheet: sheetOf(extra, false),
    ...(next && {
      then: { sheet: sheetOf(next, true), fly: seconds * 1000 },
    }),
    clock: [FROM, Math.max(FLY, FROM + seconds * 1000)],
    ball: figure.ball,
    live:
      live &&
      ((at, data) => {
        live(at, pose!);
        for (let i = 0; i < n; i += 1) {
          const [x, y, side, alpha] = pose!.subarray(i * 4, i * 4 + 4);
          data.set([x, y, side / 2], i * STRIDE);
          data[i * STRIDE + 7] = alpha * seen(i);
        }
      }),
    under: rules
      ? (pen, v, t) => {
          const { g, ratio } = pen;
          const fade = (alpha: number) => {
            g.globalAlpha = alpha * v * pen.seen;
          };
          const crisp = (at: number) => (Math.round(at * ratio) + 0.5) / ratio;
          fade(1);
          g.lineJoin = "round";
          g.strokeStyle = RULE;
          g.lineWidth = 1;
          g.beginPath();
          for (const [x1, y1, x2, y2] of figure.lines) {
            g.moveTo(x1 === x2 ? crisp(x1) : x1, y1 === y2 ? crisp(y1) : y1);
            g.lineTo(x1 === x2 ? crisp(x2) : x2, y1 === y2 ? crisp(y2) : y2);
          }
          g.stroke();
          figure.under?.({ ink: g, t, color, fade });
        }
      : undefined,
    over:
      signs || figure.words || mark !== undefined
        ? (pen, v, _, held) => {
            const come = span(v, 0.5, 1);
            if (come <= 0) return;
            const { g } = pen;
            if (signs)
              cells.forEach(({ sign: verdict }, i) => {
                const [x, y, side, alpha] = spots.subarray(i * 4, i * 4 + 4);
                if (!verdict || side < 9 || alpha <= 0) return;
                g.globalAlpha = come * seen(i);
                sign(g, verdict, x, y, side);
              });
            for (const { x, y, text, size, ink } of figure.words ?? [])
              pen.say(text, x, y + size * 0.36, {
                ...{ size, weight: 640, align: "center", ink, alpha: come },
              });
            if (mark === undefined || held === mark) return;
            const [x, y, side, alpha] = spots.subarray(mark * 4, mark * 4 + 4);
            if (alpha > 0.3 && side > 1)
              lockFrame(g, x, y, Math.max(side * 0.78, 14), {
                ...{ shut: come, hot: -1, up: true },
              });
          }
        : undefined,
    whose,
    tell: (i) => whose(i) !== undefined,
  };
}
