/*
 * The five charts between the two rooms (Tale.tsx). Each answers one question
 * at first sight: two colours, one for each camp, few names, large numbers.
 * All are made of the same cells, which fly from one chart into the next.
 */
import { comb } from "./comb";
import {
  LAST,
  behind,
  campInk,
  campOf,
  campWord,
  cheaper,
  dayOf,
  dayWords,
  dollars,
  monthsBetween,
  recordsOf,
  shortName,
  testById,
  tests,
} from "./data";
import type { Camp, SpaceModel, TestId } from "./data";
import { minds, winners } from "./acts";
import type { Among, ChartId, Level } from "./acts";
import { CREAM, MUTED, RULE, TEXT } from "../pulse/pen";
import { MARKS, Sheet, clamp, rgbOf, span } from "../pulse/sheet";
import type { Mark, Rgb } from "../pulse/sheet";
import type { Label, Picture, Told } from "../pulse/CellStage";

export interface Ask {
  /** The room for the picture, and whether it takes larger letters. */
  w: number;
  h: number;
  wide: boolean;
  /** What the reader has chosen. */
  test: TestId;
  level: Level;
  among: Among;
}
export interface ModelTold extends Told {
  model: SpaceModel;
}
type Chart = Picture<ModelTold>;

const INK: Record<Camp, Rgb> = {
  closed: rgbOf(campInk.closed),
  open: rgbOf(campInk.open),
};
/** The same colour at rest, for what only fills. */
const DEEP: Record<Camp, Rgb> = { closed: [128, 54, 14], open: [16, 86, 108] };
const EMPTY: Rgb = [52, 44, 38];
/** A cell's height to its width. */
const TALL = 2 / Math.sqrt(3);
const ROW = Math.sqrt(3);
/** A name without the sizes some makers put behind it: "Qwen3.5". */
const brief = ({ name }: SpaceModel) =>
  shortName(name).replace(/[- ]\d+B\b.*$/, "");
/** A cell that is only partly there is smaller. */
const partly = (r: number, part: number) =>
  part > 0.94 ? r : r * Math.max(0.4, Math.sqrt(part));
const whole = (n: number) => `${Math.round(n)}%`;
const months = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
const about = (model: SpaceModel, ...lines: string[]): ModelTold => ({
  ...{ title: model.name, maker: model.maker, model },
  lines: [...lines, `${campWord[campOf(model)]}, ${dayWords(model.day, true)}`],
});
/** Marks in the order they are asked for, and what each one says. */
function sheetOf(turn = 0.1) {
  const sheet = new Sheet();
  sheet.turn = turn;
  const said = new Map<number, ModelTold>();
  let next = 0;
  return {
    ...{ sheet, tell: (mark: number) => said.get(mark) ?? null },
    put(mark: Mark, told?: ModelTold) {
      if (next >= MARKS) return;
      sheet.put(next, mark);
      if (told) said.set(next, told);
      next += 1;
    },
  };
}
const icon = (id: string, x: number, y: number, maker: string): Label => ({
  ...{ id, x, y, text: "", maker, align: "center", look: "icon" },
});

