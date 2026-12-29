/*
 * The six pictures of the Leaderboard, all made of the same cells. Each says
 * where every cell stands (a Sheet of the Pulse film), which names stand
 * beside them (labels, real text that moves along), what is ruled under and
 * over them, and what a cell is when it is touched.
 */
import { heat } from "../lib/crystal";
import { PARTS } from "../lib/inks";
import { AXIS, CREAM, MUTED, RULE, STRONG, TEXT } from "../pulse/pen";
import type { Pen } from "../pulse/pen";
import { MARKS, Sheet, clamp, rgbOf, span } from "../pulse/sheet";
import type { Rgb } from "../pulse/sheet";
import {
  battle,
  deals,
  dollars,
  fighters,
  fought,
  nameOf,
  percent,
  race,
  shareOf,
  standings,
  tests,
} from "./facts";
import type { Asked, PictureId, SpaceModel } from "./facts";

export interface Label {
  /** The same name in two pictures is one label: it moves. */
  id: string;
  x: number;
  y: number;
  text: string;
  /** A second, quieter part. */
  sub?: string;
  maker?: string;
  align?: "left" | "center" | "right";
  /** Its room; longer words end in an ellipsis. */
  wide?: number;
  look?: "name" | "stack" | "quiet" | "icon" | "corner" | "figure";
  dim?: boolean;
}
export interface Told {
  title: string;
  maker: string;
  lines: string[];
  /** The models it is about: their pages and their duel are one press away. */
  models: SpaceModel[];
}
export interface Picture {
  h: number;
  sheet: Sheet;
  labels: Label[];
  /** Ruled under the cells, and written over them. */
  under?: (pen: Pen, v: number, c: number, held: number | null) => void;
  over?: (pen: Pen, v: number, c: number, held: number | null) => void;
  tell: (mark: number) => Told | null;
  key: { text: string; ramp?: [string, string]; inks?: boolean };
}
export interface Ask extends Asked {
  /** The picture's width, and whether it has room for larger letters. */
  w: number;
  wide: boolean;
  /** Only this company stands out; "" is all of them. */
  maker: string;
}

/** Three companies have a colour of their own on every page. */
export const HOMES: Record<string, string> = {
  Anthropic: PARTS[0],
  OpenAI: PARTS[1],
  Google: PARTS[4],
};
export const ELSE = "#8d8177";
export const inkOf = (maker: string) => HOMES[maker] ?? ELSE;
const EMPTY: Rgb = [58, 49, 42];
const ALLOY: Rgb = [104, 90, 79];
const DIM = 0.16;
/** More models than this do not stand in one picture; the table has them all. */
const ROWS = 30;
/** The width of a hexagon to its height. */
const TALL = 2 / Math.sqrt(3);

/** Every model of the field owns the same cells in every picture. */
const slots = (field: readonly SpaceModel[]) => {
  const each = Math.floor(MARKS / Math.max(1, field.length));
  const place = new Map(field.map((model, i) => [model, i * each]));
  return {
    each,
    of: (model: SpaceModel, k: number) => place.get(model)! + (k % each),
  };
};
const namesWide = ({ w, wide }: Ask) =>
  wide ? 216 : Math.round(clamp(w * 0.42, 136, 172));
const rowName = (
  model: SpaceModel,
  y: number,
  ask: Ask,
  { x = 0, sub = "" } = {},
): Label => ({
  id: `m${model.index}`,
  ...{ x, y, sub, text: nameOf(model), maker: model.maker, look: "name" },
  wide: namesWide(ask) - x - 8,
  dim: Boolean(ask.maker) && ask.maker !== model.maker,
});
const seen = (ask: Ask, maker: string) =>
  ask.maker && ask.maker !== maker ? DIM : 1;

