/*
 * Three pictures of one job (play.ts), all on the page's own clock: the map
 * of who hands what to whom, what they did, and when. One cell is one thing
 * done. The cells of one picture fly into the next.
 */
import { comb } from "../space/comb";
import { AXIS, CREAM, MUTED, RULE, STRONG, SUBTLE, TEXT } from "../pulse/pen";
import type { Pen } from "../pulse/pen";
import { MARKS, STRIDE, Sheet, ease, rgbOf, span } from "../pulse/sheet";
import type { Rgb } from "../pulse/sheet";
import { PAD } from "../pulse/CellStage";
import type { Label, Picture, Told } from "../pulse/CellStage";
import { along, rounded } from "./lines";
import type { Point } from "./lines";
import { YOU, actKinds, actWords, savedBy } from "./play";
import type { Act, ActKind, Play, Step } from "./play";

export type ViewId = "map" | "done" | "time";
/** One colour for each agent, the same in every picture; the reader is cream. */
export const agentInks = ["#f26a1b", "#338ced", "#3cc9a4", "#e24d8b"];
export const inkOf = (agent: number) =>
  agent === YOU ? CREAM : agentInks[agent % agentInks.length];
const EMPTY: Rgb = [58, 49, 42];
const FAIL = "#ff5a4f";
const ROW = Math.sqrt(3);

export interface Hand {
  /** 0 to 1 of the job. */
  at: () => number;
  going: () => boolean;
  /** It stands at the step only the reader can do. */
  waits: () => boolean;
}
export interface Room {
  w: number;
  h: number;
  wide: boolean;
}
/* A mark's number says what it is, so it is the same cell in every picture. */
const TRAINS = 0;
const PARCELS = 8;
const STOPS = 24;
const ACTS = 40;
const EACH = 256;
const actMark = (step: number, act: number) => ACTS + step * EACH + act;

/** Things done in one step; where they are many, a cell stands for a few. */
export function cellsOf(acts: readonly Act[], most: number) {
  const per = Math.max(1, Math.ceil(acts.length / most));
  const cells: (Act & { count: number })[] = [];
  for (let i = 0; i < acts.length; i += per)
    cells.push({ ...acts[i], count: Math.min(per, acts.length - i) });
  return cells;
}
const told = (play: Play, step: Step, act?: Act & { count?: number }): Told => {
  const who =
    step.agent === YOU
      ? "You"
      : `${play.agents[step.agent]}${step.model ? `, ${step.model.name}` : ""}`;
  if (!act)
    return { title: step.title, maker: step.model?.maker, lines: [who] };
  return {
    title: act.text || actWords[act.kind][0],
    maker: step.model?.maker,
    lines: [
      ...(act.count! > 1 ? [`${act.count} things done`] : []),
      step.title,
      who,
    ],
  };
};

/* ---- Small things both pages draw --------------------------------------- */
/** Moves one mark of the living picture. */
export const move = (
  data: Float32Array,
  i: number,
  x: number,
  y: number,
  r: number,
) => data.set([x + PAD.x, y + PAD.y, r], i * STRIDE);
/** An agent's own cell, where it is now. */
export interface Train {
  x: number;
  y: number;
  r: number;
}
/**
 * How large a stop is while its agent stands on it, leaves or comes near. The
 * two never lie on each other: a company's mark would be there twice.
 */
export const stopBeside = (
  stop: number,
  [x, y]: readonly [number, number],
  train: Train | null,
) =>
  !train || train.r < 0.5
    ? stop
    : Math.min(
        stop,
        Math.max(
          0,
          stop - train.r,
          Math.hypot(train.x - x, train.y - y) / 1.155 - train.r - 1,
        ),
      );
