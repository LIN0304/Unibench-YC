/*
 * The simple pages draw with one mark per real record: a dot where its place
 * says a number or a day, a honeycomb cell where records are counted. Every
 * figure here only decides where the same marks stand, so one picture can
 * turn into the next. Pure functions of the data and the room they get.
 */
import { packDisc } from "../lib/disc";
import {
  EMBER_RAMP,
  LINE_MARK,
  LOCK,
  MISSING,
  REPORT_SHADES,
} from "../lib/inks";
import { placeNames } from "../lib/placeNames";
import type { Box } from "../lib/placeNames";
import { hive, traceHex } from "../space/comb";
import { clamp, ease, hash } from "./flight";
import type { StoryGo } from "./types";

/** Where a figure may draw, in px inside the stage. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The whole stage, for figures that run to its edges. */
  W: number;
  H: number;
  phone: boolean;
}

export interface Label {
  x: number;
  y: number;
  text: string;
  /** A second, stronger part: a count, a price, a date. */
  value?: string;
  /** A quieter line below. */
  more?: string;
  align?: "start" | "middle" | "end";
  /** The widest the words may run before they are cut with an ellipsis. */
  max?: number;
  /** "item" reads as a line of its own, "wrap" may take two, "tall" runs down,
   * "plate" covers the track it stands on. */
  tone?: "head" | "axis" | "item" | "wrap" | "tall" | "score" | "plate";
  go?: StoryGo;
  /** The marks this label speaks for; pointing at it lights them. */
  members?: readonly number[];
  /** Said only once the scene has come this far (0 to 1). */
  at?: number;
}

/** What a figure's own drawing gets to see, each frame. */
export interface View {
  /** How far its scene has played, 0 to 1; at rest it is 1. */
  t: number;
  seconds: number;
  /** False when the reader asked for no motion. */
  moves: boolean;
  /** Where the marks stand right now. */
  spots: Float32Array;
  color: (index: number) => string;
  /** Sets the ink's strength, less while the picture comes or goes. */
  fade: (alpha: number) => void;
  /** A cell or a dot of the picture's own, that stands for no record. */
  solid: (
    x: number,
    y: number,
    side: number,
    color: string,
    look?: {
      alpha?: number;
      hollow?: boolean;
      /** A dot, or a tile of the company mark; left out, a cell. */
      as?: "dot" | "tile";
    },
  ) => void;
  /** 1, or less when the reader points at the name of other marks. */
  strength: (index: number) => number;
  /** A soft light behind the marks. */
  glow: (
    x: number,
    y: number,
    radius: number,
    color: string,
    alpha: number,
  ) => void;
  /** The light something leaves behind on its way here, thinning out. */
  trail: (
    x: number,
    y: number,
    fromX: number,
    fromY: number,
    half: number,
    color: string,
    alpha: number,
  ) => void;
}
type Paint = (ink: CanvasRenderingContext2D, view: View) => void;

export interface Figure {
  /** x, y, side, alpha for each mark, in the story's order. */
  spots: Float32Array;
  labels: Label[];
  /** x1, y1, x2, y2: axes, stems and links, drawn under the marks. */
  lines: [number, number, number, number][];
  /** The mark the step is about, ringed. */
  mark?: number;
  /**
   * Moves the marks with time (seconds); left out, the figure rests. It
   * leans towards the pointer, -1 to 1 each way.
   */
  live?: (
    seconds: number,
    out: Float32Array,
    lean?: { x: number; y: number },
  ) => void;
  /**
   * Plays once when its step arrives, then rests: `move` starts from the
   * resting places in `out`. At t = 1 nothing may have moved.
   */
  scene?: {
    seconds: number;
    move?: (t: number, out: Float32Array) => void;
    /** How much of a mark's own colour and sign it shows yet, 0 to 1. */
    shows?: (index: number, t: number) => number;
  };
  /** The marks' inks here, where they are not their companies' own. */
  heat?: (index: number) => string | undefined;
  /** Drawn under and over the marks. */
  under?: Paint;
  over?: Paint;
  /** Its drawing moves by itself, without `live`. */
  alive?: boolean;
  /** Marks are honeycomb cells here; left out, they are dots. */
  cells?: boolean;
  /** The mark a place belongs to, where that is more than the mark itself. */
  hit?: (x: number, y: number) => number | undefined;
}

export type Draw = (area: Area, n: number) => Figure;

export interface Group {
  label: string;
  members: readonly number[];
  /** Said beside the label in place of the count. */
  value?: string;
  go?: StoryGo;
}

/** A cell's height as a share of its place: a hairline stays between two. */
const FILL = 0.88;
/** From one honeycomb column to the next, for a cell one high. */
const STEP = Math.sqrt(3) / 2;
/** Every other column of a honeycomb stands half a cell lower. */
const shift = (column: number) => (Math.abs(column) % 2 ? 0.25 : -0.25);
const TURN = Math.PI * 2;
export const count = (n: number) => n.toLocaleString("en-US");
const sum = (groups: readonly Group[]) =>
  groups.reduce((most, group) => Math.max(most, group.members.length), 0);
export const blank = (n: number): Figure => ({
  spots: new Float32Array(n * 4),
  labels: [],
  lines: [],
});
/** Rough width of a label: the mono face advances 0.6em at 13px. */
export const textWidth = (text: string) => text.length * 7.9;

/** The lines a name takes in a column this wide, broken between words. */
function wrapped(text: string, room: number) {
  let [lines, used] = [1, 0];
  for (const word of text.split(" ")) {
    const wide = (word.length + 1) * 8;
    if (used && used + wide - 8 > room) [lines, used] = [lines + 1, 0];
    used += wide;
  }
  return lines;
}

/**
 * Room for the names in front of a row. A phone has none for long ones:
 * they stand on a line of their own above the row, whole.
 */
export function naming(labels: readonly string[], area: Area, high: number) {
  const longest = Math.max(...labels.map(textWidth));
  if (!area.phone)
    return { names: Math.min(longest + 18, 330, area.w * 0.48), above: 0 };
  return longest > 116 && high >= 27
    ? { names: 0, above: 16 }
    : { names: Math.min(longest + 18, 134), above: 0 };
}
/** Where such a name stands, given its row's middle and height. */
export const nameAt = (
  area: Area,
  { names, above }: { names: number; above: number },
  y: number,
  high: number,
) =>
  above
    ? ({ x: area.x, y: y - high / 2 + 8, align: "start", max: area.w } as const)
    : ({
        x: area.x + names - 14,
        y,
        align: "end",
        max: names - 14,
      } as const);

export function put(
  figure: Figure,
  index: number,
  x: number,
  y: number,
  side: number,
  alpha = 1,
) {
  figure.spots.set([x, y, side, alpha], index * 4);
}

/** Marks no group claims stay out of sight, resting where they can return. */
export function rest(figure: Figure, area: Area) {
  const { spots } = figure;
  for (let i = 0; i < spots.length; i += 4)
    if (!spots[i + 2]) {
      spots[i] = area.x + area.w * (((i * 0.1545) % 1) as number);
      spots[i + 1] = area.y + area.h;
    }
  return figure;
}

