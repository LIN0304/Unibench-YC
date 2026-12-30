/*
 * The two living pictures of the Agent monitor, painted by the same cells as
 * every other chart (pulse/player.ts). The map: what is done folds up, what
 * runs opens and shows the last thing done, what comes next waits in grey;
 * the companies' marks travel along the lines. The team: every single thing
 * done flies from its agent to what it is, and the streams grow with it.
 */
import type { Scene } from "../../pulse/player";
import {
  AXIS,
  CREAM,
  MUTED,
  RULE,
  STRONG,
  SUBTLE,
  TEXT,
} from "../../pulse/pen";
import type { Pen } from "../../pulse/pen";
import { Sheet, clamp, ease, rgbOf, span } from "../../pulse/sheet";
import type { Rgb } from "../../pulse/sheet";
import type { Room } from "../../pulse/CellStage";
import { YOU, actWords } from "../../agents/play";
import type { Play } from "../../agents/play";
import { along } from "../../agents/lines";
import type { Point } from "../../agents/lines";
import { cellsOf, cross, inkOf, move, person } from "../../agents/pictures";
import type { Hand } from "../../agents/pictures";
import { countAt, nameOf, stepNow } from "../../lib/taskPlan";
import {
  TOOLS,
  after,
  agentAt,
  lanesOf,
  roadOf,
  rowsAt,
  streamAt,
  teamOf,
  waysOf,
} from "./missionLayout";
import type { Tool } from "./missionLayout";

const EMPTY: Rgb = [58, 49, 42];
const SLOT = "#54463b";
const LANE = "#3a2f27";
const PLATE = "#16110d";
const FAIL = "#ff5a4f";
const DARK = "#1a0d04";
/* A mark's number says what it is. */
const TRAINS = 0;
const PARCELS = 8;
const STOPS = 24;
const ACTS = 64;
const EACH = 128;
const mark = (step: number, act: number) => ACTS + step * EACH + act;

function hexagon(x: number, y: number, r: number): Point[] {
  return Array.from({ length: 7 }, (_, k): Point => {
    const turn = (k * Math.PI) / 3 - Math.PI / 2;
    return [x + Math.cos(turn) * r * 1.155, y + Math.sin(turn) * r * 1.155];
  });
}
/** A plate with round corners, crisp at its edge. */
function plate(
  { g, seen }: Pen,
  [x, y, w, h]: readonly [number, number, number, number],
  look: { fill?: string; edge?: string; alpha: number; round?: number },
) {
  if (seen * look.alpha < 0.01 || w < 2 || h < 2) return;
  g.globalAlpha = seen * look.alpha;
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(look.round ?? 18, h / 2));
  if (look.fill) {
    g.fillStyle = look.fill;
    g.fill();
  }
  if (look.edge) {
    g.strokeStyle = look.edge;
    g.lineWidth = 1.5;
    g.stroke();
  }
}
function tick(pen: Pen, x: number, y: number, ink: string, alpha: number) {
  pen.line(
    [
      [x - 5, y],
      [x - 1.4, y + 3.8],
      [x + 5.4, y - 4.4],
    ],
    ink,
    { width: 2, alpha },
  );
}
/** Words that end in an ellipsis where their room does. */
function cut(
  pen: Pen,
  text: string,
  room: number,
  words: { size: number; weight?: number },
) {
  if (pen.wide(text, words) <= room) return text;
  let [from, to] = [0, text.length];
  while (from < to) {
    const middle = (from + to + 1) >> 1;
    if (pen.wide(`${text.slice(0, middle).trimEnd()}…`, words) <= room)
      from = middle;
    else to = middle - 1;
  }
  return `${text.slice(0, from).trimEnd()}…`;
}
/** Words over which a band of light passes: someone is at it. */
function shine(pen: Pen, text: string, x: number, y: number, size: number) {
  const wide = pen.wide(text, { size, weight: 450 });
  const at = ((performance.now() / 1500) % 1) * (wide + 120) - 60;
  const light = pen.g.createLinearGradient(x + at - 46, 0, x + at + 46, 0);
  light.addColorStop(0, MUTED);
  light.addColorStop(0.5, "#ffffff");
  light.addColorStop(1, MUTED);
  pen.g.fillStyle = light;
  pen.g.textAlign = "left";
  pen.g.textBaseline = "alphabetic";
  pen.g.fillText(text, x, y);
}

