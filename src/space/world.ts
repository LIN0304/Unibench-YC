/*
 * The scene behind the words. It holds one mark per model for the whole
 * journey: the scroll says between which two acts the reader is, every mark
 * is drawn towards its place there, and the walls, the lines and the words on
 * the axes follow the same way. So any change, a scroll, a new range or
 * another axis, is one continuous movement. It rests when nothing moves.
 */
import { EMBER_RAMP, LINE_MARK, LOCK, inkRgb01 } from "../lib/inks";
import { markUrl } from "../components/CompanyMark";
import { prefersReducedMotion } from "../lib/motion";
import { placeNames } from "../lib/placeNames";
import { acts } from "./acts";
import type { Act } from "./acts";
import {
  FIRST,
  LAST,
  beatenBy,
  bestBuys,
  makers,
  inView,
  models,
  records,
  shortName,
  testById,
  valueOn,
  valueWords,
  within,
} from "./data";
import type { Added, AxisId, Range, SpaceModel } from "./data";
import { cellKey, cellOf, comb } from "./comb";
import type { Cell } from "./comb";
import {
  BLOCK,
  CELL,
  COLUMN_FORM,
  DOT_FORM,
  LINE,
  batch,
  createPainter,
  lookFrom,
} from "./gl";
import type { Batch, Camera, Scene } from "./gl";
import { pacer } from "./pace";
import {
  LANE,
  LOOM,
  FLAT_FOV,
  along,
  cityCell,
  cityRow,
  cityThick,
  clamp,
  combHalf,
  fovAt,
  homeTest,
  knots,
  layoutOf,
  laneX,
  laneY,
  luck,
  scaleOf,
  shelf,
  smooth,
  ticksOf,
} from "./layout";
import type { Axes, Dim, Layout, Room } from "./layout";
import { createWriter, wide } from "./words";
import type { Word } from "./words";

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Follow {
  model: number;
  maker: string;
}
export interface Setting {
  size: { w: number; h: number };
  /** The words stand over the picture: a phone or a small tablet. */
  stacked: boolean;
  /** The room each act's words leave for the picture. */
  areas: Area[];
  range: Range;
  /** Older models the reader added: they shine like the new ones. */
  added: Added;
  follow: Follow;
  /** What the reader put on the axes of the last act. */
  axes: Axes;
}
export interface Calls {
  /** The act the reader is in, and how plainly each act's words stand. */
  onScroll: (act: number, seen: (index: number) => number) => void;
  onPick: (model: number) => void;
  /** The reader turned the room by hand. */
  onTurn: () => void;
}

type Ink = [number, number, number];
type Trace = NonNullable<Act["trace"]>[number];
const EMBER = inkRgb01(EMBER_RAMP[2]);
const HOT = inkRgb01(EMBER_RAMP[0]);
const CREAM = inkRgb01(LOCK);
const RULE = inkRgb01(LINE_MARK);
const mixInk = (a: Ink, b: Ink, t: number): Ink => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** Older models are embers: plainly seen, and never taken for the flame. */
const OLD = inkRgb01("#c94a08");
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The words leave early in the travel between two acts and come late. */
export const seenAt = (p: number, index: number) =>
  1 - smooth(clamp((Math.abs(p - index) - 0.1) / 0.24));
const travel = (part: number) => smooth(clamp((part - 0.16) / 0.68));

const SWAY_MS = 24_000;
const BUILD_MS = 1500;
const NAME_HIGH = 18;

const axisTitle = (axis: AxisId, phone: boolean) =>
  axis === "date"
    ? "Release date"
    : axis === "maker"
      ? "Maker"
      : axis === "stack"
        ? ""
        : axis === "price"
          ? phone
            ? "Price, 1M tokens"
            : "Price for a million tokens"
          : axis === "job"
            ? "Task length (METR)"
            : `${testById.get(axis)!.label}, solved`;

interface Side {
  half: number;
  facing: number;
  cells: Cell[];
  index: Map<string, number>;
  /** For each act: models in the chosen dates, and all others, in a cell. */
  heat: { lit: Float32Array; old: Float32Array }[];
  /** What is on the screen, on its way there. */
  lit: Float32Array;
  old: Float32Array;
  /** Under the steps: beaten on price and on score. */
  under: Float32Array;
}
/** Which two of x, y, z a side's cells lie along: its flat way, then its pointed. */
const LIES = [
  [0, 2],
  [1, 2],
  [1, 0],
] as const;