/** An outline this high round a place: a circle, or a cell round a cell. */
export function ring(
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  high: number,
  cell = false,
) {
  ink.beginPath();
  if (cell) traceHex(ink, x, y, high / 2);
  else ink.arc(x, y, high / 2, 0, TURN);
  ink.stroke();
}
const dot = (
  ink: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
) => {
  ink.moveTo(x + r, y);
  ink.arc(x, y, r, 0, TURN);
};

/** An outline that opens up and fades: something just happened here. */
export function ping(
  ink: CanvasRenderingContext2D,
  fade: View["fade"],
  x: number,
  y: number,
  side: number,
  /** 0 to 1; nothing is drawn outside it. */
  u: number,
  { reach = 2.4, cell = false } = {},
) {
  if (u <= 0 || u >= 1) return;
  const wide = side * (1 + reach * (1 - (1 - u) ** 3));
  fade((1 - u) ** 2 * 0.8);
  ink.strokeStyle = LOCK;
  ink.lineWidth = 1.25;
  ring(ink, x, y, wide, cell);
}

/** The scanning line: bright where it is, a fading trail behind it. */
function beam(
  ink: CanvasRenderingContext2D,
  fade: View["fade"],
  /** Where it is, and from where to where it runs across. */
  at: number,
  from: number,
  to: number,
  flat: boolean,
) {
  const trail = 130;
  const glow = flat
    ? ink.createLinearGradient(0, at - trail, 0, at)
    : ink.createLinearGradient(at - trail, 0, at, 0);
  glow.addColorStop(0, "#ff9a5000");
  glow.addColorStop(1, "#ff9a5030");
  fade(1);
  ink.fillStyle = glow;
  if (flat) ink.fillRect(from, at - trail, to - from, trail);
  else ink.fillRect(at - trail, from, trail, to - from);
  ink.fillStyle = LOCK;
  if (flat) ink.fillRect(from, at - 0.5, to - from, 1);
  else ink.fillRect(at - 0.5, from, 1, to - from);
}

/** Upright columns on one baseline: change over time, or a few states. */
export const columns =
  (
    groups: readonly Group[],
    {
      cap = 26,
      every = 1,
      mark,
    }: {
      cap?: number;
      /** Name every nth column when they stand too close for all of them. */
      every?: number;
      mark?: number;
    } = {},
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const slot = area.w / groups.length;
    const most = sum(groups);
    // Names too long for their column all wrap, and get the lines they need.
    const wraps = groups.some(
      (g) => textWidth(g.label) > slot * every + 4 && slot * every > 40,
    );
    const lines = wraps
      ? Math.max(...groups.map((g) => wrapped(g.label, slot * every - 2)))
      : 1;
    const room = area.h - 56 - lines * 20;
    let pitch = cap;
    let across = 1;
    // Side by side, every other column stands half a cell higher.
    const tall = (many: number, pitch: number) =>
      (Math.ceil(many / across) + (Math.min(many, across) > 1 ? 0.5 : 0)) *
      pitch;
    for (; pitch > 2.6; pitch -= 0.2) {
      across = Math.floor((slot * 0.8) / (pitch * STEP));
      if (across >= 1 && tall(most, pitch) <= room) break;
    }
    across = Math.max(1, across);
    const base = area.y + 42 + room;
    figure.lines.push([area.x, base + 6, area.x + area.w, base + 6]);
    groups.forEach((group, g) => {
      const wide = Math.min(across, Math.max(1, group.members.length));
      const centre = area.x + slot * (g + 0.5);
      const left = centre - ((wide - 1) * pitch * STEP) / 2;
      group.members.forEach((index, i) =>
        put(
          figure,
          index,
          left + (i % across) * pitch * STEP,
          base -
            (Math.floor(i / across) + 0.5 + ((i % across) % 2) / 2) * pitch,
          pitch * FILL,
        ),
      );
      const high = tall(group.members.length, pitch);
      const named = g % every === 0 || g === groups.length - 1;
      const shared = {
        go: group.go,
        members: group.members,
        align: "middle",
      } as const;
      if (slot >= 34 || named)
        figure.labels.push({
          ...shared,
          go: undefined,
          x: centre,
          y: base - high - 30,
          text: "",
          value: group.value ?? count(group.members.length),
        });
      if (named)
        figure.labels.push({
          ...shared,
          x: centre,
          y: wraps ? base + 12 : base + 24,
          text: group.label,
          max: slot * every - 2,
          tone: wraps ? "wrap" : undefined,
        });
    });
    figure.mark = mark;
    return rest(figure, area);
  };

/** Columns like a skyline; a narrow screen reads them as rows. */
export const skyline =
  (groups: readonly Group[], { cap }: { cap?: number } = {}): Draw =>
  (area, n) =>
    (area.phone || area.h < 380 ? rows(groups, { cap }) : columns(groups))(
      area,
      n,
    );

/** A lying strip of honeycomb, filled column by column from its left end. */
function strip(
  figure: Figure,
  members: readonly number[],
  left: number,
  y: number,
  deep: number,
  pitch: number,
) {
  // One column alone needs no step down.
  const flat = members.length <= deep;
  members.forEach((index, i) => {
    const column = Math.floor(i / deep);
    put(
      figure,
      index,
      left + (column + 0.62) * pitch * STEP,
      y + ((i % deep) - (deep - 1) / 2 + (flat ? 0 : shift(column))) * pitch,
      pitch * FILL,
    );
  });
}