/* ---- Rank: how sure is the order ---------------------------------------- */
function rank(ask: Ask): Picture {
  const { field, test, w, wide } = ask;
  const table = standings(test, field).slice(0, ROWS);
  const { of } = slots(field);
  const sheet = new Sheet();
  sheet.turn = 0.16;
  const labels: Label[] = [];
  const told = new Map<number, (typeof table)[number]>();
  const [x0, x1] = [namesWide(ask) + 10, w - (wide ? 104 : 58)];
  const n = table.length;
  const step = (x1 - x0) / Math.max(1, n - 1);
  const [row, top] = [wide ? 32 : 31, 34];
  const at = (place: number) => x0 + (place - 1) * step;
  const y = (i: number) => top + row * (i + 0.5);
  table.forEach((standing, i) => {
    const { model, place, best, worst, score, give } = standing;
    const on = rgbOf(inkOf(model.maker));
    const alpha = seen(ask, model.maker);
    let k = 1;
    for (let p = best; p <= Math.min(worst, n); p += 1) {
      if (p === place) continue;
      told.set(of(model, k), standing);
      sheet.put(of(model, k), {
        ...{ x: at(p), y: y(i), r: Math.min(step * 0.47, wide ? 8 : 6.4) },
        on: on.map((v) => Math.round(v * 0.62)) as unknown as Rgb,
        ...{ off: EMPTY, hollow: true, alpha },
        when: 0.12 + (Math.abs(p - place) / Math.max(6, n)) * 0.6,
        lag: i / n,
      });
      k += 1;
    }
    told.set(of(model, 0), standing);
    sheet.put(of(model, 0), {
      ...{ x: at(place), y: y(i), r: wide ? 12 : 10, on, alpha, lag: i / n },
    });
    labels.push(rowName(model, y(i), ask), {
      id: `s${model.index}`,
      ...{ x: w, y: y(i), align: "right", look: "figure" },
      text: percent(score),
      sub: wide && give !== null ? `± ${give.toFixed(1)}` : undefined,
      dim: alpha < 1,
    });
  });
  const ticks = [1, 5, 10, 15, 20, 25, 30].filter((tick) => tick <= n);
  return {
    ...{ h: top + row * n + 8, sheet, labels },
    under(pen, v) {
      for (const tick of ticks) {
        pen.line(
          [
            [at(tick), top - 6],
            [at(tick), top + row * n],
          ],
          RULE,
          { alpha: v },
        );
        pen.say(tick === 1 ? "1st" : String(tick), at(tick), 16, {
          ...{ align: "center", alpha: v, size: 13, ink: MUTED },
        });
      }
    },
    tell(mark) {
      const it = told.get(mark);
      if (!it) return null;
      const { model, score, give, place, best, worst } = it;
      return {
        ...{ title: nameOf(model), maker: model.maker, models: [model] },
        lines: [
          `${percent(score)}${give === null ? ", no margin published" : `, give or take ${give.toFixed(1)}`}`,
          best === worst
            ? `Place ${place}, for certain`
            : `Place ${place}. It could be ${best} to ${worst}`,
        ],
      };
    },
    key: {
      text: "Large cell: the place by score. Small cells: every place its margin of error leaves open.",
      inks: true,
    },
  };
}

