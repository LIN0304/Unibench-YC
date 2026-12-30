/*
 * The simple pages draw with one cell per real record. Every figure here only
 * decides where the same cells stand, so one picture can turn into the next,
 * and a cell keeps its colour on the way. Cells stand on a corner, as in the
 * Pulse film. Pure functions of the data and the room they get.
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
  /** The company whose mark stands before the words. */
  maker?: string;
  align?: "start" | "middle" | "end";
  /** The widest the words may run before they are cut with an ellipsis. */
  max?: number;
  /** "item" reads as a line of its own, "wrap" may take two, "tall" runs
   * down, "score" is a number set large. */
  tone?: "head" | "axis" | "item" | "wrap" | "two" | "tall" | "score";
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
}
/** A cell of the picture's own: it measures, and stands for no record. */
export interface Extra {
  x: number;
  y: number;
  side: number;
  ink: string;
  alpha?: number;
  hollow?: boolean;
  /** Full this far, from below. */
  level?: number;
  square?: boolean;
  /** It belongs to this record. */
  of?: number;
  /** It looks just like it, not a shade darker. */
  same?: boolean;
}

export interface Figure {
  /** x, y, side, alpha for each mark, in the story's order. */
  spots: Float32Array;
  labels: Label[];
  /** x1, y1, x2, y2: rules, axes and stems, one hair wide, under the marks. */
  lines: [number, number, number, number][];
  /** The marks this picture is about: their names stand out. */
  lead?: ReadonlySet<number>;
  /** Colours the marks wear in this picture only. */
  inks?: ReadonlyMap<number, string>;
  /** The mark the step is about, framed. */
  mark?: number;
  /** Moves the marks with time (seconds); left out, the figure rests. */
  live?: (seconds: number, out: Float32Array) => void;
  /** The marks lie on a ball, and face away from its middle. */
  ball?: { x: number; y: number; r: number };
  /** Drawn under the marks, and how many seconds that takes. */
  under?: (view: View) => void;
  seconds?: number;
  /** Marks that are full only this far. */
  levels?: Map<number, number>;
  /** Cells beside the marks, and where they go on to once they stand. */
  extra?: Extra[];
  next?: Extra[];
  /** Written on the cells. */
  words?: { x: number; y: number; text: string; size: number; ink: string }[];
  /** The marks are square plates here: the pixels of a number. */
  square?: boolean;
  /** The mark a place belongs to, where that is more than the mark itself. */
  hit?: (x: number, y: number) => number | undefined;
}

/** Which cells of a group stand first: those of one colour stand together. */
export type Order = (index: number) => number;
export type Draw = (area: Area, n: number, order?: Order) => Figure;
/** The groups with their cells in that order. */
export const sorted = (groups: readonly Group[], order?: Order): Group[] =>
  groups.map((group) => ({
    ...group,
    members: order
      ? [...group.members].sort((a, b) => order(a) - order(b))
      : group.members,
  }));

export interface Group {
  label: string;
  members: readonly number[];
  /** Said beside the label in place of the count. */
  value?: string;
  go?: StoryGo;
  /** The company it is. */
  maker?: string;
  /** Its cells' colour in this picture; left out, each keeps its own. */
  ink?: string;
}

/** A cell's width as a share of its place: a hairline stays between two. */
export const FILL = 0.92;
/** From one honeycomb row to the next, for a cell one wide. */
export const STEP = Math.sqrt(3) / 2;
/** The height of a cell one wide, corner to corner. */
export const TALL = 2 / Math.sqrt(3);
/** So wide is a company's mark before a name, with its gap. */
const MARK = 23;
/** The place a scale has not reached. */
export const EMPTY = "#4a3f36";
/** Every group's own colour, where it has one. */
const wear = (figure: Figure, groups: readonly Group[]) => {
  if (groups.some((group) => group.ink))
    figure.inks = new Map(
      groups.flatMap(({ ink, members }) =>
        ink ? members.map((index) => [index, ink] as const) : [],
      ),
    );
};
export const count = (n: number) => n.toLocaleString("en-US");
const sum = (groups: readonly Group[]) =>
  groups.reduce((most, group) => Math.max(most, group.members.length), 0);