/* ---- The race: how far each camp has got --------------------------------- */
function race({ w, h, wide, test }: Ask): Chart {
  const { sheet, put, tell } = sheetOf(0.05);
  const steps = {
    closed: recordsOf(test, "closed"),
    open: recordsOf(test, "open"),
  };
  const score = (model: SpaceModel) => model.scores[test]![0];
  const first = Math.min(steps.closed[0].day, steps.open[0].day);
  const ends = wide ? 190 : 124;
  const [x0, x1, y0, y1] = [wide ? 44 : 36, w - ends, h - 26, 52];
  const x = (day: number) =>
    x0 + ((day - first) / Math.max(1, LAST - first)) * (x1 - x0);
  const y = (value: number) => y0 + (value / 100) * (y1 - y0);
  const levelAt = (camp: Camp, at: number) => {
    let level = -1;
    for (const model of steps[camp])
      if (x(model.day) <= at) level = score(model);
    return level;
  };
  // What open models have reached is blue; what only closed ones have, orange.
  const r = wide ? 7.5 : 5.6;
  for (const cell of comb(y0 - y1, x1 - x0, r).map(({ u, v }) => ({
    // A row of cells lies along the ground.
    ...{ x: (x0 + x1) / 2 + v, y: (y0 + y1) / 2 + u },
  }))) {
    const value = ((y0 - cell.y) / (y0 - y1)) * 100;
    const [closed, open] = [levelAt("closed", cell.x), levelAt("open", cell.x)];
    if (value > Math.max(closed, open) - 0.6) continue;
    put({
      ...{ x: cell.x, y: cell.y, r: r * 0.94 },
      on: DEEP[value < open ? "open" : "closed"],
      ...{ off: EMPTY, hollow: true },
      when: ((cell.x - x0) / (x1 - x0)) * 0.84,
      lag: (cell.x - x0) / (x1 - x0),
    });
  }
  // Where each camp stands today, in large; close ones step apart.
  const size = wide ? 46 : 32;
  const [block, digit] = [size * 0.74 + 50, size * 0.74];
  const at = (["closed", "open"] as const).map((camp) =>
    y(score(steps[camp].at(-1)!)),
  );
  const order = at[0] <= at[1] ? 1 : -1;
  const apart = Math.max(0, block - Math.abs(at[0] - at[1])) / 2;
  const down = Math.max(0, 40 - (Math.min(...at) - apart));
  const mids = at.map((y, i) => y + (i ? apart : -apart) * order + down);
  const labels: Label[] = [];
  /** A few on the way up: the first past each quarter, and not the last. */
  const named = (camp: Camp) => {
    const list = steps[camp];
    const out: SpaceModel[] = [];
    for (const level of [10, 50, 75]) {
      const model = list.find((one) => score(one) >= level);
      if (!model || model === list.at(-1) || out.includes(model)) continue;
      // Names need a line of their own, clear of the two large numbers.
      const own = y(score(model));
      if (
        [...out, ...(camp === "closed" ? [list.at(-1)!] : [])].some(
          (one) => Math.abs(y(score(one)) - own) < 36,
        ) ||
        (camp === "open" &&
          mids.some((mid) => Math.abs(mid + 4 - own) < block / 2 + 14))
      )
        continue;
      out.push(model);
    }
    return out;
  };
  for (const camp of ["closed", "open"] as const) {
    const list = steps[camp];
    const last = list.at(-1)!;
    const keep = new Set([...named(camp), last]);
    for (const model of list) {
      const large = keep.has(model);
      put(
        {
          ...{ x: x(model.day), y: y(score(model)), on: INK[camp] },
          r: large ? (wide ? 13 : 11) : wide ? 4.5 : 3.6,
          when: ((x(model.day) - x0) / (x1 - x0)) * 0.84,
          ...{ off: EMPTY, hollow: true, lag: 0.9 },
        },
        about(model, `${whole(score(model))} of ${testById.get(test)!.label}`),
      );
      if (!large) continue;
      labels.push(
        icon(`i${model.index}`, x(model.day), y(score(model)), model.maker),
      );
      if (model === last) continue;
      // Closed names stand left of their line, open ones right of the picture.
      const words = {
        ...{ id: `m${model.index}`, y: y(score(model)) },
        ...{ text: brief(model), sub: whole(score(model)) },
      };
      if (camp === "open") {
        labels.push({
          ...{ ...words, x: x1 + 18, look: "corner", wide: ends - 18 },
        });
        continue;
      }
      const long = (words.text.length + words.sub.length) * 7.6 + 12;
      if (x(model.day) - 18 - long >= x0 - 4)
        labels.push({
          ...{ ...words, x: x(model.day) - 18, y: words.y - 3 },
          ...{ align: "right", look: "quiet" },
        });
      // An early one has no room on its left: it is named above its cell,
      // as long as the line does not climb through there.
      else if (levelAt("closed", x0 + long) < score(model) + 9)
        labels.push({
          ...{ ...words, x: x0, y: words.y - 26, look: "quiet" },
        });
    }
  }
  (["closed", "open"] as const).forEach((camp, i) => {
    const mid = mids[i];
    const last = steps[camp].at(-1)!;
    labels.push(
      {
        id: `end-${camp}`,
        ...{ x: x1 + 18, y: mid - 18, text: whole(score(last)), look: "big" },
        ...{ cool: camp === "open", size },
      },
      {
        id: `name-${camp}`,
        ...{ x: x1 + 18, y: mid - 18 + digit / 2 + 22, look: "corner" },
        ...{ text: campWord[camp], sub: brief(last) },
        wide: ends - 18,
      },
    );
  });
  const { months: late, first: ahead } = behind(test);
  const line = (camp: Camp) => {
    const points: [number, number][] = [];
    for (const model of steps[camp]) {
      const [px, py] = [x(model.day), y(score(model))];
      if (points.length) points.push([px, points.at(-1)![1]]);
      points.push([px, py]);
    }
    points.push([x1, points.at(-1)![1]]);
    return points;
  };
  const lines = { closed: line("closed"), open: line("open") };
  /** From each named open model to its name beside the picture. */
  const leads = named("open").map((model): [number, number][] => [
    [x(model.day) + 14, y(score(model))],
    [x1 + 13, y(score(model))],
  ]);
  const starts = (camp: Camp) => (x(steps[camp][0].day) - x0) / (x1 - x0);
  const years: number[] = [];
  for (let year = 2024; year < 2040; year += 1) {
    const day = dayOf(`${year}-01-01`);
    if (day > first && day < LAST) years.push(day);
  }
  return {
    ...{ h, sheet, tell, labels, clock: [350, 2300] },
    under(pen, v) {
      for (const share of [0, 50, 100]) {
        pen.line(
          [
            [x0, y(share)],
            [x1, y(share)],
          ],
          RULE,
          { alpha: v },
        );
        pen.say(whole(share), x0 - 8, y(share) + 4, {
          ...{ align: "right", alpha: v, size: 12, ink: MUTED },
        });
      }
      for (const day of years)
        pen.say(dayWords(day).slice(-4), x(day), h - 6, {
          ...{ align: "center", alpha: v, size: 12, ink: MUTED },
        });
    },
    over(pen, _v, c) {
      for (const camp of ["closed", "open"] as const) {
        const from = starts(camp) * 0.84;
        pen.line(lines[camp], camp === "closed" ? "#ff9a55" : "#5fd0ee", {
          ...{ width: wide ? 3 : 2.4, share: span(c, from, 0.86) },
        });
      }
      for (const lead of leads)
        pen.line(lead, "#bfeaf7", {
          ...{ width: 1.2, dash: [2, 4], share: span(c, 0.8, 0.95) },
        });
      if (!late) return;
      // How long the open camp needed to get as far, said on the line itself.
      const [from, at] = [x(ahead.day), y(score(steps.open.at(-1)!))];
      const seen = span(c, 0.86, 1);
      pen.line(
        [
          [from, at],
          [x1, at],
        ],
        CREAM,
        { width: 1.6, dash: [4, 4], share: seen },
      );
    },
  };
}

