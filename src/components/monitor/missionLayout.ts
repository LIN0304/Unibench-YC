/*
 * Where things stand in the two living pictures of the Agent monitor, worked
 * out from the job's clock alone: any moment can be asked for, in any order,
 * so the pictures run, stop and go back without a memory of their own.
 */
import { YOU } from "../../agents/play";
import type { ActKind, Play, Step } from "../../agents/play";
import { rounded } from "../../agents/lines";
import type { Point } from "../../agents/lines";
import { ease, span } from "../../pulse/sheet";

export interface Row {
  /** Its middle, and how high it is. */
  y: number;
  h: number;
  /** 0 folded up, 1 open: someone works there. */
  open: number;
}
/** How much more room an open row gets than a folded one. */
const MORE = 1.35;
/** A row opens and folds in this part of the job. */
const FOLD = 0.028;

/** What follows a step takes this long, or what is left of the job. */
export const after = (end: number, way: number, total: number) =>
  Math.max(1e-3, Math.min(way, (total - end) * 0.9));
/** How far a step's row is open at a moment. */
export function openAt(step: Step, now: number, total: number) {
  const { start, end, state } = step;
  if (start === Infinity || (now >= total && state === "done")) return 0;
  const way = total * FOLD;
  return ease(
    Math.min(
      span(now, start - way, start),
      1 - span(now, end, end + after(end, way, total)),
    ),
  );
}
/** All rows together are always as high as the picture. */
export function rowsAt(play: Play, now: number, high: number): Row[] {
  const open = play.steps.map((step) => openAt(step, now, play.total));
  // The reader's own step has nothing to show but its question.
  const more = play.steps.map(({ agent }) => MORE * (agent === YOU ? 0.25 : 1));
  const one =
    high / open.reduce((sum, value, i) => sum + 1 + value * more[i], 0);
  let top = 0;
  return open.map((value, i) => {
    const h = one * (1 + value * more[i]);
    top += h;
    return { y: top - h / 2, h, open: value };
  });
}
/** The row at a height of the picture. */
export const rowAt = (rows: readonly Row[], y: number) =>
  rows.findIndex((row) => Math.abs(y - row.y) <= row.h / 2);

/* ---- The lanes of the map ------------------------------------------------ */
export interface Lanes {
  x: (agent: number) => number;
  /** Where the words begin. */
  text: number;
  big: number;
  stop: number;
}
export function lanesOf(play: Play, w: number, wide: boolean): Lanes {
  const n = play.agents.length;
  const first = wide ? 30 : 22;
  // On a small phone the lanes stand closer: the words need the room.
  const gap = wide ? 46 : Math.min(30, (w * 0.36 - first) / n);
  return {
    x: (agent) => first + (agent === YOU ? n : agent) * gap,
    text: first + n * gap + (wide ? 60 : w < 340 ? 30 : 40),
    big: wide ? 20 : 16,
    stop: wide ? 14.5 : 12,
  };
}
export interface Way {
  from: number;
  to: number;
  /** When it is gone along. */
  start: number;
  end: number;
  /** The agent's own line, or work that changes hands. */
  own: boolean;
}
/** Every line of the map: an agent's own, and what one hands to another. */
export function waysOf({ steps, total }: Play): Way[] {
  const last = new Map<number, number>();
  return steps.flatMap((step, to) => {
    const before = last.get(step.agent);
    last.set(step.agent, to);
    const free = Math.max(
      0,
      before === undefined ? 0 : steps[before].end,
      ...step.after.map((i) => steps[i].end),
    );
    const way = Math.min(step.start - free, total * 0.06);
    const times = { start: step.start - way, end: step.start };
    return [
      ...(before !== undefined && step.agent !== YOU
        ? [{ from: before, to, ...times, own: true }]
        : []),
      ...step.after
        .filter((from) => from !== before)
        .map((from) => ({ from, to, ...times, own: false })),
    ];
  });
}
/** Down its own lane, over between the two rows, and into the stop. */
export const roadOf = (
  [ax, ay]: Point,
  [bx, by]: Point,
  turn: number,
  radius: number,
): Point[] =>
  Math.abs(ax - bx) < 0.5
    ? [
        [ax, ay],
        [bx, by],
      ]
    : rounded(
        [
          [ax, ay],
          [ax, turn],
          [bx, turn],
          [bx, by],
        ],
        radius,
      );