/** A company's mark on an agent's cell, on a deep field of the same colour. */
export function badge(
  pen: Pen,
  maker: string,
  x: number,
  y: number,
  r: number,
  ink: string,
  alpha: number,
) {
  if (r < 2) return;
  // The lamp turns a facet nearly white, and a white mark is lost on it.
  pen.cell(x, y, r * 0.75, ink, alpha * 0.8);
  pen.cell(x, y, r * 0.75, "#0a0604", alpha * 0.27);
  pen.icon(maker, x - r * 0.58, y, r * 1.16, alpha);
}
/** A small person, for the step that is the reader's. */
export function person(
  pen: Pen,
  x: number,
  y: number,
  size: number,
  ink: string,
) {
  const { g } = pen;
  g.globalAlpha = pen.seen;
  g.fillStyle = ink;
  g.beginPath();
  g.arc(x, y - size * 0.22, size * 0.2, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(x, y + size * 0.42, size * 0.38, Math.PI, 0);
  g.closePath();
  g.fill();
}
/** Something that failed, on its own cell. */
export function cross(
  pen: Pen,
  x: number,
  y: number,
  r: number,
  alpha: number,
) {
  for (const way of [1, -1])
    pen.line(
      [
        [x - r * 0.42, y - r * 0.42 * way],
        [x + r * 0.42, y + r * 0.42 * way],
      ],
      "#1a0302",
      { width: Math.max(1.4, r * 0.24), alpha },
    );
}

/** What one agent does at a moment: at a step, or on the way to one. */
function whereabouts(play: Play, agent: number, now: number) {
  const mine = play.steps
    .map((step, i) => ({ step, i }))
    .filter(({ step }) => step.agent === agent);
  let last: (typeof mine)[number] | undefined;
  for (const one of mine) {
    if (one.step.start <= now) {
      last = one;
      continue;
    }
    if (one.step.start === Infinity) break;
    // It sets off when the last hand-over does.
    const way = Math.max(0.001, wayOf(play, one.step, last?.step));
    const t = span(now, one.step.start - way, one.step.start);
    return { last, next: t > 0 ? one : undefined, t: ease(t), first: mine[0] };
  }
  return { last, next: undefined, t: 0, first: mine[0] };
}
/** How long the way to a step takes: what was left before it began. */
function wayOf(play: Play, step: Step, last?: Step) {
  const from = Math.max(
    0,
    last?.end ?? 0,
    ...step.after.map((i) => play.steps[i].end),
  );
  return Math.min(step.start - from, play.total * 0.06);
}

/* ---- The map -------------------------------------------------------------- */
function mapOf(play: Play, { w, h, wide }: Room, hand: Hand): Picture {
  const { steps, agents, total } = play;
  const sheet = new Sheet();
  sheet.turn = 0.012;
  const said = new Map<number, Told>();
  const lanes = agents.length + 1;
  const laneOf = (step: Step) => (step.agent === YOU ? lanes - 1 : step.agent);
  const n = steps.length;
  // On a phone time runs down the page, on a wide screen along it.
  const names = wide ? 92 : 0;
  const pace = wide ? (w - names) / n : Math.min(66, (h - 6) / n);
  const gap = wide
    ? Math.min(132, (h - 10) / lanes)
    : Math.min(31, (w * 0.36) / lanes);
  const top = wide ? (h - gap * lanes) / 2 : (h - pace * n) / 2;
  const at = (step: number, lane: number): Point =>
    wide
      ? [names + (step + 0.5) * pace, top + gap * (lane + 0.44)]
      : [19 + lane * gap, top + (step + 0.5) * pace];
  const big = wide ? 19 : Math.min(17, pace * 0.33);
  const stop = big * 0.74;
  const spots = steps.map((step, i) => at(i, laneOf(step)));
  /** From one stop to another: along the line, over just before, and there. */
  const road = (a: number, b: number) => {
    const [[ax, ay], [bx, by]] = [spots[a], spots[b]];
    const corners: Point[] = wide
      ? [
          [ax, ay],
          [bx - pace / 2, ay],
          [bx - pace / 2, by],
          [bx, by],
        ]
      : [
          [ax, ay],
          [ax, by - pace / 2],
          [bx, by - pace / 2],
          [bx, by],
        ];
    return rounded(corners, wide ? 14 : 10);
  };
  interface Way {
    road: Point[];
    from: number;
    to: number;
    ink: string;
    /** The agent's own line, or work that changes hands. */
    own: boolean;
  }
  const ways: Way[] = [];
  const before = new Map<number, number>();
  for (const [i, step] of steps.entries()) {
    const last = before.get(step.agent);
    before.set(step.agent, i);
    const way = wayOf(play, step, last === undefined ? undefined : steps[last]);
    const times = { from: step.start - way, to: step.start };
    if (last !== undefined && step.agent !== YOU)
      ways.push({
        ...{ road: road(last, i), ...times, own: true },
        ink: inkOf(step.agent),
      });
    for (const giver of step.after)
      if (giver !== last)
        ways.push({
          ...{ road: road(giver, i), ...times, own: false },
          ink: inkOf(steps[giver].agent),
        });
  }
  const parcels = ways.filter(({ own }) => !own).slice(0, STOPS - PARCELS);

  for (let agent = 0; agent < agents.length; agent += 1)
    sheet.put(TRAINS + agent, {
      ...{ x: 0, y: 0, r: 0.01, on: rgbOf(inkOf(agent)), lag: 0.9 },
    });
  for (const [i, { ink }] of parcels.entries())
    sheet.put(PARCELS + i, { x: 0, y: 0, r: 0.01, on: rgbOf(ink) });
  const small = wide ? 5.4 : 4.9;
  const side = wide ? 5 : 4;
  // On a phone the words stand between the lines and the cells. Where the
  // steps lie close, a step has its name alone: its stop has the maker's mark.
  const tx = 19 + (lanes - 1) * gap + 30;
  const close = pace < 34;
  const letters = Math.min(
    15.5,
    close ? pace * 0.62 : Infinity,
    (w - side * 2 * small - small - 6 - tx) /
      (Math.max(...steps.map(({ title }) => title.length)) * 0.55),
  );
  for (const [i, step] of steps.entries()) {
    const [x, y] = spots[i];
    sheet.put(STOPS + i, {
      ...{ x, y, r: stop, on: rgbOf(inkOf(step.agent)) },
      ...{ off: EMPTY, hollow: true, lag: i / n },
      when: step.start < Infinity ? step.start / total : 2,
    });
    said.set(STOPS + i, told(play, step));
    // What it did there, as a small block: beside the words, or over the stop.
    const cells = cellsOf(step.acts, side * 3);
    const rows = Math.ceil(cells.length / side);
    const [bx, by] = wide
      ? [x - (side - 0.5) * small, y - big - 9 - (rows - 1) * small * ROW]
      : [w - side * 2 * small - small, y - ((rows - 1) * small * ROW) / 2];
    for (const [j, act] of cells.entries()) {
      const row = Math.floor(j / side);
      const mark = actMark(i, j);
      sheet.put(mark, {
        x: bx + (j % side) * 2 * small + (row % 2 ? small : 0) + small / 2,
        y: by + row * small * ROW,
        r: small * 0.92,
        on: rgbOf(act.kind === "fail" ? FAIL : inkOf(step.agent)),
        ...{ off: EMPTY, hollow: true, when: act.at / total, lag: i / n },
      });
      said.set(mark, told(play, step, act));
    }
  }

  const now = () => hand.at() * total;
  const trainsAt = (time: number) =>
    agents.map((_, agent) => {
      const { last, next, t, first } = whereabouts(play, agent, time);
      if (!first) return null;
      const [x, y] = next
        ? last
          ? along(road(last.i, next.i), t)
          : spots[next.i]
        : spots[(last ?? first).i];
      // It waits small at its first stop until its work has come.
      const size = last ? 1 : next ? ease(t) : 0;
      const { step } = (next && t > 0.5 ? next : last) ?? next ?? first;
      return { x, y, r: big * size, step };
    });
  const stopAt = (i: number, trains: ReturnType<typeof trainsAt>) =>
    stopBeside(stop, spots[i], trains[steps[i].agent] ?? null);
  const live = (_: number, data: Float32Array) => {
    const time = now();
    const trains = trainsAt(time);
    for (const [agent, train] of trains.entries())
      if (train) move(data, TRAINS + agent, train.x, train.y, train.r);
    for (const [i, [x, y]] of spots.entries())
      move(data, STOPS + i, x, y, stopAt(i, trains));
    for (const [i, { road: way, from, to }] of parcels.entries()) {
      const t = span(time, from, to);
      const [x, y] = along(way, ease(t));
      move(data, PARCELS + i, x, y, t > 0 && t < 1 ? big * 0.5 : 0);
    }
  };
  return {
    ...{ h, sheet, live, hand, labels: [] },
    tell(m) {
      // An agent speaks for the stop it stands on.
      const train = m < PARCELS ? trainsAt(now())[m - TRAINS] : null;
      return train ? told(play, train.step) : (said.get(m) ?? null);
    },
    under(pen, v) {
      const time = now();
      for (const own of [false, true])
        for (const way of ways) {
          if (way.own !== own) continue;
          const width = own ? 3 : 2;
          pen.line(way.road, own ? "#4a3d33" : RULE, {
            ...{ width, share: v, dash: own ? [] : [3, 4] },
          });
          const t = ease(span(time, way.from, way.to));
          if (t > 0) pen.line(way.road, way.ink, { width, share: t * v });
        }
    },
    over(pen, v) {
      const time = now();
      const trains = trainsAt(time);
      if (wide)
        for (let lane = 0; lane < lanes; lane += 1)
          pen.say(
            lane < agents.length ? agents[lane] : "You",
            0,
            at(0, lane)[1] + 5,
            { size: 15, weight: 560, ink: TEXT, alpha: v },
          );
      for (const [i, step] of steps.entries()) {
        const [x, y] = spots[i];
        const on = time >= step.start;
        const busy = on && time < step.end;
        const ink = busy ? STRONG : on ? TEXT : SUBTLE;
        const name = step.agent === YOU ? "Only you can" : step.model?.name;
        if (wide) {
          const lines = twoLines(pen, step.title, pace - 8, 14);
          for (const [k, line] of lines.entries())
            pen.say(line, x, y + big + 18 + k * 16, {
              ...{ size: 14, weight: busy ? 600 : 500, ink, align: "center" },
              plate: true,
              alpha: v,
            });
          if (name)
            pen.say(name, x, y + big + 18 + lines.length * 16, {
              ...{ size: 12, ink: on ? MUTED : SUBTLE, align: "center" },
              plate: true,
              alpha: v,
            });
        } else {
          pen.say(step.title, tx, close ? y + letters * 0.34 : y - 2, {
            ...{ size: letters, weight: busy ? 620 : 520, ink, alpha: v },
          });
          if (name && !close)
            pen.say(name, tx, y + 15, {
              ...{ size: 13, ink: on ? MUTED : SUBTLE, alpha: v },
            });
        }
        if (step.agent === YOU) {
          person(pen, x, y, stop * 1.26, on ? "#1a0d04" : AXIS);
          if (busy) {
            // The one place where nothing goes on without the reader.
            const beat = 0.5 + 0.5 * Math.sin(performance.now() / 260);
            ring(pen, x, y, stop + 6 + beat * 3, CREAM);
          }
        } else if (on && step.model)
          badge(
            pen,
            step.model.maker,
            x,
            y,
            stopAt(i, trains),
            inkOf(step.agent),
            v,
          );
      }
      for (const [agent, train] of trains.entries())
        if (train?.step.model) {
          const { x, y, r, step } = train;
          badge(pen, step.model!.maker, x, y, r, inkOf(agent), v);
        }
      for (const [i, step] of steps.entries())
        for (const [j, act] of cellsOf(step.acts, side * 3).entries())
          if (act.kind === "fail" && act.at <= time) {
            const k = actMark(i, j) * STRIDE;
            cross(
              pen,
              sheet.data[k] - PAD.x,
              sheet.data[k + 1] - PAD.y,
              small,
              v,
            );
          }
    },
  };
}
function ring(pen: Pen, x: number, y: number, r: number, ink: string) {
  const points = Array.from({ length: 7 }, (_, k): Point => {
    const turn = (k * Math.PI) / 3 + Math.PI / 6;
    return [x + Math.cos(turn) * r * 1.155, y + Math.sin(turn) * r * 1.155];
  });
  pen.line(points, ink, { width: 2 });
}
/** Words on one line, or on two of about the same length. */
function twoLines(pen: Pen, text: string, room: number, size: number) {
  if (pen.wide(text, { size, weight: 600 }) <= room) return [text];
  const words = text.split(" ");
  let best = [text];
  let least = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const long = Math.max(
      ...lines.map((line) => pen.wide(line, { size, weight: 600 })),
    );
    if (long < least) [best, least] = [lines, long];
  }
  return best;
}