/* ---- Behind: one cell for each month ------------------------------------- */
function late({ w, h, wide }: Ask): Chart {
  const { sheet, put, tell } = sheetOf(0.07);
  const rows = tests
    .map(({ id }) => behind(id))
    .sort((a, b) => a.months - b.months);
  const most = Math.max(...rows.map((row) => row.months));
  const [top, foot] = [10, 8];
  const high = Math.min(wide ? 56 : 46, (h - top - foot) / rows.length);
  const start = wide ? 170 : 122;
  const tail = wide ? 120 : 34;
  // The two companies stand at the ends of the bar, in cells of their own.
  const end = Math.min(high * 0.4, wide ? 18 : 14);
  const r = Math.min(
    ...[high * 0.36, wide ? 15 : 11],
    (w - start - tail - end * 4 - 6) / (most * 2),
  );
  const above = top + Math.max(0, (h - top - foot - high * rows.length) / 2);
  const labels: Label[] = [];
  const middle = [...rows].map((row) => row.months)[
    Math.floor(rows.length / 2)
  ];
  const x = (month: number) => start + end * 2 + 3 + month * r * 2;
  rows.forEach(({ test, open, first, months: n }, i) => {
    const y = above + high * (i + 0.5);
    const { label } = testById.get(test)!;
    const when = (k: number) => 0.06 + ((i * 0.5 + k) / (most + 6)) * 0.86;
    put(
      { x: start + end, y, r: end, on: INK.open, when: 0, off: EMPTY, lag: 0 },
      about(open, `Best open model at ${label.toLowerCase()}`),
    );
    for (let k = 0; k < n; k += 1)
      put(
        {
          ...{ x: x(k) + r, y, r: r * 0.92, on: INK.closed },
          ...{ when: when(k), off: EMPTY, hollow: true, lag: i / 10 },
        },
        about(first, `First to do as well, ${months(n)} ago`),
      );
    if (n)
      put(
        {
          ...{ x: x(n) + 3 + end, y, r: end, on: INK.closed },
          ...{ when: when(n), off: EMPTY, hollow: true, lag: i / 10 },
        },
        about(first, `First to do as well, ${months(n)} ago`),
      );
    labels.push(
      {
        ...{ id: `t-${test}`, x: 0, y, text: label, look: "name" },
        size: wide ? 16 : 14,
      },
      icon(`o-${test}`, start + end, y, open.maker),
      ...(n ? [icon(`c-${test}`, x(n) + 3 + end, y, first.maker)] : []),
      {
        id: `n-${test}`,
        ...{ x: n ? x(n) + end * 2 + 10 : start + end * 2 + 8, y },
        text: n ? (wide ? months(n) : String(n)) : "Caught up",
        look: "figure",
        size: wide ? 18 : 15,
      },
    );
  });
  const half = x(middle);
  return {
    ...{ h, sheet, tell, labels, clock: [450, 1900] },
    over(pen, _v, c) {
      const seen = span(c, 0.8, 1);
      pen.line(
        [
          [half, above - 2],
          [half, above + high * rows.length + 2],
        ],
        CREAM,
        { width: 1.4, dash: [3, 4], share: seen, alpha: 0.9 },
      );
    },
  };
}