/* ---- The map -------------------------------------------------------------- */
export const mapHigh = (steps: number, wide: boolean) =>
  Math.max(wide ? 520 : 430, steps * (wide ? 90 : 61));

export function mapPicture(
  play: Play,
  { w, h, wide }: Room,
  hand: Hand,
  /** The step whose card is open. */
  chosen: () => number | null,
): Scene {
  const { steps, agents, total } = play;
  const sheet = new Sheet();
  sheet.turn = 0.01;
  const lanes = lanesOf(play, w, wide);
  const ways = waysOf(play);
  const parcels = ways.filter(({ own }) => !own).slice(0, STOPS - PARCELS);
  const words = {
    x: lanes.text,
    w: w - lanes.text - (wide ? 24 : w < 340 ? 6 : 14),
  };
  const r = wide ? 8.2 : 6.7;
  const side = Math.max(4, Math.floor(words.w / (2 * r) - 0.5));
  const blocks = steps.map(({ acts }) =>
    cellsOf(acts, Math.min(EACH, side * 2)),
  );
  /** One thing flies out, and all of them fly home, in this time. */
  const fly = total * 0.02;

  for (let agent = 0; agent < agents.length; agent += 1)
    sheet.put(TRAINS + agent, {
      ...{ x: 0, y: 0, r: 0.01, on: rgbOf(inkOf(agent)), lag: 0.9 },
    });
  for (const [i, { from }] of parcels.entries())
    sheet.put(PARCELS + i, {
      ...{ x: 0, y: 0, r: 0.01, on: rgbOf(inkOf(steps[from].agent)) },
    });
  const start = rowsAt(play, hand.at() * total, h);
  for (const [i, step] of steps.entries()) {
    sheet.put(STOPS + i, {
      ...{ x: lanes.x(step.agent), y: start[i].y, r: lanes.stop },
      ...{ on: rgbOf(inkOf(step.agent)), off: EMPTY, hollow: true },
      ...{ lag: i / steps.length },
      when: step.start < Infinity ? step.start / total : 2,
    });
    for (const [j, { kind }] of blocks[i].entries())
      sheet.put(mark(i, j), {
        ...{ x: lanes.x(step.agent), y: start[i].y, r: 0.01, lag: 0.5 },
        on: rgbOf(kind === "fail" ? FAIL : inkOf(step.agent)),
      });
  }

  const spots = (now: number) => {
    const rows = rowsAt(play, now, h);
    const at = steps.map(({ agent }, i): Point => [lanes.x(agent), rows[i].y]);
    const road = (from: number, to: number) =>
      roadOf(at[from], at[to], rows[to].y - rows[to].h / 2, wide ? 14 : 10);
    return { rows, at, road };
  };
  /** Where a cell of a step stands while its row is open. */
  const slot = (i: number, j: number, y: number): Point => {
    const row = Math.floor(j / side);
    const rowsOf = Math.ceil(blocks[i].length / side);
    return [
      words.x + r + (j % side) * 2 * r + (row % 2 ? r : 0),
      y + (wide ? 34 : 31) + (row - (rowsOf - 1) / 2) * r * Math.sqrt(3),
    ];
  };
  const live = (_: number, data: Float32Array) => {
    const now = hand.at() * total;
    const { rows, at, road } = spots(now);
    for (const [i, step] of steps.entries()) {
      const [x, y] = at[i];
      move(data, STOPS + i, x, y, lanes.stop);
      for (const [j, act] of blocks[i].entries()) {
        const out = ease(span(now, act.at - fly, act.at));
        const back = after(step.end, fly * 1.6, total);
        const home = ease(
          span(now, step.end + back * 0.4 * (j / side), step.end + back),
        );
        const [sx, sy] = slot(i, j, y);
        const t = out * (1 - (step.end < total ? home : 0));
        // It rises a little on its way out.
        const lift = Math.sin(Math.PI * t) * (home ? 6 : 16);
        move(
          ...([data, mark(i, j)] as const),
          x + (sx - x) * t,
          y + (sy - y) * t - lift,
          // Small on the way home: the words it passes stay readable.
          t > 0 ? r * 0.93 * clamp(t * 4) * (1 - 0.6 * clamp(home * 3)) : 0,
        );
      }
    }
    for (let agent = 0; agent < agents.length; agent += 1) {
      const { last, next, t } = agentAt(play, ways, agent, now);
      const here = next ?? last;
      if (here === undefined) {
        // Not there yet, or not any more: the clock may have gone back.
        move(data, TRAINS + agent, 0, 0, 0);
        continue;
      }
      const [x, y] =
        next === undefined || last === undefined
          ? at[here]
          : along(road(last, next), t);
      const open = next === undefined ? rows[here].open : 0;
      const size = lanes.big * (1 + 0.24 * open) * (last === undefined ? t : 1);
      move(data, TRAINS + agent, x, y, size);
    }
    for (const [i, way] of parcels.entries()) {
      const t = span(now, way.start, way.end);
      const [x, y] = along(road(way.from, way.to), ease(t));
      move(data, PARCELS + i, x, y, t > 0 && t < 1 ? lanes.big * 0.52 : 0);
    }
  };
  return {
    ...{ h, sheet, live, hand, tell: () => null },
    under(pen, v) {
      const now = hand.at() * total;
      const { rows, at, road } = spots(now);
      const left = words.x - (wide ? 22 : 16);
      for (const [i, step] of steps.entries()) {
        const { y, h: high, open } = rows[i];
        const ink = inkOf(step.agent);
        if (open > 0) {
          const box = [left, y - high / 2 + 3, w + 6 - left, high - 6] as const;
          plate(pen, box, { fill: PLATE, edge: ink, alpha: open * v });
          pen.line(
            [
              [at[i][0], y],
              [left, y],
            ],
            ink,
            { width: 1.5, alpha: open * v },
          );
        }
        if (chosen() === i)
          plate(pen, [left, y - high / 2 + 3, w + 6 - left, high - 6], {
            ...{ edge: CREAM, alpha: v, fill: open > 0 ? undefined : PLATE },
          });
      }
      for (const own of [false, true])
        for (const way of ways) {
          if (way.own !== own) continue;
          const width = own ? 3 : 2;
          const line = road(way.from, way.to);
          pen.line(line, own ? LANE : RULE, {
            ...{ width, share: v, dash: own ? [] : [3, 4] },
          });
          const t = ease(span(now, way.start, way.end));
          if (t > 0)
            pen.line(line, inkOf(steps[way.from].agent), {
              ...{ width, share: t * v },
            });
        }
    },
    over(pen, v) {
      const now = hand.at() * total;
      const { rows, at, road } = spots(now);
      const [big, plain, small] = wide
        ? [21, 17, 14.5]
        : w < 340
          ? [16, 14, 12]
          : [17.5, 15.5, 13];
      for (const [i, step] of steps.entries()) {
        const { y, open } = rows[i];
        const state = stepNow(step, now);
        const [x] = at[i];
        const on = state.is !== "queued";
        const mine = step.agent === YOU;
        // A long title is a little smaller, before any of it is left out.
        const free = words.w - 20 * (1 - open);
        const full = plain + (big - plain) * open;
        const size = Math.max(
          12,
          full *
            Math.min(
              1,
              free / pen.wide(step.title, { size: full, weight: 560 }),
            ),
        );
        const up = wide ? 28 : 25;
        const base = y - 2 - (mine ? 0 : up * open);
        pen.say(
          cut(pen, step.title, free + 1, { size, weight: 560 }),
          words.x,
          base,
          {
            ...{ size, weight: 560, alpha: v },
            ink: open > 0.4 ? STRONG : on ? TEXT : SUBTLE,
          },
        );
        // Under it: who will do it, who does it, or what came out of it.
        const model = state.model?.name ?? "";
        const line = mine
          ? on && state.is !== "waiting"
            ? "You said yes"
            : on
              ? "It waits for your yes"
              : "Only you can"
          : state.is === "queued"
            ? model
            : state.is === "running"
              ? state.broke
                ? `${model} took over`
                : model
              : state.is === "done"
                ? (step.result ?? model)
                : "It broke off here";
        const under = base + (wide ? 21 : 17.5);
        const quiet = { size: small, weight: 450 };
        const beside = open > 0.35 && !mine ? 40 : 20;
        pen.say(cut(pen, line, words.w - beside, quiet), words.x, under, {
          ...quiet,
          ink: state.broke && open > 0.5 ? "#ffb08a" : on ? MUTED : SUBTLE,
          alpha: v,
        });
        if (open > 0.35 && !mine) {
          // The last thing done, with light on it while it goes on.
          const text = state.act
            ? state.act.text || actWords[state.act.kind][0]
            : "It begins";
          const shown = cut(pen, text, words.w - 24, quiet);
          const y1 = under + (wide ? 25 : 20);
          pen.g.globalAlpha = pen.seen * v * span(open, 0.35, 0.9);
          pen.line(
            [
              [words.x + 2, y1 - 11],
              [words.x + 2, y1 - 4.5],
              [words.x + 9, y1 - 4.5],
            ],
            AXIS,
            { width: 1.5, alpha: v * span(open, 0.35, 0.9) },
          );
          pen.g.globalAlpha = pen.seen * v * span(open, 0.35, 0.9);
          shine(pen, shown, words.x + 17, y1, small);
          // Room for what is still to come, and a cross on what broke.
          for (const [j, act] of blocks[i].entries())
            if (act.at <= now) {
              if (act.kind === "fail")
                cross(pen, ...slot(i, j, y), r * 0.9, v * span(open, 0.5, 1));
            } else
              pen.line(hexagon(...slot(i, j, y), r * 0.78), SLOT, {
                ...{ width: 1.2, alpha: v * span(open, 0.5, 1) },
              });
          pen.say(
            `${state.acts}/${step.acts.length}`,
            words.x + words.w,
            under,
            {
              ...{ size: small, weight: 500, align: "right", ink: MUTED },
              alpha: v * span(open, 0.5, 1),
            },
          );
        }
        if (state.is === "done")
          tick(
            ...([pen, words.x + words.w - 4, y - 3] as const),
            inkOf(step.agent),
            v * (1 - open),
          );
        if (mine) {
          person(pen, x, y, lanes.stop * 1.5, on ? DARK : AXIS);
          if (state.is === "waiting") {
            const beat = 0.5 + 0.5 * Math.sin(performance.now() / 260);
            pen.line(hexagon(x, y, lanes.stop + 6 + beat * 3), CREAM, {
              width: 2,
            });
          }
        } else if (on && state.model)
          pen.icon(
            ...([state.model.maker, x - lanes.stop * 0.62, y] as const),
            ...([lanes.stop * 1.24, v] as const),
          );
      }
      for (let agent = 0; agent < agents.length; agent += 1) {
        const { last, next, t } = agentAt(play, ways, agent, now);
        const here = next ?? last;
        if (here === undefined) continue;
        const [x, y] =
          next === undefined || last === undefined
            ? at[here]
            : along(road(last, next), t);
        const step = steps[here];
        const open = next === undefined ? rows[here].open : 0;
        const size = lanes.big * (1 + 0.24 * open);
        const { model, acts } = stepNow(step, Math.max(now, step.start));
        if (model)
          pen.icon(
            model.maker,
            x - size * 0.6,
            y,
            size * 1.2,
            v * (last === undefined ? t : 1),
          );
        // Round it: how far its step has come.
        if (open > 0.2) {
          const ring = hexagon(x, y, size + 5);
          pen.line(ring, SLOT, { width: 2.4, alpha: open * v });
          pen.line(ring, inkOf(agent), {
            ...{ width: 2.4, alpha: open * v },
            share: acts / Math.max(1, step.acts.length),
          });
        }
      }
    },
  };
}

