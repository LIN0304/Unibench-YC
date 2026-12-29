/*
 * A number written with the very things it counts: 1,664 results stand as
 * the digits 1,664, one point of light each. The digits are thin round
 * strokes filled from a honeycomb of places, so any count finds its room,
 * and a point is smaller the nearer it stands to a stroke's edge, which
 * keeps the curves smooth. Pure functions, like the other figures.
 */
import { MISSING } from "../lib/inks";
import { blank, put, rest, textWidth } from "./figures";
import { clamp } from "./flight";
import type { Area, Draw, Group } from "./figures";
import type { StoryGo } from "./types";

type Line = readonly (readonly [number, number])[];
/** Every digit as strokes through a box one wide and one high. */
const arc = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
): Line => {
  const steps = Math.ceil(Math.abs(to - from) / 15);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const turn = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [x + rx * Math.cos(turn), y + ry * Math.sin(turn)] as const;
  });
};
const around = (line: Line): Line => line.map(([x, y]) => [1 - x, 1 - y]);
const SIX: readonly Line[] = [
  arc(0.5, 0.69, 0.5, 0.31, 0, 360),
  // Down from its tip into the left side of the loop.
  Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const [a, b, c, d] = [
      (1 - t) ** 3,
      3 * (1 - t) ** 2 * t,
      3 * (1 - t) * t * t,
      t ** 3,
    ];
    return [a * 0.76 + b * 0.32, b * 0.2 + c * 0.42 + d * 0.69] as const;
  }),
];
const DIGITS: Record<string, readonly Line[]> = {
  "0": [
    [
      ...arc(0.5, 0.27, 0.5, 0.27, 180, 360),
      ...arc(0.5, 0.73, 0.5, 0.27, 0, 180),
      [0, 0.27],
    ],
  ],
  "1": [
    [
      [0, 0.2],
      [0.8, 0],
      [0.8, 1],
    ],
  ],
  "2": [[...arc(0.5, 0.27, 0.48, 0.27, 180, 385), [0.02, 1], [1, 1]]],
  "3": [
    arc(0.48, 0.245, 0.43, 0.245, 195, 450),
    arc(0.48, 0.745, 0.52, 0.255, 270, 525),
  ],
  "4": [
    [
      [0.74, 0],
      [0, 0.7],
      [1, 0.7],
    ],
    [
      [0.74, 0],
      [0.74, 1],
    ],
  ],
  "5": [
    [
      [0.92, 0],
      [0.14, 0],
      [0.07, 0.46],
      ...arc(0.49, 0.69, 0.51, 0.31, 222, 515),
    ],
  ],
  "6": SIX,
  "7": [
    [
      [0, 0],
      [1, 0],
      [0.34, 1],
    ],
  ],
  "8": [
    arc(0.5, 0.235, 0.42, 0.235, 0, 360),
    arc(0.5, 0.735, 0.5, 0.265, 0, 360),
  ],
  "9": SIX.map(around),
  ",": [
    [
      [0.62, 0.97],
      [0.2, 1.13],
    ],
  ],
};
/** How wide each takes its box, against a digit's. */
const WIDE: Record<string, number> = { "1": 0.62, ",": 0.36 };
/** A stroke's share of a digit's width, thin with many marks. */
const STROKE = [0.2, 0.34];
/** This many marks side by side make a stroke. */
const ACROSS = 2.6;
/** The air between two digits. */
const AIR = 0.24;
const wideOf = (text: string) =>
  [...text].reduce((all, c) => all + (WIDE[c] ?? 1), 0) +
  (text.length - 1) * AIR;
const longOf = (lines: readonly Line[]) =>
  lines.reduce(
    (all, line) =>
      line.reduce(
        (sum, [x, y], i) =>
          i ? sum + Math.hypot(x - line[i - 1][0], y - line[i - 1][1]) : sum,
        all,
      ),
    0,
  );

export interface Written {
  /**
   * Places from left to right, in px from the number's top left corner, and
   * how far each is from the middle of its stroke (0) to its edge (1).
   */
  seats: { x: number; y: number; far: number }[];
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
  const drawn = (pen: number) => {
    let left = 0;
    return [...text].flatMap((c) => {
      const from = left;
      const own = digit * (WIDE[c] ?? 1);
      left += own + digit * AIR;
      return (DIGITS[c] ?? []).map(
        (line): Line =>
          line.map(([x, y]) => [
            from + pen / 2 + x * (own - pen),
            pen / 2 + y * (high - pen),
          ]),
      );
    });
  };
  // Thin when there are marks enough to fill it from side to side.
  const even =
    (ACROSS ** 2 * longOf(drawn(digit * STROKE[0]))) / Math.max(1, n) / digit;
  const pen = digit * Math.min(STROKE[1], Math.max(STROKE[0], even));
  const lines = drawn(pen);
  const wide = digit * wideOf(text);
  /** The places of a honeycomb this fine that lie under a stroke. */
  const inside = (pitch: number) => {
    const row = (pitch * Math.sqrt(3)) / 2;
    const across = Math.ceil(wide / pitch) + 1;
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
      found.push({ x, y: r * row, far: reach > 0 ? away / reach : 0 });
    });
    return found;
  };
  // The widest honeycomb that still has a place for everyone: about as wide
  // as an even share of the strokes' own ground, or finer until all fit.
  const ground = pen * longOf(lines);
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
  const made = { seats, pitch: low, w: wide, h: high };
  written.set(key, made);
  return made;
}

/** The light falls from the upper left: from pale to deep. */
const FALL = Array.from({ length: 9 }, (_, i) => {
  const t = i / 8;
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
  const [r, g, b] = [mix(255, 243), mix(168, 98), mix(104, 18)];
  return `#${((r << 16) | (g << 8) | b).toString(16)}`;
});

/**
 * The number itself, over a line of what was left out, if anything was. The
 * marks stand group by group from left to right.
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
    const size = (far: number) =>
      pitch * (cells ? 0.86 : 1.02 - 0.42 * far * far);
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
      put(
        figure,
        index,
        left + seats[i].x,
        top + seats[i].y,
        size(seats[i].far),
      ),
    );
    const shade = new Map<number, string>();
    members.forEach((index, i) => {
      const { x, y } = seats[i];
      const down = clamp((x / w) * 0.25 + (y / h) * 0.75);
      shade.set(index, FALL[Math.round(down * (FALL.length - 1))]);
    });
    for (const index of without?.members ?? []) shade.set(index, MISSING);
    figure.heat = (index) => shade.get(index);
    // A breath runs through the digits from left to right.
    figure.live = (seconds, out) =>
      members.forEach((index, i) => {
        const { x, y, far } = seats[i];
        const wave = Math.sin(seconds * 1.7 - (x + y * 0.5) * 0.014);
        out[index * 4 + 2] = size(far) * (0.93 + 0.07 * wave);
      });
    if (without?.members.length)
      strip(figure, without, area, top + h + (text.includes(",") ? 44 : 30));
    if (call) lead(figure, call, area, top - 30);
    return rest(figure, area);

    function strip(
      { labels, spots }: ReturnType<typeof blank>,
      { members, label, value, go }: Group,
      area: Area,
      y: number,
    ) {
      let step = 8;
      let across = 1;
      let rows = 1;
      for (; step > 2.5; step -= 0.1) {
        across = Math.floor(w / step);
        rows = Math.ceil(members.length / across);
        if (rows * step <= (area.phone ? 22 : 26)) break;
      }
      members.forEach((index, i) =>
        spots.set(
          [
            left + ((i % across) + 0.5) * step,
            y + (Math.floor(i / across) + 0.5) * step,
            step * 0.62,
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