/* ---- Exams: everyone in everything -------------------------------------- */
function exams(ask: Ask): Picture {
  const { field, w, wide } = ask;
  const order = fighters(field).slice(0, ROWS);
  const { of } = slots(field);
  const sheet = new Sheet();
  sheet.turn = 0.2;
  const names = namesWide(ask);
  const col = Math.min(wide ? 52 : 40, (w - names) / tests.length);
  const r = Math.min(col * 0.48, wide ? 16 : 13);
  // Three digits fill a small cell; in a smaller one the colour says it.
  const size = col < 17 ? 0 : clamp(col * 0.56, 10.5, 12);
  const [row, top] = [r * 2 * TALL + 3, wide ? 104 : 108];
  const at = (c: number) => names + (c + 0.5) * col;
  const y = (i: number) => top + row * (i + 0.5);
  const told = new Map<
    number,
    { model: SpaceModel; exam: number; place: number; of: number }
  >();
  const texts: {
    x: number;
    y: number;
    text: string;
    ink: string;
    a: number;
  }[] = [];
  const tables = tests.map(({ id }) => {
    const table = standings(id, field);
    return new Map(table.map((one) => [one.model, one]));
  });
  /** The lowest and the highest score of each exam: its own scale. */
  const ends = tables.map((table) => {
    const all = [...table.values()].map(({ score }) => score);
    return [Math.min(...all), Math.max(...all)];
  });
  order.forEach(({ model }, i) =>
    tests.forEach((_, c) => {
      const standing = tables[c].get(model);
      const alpha = seen(ask, model.maker);
      const [low, high] = ends[c];
      const share = standing
        ? (standing.score - low) / Math.max(1e-9, high - low)
        : 0;
      const mark = of(model, c);
      sheet.put(mark, {
        ...{ x: at(c), y: y(i), r, alpha, lag: (i + c) / (order.length + 10) },
        on: standing ? (heat(share).map(Math.round) as unknown as Rgb) : EMPTY,
        ...{ off: EMPTY, hollow: true },
        when: standing ? 0.05 + (c / 10) * 0.55 + (i / order.length) * 0.2 : 9,
      });
      if (!standing) return;
      told.set(mark, {
        ...{ model, exam: c, place: standing.place, of: tables[c].size },
      });
      texts.push({
        ...{ x: at(c), y: y(i) + 4.3, a: alpha },
        text: String(Math.round(standing.score)),
        ink: share < 0.32 ? "#fff3e8" : "#1c0900",
      });
    }),
  );
  return {
    ...{ h: Math.ceil(top + row * order.length + 8), sheet },
    labels: order.map(({ model }, i) => rowName(model, y(i), ask)),
    under(pen, v) {
      const { g } = pen;
      tests.forEach(({ label }, c) => {
        g.save();
        g.translate(at(c), top - 8);
        g.rotate(wide ? -Math.PI / 3.6 : -Math.PI / 2);
        pen.say(label, 0, wide ? 0 : 4.5, {
          ...{ size: 13, weight: 520, ink: TEXT, alpha: v },
        });
        g.restore();
      });
    },
    over(pen, v, c) {
      if (!size) return;
      for (const { x, y: at, text, ink, a } of texts)
        pen.say(text, x, at, {
          ...{ size, weight: 640, align: "center", ink },
          alpha: a * span(v, 0.7, 1) * span(c, 0.5, 0.95),
        });
    },
    tell(mark) {
      const it = told.get(mark);
      if (!it) return null;
      return {
        ...{ title: nameOf(it.model), maker: it.model.maker },
        lines: [
          `${tests[it.exam].label}: ${percent(it.model.scores[tests[it.exam].id]![0])}`,
          `Place ${it.place} of ${it.of}`,
        ],
        models: [it.model],
      };
    },
    key: {
      text: `${size ? "The number is the score in percent. " : ""}Each exam has its own scale.`,
      ramp: ["Lowest", "Highest"],
    },
  };
}

/* ---- Battles: one against one ------------------------------------------- */
function battles(ask: Ask): Picture {
  const { field, w, wide } = ask;
  const order = fighters(field).slice(0, wide ? 22 : 10);
  const { of } = slots(field);
  const sheet = new Sheet();
  sheet.turn = 0.2;
  const names = namesWide(ask) + 26;
  const n = order.length;
  const col = Math.min(38, (w - names) / n);
  const r = col * 0.48;
  const [row, top] = [Math.max(col * TALL, 26), 34];
  const at = (c: number) => names + (c + 0.5) * col;
  const y = (i: number) => top + row * (i + 0.5);
  const told = new Map<number, [SpaceModel, SpaceModel]>();
  order.forEach(({ model }, i) =>
    order.forEach(({ model: other }, c) => {
      if (c === i) return;
      const share = shareOf(battle(model, other));
      const mark = of(model, c);
      const alpha = Math.max(seen(ask, model.maker), seen(ask, other.maker));
      sheet.put(mark, {
        ...{ x: at(c), y: y(i), r, alpha, lag: (i + c) / (2 * n) },
        on: (share === null
          ? EMPTY
          : heat(share).map((v) =>
              Math.round(v * (0.3 + 0.7 * share)),
            )) as unknown as Rgb,
        ...{ off: EMPTY, hollow: true },
        when: share === null ? 9 : 0.05 + ((i + c) / (2 * n)) * 0.7,
      });
      if (share !== null) told.set(mark, [model, other]);
    }),
  );
  return {
    ...{ h: Math.ceil(top + row * n + 8), sheet },
    labels: order.map(({ model }, i) => ({
      ...rowName(model, y(i), ask, { x: 22 }),
      wide: names - 26,
    })),
    under(pen, v) {
      order.forEach((_, i) => {
        const words = { size: 13, ink: MUTED, alpha: v } as const;
        pen.say(String(i + 1), 14, y(i) + 4.5, { ...words, align: "right" });
        pen.say(String(i + 1), at(i), 20, { ...words, align: "center" });
      });
      // Nobody meets themselves: the diagonal is a cut through the picture.
      pen.line(
        [
          [at(0), y(0)],
          [at(n - 1), y(n - 1)],
        ],
        RULE,
        { alpha: v, width: 2 },
      );
    },
    tell(mark) {
      const pair = told.get(mark);
      if (!pair) return null;
      const met = battle(...pair);
      const tied = met.tied ? `, ${met.tied} tied` : "";
      return {
        ...{ title: nameOf(pair[0]), maker: pair[0].maker, models: pair },
        lines: [
          `Against ${nameOf(pair[1])}`,
          `Wins ${met.won} of ${fought(met)} exams${tied}`,
        ],
      };
    },
    key: {
      text: "The row against the column: the share of exams it wins.",
      ramp: ["Loses all", "Wins all"],
    },
  };
}

