/*
 * The simple pages draw with one mark per real record: a dot where its place
 * says a number or a day, a honeycomb cell where records are counted. Every
 * figure here only decides where the same marks stand, so one picture can
 * turn into the next. What a picture is about is orange, everything beside it
 * is grey. Pure functions of the data and the room they get.
 */
import { REST } from "../lib/inks";
import { placeNames } from "../lib/placeNames";
import type { Box } from "../lib/placeNames";
import { hive } from "../space/comb";
import { clamp, settle } from "./flight";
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
  /** Its place in a ranked list: "01". Those that tie share one. */
  rank?: string;
  /** A second, stronger part: a count, a price, a date. */
  value?: string;
  /** A quieter line below. */
  more?: string;
  align?: "start" | "middle" | "end";
  /** The widest the words may run before they are cut with an ellipsis. */
  max?: number;
  /** "item" reads as a line of its own, "wrap" may take two, "tall" runs
   * down, "score" is a number set large. */
  tone?: "head" | "axis" | "item" | "wrap" | "tall" | "score";
  go?: StoryGo;
  /** The marks this label speaks for; pointing at it lights them. */
  members?: readonly number[];
  /** Its marks are lit, but it is not what the picture is about. */
  quiet?: boolean;
  /** Said only once the picture's own drawing has come this far (0 to 1). */
  at?: number;
}

/** What a figure's own drawing gets to see, each frame. */
export interface View {
  ink: CanvasRenderingContext2D;
  /** How far it has been drawn, 0 to 1; at rest it is 1. */
  t: number;
  color: (index: number) => string;
  /** Sets the ink's strength, less while the picture comes or goes. */
  fade: (alpha: number) => void;
  /** A cell of the picture's own, that stands for no record. */
  cell: (
    x: number,
    y: number,
    side: number,
    color: string,
    look?: { alpha?: number; hollow?: boolean },
  ) => void;
  /** Where the light stands that passes over pixel alloy, and one hair. */
  glint: number;
  hair: number;
}