/* ---- Cheaper: a pile of half dollars ------------------------------------- */
const COIN = 0.5;
function price({ w, h, wide, level }: Ask): Chart {
  const { sheet, put, tell } = sheetOf(0.05);
  const steps = cheaper("maths", level);
  const col = w / steps.length;
  const [top, foot] = [wide ? 54 : 42, wide ? 84 : 84];
  const ground = h - foot;
  // As large as the highest pile allows.
  const most = Math.max(...steps.map(({ price: p }) => p![0])) / COIN;
  let [r, wideOf] = [wide ? 17 : 15, 1];
  for (; r > 2.4; r -= 0.2) {
    wideOf = Math.max(1, Math.floor((col - (wide ? 34 : 14)) / (2 * r) - 0.5));
    if ((Math.ceil(most / wideOf) - 1) * ROW * r + 2 * TALL * r < ground - top)
      break;
  }
  const labels: Label[] = [];
  steps.forEach((model, i) => {
    const cost = model.price![0];
    const n = Math.ceil(cost / COIN - 1e-6);
    const mid = col * (i + 0.5);
    const across = Math.min(n, wideOf);
    const left = mid - (across - (n > wideOf ? 0.5 : 1)) * r;
    for (let k = 0; k < n; k += 1) {
      const row = Math.floor(k / wideOf);
      const part = Math.min(1, cost / COIN - k);
      put(
        {
          x: left + (k % wideOf) * 2 * r + (row % 2) * r,
          y: ground - TALL * r - row * ROW * r,
          r: partly(r * 0.93, part),
          ...{ on: INK[campOf(model)], off: EMPTY, hollow: true },
          when: 0.04 + i * 0.22 + (k / Math.max(12, n)) * 0.24,
          lag: (i + k / n) / steps.length,
        },
        about(model, `${dollars(cost)} for a million tokens`),
      );
    }
    const rows = Math.ceil(n / wideOf);
    labels.push(
      {
        id: `p${i}`,
        ...{ x: mid, text: dollars(cost), align: "center", look: "big" },
        y: ground - (rows - 1) * ROW * r - 2 * TALL * r - (wide ? 28 : 21),
        size: wide ? 40 : 28,
      },
      {
        id: `s${i}`,
        ...{ x: mid, y: h - foot / 2 + 2, text: brief(model) },
        ...{ maker: model.maker, align: "center", look: "foot" },
        sub: dayWords(model.day, true).slice(-8),
        wide: col - 8,
      },
    );
  });
  const [first, last] = [steps[0], steps.at(-1)!];
  labels.push(
    {
      id: "times",
      ...{ x: w, y: top + (wide ? 34 : 24), align: "right", look: "big" },
      text: `${Math.round(first.price![0] / last.price![0])}×`,
      size: wide ? 104 : 66,
    },
    {
      id: "times-in",
      ...{ x: w, y: top + (wide ? 102 : 70), align: "right", look: "quiet" },
      text: `cheaper in ${months(Math.round(monthsBetween(first.day, last.day)))}`,
      size: wide ? 17 : 15,
    },
  );
  return {
    ...{ h, sheet, tell, labels, clock: [450, 2000] },
    under(pen, v) {
      pen.line(
        [
          [0, ground + 1],
          [w, ground + 1],
        ],
        RULE,
        { alpha: v },
      );
    },
  };
}

