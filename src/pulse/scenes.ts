/*
 * The scenes of the film. Each says where every mark stands (Sheet), what is
 * written and ruled around them (draw), and what a mark is when a finger
 * asks. The marks are always the same ones: a cell that was one result on the
 * wall is a point of an exam next, then a model in a chart.
 */
import { today } from "../lib/publicModels";
import type { Release } from "../lib/sinceChatGPT";
import {
  CLOSED,
  COMPANIES,
  ELSE,
  FIRST,
  LAST,
  OPEN,
  POINTS,
  THIS_YEAR,
  allRound,
  best,
  bestAt,
  companyOf,
  dayWords,
  endOf,
  exams,
  full,
  holders,
  lagOf,
  models,
  monthWords,
  num,
  percent,
  records,
  recordsOf,
  results,
  takers,
  tally,
  timeWords,
  timed,
} from "./film";
import type { Model, Result } from "./film";
import { AXIS, CREAM, MUTED, Pen, RULE, STRONG, SUBTLE, TEXT } from "./pen";
import { proofScene } from "./proof";
import type { ProofId } from "./proof";
import { Sheet, clamp, ease, lerp, luck, rgbOf, span } from "./sheet";
import type { Rgb } from "./sheet";

export interface Room {
  w: number;
  h: number;
  /** Where a chart may stand: clear of the bars, the key and wide cards. */
  plot: { x: number; y: number; w: number; h: number };
  /** Room enough for the larger letters. */
  wide: boolean;
}
export interface Told {
  title: string;
  maker: string;
  lines: string[];
  url?: string;
}
export interface Scene {
  sheet: Sheet;
  /** `v`: how far the scene has come in; `c`: its clock. Both 0 to 1. */
  draw: (pen: Pen, v: number, c: number) => void;
  tell: (mark: number) => Told | null;
  /** What the counter on top says at a moment of its clock. */
  date?: (c: number) => string;
}
export type SceneId =
  | "hero"
  | "wall"
  | "one"
  | "blocks"
  | "who"
  | "every"
  | "open"
  | "ten"
  | "holders-1"
  | "holders-2"
  | "holders-3"
  | "full"
  | "time"
  | "since"
  | ProofId;

const INKS = COMPANIES.map(({ ink }) => rgbOf(ink));
const DARK: Rgb = [92, 80, 70];
const FAINT: Rgb = [44, 37, 31];
/** Embers, by how good a result is. */
const EMBERS: Rgb[] = [
  [74, 38, 16],
  [128, 58, 16],
  [190, 84, 20],
  [242, 118, 34],
  [255, 170, 104],
];
const ember = (share: number): Rgb => {
  const at = clamp(share) * (EMBERS.length - 1);
  const i = Math.min(EMBERS.length - 2, Math.floor(at));
  return [0, 1, 2].map((c) =>
    Math.round(lerp(EMBERS[i][c], EMBERS[i + 1][c], at - i)),
  ) as unknown as Rgb;
};
const ROW = Math.sqrt(3) / 2;
/** A row of cells' step for a cell `p` wide. */
const at = (col: number, row: number, p: number) => ({
  x: p / 2 + col * p + (row % 2 ? p / 2 : 0),
  y: p * 0.577 + row * p * ROW,
});
const modelTold = (model: Model, ...lines: string[]): Told => ({
  title: model.name,
  maker: model.maker,
  lines: [...lines, dayWords(model.day)],
});
const resultTold = ({ model, exam, score }: Result) =>
  modelTold(model, `${exams[exam].label}: ${score}%`);

/** Every mark's place on a wall that fills a box, oldest model first. */
function wallOf(box: Room["plot"]) {
  let cols = 8;
  const high = (n: number) =>
    Math.ceil(results.length / n) * (box.w / (n + 0.5)) * ROW;
  while (high(cols) > box.h) cols += 1;
  const p = box.w / (cols + 0.5);
  return {
    p,
    spots: results.map((_, i) => {
      const { x, y } = at(i % cols, Math.floor(i / cols), p);
      return { x: box.x + x, y: box.y + y };
    }),
  };
}

/** A landscape under the first words: each result as high as its score. */
function hero({ w, h }: Room): Scene {
  const sheet = new Sheet();
  // Below the words, which leave less of a small window.
  const low = w > h || h < 620;
  const box = {
    ...{ x: -0.18 * w, y: (low ? 0.7 : 0.54) * h },
    ...{ w: 1.36 * w, h: (low ? 0.5 : 0.7) * h },
  };
  const { p, spots } = wallOf(box);
  sheet.lean = 1;
  results.forEach(({ score }, i) => {
    sheet.put(i, {
      ...spots[i],
      r: p * 0.47,
      high: 5 + (score / 100) ** 1.4 * p * 4.8,
      on: ember(score / 100),
      lag: (spots[i].y - box.y) / box.h,
    });
  });
  return { sheet, draw: () => {}, tell: () => null };
}
const told = (result?: Result) => (result ? resultTold(result) : null);

/** The marks of the one model the camera goes to. */
const chosen = results.flatMap(({ model }, i) =>
  model === allRound ? [i] : [],
);