/* ---- What they did -------------------------------------------------------- */
/** A failure stands with the runs: it is one that went wrong. */
const piles: ActKind[] = actKinds.filter((kind) => kind !== "fail");
export const pileOf = (kind: ActKind): ActKind =>
  kind === "fail" ? "run" : kind;
function doneOf(play: Play, { w, h, wide }: Room, hand: Hand): Picture {
  const { steps, total } = play;
  const sheet = new Sheet();
  sheet.turn = 0.012;
  const said = new Map<number, Told>();
  const all = steps
    .flatMap((step, i) =>
      cellsOf(step.acts, EACH).map((act, j) => ({ step, i, j, act })),
    )
    .sort((a, b) => a.act.at - b.act.at);
  const mine = (kind: ActKind) =>
    all.filter(({ act }) => pileOf(act.kind) === kind);
  const most = Math.max(1, ...piles.map((kind) => mine(kind).length));
  // One row for each kind: its number, and its cells as large as they can be.
  const pace = Math.min(wide ? 128 : 92, h / piles.length);
  const top = (h - pace * piles.length) / 2;
  const x0 = wide ? 190 : 104;
  let [r, high] = [wide ? 30 : 20, 1];
  for (; r > 1.6; r -= 0.25) {
    high = Math.floor((pace - 14 - r * 0.4) / (ROW * r));
    if (high > 0 && Math.ceil(most / high) * 2 * r + r <= w - x0) break;
  }
  const middle = (kind: ActKind) => top + (piles.indexOf(kind) + 0.5) * pace;
  const places = new Map<string, number>();
  const spots: { at: number; x: number; y: number }[] = [];
  for (const { step, i, j, act } of all) {
    const kind = pileOf(act.kind);
    const place = places.get(kind) ?? 0;
    places.set(kind, place + 1);
    const row = place % high;
    const x = x0 + r + Math.floor(place / high) * 2 * r + (row % 2 ? r : 0);
    const y = middle(kind) + (row - (high - 1) / 2) * ROW * r;
    const mark = actMark(i, j);
    sheet.put(mark, {
      ...{ x, y, r: r * 0.93, off: EMPTY, hollow: true },
      on: rgbOf(act.kind === "fail" ? FAIL : inkOf(step.agent)),
      ...{ when: act.at / total, lag: act.at / total },
    });
    said.set(mark, told(play, step, act));
    if (act.kind === "fail") spots.push({ at: act.at, x, y });
  }
  return {
    ...{ h, sheet, labels: [], hand, tell: (m) => said.get(m) ?? null },
    under(pen, v) {
      for (let k = 1; k < piles.length; k += 1)
        pen.line(
          [
            [0, top + k * pace],
            [w, top + k * pace],
          ],
          RULE,
          { share: v },
        );
    },
    over(pen, v) {
      const time = hand.at() * total;
      // The number over its word, both as large as their row lets them.
      const size = Math.min(wide ? 58 : 40, pace * 0.52);
      const word = Math.min(wide ? 17 : 15, pace * 0.3);
      for (const kind of piles) {
        const count = mine(kind)
          .filter(({ act }) => act.at <= time)
          .reduce((sum, { act }) => sum + act.count, 0);
        const y = middle(kind);
        const line = y + size * 0.33 - word * 0.77;
        pen.say(String(count), 0, line, {
          ...{ size, serif: true, ink: count ? STRONG : SUBTLE, alpha: v },
        });
        pen.say(actWords[kind][1], 0, line + word * 1.35, {
          ...{ size: word, weight: 500, ink: TEXT, alpha: v },
        });
      }
      for (const { at, x, y } of spots) if (at <= time) cross(pen, x, y, r, v);
    },
  };
}