/* ---- Race: who led when -------------------------------------------------- */
const LANES = 8;
function racing(ask: Ask): Picture {
  const { test, w, wide } = ask;
  const legs = race(test);
  const sheet = new Sheet();
  sheet.turn = 0.05;
  const [x0, x1] = [wide ? 48 : 34, w - (wide ? 210 : 132)];
  const step = (x1 - x0) / Math.max(1, legs.length - 1);
  const [row, top] = [wide ? 58 : 46, 12];
  const x = (leg: number) => (legs.length > 1 ? x0 + leg * step : x1);
  const y = (lane: number) => top + row * (lane + 0.5);
  const small = Math.min(step * 0.4, wide ? 13 : 9);
  const told = new Map<number, [leg: number, lane: number]>();
  const paths = new Map<string, [leg: number, lane: number][]>();
  legs.forEach(({ order }, leg) => {
    for (let lane = 0; lane < LANES; lane += 1) {
      const run = order[lane];
      const mark = leg * LANES + lane;
      const last = leg === legs.length - 1;
      sheet.put(mark, {
        ...{ x: x(leg), y: y(lane), lag: leg / legs.length },
        r: last ? (wide ? 15 : 12) : small,
        on: rgbOf(inkOf(run?.maker ?? "")),
        ...{ off: EMPTY, hollow: true },
        alpha: run ? seen(ask, run.maker) : 0.5,
        when: run ? (leg / legs.length) * 0.92 : 9,
      });
      if (!run) continue;
      told.set(mark, [leg, lane]);
      paths.set(run.maker, [...(paths.get(run.maker) ?? []), [leg, lane]]);
    }
  });
  const now = legs.at(-1)!;
  // A year by its first quarter; the first one gives way where it is tight.
  const years = legs.flatMap(({ label }, leg) =>
    label.startsWith("Q1") ||
    (leg === 0 && legs.findIndex((l) => l.label.startsWith("Q1")) * step > 34)
      ? [[leg, `${step * 4 < 40 ? "’" : "20"}${label.slice(5)}`] as const]
      : [],
  );
  return {
    ...{ h: top + row * LANES + 30, sheet },
    labels: now.order.slice(0, LANES).map(
      ({ maker, score }, lane): Label => ({
        id: `c${maker}`,
        ...{ x: x1 + (wide ? 26 : 20), y: y(lane), maker, text: maker },
        ...{ sub: percent(score), look: wide ? "name" : "stack" },
        wide: wide ? 184 : 112,
        dim: Boolean(ask.maker) && ask.maker !== maker,
      }),
    ),
    under(pen, v, c) {
      const until = c * legs.length - 0.5;
      for (let lane = 0; lane < LANES; lane += 1)
        pen.say(String(lane + 1), 8, y(lane) + 4.5, {
          ...{ size: 13, ink: MUTED, alpha: v },
        });
      for (const [leg, year] of years)
        pen.say(year, x(leg), top + row * LANES + 20, {
          ...{ size: 13, ink: MUTED, alpha: v },
          align: leg ? "center" : "left",
        });
      const ranks = [...paths].sort(
        ([a], [b]) => Number(a in HOMES) - Number(b in HOMES),
      );
      for (const [maker, stops] of ranks) {
        const own = maker in HOMES;
        const dim = ask.maker && ask.maker !== maker;
        stops.forEach(([leg, lane], i) => {
          const next = stops[i + 1];
          if (!next || next[0] !== leg + 1) return;
          const share = clamp(until - leg);
          if (share <= 0) return;
          const [ax, ay, bx, by] = [x(leg), y(lane), x(leg + 1), y(next[1])];
          // Level out of one cell, level into the next.
          const bend = Array.from({ length: 13 }, (_, k) => {
            const t = k / 12;
            const s = t * t * (3 - 2 * t);
            return [ax + (bx - ax) * t, ay + (by - ay) * s] as const;
          });
          pen.line(bend, inkOf(maker), {
            ...{ share, width: own ? (wide ? 7 : 5) : 2.5 },
            alpha: v * (dim ? DIM : own ? 0.85 : 0.5),
          });
        });
      }
    },
    tell(mark) {
      const place = told.get(mark);
      if (!place) return null;
      const [leg, lane] = place;
      const { maker, model, score } = legs[leg].order[lane];
      return {
        ...{ title: maker, maker, models: [model] },
        lines: [
          `Place ${lane + 1}, ${leg === legs.length - 1 ? "now" : `end of ${legs[leg].label}`}`,
          `${nameOf(model)}: ${percent(score)}`,
        ],
      };
    },
    key: { text: "Best model so far, quarter by quarter.", inks: true },
  };
}