function wall(room: Room): Scene {
  const sheet = new Sheet();
  const { plot } = room;
  // Only a name stands over it, so it begins higher than a chart does.
  const lift = plot.y > 90 ? 44 : 0;
  const { p, spots } = wallOf(
    plot.x > 60
      ? { ...plot, y: plot.y - lift, h: plot.h + lift }
      : { x: 12, y: plot.y - lift, w: room.w - 24, h: plot.h + lift },
  );
  const centre = spots[chosen[Math.floor(chosen.length / 2)]];
  sheet.turn = 0.14;
  results.forEach(({ model, score }, i) => {
    const { x, y } = spots[i];
    sheet.put(i, {
      x,
      y,
      r: p * 0.46,
      on: INKS[model.company],
      off: ember(score / 100),
      // Over they go, from one corner to the other.
      when:
        ((x - plot.x) / plot.w + (y - plot.y) / plot.h) * 0.36 + luck(i) * 0.12,
      lag: y / room.h,
    });
    // The camera dives at one model: the others fly past it.
    if (model !== allRound)
      sheet.gone.set(i, {
        x: centre.x + (x - centre.x) * 9,
        y: centre.y + (y - centre.y) * 9,
        r: p * 3.6,
      });
  });
  return { sheet, draw: () => {}, tell: (i) => told(results[i]) };
}

/** Ten large cells in a comb, in as many rows as make them largest. */
function rosette({ plot }: Room) {
  const rows = plot.w > plot.h ? [3, 4, 3] : [2, 3, 2, 3];
  const p = Math.min(
    plot.w / Math.max(...rows),
    plot.h / (1.155 + (rows.length - 1) * ROW),
    190,
  );
  const [x, y] = [plot.x + plot.w / 2, plot.y + plot.h / 2];
  const spots = rows.flatMap((n, row) =>
    Array.from({ length: n }, (_, col) => ({
      x: x + (col - (n - 1) / 2) * p,
      y: y + (row - (rows.length - 1) / 2) * p * ROW,
    })),
  );
  return { p, spots };
}
function one(room: Room): Scene {
  const sheet = new Sheet();
  const { p, spots } = rosette(room);
  sheet.dive = true;
  sheet.turn = 0.5;
  chosen.forEach((mark, i) => {
    const { exam, score, model } = results[mark];
    sheet.put(mark, {
      ...spots[exam],
      r: p * 0.485,
      on: INKS[model.company],
      off: DARK,
      when: 0.05 + i * 0.04,
      level: score / 100,
      cells: 11,
    });
  });
  return {
    sheet,
    draw(pen, v, c) {
      const size = p * 0.27;
      for (const mark of chosen) {
        const { exam, score } = results[mark];
        const { x, y } = spots[exam];
        const alpha = span(v, 0.7, 1);
        const share = ease(span(c, 0.05 + exam * 0.04, 0.55 + exam * 0.04));
        pen.say(`${Math.round(score * share)}%`, x, y + size * 0.16, {
          ...{ size, serif: true, align: "center", alpha },
          ...{ ink: STRONG, edge: 3.5 },
        });
        pen.say(exams[exam].label, x, y + size * 0.16 + p * 0.145, {
          ...{ size: Math.max(12, p * 0.1), weight: 600, align: "center" },
          ...{ alpha, ink: STRONG, edge: 3 },
        });
      }
    },
    tell: (i) => told(results[i]),
  };
}

/** The day a clock from ChatGPT to the newest model stands at. */
export const dayAt = (c: number) => lerp(FIRST, LAST, clamp(c));
export const clockAt = (day: number) => (day - FIRST) / (LAST - FIRST);

function blockSpots({ plot, wide }: Room) {
  const gap = wide ? 48 : plot.w < 320 ? 14 : 22;
  const row = plot.h / 5;
  // Points fill from the left, column after column, like a gauge: as many in
  // a column as make the largest cells, if a name and a number fit over it.
  const [{ p, tall, wideBlock }] = [7, 5, 4, 3]
    .map((tall) => {
      const long = Math.ceil(POINTS / tall) + 0.5;
      const p = Math.min(
        (plot.w - gap) / 2 / long,
        (row - (wide ? 46 : 32)) / ((tall - 1) * ROW + 1.155),
        21,
      );
      return { p, tall, wideBlock: p * long };
    })
    .sort(
      (a, b) =>
        Number(b.wideBlock > 130) - Number(a.wideBlock > 130) || b.p - a.p,
    );
  const left = plot.x + (plot.w - wideBlock * 2 - gap) / 2;
  const label = wide ? 34 : 26;
  return {
    p,
    tall,
    wideBlock,
    corner: (exam: number) => ({
      x: left + (exam % 2) * (wideBlock + gap),
      y: plot.y + Math.floor(exam / 2) * row + label,
    }),
  };
}
function blocks(room: Room): Scene {
  const sheet = new Sheet();
  const { p, tall, wideBlock, corner } = blockSpots(room);
  const from = rosette(room);
  const turn = 0.012;
  sheet.turn = turn;
  takers.forEach((model, i) => {
    const exam = Math.floor(i / POINTS);
    const point = i % POINTS;
    const { x, y } = corner(exam);
    const col = Math.floor(point / tall);
    // Two are left over where seven stand in a column: they go where the
    // edge of the comb steps in, not into its corner.
    const row =
      tall === 7 && col === 14
        ? 4 - (point % 7) * 2
        : tall - 1 - (point % tall);
    const spot = at(col, row, p);
    sheet.put(i, {
      x: x + spot.x,
      y: y + spot.y,
      r: p * 0.44,
      on: model ? INKS[model.company] : FAINT,
      off: DARK,
      hollow: true,
      when: model
        ? Math.max(0.004, clockAt(model.day) * (1 - turn * 2) + luck(i) * turn)
        : 9,
      lag: (point / POINTS) * 0.5 + (exam / 10) * 0.5,
    });
    // It bursts out of the large cell of its exam.
    const [turnBy, far] = [point * 2.39996, Math.sqrt(point / POINTS)];
    sheet.born.set(i, {
      x: from.spots[exam].x + Math.cos(turnBy) * far * from.p * 0.42,
      y: from.spots[exam].y + Math.sin(turnBy) * far * from.p * 0.42,
      r: from.p * 0.045,
    });
  });
  return {
    sheet,
    draw(pen, v, c) {
      const day = dayAt(c);
      exams.forEach(({ label }, exam) => {
        const { x, y } = corner(exam);
        const alpha = span(v, 0.55, 0.95);
        const now = bestAt(exam, day);
        const small = wideBlock < 150;
        const size = room.wide ? 27 : small ? 18 : 22;
        pen.say(label, x + 1, y - 8, {
          ...{ size: room.wide ? 15 : small ? 12.5 : 13.5, weight: 540 },
          ...{ alpha, ink: STRONG },
        });
        pen.say(now ? percent(now.score) : "–", x + wideBlock, y - 7, {
          ...{ size, serif: true, align: "right", alpha },
          ink: now ? STRONG : SUBTLE,
        });
      });
    },
    tell(i) {
      const [model, exam] = [takers[i], exams[Math.floor(i / POINTS)]];
      const point = `${exam.label}, point ${(i % POINTS) + 1} of ${POINTS}`;
      return model
        ? modelTold(model, `Took it first: ${point}`)
        : { title: "Nobody yet", maker: "", lines: [point] };
    },
    date: (c) => monthWords(dayAt(c)),
  };
}