/* ---- Knowing and working out: two sides of one mind ---------------------- */
function know({ w, h, wide }: Ask): Chart {
  const { sheet, put, tell } = sheetOf(0.07);
  const list = minds;
  const top = 34;
  const row = Math.min(wide ? 58 : 48, (h - top - 4) / list.length);
  const above = top + Math.max(0, (h - top - 4 - row * list.length) / 2) * 0.5;
  // The name stands between the two sides: what is known, what is worked out.
  const mid = wide ? 200 : Math.min(142, w * 0.36);
  const each = (w - mid) / 2 - (wide ? 54 : 34);
  const r = Math.min(each / 20, row * 0.36);
  const [left, right] = [(w - mid) / 2, (w + mid) / 2];
  const labels: Label[] = [];
  list.forEach((model, i) => {
    const y = above + row * (i + 0.5);
    const camp = campOf(model);
    const [facts, maths] = [model.scores.facts![0], model.scores.maths![0]];
    const side = (value: number, from: number, way: 1 | -1, name: string) => {
      for (let k = 0; k < 10; k += 1) {
        const part = clamp(value / 10 - k);
        put(
          {
            ...{ x: from + way * (k * 2 + 1) * r, y },
            r: partly(r * 0.92, part || 1),
            on: part ? INK[camp] : EMPTY,
            ...{ off: EMPTY, hollow: true },
            // An empty cell shows what is left to a hundred.
            alpha: part ? 1 : 0.55,
            when: part ? 0.06 + (k / 10) * 0.5 + (i / list.length) * 0.34 : 9,
            lag: i / list.length,
          },
          about(model, `${whole(value)} ${name}`),
        );
      }
      labels.push({
        id: `${name}${model.index}`,
        ...{ x: from + way * (20 * r + 6), y, text: whole(value) },
        align: way > 0 ? "left" : "right",
        ...{ look: "figure", size: wide ? 17 : 14 },
      });
    };
    side(facts, left, -1, "of the facts right");
    side(maths, right, 1, "of the hard maths solved");
    labels.push({
      id: `m${model.index}`,
      ...{ x: w / 2, y, text: shortName(model.name), maker: model.maker },
      ...{ align: "center", look: "name", wide: mid - 6 },
      size: wide ? 16 : 13,
    });
  });
  return {
    ...{ h, sheet, tell, labels, clock: [450, 1700] },
    under(pen, v) {
      const words = { size: wide ? 17 : 15, weight: 600, ink: TEXT, alpha: v };
      const said =
        w < 360
          ? ["Knows", "Works out"]
          : ["What it knows", "What it works out"];
      pen.say(said[0], left, above - 14, { ...words, align: "right" });
      pen.say(said[1], right, above - 14, words);
    },
  };
}

/* ---- Ten tests, ten winners ---------------------------------------------- */
function wins({ w, h, wide, among }: Ask): Chart {
  const { sheet, put, tell } = sheetOf(0.16);
  // Rows of two and three cells; four and three where there is room.
  const rows = wide ? [3, 4, 3] : [2, 3, 2, 3];
  const most = Math.max(...rows);
  const r = Math.min(
    w / (most * 2),
    (h - 4) / ((rows.length - 1) * ROW + 2 * TALL),
    wide ? 96 : 80,
  );
  const tall = ((rows.length - 1) * ROW + 2 * TALL) * r;
  const labels: Label[] = [];
  const table = winners(among);
  let k = 0;
  rows.forEach((n, line) => {
    for (let i = 0; i < n; i += 1) {
      const { test, best } = table[k];
      const model = best[0];
      const { label } = testById.get(test)!;
      const x = w / 2 + (i - (n - 1) / 2) * 2 * r;
      const y = (h - tall) / 2 + TALL * r + line * ROW * r;
      put(
        {
          ...{ x, y, r: r * 0.965, on: INK[campOf(model)], off: EMPTY },
          ...{ when: 0.1 + (k / 10) * 0.6, lag: k / 10 },
        },
        about(
          model,
          `${label}: ${whole(model.scores[test]![0])}`,
          ...(best.length > 1 ? [`Level with ${best.length - 1} more`] : []),
        ),
      );
      labels.push({
        id: `w-${test}`,
        ...{ x, y, text: brief(model), maker: model.maker, sub: label },
        ...{ align: "center", look: "cell", size: clamp(r * 0.22, 12, 19) },
        wide: r * 1.62,
      });
      k += 1;
    }
  });
  return { ...{ h, sheet, tell, labels, clock: [350, 1500] } };
}

const DRAW: Record<ChartId, (ask: Ask) => Chart> = {
  ...{ race, behind: late, cheaper: price, know, tests: wins },
};
export const chartOf = (id: ChartId, ask: Ask) => DRAW[id](ask);