/* ---- Value: score for the money ------------------------------------------ */
function value(ask: Ask): Picture {
  const { field, test, w, wide } = ask;
  const all = deals(test, field);
  const { of } = slots(field);
  const sheet = new Sheet();
  const [x0, x1, top, h] = [46, w - 26, 26, wide ? 620 : 470];
  const base = h - 48;
  const prices = all.map(({ price }) => price);
  const [cheap, dear] = [Math.min(...prices) / 1.35, Math.max(...prices) * 1.3];
  const floor =
    Math.floor((Math.min(...all.map(({ score }) => score)) - 3) / 10) * 10;
  const low = Math.max(0, floor);
  const at = (price: number) =>
    x0 + (Math.log(price / cheap) / Math.log(dear / cheap)) * (x1 - x0);
  const y = (score: number) =>
    base - ((score - low) / (102 - low)) * (base - top);
  const r = wide ? 17 : w < 340 ? 11 : 13;
  // Two in one place stand side by side, one cell apart at most: further away
  // it would say another price.
  const spots: { x: number; y: number }[] = [];
  for (const { price, score } of all) {
    const own = { x: at(price), y: y(score) };
    const free = [0, 1, -1]
      .map((shift) => ({ ...own, x: own.x + shift * (r * 2 + 1) }))
      .find(
        ({ x, y }) =>
          x + r <= w &&
          spots.every((o) => Math.hypot(o.x - x, o.y - y) > r * 2),
      );
    spots.push(free ?? own);
  }
  const labels: Label[] = [];
  const boxes = spots.map((s) => [s.x - r, s.y - r, s.x + r, s.y + r]);
  all.forEach(({ model, beatenBy }, i) => {
    const { x, y: spotY } = spots[i];
    const alpha = seen(ask, model.maker) * (beatenBy ? 0.55 : 1);
    sheet.put(of(model, 0), {
      ...{ x, y: spotY, r, alpha, lag: i / all.length },
      on: rgbOf(inkOf(model.maker)),
    });
    labels.push({
      ...{ id: `i${model.index}`, x, y: spotY, text: "", maker: model.maker },
      ...{ look: "icon", align: "center", dim: alpha < 0.5 },
    });
  });
  // The best buys have their names beside them, where there is room.
  [...all.keys()]
    .sort((a, b) => Number(!!all[a].beatenBy) - Number(!!all[b].beatenBy))
    .forEach((i) => {
      const { model } = all[i];
      const spot = spots[i];
      const long = nameOf(model).length * 7.3 + 6;
      // Near an edge it moves aside, as far as its own cell reaches.
      const mid = clamp(spot.x, x0 - 8 + long / 2, w - long / 2);
      const places = [
        [mid - long / 2, spot.y - r - 22, "center", mid, -r - 13],
        [mid - long / 2, spot.y + r + 4, "center", mid, r + 13],
        [spot.x - r - 6 - long, spot.y - 9, "right", spot.x - r - 6, 0],
        [spot.x + r + 6, spot.y - 9, "left", spot.x + r + 6, 0],
      ] as const;
      for (const [bx, by, align, lx, dy] of places) {
        const box = [bx, by, bx + long, by + 18];
        const free =
          box[0] >= x0 - 8 &&
          box[2] <= w &&
          box[1] >= 0 &&
          box[3] <= base &&
          boxes.every(
            (o) =>
              o[2] < box[0] || o[0] > box[2] || o[3] < box[1] || o[1] > box[3],
          );
        if (!free) continue;
        boxes.push(box);
        labels.push({
          ...{ id: `m${model.index}`, x: lx, y: spot.y + dy, align },
          ...{ text: nameOf(model), look: "quiet" },
          dim: seen(ask, model.maker) < 1,
        });
        return;
      }
    });
  const buys = all.filter(({ beatenBy }) => !beatenBy);
  const stair: [number, number][] = [];
  buys.forEach(({ price, score }) => {
    if (stair.length) stair.push([at(price), stair.at(-1)![1]]);
    else stair.push([at(price), base]);
    stair.push([at(price), y(score)]);
  });
  if (stair.length) stair.push([x1 + 8, stair.at(-1)![1]]);
  const byMark = new Map(all.map((deal, i) => [of(deal.model, 0), i]));
  const ticks = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].filter(
    (tick) => tick >= cheap && tick <= dear,
  );
  return {
    ...{ h, sheet, labels },
    under(pen, v, c, held) {
      for (let score = low; score <= 100; score += low >= 70 ? 5 : 10) {
        pen.line(
          [
            [x0, y(score)],
            [x1 + 8, y(score)],
          ],
          score === low ? AXIS : RULE,
          { alpha: v },
        );
        pen.say(`${score}%`, x0 - 8, y(score) + 4.5, {
          ...{ size: 13, align: "right", alpha: v },
        });
      }
      for (const tick of ticks) {
        pen.line(
          [
            [at(tick), base],
            [at(tick), base + 5],
          ],
          AXIS,
          { alpha: v },
        );
        pen.say(dollars(tick), at(tick), base + 22, {
          ...{ size: 13, align: "center", alpha: v },
        });
      }
      pen.say("Dollars for a million tokens written", x1 + 8, base + 42, {
        ...{ size: 13, align: "right", alpha: v },
      });
      pen.line(stair, CREAM, { width: 2, share: span(c, 0, 0.8), alpha: v });
      const i = held === null ? undefined : byMark.get(held);
      const by = i === undefined ? null : all[i].beatenBy;
      if (i !== undefined && by) {
        const to = spots[byMark.get(of(by, 0))!];
        pen.line(
          [
            [spots[i].x, spots[i].y],
            [to.x, to.y],
          ],
          STRONG,
          { width: 2, dash: [5, 5] },
        );
      }
    },
    tell(mark) {
      const i = byMark.get(mark);
      if (i === undefined) return null;
      const { model, score, price, beatenBy } = all[i];
      return {
        ...{ title: nameOf(model), maker: model.maker },
        lines: [
          `${percent(score)} for ${dollars(price)}`,
          beatenBy
            ? `Beaten by ${nameOf(beatenBy)}: ${percent(beatenBy.scores[test]![0])} for ${dollars(beatenBy.price![0])}`
            : "Nothing cheaper does as well",
        ],
        models: beatenBy ? [model, beatenBy] : [model],
      };
    },
    key: {
      text: "Up and to the left is better. Two in one place stand side by side.",
      inks: true,
    },
  };
}

