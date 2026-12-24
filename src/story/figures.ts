/*
 * The simple pages draw with one mark: a square is one real record. Every
 * figure here only decides where the same squares stand, so one picture can
 * turn into the next. Pure functions of the data and the room they get.
 */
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
  align?: "start" | "middle" | "end";
  /** The widest the words may run before they are cut with an ellipsis. */
  max?: number;
  /** "item" reads as a line of its own, "wrap" may take two, "tall" runs down. */
  tone?: "head" | "axis" | "item" | "wrap" | "tall";
  go?: StoryGo;
  /** The squares this label speaks for; pointing at it lights them. */
  members?: readonly number[];
}

export interface Figure {
  /** x, y, side, alpha for each square, in the story's order. */
  spots: Float32Array;
  labels: Label[];
  /** x1, y1, x2, y2: axes, stems and links, drawn under the squares. */
  lines: [number, number, number, number][];
  /** The square the step is about, ringed. */
  mark?: number;
  /** Moves the squares with time (seconds); left out, the figure rests. */
  live?: (seconds: number, out: Float32Array) => void;
}

export type Draw = (area: Area, n: number) => Figure;

export interface Group {
  label: string;
  members: readonly number[];
  /** Said beside the label in place of the count. */
  value?: string;
  go?: StoryGo;
}

const GAP = 0.78;
const count = (n: number) => n.toLocaleString("en-US");
const sum = (groups: readonly Group[]) =>
  groups.reduce((most, group) => Math.max(most, group.members.length), 0);
const blank = (n: number): Figure => ({
  spots: new Float32Array(n * 4),
  labels: [],
  lines: [],
});
/** Rough width of a label: the mono face advances 0.6em at 13px. */
const textWidth = (text: string) => text.length * 7.9;

/**
 * Room for the names in front of a row. A phone has none for long ones:
 * they stand on a line of their own above the row, whole.
 */
function naming(labels: readonly string[], area: Area, high: number) {
  const longest = Math.max(...labels.map(textWidth));
  if (!area.phone)
    return { names: Math.min(longest + 18, 330, area.w * 0.48), above: 0 };
  return longest > 116 && high >= 27
    ? { names: 0, above: 16 }
    : { names: Math.min(longest + 18, 134), above: 0 };
}
/** Where such a name stands, given its row's middle and height. */
const nameAt = (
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

function put(
  figure: Figure,
  index: number,
  x: number,
  y: number,
  side: number,
  alpha = 1,
) {
  figure.spots.set([x, y, side, alpha], index * 4);
}

/** Squares no group claims stay out of sight, resting where they can return. */
function rest(figure: Figure, area: Area) {
  const { spots } = figure;
  for (let i = 0; i < spots.length; i += 4)
    if (!spots[i + 2]) {
      spots[i] = area.x + area.w * (((i * 0.1545) % 1) as number);
      spots[i + 1] = area.y + area.h;
    }
  return figure;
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
    const slot = area.w / groups.length;
    const most = sum(groups);
    const room = area.h - 62;
    let pitch = cap;
    let across = 1;
    for (; pitch > 2.6; pitch -= 0.2) {
      across = Math.floor((slot * 0.8) / pitch);
      if (across >= 1 && Math.ceil(most / across) * pitch <= room) break;
    }
    across = Math.max(1, across);
    const base = area.y + 28 + room;
    figure.lines.push([area.x, base + 6, area.x + area.w, base + 6]);
    groups.forEach((group, g) => {
      const wide = Math.min(across, Math.max(1, group.members.length));
      const centre = area.x + slot * (g + 0.5);
      const left = centre - ((wide - 1) * pitch) / 2;
      group.members.forEach((index, i) =>
        put(
          figure,
          index,
          left + (i % across) * pitch,
          base - (Math.floor(i / across) + 0.5) * pitch,
          pitch * GAP,
        ),
      );
      const high = Math.ceil(group.members.length / across) * pitch;
      const named = g % every === 0 || g === groups.length - 1;
      const tight = textWidth(group.label) > slot * every + 4;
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
          y: base - high - 16,
          text: "",
          value: group.value ?? count(group.members.length),
        });
      if (named)
        figure.labels.push({
          ...shared,
          x: centre,
          y: tight ? base + 12 : base + 24,
          text: group.label,
          max: slot * every - 2,
          tone: tight ? "wrap" : undefined,
        });
    });
    figure.mark = mark;
    return rest(figure, area);
  };