/** The same points, by who took them. */
function who(room: Room): Scene {
  const sheet = new Sheet();
  const { plot, wide } = room;
  const order = COMPANIES.map((_, i) => i).sort((a, b) => tally[b] - tally[a]);
  const head = wide ? 62 : 50;
  const lines = (p: number) =>
    order.map((company) =>
      Math.ceil(tally[company] / Math.floor(plot.w / p - 0.5)),
    );
  let p = 26;
  while (
    p > 3 &&
    lines(p).reduce((sum, n) => sum + (n * ROW + 0.3) * p + head, 0) > plot.h
  )
    p -= 0.1;
  const cols = Math.floor(plot.w / p - 0.5);
  const tops: number[] = [];
  let y = plot.y;
  order.forEach((company, i) => {
    tops[company] = y + head;
    y += head + lines(p)[i] * p * ROW;
  });
  const mine = COMPANIES.map((_, company) =>
    takers
      .flatMap((model, i) => (model?.company === company ? [i] : []))
      .sort((a, b) => takers[a]!.day - takers[b]!.day || a - b),
  );
  mine.forEach((marks, company) =>
    marks.forEach((mark, i) => {
      const spot = at(i % cols, Math.floor(i / cols), p);
      sheet.put(mark, {
        x: plot.x + spot.x,
        y: tops[company] + spot.y,
        r: p * 0.45,
        on: INKS[company],
        lag: (i / marks.length) * 0.8,
      });
      // Next they are models in a chart; the ones without a place fall away.
      sheet.gone.set(mark, {
        x: plot.x + spot.x,
        y: room.h + 60 + luck(mark) * 200,
        r: p * 0.45,
      });
    }),
  );
  return {
    sheet,
    draw(pen, v) {
      for (const company of order) {
        const alpha = span(v, 0.4, 0.9);
        const y = tops[company] - (wide ? 14 : 11);
        const size = wide ? 38 : 31;
        const n = num(Math.round(tally[company] * ease(span(v, 0.35, 1))));
        pen.say(n, plot.x, y, { size, serif: true, ink: STRONG, alpha });
        pen.say(
          `points taken first by ${COMPANIES[company].name.replace("Every", "every")}`,
          plot.x + pen.wide(num(tally[company]), { size, serif: true }) + 9,
          y,
          { size: wide ? 15 : 13.5, ink: MUTED, alpha },
        );
      }
    },
    tell: (i) => (takers[i] ? told2(i) : null),
  };
}
const told2 = (i: number) =>
  modelTold(
    takers[i]!,
    `Took it first: ${exams[Math.floor(i / POINTS)].label}, point ${(i % POINTS) + 1}`,
  );

/* ---- Charts of models ----------------------------------------------------- */
interface Frame {
  x: (day: number) => number;
  y: (score: number) => number;
  left: number;
  right: number;
  top: number;
  foot: number;
}
/** The chart runs to the day it is looked at. */
const now = () => Math.max(LAST, today());
function frameOf(
  box: Room["plot"],
  [left, right, top, foot]: readonly number[],
): Frame {
  const end = now();
  const edge = {
    left: box.x + left,
    right: box.x + box.w - right,
    top: box.y + top,
    foot: box.y + box.h - foot,
  };
  return {
    ...edge,
    x: (day) =>
      lerp(edge.left, edge.right, clamp((day - FIRST) / (end - FIRST))),
    y: (score) => lerp(edge.foot, edge.top, score / 100),
  };
}
/** The best so far as a stair: flat until somebody does better. */
const stair = (list: readonly Result[], f: Frame, until: number) => {
  const points: [number, number][] = [];
  for (const { model, score } of list) {
    const last = points.at(-1);
    if (last) points.push([f.x(model.day), last[1]]);
    points.push([f.x(model.day), f.y(score)]);
  }
  if (points.length) points.push([f.x(until), points.at(-1)![1]]);
  return points;
};
const years = () =>
  Array.from({ length: THIS_YEAR - 2022 }, (_, i) => 2023 + i);