/* ---- Duel: two models in one shape --------------------------------------- */
function duel(ask: Ask): Picture {
  const { pair, w, wide } = ask;
  const [a, b] = pair;
  const sat = tests.filter(({ id }) => a.scores[id] && b.scores[id]);
  const n = sat.length;
  const sheet = new Sheet();
  sheet.turn = 0.25;
  const far = Math.min(wide ? 236 : 150, w / 2 - (wide ? 110 : 68));
  const [mid, middle] = [w / 2, far + 46];
  const h = far * 2 + 92;
  const angle = (i: number) => (i / Math.max(n, 3)) * Math.PI * 2;
  const point = (i: number, share: number) =>
    [
      mid + Math.sin(angle(i)) * far * share,
      middle - Math.cos(angle(i)) * far * share,
    ] as const;
  const inkA = inkOf(a.maker);
  const inkB = inkOf(b.maker) === inkA ? "#f3e6da" : inkOf(b.maker);
  const shares = [a, b].map((model) =>
    sat.map(({ id }) => model.scores[id]![0] / 100),
  );
  /** How far a shape reaches in a direction, as a part of the whole. */
  const reach = (values: number[], turn: number) => {
    const wedge = (Math.PI * 2) / n;
    const i = Math.floor(turn / wedge) % n;
    const [p, q] = [values[i], values[(i + 1) % n]];
    const s = turn - i * wedge;
    const under = p * Math.sin(s) + q * Math.sin(wedge - s);
    return under > 1e-6 ? (p * q * Math.sin(wedge)) / under : 0;
  };
  const corner = new Map<number, number>();
  if (n >= 3) {
    const size = wide ? 13.4 : 10.6;
    const whole = sat.map(() => 1);
    let mark = 0;
    const rows = Math.ceil(far / (size * 0.866));
    for (let j = -rows; j <= rows; j += 1)
      for (let k = -rows - 1; k <= rows + 1; k += 1) {
        const dx = (k + (j & 1 ? 0.5 : 0)) * size;
        const dy = j * size * 0.866;
        const from = Math.hypot(dx, dy) / far;
        const turn = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
        if (from > reach(whole, turn) || mark >= MARKS) continue;
        const [inA, inB] = shares.map((values) => from <= reach(values, turn));
        sheet.put(mark, {
          ...{ x: mid + dx, y: middle + dy, r: size * 0.47, lag: from },
          on: inA && inB ? ALLOY : inA ? rgbOf(inkA) : rgbOf(inkB),
          ...{ off: EMPTY, hollow: true },
          when: inA || inB ? 0.05 + from * 0.6 : 9,
          alpha: inA || inB ? 1 : 0.6,
        });
        corner.set(mark, Math.round(turn / ((Math.PI * 2) / n)) % n);
        mark += 1;
      }
  }
  return {
    ...{ h, sheet },
    labels:
      n < 3
        ? []
        : sat.map(({ id, label }, i): Label => {
            const [x, y] = point(i, 1);
            const side = Math.sin(angle(i));
            const down = -Math.cos(angle(i));
            return {
              id: `e${id}`,
              x: x + side * 10,
              y: y + down * 24,
              ...{ text: label, look: "corner", wide: wide ? 150 : 74 },
              sub: `${Math.round(a.scores[id]![0])} : ${Math.round(b.scores[id]![0])}`,
              align: side > 0.2 ? "left" : side < -0.2 ? "right" : "center",
            };
          }),
    over(pen, v, c) {
      if (n < 3) return;
      for (const part of [0.5, 1])
        pen.line(
          Array.from({ length: n + 1 }, (_, i) => point(i % n, part)),
          AXIS,
          { alpha: v * 0.7 },
        );
      [inkA, inkB].forEach((ink, i) =>
        pen.line(
          Array.from({ length: n + 1 }, (_, k) =>
            point(k % n, shares[i][k % n]),
          ),
          ink,
          { width: 3, share: span(c, 0.1 + i * 0.2, 0.8 + i * 0.2), alpha: v },
        ),
      );
    },
    tell(mark) {
      const i = corner.get(mark);
      if (i === undefined) return null;
      const { id, label } = sat[i];
      const [x, y] = [a.scores[id]![0], b.scores[id]![0]];
      const ahead = x === y ? null : x > y ? a : b;
      return {
        ...{ title: label, maker: ahead?.maker ?? "", models: [a, b] },
        lines: [`${nameOf(a)}: ${percent(x)}`, `${nameOf(b)}: ${percent(y)}`],
      };
    },
    key: { text: "Grey: both of them reach this far." },
  };
}

const DRAW: Record<PictureId, (ask: Ask) => Picture> = {
  ...{ rank, exams, battles, race: racing, value, duel },
};
export const pictureOf = (id: PictureId, ask: Ask) => DRAW[id](ask);
/** The two colours of a duel. */
export const duelInks = ([a, b]: Asked["pair"]) => [
  inkOf(a.maker),
  inkOf(b.maker) === inkOf(a.maker) ? "#f3e6da" : inkOf(b.maker),
];