export const blank = (n: number): Figure => ({
  spots: new Float32Array(n * 4),
  labels: [],
  lines: [],
});
/** Rough width of a label at 13px. */
export const textWidth = (text: string) => text.length * 7.4;
/** The same for a name with its company's mark before it. */
const nameWidth = ({ label, maker }: { label: string; maker?: string }) =>
  textWidth(label) + (maker ? MARK : 0);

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
  names: readonly { label: string; maker?: string }[],
  values: readonly string[],
  area: Area,
  high: number,
) {
  const longest = Math.max(...names.map(nameWidth));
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

/** How high `many` cells stand, so many side by side; in cells' widths. */
const tall = (many: number, across: number) =>
  across > 1
    ? (Math.ceil(many / across) - 1) * STEP + TALL
    : Math.max(1, many) * TALL;
/** The place of one of them, from the foot of the middle of its column. */
export const stacked = (i: number, across: number) => {
  const row = Math.floor(i / across);
  return across > 1
    ? {
        x: (i % across) + (row % 2) / 2 - across / 2 + 0.25,
        y: row * STEP + TALL / 2,
      }
    : { x: 0, y: (row + 0.5) * TALL };
};

/** Upright columns on one baseline: change over time, or a few states. */
export const columns =
  (
    all: readonly Group[],
    {
      cap = 34,
      every = 1,
      mark,
      lead,
    }: {
      cap?: number;
      /** Name every nth column when they stand too close for all of them. */
      every?: number;
      mark?: number;
      /** The column whose name stands out. */
      lead?: number;
    } = {},
  ): Draw =>
  (area, n, order) => {
    const figure = blank(n);
    const groups = sorted(all, order);
    const slot = area.w / groups.length;
    const most = sum(groups);
    // Names too long for their column all wrap, and get the lines they need.
    const wraps = groups.some(
      (g) =>
        textWidth(g.label) > slot * every + 4 &&
        slot * every > 40 &&
        g.label.includes(" ") &&
        !/^\d/.test(g.label),
    );
    // Too close for all of them: every second one, counted from the last.
    const skip = wraps
      ? every
      : Math.max(
          every,
          Math.ceil(
            (Math.max(...groups.map((g) => textWidth(g.label))) + 4) / slot,
          ),
        );
    const lines = wraps
      ? Math.max(...groups.map((g) => wrapped(g.label, slot * every - 2)))
      : 1;
    const room = area.h - 56 - lines * 20;
    let pitch = cap;
    let across = 1;
    for (; pitch > 2.6; pitch -= 0.2) {
      const fit = (slot * 0.84) / pitch;
      across = fit < 2.5 ? Math.floor(Math.min(1, fit)) : Math.floor(fit - 0.5);
      if (across >= 1 && tall(most, across) * pitch <= room) break;
    }
    across = Math.max(1, across);
    // A low skyline stands in the middle of its room, not at its foot.
    const base = area.y + 42 + room - (room - tall(most, across) * pitch) * 0.4;
    figure.lines.push([area.x, base + 6, area.x + area.w, base + 6]);
    groups.forEach((group, g) => {
      const wide = Math.min(across, Math.max(1, group.members.length));
      const centre = area.x + slot * (g + 0.5);
      group.members.forEach((index, i) => {
        const { x, y } = stacked(i, wide);
        put(figure, index, centre + x * pitch, base - y * pitch, pitch * FILL);
      });
      const high = tall(group.members.length, wide) * pitch;
      const named = (groups.length - 1 - g) % skip === 0;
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
          maker: wraps ? undefined : group.maker,
          x: centre,
          y: wraps ? base + 12 : base + 24,
          text: group.label,
          max: slot * skip - 2,
          tone: wraps ? "wrap" : undefined,
        });
    });
    figure.mark = mark;
    if (lead !== undefined) figure.lead = new Set(groups[lead]?.members);
    wear(figure, groups);
    return rest(figure, area);
  };