/** Lying bars with the name in front: comparing sizes by name. */
export const rows =
  (groups: readonly Group[], { cap = 26 }: { cap?: number } = {}): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const high = area.h / groups.length;
    const name = naming(
      groups.map((g) => g.label),
      area,
      high,
    );
    const { names, above } = name;
    const room = area.w - names - 58;
    const most = sum(groups);
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 8; d += 1) {
      const p = Math.min(
        cap,
        ((high - above) * 0.84) / (d + 0.5),
        room / (Math.ceil(most / d) * STEP + 0.3),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    const left = area.x + names;
    groups.forEach((group, g) => {
      const middle = area.y + high * (g + 0.5);
      const y = middle + above / 2;
      strip(figure, group.members, left, y, deep, pitch);
      figure.labels.push(
        {
          ...nameAt(area, name, middle, high),
          text: group.label,
          go: group.go,
          members: group.members,
        },
        {
          x:
            left +
            (Math.ceil(group.members.length / deep) + 0.3) * pitch * STEP +
            10,
          y,
          text: "",
          value: group.value ?? count(group.members.length),
        },
      );
    });
    return rest(figure, area);
  };

/** Hives, one per group, the largest in the middle. */
export const clouds =
  (groups: readonly Group[], { cap = 26 }: { cap?: number } = {}): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const order = [...groups].sort(
      (a, b) => b.members.length - a.members.length,
    );
    const stretch = Math.sqrt(area.w / area.h);
    const said = (g: Group) => g.value ?? count(g.members.length);
    let pitch = 10;
    // x, y and the hive's reach r, then half its name's width; in cells.
    let placed: { x: number; y: number; r: number; w: number; group: Group }[] =
      [];
    // The names keep their size while the hives scale, so the room a name
    // needs is worked out again once the scale is known.
    for (let pass = 0; pass < 4; pass += 1) {
      const line = 24 / pitch;
      const free = (
        a: Omit<(typeof placed)[number], "group">,
        b: Omit<(typeof placed)[number], "group">,
      ) => {
        // A name hangs under its own hive and must clear the other's.
        const under = (p: typeof a, q: typeof a) =>
          Math.hypot(
            Math.max(0, Math.abs(p.x - q.x) - p.w),
            Math.max(0, Math.abs(p.y + p.r + line / 2 - q.y) - line / 2),
          ) > q.r;
        return (
          Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r + 6 / pitch &&
          under(a, b) &&
          under(b, a) &&
          (Math.abs(a.x - b.x) > a.w + b.w ||
            Math.abs(a.y + a.r - b.y - b.r) > line)
        );
      };
      placed = [];
      for (const group of order) {
        const r = 0.6 * Math.sqrt(group.members.length) + 0.4;
        const w = (textWidth(`${group.label} ${said(group)}`) + 12) / 2 / pitch;
        for (let k = 0; ; k += 1) {
          const spot = {
            x: 0.14 * k * Math.cos(k * 0.38) * stretch,
            y: (0.14 * k * Math.sin(k * 0.38)) / stretch,
            r,
            w,
          };
          if (placed.every((other) => free(spot, other))) {
            placed.push({ ...spot, group });
            break;
          }
        }
      }
      const edge = (pick: (p: (typeof placed)[number]) => number) =>
        Math.max(...placed.map(pick));
      const wide =
        edge((p) => p.x + Math.max(p.r, p.w)) +
        edge((p) => Math.max(p.r, p.w) - p.x);
      const high = edge((p) => p.y + p.r) + edge((p) => p.r - p.y) + line;
      pitch = Math.min(
        area.phone ? cap * 0.7 : cap,
        pitch * Math.min(area.w / wide / pitch, area.h / high / pitch),
      );
    }
    const mid = (low: number[], high: number[]) =>
      (Math.min(...low) + Math.max(...high)) / 2;
    const cx =
      area.x +
      area.w / 2 -
      pitch *
        mid(
          placed.map((p) => p.x - Math.max(p.r, p.w)),
          placed.map((p) => p.x + Math.max(p.r, p.w)),
        );
    const cy =
      area.y +
      area.h / 2 -
      12 -
      pitch *
        mid(
          placed.map((p) => p.y - p.r),
          placed.map((p) => p.y + p.r),
        );
    // A wave runs out from the middle of each hive: its cells open and close.
    const combs = placed.map(({ group }) =>
      hive(group.members.length, pitch / 2),
    );
    figure.live = (seconds, out) =>
      placed.forEach(({ group }, c) =>
        group.members.forEach((index, i) => {
          const { u, v } = combs[c][i];
          const wave = Math.sin(
            seconds * 1.5 - (Math.hypot(u, v) / pitch) * 0.8 - c,
          );
          out[index * 4 + 2] = pitch * (FILL - 0.07 * (1 + wave));
        }),
      );
    for (const [c, { x, y, r, group }] of placed.entries()) {
      const X = cx + x * pitch;
      const Y = cy + y * pitch;
      group.members.forEach((index, i) =>
        put(figure, index, X + combs[c][i].v, Y + combs[c][i].u, pitch * FILL),
      );
      figure.labels.push({
        x: X,
        y: Y + r * pitch + 12,
        align: "middle",
        text: group.label,
        value: said(group),
        go: group.go,
        members: group.members,
      });
    }
    figure.live(0, figure.spots);
    return rest(figure, area);
  };

export interface Item {
  index: number;
  label: string;
  /** A second, quieter line under the name. */
  more?: string;
  value?: string;
  go?: StoryGo;
}

/**
 * A few cells with their names written out, under a heading each. "scan":
 * a line runs down and each cell shows its verdict as it passes. "wait":
 * the cells blink, like a cursor waiting for words.
 */
export const list =
  (
    groups: readonly { label: string; items: readonly Item[] }[],
    act?: "scan" | "wait",
  ): Draw =>
  (area, n) => {
    const figure = place(area, n);
    figure.cells = true;
    const all = groups.flatMap((g) => g.items.map((item) => item.index));
    if (act === "wait")
      figure.live = (seconds, out) =>
        all.forEach((index, i) => {
          const beat = Math.sin(seconds * 2.6 - i * 0.7);
          out[index * 4 + 3] = 0.62 + 0.38 * clamp(0.5 + beat * 1.6);
        });
    if (act === "scan" && all.length) {
      const y = (index: number) => figure.spots[index * 4 + 1];
      const top = Math.min(...all.map(y)) - 40;
      const foot = Math.max(...all.map(y)) + 40;
      const line = (t: number) => top + (foot - top) * clamp(t / 0.86);
      const since = (index: number, t: number) =>
        (line(t) - y(index)) / (foot - top);
      figure.scene = {
        seconds: 2,
        shows: (index, t) =>
          t >= 1 || figure.spots[index * 4 + 3] === 0
            ? 1
            : clamp(since(index, t) * 9),
      };
      figure.over = (ink, { fade, t }) => {
        if (t <= 0 || t >= 1) return;
        ink.save();
        fade(1);
        if (t < 0.88) beam(ink, fade, line(t), area.x, area.x + area.w, true);
        ink.restore();
        for (const index of all) {
          const k = index * 4;
          const u = since(index, t) * 4;
          ping(ink, fade, figure.spots[k], y(index), figure.spots[k + 2], u, {
            cell: true,
          });
        }
      };
    }
    return figure;

    function place(area: Area, n: number) {
      const figure = blank(n);
      const more = groups.some((g) => g.items.some((item) => item.more));
      const add = (
        item: Item,
        x: number,
        y: number,
        side: number,
        max: number,
      ) => {
        put(figure, item.index, x + side / 2, y, side);
        figure.labels.push({
          x: x + side + 12,
          y,
          text: item.label,
          more: item.more,
          value: item.value,
          max,
          tone: "item",
          go: item.go,
          members: [item.index],
        });
      };
      if (area.phone) {
        const lines = groups.reduce((all, g) => all + g.items.length + 1.3, 0);
        const step = Math.min(more ? 60 : 38, area.h / lines);
        let y = area.y + step / 2;
        for (const group of groups) {
          figure.labels.push({ x: area.x, y, text: group.label, tone: "head" });
          y += step;
          for (const item of group.items) {
            add(
              item,
              area.x,
              y,
              Math.min(more ? 26 : 18, step * 0.62),
              area.w - (more ? 44 : 34),
            );
            y += step;
          }
          y += step * 0.3;
        }
        return rest(figure, area);
      }
      const slot = area.w / groups.length;
      const most = Math.max(...groups.map((g) => g.items.length));
      const step = Math.min(more ? 96 : 58, (area.h - 56) / Math.max(1, most));
      const side = Math.min(more ? 46 : 34, step * 0.62);
      groups.forEach((group, g) => {
        const x = area.x + slot * g;
        figure.labels.push({
          x,
          y: area.y + 12,
          text: group.label,
          tone: "head",
        });
        figure.lines.push([x, area.y + 34, x + slot - 36, area.y + 34]);
        group.items.forEach((item, i) =>
          add(item, x, area.y + 56 + step * (i + 0.5), side, slot - side - 30),
        );
      });
      return rest(figure, area);
    }
  };

/** Where a value stands between the ends of its scale. */
const portion = (value: number, min: number, max: number) =>
  (value - min) / (max - min);

