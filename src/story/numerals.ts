/*
 * A number written with the very things it counts: 1,664 results stand as
 * the digits 1,664, one mark each. The digits are strokes with their corners
 * cut like a honeycomb cell's, filled from a honeycomb of places, so any
 * count finds its room. Pure functions, like the other figures.
 */
import { REPORT_SHADES } from "../lib/inks";
import { blank, put, rest, textWidth } from "./figures";
import { clamp } from "./flight";
import type { Area, Draw, Group } from "./figures";
import type { StoryGo } from "./types";

type Line = readonly (readonly [number, number])[];
/** Every digit as strokes through a box one wide and one high. */
const C = 0.26;
const D = 0.13;
const LOOP: Line = [
  [C, 0],
  [1 - C, 0],
  [1, D],
  [1, 1 - D],
  [1 - C, 1],
  [C, 1],
  [0, 1 - D],
  [0, D],
  [C, 0],
];
const half = (from: number, to: number): Line =>
  LOOP.map(([x, y]) => [
    x,
    from + (to - from) * (y === D ? D * 1.7 : y === 1 - D ? 1 - D * 1.7 : y),
  ]);
const around = (line: Line): Line => line.map(([x, y]) => [1 - x, 1 - y]);
const SIX: readonly Line[] = [
  [
    [1, D],
    [1 - C, 0],
    [C, 0],
    [0, D],
    [0, 0.6],
  ],
  half(0.42, 1),
];
const DIGITS: Record<string, readonly Line[]> = {
  "0": [LOOP],
  "1": [
    [
      [0.08, 0.17],
      [0.55, 0],
      [0.55, 1],
    ],
    [
      [0.08, 1],
      [1, 1],
    ],
  ],
  "2": [
    [
      [0, D],
      [C, 0],
      [1 - C, 0],
      [1, D],
      [1, 0.37],
      [0, 0.85],
      [0, 1],
      [1, 1],
    ],
  ],
  "3": [
    [
      [0, D],
      [C, 0],
      [1 - C, 0],
      [1, D],
      [1, 0.36],
      [1 - C, 0.48],
      [0.36, 0.48],
    ],
    [
      [1 - C, 0.48],
      [1, 0.6],
      [1, 1 - D],
      [1 - C, 1],
      [C, 1],
      [0, 1 - D],
    ],
  ],
  "4": [
    [
      [0, 0],
      [0, 0.62],
      [1, 0.62],
    ],
    [
      [1, 0],
      [1, 1],
    ],
  ],
  "5": [
    [
      [0.97, 0],
      [0.04, 0],
      [0.04, 0.43],
      [1 - C, 0.43],
      [1, 0.55],
      [1, 1 - D],
      [1 - C, 1],
      [C, 1],
      [0, 1 - D],
    ],
  ],
  "6": SIX,
  "7": [
    [
      [0, 0],
      [1, 0],
      [1, 0.12],
      [0.34, 1],
    ],
  ],
  "8": [half(0, 0.48), half(0.48, 1)],
  "9": SIX.map(around),
  ",": [
    [
      [0.66, 0.99],
      [0.24, 1.15],
    ],
  ],
};
/** How wide each takes its box, against a digit's. */
const WIDE: Record<string, number> = { "1": 0.82, ",": 0.32 };
/** A stroke's share of a digit's width, and the air between two digits. */
const STROKE = 0.33;
const AIR = 0.17;
const wideOf = (text: string) =>
  [...text].reduce((all, c) => all + (WIDE[c] ?? 1), 0) +
  (text.length - 1) * AIR;