/** Columns like a skyline; a narrow screen reads them as rows. */
export const skyline =
  (groups: readonly Group[], options: { cap?: number } = {}): Draw =>
  (area, n, order) =>
    (area.phone || area.h < 380
      ? rows(groups, options)
      : columns(groups, options))(area, n, order);

/** How wide a lying strip is, in cells. */
const long = (many: number, deep: number) =>
  Math.ceil(many / deep) + (deep > 1 && many > 1 ? 0.5 : 0);
/** A lying strip of honeycomb, filled column by column from its left end. */
function strip(
  figure: Figure,
  members: readonly number[],
  left: number,
  y: number,
  deep: number,
  pitch: number,
) {
  members.forEach((index, i) => {
    const row = i % deep;
    put(
      figure,
      index,
      left + (Math.floor(i / deep) + 0.5 + (row % 2) / 2) * pitch,
      y + (row - (deep - 1) / 2) * STEP * pitch,
      pitch * FILL,
    );
  });
}

/** A ruled list, a strip of cells for each name: comparing sizes. */
export const rows =
  (all: readonly Group[], { cap = 26 }: { cap?: number } = {}): Draw =>
  (area, n, order) => {
    const figure = blank(n);
    const groups = sorted(all, order);
    const high = Math.min(area.phone ? 92 : 76, area.h / groups.length);
    const said = groups.map((g) => g.value ?? count(g.members.length));
    const { above, left, room, name, value } = ledger(groups, said, area, high);
    const most = sum(groups);
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 8; d += 1) {
      const p = Math.min(
        cap,
        ((high - above) * (above ? 0.9 : 0.78)) / ((d - 1) * STEP + TALL),
        room / long(most, d),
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
          maker: group.maker,
          go: group.go,
          members: group.members,
        },
        { ...value(middle), value: said[g], members: group.members },
      );
    });
    wear(figure, groups);
    return rest(figure, area);
  };

