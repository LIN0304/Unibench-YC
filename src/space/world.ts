/*
 * One room in the reader's hands: the city of every model, or the room whose
 * sides they choose. It holds one mark per model, and the reader may walk all
 * the way round it: the walls that stand are always the two behind the
 * models, and the words always lie on the two edges in front. It stays where
 * it was left. It rests when nothing moves.
 */
import { EMBER_RAMP, LINE_MARK, LOCK, inkRgb01 } from "../lib/inks";
import { markUrl } from "../components/CompanyMark";
import { prefersReducedMotion } from "../lib/motion";
import { placeNames } from "../lib/placeNames";
import type { RoomLook } from "./acts";
import {
  OTHERS,
  campOf,
  campWord,
  countOf,
  inView,
  makerWord,
  makers,
  models,
  testById,
  valueOn,
  valueWords,
} from "./data";
import type { Added, AxisId, Camp, Range, SpaceModel } from "./data";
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
  FLAT_FOV,
  along,
  cityCell,
  cityThick,
  clamp,
  combHalf,
  fovAt,
  laneZ,
  lanes,
  layoutOf,
  luck,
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
/** Who stands out: one model, one company's, or one camp's. */
export interface Follow {
  model: number;
  maker: string;
  camp?: Camp;
}
export const NOBODY: Follow = { model: -1, maker: "" };
export interface Setting {
  size: { w: number; h: number };
  /** The words stand over the picture: a phone or a small tablet. */
  stacked: boolean;
  /** The room the words leave for the picture. */
  area: Area;
  range: Range;
  /** Older models the reader added: they shine like the new ones. */
  added: Added;
  follow: Follow;
  axes: Axes;
}
export interface Calls {
  onPick: (model: number) => void;
  /** The reader turned the room by hand. */
  onTurn: () => void;
}

type Ink = [number, number, number];
const CREAM = inkRgb01(LOCK);
const RULE = inkRgb01(LINE_MARK);
const EMBER = inkRgb01(EMBER_RAMP[2]);
/** Each camp's colour: now, and for the models of before. */
const INKS: Record<Camp, { lit: Ink; old: Ink }> = {
  closed: { lit: EMBER, old: inkRgb01("#c94a08") },
  open: { lit: inkRgb01("#22b4dc"), old: inkRgb01("#127a99") },
};
const mixInk = (a: Ink, b: Ink, t: number): Ink => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const RAD = Math.PI / 180;

/** Left alone it gives a little to and fro, so its depth is seen. */
const SWAY_MS = 24_000;
const BUILD_MS = 1500;
const NAME_HIGH = 18;
/** Degrees for each px of a drag, and how soon a push runs out. */
const TURN = { yaw: 0.34, pitch: 0.24, glide: 2.6 };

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