/** Where an agent is: at a step, or on its way to the next. */
export function agentAt(
  { steps }: Play,
  ways: readonly Way[],
  agent: number,
  now: number,
) {
  let last: number | undefined;
  for (const [i, step] of steps.entries()) {
    if (step.agent !== agent) continue;
    if (step.start <= now) {
      last = i;
      continue;
    }
    const way = ways.find((one) => one.own && one.to === i);
    const from =
      way?.start ?? ways.find((one) => one.to === i)?.start ?? step.start - 0.6;
    const t =
      step.start === Infinity ? 0 : ease(span(now, from, step.start - 1e-6));
    return { last, next: t > 0 ? i : undefined, t };
  }
  return { last, next: undefined, t: 0 };
}

/* ---- Who uses what -------------------------------------------------------- */
export const TOOLS = ["think", "search", "read", "run", "write"] as const;
export type Tool = (typeof TOOLS)[number];
/** A try that failed was a run. */
export const toolOf = (kind: ActKind): Tool => (kind === "fail" ? "run" : kind);
export interface Ribbon {
  agent: number;
  tool: Tool;
  /** Each thing on it: when it was done, in which step, as which one there. */
  acts: { at: number; step: number; act: number; kind: ActKind }[];
  /** Its middle at both ends, and how thick it is in the end. */
  y0: number;
  y1: number;
  thick: number;
}
export interface Team {
  agents: { y: number; h: number; total: number }[];
  tools: { tool: Tool; y: number; h: number; total: number }[];
  ribbons: Ribbon[];
}
/** The streams from the agents to what they do, as thick as there is of it. */
export function teamOf(play: Play, high: number, most: number): Team {
  const found = new Map<string, Ribbon>();
  for (const [i, { agent, acts }] of play.steps.entries()) {
    if (agent === YOU) continue;
    for (const [j, { at, kind }] of acts.entries()) {
      const tool = toolOf(kind);
      const key = `${agent}-${tool}`;
      const one = found.get(key) ?? {
        ...{ agent, tool, acts: [], y0: 0, y1: 0, thick: 0 },
      };
      one.acts.push({ at, step: i, act: j, kind });
      found.set(key, one);
    }
  }
  const ribbons = [...found.values()].sort(
    (a, b) =>
      a.agent - b.agent || TOOLS.indexOf(a.tool) - TOOLS.indexOf(b.tool),
  );
  // A real agent may be at two steps at once.
  for (const { acts } of ribbons) acts.sort((a, b) => a.at - b.at);
  const sum = (list: Ribbon[]) =>
    list.reduce((n, { acts }) => n + acts.length, 0);
  const ofAgent = play.agents.map((_, agent) =>
    ribbons.filter((one) => one.agent === agent),
  );
  const ofTool = TOOLS.map((tool) =>
    ribbons.filter((one) => one.tool === tool),
  );
  const unit = most / Math.max(1, ...[...ofAgent, ...ofTool].map(sum));
  for (const one of ribbons) one.thick = one.acts.length * unit;
  const lay = (
    groups: Ribbon[][],
    end: "y0" | "y1",
  ): { y: number; h: number; total: number }[] =>
    groups.map((group, i) => {
      const y = ((i + 0.5) * high) / groups.length;
      const h = sum(group) * unit;
      let from = y - h / 2;
      for (const one of group) {
        one[end] = from + one.thick / 2;
        from += one.thick;
      }
      return { y, h, total: sum(group) };
    });
  const agents = lay(ofAgent, "y0");
  const tools = lay(ofTool, "y1").map((one, i) => ({
    ...one,
    tool: TOOLS[i],
  }));
  return { agents, tools, ribbons };
}
/** The middle line of a stream, slow at both ends. */
export function streamAt(
  { y0, y1 }: { y0: number; y1: number },
  x0: number,
  x1: number,
  t: number,
): Point {
  const s = t * t * (3 - 2 * t);
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * s];
}