export interface Figure {
  /** x, y, side, alpha for each mark, in the story's order. */
  spots: Float32Array;
  labels: Label[];
  /** x1, y1, x2, y2: rules, axes and stems, one hair wide, under the marks. */
  lines: [number, number, number, number][];
  /** The marks this picture is about; left out, each keeps its own ink. */
  lead?: ReadonlySet<number>;
  /** The mark the step is about, ringed. */
  mark?: number;
  /** Moves the marks with time (seconds); left out, the figure rests. */
  live?: (seconds: number, out: Float32Array) => void;
  /** Drawn under the marks, and how many seconds that takes. */
  under?: (view: View) => void;
  seconds?: number;
  /** Marks are honeycomb cells here; left out, they are dots. */
  cells?: boolean;
  /** A number in pixel alloy stands here; its marks may be the plates. */
  alloy?: { x: number; y: number; w: number; h: number; marks: boolean };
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
/** Which group a picture is about, by its place; false for none. */
interface About {
  lead?: number | false;
}

/** A cell's height as a share of its place: a hairline stays between two. */
const FILL = 0.88;
/** From one honeycomb column to the next, for a cell one high. */
const STEP = Math.sqrt(3) / 2;
/** Every other column of a honeycomb stands half a cell lower. */
const shift = (column: number) => (Math.abs(column) % 2 ? 0.25 : -0.25);
export const count = (n: number) => n.toLocaleString("en-US");
const sum = (groups: readonly Group[]) =>
  groups.reduce((most, group) => Math.max(most, group.members.length), 0);
const largest = (groups: readonly Group[]) =>
  groups.reduce(
    (best, g, i) =>
      g.members.length > groups[best].members.length ? i : best,
    0,
  );
export const blank = (n: number): Figure => ({
  spots: new Float32Array(n * 4),
  labels: [],
  lines: [],
});
/** Rough width of a label at 13px. */
export const textWidth = (text: string) => text.length * 7.4;

/** The lines a name takes in a column this wide, broken between words. */
function wrapped(text: string, room: number) {
  let [lines, used] = [1, 0];
  for (const word of text.split(" ")) {
    const wide = (word.length + 1) * 7.6;
    if (used && used + wide - 8 > room) [lines, used] = [lines + 1, 0];
    used += wide;
  }
  return lines;
}

/**
 * The columns of a list: names on the left, the drawing, then the numbers
 * right-aligned on the far edge. A phone has no room for long names beside a
 * drawing: there a name and its number take the line above it.
 */
function ledger(
  names: readonly string[],
  values: readonly string[],
  area: Area,
  high: number,
) {
  const longest = Math.max(...names.map(textWidth));
  const last = Math.max(26, ...values.map(textWidth)) + 14;
  const above = area.phone && longest > 104 && high >= 30 ? 20 : 0;
  const first = above
    ? 0
    : Math.min(longest + 22, area.phone ? 128 : 290, area.w * 0.42);
  return {
    above,
    /** Where the drawing starts, and how wide it may be. */
    left: area.x + first,
    room: area.w - first - (above ? 4 : last),
    name: (middle: number) => ({
      x: area.x,
      y: above ? middle - high / 2 + 14 : middle,
      max: above ? area.w - last : first - 14,
    }),
    value: (middle: number) => ({
      x: area.x + area.w,
      y: above ? middle - high / 2 + 14 : middle,
      align: "end" as const,
      text: "",
    }),
  };
}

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

/** A rule over every row, and one that closes the list. */
function ruled(figure: Figure, area: Area, high: number, many: number) {
  for (let r = 0; r <= many; r += 1)
    figure.lines.push([
      area.x,
      area.y + high * r,
      area.x + area.w,
      area.y + high * r,
    ]);
}

/** Upright columns on one baseline: change over time, or a few states. */
export const columns =
  (
    groups: readonly Group[],
    {
      cap = 34,
      every = 1,
      mark,
      lead = largest(groups),
    }: About & {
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
    // A low skyline stands in the middle of its room, not at its foot.
    const base = area.y + 42 + room - (room - tall(most, pitch)) * 0.4;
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
      const shared = { members: group.members, align: "middle" } as const;
      if (slot >= 34 || named)
        figure.labels.push({
          ...shared,
          x: centre,
          y: base - high - 18,
          text: "",
          value: group.value ?? count(group.members.length),
        });
      if (named)
        figure.labels.push({
          ...shared,
          go: group.go,
          x: centre,
          y: wraps ? base + 12 : base + 24,
          text: group.label,
          max: slot * every - 2,
          tone: wraps ? "wrap" : undefined,
        });
    });
    figure.mark = mark;
    if (lead !== false) figure.lead = new Set(groups[lead]?.members);
    return rest(figure, area);
  };

/** Columns like a skyline; a narrow screen reads them as rows. */
export const skyline =
  (groups: readonly Group[], options: About & { cap?: number } = {}): Draw =>
  (area, n) =>
    (area.phone || area.h < 380
      ? rows(groups, options)
      : columns(groups, options))(area, n);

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