const newYear = (year: number) => endOf(year - 1) + 1;

function grid(pen: Pen, f: Frame, v: number, small = false) {
  const out = ease(span(v, 0.35, 0.8));
  for (const score of small ? [0, 100] : [0, 25, 50, 75, 100]) {
    const y = f.y(score);
    pen.line(
      [
        [f.left, y],
        [lerp(f.left, f.right, out), y],
      ],
      score ? RULE : AXIS,
    );
    if (!small)
      pen.say(`${score}%`, f.left - 8, y + 4, {
        ...{ size: 12, align: "right", alpha: span(v, 0.5, 0.9) },
      });
  }
  if (small) return;
  for (const year of years()) {
    const [x, next] = [f.x(newYear(year)), f.x(newYear(year + 1))];
    pen.line(
      [
        [x, f.foot],
        [x, lerp(f.foot, f.foot + 6, out)],
      ],
      AXIS,
    );
    if (next - x > 30 || year < THIS_YEAR)
      pen.say(
        String(year),
        Math.min((x + next) / 2, f.right - 14),
        f.foot + 19,
        {
          ...{ size: 12, align: "center", alpha: span(v, 0.5, 0.9) },
        },
      );
  }
}

/** Two company places, or two kinds: every model of one exam. */
function chart(room: Room, exam: number, kinds: boolean): Scene {
  const sheet = new Sheet();
  const f = frameOf(room.plot, room.wide ? [44, 92, 26, 34] : [38, 58, 34, 30]);
  const tops = new Set(records[exam].map(({ model }) => model));
  const size = room.wide ? 6.4 : 5.2;
  const until = now();
  const share = (day: number) => (day - FIRST) / (until - FIRST);
  sheet.turn = 0.05;
  results.forEach(({ model, exam: own, score }, i) => {
    if (own !== exam) return;
    const top = kinds ? model.open : tops.has(model);
    sheet.put(i, {
      x: f.x(model.day),
      y: f.y(score),
      r: size * (top ? 1.24 : 0.92),
      on: kinds ? rgbOf(model.open ? OPEN : CLOSED) : INKS[model.company],
      off: DARK,
      hollow: true,
      when: kinds ? -1 : 0.08 + share(model.day) * 0.8,
      alpha: kinds && !model.open ? 0.8 : 1,
      lag: share(model.day),
    });
  });
  const open = recordsOf(
    exam,
    models.filter((model) => model.open),
  );
  const lag = lagOf(exam);
  return {
    sheet,
    draw(pen, v, c) {
      grid(pen, f, v);
      const run = clamp((c - 0.08) / 0.8);
      const end = best(exam);
      const size = room.wide ? 30 : 24;
      const label = (score: number, ink: string, alpha: number, at: number) => {
        const y = f.y(score) + size * 0.32;
        pen.say(percent(score), f.right + 7, y, {
          ...{ size, serif: true, ink, alpha },
        });
        if (at)
          pen.say(at === 1 ? "closed" : "open", f.right + 8, y + 15, {
            ...{ size: 12, alpha },
          });
      };
      if (!kinds) {
        const g = pen.g;
        // The stair is there as far as the clock has come.
        g.save();
        g.beginPath();
        g.rect(0, 0, lerp(f.left, f.right, run) + 1, room.h);
        g.clip();
        pen.line(stair(records[exam], f, until), CREAM, { width: 2 });
        g.restore();
        const day = lerp(FIRST, until, run);
        const held = bestAt(exam, day);
        if (run > 0 && run < 1) {
          const x = f.x(day);
          pen.line(
            [
              [x, f.top - 8],
              [x, f.foot],
            ],
            CREAM,
            { alpha: 0.35 },
          );
          pen.say(monthWords(day), x, f.top - 15, {
            align:
              x > f.right - 60 ? "right" : x < f.left + 60 ? "left" : "center",
            size: 12.5,
            ink: TEXT,
          });
          if (held) label(held.score, CREAM, 1, 0);
        } else if (run === 1) {
          label(end.score, STRONG, 1, 0);
          pen.say("Today", f.right, f.top - 15, {
            ...{ size: 12.5, align: "right", ink: TEXT },
          });
          pen.line(
            [
              [f.right, f.top - 8],
              [f.right, f.foot],
            ],
            AXIS,
            {
              dash: [3, 3],
            },
          );
        }
        return;
      }
      pen.line(stair(records[exam], f, until), "#b5a99f", {
        width: 2,
        share: ease(span(v, 0.3, 1)),
      });
      pen.line(stair(open, f, until), OPEN, {
        width: 2.5,
        share: ease(span(v, 0.4, 1)),
      });
      if (!lag) return;
      label(end.score, TEXT, span(v, 0.7, 1), 1);
      if (Math.abs(f.y(end.score) - f.y(lag.open.score)) > size * 1.1)
        label(lag.open.score, OPEN, span(v, 0.7, 1), 2);
      // The gap, measured along the time: from the day the closed ones were
      // as good to the day one you can download was.
      const [a, b] = [f.x(lag.first.model.day), f.x(lag.open.model.day)];
      const y = f.y(lag.open.score);
      const out = ease(span(c, 0.05, 0.4));
      if (out > 0) {
        const x = lerp(b, a, out);
        pen.line(
          [
            [b, y],
            [x, y],
          ],
          STRONG,
          { width: 2 },
        );
        pen.line(
          [
            [b, y - 6],
            [b, y + 6],
          ],
          STRONG,
          { width: 2 },
        );
        pen.line(
          [
            [x, y - 6],
            [x, y + 6],
          ],
          STRONG,
          { width: 2 },
        );
        pen.say(`${lag.months} months`, a - 9, y + 5, {
          ...{ size: room.wide ? 17 : 15, weight: 600, align: "right" },
          ...{ ink: STRONG, alpha: span(c, 0.3, 0.5), plate: true },
        });
      }
    },
    tell: (i) => (results[i]?.exam === exam ? told(results[i]) : null),
  };
}

