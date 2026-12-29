/*
 * The honeycomb map (CapabilityMap): one honeycomb over the whole figure, in
 * which every group owns exactly as many cells as it has records, all in one
 * piece round the place a treemap gives it. Cells lie on a side, as on every
 * other surface (space/comb.ts).
 */
import { hierarchy, treemap } from "d3-hierarchy";

const ROW = Math.sqrt(3);
/** Corner i of a cell of reach 1; side i runs from corner i to corner i + 1. */
const CORNERS = Array.from({ length: 6 }, (_, i) => [
  Math.cos((i * Math.PI) / 3),
  Math.sin((i * Math.PI) / 3),
]);

export interface Group {
  id: string;
  count: number;
}
/** Where a group sits: the place its cells gather round. */
export interface Region extends Group {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Hive {
  cells: { x: number; y: number }[];
  /** Every cell, a little apart, as one path. */
  fill: string;
  /** Every cell whole: where a pointer finds the group. */
  hit: string;
  /** The sides that no cell of the same group shares: its outline. */
  edge: string;
}
export interface HoneycombMap {
  /** The groups' places, the largest group first. */
  regions: Region[];
  hives: Map<string, Hive>;
}

/** The largest group first, each with room for its share of the figure. */
export function regionsOf(
  groups: readonly Group[],
  width: number,
  height: number,
): Region[] {
  if (!groups.length) return [];
  type Node = { id: string; count: number; children?: Group[] };
  const root = hierarchy<Node>({ id: "", count: 0, children: [...groups] })
    .sum((d) => (d.children ? 0 : d.count))
    .sort((a, b) => (b.value || 0) - (a.value || 0));
  return treemap<Node>()
    .size([width, height])
    .padding(5)
    .round(true)(root)
    .leaves()
    .map((leaf) => ({
      id: leaf.data.id,
      count: leaf.data.count,
      x: leaf.x0,
      y: leaf.y0,
      w: leaf.x1 - leaf.x0,
      h: leaf.y1 - leaf.y0,
    }));
}

const places = (width: number, height: number, a: number) => {
  const columns = Math.floor((width - a / 2) / (1.5 * a));
  const rows = Math.floor(height / (ROW * a) - 0.5);
  const x0 = (width - (columns * 1.5 + 0.5) * a) / 2 + a;
  const y0 = (height - (rows + 0.5) * ROW * a) / 2 + (ROW * a) / 2;
  const list: { x: number; y: number; key: string }[] = [];
  for (let c = 0; c < columns; c += 1)
    for (let r = 0; r < rows; r += 1)
      list.push({
        x: x0 + c * 1.5 * a,
        y: y0 + (r + (c & 1) / 2) * ROW * a,
        key: `${c},${2 * r + (c & 1)}`,
      });
  return list;
};
/** The six places round "column,half row". */
const beside = (key: string) => {
  const [c, r] = key.split(",").map(Number);
  // In the order of the sides: the first looks down and to the right.
  return [
    [1, 1],
    [0, 2],
    [-1, 1],
    [-1, -1],
    [0, -2],
    [1, -1],
  ].map(([dc, dr]) => `${c + dc},${r + dr}`);
};
const n = (value: number) => String(Math.round(value * 10) / 10);
const hexagon = (x: number, y: number, a: number) =>
  `M${CORNERS.map(([u, v]) => `${n(x + u * a)} ${n(y + v * a)}`).join("L")}Z`;

/** The largest piece of a group that hangs together. */
function main(cells: Set<string>): Set<string> {
  let best = new Set<string>();
  const left = new Set(cells);
  for (const start of cells) {
    if (!left.delete(start)) continue;
    const piece = new Set([start]);
    for (const key of piece)
      for (const next of beside(key)) if (left.delete(next)) piece.add(next);
    if (piece.size > best.size) best = piece;
  }
  return best;
}

/**
 * A cell that lies apart from its group is set free, and the group takes one
 * at its own side instead: a free one, or a neighbour's, who then takes one
 * at theirs, until someone finds a free one.
 */
function join(
  own: Set<string>[],
  owner: Map<string, number>,
  at: Map<string, unknown>,
  give: (key: string, i: number) => void,
) {
  for (let tries = 0; tries < 60; tries += 1) {
    const i = own.findIndex((cells) => main(cells).size < cells.size);
    if (i < 0) return;
    const whole = main(own[i]);
    const stray = [...own[i]].find((key) => !whole.has(key))!;
    own[i].delete(stray);
    owner.delete(stray);
    /** Who asks each group for a cell, and for which. */
    const asked = new Map<number, [by: number, key: string]>([[i, [i, ""]]]);
    search: for (const [group] of asked)
      for (const key of group === i ? whole : own[group])
        for (const next of beside(key)) {
          if (!at.has(next) || next === stray) continue;
          const holder = owner.get(next);
          if (holder === undefined) {
            give(next, group);
            for (let g = group; g !== i; ) {
              const [by, wanted] = asked.get(g)!;
              give(wanted, by);
              g = by;
            }
            break search;
          }
          if (asked.has(holder)) continue;
          const rest = new Set(own[holder]);
          rest.delete(next);
          if (main(rest).size === rest.size) asked.set(holder, [group, next]);
        }
  }
}

export function honeycombMap(
  groups: readonly Group[],
  width: number,
  height: number,
  most: number,
): HoneycombMap {
  const regions = regionsOf(groups, width, height);
  const total = regions.reduce((sum, region) => sum + region.count, 0);
  const hives = new Map<string, Hive>();
  if (!total) return { regions, hives };
  // The largest cell of which there are enough, with a few to spare.
  let a = most;
  let list = places(width, height, a);
  while (list.length < total * 1.03 && a > 1) {
    a *= 0.99;
    list = places(width, height, a);
  }
  // The cell nearest to a region goes to it, until the region is full.
  const pairs = regions.flatMap((region, i) =>
    list.map((cell, j) => {
      const mx = region.x + region.w / 2;
      const my = region.y + region.h / 2;
      const out = Math.hypot(
        Math.max(0, Math.abs(cell.x - mx) - region.w / 2),
        Math.max(0, Math.abs(cell.y - my) - region.h / 2),
      );
      const off = Math.max(
        Math.abs(cell.x - mx) / region.w,
        Math.abs(cell.y - my) / region.h,
      );
      return { i, j, far: out + off / 1000 };
    }),
  );
  pairs.sort((p, q) => p.far - q.far || p.i - q.i || p.j - q.j);
  const at = new Map(list.map((cell) => [cell.key, cell]));
  const owner = new Map<string, number>();
  const own = regions.map(() => new Set<string>());
  const give = (key: string, i: number) => {
    own[owner.get(key) ?? i].delete(key);
    owner.set(key, i);
    own[i].add(key);
  };
  for (const { i, j } of pairs)
    if (own[i].size < regions[i].count && !owner.has(list[j].key))
      give(list[j].key, i);
  join(own, owner, at, give);
  regions.forEach((region, i) => {
    let edge = "";
    const cells = [...own[i]].map((key) => at.get(key)!);
    for (const cell of cells)
      beside(cell.key).forEach((key, side) => {
        if (owner.get(key) === i) return;
        const [from, to] = [CORNERS[side], CORNERS[(side + 1) % 6]];
        const s = a * 0.95;
        edge += `M${n(cell.x + from[0] * s)} ${n(cell.y + from[1] * s)}L${n(cell.x + to[0] * s)} ${n(cell.y + to[1] * s)}`;
      });
    hives.set(region.id, {
      cells: cells.map(({ x, y }) => ({ x, y })),
      fill: cells.map(({ x, y }) => hexagon(x, y, a * 0.93)).join(""),
      hit: cells.map(({ x, y }) => hexagon(x, y, a)).join(""),
      edge,
    });
  });
  return { regions, hives };
}