/** Lying bars with the name in front: comparing sizes by name. */
export const rows =
  (groups: readonly Group[], { cap = 26 }: { cap?: number } = {}): Draw =>
  (area, n) => {
    const figure = blank(n);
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
        ((high - above) * 0.72) / d,
        room / Math.ceil(most / d),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
    const left = area.x + names;
    groups.forEach((group, g) => {
      const middle = area.y + high * (g + 0.5);
      const y = middle + above / 2;
      group.members.forEach((index, i) =>
        put(
          figure,
          index,
          left + (Math.floor(i / deep) + 0.5) * pitch,
          y + ((i % deep) - (deep - 1) / 2) * pitch,
          pitch * GAP,
        ),
      );
      figure.labels.push(
        {
          ...nameAt(area, name, middle, high),
          text: group.label,
          go: group.go,
          members: group.members,
        },
        {
          x: left + Math.ceil(group.members.length / deep) * pitch + 10,
          y,
          text: "",
          value: group.value ?? count(group.members.length),
        },
      );
    });
    return rest(figure, area);
  };

/** Round clouds, one per group, the largest in the middle. */
export const clouds =
  (groups: readonly Group[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const order = [...groups].sort(
      (a, b) => b.members.length - a.members.length,
    );
    const stretch = Math.sqrt(area.w / area.h);
    const said = (g: Group) => g.value ?? count(g.members.length);
    let pitch = 10;
    // x, y and the cloud's reach r, then half its name's width; in squares.
    let placed: { x: number; y: number; r: number; w: number; group: Group }[] =
      [];
    // The names keep their size while the clouds scale, so the room a name
    // needs is worked out again once the scale is known.
    for (let pass = 0; pass < 4; pass += 1) {
      const line = 24 / pitch;
      const free = (
        a: Omit<(typeof placed)[number], "group">,
        b: Omit<(typeof placed)[number], "group">,
      ) => {
        // A name hangs under its own cloud and must clear the other's.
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
        area.phone ? 18 : 26,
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
      group.members.forEach((index, i) => {
        const out = 0.57 * Math.sqrt(i + 0.5) * pitch;
        const turn = i * 2.399963;
        put(
          figure,
          index,
          X + out * Math.cos(turn),
          Y + out * Math.sin(turn),
          pitch * 0.74,
        );
      });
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
    return rest(figure, area);
  };

export interface Item {
  index: number;
  label: string;
  value?: string;
  go?: StoryGo;
}

/** A few squares with their names written out, under a heading each. */
export const list =
  (groups: readonly { label: string; items: readonly Item[] }[]): Draw =>
  (area, n) => {
    const figure = blank(n);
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
        value: item.value,
        max,
        tone: "item",
        go: item.go,
        members: [item.index],
      });
    };
    if (area.phone) {
      const lines = groups.reduce((all, g) => all + g.items.length + 1.3, 0);
      const step = Math.min(38, area.h / lines);
      let y = area.y + step / 2;
      for (const group of groups) {
        figure.labels.push({ x: area.x, y, text: group.label, tone: "head" });
        y += step;
        for (const item of group.items) {
          add(item, area.x, y, Math.min(18, step * 0.62), area.w - 34);
          y += step;
        }
        y += step * 0.3;
      }
      return rest(figure, area);
    }
    const slot = area.w / groups.length;
    const most = Math.max(...groups.map((g) => g.items.length));
    const step = Math.min(58, (area.h - 56) / Math.max(1, most));
    const side = Math.min(30, step * 0.6);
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
  };

export interface Stem {
  index: number;
  label: string;
  at: number;
  value: string;
  go?: StoryGo;
}

/** A stem per named value, its square standing at the value itself. */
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
    const at = (value: number) => left + ((value - min) / (max - min)) * room;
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
    items.forEach((item, i) => {
      const middle = area.y + high * (i + 0.5);
      const y = middle + above / 2;
      const x = at(item.at);
      figure.lines.push([at(Math.max(min, 0)), y, x, y]);
      put(figure, item.index, x, y, side);
      figure.labels.push(
        {
          ...nameAt(area, name, middle, high),
          text: item.label,
          go: item.go,
          members: [item.index],
        },
        { x: x + side / 2 + 12, y, text: "", value: item.value },
      );
    });
    figure.mark = mark;
    return rest(figure, area);
  };

export interface Lane {
  label: string;
  items: readonly { index: number; label: string; at: number; go?: StoryGo }[];
}

/** One lane per maker, each square on its own day. */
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
    const side = Math.min(area.phone ? 13 : 20, high * 0.62);
    const room = area.w - names - side * 5;
    const at = (day: number) => left + ((day - min) / (max - min)) * room;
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

/** Linked steps, left to right: a plan, or one benchmark's versions. */
export const chain =
  (steps: readonly Step[], { side = 46 }: { side?: number } = {}): Draw =>
  (area, n) => {
    const figure = blank(n);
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
    steps.forEach((step, i) => {
      const { x, y } = spot[i];
      put(figure, step.index, x, y, size);
      for (const from of step.from) {
        const start = spot[from];
        if (down) {
          figure.lines.push([start.x, start.y, start.x, y], [start.x, y, x, y]);
        } else {
          const turn = (start.x + x) / 2;
          figure.lines.push(
            [start.x, start.y, turn, start.y],
            [turn, start.y, turn, y],
            [turn, y, x, y],
          );
        }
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
      });
    });
    return rest(figure, area);
  };