/** The same chart ten times, one for each exam. */
function ten(room: Room, exam: number): Scene {
  const sheet = new Sheet();
  const { plot, wide } = room;
  const gap = wide ? 40 : 22;
  const [w, h] = [(plot.w - gap) / 2, plot.h / 5];
  const large = frameOf(plot, wide ? [44, 92, 26, 34] : [38, 58, 34, 30]);
  const until = now();
  const frames = exams.map((_, i) =>
    frameOf(
      {
        x: plot.x + (i % 2) * (w + gap),
        y: plot.y + Math.floor(i / 2) * h,
        w,
        h,
      },
      [0, wide ? 54 : 42, wide ? 32 : 26, wide ? 14 : 10],
    ),
  );
  results.forEach(({ model, exam: own, score }, i) => {
    const f = frames[own];
    sheet.put(i, {
      x: f.x(model.day),
      y: f.y(score),
      r: wide ? 3.3 : 2.7,
      on: INKS[model.company],
      lag: own / 10,
    });
    if (own !== exam)
      sheet.born.set(i, {
        x: large.x(model.day),
        y: large.y(score),
        r: 0,
      });
  });
  return {
    sheet,
    draw(pen, v, c) {
      exams.forEach(({ label }, i) => {
        const f = frames[i];
        const alpha = span(v, 0.45, 0.85);
        grid(pen, f, v, true);
        pen.line(stair(records[i], f, until), CREAM, {
          width: 1.6,
          share: ease(span(v * 0.4 + c, 0.12 + i * 0.03, 0.7 + i * 0.03)),
        });
        pen.say(label, f.left, f.top - 9, {
          ...{ size: wide ? 15 : 13, weight: 540, ink: STRONG, alpha },
        });
        pen.say(percent(best(i).score), f.right + 6, f.y(best(i).score) + 7, {
          ...{ size: wide ? 22 : 18, serif: true, ink: STRONG, alpha },
        });
      });
    },
    tell: (i) => told(results[i]),
  };
}

/* ---- Who holds a record --------------------------------------------------- */
const TOKENS = 34;
/** Marks for the ribbons: the exam's own newest results where it has enough. */
const tokens = exams.map((_, exam) => {
  const own = results.flatMap((r, i) => (r.exam === exam ? [i] : []));
  return own.slice(-TOKENS);
});
function holding(room: Room, year: number): Scene {
  const sheet = new Sheet();
  const { plot, wide } = room;
  const day = endOf(year);
  const held = holders(day);
  const row = plot.h / exams.length;
  const [left, right] = [
    plot.x + (wide ? 150 : 100),
    plot.x + plot.w - (wide ? 170 : 122),
  ];
  const thick = Math.min(row * 0.56, wide ? 32 : 26);
  /** Ribbons of a company leave its side one under the other. */
  const order = COMPANIES.map((_, i) => i);
  const count = order.map(
    (company) => held.filter((h) => h === company).length,
  );
  const shown = order.filter((company) => count[company]);
  const air = Math.min(46, plot.h * 0.07);
  const whole =
    shown.reduce((sum, company) => sum + count[company] * (thick + 3), 0) +
    air * Math.max(0, shown.length - 1);
  let y = plot.y + (plot.h - whole) / 2;
  const tops: number[] = [];
  for (const company of shown) {
    tops[company] = y;
    y += count[company] * (thick + 3) + air;
  }
  const used = order.map(() => 0);
  const ribbons = held.map((company, exam) => {
    const to = plot.y + (exam + 0.5) * row;
    if (company < 0) return { company, from: 0, to };
    const from = tops[company] + (used[company] + 0.5) * (thick + 3);
    used[company] += 1;
    return { company, from, to };
  });
  ribbons.forEach(({ company, from, to }, exam) => {
    if (company < 0) return;
    tokens[exam].forEach((mark, i) => {
      const lane = ((i % 3) - 1) * thick * 0.3;
      sheet.put(mark, {
        x: left,
        y: from + lane,
        to: { x: right, y: to + lane, phase: i / tokens[exam].length },
        r: wide ? 4.2 : 3.3,
        on: INKS[company],
        lag: exam / 10,
      });
    });
  });
  return {
    sheet,
    draw(pen, v) {
      const { g } = pen;
      const out = ease(span(v, 0.1, 0.9));
      ribbons.forEach(({ company, from, to }, exam) => {
        const { label } = exams[exam];
        const alpha = span(v, 0.3, 0.8);
        const best = bestAt(exam, day);
        pen.say(label, right + 10, to - (best ? 1 : -4), {
          ...{ size: wide ? 14.5 : 13, weight: 520, alpha },
          ink: best ? STRONG : SUBTLE,
        });
        pen.say(best ? percent(best.score) : "", right + 10, to + 14, {
          ...{ size: 13, alpha, ink: MUTED },
        });
        if (company < 0) {
          pen.line(
            [
              [left, to],
              [right, to],
            ],
            RULE,
            { dash: [2, 5], alpha: out },
          );
          return;
        }
        // A ribbon with two crisp edges; the cells run along it.
        const half = thick / 2;
        const edge = (by: number) =>
          Array.from({ length: 25 }, (_, i): [number, number] => {
            const s = (i / 24) * out;
            return [lerp(left, right, s), lerp(from, to, ease(s)) + by];
          });
        const [over, under] = [edge(-half), edge(half)];
        g.globalAlpha = pen.seen * 0.2;
        g.fillStyle = COMPANIES[company].ink;
        g.beginPath();
        for (const point of [...over, ...under.reverse()]) g.lineTo(...point);
        g.fill();
        pen.line(over, COMPANIES[company].ink, { alpha: 0.75 });
        pen.line(under, COMPANIES[company].ink, { alpha: 0.75 });
      });
      for (const company of shown) {
        const middle = tops[company] + (count[company] * (thick + 3) - 3) / 2;
        const alpha = span(v, 0.3, 0.8);
        const size = wide ? 46 : 38;
        pen.say(String(count[company]), left - 12, middle + size * 0.2, {
          ...{ size, serif: true, align: "right", ink: STRONG, alpha },
        });
        pen.say(COMPANIES[company].name, left - 12, middle + size * 0.2 + 18, {
          ...{ size: wide ? 14.5 : 13, align: "right", ink: TEXT, alpha },
        });
      }
    },
    tell(i) {
      const exam = tokens.findIndex((marks) => marks.includes(i));
      const top = exam < 0 ? undefined : bestAt(exam, day);
      return top
        ? modelTold(top.model, `Record in ${exams[exam].label}: ${top.score}%`)
        : null;
    },
    date: () => (year === THIS_YEAR ? "Now" : `End of ${year}`),
  };
}