/* ---- When ----------------------------------------------------------------- */
function timeOf(play: Play, { w, h, wide }: Room, hand: Hand): Picture {
  const { steps, agents, total } = play;
  const sheet = new Sheet();
  sheet.turn = 0.012;
  const said = new Map<number, Told>();
  const { alone, together } = savedBy(play);
  const most = Math.max(total, alone);
  const rows = agents.length + 2;
  const pace = Math.min(wide ? 108 : 78, h / rows);
  const top = (h - pace * rows) / 2;
  const [x0, x1] = [wide ? 118 : 0, w];
  const x = (time: number) => x0 + (time / most) * (x1 - x0);
  const r = Math.min(wide ? 7 : 5, pace / (wide ? 9 : 11));
  const letters = wide ? 15 : Math.min(14, pace * 0.33);
  const deep = wide ? 4 : 3;
  const base = (row: number) =>
    top + row * pace + (wide ? pace / 2 : pace - deep * r * 0.92 - 3);
  let mark = ACTS;
  const band = (
    row: number,
    find: (time: number) => { step: Step; when: number } | undefined,
    until: number,
  ) => {
    const middle = (x0 + x(until)) / 2;
    for (const { u, v } of comb(x(until) - x0 - r, deep * ROW * r, r)) {
      if (mark >= MARKS) return;
      const spot = { x: middle + u, y: base(row) + v };
      const time = ((spot.x - x0) / (x1 - x0)) * most;
      const one = find(time);
      sheet.put(mark, {
        ...{ ...spot, r: r * 0.93, off: EMPTY, hollow: true },
        on: one ? rgbOf(inkOf(one.step.agent)) : EMPTY,
        when: one ? one.when / total : 2,
        ...{ lag: (spot.x - x0) / (x1 - x0), alpha: one ? 1 : 0.55 },
      });
      if (one) said.set(mark, told(play, one.step));
      mark += 1;
    }
  };
  const during = (agent: number) => (time: number) => {
    const step = steps.find(
      (one) => one.agent === agent && time >= one.start && time < one.end,
    );
    return step && { step, when: time };
  };
  const shown = agents.map((_, agent) => agent);
  for (const agent of shown) band(agent, during(agent), total);
  band(agents.length, during(YOU), total);
  // All of it by one alone: the same work, laid end to end.
  let from = 0;
  const line = steps
    .filter(({ agent, start }) => agent !== YOU && start < Infinity)
    .map((step) => {
      const part = { step, from, to: from + step.end - step.start };
      from = part.to;
      return part;
    });
  band(
    agents.length + 1,
    (time) => {
      const part = line.find((one) => time >= one.from && time < one.to);
      return (
        part && { step: part.step, when: part.step.start + time - part.from }
      );
    },
    alone,
  );
  for (const agent of shown)
    sheet.put(TRAINS + agent, {
      ...{ x: 0, y: 0, r: 0.01, on: rgbOf(inkOf(agent)), lag: 0.9 },
    });
  const now = () => hand.at() * total;
  const big = wide ? 15 : 12;
  const busyAt = (agent: number, time: number) =>
    steps.find(
      (one) => one.agent === agent && time >= one.start && time < one.end,
    );
  const names: Label[] = [...agents, "You", "One by one"].map((text, row) => ({
    ...{ id: `row-${row}`, text, look: "name", size: letters },
    ...(wide
      ? { x: 0, y: base(row), wide: 112 }
      : { x: 0, y: base(row) - deep * r - letters * 0.8 }),
  }));
  return {
    ...{ h, sheet, labels: names, hand, tell: (m) => said.get(m) ?? null },
    live(_, data) {
      const time = now();
      for (const agent of shown)
        move(
          ...([data, TRAINS + agent] as const),
          x(time),
          base(agent),
          busyAt(agent, time) ? big : 0,
        );
    },
    over(pen, v) {
      const time = now();
      const y0 = base(0) - deep * r - 2;
      const y1 = base(agents.length) + deep * r + 2;
      if (time < total * 0.999)
        pen.line(
          [
            [x(time), y0],
            [x(time), y1],
          ],
          CREAM,
          { width: 1.5, alpha: v },
        );
      for (const agent of shown) {
        const step = busyAt(agent, time);
        if (step?.model)
          badge(
            pen,
            step.model.maker,
            x(time),
            base(agent),
            big,
            inkOf(agent),
            v,
          );
      }
      // How long each way takes, at its end.
      const words = {
        size: wide ? 15 : 14,
        weight: 500,
        ink: TEXT,
        alpha: v,
      };
      const length = (value: number) =>
        play.unit === "second"
          ? `done after ${minutes(value)}`
          : `done at ${Math.round(value)}`;
      const row = agents.length + 1;
      pen.say(
        length(alone),
        ...([x1, base(row) - deep * r - (wide ? 8 : 6)] as const),
        { ...words, align: "right" },
      );
      pen.say(length(together), x(total), y0 - (wide ? 8 : 6), {
        ...{ ...words, align: "right" },
      });
    },
  };
}
export const minutes = (seconds: number) =>
  seconds < 90 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;

export function pictureOf(
  view: ViewId,
  play: Play,
  room: Room,
  hand: Hand,
): Picture {
  return { map: mapOf, done: doneOf, time: timeOf }[view](play, room, hand);
}