/* ---- Who uses what --------------------------------------------------------- */
export interface Focus {
  agent?: number;
  tool?: Tool;
}
/** What each of them is, in a few lines on its cell. */
function sign(pen: Pen, tool: Tool, x: number, y: number, s: number) {
  const { g } = pen;
  const draw = (points: Point[]) =>
    pen.line(
      points.map(([a, b]): Point => [x + a * s, y + b * s]),
      DARK,
      { width: Math.max(1.6, s * 0.2) },
    );
  const ring = (cx: number, cy: number, r: number) => {
    g.globalAlpha = pen.seen;
    g.strokeStyle = DARK;
    g.lineWidth = Math.max(1.6, s * 0.2);
    g.beginPath();
    g.arc(x + cx * s, y + cy * s, r * s, 0, Math.PI * 2);
    g.stroke();
  };
  if (tool === "think")
    for (const cx of [-0.52, 0, 0.52]) {
      g.globalAlpha = pen.seen;
      g.fillStyle = DARK;
      g.beginPath();
      g.arc(x + cx * s, y, s * 0.15, 0, Math.PI * 2);
      g.fill();
    }
  if (tool === "search") {
    ring(-0.12, -0.12, 0.4);
    draw([
      [0.2, 0.2],
      [0.58, 0.58],
    ]);
  }
  if (tool === "read")
    for (const [cy, to] of [
      [-0.4, 0.55],
      [0, 0.55],
      [0.4, 0.15],
    ])
      draw([
        [-0.55, cy],
        [to, cy],
      ]);
  if (tool === "run") {
    draw([
      [-0.5, -0.4],
      [-0.05, 0],
      [-0.5, 0.4],
    ]);
    draw([
      [0.1, 0.42],
      [0.58, 0.42],
    ]);
  }
  if (tool === "write") {
    draw([
      [-0.5, 0.5],
      [-0.4, 0.15],
      [0.3, -0.55],
      [0.55, -0.3],
      [-0.15, 0.4],
      [-0.5, 0.5],
    ]);
  }
}
export const teamHigh = (wide: boolean) => (wide ? 440 : 400);
const COOL: Rgb = [214, 200, 186];