/* ---- Full marks ----------------------------------------------------------- */
/** Cells inside the figures "100", exactly as many as `n`. */
function figures(box: Room["plot"], n: number) {
  const canvas = document.createElement("canvas");
  const [w, h] = [Math.round(box.w), Math.round(box.h)];
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.font = `400 100px "Newsreader Display", Georgia, serif`;
  // As large as fits, and in the middle by its ink, not by its line.
  const word = g.measureText("100");
  const [up, down] = [
    word.actualBoundingBoxAscent,
    word.actualBoundingBoxDescent,
  ];
  const size = 96 * Math.min(w / word.width, h / (up + down));
  g.font = `400 ${size}px "Newsreader Display", Georgia, serif`;
  g.textAlign = "center";
  g.lineWidth = size * 0.035;
  const foot = h / 2 + ((up - down) / 200) * size;
  g.strokeText("100", w / 2, foot);
  g.fillText("100", w / 2, foot);
  const { data } = g.getImageData(0, 0, w, h);
  const inside = (p: number) => {
    const spots: { x: number; y: number; far: number }[] = [];
    for (let row = 0; row * p * ROW < h; row += 1)
      for (let col = 0; col * p < w; col += 1) {
        const { x, y } = at(col, row, p);
        const [px, py] = [Math.round(x), Math.round(y)];
        if (px >= w || py >= h || data[(py * w + px) * 4 + 3] < 128) continue;
        spots.push({ x, y, far: luck(col * 31 + row) });
      }
    return spots;
  };
  // The finest comb that still has too few, then one step finer; the few too
  // many go.
  let p = 30;
  let spots = inside(p);
  while (spots.length < n && p > 4) spots = inside((p -= 0.1));
  return {
    p,
    spots: spots
      .sort((a, b) => a.far - b.far)
      .slice(0, n)
      .map(({ x, y }) => ({ x: box.x + x, y: box.y + y })),
  };
}
function fullMarks(room: Room): Scene {
  const sheet = new Sheet();
  const { plot } = room;
  const n = full.length * POINTS;
  const h = Math.min(plot.h * 0.62, plot.w * 0.6);
  const box = { x: plot.x, y: plot.y + (plot.h - h) * 0.42, w: plot.w, h };
  const { p, spots } = figures(box, n);
  const marks = tokens.flat().slice(0, n);
  sheet.turn = 0.2;
  spots.forEach((spot, i) => {
    const exam = full[i % full.length];
    const company = best(exam).model.company;
    sheet.put(marks[i], {
      ...spot,
      r: p * 0.47,
      on: ember(0.62 + luck(i) * 0.38),
      off: INKS[company],
      when: (spot.x / room.w) * 0.4,
      lag: luck(i * 3),
    });
    sheet.gone.set(marks[i], {
      x: spot.x + (luck(i) - 0.5) * 60,
      y: room.h + 60 + luck(i + 5) * 160,
      r: p * 0.47,
    });
  });
  return {
    sheet,
    draw(pen, v) {
      const y = box.y + box.h + (room.wide ? 54 : 44);
      const names = full.map((exam) => exams[exam].label);
      const step = plot.w / names.length;
      names.forEach((name, i) => {
        const x = plot.x + step * (i + 0.5);
        const alpha = span(v, 0.6, 1);
        pen.say(name, x, y, {
          ...{ size: room.wide ? 17 : 13.5, weight: 560, align: "center" },
          ...{ ink: STRONG, alpha },
        });
        pen.say("100 of 100", x, y + 20, {
          ...{ size: 12.5, align: "center", alpha },
        });
      });
    },
    tell: () => null,
  };
}