/** A ruled list, a strip of cells for each name: comparing sizes. */
export const rows =
  (
    groups: readonly Group[],
    { cap = 26, lead = 0 }: About & { cap?: number } = {},
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const high = Math.min(area.phone ? 92 : 76, area.h / groups.length);
    const said = groups.map((g) => g.value ?? count(g.members.length));
    const { above, left, room, name, value } = ledger(
      groups.map((g) => g.label),
      said,
      area,
      high,
    );
    const most = sum(groups);
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 8; d += 1) {
      const p = Math.min(
        cap,
        ((high - above) * (above ? 0.9 : 0.72)) / (d + 0.5),
        room / (Math.ceil(most / d) * STEP + 0.3),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    ruled(figure, area, high, groups.length);
    groups.forEach((group, g) => {
      const middle = area.y + high * (g + 0.5);
      const y = middle + (above ? above / 2 + 1 : 0);
      strip(figure, group.members, left, y, deep, pitch);
      figure.labels.push(
        {
          ...name(middle),
          text: group.label,
          go: group.go,
          members: group.members,
        },
        { ...value(middle), value: said[g], members: group.members },
      );
    });
    if (lead !== false) figure.lead = new Set(groups[lead]?.members);
    return rest(figure, area);
  };

/** Hives, one per group, the largest in the middle. */
export const clouds =
  (
    groups: readonly Group[],
    { cap = 26, lead = largest(groups) }: About & { cap?: number } = {},
  ): Draw =>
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
          Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r + 10 / pitch &&
          under(a, b) &&
          under(b, a) &&
          (Math.abs(a.x - b.x) > a.w + b.w ||
            Math.abs(a.y + a.r - b.y - b.r) > line)
        );
      };
      placed = [];
      for (const group of order) {
        const r = 0.6 * Math.sqrt(group.members.length) + 0.4;
        const w = (textWidth(`${group.label} ${said(group)}`) + 16) / 2 / pitch;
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
    for (const { x, y, r, group } of placed) {
      const X = cx + x * pitch;
      const Y = cy + y * pitch;
      hive(group.members.length, pitch / 2).forEach(({ u, v }, i) =>
        put(figure, group.members[i], X + v, Y + u, pitch * FILL),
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
    if (lead !== false) figure.lead = new Set(groups[lead]?.members);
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

/** A few cells with their names written out, under a heading each. */
export const list =
  (
    groups: readonly { label: string; items: readonly Item[] }[],
    { lead = 0 }: About = {},
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    if (lead !== false)
      figure.lead = new Set(groups[lead]?.items.map((item) => item.index));
    const more = groups.some((g) => g.items.some((item) => item.more));
    const add = (
      item: Item,
      x: number,
      y: number,
      side: number,
      wide: number,
    ) => {
      const inset = side * 1.16 + 12;
      const members = [item.index];
      put(figure, item.index, x + side * 0.58, y, side);
      figure.labels.push({
        x: x + inset,
        y,
        text: item.label,
        more: item.more,
        max:
          wide -
          inset -
          (item.value && !item.more ? textWidth(item.value) + 14 : 0),
        tone: "item",
        go: item.go,
        members,
        quiet: true,
      });
      if (item.value)
        figure.labels.push({
          x: x + wide,
          y,
          align: "end",
          text: "",
          value: item.value,
          members,
          quiet: true,
        });
    };
    if (area.phone) {
      const lines = groups.reduce((all, g) => all + g.items.length + 1.3, 0);
      const step = Math.min(more ? 62 : 44, area.h / lines);
      let y = area.y + step / 2;
      for (const group of groups) {
        figure.labels.push({ x: area.x, y, text: group.label, tone: "head" });
        y += step;
        for (const item of group.items) {
          const rule = y - step / 2;
          figure.lines.push([area.x, rule, area.x + area.w, rule]);
          add(item, area.x, y, Math.min(18, step * 0.5), area.w);
          y += step;
        }
        y += step * 0.3;
      }
      return rest(figure, area);
    }
    const slot = (area.w + 44) / groups.length;
    const most = Math.max(...groups.map((g) => g.items.length));
    const step = Math.min(more ? 84 : 54, (area.h - 40) / Math.max(1, most));
    const side = Math.min(more ? 26 : 20, step * 0.5);
    groups.forEach((group, g) => {
      const x = area.x + slot * g;
      const wide = slot - 44;
      figure.labels.push({ x, y: area.y + 12, text: group.label, tone: "head" });
      for (let r = 0; r <= group.items.length; r += 1)
        figure.lines.push([
          x,
          area.y + 40 + step * r,
          x + wide,
          area.y + 40 + step * r,
        ]);
      group.items.forEach((item, i) =>
        add(item, x, area.y + 40 + step * (i + 0.5), side, wide),
      );
    });
    return rest(figure, area);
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
 * A ranked list whose rules are its bars: the line under each name runs as
 * far as its value, and the mark stands where it ends.
 */
export const stems =
  (
    items: readonly Stem[],
    {
      min = 0,
      max,
      ticks = [],
      mark,
      ranked = false,
    }: {
      min?: number;
      max: number;
      ticks?: readonly { at: number; label: string }[];
      mark?: number;
      /** They stand in order: say their places, ties sharing one. */
      ranked?: boolean;
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    const high = Math.min(78, (area.h - 34) / items.length);
    const side = area.phone ? 11 : 12;
    const room = area.w - side;
    const at = (value: number) => area.x + portion(value, min, max) * room;
    const foot = area.y + high * items.length;
    for (const tick of ticks) {
      const x = at(tick.at);
      figure.lines.push([x, area.y, x, foot + 6]);
      figure.labels.push({
        x,
        y: foot + 20,
        align: tick.at === min ? "start" : tick.at === max ? "end" : "middle",
        text: tick.label,
        tone: "axis",
      });
    }
    const start = at(Math.max(min, 0));
    const runs = items.map((item, i) => ({
      index: item.index,
      x: at(item.at),
      y: area.y + high * (i + 1) - side / 2,
    }));
    figure.seconds = 0.7;
    figure.under = ({ ink, fade, t, color }) => {
      for (const run of runs) {
        ink.fillStyle = REST;
        fade(0.4);
        ink.fillRect(area.x, run.y - 0.5, area.w, 1);
        ink.fillStyle = color(run.index);
        fade(1);
        const now = start + (run.x - start) * settle(t);
        ink.fillRect(Math.min(start, now), run.y - 1, Math.abs(now - start), 2);
      }
    };
    items.forEach((item, i) => {
      const { x, y } = runs[i];
      const place = items.findIndex((other) => other.at === item.at) + 1;
      const above = y - Math.min(20, high * 0.36);
      const members = [item.index];
      const value = textWidth(item.value) + 16;
      put(figure, item.index, x, y, side);
      figure.labels.push(
        {
          x: area.x,
          y: above,
          rank: ranked ? String(place).padStart(2, "0") : undefined,
          text: item.label,
          max: area.w - value,
          go: item.go,
          members,
        },
        {
          x: area.x + area.w,
          y: above,
          align: "end",
          text: "",
          value: item.value,
          members,
        },
      );
    });
    figure.mark = mark;
    figure.lead = new Set([mark ?? items[0]?.index]);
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
 * Each mark on the day its model came out, at the score it was given. A line
 * steps up (or down, where less is better) with the best score so far; the
 * marks that moved it are what the picture is about.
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
    const side = area.phone ? 11 : 13;
    const names = Math.max(...ticks.map((t) => textWidth(t.label)), 0) + 12;
    const left = area.x + names;
    const room = area.w - names - side;
    const foot = area.y + area.h - 32;
    const tall = foot - area.y;
    const x = (day: number) =>
      left + side + clamp(portion(day, from, to)) * (room - side);
    const y = (at: number) =>
      foot - side - portion(at, low, high) * (tall - side * 2 - 14);
    const end = area.x + area.w;
    for (const tick of ticks) {
      const line = y(tick.at);
      figure.lines.push([left, line, end, line]);
      figure.labels.push({
        x: left - 12,
        y: line,
        align: "end",
        text: tick.label,
        tone: "axis",
      });
    }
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
    const runs = steps.map((step, i) => ({
      x1: x(step.day),
      x2: i + 1 < steps.length ? x(steps[i + 1].day) : end,
      y: y(step.at),
    }));
    // A name that moved the best so far chooses its place first, then the
    // newest; the score stands beside it where there is room for both.
    const led = (s: Moment) =>
      steps.some((step) => step.day === s.day && step.at === s.at);
    figure.lead = new Set(spots.filter(led).map((s) => s.index));
    const order = [...spots].sort(
      (a, b) => Number(led(b)) - Number(led(a)) || b.day - a.day,
    );
    const places = placeNames(
      order.map((s) => ({
        x: s.x,
        y: s.y,
        widths: [`${s.label} ${s.value}`, s.label].map((w) => textWidth(w) + 8),
      })),
      {
        inside: {
          x1: left - 4,
          x2: end,
          y1: area.y - 14,
          y2: foot + 6,
        },
        lines: runs.map((r): Box => ({ x1: r.x1, x2: r.x2, y1: r.y, y2: r.y })),
        reach: side / 2 + 5,
        high: 20,
      },
    );
    order.forEach((s, i) => {
      put(figure, s.index, s.x, s.y, side);
      const place = places[i];
      if (!place) return;
      figure.labels.push({
        x: place.x,
        y: place.y,
        align: place.align,
        text: s.label,
        value: place.fit ? undefined : s.value,
        go: s.go,
        members: [s.index],
      });
    });
    figure.seconds = 0.9;
    figure.under = ({ ink, fade, t, color }) => {
      const front = left + settle(t) * (end - left);
      ink.strokeStyle = REST;
      ink.lineWidth = 1;
      fade(0.9);
      ink.beginPath();
      ink.moveTo(left, Math.round(foot) + 0.5);
      ink.lineTo(end, Math.round(foot) + 0.5);
      // A notch on the axis for every day something came out.
      for (const s of spots) {
        ink.moveTo(Math.round(s.x) + 0.5, foot);
        ink.lineTo(Math.round(s.x) + 0.5, foot - 6);
      }
      ink.stroke();
      if (!runs.length) return;
      ink.strokeStyle = color(order[0].index);
      ink.lineWidth = 1.5;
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
    figure.mark = mark;
    return rest(figure, area);
  };

export interface Lane {
  label: string;
  items: readonly { index: number; label: string; at: number; go?: StoryGo }[];
}

/** One lane per maker, each mark on its own day; the newest day leads. */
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
      area.phone ? 128 : 220,
    );
    const left = area.x + names;
    const high = Math.min(46, (area.h - 30) / all.length);
    const side = Math.min(area.phone ? 11 : 13, high * 0.6);
    const room = area.w - names - side * 5;
    const at = (day: number) => left + portion(day, min, max) * room;
    const foot = area.y + high * all.length;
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
    ruled(figure, area, high, all.length);
    const newest = Math.max(...all.flatMap((l) => l.items.map((i) => i.at)));
    figure.lead = new Set(
      all.flatMap((lane) =>
        lane.items.filter((item) => item.at === newest).map((i) => i.index),
      ),
    );
    all.forEach((lane, l) => {
      const y = area.y + high * (l + 0.5);
      figure.labels.push({
        x: area.x,
        y,
        text: lane.label,
        max: names - 12,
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
 * Linked steps, left to right: a plan, or one benchmark's versions. A step
 * number in `at`: the links up to it are drawn through, the others dashed.
 */
export const chain =
  (steps: readonly Step[], { at }: { at?: number } = {}): Draw =>
  (area, n) => {
    const figure = blank(n);
    const last = Math.max(...steps.map((s) => s.column)) || 1;
    // Too narrow for names side by side: the steps run top to bottom.
    const down = area.phone || area.w / (last + 1) < 100;
    const spot = steps.map((step, i) => {
      if (down)
        return {
          x: area.x + 14 + (step.lane + 1) * 26,
          y: area.y + ((i + 0.5) * area.h) / steps.length,
        };
      return {
        x: area.x + 60 + (step.column / last) * (area.w - 120),
        y: area.y + area.h * (0.42 + step.lane * 0.24),
      };
    });
    // On a phone every name starts right of the last lane, clear of the links.
    const edge = area.x + 14 + (Math.max(...steps.map((s) => s.lane)) + 1) * 26;
    const size = down ? 15 : 18;
    const links: { from: number; to: number; path: number[][] }[] = [];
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
        x: down ? edge + 24 : x,
        y: down ? y : y + size / 2 + 14,
        align: down ? "start" : "middle",
        text: step.label,
        value: step.value,
        max: down ? area.x + area.w - edge - 24 : (area.w - 40) / (last + 1),
        tone: down ? "item" : "wrap",
        go: step.go,
        members: [step.index],
      });
    });
    figure.seconds = 0.8;
    figure.under = ({ ink, fade, t, color }) => {
      links.forEach(({ from, to, path }) => {
        const sent = at !== undefined && to <= at;
        const waits = at !== undefined && !sent;
        const reach = settle(t * links.length - from);
        ink.strokeStyle = sent ? color(steps[to].index) : REST;
        ink.lineWidth = sent ? 1.5 : 1;
        ink.setLineDash(waits ? [2, 5] : []);
        fade(1);
        ink.beginPath();
        ink.moveTo(path[0][0], path[0][1]);
        let far =
          reach *
          path
            .slice(1)
            .reduce(
              (all, [x, y], i) =>
                all + Math.abs(x - path[i][0]) + Math.abs(y - path[i][1]),
              0,
            );
        for (let i = 1; i < path.length && far > 0; i += 1) {
          const [[x1, y1], [x2, y2]] = [path[i - 1], path[i]];
          const long = Math.abs(x2 - x1) + Math.abs(y2 - y1);
          const u = long ? Math.min(1, far / long) : 1;
          ink.lineTo(x1 + (x2 - x1) * u, y1 + (y2 - y1) * u);
          far -= long;
        }
        ink.stroke();
      });
      ink.setLineDash([]);
    };
    if (at === undefined) figure.lead = new Set([steps.at(-1)!.index]);
    return rest(figure, area);
  };

/** Two questions at once: rows down, columns across, cells where they meet. */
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
    const high = Math.min(
      92,
      (area.h - (tall ? widest + 10 : two ? 34 : 30)) / down.length,
    );
    const { above, left, name } = ledger(
      down.map((d) => d.label),
      [],
      area,
      high,
    );
    const slot = (area.x + area.w - left) / across.length;
    const most = Math.max(...down.flatMap((d) => d.cells.map((c) => c.length)));
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 6; d += 1) {
      const p = Math.min(
        18,
        ((high - above) * 0.8) / (d + 0.5),
        (slot * 0.88) / (Math.ceil(most / d) * STEP + 0.3),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    ruled(figure, area, high, down.length);
    down.forEach((row, r) => {
      const middle = area.y + high * (r + 0.5);
      figure.labels.push({
        ...name(middle),
        text: row.label,
        go: row.go,
        members: row.cells.flat(),
        quiet: true,
      });
      row.cells.forEach((members, c) =>
        strip(
          figure,
          members,
          left + slot * c,
          middle + (above ? above / 2 + 1 : 0),
          deep,
          pitch,
        ),
      );
    });
    across.forEach((column, c) =>
      figure.labels.push({
        x: left + slot * c,
        y:
          area.y +
          high * down.length +
          (tall ? 8 : two ? 12 + (c % 2) * 13 : 18),
        text: column.label,
        tone: tall ? "tall" : "axis",
        max: tall ? undefined : (two ? 2 : 1) * slot - 2,
        members: down.flatMap((row) => row.cells[c] ?? []),
      }),
    );
    figure.lead = new Set(down.flatMap((row) => row.cells[0] ?? []));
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
    let pitch = area.phone ? 22 : 34;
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
    for (const tick of ticks) {
      const x = at(tick.at);
      figure.lines.push([x, foot + 4, x, foot + 10]);
      figure.labels.push({
        x,
        y: foot + 22,
        align: "middle",
        text: tick.label,
        tone: "axis",
      });
    }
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
    figure.lead = new Set(named.map((item) => item.index));
    return rest(figure, area);
  };

/** One mark that says what it is. */
export interface Call {
  index: number;
  text: string;
  value?: string;
  go?: StoryGo;
}

/** One, two or three results, each a large number over its name. */
export const heroes =
  (items: readonly (Item & { value: string })[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const high = Math.min(area.phone ? 150 : 178, area.h / items.length);
    const top = area.y + (area.h - high * items.length) / 2;
    items.forEach((item, i) => {
      const y = top + high * i;
      const said = { go: item.go, members: [item.index] };
      figure.lines.push([area.x, y, area.x + area.w, y]);
      put(figure, item.index, area.x + 6, y + high * 0.76, 11);
      figure.labels.push(
        {
          ...said,
          x: area.x,
          y: y + high * 0.42,
          text: "",
          value: item.value,
          tone: "score",
        },
        {
          ...said,
          x: area.x + 24,
          y: y + high * 0.76,
          text: item.label,
          max: area.w - 24,
          tone: "item",
        },
      );
    });
    const foot = top + high * items.length;
    figure.lines.push([area.x, foot, area.x + area.w, foot]);
    figure.lead = new Set(items.map((item) => item.index));
    return rest(figure, area);
  };

/** One cell by itself: a record that is still waiting for its first number. */
export const alone =
  (label: string): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const side = area.phone ? 72 : 96;
    const [x, y] = [area.x + area.w / 2, area.y + area.h * 0.42];
    put(figure, 0, x, y, side);
    figure.labels.push({
      x,
      y: y + side / 2 + 28,
      align: "middle",
      text: label,
      members: [0],
    });
    return rest(figure, area);
  };