interface TickState {
  dim: Dim;
  text: string;
  px: number;
  alpha: number;
  toPx: number;
  toAlpha: number;
  line: number;
  title?: boolean;
  seam?: boolean;
}
export function createWorld(
  stage: HTMLElement,
  words: HTMLElement,
  calls: Calls,
) {
  // Its own canvas each time: a context once let go does not come back.
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const painter = createPainter(canvas);
  if (!painter) return null;
  stage.prepend(canvas);

  const n = models.length;
  const now = {
    at: new Float32Array(n * 3),
    /** Where it was a moment ago: a travelling block draws a short tail. */
    tail: new Float32Array(n * 3),
    records: new Float32Array(n * 3),
    buys: new Float32Array(n * 3),
    size: new Float32Array(n),
    lit: new Float32Array(n),
    pick: new Float32Array(n),
    /** COLUMN_FORM in the first act, DOT_FORM in the rooms. */
    form: new Float32Array(n),
  };
  const threads: Float32Array = new Float32Array(knots.length * 3);
  const knotOf = new Map<string, number>();
  knots.forEach(({ model, test }, k) =>
    knotOf.set(`${model.index}:${test}`, k),
  );
  /** Knots of one model, left to right. */
  const chains = models.map((model) =>
    LOOM.flatMap((test, column) => {
      const k = knotOf.get(`${model.index}:${test}`);
      return k === undefined ? [] : [{ k, column }];
    }),
  );
  const homes = models.map((model) => {
    const test = homeTest(model);
    return test ? LOOM.indexOf(test) : -1;
  });
  const scene: Scene = {
    panels: batch(BLOCK, 1),
    walls: batch(LINE, 240),
    cells: batch(CELL, 6000),
    blocks: batch(BLOCK, n + knots.length),
    threads: batch(LINE, knots.length + n * 3),
  };

  /** Who once did best at hard maths. */
  const held_ = new Set(records("maths").map(({ index }) => index));

  let setting: Setting | null = null;
  /** In the sixty days, or added by the reader. */
  const shines = (model: SpaceModel) =>
    inView(model, setting!.range, setting!.added);
  let room: Room = { w: 600, h: 400, d: 600, phone: false };
  let layouts: Layout[] = [];
  /**
   * The honeycomb on the floor and on the two walls. A cell is as bright as
   * the number of models standing in it, seen from that side: so each side is
   * a chart of its own, and the dots between them are all three at once.
   */
  let sides: Side[] = [];
  let combed = "";
  /** How far the tallest stack of the first act reaches. */
  let cityHigh = 0;
  /** For each test: who did best on it among the chosen dates. */
  let winners: number[][] = [];
  /** The same as 1 or 0 for each model. */
  let bestAt: Uint8Array[] = [];
  let target = 0;
  let place = -1;
  let act = -1;
  let born = true;
  let birth = 0;
  let frame = 0;
  let last = 0;
  let stirred = 0;
  let hover = -1;
  /** Where a mouse rests on the picture. */
  let mouse: { x: number; y: number } | null = null;
  let names: { i: number; dx: number; dy: number; shift: number }[] = [];
  let named = false;
  let quiet = 0;
  const turn = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
  const ticks = new Map<string, TickState>();
  const drag = { id: -1, x: 0, y: 0, yaw: 0, pitch: 0, moved: false };
  let project = (_x: number, _y: number, _z: number) => ({
    x: 0,
    y: 0,
    near: 1,
  });

  const axesOf = (a: Act): Axes =>
    a.id === "yours" && setting ? setting.axes : a.axes;

  /* ---- The room and its axes ------------------------------------------- */
  const relayout = () => {
    if (!setting) return;
    const { areas, range } = setting;
    const phone = setting.stacked;
    const margin = phone ? { x: 50, y: 74 } : { x: 88, y: 86 };
    const w = Math.max(200, Math.min(...areas.map((a) => a.w)) - margin.x);
    const h = Math.max(
      130,
      Math.min(
        ...areas.filter((_, i) => acts[i].shape !== "city").map((a) => a.h),
      ) - margin.y,
    );
    room = { w, h: Math.min(h, w * 1.1), d: w, phone };
    cityHigh = 0;
    const { floor, wall } = combHalf(room);
    const long = [room.w, room.h, room.d];
    const fits =
      sides.length &&
      sides[0].half === floor &&
      sides[1].half === wall &&
      combed === long.join();
    winners = LOOM.map((test) => {
      const taking = models.filter((m) => shines(m) && m.scores[test]);
      const best = Math.max(...taking.map((m) => m.scores[test]![0]));
      return taking
        .filter((m) => m.scores[test]![0] === best)
        .map((m) => m.index);
    });
    bestAt = winners.map((best) =>
      Uint8Array.from(models, (_, i) => Number(best.includes(i))),
    );
    layouts = acts.map((a) =>
      layoutOf(a.shape, axesOf(a), range, room, setting!.added),
    );
    const city = layouts[acts.findIndex((a) => a.shape === "city")];
    for (let i = 0; i < n; i += 1)
      cityHigh = Math.max(
        cityHigh,
        room.h / 2 + city.at[i * 3 + 1] + (city.size[i] * cityThick(room)) / 2,
      );
    if (!fits) {
      combed = long.join();
      sides = LIES.map(([u, v], facing) => {
        const half = facing ? wall : floor;
        const cells = comb(long[u], long[v], half);
        return {
          half,
          facing,
          cells,
          index: new Map(cells.map((cell, c) => [cellKey(cell, half), c])),
          heat: [],
          lit: new Float32Array(cells.length),
          old: new Float32Array(cells.length),
          under: new Float32Array(cells.length),
        };
      });
    }
    for (const side of sides) {
      const [u, v] = LIES[side.facing];
      side.heat = layouts.map(({ at, size }) => {
        const heat = {
          lit: new Float32Array(side.cells.length),
          old: new Float32Array(side.cells.length),
        };
        for (const model of models) {
          const i = model.index;
          if (!size[i]) continue;
          const cell = cellOf(at[i * 3 + u], at[i * 3 + v], side.half);
          const c = side.index.get(cellKey(cell, side.half));
          if (c !== undefined) heat[shines(model) ? "lit" : "old"][c] += 1;
        }
        // Four in a cell is as bright as it gets.
        for (const part of [heat.lit, heat.old])
          for (let c = 0; c < part.length; c += 1)
            part[c] = Math.min(1, Math.sqrt(part[c]) / 2);
        return heat;
      });
    }
  };

  const wantTicks = (a: Act, weight: number) => {
    const { range } = setting!;
    const axes = axesOf(a);
    const want = (
      key: string,
      tick: Omit<TickState, "px" | "alpha" | "toPx" | "toAlpha">,
      px: number,
    ) => {
      const id = `${tick.dim}:${key}`;
      const state = ticks.get(id);
      if (!state)
        ticks.set(id, { ...tick, px, alpha: 0, toPx: px, toAlpha: weight });
      else if (state.toAlpha <= 0) {
        // Out of sight it need not travel to its new place.
        if (state.alpha < 0.02) state.px = px;
        Object.assign(state, tick, { toPx: px, toAlpha: weight });
      } else {
        state.toPx = lerp(state.toPx, px, weight / (state.toAlpha + weight));
        state.toAlpha += weight;
      }
    };
    if (weight <= 0.001) return;
    if (a.shape === "city") {
      const { first, quarters, wide: cell } = cityCell(room);
      for (let q = first; q < first + quarters; q += 1)
        if (q % 4 === 0)
          want(
            `date:${q / 4}`,
            { dim: "x", text: String(q / 4), line: 1 },
            -room.w / 2 + 10 + (q - first) * cell,
          );
    } else if (a.shape === "loom")
      for (const test of LOOM)
        want(
          `loom:${test}`,
          { dim: "y", text: testById.get(test)!.label, line: 0 },
          laneY(test, room),
        );
    for (const dim of ["x", "y", "z"] as const) {
      const axis = axes[dim];
      if (a.shape === "loom" ? dim !== "x" : dim === "x" && a.shape === "city")
        continue;
      for (const tick of ticksOf(axis, range))
        want(
          `${axis === "maker" ? "maker" : axis === "date" ? "date" : axis === "price" || axis === "job" ? axis : "share"}:${tick.id ?? tick.text}`,
          { dim, text: tick.text, line: tick.line ? 1 : 0 },
          a.shape === "city" && axis === "maker"
            ? cityRow(makers.indexOf(tick.text), room)
            : a.shape === "loom"
              ? laneX(tick.at * 100, room)
              : along(dim, axis, room, tick.at),
        );
      const title =
        a.shape === "loom"
          ? "Solved"
          : a.shape === "city"
            ? "" // Names of companies say what they are.
            : axisTitle(axis, room.phone);
      if (title)
        want(
          `title:${title}`,
          { dim, text: title, line: 0, title: true },
          dim === "y" ? room.h / 2 : 0,
        );
      if (dim !== "y" && a.shape !== "loom" && layouts.length) {
        const missing = models.some(
          (m) => shines(m) && valueOn(m, axis) === null,
        );
        if (missing)
          want(
            "none",
            {
              dim,
              text:
                axis === "price"
                  ? "No price"
                  : axis === "job"
                    ? "Not measured"
                    : "Not tested",
              line: 0,
            },
            dim === "z"
              ? room.d / 2 - shelf(room) / 2 + 3
              : -room.w / 2 + shelf(room) / 2 - 3,
          );
      }
      if (axis === "date") {
        const at = scaleOf("date", range);
        const natural = (range.to - range.from) / (LAST - FIRST);
        if (at(range.to) - at(range.from) > natural * 1.2)
          want(
            "seam",
            {
              dim,
              text: room.phone
                ? "Last 60 days, wider"
                : "Last 60 days, drawn wider",
              line: 1,
              seam: true,
            },
            along(dim, "date", room, at(range.from)),
          );
      }
    }
  };

  /* ---- Drawing ---------------------------------------------------------- */
  const line = (
    to: Batch,
    a: readonly number[],
    b: readonly number[],
    ink: Ink,
    alpha: number,
    width = 1,
    dash = 0,
  ) => {
    if (alpha < 0.012 || (to.count + 1) * LINE > to.data.length) return;
    to.data.set([...a, ...b, ...ink, alpha, width, dash], to.count * LINE);
    to.count += 1;
  };
  const block = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ink: Ink,
    filled: number,
    form = DOT_FORM,
    metal = 0,
    spin = 0,
    to = scene.blocks,
  ) => {
    const at = to.count * BLOCK;
    if (at + BLOCK > to.data.length) return;
    to.data[at] = x;
    to.data[at + 1] = y;
    to.data[at + 2] = z;
    to.data[at + 3] = w;
    to.data[at + 4] = h;
    to.data[at + 5] = d;
    to.data[at + 6] = ink[0];
    to.data[at + 7] = ink[1];
    to.data[at + 8] = ink[2];
    to.data[at + 9] = filled;
    to.data[at + 10] = metal;
    to.data[at + 11] = spin;
    to.data[at + 12] = form;
    to.data[at + 13] = 0;
    to.count += 1;
  };

  /**
   * The corners of a stepped line, on its wall. It moves with the dates and
   * the size of the room, never with the blocks in flight.
   */
  const stepsOf = (kind: Trace, share = 1): [number, number, number][] => {
    const at = now[kind];
    const goal = layouts[acts.findIndex((a) => a.trace?.includes(kind))].at;
    for (let k = 0; k < at.length; k += 1) at[k] = lerp(at[k], goal[k], share);
    const list =
      kind === "records"
        ? records("maths")
        : bestBuys("maths", models.filter(shines));
    const [L, K] = [-room.w / 2 + 1, -room.d / 2 + 1];
    const put = (i: number): [number, number, number] =>
      kind === "records"
        ? [at[i * 3], at[i * 3 + 1], K]
        : [L, at[i * 3 + 1], at[i * 3 + 2]];
    const end: [number, number, number] =
      kind === "records" ? [room.w / 2 - 10, 0, K] : [L, 0, K + 9];
    return list.flatMap((model, k) => {
      const [here, next] = [
        put(model.index),
        k + 1 < list.length ? put(list[k + 1].index) : end,
      ];
      return [here, [next[0], here[1], next[2]]];
    });
  };

  /* ---- Words over the picture ------------------------------------------- */
  const writer = createWriter(words);

  /** The names worth saying in this act, most telling first. */
  const tellers = (a: Act): SpaceModel[] => {
    const { follow } = setting!;
    // An older model has no name here until the reader adds it.
    const lit = models.filter(shines);
    const axes = axesOf(a);
    if (a.shape === "city" || (a.shape === "loom" && !follow.maker)) return [];
    if (follow.maker)
      return lit.filter((m) => m.maker === follow.maker).reverse();
    const best = (test: AxisId) =>
      lit
        .filter((m) => (valueOn(m, test) ?? -1) >= 0)
        .sort((x, y) => valueOn(y, test)! - valueOn(x, test)!);
    const list: SpaceModel[] = [];
    if (a.id === "scores")
      list.push(...records("maths").filter(shines).reverse());
    if (a.id === "price" || a.id === "walls")
      list.push(...bestBuys("maths", lit).reverse());
    if (a.id === "facts")
      list.push(
        ...lit
          .filter((m) => m.scores.maths && m.scores.facts)
          .sort(
            (x, y) =>
              y.scores.maths![0] -
              y.scores.facts![0] -
              (x.scores.maths![0] - x.scores.facts![0]),
          )
          .slice(0, 3),
        ...best("facts").slice(0, 3),
      );
    const up = axes.y === "maker" || axes.y === "date" ? [] : best(axes.y);
    return [...list, ...up.slice(0, 5), ...up.slice(-1)];
  };
  const nameThem = (a: Act, area: Area) => {
    const most = room.phone ? 5 : 11;
    const said = new Set<number>();
    const first: number[] = [];
    for (const model of tellers(a)) {
      if (!model || said.has(model.index) || now.size[model.index] < 2)
        continue;
      said.add(model.index);
      first.push(model.index);
      if (first.length >= most) break;
    }
    const order = [
      ...first,
      ...models.map((m) => m.index).filter((i) => !said.has(i)),
    ].filter(
      (i, k) => k < first.length || (now.size[i] > 1 && now.lit[i] > 0.5),
    );
    const marks = order.map((i, k) => {
      const at = project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
      return {
        x: at.x,
        y: at.y,
        widths: k < first.length ? [wide(models[i].name)] : [],
      };
    });
    const places = placeNames(marks, {
      inside: {
        x1: area.x,
        x2: area.x + area.w + 8,
        y1: area.y + 14,
        y2: area.y + area.h - 40,
      },
      // In short pieces: the box round a whole slanted step would be mostly
      // empty room.
      lines: (a.trace ?? []).flatMap((kind) => {
        const steps = stepsOf(kind).map((p) => project(...p));
        return steps.slice(1).flatMap((to, k) => {
          const from = steps[k];
          const [w, h] = [to.x - from.x, to.y - from.y];
          const pieces = Math.max(1, Math.ceil(Math.hypot(w, h) / 12));
          return Array.from({ length: pieces }, (_, n) => {
            const [x, y] = [
              from.x + (w * n) / pieces,
              from.y + (h * n) / pieces,
            ];
            const [nextX, nextY] = [x + w / pieces, y + h / pieces];
            return {
              x1: Math.min(x, nextX) - 2,
              x2: Math.max(x, nextX) + 2,
              y1: Math.min(y, nextY) - 2,
              y2: Math.max(y, nextY) + 2,
            };
          });
        });
      }),
      reach: room.phone ? 13 : 15,
      high: NAME_HIGH,
    });
    names = [];
    places.forEach((spot, k) => {
      if (!spot || k >= first.length) return;
      names.push({
        i: order[k],
        dx: spot.x - marks[k].x,
        dy: spot.y - marks[k].y,
        shift: { start: 0, middle: -0.5, end: -1 }[spot.align],
      });
    });
    named = true;
  };

  /* ---- One frame --------------------------------------------------------- */
  const pixels = pacer();
  const paint = (time: number) => {
    frame = 0;
    if (!setting || !layouts.length) return;
    const still = prefersReducedMotion();
    const dt = Math.min(0.05, last ? (time - last) / 1000 : 0.016);
    last = time;
    if (pixels.frame(time))
      painter.resize(
        setting.size.w,
        setting.size.h,
        pixels.ratio(),
        pixels.fine(),
      );
    const ease = (rate: number) =>
      still || born ? 1 : 1 - Math.exp(-dt * rate);
    let moving = 0;
    const toward = (from: number, to: number, share: number) => {
      const next = from + (to - from) * share;
      moving = Math.max(moving, Math.abs(to - next));
      return Math.abs(to - next) < 0.002 ? to : next;
    };

    if (place < 0) place = target;
    place = still ? Math.round(target) : toward(place, target, ease(9));
    const from = Math.min(acts.length - 1, Math.max(0, Math.floor(place)));
    const next = Math.min(acts.length - 1, from + 1);
    const t = next === from ? 0 : travel(place - from);
    const [a, b] = [acts[from], acts[next]];
    const nearest = t < 0.5 ? from : next;
    if (nearest !== act) {
      act = nearest;
      names = [];
      named = false;
      hover = -1;
    }
    calls.onScroll(act, (index) =>
      still ? (index === act ? 1 : 0) : seenAt(place, index),
    );
    const free = acts[act].id === "yours";
    const { range, follow, size, areas } = setting;
    const weigh = (value: (one: Act) => number) => lerp(value(a), value(b), t);

    // Where the reader stands.
    if (!free && drag.id < 0) turn.toYaw = turn.toPitch = 0;
    turn.yaw = toward(turn.yaw, turn.toYaw, ease(drag.id < 0 ? 5 : 22));
    turn.pitch = toward(turn.pitch, turn.toPitch, ease(drag.id < 0 ? 5 : 22));
    const poseOf = (one: Act) => (room.phone && one.phone) || one.pose;
    const round = weigh((one) => (poseOf(one).pitch > 0 ? 1 : 0));
    const awake = still
      ? 0
      : 1 - smooth(clamp((time - stirred - SWAY_MS) / 2500));
    const sway =
      round > 0.95 && drag.id < 0 && !(free && turn.toYaw) ? awake : 0;
    quiet = toward(quiet, sway, ease(1.6));
    const pose = {
      yaw: clamp(
        weigh((one) => poseOf(one).yaw) +
          turn.yaw +
          Math.sin(time / 2600) * 4 * quiet,
        -45,
        135,
      ),
      pitch: clamp(weigh((one) => poseOf(one).pitch) + turn.pitch, 0, 90),
      fov: weigh((one) => poseOf(one).fov),
    };
    const area = {
      x: lerp(areas[from].x, areas[next].x, t),
      y: lerp(areas[from].y, areas[next].y, t),
      w: lerp(areas[from].w, areas[next].w, t),
      h: lerp(areas[from].h, areas[next].h, t),
    };
    const [hw, hh, hd] = [room.w / 2, room.h / 2, room.d / 2];
    const lidOf = (one: Act) => (one.shape === "city" ? -hh + cityHigh : hh);
    const lid = weigh(lidOf);
    const reach = Math.hypot(room.w, room.h, room.d) / 2;
    const flatness = 1 - (fovAt(pose) - FLAT_FOV) / (pose.fov - FLAT_FOV);
    const haze = 0.34 * (1 - flatness);
    const slant =
      smooth(clamp(pose.yaw / 40)) * (1 - smooth(clamp((pose.yaw - 60) / 28)));
    const side = smooth(clamp((pose.yaw - 60) / 28));
    const above = smooth(clamp((pose.pitch - 60) / 28));
    const city = weigh((one) => Number(one.shape === "city"));
    const loom = weigh((one) => Number(one.shape === "loom"));
    // The first act has no numbers on its left, and names on its right; the
    // tests stand in words on the left of theirs.
    const pad = room.phone
      ? {
          l: lerp(lerp(38, 8, city), 98, loom),
          r: 10 + slant * 34 + above * 62 + city * 62,
          t: 26,
          b: lerp(46, 30, city),
        }
      : {
          l: lerp(44, 116, loom),
          r: 30 + slant * 60 + above * 50,
          t: 30,
          b: 46,
        };
    const inner = {
      w: area.w - pad.l - pad.r,
      h: area.h - pad.t - pad.b,
    };
    let zoom = 1;
    let centre = { x: size.w / 2, y: size.h / 2 };
    let camera: Camera & Pick<ReturnType<typeof lookFrom>, "project"> =
      lookFrom(0, 0, 4, 1, size, centre, reach, haze);
    for (let pass = 0; pass < 4; pass += 1) {
      camera = lookFrom(
        pose.yaw,
        pose.pitch,
        fovAt(pose),
        zoom,
        size,
        centre,
        reach,
        haze,
      );
      let [x1, x2, y1, y2] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const x of [-hw, hw])
        for (const y of [-hh, lid])
          for (const z of [-hd, hd]) {
            const p = camera.project(x, y, z);
            [x1, x2] = [Math.min(x1, p.x), Math.max(x2, p.x)];
            [y1, y2] = [Math.min(y1, p.y), Math.max(y2, p.y)];
          }
      const grow =
        Math.min(inner.w / (x2 - x1), inner.h / (y2 - y1)) *
        // No tower of the city stands in a corner: it may come closer.
        (1 + 0.16 * city);
      const middle = {
        x: area.x + pad.l + inner.w / 2,
        y: area.y + pad.t + inner.h / 2,
      };
      centre = {
        x: middle.x - ((x1 + x2) / 2 - centre.x) * grow,
        y: middle.y - ((y1 + y2) / 2 - centre.y) * grow,
      };
      zoom *= grow;
    }
    project = camera.project;

    if (born) birth = still || place > 0.4 ? -1e9 : time;
    const age = time - birth;
    const building = age < BUILD_MS + 700;
    if (building) moving = 1;

    // Where every block is on its way to.
    const [la, lb] = [layouts[from], layouts[next]];
    let travelled = 0;
    for (let i = 0; i < n; i += 1) {
      const model = models[i];
      const lucky = luck(i);
      const own =
        t <= 0 || t >= 1 ? t : clamp(t * 1.45 - (i / n) * 0.3 - lucky * 0.15);
      const share = ease(9 + lucky * 7);
      const lift = Math.sin(own * Math.PI) * (still ? 0 : 1);
      for (let d = 0; d < 3; d += 1) {
        const k = i * 3 + d;
        const goal =
          lerp(la.at[k], lb.at[k], smooth(own)) +
          lift * (luck(k + 900) - (d === 1 ? 0.2 : 0.5)) * room.h * 0.34;
        const was = now.at[k];
        now.at[k] = toward(was, goal, share);
        travelled = Math.max(travelled, Math.abs(goal - now.at[k]));
      }
      const mine = follow.maker ? model.maker === follow.maker : false;
      const inside = shines(model);
      const picked = i === follow.model || i === hover;
      const bright = follow.maker
        ? mine
          ? 1
          : inside
            ? 0.22
            : 0
        : inside
          ? 1
          : 0;
      let side = lerp(la.size[i], lb.size[i], own);
      // The first look builds the city in the order the models came out.
      if (building) {
        const own = clamp((age - (i / n) * BUILD_MS) / 520);
        if (own < 1) {
          side *= Math.min(1, own * 3);
          now.size[i] = side;
          now.at[i * 3 + 1] += (1 - own) ** 3 * room.h * 0.5;
        }
      }
      if (side > 0.5 && (mine || picked) && !inside)
        side = Math.max(side, room.phone ? 8 : 10);
      now.size[i] = toward(
        now.size[i],
        picked && side > 0.5 ? side * 1.3 : side,
        ease(10),
      );
      now.form[i] = lerp(la.form, lb.form, smooth(own));
      now.lit[i] = toward(now.lit[i], bright, ease(7));
      now.pick[i] = toward(now.pick[i], picked ? 1 : 0, ease(14));
    }

    // Walls, ticks and titles.
    for (const state of ticks.values()) state.toAlpha = 0;
    wantTicks(a, 1 - t);
    if (next !== from) wantTicks(b, t);
    const { panels, walls, threads: wires, blocks } = scene;
    panels.count = walls.count = wires.count = 0;
    blocks.count = scene.cells!.count = 0;
    const seen = {
      x: smooth(
        clamp((Math.abs(Math.cos((pose.yaw * Math.PI) / 180)) - 0.12) / 0.3),
      ),
      y: smooth(clamp((Math.cos((pose.pitch * Math.PI) / 180) - 0.12) / 0.3)),
      z: smooth(
        clamp(
          (Math.max(
            Math.abs(Math.sin((pose.yaw * Math.PI) / 180)),
            Math.sin((pose.pitch * Math.PI) / 180),
          ) -
            0.12) /
            0.3,
        ),
      ),
    };
    const upright = weigh((one) => (one.shape === "city" ? 0 : 1));
    const [L, R, B, T, K, F] = [-hw, hw, -hh, hh, -hd, hd];
    // Where the walls meet the floor; everything else is honeycomb.
    line(walls, [L, B, F], [R, B, F], RULE, 0.42 * seen.x);
    line(walls, [L, B, F], [L, B, K], RULE, 0.42 * upright * (1 - above));
    if (side > 0.02) line(walls, [L, B, K], [L, B, F], RULE, 0.42 * side);

    // The polished floor the room stands on. Seen edge on it is only a line.
    const level = smooth(clamp(pose.pitch / 14));
    camera.floor = {
      y: B,
      half: sides[0].half,
      power: level,
      gloss: 1 - above,
      seams: lerp(0.75, 1, city),
      spread: Math.min(room.w, room.d) * lerp(0.1, 0.16, city),
      waves: still
        ? []
        : [{ x: 0, z: 0, age: Math.max(0, age - BUILD_MS * 0.4) / 1000 }],
    };
    camera.seconds = still ? 0 : time / 1000;
    camera.window = {
      x: area.x - 30,
      y: area.y - 10,
      w: area.w + 60,
      h: area.h + 30,
      soft: room.phone ? 26 : 60,
    };
    // How plainly the reader faces each side.
    const facing = [
      clamp(Math.sin((pose.pitch * Math.PI) / 180) * 2.2),
      upright * clamp(Math.sin((pose.yaw * Math.PI) / 180) * 1.6 - 0.12),
      upright * clamp(Math.cos((pose.yaw * Math.PI) / 180) * 1.6 - 0.12),
    ];
    const shade = weigh((one) => one.shadows ?? 0.55);
    const bought = weigh((one) => (one.trace?.includes("buys") ? 1 : 0)) ** 2;
    const buys =
      bought > 0.02 ? stepsOf("buys", 0).map(([, y, z]) => [y, z]) : [];
    const long = [room.w, room.h, room.d];
    const wave = still ? 1 : clamp(age / 1500);
    for (const part of sides) {
      const [u, v] = LIES[part.facing];
      const plain = facing[part.facing];
      const { data } = scene.cells!;
      const share = ease(7);
      const [ha, hb] = [part.heat[from], part.heat[next]];
      for (let c = 0; c < part.cells.length; c += 1) {
        const cell = part.cells[c];
        part.lit[c] = toward(part.lit[c], lerp(ha.lit[c], hb.lit[c], t), share);
        part.old[c] = toward(part.old[c], lerp(ha.old[c], hb.old[c], t), share);
        let below = 0;
        if (part.facing === 1 && buys.length)
          // Under the steps: beaten on price and on score. It glows close to
          // the line and sinks into the dark below it.
          for (let k = 1; k < buys.length && !below; k += 2) {
            const [[y, z], [, until]] = [buys[k - 1], buys[k]];
            if (cell.u < y && cell.v <= z && cell.v > until)
              below = 0.12 + 0.88 * (1 - clamp((y - cell.u) / room.h)) ** 2;
          }
        part.under[c] = toward(part.under[c], below * bought, share);
        if (plain < 0.02) continue;
        const at = [0, 0, 0];
        at[u] = cell.u;
        at[v] = cell.v;
        at[part.facing === 0 ? 1 : part.facing === 1 ? 0 : 2] =
          part.facing === 0 ? B : part.facing === 1 ? L : K;
        // Thinner towards the edges, so it never ends in a frame.
        const edge = Math.max(
          Math.abs(cell.u) / (long[u] / 2),
          Math.abs(cell.v) / (long[v] / 2),
        );
        const thin = 1 - 0.85 * smooth(clamp(edge * 1.8 - 0.8));
        const came = smooth(
          clamp(wave * 2 - (at[0] / room.w + 0.5) - (at[1] / room.h + 0.5) / 2),
        );
        const front = wave < 1 ? came * (1 - came) * 4 : 0;
        let warm = 0;
        if (mouse && !still && drag.id < 0) {
          const p = camera.project(at[0], at[1], at[2]);
          warm = clamp(1 - Math.hypot(p.x - mouse.x, p.y - mouse.y) / 110) ** 2;
        }
        const [hot, cold] = [part.lit[c], part.old[c]];
        // Seen straight on, the dots say it all: a wall lights up only where
        // the reader sees it at a slant, as a chart of its own.
        const own = level;
        const fill =
          (hot * 0.5 + cold * 0.22) * shade * own +
          part.under[c] * 0.035 +
          warm * 0.08 +
          front * 0.2;
        const rim =
          // The floor has a honeycomb of its own.
          (part.facing ? lerp(0.05, 0.1, own) * thin : 0) +
          (hot * 0.4 + cold * 0.2) * own +
          part.under[c] * 0.05 +
          warm * 0.3 +
          front * 0.4;
        const seenRim = Math.min(1, rim) * plain * came;
        const k = scene.cells!.count * CELL;
        if (seenRim < 0.012 || k + CELL > data.length) continue;
        const ink = mixInk(
          RULE,
          EMBER,
          Math.max(
            clamp(hot * 1.6) * own,
            cold * 0.5 * own,
            part.under[c],
            warm,
            front,
          ),
        );
        data.set(
          [...at, part.half, ...ink, fill * plain * came, seenRim, part.facing],
          k,
        );
        scene.cells!.count += 1;
      }
    }

    const all: Word[] = [];
    const faces: {
      i: number;
      s: number;
      x: number;
      y: number;
      near: number;
    }[] = [];
    for (const [key, tick] of ticks) {
      tick.alpha = toward(tick.alpha, tick.toAlpha, ease(8));
      tick.px = toward(tick.px, tick.toPx, ease(9));
      if (tick.alpha < 0.01 && !tick.toAlpha) {
        ticks.delete(key);
        continue;
      }
      const { px, dim } = tick;
      if (tick.line) {
        const strong = tick.alpha * tick.line * (tick.seam ? 0.7 : 0.5);
        const ink = tick.seam ? EMBER : RULE;
        // Only a notch at the number; the seam of the dates runs all the way.
        const notch = room.phone ? 5 : 7;
        if (dim === "y") {
          line(walls, [L, px, F], [L, px, F - notch], ink, strong * side);
          line(walls, [L, px, K], [L + notch, px, K], ink, strong * (1 - side));
        } else if (tick.seam) {
          const ends: [number[], number[], number[]] =
            dim === "x"
              ? [
                  [px, B, F],
                  [px, B, K],
                  [px, T, K],
                ]
              : [
                  [R, B, px],
                  [L, B, px],
                  [L, T, px],
                ];
          line(walls, ends[0], ends[1], ink, strong * seen[dim], 1, 3);
          line(
            walls,
            ends[1],
            ends[2],
            ink,
            strong * seen[dim] * upright,
            1,
            3,
          );
        } else if (dim === "x")
          line(walls, [px, B, F], [px, B, F - notch], ink, strong * seen.x);
        else line(walls, [R, B, px], [R - notch, B, px], ink, strong * seen.z);
      }
      if (!setting) return;
      const rank = tick.title
        ? 2
        : key.endsWith(":none")
          ? 2.5
          : tick.seam
            ? 4
            : 3;
      const tone = tick.title ? "title" : "tick";
      // Two sets of words are never seen at once: one goes, then one comes.
      const alpha = smooth(clamp((tick.alpha - 0.45) / 0.5)) * seen[dim];
      if (dim === "y") {
        const p = project(L, px, F);
        all.push(
          tick.title
            ? {
                key,
                text: tick.text,
                x: p.x - (room.phone ? 34 : 44),
                // A phone's title is as wide as the wall is there: in the
                // corner view it stands over the line, not on it.
                y: p.y - 20 - (room.phone ? 24 * slant : 0),
                shift: 0,
                tone,
                alpha,
                rank,
              }
            : {
                key,
                text: tick.text,
                x: p.x - 8,
                y: p.y,
                shift: -1,
                tone,
                alpha,
                rank,
              },
        );
      } else if (tick.seam) {
        const p = dim === "x" ? project(px, T, K) : project(L, T, px);
        all.push({
          key,
          text: tick.text,
          x: p.x + (dim === "x" ? 6 : -6),
          y: p.y - 12,
          shift: dim === "x" ? 0 : -1,
          tone,
          alpha: alpha * upright * flatness,
          rank,
        });
      } else if (dim === "x") {
        const p = project(px, B, F);
        const row = key.startsWith("x:maker")
          ? makers.indexOf(tick.text) % 2
          : 0;
        all.push({
          key,
          text: tick.text,
          x: p.x - (tick.title ? slant * 44 : slant * 6),
          y: p.y + (tick.title ? 36 + slant * 8 : 15 + row * 16),
          shift: lerp(-0.5, -0.9, slant),
          tone,
          alpha,
          rank,
        });
      } else if (tick.title && above > 0.5) {
        const p = project(R, B, K);
        all.push({
          key,
          text: tick.text,
          x: p.x + pad.r - 34,
          y: p.y - 14,
          shift: -1,
          tone,
          alpha: alpha * above,
          rank,
        });
      } else {
        const p = project(R, B, px);
        const mark = key.startsWith("z:maker") && markUrl(tick.text);
        all.push({
          key,
          text: tick.text,
          ...(mark ? { mark } : {}),
          x:
            p.x +
            (tick.title
              ? slant * 44
              : slant * 9 + above * 8 + city * (room.phone ? 20 : 12)),
          y:
            p.y +
            lerp(15, 9, slant) * (1 - above) +
            (tick.title ? 21 + slant * 14 : 0),
          shift: lerp(-0.5 * side, 0, slant),
          tone,
          alpha:
            alpha * (side > 0.02 || slant > 0.3 || pose.pitch > 60 ? 1 : 0),
          rank,
        });
      }
    }

    // The models. Every one is a cut hexagon.
    const open = loom;
    const early = weigh((one) => Number(one.id === "scores"));
    for (let i = 0; i < n; i += 1) {
      let s = now.size[i];
      // On its lane the best is larger; so is who once held the record.
      if (open && homes[i] >= 0) s *= 1 + open * 0.6 * bestAt[homes[i]][i];
      if (early && held_.has(i) && now.lit[i] < 0.5) s *= 1 + early * 0.5;
      if (s < 0.3) continue;
      const k = i * 3;
      const [x, y, z] = [now.at[k], now.at[k + 1], now.at[k + 2]];
      const [bright, pick] = [now.lit[i], now.pick[i]];
      const ink = mixInk(mixInk(OLD, EMBER, bright), CREAM, pick);
      const filled = models[i].open ? 0 : 1;
      const form = now.form[i];
      // A dot is as high as it is wide.
      const high = s * lerp(cityThick(room), 1, clamp(form - COLUMN_FORM));
      // One that anyone can download is a ring.
      const look = filled || -1;
      block(x, y, z, s, high, s, ink, look, form, 1 - bright);
      for (let d = 0; d < 3; d += 1)
        now.tail[k + d] = lerp(now.tail[k + d], now.at[k + d], ease(7));
      const [tx, ty, tz] = [now.tail[k], now.tail[k + 1], now.tail[k + 2]];
      if (s > 15 && form > 1.9 && bright > 0.6 && markUrl(models[i].maker))
        faces.push({ i, s, ...project(x, y, z) });
      const rush = Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tz - z);
      if (rush > 4)
        line(wires, [x, y, z], [tx, ty, tz], ink, 0.12 + 0.3 * bright, 1.4);
    }

    // A stone wears its company's mark, unless a nearer one lies over it.
    faces.sort((a, b) => b.near - a.near);
    faces.forEach(({ i, s, x, y, near }, k) => {
      if (
        faces.some(
          (one, j) => j < k && Math.hypot(one.x - x, one.y - y) < s * 0.72,
        )
      )
        return;
      all.push({
        key: `mark:${i}`,
        text: "",
        mark: markUrl(models[i].maker),
        x,
        y,
        shift: -0.5,
        tone: "mark",
        px: Math.round(s * near * (models[i].open ? 0.4 : 0.5)),
        alpha: models[i].open ? 0.99 : 1,
        rank: 6,
        firm: true,
      });
    });

    // The tests: a lane each, and a model's results joined when it is chosen.
    if (open > 0.01) {
      const chosen = follow.model >= 0 || hover >= 0 || !!follow.maker;
      const stone = (room.phone ? 21 : 24) * LANE;
      for (const test of LOOM) {
        const y = laneY(test, room);
        line(walls, [L, y, K], [L + room.w * open, y, K], RULE, 0.34 * open);
      }
      for (let i = 0; i < n; i += 1) {
        const [bright, pick] = [now.lit[i], now.pick[i]];
        if (bright < 0.05 && pick < 0.05) continue;
        const base = i * 3;
        const ink = mixInk(mixInk(OLD, EMBER, bright), CREAM, pick);
        const tied = follow.maker && models[i].maker === follow.maker ? 0.5 : 0;
        const alpha = open * Math.max(pick, tied);
        chains[i].forEach(({ k, column }, c) => {
          const out = smooth(
            clamp(open * 1.7 - (Math.abs(column - homes[i]) / 9) * 0.7),
          );
          const test = LOOM[column];
          const score = models[i].scores[test]![0];
          threads[k * 3] = lerp(now.at[base], laneX(score, room), out);
          threads[k * 3 + 1] = lerp(now.at[base + 1], laneY(test, room), out);
          threads[k * 3 + 2] = now.at[base + 2];
          if (c && alpha > 0.02) {
            const before = chains[i][c - 1];
            const skips = column - before.column > 1;
            line(
              wires,
              threads.subarray(
                before.k * 3,
                before.k * 3 + 3,
              ) as unknown as number[],
              threads.subarray(k * 3, k * 3 + 3) as unknown as number[],
              ink,
              skips ? alpha * 0.5 : alpha,
              pick > 0.5 ? 2 : 1.2,
              skips ? 3 : 0,
            );
          }
          if (column === homes[i]) return;
          const s =
            stone *
            out *
            Math.max(bright, pick) *
            (1 + pick * 0.3 + bestAt[column][i] * 0.6);
          block(
            threads[k * 3],
            threads[k * 3 + 1],
            threads[k * 3 + 2] + bestAt[column][i] * 4,
            s,
            s,
            s,
            ink,
            models[i].open ? -1 : 1,
          );
        });
      }
      // The best of each lane says its name; one that is read says its scores.
      if (!chosen)
        LOOM.forEach((test, column) => {
          const best = winners[column];
          const model = models[best[0]];
          if (!model) return;
          const score = model.scores[test]![0];
          const p = project(laneX(score, room), laneY(test, room), hd);
          const [name, mark] = [shortName(model.name), markUrl(model.maker)];
          all.push({
            key: `best:${test}`,
            text: `${best.length > 1 ? `${best.length} models` : name} ${Math.round(score)}%`,
            x: Math.min(p.x + 10, area.x + area.w - 6),
            y: p.y - (room.phone ? 15 : 20),
            shift: -1,
            tone: "name",
            alpha: smooth(clamp((open - 0.6) / 0.4)),
            rank: 1,
            ...(best.length === 1 && mark ? { mark } : {}),
          });
        });
    }

    // The best so far on the back wall, the best for the money on the left.
    const strength = (kind: Trace) =>
      weigh((one) => (one.trace?.includes(kind) ? 1 : 0)) ** 2;
    for (const kind of ["records", "buys"] as const) {
      const alpha = strength(kind);
      const steps = stepsOf(kind, ease(9));
      if (alpha < 0.02) continue;
      for (let k = 1; k < steps.length; k += 1)
        line(wires, steps[k - 1], steps[k], EMBER, alpha * 0.85, 2);
    }

    // A maker's path: its models in the order they came out.
    if (follow.maker && open < 0.5) {
      const axes = axesOf(acts[act]);
      let was = -1;
      for (const model of models) {
        const i = model.index;
        if (
          model.maker !== follow.maker ||
          now.size[i] < 2 ||
          (acts[act].shape === "room" &&
            (valueOn(model, axes.x) === null ||
              valueOn(model, axes.z) === null))
        )
          continue;
        if (was >= 0)
          line(
            wires,
            now.at.subarray(was * 3, was * 3 + 3) as unknown as number[],
            now.at.subarray(i * 3, i * 3 + 3) as unknown as number[],
            HOT,
            0.62 * (1 - open * 2),
            1.4,
          );
        was = i;
      }
    }

    // The one in question: down to the floor and out to both walls.
    const focus = hover >= 0 ? hover : follow.model;
    let better = -1;
    if (focus >= 0 && now.size[focus] > 2) {
      const model = models[focus];
      const [x, y, z] = [0, 1, 2].map((d) => now.at[focus * 3 + d]);
      const lead = now.pick[focus] * upright * (1 - open);
      const p = project(x, y, z);
      if (lead > 0.02) {
        line(wires, [x, y, z], [x, B, z], CREAM, lead * 0.8, 1.2, 3);
        line(
          wires,
          [x, y, z],
          [x, y, K],
          CREAM,
          lead * 0.8 * (1 - side),
          1.2,
          3,
        );
        line(
          wires,
          [x, y, z],
          [L, y, z],
          CREAM,
          lead * 0.8 * (1 - side),
          1.2,
          3,
        );
        if (side > 0.05)
          line(wires, [x, y, z], [x, y, F], CREAM, lead * 0.8 * side, 1.2, 3);
        const axes = axesOf(acts[act]);
        const beaten = acts[act].trace?.includes("buys")
          ? beatenBy(
              model,
              "maths",
              models.filter((m) => within(m, range)),
            )
          : undefined;
        if (beaten && !within(model, range)) {
          better = beaten.index;
          const o = better * 3;
          line(
            wires,
            [x, y, z],
            [now.at[o], now.at[o + 1], now.at[o + 2]],
            HOT,
            lead,
            2,
          );
          const q = project(now.at[o], now.at[o + 1], now.at[o + 2]);
          all.push({
            key: "beaten",
            text: beaten.name,
            x: q.x,
            y: q.y - 18,
            shift: q.x > area.x + area.w * 0.6 ? -1 : 0,
            tone: "name",
            alpha: lead,
            rank: 1,
          });
        }
        const say = (
          key: string,
          axis: AxisId,
          at: number[],
          dx: number,
          dy: number,
          shift: number,
          alpha: number,
        ) => {
          const q = project(at[0], at[1], at[2]);
          all.push({
            key,
            text: valueWords(model, axis),
            x: q.x + dx,
            y: q.y + dy,
            shift,
            tone: "pick",
            alpha: lead * alpha,
            rank: 0,
          });
        };
        say("pick:y", axes.y, [L, y, F], -8, 0, -1, seen.y);
        say(
          "pick:x",
          axes.x,
          [x, B, F],
          -6 * slant,
          15,
          lerp(-0.5, -0.9, slant),
          seen.x,
        );
        say(
          "pick:z",
          axes.z,
          [R, B, z],
          9 * slant + 8 * above,
          lerp(15, 9, slant) * (1 - above),
          lerp(-0.5 * side, 0, slant),
          side > 0.02 || slant > 0.3 || pose.pitch > 60 ? seen.z : 0,
        );
      }
      if (open > 0.6)
        for (const { k, column } of chains[focus]) {
          const q = project(
            threads[k * 3],
            threads[k * 3 + 1],
            threads[k * 3 + 2],
          );
          all.push({
            key: `knot:${column}`,
            text: `${Math.round(model.scores[LOOM[column]]![0])}${room.phone ? "" : "%"}`,
            x: q.x,
            y: q.y - 15,
            shift: -0.5,
            tone: "pick",
            alpha: open * now.pick[focus],
            rank: 1,
          });
        }
      else {
        const flip = p.x > area.x + area.w * 0.68;
        all.push({
          key: "pick:name",
          text: model.name,
          x: p.x + (flip ? -14 : 14),
          y: p.y - 16,
          shift: flip ? -1 : 0,
          tone: "pick",
          alpha: now.pick[focus],
          rank: 0,
        });
      }
    }
    // Looking at another does not hide the one that is followed.
    const held = follow.model;
    if (held >= 0 && held !== focus && held !== better && open < 0.5) {
      const p = project(...([0, 1, 2].map((d) => now.at[held * 3 + d]) as Ink));
      const flip = p.x > area.x + area.w * 0.68;
      if (now.size[held] > 2)
        all.push({
          key: "pick:held",
          text: models[held].name,
          x: p.x + (flip ? -14 : 14),
          y: p.y - 16,
          shift: flip ? -1 : 0,
          tone: "pick",
          alpha: now.pick[held],
          rank: 1,
        });
    }
    for (const { i, dx, dy, shift } of names) {
      if (i === focus || i === better || i === held) continue;
      const p = project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
      all.push({
        key: `name:${i}`,
        text: models[i].name,
        x: p.x + dx,
        y: p.y + dy,
        shift,
        tone: "name",
        alpha: focus >= 0 && !follow.maker ? 0.45 : 1,
        rank: 5,
      });
    }

    painter.draw(scene, camera);
    writer.write(all, size.w);
    if (
      travelled < 1.5 &&
      (t < 0.02 || t > 0.98) &&
      drag.id < 0 &&
      Math.abs(turn.yaw - turn.toYaw) < 0.4
    ) {
      if (!named) {
        nameThem(acts[act], area);
        moving = 1;
      }
    } else if (travelled > 6) {
      names = [];
      named = false;
    }
    born = false;
    // Blocks travel under a mouse that rests.
    if (mouse && drag.id < 0) setHover(nearestTo(mouse.x, mouse.y, 14), false);
    if (moving > 0.01 || quiet > 0.004 || drag.id >= 0) wake(false);
    else last = 0;
  };
  const wake = (stir = true) => {
    if (stir) stirred = performance.now();
    if (!frame) frame = requestAnimationFrame(paint);
  };

  /* ---- The reader's hand ------------------------------------------------- */
  const spot = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const nearestTo = (x: number, y: number, room: number) => {
    let best = -1;
    let least = room;
    const near = (
      i: number,
      at: ArrayLike<number>,
      k: number,
      extra: number,
    ) => {
      const p = project(at[k], at[k + 1], at[k + 2]);
      // Among equals the brighter one wins: it is the one that is looked for.
      const far = Math.hypot(p.x - x, p.y - y) - extra - now.lit[i] * 3;
      if (far < least) [least, best] = [far, i];
    };
    for (let i = 0; i < n; i += 1)
      if (now.size[i] > 2) near(i, now.at, i * 3, now.size[i] / 2);
    if (acts[act]?.shape === "loom")
      knots.forEach(({ model }, k) => {
        if (now.lit[model.index] > 0.5) near(model.index, threads, k * 3, 3);
      });
    return best;
  };
  const setHover = (i: number, stir = true) => {
    if (i === hover) return;
    hover = i;
    stage.toggleAttribute("data-over", i >= 0);
    wake(stir);
  };
  const move = (event: PointerEvent) => {
    const { x, y } = spot(event);
    if (drag.id === event.pointerId) {
      const [dx, dy] = [x - drag.x, y - drag.y];
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        calls.onTurn();
        stage.setPointerCapture(event.pointerId);
        stage.toggleAttribute("data-turning", true);
        mouse = null;
        setHover(-1);
      }
      turn.toYaw = drag.yaw - dx * 0.28;
      if (event.pointerType === "mouse") turn.toPitch = drag.pitch + dy * 0.22;
      wake();
      return;
    }
    if (event.pointerType !== "mouse") return;
    mouse = { x, y };
    setHover(nearestTo(x, y, 14));
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const { x, y } = spot(event);
    Object.assign(drag, {
      id: event.pointerId,
      x,
      y,
      yaw: turn.toYaw,
      pitch: turn.toPitch,
      moved: false,
    });
  };
  const up = (event: PointerEvent) => {
    if (drag.id !== event.pointerId) return;
    drag.id = -1;
    stage.toggleAttribute("data-turning", false);
    if (drag.moved) settle();
    else if (event.type === "pointerup") {
      const { x, y } = spot(event);
      calls.onPick(nearestTo(x, y, event.pointerType === "mouse" ? 14 : 24));
    }
    wake();
  };
  /** Near a wall's front, the room squares up to it. */
  const settle = () => {
    const base = acts[act];
    const pose = (room.phone && base.phone) || base.pose;
    const yaw = pose.yaw + turn.toYaw;
    const pitch = pose.pitch + turn.toPitch;
    for (const wall of [0, 90])
      if (Math.abs(yaw - wall) < 9 && pitch < 12) {
        turn.toYaw = wall - pose.yaw;
        turn.toPitch = -pose.pitch;
      }
    turn.toYaw = clamp(turn.toYaw, -45 - pose.yaw, 135 - pose.yaw);
    turn.toPitch = clamp(turn.toPitch, -pose.pitch, 90 - pose.pitch);
  };
  const leave = () => {
    mouse = null;
    if (drag.id < 0) setHover(-1);
  };
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerdown", down);
  stage.addEventListener("pointerup", up);
  stage.addEventListener("pointercancel", up);
  stage.addEventListener("pointerleave", leave);
  const seenAgain = () => {
    if (!document.hidden) wake();
  };
  document.addEventListener("visibilitychange", seenAgain);

  return {
    set(next: Setting) {
      const resized =
        !setting ||
        setting.size.w !== next.size.w ||
        setting.size.h !== next.size.h;
      setting = next;
      if (resized)
        painter.resize(next.size.w, next.size.h, pixels.ratio(), pixels.fine());
      relayout();
      names = [];
      named = false;
      wake();
    },
    scroll(to: number) {
      if (to === target && place >= 0) return;
      target = to;
      wake();
    },
    /** Turns to a wall, the floor or the corner. */
    aim(yaw: number, pitch: number) {
      const { pose } = acts[acts.length - 1];
      turn.toYaw = yaw - pose.yaw;
      turn.toPitch = pitch - pose.pitch;
      named = false;
      wake();
    },
    wake: () => wake(),
    /** For the tests: where a model's block stands on the stage. */
    where(i: number) {
      return project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
    },
    stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = -1;
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerdown", down);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", up);
      stage.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", seenAgain);
      writer.clear();
      painter.dispose();
      canvas.remove();
    },
  };
}
export type World = NonNullable<ReturnType<typeof createWorld>>;