/* ---- Time ----------------------------------------------------------------- */
const HOUR = 60;
const TICKS: [number, string][] = [
  [1, "1 min"],
  [10, "10 min"],
  [HOUR, "1 hour"],
  [8 * HOUR, "8 hours"],
  [40 * HOUR, "40 hours"],
];
function time(room: Room): Scene {
  const sheet = new Sheet();
  const f = frameOf(room.plot, room.wide ? [74, 40, 26, 34] : [62, 16, 34, 30]);
  const last = timed.at(-1)!.day;
  const [from, to] = [Math.log(1), Math.log(62 * HOUR)];
  const x = (day: number) =>
    lerp(
      f.left + 14,
      f.right - 14,
      (day - timed[0].day) / (last - timed[0].day),
    );
  const y = (minutes: number) =>
    lerp(f.foot, f.top, (Math.log(minutes) - from) / (to - from));
  const marks = tokens.flat();
  const size = room.wide ? 10 : 8.5;
  const at = (day: number) =>
    0.06 + ((day - timed[0].day) / (last - timed[0].day)) * 0.62;
  sheet.turn = 0.06;
  timed.forEach(({ day, minutes, company }, i) => {
    sheet.put(marks[i], {
      x: x(day),
      y: y(minutes![0]),
      r: size,
      on: INKS[company],
      off: DARK,
      hollow: true,
      when: at(day),
      lag: i / timed.length,
    });
  });
  const longest = timed.reduce((a, b) =>
    b.minutes![0] > a.minutes![0] ? b : a,
  );
  let top = 0;
  const line = timed.flatMap((model): [number, number][] => {
    if (model.minutes![0] <= top) return [];
    top = model.minutes![0];
    return [[x(model.day), y(top)]];
  });
  return {
    sheet,
    draw(pen, v, c) {
      const out = ease(span(v, 0.35, 0.8));
      const alpha = span(v, 0.5, 0.9);
      for (const [minutes, words] of TICKS) {
        pen.line(
          [
            [f.left, y(minutes)],
            [lerp(f.left, f.right, out), y(minutes)],
          ],
          minutes === 1 ? AXIS : RULE,
        );
        pen.say(words, f.left - 8, y(minutes) + 4, {
          ...{ size: 12, align: "right", alpha },
        });
      }
      for (const year of years()) {
        const mid = dayOfYear(year);
        if (mid > last || mid < timed[0].day) continue;
        pen.line(
          [
            [x(mid), f.foot],
            [x(mid), f.foot + 6 * out],
          ],
          AXIS,
        );
        pen.say(String(year), x(mid), f.foot + 19, {
          ...{ size: 12, align: "center", alpha },
        });
      }
      timed.forEach(({ day, minutes, company }) => {
        const share = ease(span(c, at(day), at(day) + 0.1));
        const [mid, low, high] = minutes!.map((m) => y(Math.min(m, 62 * HOUR)));
        pen.line(
          [
            [x(day), lerp(mid, low, share)],
            [x(day), lerp(mid, high, share)],
          ],
          COMPANIES[company].ink,
          { width: 1.5, alpha: share * 0.6 },
        );
      });
      pen.line(line, CREAM, { width: 2, share: ease(span(c, 0.06, 0.7)) });
      const name = (
        model: Model,
        align: CanvasTextAlign,
        dx: number,
        dy: number,
        seen: number,
      ) => {
        const [px, py] = [x(model.day) + dx, y(model.minutes![0]) + dy];
        pen.say(timeWords(model.minutes![0]), px, py, {
          ...{
            size: room.wide ? 34 : 27,
            serif: true,
            align,
            ink: STRONG,
            alpha: seen,
            plate: true,
          },
        });
        pen.say(model.name.replace(/ \(.*/, ""), px, py + 17, {
          ...{ size: 12.5, align, ink: TEXT, alpha: seen, plate: true },
        });
      };
      name(timed[0], "left", 18, -14, span(c, 0.1, 0.2));
      name(longest, "right", -18, -8, span(c, 0.66, 0.78));
    },
    tell(i) {
      const model = timed[marks.indexOf(i)];
      if (!model) return null;
      const [mid, low, high] = model.minutes!.map(timeWords);
      return modelTold(
        model,
        `Work of ${mid}, half the time`,
        `Range ${low} to ${high}`,
      );
    },
  };
}
const dayOfYear = (year: number) => endOf(year - 1) + 1;

/* ---- Every release -------------------------------------------------------- */
const monthOf = (day: number) => {
  const date = new Date(day * 86_400_000);
  return (date.getUTCFullYear() - 2022) * 12 + date.getUTCMonth() - 10;
};
function since(room: Room, releases: readonly Release[]): Scene {
  const sheet = new Sheet();
  const { plot, wide } = room;
  const end = now();
  const rows = Array.from({ length: monthOf(end) + 1 }, () => [] as number[]);
  const kind = releases.map(({ maker }) => companyOf(maker));
  releases.forEach(({ day }, i) => rows[monthOf(day)]?.push(i));
  // Its companies side by side, each around the middle in turn.
  for (const row of rows)
    row.sort((a, b) => kind[a] - kind[b] || releases[a].day - releases[b].day);
  const most = Math.max(...rows.map((row) => row.length));
  const head = wide ? 34 : 30;
  const step = (plot.h - head) / rows.length;
  const p = Math.min(step / ROW, (plot.w - (wide ? 160 : 76)) / most, 20);
  const middle = plot.x + plot.w / 2;
  const spots: { x: number; y: number; when: number }[] = [];
  sheet.turn = 0.03;
  rows.forEach((row, month) =>
    row.forEach((i, col) => {
      const spot = {
        x: middle + (col - (row.length - 1) / 2) * p,
        y: plot.y + head + (month + 0.5) * step,
        when:
          0.02 +
          ((month + (col + 0.5) / (row.length + 1)) / rows.length) * 0.92,
      };
      spots[i] = spot;
      sheet.put(i, {
        x: spot.x,
        y: spot.y,
        r: Math.min(p, step * 1.1) * 0.46,
        on: INKS[kind[i]],
        off: FAINT,
        hollow: true,
        when: spot.when,
        lag: month / rows.length,
      });
      sheet.born.set(i, { x: middle, y: plot.y + 6, r: 2 });
    }),
  );
  const source = { x: middle, y: plot.y + 6 };
  return {
    sheet,
    draw(pen, v, c) {
      const { g } = pen;
      // One thread for each release, from ChatGPT to its own month.
      COMPANIES.forEach(({ ink }, company) => {
        g.globalAlpha =
          pen.seen * (company === ELSE ? 0.34 : 0.4) * span(v, 0.6, 1);
        g.strokeStyle = ink;
        g.lineWidth = 0.8;
        g.beginPath();
        spots.forEach((spot, i) => {
          if (kind[i] !== company) return;
          const s = ease(span(c, spot.when - 0.1, spot.when + 0.02));
          if (s <= 0) return;
          const bend = (spot.y - source.y) * 0.55;
          // A cubic cut off where the thread has come to.
          const [a, b, q, d] = [
            [source.x, source.y],
            [source.x, source.y + bend],
            [spot.x, spot.y - bend],
            [spot.x, spot.y],
          ];
          const mix = (m: number[], n: number[]) => [
            lerp(m[0], n[0], s),
            lerp(m[1], n[1], s),
          ];
          const [ab, bq, qd] = [mix(a, b), mix(b, q), mix(q, d)];
          const [abq, bqd] = [mix(ab, bq), mix(bq, qd)];
          const tip = mix(abq, bqd);
          g.moveTo(a[0], a[1]);
          g.bezierCurveTo(ab[0], ab[1], abq[0], abq[1], tip[0], tip[1]);
        });
        g.stroke();
      });
      pen.say("ChatGPT", source.x, source.y - 7, {
        ...{ size: 13, weight: 600, align: "center", ink: STRONG },
        ...{ alpha: span(v, 0.4, 0.8), plate: true },
      });
      const month = (c - 0.02) / 0.92;
      for (const year of years()) {
        const first = (year - 2022) * 12 - 10;
        const y = plot.y + head + (first + 0.5) * step;
        const alpha = span(month * rows.length, first - 1, first + 1);
        const n = releases.filter(({ date }) =>
          date.startsWith(String(year)),
        ).length;
        const done = span(month * rows.length, first, first + 12);
        pen.say(String(year), plot.x, y + 5, {
          ...{ size: wide ? 15 : 13, weight: 540, ink: STRONG, alpha },
        });
        pen.say(num(Math.round(n * done)), plot.x + plot.w, y + 9, {
          ...{
            size: wide ? 32 : 25,
            serif: true,
            align: "right",
            ink: STRONG,
            alpha,
          },
        });
      }
    },
    tell(i) {
      const release = releases[i];
      return release
        ? {
            title: release.name,
            maker: release.maker,
            lines: [
              release.date.length > 7
                ? dayWords(release.day)
                : monthWords(release.day),
            ],
            url: release.source || undefined,
          }
        : null;
    },
    date: (c) => {
      const month = Math.floor(((c - 0.02) / 0.92) * rows.length);
      const day =
        Date.UTC(2022, 11 + clamp(month, 0, rows.length - 1), 0) / 86_400_000;
      return monthWords(Math.min(day, end));
    },
  };
}

export interface Choice {
  exam: number;
  /** The check of the job says no the first time. */
  refused: boolean;
  releases: readonly Release[];
}
export function buildScene(id: SceneId, room: Room, choice: Choice): Scene {
  switch (id) {
    case "hero":
      return hero(room);
    case "wall":
      return wall(room);
    case "one":
      return one(room);
    case "blocks":
      return blocks(room);
    case "who":
      return who(room);
    case "every":
      return chart(room, choice.exam, false);
    case "open":
      return chart(room, choice.exam, true);
    case "ten":
      return ten(room, choice.exam);
    case "holders-1":
    case "holders-2":
    case "holders-3":
      return holding(room, THIS_YEAR - 3 + Number(id.slice(-1)));
    case "full":
      return fullMarks(room);
    case "time":
      return time(room);
    case "since":
      return since(room, choice.releases);
    default:
      return proofScene(id, room, choice);
  }
}