/** A side of the room as a chart of its own: how many stand in each cell. */
interface Side {
  half: number;
  facing: number;
  cells: Cell[];
  index: Map<string, number>;
  /** Models in view, and all others; and which part of them is open. */
  goal: { lit: Float32Array; old: Float32Array; open: Float32Array };
  lit: Float32Array;
  old: Float32Array;
  open: Float32Array;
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
  on: boolean;
  line: boolean;
  title?: boolean;
  /** A lane of the city: its company's mark, or its camp's name. */
  mark?: string;
  camp?: Camp;
}
export function createWorld(
  stage: HTMLElement,
  words: HTMLElement,
  look: RoomLook,
  calls: Calls,
) {
  // Its own canvas each time: a context once let go does not come back.
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const painter = createPainter(canvas);
  if (!painter) return null;
  stage.prepend(canvas);

  const city = look.shape === "city";
  const n = models.length;
  const now = {
    at: new Float32Array(n * 3),
    /** Where it was a moment ago: a travelling block draws a short tail. */
    tail: new Float32Array(n * 3),
    size: new Float32Array(n),
    lit: new Float32Array(n),
    pick: new Float32Array(n),
  };
  const scene: Scene = {
    panels: batch(BLOCK, 1),
    walls: batch(LINE, 240),
    cells: batch(CELL, 6000),
    blocks: batch(BLOCK, n),
    threads: batch(LINE, n * 3),
  };

  let setting: Setting | null = null;
  /** In the sixty days, or added by the reader; in the city everyone is. */
  const shines = (model: SpaceModel) =>
    city || inView(model, setting!.range, setting!.added);
  let room: Room = { w: 600, h: 400, d: 600, phone: false };
  let layout: Layout | null = null;
  let sides: Side[] = [];
  let combed = "";
  /** How far the tallest tower reaches. */
  let high = 0;
  let born = true;
  let birth = 0;
  let frame = 0;
  let last = 0;
  let stirred = 0;
  let watched = true;
  let hover = -1;
  /** Where a mouse rests on the picture. */
  let mouse: { x: number; y: number } | null = null;
  let names: { i: number; dx: number; dy: number; shift: number }[] = [];
  let named = false;
  let quiet = 0;
  /** Degrees away from where the room is first seen from. */
  const turn = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
  /** The push a drag left behind, in degrees a second. */
  const glide = { yaw: 0, pitch: 0 };
  /** Once the reader has turned it, it no longer moves by itself. */
  let touched = false;
  /** Which of its two edges words stand on, and how plainly. */
  const edge = { x: { side: 1, seen: 1 }, z: { side: 1, seen: 1 } };
  const ticks = new Map<string, TickState>();
  const drag = {
    ...{ id: -1, x: 0, y: 0, yaw: 0, pitch: 0, moved: false },
    ...{ lastX: 0, lastY: 0, time: 0 },
  };
  let project = (_x: number, _y: number, _z: number) => ({
    ...{ x: 0, y: 0, near: 1 },
  });
  const pacing = pacer();
  const base = () => (room.phone && look.phone) || look.pose;

  /* ---- The room and its axes ------------------------------------------- */
  const relayout = () => {
    if (!setting) return;
    const { area, range, axes, stacked: phone } = setting;
    const margin = phone ? { x: 50, y: 74 } : { x: 88, y: 86 };
    const w = clamp(area.w - margin.x, 200, 980);
    const h = Math.max(130, area.h - margin.y);
    room = {
      ...{ w, phone },
      h: Math.min(h, w * 1.1),
      // Every lane of the city is as wide as its name is high.
      d: city ? w * (phone ? 1.55 : 1.1) : w,
    };
    layout = layoutOf(look.shape, axes, range, room, setting.added);
    const { at, size } = layout;
    high = 0;
    if (city)
      for (let i = 0; i < n; i += 1)
        high = Math.max(
          high,
          room.h / 2 + at[i * 3 + 1] + (size[i] * cityThick(room)) / 2,
        );
    const { floor, wall } = combHalf(room);
    const long = [room.w, room.h, room.d];
    if (combed !== `${floor},${wall},${long}`) {
      combed = `${floor},${wall},${long}`;
      sides = LIES.map(([u, v], facing) => {
        const half = facing ? wall : floor;
        const cells = comb(long[u], long[v], half);
        const empty = () => new Float32Array(cells.length);
        return {
          ...{ half, facing, cells },
          index: new Map(cells.map((cell, c) => [cellKey(cell, half), c])),
          goal: { lit: empty(), old: empty(), open: empty() },
          ...{ lit: empty(), old: empty(), open: empty() },
        };
      });
    }
    for (const side of sides) {
      const [u, v] = LIES[side.facing];
      const { goal } = side;
      const all = new Float32Array(side.cells.length);
      for (const part of [goal.lit, goal.old, goal.open]) part.fill(0);
      for (const model of models) {
        const i = model.index;
        if (!size[i]) continue;
        const cell = cellOf(at[i * 3 + u], at[i * 3 + v], side.half);
        const c = side.index.get(cellKey(cell, side.half));
        if (c === undefined) continue;
        (shines(model) ? goal.lit : goal.old)[c] += 1;
        all[c] += 1;
        if (model.open) goal.open[c] += 1;
      }
      for (let c = 0; c < all.length; c += 1) {
        // Four in a cell is as bright as it gets.
        goal.lit[c] = Math.min(1, Math.sqrt(goal.lit[c]) / 2);
        goal.old[c] = Math.min(1, Math.sqrt(goal.old[c]) / 2);
        goal.open[c] /= all[c] || 1;
      }
    }
    retick();
  };

  /** The words on the axes this room wants, each at its new place. */
  const retick = () => {
    const { range, axes } = setting!;
    for (const state of ticks.values()) state.on = false;
    const want = (
      key: string,
      tick: Omit<TickState, "px" | "alpha" | "toPx" | "on">,
      px: number,
    ) => {
      const id = `${tick.dim}:${key}`;
      const state = ticks.get(id);
      if (state) Object.assign(state, tick, { toPx: px, on: true });
      else ticks.set(id, { ...tick, px, alpha: 0, toPx: px, on: true });
    };
    if (city) {
      const { first, quarters, wide: cell } = cityCell(room);
      for (let q = first; q < first + quarters; q += 1)
        if (q % 4 === 0)
          want(
            `date:${q / 4}`,
            { dim: "x", text: String(q / 4), line: true },
            -room.w / 2 + 10 + (q - first) * cell,
          );
      lanes.forEach(({ camp, maker }, i) =>
        want(
          `lane:${i}`,
          {
            ...{ dim: "z", line: false, camp },
            text: maker
              ? makerWord(maker)
              : `${campWord[camp]} ${countOf(camp)}`,
            mark: maker && maker !== OTHERS ? markUrl(maker) : undefined,
            title: !maker,
          },
          laneZ(i, room),
        ),
      );
      return;
    }
    for (const dim of ["x", "y", "z"] as const) {
      const axis = axes[dim];
      const kind =
        axis === "maker" || axis === "date" || axis === "price"
          ? axis
          : axis === "job"
            ? "job"
            : "share";
      for (const tick of ticksOf(axis, range))
        want(
          `${kind}:${tick.id ?? tick.text}`,
          { dim, text: tick.text, line: !!tick.line },
          along(dim, axis, room, tick.at),
        );
      const title = axisTitle(axis, room.phone);
      if (title)
        want(
          `title:${title}`,
          { dim, text: title, line: false, title: true },
          dim === "y" ? room.h / 2 : 0,
        );
      if (
        dim !== "y" &&
        models.some((m) => shines(m) && valueOn(m, axis) === null)
      )
        want(
          "none",
          {
            ...{ dim, line: false },
            text:
              axis === "price"
                ? "No price"
                : axis === "job"
                  ? "Not measured"
                  : "Not tested",
          },
          dim === "z"
            ? room.d / 2 - shelf(room) / 2 + 3
            : -room.w / 2 + shelf(room) / 2 - 3,
        );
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

  /* ---- Words over the picture ------------------------------------------- */
  const writer = createWriter(words);

  /** The names worth saying in the room, most telling first. */
  const tellers = (): SpaceModel[] => {
    const { follow, axes } = setting!;
    // An older model has no name here until the reader adds it.
    const lit = models.filter(shines);
    if (city) return [];
    if (follow.maker)
      return lit.filter((m) => m.maker === follow.maker).reverse();
    if (axes.y === "maker" || axes.y === "date") return [];
    const up = lit
      .filter((m) => valueOn(m, axes.y) !== null)
      .sort((a, b) => valueOn(b, axes.y)! - valueOn(a, axes.y)!);
    return [...up.slice(0, 7), ...up.slice(-2)];
  };
  const nameThem = (area: Area) => {
    const first = tellers()
      .filter(({ index }) => now.size[index] >= 2)
      .slice(0, room.phone ? 6 : 11)
      .map(({ index }) => index);
    const said = new Set(first);
    const order = [
      ...first,
      ...models
        .map((m) => m.index)
        .filter((i) => !said.has(i) && now.size[i] > 1 && now.lit[i] > 0.5),
    ];
    const marks = order.map((i, k) => {
      const at = project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
      return {
        ...{ x: at.x, y: at.y },
        widths: k < first.length ? [wide(models[i].name)] : [],
      };
    });
    const places = placeNames(marks, {
      inside: {
        ...{ x1: area.x, x2: area.x + area.w + 8 },
        ...{ y1: area.y + 14, y2: area.y + area.h - 40 },
      },
      lines: [],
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
  const paint = (time: number) => {
    frame = 0;
    if (!setting || !layout) return;
    const still = prefersReducedMotion();
    const dt = Math.min(0.05, last ? (time - last) / 1000 : 0.016);
    last = time;
    const { follow, size, area, axes } = setting;
    if (pacing.frame(time))
      painter.resize(size.w, size.h, pacing.ratio(), pacing.fine());
    const ease = (rate: number) =>
      still || born ? 1 : 1 - Math.exp(-dt * rate);
    let moving = 0;
    const toward = (from: number, to: number, share: number) => {
      const next = from + (to - from) * share;
      moving = Math.max(moving, Math.abs(to - next));
      return Math.abs(to - next) < 0.002 ? to : next;
    };

    // Where the reader stands. A push runs on and runs out; then it stays.
    const pose0 = base();
    if (drag.id < 0 && (glide.yaw || glide.pitch)) {
      turn.toYaw += glide.yaw * dt;
      turn.toPitch = clamp(
        turn.toPitch + glide.pitch * dt,
        (city ? 4 : 0) - pose0.pitch,
        90 - pose0.pitch,
      );
      const left = still ? 0 : Math.exp(-dt * TURN.glide);
      glide.yaw *= left;
      glide.pitch *= left;
      if (Math.abs(glide.yaw) + Math.abs(glide.pitch) < 0.6)
        glide.yaw = glide.pitch = 0;
      moving = 1;
    }
    turn.yaw = toward(turn.yaw, turn.toYaw, ease(drag.id < 0 ? 12 : 26));
    turn.pitch = toward(turn.pitch, turn.toPitch, ease(drag.id < 0 ? 12 : 26));
    const awake = still
      ? 0
      : 1 - smooth(clamp((time - stirred - SWAY_MS) / 2500));
    quiet = toward(
      quiet,
      touched || drag.id >= 0 || !watched ? 0 : awake,
      ease(1.6),
    );
    const pose = {
      yaw: pose0.yaw + turn.yaw + Math.sin(time / 2600) * 4 * quiet,
      pitch: clamp(pose0.pitch + turn.pitch, city ? 4 : 0, 90),
      fov: pose0.fov,
    };
    const [sin, cos] = [Math.sin(pose.yaw * RAD), Math.cos(pose.yaw * RAD)];
    const up = Math.sin(pose.pitch * RAD);
    const [hw, hh, hd] = [room.w / 2, room.h / 2, room.d / 2];
    const lid = city ? -hh + high : hh;
    const reach = Math.hypot(room.w, room.h, room.d) / 2;
    const flat = 1 - (fovAt(pose) - FLAT_FOV) / (pose.fov - FLAT_FOV);

    // The edges in front of the reader. Words go before they change sides.
    const front = (state: { side: number; seen: number }, toward_: number) => {
      const want = Math.abs(toward_) < 0.03 ? state.side : toward_ < 0 ? -1 : 1;
      if (want !== state.side && (state.seen < 0.06 || still || born))
        state.side = want;
      state.seen = toward(state.seen, want === state.side ? 1 : 0, ease(16));
    };
    front(edge.x, sin);
    front(edge.z, cos);
    // R and F are in front of the models, L and K behind them.
    const [R, F] = [hw * edge.x.side, hd * edge.z.side];
    const [L, K, B] = [-R, -F, -hh];
    /** Which way on the screen each front edge looks: -1 left, 1 right. */
    const [outX, outZ] = [edge.x.side * cos, -edge.z.side * sin];

    // Room for the words on the side they stand.
    const [right, left] = [
      Math.max(smooth(clamp(outX * 1.6)), smooth(clamp(outZ * 1.6)) * 0.4),
      Math.max(smooth(clamp(-outX * 1.6)), smooth(clamp(-outZ * 1.6)) * 0.4),
    ];
    const beside = city ? (room.phone ? 106 : 124) : room.phone ? 40 : 62;
    const pad = {
      l: (city ? 8 : room.phone ? 38 : 44) + left * beside * (city ? 1 : 0.6),
      r: 8 + right * beside,
      ...{ t: city ? 8 : 28, b: city ? 26 : 46 },
    };
    const inner = {
      ...{ w: area.w - pad.l - pad.r, h: area.h - pad.t - pad.b },
    };
    let zoom = 1;
    let centre = { x: size.w / 2, y: size.h / 2 };
    const see = () =>
      lookFrom(
        ...([pose.yaw, pose.pitch, fovAt(pose), zoom] as const),
        ...([size, centre, reach, 0.34 * (1 - flat)] as const),
      );
    let camera: Camera & Pick<ReturnType<typeof lookFrom>, "project"> = see();
    for (let pass = 0; pass < 4; pass += 1) {
      camera = see();
      let [x1, x2, y1, y2] = [Infinity, -Infinity, Infinity, -Infinity];
      // No tower of the city stands in a corner: those may be cut off.
      const cut = city ? 0.9 : 1;
      for (const x of [-hw, hw])
        for (const z of [-hd, hd])
          for (const [y, s] of [
            [B, cut],
            [lid, city ? 0.78 : 1],
          ]) {
            const p = camera.project(x * s, y, z * s);
            [x1, x2] = [Math.min(x1, p.x), Math.max(x2, p.x)];
            [y1, y2] = [Math.min(y1, p.y), Math.max(y2, p.y)];
          }
      const grow = Math.min(inner.w / (x2 - x1), inner.h / (y2 - y1));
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

    if (born) birth = still ? -1e9 : time;
    const age = time - birth;
    const building = age < BUILD_MS + 700;
    if (building) moving = 1;

    // Every block on its way to its place.
    const picks = (i: number) => i === follow.model || i === hover;
    const chosen = Boolean(follow.maker || follow.camp);
    let travelled = 0;
    for (let i = 0; i < n; i += 1) {
      const model = models[i];
      const share = ease(9 + luck(i) * 7);
      for (let d = 0; d < 3; d += 1) {
        const k = i * 3 + d;
        now.at[k] = toward(now.at[k], layout.at[k], share);
        travelled = Math.max(travelled, Math.abs(layout.at[k] - now.at[k]));
      }
      const mine = follow.maker
        ? model.maker === follow.maker
        : follow.camp === campOf(model);
      const inside = shines(model);
      const bright = chosen ? (mine ? 1 : inside ? 0.16 : 0) : Number(inside);
      let side = layout.size[i];
      // The first look builds the city in the order the models came out.
      if (building) {
        const own = clamp((age - (i / n) * BUILD_MS) / 520);
        if (own < 1) {
          side *= Math.min(1, own * 3);
          now.size[i] = side;
          now.at[i * 3 + 1] += (1 - own) ** 3 * room.h * 0.5;
        }
      }
      if (side > 0.5 && (mine || picks(i)) && !inside)
        side = Math.max(side, room.phone ? 8 : 10);
      now.size[i] = toward(
        now.size[i],
        picks(i) && side > 0.5 ? side * 1.3 : side,
        ease(10),
      );
      now.lit[i] = toward(now.lit[i], bright, ease(7));
      now.pick[i] = toward(now.pick[i], picks(i) ? 1 : 0, ease(14));
    }

    const { panels, walls, threads: wires, blocks } = scene;
    panels.count = walls.count = wires.count = 0;
    blocks.count = scene.cells!.count = 0;
    // An axis is read from its side or from above, never end on.
    const plain = (across: number) =>
      smooth(clamp((Math.max(Math.abs(across), up) - 0.12) / 0.3));
    const seen = {
      x: plain(cos) * edge.z.seen,
      y: smooth(clamp((Math.cos(pose.pitch * RAD) - 0.12) / 0.3)),
      z: plain(sin) * edge.x.seen,
    };
    // Where the walls meet the floor; everything else is honeycomb.
    line(walls, [L, B, F], [R, B, F], RULE, 0.42 * seen.x);
    line(walls, [R, B, F], [R, B, K], RULE, 0.42 * seen.z);

    // The polished floor the room stands on. Seen edge on it is only a line.
    const level = smooth(clamp(pose.pitch / 14));
    camera.floor = {
      ...{ y: B, half: sides[0].half, power: level },
      gloss: 1 - smooth(clamp((pose.pitch - 60) / 28)),
      seams: city ? 1 : 0.75,
      spread: Math.min(room.w, room.d) * (city ? 0.16 : 0.1),
      waves: still
        ? []
        : [{ x: 0, z: 0, age: Math.max(0, age - BUILD_MS * 0.4) / 1000 }],
    };
    camera.seconds = still ? 0 : time / 1000;
    camera.window = {
      ...{ x: area.x - 30, y: area.y - 10, w: area.w + 60, h: area.h + 30 },
      soft: room.phone ? 26 : 60,
    };
    // How plainly the reader faces each side.
    const facing = [
      clamp(up * 2.2),
      city ? 0 : clamp(Math.abs(sin) * 1.6 - 0.12),
      city ? 0 : clamp(Math.abs(cos) * 1.6 - 0.12),
    ];
    const shade = look.shadows ?? 0.55;
    const long = [room.w, room.h, room.d];
    const wave = still ? 1 : clamp(age / 1500);
    for (const part of sides) {
      const [u, v] = LIES[part.facing];
      const { data } = scene.cells!;
      const share = ease(7);
      for (let c = 0; c < part.cells.length; c += 1) {
        const cell = part.cells[c];
        part.lit[c] = toward(part.lit[c], part.goal.lit[c], share);
        part.old[c] = toward(part.old[c], part.goal.old[c], share);
        part.open[c] = toward(part.open[c], part.goal.open[c], share);
        if (facing[part.facing] < 0.02) continue;
        const at = [0, 0, 0];
        at[u] = cell.u;
        at[v] = cell.v;
        at[part.facing === 0 ? 1 : part.facing === 1 ? 0 : 2] =
          part.facing === 0 ? B : part.facing === 1 ? L : K;
        // Thinner towards the edges, so it never ends in a frame.
        const rimward = Math.max(
          Math.abs(cell.u) / (long[u] / 2),
          Math.abs(cell.v) / (long[v] / 2),
        );
        const thin = 1 - 0.85 * smooth(clamp(rimward * 1.8 - 0.8));
        const came = smooth(
          clamp(wave * 2 - (at[0] / room.w + 0.5) - (at[1] / room.h + 0.5) / 2),
        );
        const crest = wave < 1 ? came * (1 - came) * 4 : 0;
        let warm = 0;
        if (mouse && !still && drag.id < 0) {
          const p = camera.project(at[0], at[1], at[2]);
          warm = clamp(1 - Math.hypot(p.x - mouse.x, p.y - mouse.y) / 110) ** 2;
        }
        const [hot, cold] = [part.lit[c], part.old[c]];
        // Seen straight on, the dots say it all: a wall lights up only where
        // the reader sees it at a slant, as a chart of its own.
        const fill =
          (hot * 0.5 + cold * 0.22) * shade * level + warm * 0.08 + crest * 0.2;
        const rim =
          // The floor has a honeycomb of its own.
          (part.facing ? lerp(0.05, 0.1, level) * thin : 0) +
          (hot * 0.4 + cold * 0.2) * level +
          warm * 0.3 +
          crest * 0.4;
        const clear = facing[part.facing] * came;
        const seenRim = Math.min(1, rim) * clear;
        const k = scene.cells!.count * CELL;
        if (seenRim < 0.012 || k + CELL > data.length) continue;
        const ink = mixInk(
          RULE,
          mixInk(EMBER, INKS.open.lit, part.open[c]),
          Math.max(clamp(hot * 1.6) * level, cold * 0.5 * level, warm, crest),
        );
        data.set(
          [...at, part.half, ...ink, fill * clear, seenRim, part.facing],
          k,
        );
        scene.cells!.count += 1;
      }
    }

    const all: Word[] = [];
    for (const [key, tick] of ticks) {
      tick.alpha = toward(tick.alpha, Number(tick.on), ease(8));
      tick.px = toward(tick.px, tick.toPx, ease(9));
      if (tick.alpha < 0.01 && !tick.on) {
        ticks.delete(key);
        continue;
      }
      const { px, dim } = tick;
      if (tick.line) {
        const strong = tick.alpha * 0.5;
        // Only a notch at the number.
        const notch = room.phone ? 5 : 7;
        const [nx, nz] = [notch * edge.x.side, notch * edge.z.side];
        if (dim === "y") {
          line(walls, [L, px, F], [L, px, F - nz], RULE, strong);
          line(walls, [R, px, K], [R - nx, px, K], RULE, strong);
        } else if (dim === "x")
          line(walls, [px, B, F], [px, B, F - nz], RULE, strong * seen.x);
        else line(walls, [R, B, px], [R - nx, B, px], RULE, strong * seen.z);
      }
      const rank = tick.title ? 2 : key.endsWith(":none") ? 2.5 : 3;
      const tone = tick.title ? (tick.camp ?? "title") : "tick";
      // Two sets of words are never seen at once: one goes, then one comes.
      const alpha = smooth(clamp((tick.alpha - 0.45) / 0.5)) * seen[dim];
      const word = { key, text: tick.text, tone, alpha, rank } as const;
      if (dim === "y") {
        // On whichever end of the two walls is furthest left.
        const p =
          edge.x.side * edge.z.side > 0 ? project(L, px, F) : project(R, px, K);
        all.push(
          tick.title
            ? {
                ...word,
                x: p.x - (room.phone ? 34 : 44),
                y: p.y - 20 - (room.phone ? 24 * (1 - flat) : 0),
                shift: 0,
              }
            : { ...word, x: p.x - 8, y: p.y, shift: -1 },
        );
        continue;
      }
      const out = dim === "x" ? outZ : outX;
      const p = dim === "x" ? project(px, B, F) : project(R, B, px);
      const slant = clamp(out * 1.7, -1, 1);
      if (city && dim === "z") {
        // Names beside the lanes; only their marks where the lanes come
        // straight at the reader and there is no room for a name.
        const besides = Math.abs(slant) > 0.45;
        if (!besides && !tick.mark && !tick.title) continue;
        const shift = slant / 2 - 0.5;
        // Never past the edge of the picture.
        const wide = besides || tick.title ? tick.text.length * 7 + 26 : 16;
        const x = clamp(
          p.x + slant * 9,
          area.x + 4 - shift * wide,
          area.x + area.w - 2 - (1 + shift) * wide,
        );
        all.push({
          ...word,
          key: `${key}:${besides}`,
          text: besides ? tick.text : "",
          ...(tick.mark ? { mark: tick.mark } : {}),
          ...(besides || !tick.mark ? {} : { px: 14 }),
          ...(tick.title && !besides ? { text: tick.text } : {}),
          y: p.y + (1 - Math.abs(slant)) * (tick.title ? 34 : 14),
          ...{ x, shift },
          tone: tick.title ? tick.camp! : "tick",
        });
        continue;
      }
      const row =
        key.startsWith("x:maker") && Math.abs(slant) < 0.5
          ? makers.map(makerWord).indexOf(tick.text) % 2
          : 0;
      all.push({
        ...word,
        x: p.x + slant * (tick.title ? 40 : 8),
        y:
          p.y +
          lerp(15, 9, Math.abs(slant)) +
          (tick.title ? 21 + Math.abs(slant) * 12 : 0) +
          row * 16,
        shift: slant / 2 - 0.5,
      });
    }

    // The models. Every one is a cut hexagon, in the colour of its camp.
    const faces: {
      i: number;
      s: number;
      x: number;
      y: number;
      near: number;
    }[] = [];
    const form = city ? COLUMN_FORM : DOT_FORM;
    const tall = city ? cityThick(room) : 1;
    for (let i = 0; i < n; i += 1) {
      const s = now.size[i];
      if (s < 0.3) continue;
      const k = i * 3;
      const [x, y, z] = [now.at[k], now.at[k + 1], now.at[k + 2]];
      const [bright, pick] = [now.lit[i], now.pick[i]];
      const inks = INKS[campOf(models[i])];
      let ink = mixInk(inks.old, inks.lit, bright);
      // In the city all are lit; those that do not count sink into the dark.
      if (city && bright < 1)
        ink = ink.map((part) => part * lerp(0.42, 1, bright)) as Ink;
      ink = mixInk(ink, CREAM, pick);
      blocks.data.set(
        [x, y, z, s, s * tall, s, ...ink, 1, 0, 0, form, 0],
        blocks.count * BLOCK,
      );
      blocks.count += 1;
      for (let d = 0; d < 3; d += 1)
        now.tail[k + d] = lerp(now.tail[k + d], now.at[k + d], ease(7));
      if (city) continue;
      const [tx, ty, tz] = [now.tail[k], now.tail[k + 1], now.tail[k + 2]];
      if (s > 15 && bright > 0.6 && markUrl(models[i].maker))
        faces.push({ i, s, ...project(x, y, z) });
      if (Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tz - z) > 4)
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
        ...{ key: `mark:${i}`, text: "", mark: markUrl(models[i].maker) },
        ...{ x, y, shift: -0.5, tone: "mark", rank: 6, firm: true, alpha: 1 },
        px: Math.round(s * near * 0.5),
      });
    });

    // A maker's path: its models in the order they came out.
    if (follow.maker && !city) {
      let was = -1;
      for (const { index: i, maker } of models) {
        if (maker !== follow.maker || now.size[i] < 2) continue;
        if (
          valueOn(models[i], axes.x) === null ||
          valueOn(models[i], axes.z) === null
        )
          continue;
        if (was >= 0)
          line(
            wires,
            [now.at[was * 3], now.at[was * 3 + 1], now.at[was * 3 + 2]],
            [now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]],
            ...([CREAM, 0.62, 1.4] as const),
          );
        was = i;
      }
    }

    // The one in question: down to the floor and out to both walls.
    const name = (i: number, tone: "pick" | "name", rank: number) => {
      const p = project(
        now.at[i * 3],
        now.at[i * 3 + 1] + (city ? now.size[i] * 0.6 : 0),
        now.at[i * 3 + 2],
      );
      const flip = p.x > area.x + area.w * 0.62;
      all.push({
        ...{ key: `${tone}:${i}`, text: models[i].name, tone, rank },
        ...{ x: p.x + (flip ? -12 : 12), y: p.y - 16, shift: flip ? -1 : 0 },
        alpha: now.pick[i],
      });
    };
    const focus = hover >= 0 ? hover : follow.model;
    if (focus >= 0 && now.size[focus] > 2) {
      const model = models[focus];
      const [x, y, z] = [0, 1, 2].map((d) => now.at[focus * 3 + d]);
      const lead = city ? 0 : now.pick[focus];
      if (lead > 0.02) {
        const pen = [CREAM, lead * 0.8, 1.2, 3] as const;
        line(wires, [x, y, z], [x, B, z], ...pen);
        line(wires, [x, y, z], [x, y, K], ...pen);
        line(wires, [x, y, z], [L, y, z], ...pen);
        const say = (
          key: string,
          axis: AxisId,
          at: readonly [number, number, number],
          out: number,
          visible: number,
        ) => {
          const q = project(...at);
          const slant = clamp(out * 1.7, -1, 1);
          all.push({
            ...{ key, text: valueWords(model, axis), tone: "pick", rank: 0 },
            x: q.x + slant * 8,
            y: q.y + lerp(15, 9, Math.abs(slant)),
            shift: slant / 2 - 0.5,
            alpha: lead * visible,
          });
        };
        const q =
          edge.x.side * edge.z.side > 0 ? project(L, y, F) : project(R, y, K);
        all.push({
          ...{ key: "pick:y", text: valueWords(model, axes.y), tone: "pick" },
          ...{ x: q.x - 8, y: q.y, shift: -1, rank: 0, alpha: lead * seen.y },
        });
        say("pick:x", axes.x, [x, B, F], outZ, seen.x);
        say("pick:z", axes.z, [R, B, z], outX, seen.z);
      }
      name(focus, "pick", 0);
    }
    // Looking at another does not hide the one that is followed.
    const held = follow.model;
    if (held >= 0 && held !== focus && now.size[held] > 2)
      name(held, "name", 1);
    for (const { i, dx, dy, shift } of names) {
      if (i === focus || i === held) continue;
      const p = project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
      all.push({
        ...{ key: `name:${i}`, text: models[i].name, tone: "name", rank: 5 },
        ...{ x: p.x + dx, y: p.y + dy, shift },
        alpha: focus >= 0 && !follow.maker ? 0.45 : 1,
      });
    }

    painter.draw(scene, camera);
    writer.write(all, size.w);
    const turning =
      drag.id >= 0 ||
      !!glide.yaw ||
      Math.abs(turn.yaw - turn.toYaw) + Math.abs(turn.pitch - turn.toPitch) >
        0.4;
    if (travelled < 1.5 && !turning) {
      if (!named) {
        nameThem(area);
        moving = 1;
      }
    } else if (names.length) {
      // Which places are free changes as it turns: the names come back after.
      names = [];
      named = false;
    } else named = false;
    born = false;
    // Blocks travel under a mouse that rests.
    if (mouse && drag.id < 0) setHover(nearestTo(mouse.x, mouse.y, 14), false);
    if (watched && (moving > 0.01 || quiet > 0.004 || turning)) wake(false);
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
  const nearestTo = (x: number, y: number, reach: number) => {
    let best = -1;
    let least = reach;
    for (let i = 0; i < n; i += 1) {
      if (now.size[i] <= 2) continue;
      const p = project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]);
      // Among equals the nearer and brighter one wins.
      const far =
        Math.hypot(p.x - x, p.y - y) -
        (now.size[i] * p.near) / 2 -
        now.lit[i] * 3 -
        p.near * 4;
      if (far < least) [least, best] = [far, i];
    }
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
        drag.moved = touched = true;
        calls.onTurn();
        stage.setPointerCapture(event.pointerId);
        stage.toggleAttribute("data-turning", true);
        mouse = null;
        setHover(-1);
      }
      const pose = base();
      turn.toYaw = drag.yaw - dx * TURN.yaw;
      turn.toPitch = clamp(
        drag.pitch + dy * TURN.pitch,
        (city ? 4 : 0) - pose.pitch,
        90 - pose.pitch,
      );
      // How fast it goes now, a little smoothed: the push it leaves with.
      const gap = Math.max(8, event.timeStamp - drag.time) / 1000;
      const speed = (was: number, by: number) =>
        lerp(was, clamp(by / gap, -420, 420), 0.4);
      glide.yaw = speed(glide.yaw, (drag.lastX - x) * TURN.yaw);
      glide.pitch = speed(glide.pitch, (y - drag.lastY) * TURN.pitch);
      Object.assign(drag, { lastX: x, lastY: y, time: event.timeStamp });
      wake();
      return;
    }
    if (event.pointerType !== "mouse") return;
    mouse = { x, y };
    setHover(nearestTo(x, y, 14));
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || drag.id >= 0) return;
    const { x, y } = spot(event);
    glide.yaw = glide.pitch = 0;
    // Taken hold of, it stops where it is.
    turn.toYaw = turn.yaw;
    turn.toPitch = turn.pitch;
    Object.assign(drag, {
      ...{ id: event.pointerId, x, y, yaw: turn.yaw, pitch: turn.pitch },
      ...{ lastX: x, lastY: y, time: event.timeStamp, moved: false },
    });
  };
  const up = (event: PointerEvent) => {
    if (drag.id !== event.pointerId) return;
    drag.id = -1;
    stage.toggleAttribute("data-turning", false);
    // Held still before it was let go: no push.
    if (!drag.moved || event.timeStamp - drag.time > 90)
      glide.yaw = glide.pitch = 0;
    if (!drag.moved && event.type === "pointerup") {
      const { x, y } = spot(event);
      calls.onPick(nearestTo(x, y, event.pointerType === "mouse" ? 14 : 20));
    }
    wake();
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
        painter.resize(
          ...([next.size.w, next.size.h] as const),
          ...([pacing.ratio(), pacing.fine()] as const),
        );
      relayout();
      names = [];
      named = false;
      wake();
    },
    /** Turns to a wall, the floor or the corner, the short way round. */
    aim(yaw: number, pitch: number) {
      const pose = base();
      const to = yaw - pose.yaw;
      glide.yaw = glide.pitch = 0;
      turn.toYaw = to + Math.round((turn.yaw - to) / 360) * 360;
      turn.toPitch = pitch - pose.pitch;
      touched = true;
      wake();
    },
    /** Back to where it is first seen from. */
    home() {
      glide.yaw = glide.pitch = 0;
      turn.toYaw = Math.round(turn.yaw / 360) * 360;
      turn.toPitch = 0;
      touched = false;
      wake();
    },
    /** Whether anyone is looking: out of sight it rests. */
    awake(on: boolean) {
      watched = on;
      if (on) wake();
    },
    wake: () => wake(),
    /** For the tests: where a model's block stands, and where the reader does. */
    where: (i: number) =>
      project(now.at[i * 3], now.at[i * 3 + 1], now.at[i * 3 + 2]),
    pose: () => ({
      yaw: base().yaw + turn.yaw,
      pitch: base().pitch + turn.pitch,
    }),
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