export interface Written {
  /** Places from left to right, in px from the number's top left corner. */
  seats: { x: number; y: number }[];
  pitch: number;
  w: number;
  h: number;
}
const written = new Map<string, Written>();
/** `n` places that together write `text`, in a room this large. */
export function write(text: string, n: number, w: number, h: number): Written {
  const key = [text, n, Math.round(w), Math.round(h)].join();
  const known = written.get(key);
  if (known) return known;
  // Never wider than high; a narrow room may stretch them.
  const digit = Math.min(w / wideOf(text), h / 1.08);
  const high = Math.min(h, digit * (digit < 100 ? 2.7 : 2));
  const pen = Math.min(digit * STROKE, high * 0.24);
  const lines: Line[] = [];
  let left = 0;
  for (const c of text) {
    const own = digit * (WIDE[c] ?? 1);
    for (const line of DIGITS[c] ?? [])
      lines.push(
        line.map(([x, y]) => [
          left + pen / 2 + x * (own - pen),
          pen / 2 + y * (high - pen),
        ]),
      );
    left += own + digit * AIR;
  }
  /** The places of a honeycomb this fine that lie under a stroke. */
  const inside = (pitch: number) => {
    const row = (pitch * Math.sqrt(3)) / 2;
    const across = Math.ceil(left / pitch) + 1;
    const down = Math.ceil((high * 1.2) / row) + 1;
    const far = new Float32Array(across * down).fill(Infinity);
    const reach = pen / 2 - pitch * 0.16;
    for (const line of lines)
      for (let i = 1; i < line.length; i += 1) {
        const [[x1, y1], [x2, y2]] = [line[i - 1], line[i]];
        const [dx, dy] = [x2 - x1, y2 - y1];
        const long = dx * dx + dy * dy || 1;
        // Only the places round this stroke: the others are too far anyway.
        const from = Math.max(0, Math.ceil((Math.min(y1, y2) - reach) / row));
        const to = Math.min(down - 1, (Math.max(y1, y2) + reach) / row);
        for (let r = from; r <= to; r += 1) {
          const shift = r % 2 ? 0.5 : 0;
          const first = (Math.min(x1, x2) - reach) / pitch - shift;
          const last = (Math.max(x1, x2) + reach) / pitch - shift;
          for (let c = Math.max(0, Math.ceil(first)); c <= last; c += 1) {
            if (c >= across) break;
            const [x, y] = [(c + shift) * pitch, r * row];
            const t = clamp(((x - x1) * dx + (y - y1) * dy) / long);
            const away = Math.hypot(x - x1 - dx * t, y - y1 - dy * t);
            const k = r * across + c;
            if (away < far[k]) far[k] = away;
          }
        }
      }
    const found: { x: number; y: number; far: number }[] = [];
    far.forEach((away, k) => {
      if (away > reach) return;
      const r = Math.floor(k / across);
      const x = ((k % across) + (r % 2 ? 0.5 : 0)) * pitch;
      found.push({ x, y: r * row, far: away });
    });
    return found;
  };
  // The widest honeycomb that still has a place for everyone: about as wide
  // as an even share of the strokes' own ground, or finer until all fit.
  const ground = lines.reduce(
    (all, line) =>
      line.reduce(
        (sum, [x, y], i) =>
          i
            ? sum + pen * Math.hypot(x - line[i - 1][0], y - line[i - 1][1])
            : sum,
        all,
      ),
    0,
  );
  let low = Math.sqrt(ground / Math.max(1, n)) * 0.9;
  let found = inside(low);
  while (found.length < n) found = inside((low *= 0.85));
  let most = low * 1.5;
  for (let i = 0; i < 9; i += 1) {
    const pitch = (low + most) / 2;
    const seats = inside(pitch);
    if (seats.length >= n) [low, found] = [pitch, seats];
    else most = pitch;
  }
  const seats = found
    // Whoever is left over would have stood at a stroke's very edge.
    .sort((a, b) => a.far - b.far)
    .slice(0, n)
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const made = { seats, pitch: low, w: left - digit * AIR, h: high };
  written.set(key, made);
  return made;
}

/**
 * The number itself, over a line of what was left out, if anything was. The
 * marks stand group by group from left to right, a shade for each in turn.
 */