export function teamPicture(
  play: Play,
  { w, h, wide }: Room,
  hand: Hand,
  focus: Focus | null,
): Scene {
  const { steps, total } = play;
  const sheet = new Sheet();
  const narrow = w < 340;
  const team = teamOf(play, h, wide ? 66 : narrow ? 34 : 56);
  const big = wide ? 24 : narrow ? 15 : 19;
  const [x0, x1] = [
    wide ? 210 : narrow ? 114 : 136,
    w - (wide ? 160 : narrow ? 82 : 98),
  ];
  const toolX = w - big;
  const fly = total * 0.034;
  const off = (agent: number, tool?: Tool) =>
    Boolean(
      focus &&
        ((focus.agent !== undefined && focus.agent !== agent) ||
          (focus.tool && tool && focus.tool !== tool)),
    );
  for (const [i, { y }] of team.agents.entries())
    sheet.put(i, {
      ...{ x: big + 2, y, r: big, lag: i / 8, alpha: off(i) ? 0.35 : 1 },
      on: rgbOf(inkOf(i)),
    });
  for (const [i, { y, tool, total: all }] of team.tools.entries())
    sheet.put(STOPS + i, {
      ...{ x: toolX, y, r: big * 0.82, lag: 0.5 + i / 10, on: COOL },
      alpha: !all || (focus?.tool && focus.tool !== tool) ? 0.35 : 1,
    });
  const r = wide ? 6 : 5;
  // Only so many are ever on their way at once.
  const each = team.ribbons.map((one) =>
    one.acts.map((act, k) => ({ ...act, id: mark(act.step, act.act), k })),
  );
  for (const [i, one] of team.ribbons.entries())
    for (const { id, kind, act } of each[i])
      if (act < EACH)
        sheet.put(id, {
          ...{ x: x0, y: one.y0, r: 0.01, lag: 0.6 },
          on: rgbOf(kind === "fail" ? FAIL : inkOf(one.agent)),
        });
  const now = () => hand.at() * total;
  /** Its own place across the stream, so none covers another. */
  const across = (one: (typeof team.ribbons)[number], k: number) =>
    ((k + 0.5) / one.acts.length - 0.5) * one.thick * 0.7;
  return {
    ...{ h, sheet, hand, tell: () => null },
    live(_, data) {
      const time = now();
      for (const [i, one] of team.ribbons.entries())
        for (const { id, at, act, k } of each[i]) {
          if (act >= EACH) continue;
          const t = span(time, at - fly * 0.25, at + fly * 0.75);
          const [x, y] = streamAt(one, x0, x1, t);
          const size =
            t > 0 && t < 1 && !off(one.agent, one.tool)
              ? r * clamp(t * 8) * clamp((1 - t) * 8)
              : 0;
          move(data, id, x, y + across(one, k), size);
        }
      for (const [i, { y }] of team.agents.entries())
        move(data, i, big + 2, y, big);
      for (const [i, { tool, y }] of team.tools.entries()) {
        // It gives a little when something lands on it.
        const hit = team.ribbons.reduce((best, one) => {
          if (one.tool !== tool) return best;
          const last = one.acts[countAt(one.acts, time - fly * 0.75) - 1];
          return last
            ? Math.max(
                best,
                1 - span(time, last.at + fly * 0.75, last.at + fly * 1.6),
              )
            : best;
        }, 0);
        move(data, STOPS + i, toolX, y, big * 0.82 * (1 + 0.16 * hit));
      }
    },
    under(pen, v) {
      const { g } = pen;
      const time = now();
      const bed = (
        one: (typeof team.ribbons)[number],
        thick: number,
        ink: string,
        alpha: number,
      ) => {
        if (thick < 0.2) return;
        g.globalAlpha = pen.seen * alpha;
        g.strokeStyle = ink;
        g.lineCap = "butt";
        g.lineWidth = thick;
        g.beginPath();
        const until = Math.round(28 * v);
        for (let k = 0; k <= until; k += 1)
          g.lineTo(...streamAt(one, x0, x1, k / 28));
        g.stroke();
      };
      for (const one of team.ribbons) {
        const far = off(one.agent, one.tool);
        bed(one, one.thick, "#1c1611", 1);
        const share = countAt(one.acts, time) / one.acts.length;
        bed(one, one.thick * share, inkOf(one.agent), far ? 0.1 : 0.5);
      }
      // What a stream leaves from, and what it comes to.
      for (const [i, { y, h: high }] of team.agents.entries())
        plate(pen, [x0 - 5, y - high / 2 - 2, 5, high + 4], {
          ...{ fill: inkOf(i), alpha: off(i) ? 0.3 : v, round: 2.5 },
        });
      for (const { tool, y, h: high, total: all } of team.tools)
        if (all)
          plate(pen, [x1, y - high / 2 - 2, 5, high + 4], {
            fill: "#d6c8ba",
            alpha: focus?.tool && focus.tool !== tool ? 0.3 : v,
            round: 2.5,
          });
    },
    over(pen, v) {
      const time = now();
      const letters = wide ? 17 : narrow ? 13.5 : 15;
      const small = wide ? 14 : narrow ? 12 : 12.5;
      for (const [agent, { y }] of team.agents.entries()) {
        const mine = steps
          .map((step) => ({ step, state: stepNow(step, time) }))
          .filter(({ step }) => step.agent === agent);
        const busy = mine.find(({ state }) => state.is === "running");
        const one =
          busy ?? mine.filter(({ state }) => state.is !== "queued").at(-1);
        const model = (one ?? mine[0])?.state.model;
        const alpha = off(agent) ? 0.35 : v;
        if (model)
          pen.icon(model.maker, big + 2 - big * 0.6, y, big * 1.2, alpha);
        const tx = big * 2 + (narrow ? 8 : 12);
        pen.say(nameOf(play, agent), tx, y - 2, {
          ...{ size: letters, weight: 560, ink: STRONG, alpha },
        });
        const kind = busy?.state.act?.kind;
        const left = mine.some(({ state }) => state.is === "queued");
        const says = busy
          ? kind
            ? doing[kind]
            : "Begins"
          : left
            ? "Waits"
            : "Done";
        if (busy && !off(agent)) {
          pen.font({ size: small, weight: 450 });
          pen.g.globalAlpha = pen.seen * v;
          shine(pen, says, tx, y + 15, small);
        } else
          pen.say(says, tx, y + 15, {
            ...{ size: small, ink: left ? SUBTLE : MUTED, alpha },
          });
      }
      for (const { tool, y, total: all } of team.tools) {
        const count = team.ribbons.reduce(
          (sum, one) =>
            one.tool === tool &&
            !(focus?.agent !== undefined && focus.agent !== one.agent)
              ? sum + countAt(one.acts, time - fly * 0.75)
              : sum,
          0,
        );
        const alpha = focus?.tool && focus.tool !== tool ? 0.35 : v;
        sign(pen, tool, toolX, y, big * 0.82 * 0.66);
        const tx = x1 + (narrow ? 10 : 14);
        pen.say(String(count), tx, y + 5, {
          ...{ size: wide ? 34 : narrow ? 23 : 27, serif: true, alpha },
          ink: count ? STRONG : SUBTLE,
        });
        pen.say(actWords[tool][1], tx, y + (wide ? 25 : 21), {
          ...{ size: small, ink: all ? MUTED : SUBTLE, alpha },
        });
      }
    },
  };
}
const doing = {
  ...{ think: "Thinks", search: "Searches", read: "Reads" },
  ...{ run: "Runs", write: "Writes", fail: "Broke off" },
};
/** What was pressed: an agent on the left, or what they do on the right. */
export function teamHit(
  play: Play,
  { w, h }: Room,
  x: number,
  y: number,
): Focus | null {
  const pick = (n: number) =>
    Math.min(n - 1, Math.max(0, Math.floor((y / h) * n)));
  if (x < w * 0.42) return { agent: pick(play.agents.length) };
  if (x > w * 0.66) return { tool: TOOLS[pick(TOOLS.length)] };
  return null;
}