/** Hives, one per group, the largest in the middle. */
export const clouds =
  (all: readonly Group[], { cap = 26 }: { cap?: number } = {}): Draw =>
  (area, n, order) => {
    const figure = blank(n);
    const groups = sorted(all, order).sort(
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
      for (const group of groups) {
        const r = 0.6 * Math.sqrt(group.members.length) + 0.4;
        const w =
          (nameWidth(group) + textWidth(` ${said(group)}`) + 16) / 2 / pitch;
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
      // Filled round like a clock: those of one colour stand in one sector.
      const turn = ({ u, v }: { u: number; v: number }) =>
        (Math.atan2(u, -v) + Math.PI * 2) % (Math.PI * 2);
      hive(group.members.length, pitch / 2)
        .sort((a, b) => turn(a) - turn(b))
        .forEach(({ u, v }, i) =>
          put(figure, group.members[i], X + u, Y + v, pitch * FILL),
        );
      figure.labels.push({
        x: X,
        y: Y + r * pitch + 12,
        align: "middle",
        text: group.label,
        maker: group.maker,
        value: said(group),
        go: group.go,
        members: group.members,
      });
    }
    wear(figure, groups);
    return rest(figure, area);
  };

export interface Item {
  index: number;
  label: string;
  /** A second, quieter line under the name. */
  more?: string;
  maker?: string;
  value?: string;
  go?: StoryGo;
}

/**
 * Names under a heading each. The heading carries the group's own cells, so
 * the lines below stay plain text.
 */
export const list =
  (groups: readonly { label: string; items: readonly Item[] }[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const more = groups.some((g) => g.items.some((item) => item.more));
    const most = Math.max(1, ...groups.map((g) => g.items.length));
    const slot = (area.w + 44) / groups.length;
    const wide = area.phone ? area.w : slot - 44;
    const side = area.phone ? 21 : 24;
    // At the heading's far end, or on a line of their own under it.
    const beside = groups.every(
      ({ label, items }) =>
        items.length * side + textWidth(label) * 1.2 + 24 <= wide,
    );
    const pitch = Math.min(side, wide / most);
    const under = beside || area.phone ? 0 : 34;
    const head = (
      label: string,
      items: readonly Item[],
      x: number,
      y: number,
    ) => {
      figure.labels.push({ x, y, text: label, tone: "head" });
      const own = under
        ? pitch
        : Math.min(side, (wide - textWidth(label) * 1.2 - 24) / items.length);
      const left = under ? x : x + wide - items.length * own;
      items.forEach((item, i) =>
        put(figure, item.index, left + (i + 0.5) * own, y + under, own * FILL),
      );
    };
    const add = (item: Item, x: number, y: number) => {
      const members = [item.index];
      const value = item.value && !item.more ? textWidth(item.value) + 14 : 0;
      figure.labels.push({
        ...{ x, y, text: item.label, more: item.more, maker: item.maker },
        ...{ max: wide - value, tone: "item", go: item.go, members },
        quiet: true,
      });
      if (item.value)
        figure.labels.push({
          ...{ x: x + wide, y, align: "end", text: "", value: item.value },
          ...{ members, quiet: true },
        });
    };
    if (area.phone) {
      const lines = groups.reduce((all, g) => all + g.items.length + 1.4, 0);
      const step = Math.min(more ? 62 : 44, area.h / lines);
      let y = area.y + step / 2;
      for (const { label, items } of groups) {
        head(label, items, area.x, y);
        for (const item of items) {
          y += step;
          const rule = y - step / 2;
          figure.lines.push([area.x, rule, area.x + area.w, rule]);
          add(item, area.x, y);
        }
        y += step * 1.4;
      }
      return rest(figure, area);
    }
    const step = Math.min(more ? 84 : 54, (area.h - 40 - under) / most);
    groups.forEach(({ label, items }, g) => {
      const x = area.x + slot * g;
      const top = area.y + 40 + under;
      head(label, items, x, area.y + 12);
      for (let r = 0; r <= items.length; r += 1)
        figure.lines.push([x, top + step * r, x + wide, top + step * r]);
      items.forEach((item, i) => add(item, x, top + step * (i + 0.5)));
    });
    return rest(figure, area);
  };

/**
 * A ranked list of counts: for every one a cell. The first is the record
 * itself; the others are its own too, and open the same page.
 */
export const tally =
  (items: readonly (Item & { many: number })[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const high = Math.min(area.phone ? 78 : 64, area.h / items.length);
    const most = Math.max(...items.map((item) => item.many));
    const said = items.map((item) => item.value ?? count(item.many));
    const { above, left, room, name, value } = ledger(items, said, area, high);
    const pitch = Math.min(
      34,
      ((high - above) * 0.86) / TALL,
      room / Math.max(most, 1),
    );
    ruled(figure, area, high, items.length);
    figure.extra = [];
    items.forEach((item, i) => {
      const middle = area.y + high * (i + 0.5);
      const y = middle + (above ? above / 2 + 1 : 0);
      const members = [item.index];
      const place = (k: number) => left + (k + 0.5) * pitch;
      put(figure, item.index, place(0), y, pitch * FILL);
      for (let k = 1; k < item.many; k += 1)
        figure.extra!.push({
          ...{ x: place(k), y, side: pitch * FILL },
          ...{ ink: "", of: item.index, same: true },
        });
      figure.labels.push(
        {
          ...{ ...name(middle), text: item.label, maker: item.maker },
          ...{ go: item.go, members },
        },
        { ...value(middle), value: said[i], members },
      );
    });
    return rest(figure, area);
  };

/** The line of the best so far, whoever holds it. */
const BEST = "#ffe0c4";
/** Where a value stands between the ends of its scale. */
const portion = (value: number, min: number, max: number) =>
  (value - min) / (max - min);

export interface Stem {
  index: number;
  label: string;
  maker?: string;
  at: number;
  value: string;
  go?: StoryGo;
}

/** The painters have room for this many cells. */
const MOST = 2080;
/**
 * A ranked list of bars, each laid from cells along one scale. The large cell
 * at a bar's end is the result itself; it stands exactly at its value.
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
    const high = Math.min(area.phone ? 92 : 84, (area.h - 34) / items.length);
    // Three rows of honeycomb to a bar, or fewer where they would be dust.
    const thick = Math.min(30, high * 0.38);
    const spare = MOST - items.length;
    let [deep, pitch] = [1, Math.max(8, (area.w * items.length) / spare)];
    for (let d = 3; d > 1; d -= 1) {
      const p = thick / ((d - 1) * STEP + TALL);
      if (p < 7.6 || (area.w / p) * d * items.length > spare) continue;
      [deep, pitch] = [d, p];
      break;
    }
    const side = Math.min(thick, 26);
    const room = area.w - side;
    const at = (value: number) =>
      area.x + side / 2 + portion(value, min, max) * room;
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
    // The whole scale lies there, and a bar fills its share of it.
    const across = Math.floor(area.w / pitch - (deep > 1 ? 0.5 : 0));
    const step = area.w / (across + (deep > 1 ? 0.5 : 0));
    const start = min < 0 ? at(0) : -Infinity;
    figure.extra = [];
    items.forEach((item, i) => {
      const x = at(item.at);
      const y = area.y + high * (i + 1) - thick * 0.62;
      for (let k = 0; k < across * deep; k += 1) {
        const row = k % deep;
        const place =
          area.x + (Math.floor(k / deep) + 0.5 + (row % 2) / 2) * step;
        if (Math.abs(place - x) < (side + step * 0.7) / 2) continue;
        const full = place < x === place >= start;
        figure.extra!.push({
          ...{ x: place, y: y + (row - (deep - 1) / 2) * STEP * step },
          ...{ side: step * FILL, of: item.index },
          ...{ ink: full ? "" : EMPTY, hollow: !full },
        });
      }
      const place = items.findIndex((other) => other.at === item.at) + 1;
      const above = y - Math.max(thick * 0.5 + 13, high * 0.42);
      const members = [item.index];
      const value = textWidth(item.value) + 16;
      put(figure, item.index, x, y, side * 1.12);
      figure.labels.push(
        {
          x: area.x,
          y: above,
          rank: ranked ? String(place).padStart(2, "0") : undefined,
          text: item.label,
          maker: item.maker,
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
    // Its name tells it apart where a frame would lie across the words.
    if (high >= 84) figure.mark = mark;
    figure.lead = new Set([mark ?? items[0]?.index]);
    return rest(figure, area);
  };

export interface Moment {
  index: number;
  label: string;
  maker?: string;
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
    const side = area.phone ? 18 : 22;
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
        widths: [textWidth(` ${s.value}`), 0].map(
          (more) => nameWidth(s) + more + 8,
        ),
      })),
      {
        inside: {
          x1: left - 4,
          x2: end,
          y1: area.y - 14,
          y2: foot + 6,
        },
        // The way along each best so far, and up to the next.
        lines: runs.flatMap((r, i): Box[] => {
          const next = runs[i + 1]?.y ?? r.y;
          return [
            { x1: r.x1, x2: r.x2, y1: r.y, y2: r.y },
            {
              ...{ x1: r.x2, x2: r.x2 },
              ...{ y1: Math.min(r.y, next), y2: Math.max(r.y, next) },
            },
          ];
        }),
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
        maker: s.maker,
        value: place.fit ? undefined : s.value,
        go: s.go,
        members: [s.index],
      });
    });
    figure.seconds = 0.9;
    figure.under = ({ ink, fade, t }) => {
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
      ink.strokeStyle = BEST;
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
    figure.mark = mark;
    return rest(figure, area);
  };

export interface Lane {
  label: string;
  maker?: string;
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
      Math.max(...all.map(nameWidth)) + 18,
      area.phone ? 168 : 230,
    );
    const left = area.x + names;
    const high = Math.min(46, (area.h - 30) / all.length);
    const side = Math.min(area.phone ? 18 : 22, high * 0.66);
    const room = area.w - names - side;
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
        maker: lane.maker,
        max: names - 12,
        members: lane.items.map((item) => item.index),
      });
      // Those of one day stand side by side, and never past the edge.
      const days = [...lane.items].sort((a, b) => a.at - b.at);
      const places = days.map((item) => at(item.at));
      const apart = side * 1.12;
      places.forEach((x, i) => {
        if (i) places[i] = Math.max(x, places[i - 1] + apart);
      });
      for (
        let i = places.length - 1, edge = area.x + area.w - side / 2;
        i >= 0;
        i -= 1, edge -= apart
      )
        places[i] = Math.min(places[i], edge);
      days.forEach((item, i) => put(figure, item.index, places[i], y, side));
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
    const size = down ? 24 : 30;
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

/**
 * Two questions at once: rows down, columns across, cells where they meet.
 * Where there is no room for a cell each, those of a meeting place lie down
 * as one: the number says how many, and a hollow cell that there are none.
 */
export const matrix =
  (
    across: readonly { label: string }[],
    down: readonly {
      label: string;
      maker?: string;
      go?: StoryGo;
      cells: readonly (readonly number[])[];
    }[],
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    // Columns too narrow for their names carry them upright, or on a low
    // screen in two rows.
    const widest = Math.max(...across.map((c) => textWidth(c.label)));
    const narrow =
      widest > (area.w * (area.phone ? 0.9 : 0.58) - 10) / across.length;
    const two = narrow && !area.phone && area.h < 320;
    const upright = narrow && !two;
    const high = Math.min(
      92,
      (area.h - (upright ? widest + 10 : two ? 34 : 30)) / down.length,
    );
    const { above, left, name } = ledger(down, [], area, high);
    const slot = (area.x + area.w - left) / across.length;
    const most = Math.max(...down.flatMap((d) => d.cells.map((c) => c.length)));
    let deep = 1;
    let pitch = 0;
    for (let d = 1; d <= 6; d += 1) {
      const p = Math.min(
        20,
        ((high - above) * 0.84) / ((d - 1) * STEP + TALL),
        (slot * 0.9) / long(most, d),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    if (pitch < 9) return crossed(figure, across, down, area, widest);
    ruled(figure, area, high, down.length);
    down.forEach((row, r) => {
      const middle = area.y + high * (r + 0.5);
      const y = middle + (above ? above / 2 + 1 : 0);
      figure.labels.push({
        ...name(middle),
        text: row.label,
        maker: row.maker,
        go: row.go,
        members: row.cells.flat(),
        quiet: true,
      });
      row.cells.forEach((members, c) =>
        strip(figure, members, left + slot * c, y, deep, pitch),
      );
    });
    across.forEach((column, c) =>
      figure.labels.push({
        x: left + slot * c,
        y:
          area.y +
          high * down.length +
          (upright ? 8 : two ? 12 + (c % 2) * 13 : 18),
        text: column.label,
        tone: upright ? "tall" : "axis",
        max: upright ? undefined : (two ? 2 : 1) * slot - 2,
        members: down.flatMap((row) => row.cells[c] ?? []),
      }),
    );
    return rest(figure, area);
  };

/**
 * The same where a crossing has no room for a cell each: one large cell with
 * their number on it, and an empty one where there are none.
 */
function crossed(
  figure: Figure,
  across: readonly { label: string }[],
  down: Parameters<typeof matrix>[1],
  area: Area,
  widest: number,
) {
  const names = Math.min(area.w * 0.32, 250);
  const slot = (area.w - names) / across.length;
  const upright = widest > slot;
  const foot = upright ? widest + 12 : 30;
  const high = Math.min(slot * 1.12, (area.h - foot) / down.length);
  const side = Math.min(slot * FILL, (high * 0.95) / TALL);
  figure.extra = [];
  figure.words = [];
  down.forEach((row, r) => {
    const y = area.y + high * (r + 0.5);
    const all = row.cells.flat();
    figure.labels.push({
      ...{ x: area.x, y, text: row.label, maker: row.maker, go: row.go },
      ...{ max: names - 10, members: all, quiet: true, tone: "two" },
    });
    row.cells.forEach((members, c) => {
      const x = area.x + names + slot * (c + 0.5);
      if (!members.length)
        return figure.extra!.push({ x, y, side, ink: EMPTY, hollow: true });
      figure.words!.push({
        ...{ x, y, text: count(members.length), ink: "#140a04" },
        size: Math.min(17, side * 0.5),
      });
      members.forEach((index, i) =>
        put(figure, index, x, y, i ? 0 : side, i ? 0 : 1),
      );
    });
  });
  across.forEach((column, c) =>
    figure.labels.push({
      x: area.x + names + slot * (c + 0.5),
      y: area.y + high * down.length + (upright ? 8 : 18),
      text: column.label,
      align: "middle",
      tone: upright ? "tall" : "axis",
      max: upright ? undefined : slot - 2,
      members: down.flatMap((row) => row.cells[c] ?? []),
    }),
  );
  return rest(figure, area);
}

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
    const values = items.map((item) => item.at);
    const low = Math.log10(Math.min(...values, ticks[0].at));
    const high = Math.log10(Math.max(...values, ticks[ticks.length - 1].at));
    const room = area.h - 34 - named.length * 30;
    let pitch = area.phone ? 31 : 38;
    let bins = new Map<number, number[]>();
    let last = 1;
    const highest = () =>
      Math.max(...[...bins.values()].map((b) => b.length)) * TALL * pitch;
    for (; pitch > 2.6; pitch -= 0.4) {
      bins = new Map();
      last = Math.max(1, Math.floor(area.w / pitch) - 1);
      for (const item of items) {
        const share = (Math.log10(item.at) - low) / (high - low || 1);
        const bin = Math.round(share * last);
        bins.set(bin, [...(bins.get(bin) ?? []), item.index]);
      }
      if (highest() <= room) break;
    }
    // A small crowd stands in the middle of its room, not at its foot.
    const top = highest();
    const foot = area.y + area.h - 34 - (room - top) * 0.4;
    const at = (value: number) =>
      area.x +
      pitch / 2 +
      ((Math.log10(value) - low) / (high - low || 1)) * last * pitch;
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
          area.x + pitch / 2 + bin * pitch,
          foot - (i + 0.5) * TALL * pitch,
          pitch * FILL,
        ),
      );
    // Names stand on their own lines above the crowd, each on a stem.
    named.forEach((item, i) => {
      const x = figure.spots[item.index * 4];
      const y = foot - top - (named.length - i) * 30 + 8;
      const flip = x > area.x + area.w * 0.6;
      figure.lines.push([x, y, x, figure.spots[item.index * 4 + 1]]);
      figure.labels.push({
        x: flip ? x - 10 : x + 10,
        y,
        align: flip ? "end" : "start",
        text: item.label,
        maker: item.maker,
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
  maker?: string;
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
      put(figure, item.index, area.x + 9, y + high * 0.76, 18);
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
          x: area.x + 30,
          y: y + high * 0.76,
          text: item.label,
          max: area.w - 30,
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