export const numeral =
  (
    text: string,
    groups: readonly Group[],
    {
      without,
      call,
      cells,
    }: {
      /** Marks that belong to the page but are not part of the number. */
      without?: Group;
      /** One mark that says what it is. */
      call?: { index: number; text: string; value?: string; go?: StoryGo };
      cells?: boolean;
    } = {},
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = cells;
    const above = call ? 40 : 0;
    const below = without ? (area.phone ? 74 : 86) : 10;
    const members = groups.flatMap((group) => group.members);
    const { seats, pitch, w, h } = write(
      text,
      members.length,
      area.w,
      area.h - above - below,
    );
    const left = area.x + (area.phone ? (area.w - w) / 2 : 0);
    const top = area.y + above + (area.h - above - below - h) * 0.4;
    const side = pitch * (cells ? 0.86 : 0.84);
    // The mark with a name stands on top, where its line reaches it.
    const group = call && groups.find((g) => g.members.includes(call.index));
    if (call && group) {
      const from = members.indexOf(group.members[0]);
      const own = seats.slice(from, from + group.members.length);
      const best = own.reduce((a, b) => (b.y < a.y ? b : a));
      const [a, b] = [members.indexOf(call.index), from + own.indexOf(best)];
      [members[a], members[b]] = [members[b], members[a]];
    }
    members.forEach((index, i) =>
      put(figure, index, left + seats[i].x, top + seats[i].y, side),
    );
    const shade = new Map<number, string>();
    groups.forEach((group, g) => {
      for (const index of group.members)
        shade.set(index, REPORT_SHADES[g % REPORT_SHADES.length]);
    });
    figure.heat = (index) => shade.get(index);
    // A breath runs through the digits from left to right.
    figure.live = (seconds, out) =>
      members.forEach((index, i) => {
        const { x, y } = seats[i];
        const wave = Math.sin(seconds * 1.7 - (x + y * 0.5) * 0.014);
        out[index * 4 + 2] = side * (0.94 + 0.06 * wave);
      });
    if (without?.members.length) strip(figure, without, area, top + h + 26);
    if (call) lead(figure, call, area, top - 30);
    return rest(figure, area);

    function strip(
      { labels, spots }: ReturnType<typeof blank>,
      { members, label, value, go }: Group,
      area: Area,
      y: number,
    ) {
      let step = 9;
      let across = 1;
      let rows = 1;
      for (; step > 2.5; step -= 0.1) {
        across = Math.floor(w / step);
        rows = Math.ceil(members.length / across);
        if (rows * step <= (area.phone ? 26 : 34)) break;
      }
      members.forEach((index, i) =>
        spots.set(
          [
            left + ((i % across) + 0.5) * step,
            y + (Math.floor(i / across) + 0.5) * step,
            step * 0.72,
            1,
          ],
          index * 4,
        ),
      );
      labels.push({
        x: left,
        y: y + rows * step + 18,
        text: label,
        value,
        go,
        members,
        max: area.w,
      });
    }
  };

/** A name, and a line from it down to its mark. */
function lead(
  figure: ReturnType<typeof blank>,
  {
    index,
    text,
    value,
    go,
  }: { index: number; text: string; value?: string; go?: StoryGo },
  area: Area,
  y: number,
) {
  const [x, foot, side] = figure.spots.subarray(index * 4);
  const wide = textWidth(`${text} ${value ?? ""}`) + 12;
  const label = { y, text, value, go, members: [index] };
  const room = [area.x + area.w - x, x - area.x];
  if (Math.max(...room) < wide) {
    // Too long for either side of its line: it lies across the top of it.
    figure.lines.push([x, y + 12, x, foot - side / 2 - 3]);
    figure.labels.push({ ...label, x: area.x, max: area.w });
  } else {
    const end = room[0] < wide;
    figure.lines.push([x, y - 9, x, foot - side / 2 - 3]);
    figure.labels.push({
      ...label,
      x: end ? x - 10 : x + 10,
      align: end ? "end" : "start",
      max: room[end ? 1 : 0],
    });
  }
  figure.mark = index;
}