export interface Stem {
  index: number;
  label: string;
  at: number;
  value: string;
  go?: StoryGo;
}

/**
 * A track per named value, its mark standing at the value itself. They all
 * set off together, questions flying at them, and each stops at its own.
 */
export const stems =
  (
    items: readonly Stem[],
    {
      min = 0,
      max,
      ticks = [],
      mark,
    }: {
      min?: number;
      max: number;
      ticks?: readonly { at: number; label: string }[];
      mark?: number;
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    const high = Math.min(74, (area.h - 34) / items.length);
    const name = naming(
      items.map((i) => i.label),
      area,
      high,
    );
    const { names, above } = name;
    const left = area.x + names;
    const room = area.w - names - 86;
    const at = (value: number) => left + portion(value, min, max) * room;
    const foot = area.y + high * items.length;
    for (const tick of ticks) {
      const x = at(tick.at);
      figure.lines.push([x, area.y, x, foot]);
      figure.labels.push({
        x,
        y: foot + 18,
        align: "middle",
        text: tick.label,
        tone: "axis",
      });
    }
    const side = Math.min(area.phone ? 18 : 28, (high - above) * 0.5);
    const start = at(Math.max(min, 0));
    const longest = Math.max(
      1,
      ...items.map((i) => Math.abs(at(i.at) - start)),
    );
    const runs = items.map((item, i) => {
      const [x, y] = [at(item.at), area.y + high * (i + 0.5) + above / 2];
      return { ...item, x, y, share: Math.abs(x - start) / longest };
    });
    /** How much of its way a runner has done. */
    const done = (r: number, t: number) => {
      const front = (t / 0.9) * 1.04;
      const wobble = 0.05 * Math.sin(t * 17 + r * 2.1) * (1 - t);
      return t >= 1
        ? 1
        : clamp((front + wobble * front) / Math.max(0.02, runs[r].share));
    };
    figure.scene = {
      seconds: 2,
      move: (t, out) =>
        runs.forEach((run, r) => {
          out[run.index * 4] = start + (run.x - start) * done(r, t);
        }),
    };
    figure.under = (ink, { fade, spots, color, trail, strength }) => {
      for (const run of runs) {
        const now = spots[run.index * 4];
        const strong = strength(run.index);
        ink.fillStyle = MISSING;
        fade(0.22);
        ink.fillRect(left, run.y - 0.5, room, 1);
        const own = color(run.index);
        const line = ink.createLinearGradient(start, 0, now, 0);
        line.addColorStop(0, `${own}30`);
        line.addColorStop(1, `${own}ff`);
        ink.fillStyle = line;
        fade(strong);
        ink.fillRect(Math.min(start, now), run.y - 1, Math.abs(now - start), 2);
        trail(now, run.y, start, run.y, side * 0.22, own, strong);
      }
    };
    figure.over = (ink, { fade, t, spots, color }) => {
      if (t <= 0 || t >= 1) return;
      runs.forEach((run, r) => {
        const now = spots[run.index * 4];
        const over = (t - (run.share * 0.9) / 1.04) / 0.14;
        ping(ink, fade, now, run.y, side, over);
        if (over > 0) return;
        for (let j = 0; j < 30; j += 1) {
          const u = (t - j * 0.032 - hash(r) * 0.03) / 0.1;
          if (u <= 0 || u >= 1) continue;
          const right = hash(j * 13 + r * 7) < portion(run.at, min, max);
          const lift = (hash(j + r, 0.754877) - 0.5) * high * 1.3 * (1 - u);
          const missed = !right && u > 0.72 ? (u - 0.72) * 3.5 : 0;
          const size = Math.max(3, side * 0.28);
          const px = now + side / 2 + 190 * (1 - u) + missed * 26;
          const py = run.y + lift + missed * high * 0.6;
          fade(clamp(u * 4) * (1 - missed));
          ink.beginPath();
          dot(ink, px, py, size / 2);
          if (right) {
            ink.fillStyle = color(run.index);
            ink.fill();
          } else {
            ink.strokeStyle = MISSING;
            ink.lineWidth = 1;
            ink.stroke();
          }
        }
      });
    };
    items.forEach((item, i) => {
      const middle = area.y + high * (i + 0.5);
      const { x, y, share } = runs[i];
      put(figure, item.index, x, y, side);
      figure.labels.push(
        {
          ...nameAt(area, name, middle, high),
          text: item.label,
          go: item.go,
          members: [item.index],
        },
        {
          x: x + side / 2 + 12,
          y,
          text: "",
          value: item.value,
          at: share * 0.87,
          tone: "plate",
        },
      );
    });
    figure.mark = mark;
    return rest(figure, area);
  };

export interface Moment {
  index: number;
  label: string;
  value: string;
  /** Its day, and its score on the axis below. */
  day: number;
  at: number;
  go?: StoryGo;
}

/**
 * Each mark on the day its model came out, at the score it was given. A
 * line of light runs through the months; the best score so far steps up (or
 * down, where less is better) as it passes.
 */
export const overTime =
  (
    items: readonly Moment[],
    {
      from,
      to,
      low,
      high,
      ticks,
      months,
      steps,
      mark,
    }: {
      from: number;
      to: number;
      low: number;
      high: number;
      ticks: readonly { at: number; label: string }[];
      months: readonly { at: number; label: string }[];
      /** The best so far: from which day, at which score. */
      steps: readonly { day: number; at: number }[];
      mark?: number;
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    const side = area.phone ? 18 : 28;
    const names = Math.max(...ticks.map((t) => textWidth(t.label)), 0) + 16;
    const left = area.x + names;
    const room = area.w - names - side;
    const tall = area.h - 32;
    const foot = area.y + tall;
    const x = (day: number) =>
      left + side / 2 + clamp(portion(day, from, to)) * (room - side / 2);
    const y = (at: number) =>
      foot - side - portion(at, low, high) * (tall - side * 2);
    for (const tick of ticks)
      figure.labels.push({
        x: left - 12,
        y: y(tick.at),
        align: "end",
        text: tick.label,
        tone: "axis",
      });
    for (const month of months)
      figure.labels.push({
        x: x(month.at),
        y: foot + 16,
        align: "middle",
        text: month.label,
        tone: "axis",
      });
    const spots = items.map((item) => ({
      ...item,
      x: x(item.day),
      y: y(item.at),
    }));
    const end = area.x + area.w;
    const runs = steps.map((step, i) => ({
      x1: x(step.day),
      x2: i + 1 < steps.length ? x(steps[i + 1].day) : end,
      y: y(step.at),
    }));
    const until = (at: number) => 0.06 + (0.8 * (at - left)) / (end - left);
    // A name that moved the best so far chooses its place first, then the
    // newest; the score stands beside it where there is room for both.
    const led = (s: Moment) =>
      steps.some((step) => step.day === s.day && step.at === s.at);
    const order = [...spots].sort(
      (a, b) => Number(led(b)) - Number(led(a)) || b.day - a.day,
    );
    const places = placeNames(
      order.map((s) => ({
        x: s.x,
        y: s.y,
        widths: [`${s.label} ${s.value}`, s.label].map((w) => textWidth(w) + 4),
      })),
      {
        inside: {
          x1: left - 4,
          x2: Math.min(area.W - 4, end + (area.phone ? 12 : 40)),
          y1: area.y - 14,
          y2: foot + 6,
        },
        lines: runs.map((r): Box => ({ x1: r.x1, x2: r.x2, y1: r.y, y2: r.y })),
        reach: side / 2 + 4,
        high: 20,
      },
    );
    const said: Box[] = [];
    order.forEach((s, i) => {
      put(figure, s.index, s.x, s.y, side);
      const place = places[i];
      if (!place) return;
      const wide = textWidth(place.fit ? s.label : `${s.label} ${s.value}`);
      const x1 =
        place.x -
        { start: 0, middle: wide / 2, end: wide }[place.align ?? "start"];
      said.push({ x1, x2: x1 + wide, y1: place.y - 10, y2: place.y + 10 });
      figure.labels.push({
        x: place.x,
        y: place.y,
        align: place.align,
        text: s.label,
        value: place.fit ? undefined : s.value,
        go: s.go,
        members: [s.index],
        at: until(s.x),
      });
    });
    said.sort((a, b) => a.y1 - b.y1);
    figure.scene = {
      seconds: 1.8,
      move: (t, out) => {
        for (const s of spots) {
          const u = clamp((t - until(s.x)) / 0.08);
          out[s.index * 4 + 2] *= 0.3 + 0.7 * u + 0.8 * Math.sin(Math.PI * u);
          out[s.index * 4 + 3] = 0.25 + 0.75 * u;
        }
      },
    };
    figure.under = (ink, { fade, t, color, glow }) => {
      const front = t >= 1 ? end : left + ((t - 0.06) / 0.8) * (end - left);
      ink.strokeStyle = LINE_MARK;
      ink.lineWidth = 1;
      fade(0.9);
      ink.beginPath();
      ink.moveTo(left, foot + 0.5);
      ink.lineTo(end, foot + 0.5);
      ink.stroke();
      // Each stands on the day it came out: a beam runs down to it, and
      // leaves out the names in its way.
      for (const s of spots) {
        const u = t >= 1 ? 1 : clamp((t - until(s.x)) / 0.1);
        if (!u) continue;
        const beam = ink.createLinearGradient(0, s.y, 0, foot);
        const ember = color(s.index);
        beam.addColorStop(0, `${ember}d0`);
        beam.addColorStop(1, `${ember}18`);
        ink.fillStyle = beam;
        fade(u);
        const tip = s.y + (foot - s.y) * u;
        let on = s.y;
        for (const name of said) {
          if (s.x < name.x1 - 5 || s.x > name.x2 + 5 || name.y2 < on) continue;
          if (name.y1 >= tip) break;
          if (name.y1 > on) ink.fillRect(s.x - 0.75, on, 1.5, name.y1 - on);
          on = name.y2;
        }
        if (tip > on) ink.fillRect(s.x - 0.75, on, 1.5, tip - on);
        glow(s.x, foot, 34, ember, 0.5 * u);
        glow(s.x, s.y, side * 2.6, ember, 0.35 * u);
      }
      // A short notch at each number, in place of a line across.
      ink.fillStyle = MISSING;
      fade(0.7);
      for (const tick of ticks)
        ink.fillRect(left - 6, Math.round(y(tick.at)), 6, 1);
      ink.strokeStyle = EMBER_RAMP[EMBER_RAMP.length - 1];
      ink.lineWidth = 2;
      fade(1);
      ink.beginPath();
      runs.forEach((run, i) => {
        if (run.x1 > front) return;
        if (i) ink.lineTo(run.x1, run.y);
        else ink.moveTo(run.x1, run.y);
        ink.lineTo(Math.min(run.x2, front), run.y);
      });
      ink.stroke();
    };
    figure.over = (ink, { fade, t }) => {
      if (t <= 0 || t >= 1) return;
      const at = left + ((t - 0.06) / 0.8) * (end - left);
      if (at > left && at < end) beam(ink, fade, at, area.y, foot, false);
      for (const s of spots)
        ping(ink, fade, s.x, s.y, side, (t - until(s.x)) / 0.16);
    };
    figure.mark = mark;
    return rest(figure, area);
  };

export interface Lane {
  label: string;
  items: readonly { index: number; label: string; at: number; go?: StoryGo }[];
}

/**
 * One lane per maker, each mark on its own day. A line runs through the
 * months and every release lights up as its day comes.
 */
export const lanes =
  (
    all: readonly Lane[],
    {
      min,
      max,
      ticks,
    }: {
      min: number;
      max: number;
      ticks: readonly { at: number; label: string }[];
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    const names = Math.min(
      Math.max(...all.map((l) => textWidth(l.label))) + 18,
      area.phone ? 166 : 220,
    );
    const left = area.x + names;
    const high = Math.min(46, (area.h - 30) / all.length);
    const side = Math.min(area.phone ? 15 : 26, high * 0.7);
    const room = area.w - names - side * 5;
    const at = (day: number) => left + portion(day, min, max) * room;
    const foot = area.y + high * all.length;
    const own = all.flatMap((lane) => lane.items.map((item) => item.index));
    const until = (x: number) => 0.05 + (0.82 * (x - left)) / (room + side * 4);
    const since = (index: number, t: number) =>
      t - until(figure.spots[index * 4]);
    figure.scene = {
      seconds: 1.8,
      move: (t, out) => {
        for (const index of own) {
          const u = clamp(since(index, t) / 0.06);
          out[index * 4 + 2] *= 0.3 + 0.7 * u + 0.8 * Math.sin(Math.PI * u);
          out[index * 4 + 3] = 0.35 + 0.65 * u;
        }
      },
    };
    figure.over = (ink, { fade, t }) => {
      if (t <= 0 || t >= 1) return;
      const x = left + ((t - 0.05) / 0.82) * (room + side * 4);
      if (x < area.x + area.w && t > 0.05)
        beam(ink, fade, x, area.y, foot, false);
      for (const index of own)
        ping(
          ink,
          fade,
          figure.spots[index * 4],
          figure.spots[index * 4 + 1],
          side,
          since(index, t) / 0.16,
        );
    };
    for (const tick of ticks) {
      const x = at(tick.at);
      figure.lines.push([x, area.y, x, foot]);
      figure.labels.push({
        x,
        y: foot + 16,
        text: tick.label,
        tone: "axis",
        align: "middle",
      });
    }
    all.forEach((lane, l) => {
      const y = area.y + high * (l + 0.5);
      figure.labels.push({
        x: left - 14,
        y,
        align: "end",
        text: lane.label,
        max: names - 14,
        members: lane.items.map((item) => item.index),
      });
      let end = -Infinity;
      for (const item of [...lane.items].sort((a, b) => a.at - b.at)) {
        const x = Math.max(at(item.at), end + side * 1.24);
        end = x;
        put(figure, item.index, x, y, side);
      }
      // One release alone on its lane has the room to say its name.
      if (!area.phone && lane.items.length === 1) {
        const [only] = lane.items;
        const x = at(only.at);
        const flip = x + side + textWidth(only.label) > area.x + area.w;
        figure.labels.push({
          x: flip ? x - side : x + side,
          y,
          align: flip ? "end" : "start",
          text: only.label,
          go: only.go,
          members: [only.index],
          at: until(x),
        });
      }
    });
    return rest(figure, area);
  };

export interface Step {
  index: number;
  label: string;
  value?: string;
  /** Column and lane on the map; a phone runs them top to bottom. */
  column: number;
  lane: number;
  from: readonly number[];
  go?: StoryGo;
}

/**
 * Linked steps, left to right: a plan, or one benchmark's versions. "grow":
 * each comes out of the one before it. A step number in `at`: what is done
 * keeps sending its result along the links.
 */
export const chain =
  (
    steps: readonly Step[],
    {
      side = 46,
      grow = false,
      at,
    }: { side?: number; grow?: boolean; at?: number } = {},
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const last = Math.max(...steps.map((s) => s.column)) || 1;
    // Too narrow for names side by side: the steps run top to bottom.
    const down = area.phone || area.w / (last + 1) < 100;
    const spot = steps.map((step, i) => {
      if (down)
        return {
          x: area.x + 40 + (step.lane + 1) * 26,
          y: area.y + ((i + 0.5) * area.h) / steps.length,
        };
      return {
        x: area.x + 70 + (step.column / last) * (area.w - 160),
        y: area.y + area.h * (0.46 + step.lane * 0.24),
      };
    });
    // On a phone every name starts right of the last lane, clear of the links.
    const edge = area.x + 40 + (Math.max(...steps.map((s) => s.lane)) + 1) * 26;
    const size = down ? Math.min(26, (area.h / steps.length) * 0.5) : side;
    const links: { from: number; to: number; path: number[][] }[] = [];
    /** A point along a link, 0 to 1. */
    const along = (path: number[][], u: number) => {
      const legs = path
        .slice(1)
        .map(
          ([x, y], i) => Math.abs(x - path[i][0]) + Math.abs(y - path[i][1]),
        );
      let far = u * legs.reduce((all, leg) => all + leg, 0);
      const leg = legs.findIndex((l, i) => {
        if (far <= l || i === legs.length - 1) return true;
        far -= l;
        return false;
      });
      const share = legs[leg] ? far / legs[leg] : 0;
      return [0, 1].map(
        (c) => path[leg][c] + (path[leg + 1][c] - path[leg][c]) * share,
      );
    };
    const born = (i: number, t: number) =>
      ease(clamp((t * steps.length - i + 0.4) / 1.2));
    if (grow)
      figure.scene = {
        seconds: 0.4 + steps.length * 0.28,
        move: (t, out) =>
          links.forEach(({ to, path }) => {
            const [x, y] = along(path, born(to, t));
            out[steps[to].index * 4] = x;
            out[steps[to].index * 4 + 1] = y;
          }),
      };
    figure.alive = at !== undefined;
    figure.under = (ink, { fade, t, seconds, moves, solid, glow }) => {
      for (const { from, to, path } of links) {
        const sent = at === undefined || from <= at;
        fade(sent && at !== undefined ? 0.95 : 0.62);
        ink.strokeStyle = LINE_MARK;
        ink.lineWidth = sent && at !== undefined ? 2 : 1;
        ink.setLineDash(sent ? [] : [3, 5]);
        ink.beginPath();
        const reach = grow ? born(to, t) : 1;
        for (let u = 0; u <= 1; u += 0.05) {
          const [x, y] = along(path, u * reach);
          if (u) ink.lineTo(x, y);
          else ink.moveTo(x, y);
        }
        ink.stroke();
        ink.setLineDash([]);
        if (at === undefined || !sent || !moves) continue;
        for (let p = 0; p < 3; p += 1) {
          const u = (seconds * 0.45 + p / 3 + hash(from * 3 + to)) % 1;
          const [x, y] = along(path, u);
          const alpha = Math.sin(Math.PI * u);
          solid(x, y, 9, to <= at ? EMBER_RAMP[1] : LOCK, { alpha, as: "dot" });
          glow(x, y, 22, EMBER_RAMP[2], 0.5 * alpha);
        }
      }
    };
    if (at !== undefined)
      figure.over = (ink, { fade, seconds, moves }) => {
        const here = spot[at];
        if (moves)
          ping(ink, fade, here.x, here.y, size + 9, (seconds * 0.6) % 1, {
            reach: 0.9,
            cell: figure.cells,
          });
      };
    steps.forEach((step, i) => {
      const { x, y } = spot[i];
      put(figure, step.index, x, y, size);
      for (const from of step.from) {
        const start = spot[from];
        const turn = (start.x + x) / 2;
        links.push({
          from,
          to: i,
          path: down
            ? [
                [start.x, start.y],
                [start.x, y],
                [x, y],
              ]
            : [
                [start.x, start.y],
                [turn, start.y],
                [turn, y],
                [x, y],
              ],
        });
      }
      figure.labels.push({
        x: down ? edge + size : x,
        y: down ? y : y + size / 2 + 14,
        align: down ? "start" : "middle",
        text: step.label,
        value: step.value,
        max: down ? area.w - 130 : (area.w - 120) / (last + 1),
        tone: down ? "item" : "wrap",
        go: step.go,
        members: [step.index],
        at: grow ? Math.min(0.96, (i + 0.6) / steps.length) : undefined,
      });
    });
    return rest(figure, area);
  };

/**
 * Two questions at once: rows down, columns across, cells where they meet.
 * It writes itself one column at a time.
 */
export const matrix =
  (
    across: readonly { label: string }[],
    down: readonly {
      label: string;
      go?: StoryGo;
      cells: readonly (readonly number[])[];
    }[],
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    // Columns too narrow for their names carry them upright, or on a low
    // screen in two rows.
    const widest = Math.max(...across.map((c) => textWidth(c.label)));
    const narrow =
      widest > (area.w * (area.phone ? 1 : 0.58) - 10) / across.length;
    const two = narrow && !area.phone && area.h < 320;
    const tall = narrow && !two;
    const high = (area.h - (tall ? widest + 10 : two ? 34 : 30)) / down.length;
    const name = naming(
      down.map((d) => d.label),
      area,
      high,
    );
    const { names, above } = name;
    const slot = (area.w - names) / across.length;
    const most = Math.max(...down.flatMap((d) => d.cells.map((c) => c.length)));
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 6; d += 1) {
      const p = Math.min(
        18,
        ((high - above) * 0.86) / (d + 0.5),
        (slot * 0.88) / (Math.ceil(most / d) * STEP + 0.3),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    const begin = area.x + names;
    const own = down.flatMap((row) => row.cells.flat());
    figure.scene = {
      seconds: 1.4,
      move: (t, out) => {
        for (const index of own) {
          const x = out[index * 4];
          const u = clamp((t - (0.8 * (x - begin)) / (area.w - names)) / 0.1);
          out[index * 4 + 2] *= 0.2 + 0.8 * u + 0.7 * Math.sin(Math.PI * u);
          out[index * 4 + 3] = 0.14 + 0.86 * u;
        }
      },
    };
    figure.over = (ink, { fade, t }) => {
      if (t <= 0 || t >= 0.84) return;
      const x = begin + (t / 0.8) * (area.w - names);
      const foot = area.y + high * down.length;
      if (x < area.x + area.w) beam(ink, fade, x, area.y, foot, false);
    };
    down.forEach((row, r) => {
      const middle = area.y + high * (r + 0.5);
      const y = middle + above / 2;
      figure.lines.push([
        area.x + names,
        middle + high / 2,
        area.x + area.w,
        middle + high / 2,
      ]);
      figure.labels.push({
        ...nameAt(area, name, middle, high),
        text: row.label,
        go: row.go,
        members: row.cells.flat(),
      });
      row.cells.forEach((members, c) =>
        strip(figure, members, area.x + names + slot * c, y, deep, pitch),
      );
    });
    across.forEach((column, c) =>
      figure.labels.push({
        x: area.x + names + slot * c,
        y:
          area.y +
          high * down.length +
          (tall ? 8 : two ? 12 + (c % 2) * 13 : 18),
        text: column.label,
        tone: tall ? "tall" : "axis",
        max: tall ? undefined : (two ? 2 : 1) * slot - 2,
      }),
    );
    return rest(figure, area);
  };

/** Prices on a log axis: each cell stands in the column of its price. */
export const swarm =
  (
    items: readonly { index: number; at: number }[],
    {
      ticks,
      named = [],
    }: {
      ticks: readonly { at: number; label: string }[];
      /** The few marks worth a name of their own. */
      named?: readonly Item[];
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const values = items.map((item) => item.at);
    const low = Math.log10(Math.min(...values, ticks[0].at));
    const high = Math.log10(Math.max(...values, ticks[ticks.length - 1].at));
    const room = area.h - 34 - named.length * 30;
    let pitch = area.phone ? 18 : 32;
    let bins = new Map<number, number[]>();
    for (; pitch > 2.6; pitch -= 0.4) {
      bins = new Map();
      const across = Math.max(1, Math.floor(area.w / (pitch * STEP)) - 1);
      for (const item of items) {
        const share = (Math.log10(item.at) - low) / (high - low || 1);
        const bin = Math.round(share * across);
        bins.set(bin, [...(bins.get(bin) ?? []), item.index]);
      }
      const most = Math.max(...[...bins.values()].map((b) => b.length));
      if ((most + 0.5) * pitch <= room) break;
    }
    // A small crowd stands in the middle of its room, not at its foot.
    const tall =
      (Math.max(...[...bins.values()].map((b) => b.length)) + 0.5) * pitch;
    const foot = area.y + area.h - 34 - (room - tall) * 0.4;
    const at = (value: number) =>
      area.x +
      pitch / 2 +
      ((Math.log10(value) - low) / (high - low || 1)) *
        (Math.max(1, Math.floor(area.w / (pitch * STEP)) - 1) * pitch * STEP);
    figure.lines.push([area.x, foot + 4, area.x + area.w, foot + 4]);
    for (const tick of ticks)
      figure.labels.push({
        x: at(tick.at),
        y: foot + 22,
        align: "middle",
        text: tick.label,
        tone: "axis",
      });
    for (const [bin, members] of bins)
      members.forEach((index, i) =>
        put(
          figure,
          index,
          area.x + pitch / 2 + bin * pitch * STEP,
          foot - (i + 0.5 + (bin % 2) / 2) * pitch,
          pitch * FILL,
        ),
      );
    // Names stand on their own lines above the crowd, each on a stem.
    named.forEach((item, i) => {
      const x = figure.spots[item.index * 4];
      const y = foot - tall - (named.length - i) * 30 + 8;
      const flip = x > area.x + area.w * 0.6;
      figure.lines.push([x, y, x, figure.spots[item.index * 4 + 1]]);
      figure.labels.push({
        x: flip ? x - 10 : x + 10,
        y,
        align: flip ? "end" : "start",
        text: item.label,
        value: item.value,
        go: item.go,
        max: flip ? x - area.x : area.x + area.w - x,
        members: [item.index],
      });
    });
    return rest(figure, area);
  };

/** One mark with its name beside the disc, and a line that follows it. */
export interface Call {
  index: number;
  text: string;
  value?: string;
  go?: StoryGo;
}

/**
 * Every mark on one slowly turning disc, whole and in view, none touching
 * another. A light burns in its middle; the plane leans towards the pointer.
 * The named marks carry a line to their names, wherever they turn; the
 * square a step is about sends out a signal.
 */
export const orbit =
  ({
    most = Infinity,
    mark,
    groups,
    calls = [],
  }: {
    most?: number;
    mark?: number;
    /** How many marks each band holds, in the story's order. */
    groups?: readonly number[];
    calls?: readonly Call[];
  } = {}): Draw =>
  (area, all) => {
    const figure = blank(all);
    const n = Math.min(all, most);
    const { seats, pitch } = packDisc(groups ?? [n]);
    const named = calls.slice(0, area.phone ? 2 : 4);
    // The names stand over and under the disc, a line of room each.
    const spare = named.length ? 34 : 6;
    const [w, h] = [area.w / 2, area.h / 2 - spare];
    const rest = area.phone ? 0.56 : 0.44;
    const reach = Math.max(60, Math.min(w * 0.99, (h / rest) * 0.98));
    const cx = area.x + w;
    const cy = area.y + area.h / 2;
    let [tilt, flat] = [-0.1, rest];
    const side = Math.min(area.phone ? 13 : 24, pitch * reach * rest * 0.92);
    figure.live = (seconds, out, lean) => {
      tilt = -0.1 + (lean?.x ?? 0) * 0.12;
      flat = rest + (lean?.y ?? 0) * 0.08;
      const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
      for (let i = 0; i < n; i += 1) {
        const { far, turn: start } = seats[i];
        const turn = start + (seconds * 0.045) / (0.35 + far);
        const depth = Math.sin(turn);
        const x = reach * far * Math.cos(turn);
        const y = reach * far * flat * depth;
        const near = 0.5 + depth / 2;
        out[i * 4] = cx + x * ct - y * st;
        out[i * 4 + 1] = cy + x * st + y * ct;
        out[i * 4 + 2] = side * (0.78 + 0.3 * near);
        out[i * 4 + 3] = 0.5 + 0.5 * near;
      }
    };
    figure.live(0, figure.spots);
    figure.heat = (index) =>
      seats[index] && REPORT_SHADES[seats[index].band % REPORT_SHADES.length];
    // Each name takes the corner its mark starts out nearest to.
    const right = area.x + area.w;
    const [over, under] = [cy - h - 12, cy + h + 12];
    const corners = [
      { x: area.x, y: over, align: "start" },
      { x: right, y: under, align: "end" },
      { x: right, y: over, align: "end" },
      { x: area.x, y: under, align: "start" },
    ] as const;
    const free: (typeof corners)[number][] = corners.slice(0, named.length);
    const leads = named.map((call) => {
      const [x, y] = figure.spots.subarray(call.index * 4);
      free.sort(
        (a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y),
      );
      const corner = free.shift()!;
      figure.labels.push({
        ...corner,
        text: call.text,
        value: call.value,
        go: call.go,
        max: area.phone ? area.w : area.w * 0.46,
        members: [call.index],
      });
      const wide = Math.min(
        textWidth(`${call.text} ${call.value ?? ""}`),
        area.w * (area.phone ? 1 : 0.46),
      );
      return { ...corner, wide, index: call.index };
    });
    figure.under = (ink, { fade }) => {
      ink.save();
      ink.translate(cx, cy);
      ink.rotate(tilt);
      ink.scale(1, flat);
      const light = ink.createRadialGradient(0, 0, 0, 0, 0, reach);
      light.addColorStop(0, "rgba(255, 196, 128, 0.62)");
      light.addColorStop(0.12, "rgba(255, 138, 34, 0.34)");
      light.addColorStop(0.42, "rgba(255, 122, 26, 0.1)");
      light.addColorStop(1, "rgba(255, 122, 26, 0)");
      fade(1);
      ink.fillStyle = light;
      ink.fillRect(-reach, -reach, reach * 2, reach * 2);
      ink.restore();
      ink.strokeStyle = LINE_MARK;
      ink.lineWidth = 1;
      fade(0.34);
      let band = -1;
      seats.forEach((seat, i) => {
        if (seat.band === band && i < n - 1) return;
        band = seat.band;
        const wide = reach * (seat.far + (i < n - 1 ? -0.75 : 0.75) * pitch);
        ink.beginPath();
        ink.ellipse(cx, cy, wide, wide * flat, tilt, 0, TURN);
        ink.stroke();
      });
    };
    figure.mark = mark;
    figure.over = (ink, { fade, seconds, spots, moves }) => {
      if (mark !== undefined) {
        const [x, y, s] = spots.subarray(mark * 4);
        for (let r = 0; moves && r < 3; r += 1)
          ping(ink, fade, x, y, s + 9, (seconds * 0.42 + r / 3) % 1, {
            reach: 7,
          });
      }
      for (const { x, y, align, wide, index } of leads) {
        const [sx, sy, s] = spots.subarray(index * 4);
        const half = Math.max(9, s / 2 + 6);
        // Along the name, then straight at its mark.
        const out = align === "end" ? -1 : 1;
        const line = y + (y < cy ? 13 : -13);
        const knee = x + out * Math.min(wide, Math.max(28, (sx - x) * out));
        const [dx, dy] = [sx - knee, sy - line];
        const long = Math.max(1, Math.hypot(dx, dy));
        ink.strokeStyle = EMBER_RAMP[1];
        ink.lineWidth = 1;
        fade(0.9);
        ink.beginPath();
        ink.moveTo(x, line);
        ink.lineTo(knee, line);
        ink.lineTo(sx - (dx / long) * half, sy - (dy / long) * half);
        ink.stroke();
        // The six corners of a cell keep hold of it.
        ink.lineWidth = 2;
        fade(1);
        const edge = (half * 2) / Math.sqrt(3);
        ink.setLineDash([edge * 0.36, edge * 0.64]);
        ink.lineDashOffset = edge * 0.18;
        ring(ink, sx, sy, half * 2);
        ink.setLineDash([]);
        ink.lineDashOffset = 0;
        // A light runs down the line to the mark.
        if (moves) {
          const t = (seconds * 0.55 + index * 0.37) % 1;
          ink.fillStyle = EMBER_RAMP[0];
          fade(Math.sin(Math.PI * t));
          ink.beginPath();
          dot(ink, knee + dx * t, line + dy * t, 1.8);
          ink.fill();
        }
      }
    };
    return figure;
  };

/** One, two or three results, each a large cell over its number. */
export const heroes =
  (items: readonly (Item & { value: string })[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    // Side by side where their numbers fit, otherwise under each other.
    const longest = Math.max(...items.map((item) => item.value.length));
    const down =
      items.length > 1 &&
      (area.phone || area.w / items.length < longest * 44 + 40);
    const slot = (down ? area.h : area.w) / items.length;
    const side = down
      ? Math.min(area.phone ? 74 : 124, slot * 0.6)
      : Math.min(area.phone ? 130 : 190, slot * 0.5, area.h * 0.4);
    const spots = items.map((_, i) =>
      down
        ? {
            x: area.x + (area.phone ? 50 : area.w * 0.24),
            y: area.y + slot * (i + 0.5),
          }
        : {
            x: area.x + slot * (i + 0.5),
            y: area.y + area.h / 2 - side * 0.4,
          },
    );
    const gap = area.phone ? 28 : 42;
    items.forEach((item, i) => {
      const { x, y } = spots[i];
      put(figure, item.index, x, y, side);
      const said = { go: item.go, members: [item.index] };
      const [score, name] = down
        ? [
            { x: x + side / 2 + gap, y: y - (area.phone ? 13 : 18) },
            {
              x: x + side / 2 + gap,
              y: y + (area.phone ? 24 : 38),
              tone: "item" as const,
            },
          ]
        : [
            { x, y: y + side / 2 + 66, align: "middle" as const },
            { x, y: y + side / 2 + 114, tone: "wrap" as const },
          ];
      figure.labels.push(
        { ...score, ...said, text: "", value: item.value, tone: "score" },
        {
          ...name,
          ...said,
          text: item.label,
          max: down ? area.x + area.w - name.x : slot - 24,
        },
      );
    });
    figure.alive = true;
    figure.over = (ink, { fade, seconds, moves }) => {
      for (let r = 0; moves && r < items.length * 2; r += 1) {
        const { x, y } = spots[r % items.length];
        const beat = (seconds * 0.26 + r / (items.length * 2)) % 1;
        ping(ink, fade, x, y, side + 8, beat, {
          reach: 0.24,
          cell: figure.cells,
        });
      }
    };
    return rest(figure, area);
  };

/** One cell by itself: a record that is still waiting for its first number. */
export const alone =
  (label: string): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const side = area.phone ? 80 : 116;
    const [x, y] = [area.W / 2, area.y + area.h * 0.42];
    put(figure, 0, x, y, side);
    figure.alive = true;
    figure.over = (ink, { fade, seconds, moves }) => {
      for (let r = 0; moves && r < 3; r += 1)
        ping(ink, fade, x, y, side + 9, (seconds * 0.3 + r / 3) % 1, {
          reach: 3,
          cell: figure.cells,
        });
    };
    figure.labels.push({
      x,
      y: y + side / 2 + 28,
      align: "middle",
      text: label,
      members: [0],
    });
    return rest(figure, area);
  };

/** Two turning strands across the stage. */
export const helix = (): Draw => (area, n) => {
  const figure = blank(n);
  const mid = area.y + area.h / 2;
  const swing = area.h * 0.36;
  const turns = area.phone ? 1.4 : 2.6;
  const thick = 3;
  figure.live = (seconds, out) => {
    for (let i = 0; i < n; i += 1) {
      const along = Math.floor(i / 2 / thick) / (n / 2 / thick);
      const strand = (i % 2) * Math.PI;
      const layer = (Math.floor(i / 2) % thick) - 1;
      const turn = along * turns * Math.PI * 2 + strand + seconds * 0.22;
      const depth = Math.cos(turn);
      const near = 0.5 + depth / 2;
      out[i * 4] = area.x + area.w * along + layer * 2;
      out[i * 4 + 1] = mid + Math.sin(turn) * swing + layer * 13;
      out[i * 4 + 2] = 5 + 7 * near;
      out[i * 4 + 3] = 0.25 + 0.75 * near;
    }
  };
  figure.live(0, figure.spots);
  // The rungs that hold the two strands together.
  figure.under = (ink, { fade, spots }) => {
    ink.strokeStyle = LINE_MARK;
    ink.lineWidth = 1;
    fade(0.5);
    ink.beginPath();
    for (let i = 2; i + 1 < n; i += 18) {
      ink.moveTo(spots[i * 4], spots[i * 4 + 1]);
      ink.lineTo(spots[i * 4 + 4], spots[i * 4 + 5]);
    }
    ink.stroke();
  };
  return figure;
};