/** Two questions at once: rows down, columns across, squares where they meet. */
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
        ((high - above) * 0.78) / d,
        (slot * 0.86) / Math.ceil(most / d),
      );
      if (p > pitch) [pitch, deep] = [p, d];
    }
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
        members.forEach((index, i) =>
          put(
            figure,
            index,
            area.x + names + slot * c + (Math.floor(i / deep) + 0.5) * pitch,
            y + ((i % deep) - (deep - 1) / 2) * pitch,
            pitch * GAP,
          ),
        ),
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

/** Prices on a log axis: each square stands in the column of its price. */
export const swarm =
  (
    items: readonly { index: number; at: number }[],
    {
      ticks,
      named = [],
    }: {
      ticks: readonly { at: number; label: string }[];
      /** The few squares worth a name of their own. */
      named?: readonly Item[];
    },
  ): Draw =>
  (area, n) => {
    const figure = blank(n);
    const values = items.map((item) => item.at);
    const low = Math.log10(Math.min(...values, ticks[0].at));
    const high = Math.log10(Math.max(...values, ticks[ticks.length - 1].at));
    const room = area.h - 34 - named.length * 30;
    let pitch = area.phone ? 18 : 32;
    let bins = new Map<number, number[]>();
    for (; pitch > 2.6; pitch -= 0.4) {
      bins = new Map();
      const across = Math.max(1, Math.floor(area.w / pitch) - 1);
      for (const item of items) {
        const share = (Math.log10(item.at) - low) / (high - low || 1);
        const bin = Math.round(share * across);
        bins.set(bin, [...(bins.get(bin) ?? []), item.index]);
      }
      if (Math.max(...[...bins.values()].map((b) => b.length)) * pitch <= room)
        break;
    }
    // A small crowd stands in the middle of its room, not at its foot.
    const tall = Math.max(...[...bins.values()].map((b) => b.length)) * pitch;
    const foot = area.y + area.h - 34 - (room - tall) * 0.4;
    const at = (value: number) =>
      area.x +
      pitch / 2 +
      ((Math.log10(value) - low) / (high - low || 1)) *
        (Math.max(1, Math.floor(area.w / pitch) - 1) * pitch);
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
          area.x + pitch / 2 + bin * pitch,
          foot - (i + 0.5) * pitch,
          pitch * GAP,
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

/** Every square on a slow orbit, to the edges of the stage. */
export const orbit =
  (most = Infinity): Draw =>
  (area, all) => {
    const figure = blank(all);
    const n = Math.min(all, most);
    const rings = Math.max(3, Math.round(Math.sqrt(n) / 5));
    const cx = area.phone ? area.W * 0.5 : area.W * 0.66;
    const cy = area.phone ? area.H * 0.68 : area.H * 0.56;
    const reach = area.phone ? area.W * 0.72 : area.W * 0.6;
    const tilt = -0.32;
    const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
    const side = Math.max(
      3.4,
      Math.min(area.phone ? 13 : 24, 210 / Math.sqrt(n)),
    );
    figure.live = (seconds, out) => {
      for (let i = 0; i < n; i += 1) {
        const ring = i % rings;
        const far = (ring + 1.6) / (rings + 0.6);
        const turn =
          i * 2.399963 + ring * 0.7 + (seconds * 0.05) / (0.35 + far);
        const depth = Math.sin(turn);
        const x = reach * far * Math.cos(turn);
        const y = reach * far * 0.36 * depth;
        const near = 0.5 + depth / 2;
        out[i * 4] = cx + x * ct - y * st;
        out[i * 4 + 1] = cy + x * st + y * ct;
        out[i * 4 + 2] = side * (0.6 + 0.7 * near);
        out[i * 4 + 3] = 0.3 + 0.7 * near;
      }
    };
    figure.live(0, figure.spots);
    return figure;
  };

/** One square by itself: a record that is still waiting for its first number. */
export const alone =
  (label: string): Draw =>
  (area, n) => {
    const figure = blank(n);
    const side = area.phone ? 72 : 104;
    const [x, y] = [area.W / 2, area.y + area.h * 0.42];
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
  return figure;
};

/** The company mark's seven tiles: where the squares come from on arrival. */
export function mark(area: Area, i: number): [number, number] {
  const tiles = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
    [2, 1],
    [2, 0],
  ];
  const [x, y] = tiles[i % 7];
  const unit = Math.min(area.w, area.h) * 0.16;
  const scatter = (k: number) => (((i * k) % 1) - 0.5) * unit * 0.8;
  return [
    area.x + area.w / 2 + (x - 1) * unit + scatter(0.618034),
    area.y + area.h / 2 + (y - 1) * unit + scatter(0.754877),
  ];
}
