/*
 * The eight pictures of Pulse studio (facts.ts). Each is a form of its own:
 * a pulse, a rose, a tally, a sheet that loses cells, two piles face to face,
 * a wall of pages, lifelines and a duel.
 */
import { AXIS, CREAM, MUTED, RULE, STRONG, SUBTLE, TEXT } from "../pulse/pen";
import { Sheet, clamp, ease, luck, rgbOf, span } from "../pulse/sheet";
import type { Rgb } from "../pulse/sheet";
import type { Picture, Room } from "../pulse/CellStage";
import { comb, hive } from "../space/comb";
import type { Release } from "../lib/sinceChatGPT";
import {
  ASKED,
  FULL_WEEK,
  MONTH,
  STRIP,
  TRIES,
  WEEK,
  byWeekday,
  dollar,
  groups,
  lives,
  makerWord,
  nameOf,
  papers,
  pulses,
  retry,
  sitters,
  usualLife,
  wordsOf,
  wrongOf,
} from "./facts";
import type { Close, Round } from "./facts";
import type { SpaceModel } from "../space/data";

export type SceneId =
  | "pulse"
  | "week"
  | "words"
  | "wrong"
  | "luck"
  | "dollar"
  | "lives"
  | "duel";
export interface Asked {
  all: readonly Release[];
  now: number;
  /** A company, or "" for all of them. */
  maker: string;
  group: number;
  sitter: SpaceModel;
  close: Close;
  turn: number;
  round: Round;
  /** The side the reader chose, or null while it is open. */
  guess: 0 | 1 | null;
}

const ROW = Math.sqrt(3);
export const EMBER = "#f26a1b";
export const BLUE = "#338ced";
export const FAIL = "#ff5a4f";
const EMPTY: Rgb = [58, 49, 42];
const QUIET: Rgb = [116, 98, 84];
const serif = (size: number, more = {}) => ({
  ...{ size, serif: true, ink: STRONG },
  ...more,
});

/* ---- 1. A pulse for every company ------------------------------------------- */
function pulseOf({ w, h, wide }: Room, { all, now }: Asked): Picture {
  const rows = pulses(all, now);
  const sheet = new Sheet();
  const tall = Math.min(h / rows.length, 74);
  const top = (h - tall * rows.length) / 2;
  const icon = Math.min(wide ? 26 : 22, tall * 0.62);
  const left = icon + (wide ? 118 : 12);
  const right = w - (wide ? 92 : 66);
  const x = (day: number) => right - ((now - day) / STRIP) * (right - left);
  const base = (i: number) => top + tall * (i + 0.74);
  const peak = tall * 0.52;
  const late = (i: number) => rows[i].silent > rows[i].usual;
  const told: { one: Release; row: number }[] = [];
  const lines = rows.map(({ beats }, row) => {
    const days = [...new Set(beats.map(({ day }) => day))];
    const points: [number, number][] = [[left, base(row)]];
    for (const day of days) {
      const many = beats.filter((one) => one.day === day).length;
      const up = peak * Math.min(1, 0.74 + many * 0.13);
      const at = x(day);
      points.push(
        [at - 5, base(row)],
        [at, base(row) - up],
        [at + 3, base(row) + tall * 0.1],
        [at + 6, base(row)],
      );
      told.push({ one: beats.find((one) => one.day === day)!, row });
      sheet.put(told.length - 1, {
        ...{ x: at, y: base(row) - up, r: wide ? 5 : 3.8 },
        ...{ on: rgbOf(EMBER), off: EMPTY, hollow: true },
        when: clamp((at - left) / (right - left)) * 0.98,
        lag: (at - left) / (right - left),
      });
    }
    return points;
  });
  return {
    ...{ h, sheet, labels: [], clock: [500, 3100] },
    tell: (mark) => {
      const hit = told[mark];
      if (!hit) return null;
      const { one } = hit;
      return {
        title: one.name,
        maker: one.maker,
        lines: [`${makerWord(one.maker)}, ${now - one.day} days ago`],
      };
    },
    under(pen, v, c) {
      for (const [i, points] of lines.entries()) {
        const { silent } = rows[i];
        const last = Math.max(left, x(now - silent) + 6);
        const reach = left + (right - left) * c;
        pen.line(points, "#b9a99c", {
          ...{ width: wide ? 1.75 : 1.5, alpha: v },
          share: shareTo(points, reach),
        });
        if (reach > last)
          pen.line(
            [
              [last, base(i)],
              [Math.min(right, reach), base(i)],
            ],
            late(i) ? EMBER : "#6b5d52",
            { width: late(i) ? 3 : 1.75, alpha: v },
          );
      }
    },
    over(pen, v, c) {
      for (const [i, { maker, silent, usual }] of rows.entries()) {
        const mid = base(i) - tall * 0.2;
        pen.icon(maker, 0, mid, icon, v);
        if (wide)
          pen.say(makerWord(maker), icon + 12, mid + 5, {
            ...{ size: 15, weight: 560, ink: TEXT, alpha: v },
          });
        const come = v * span(c, 0.86, 1);
        const low = tall < 38;
        const size = Math.min(wide ? 36 : 27, tall * 0.62);
        const y = mid + size * (low ? 0.3 : 0.1);
        pen.say(String(silent), w, y, {
          ...serif(size, { ink: late(i) ? "#ff9a5c" : TEXT, alpha: come }),
          align: "right",
        });
        if (low) continue;
        pen.say(`usually ${usual}`, w, y + (wide ? 18 : 14), {
          ...{ size: wide ? 14 : 12, ink: MUTED, align: "right", alpha: come },
        });
      }
    },
  };
}
/** How much of a line lies left of `reach`: the line draws itself. */
function shareTo(points: readonly [number, number][], reach: number) {
  let [all, done] = [0, 0];
  for (const [i, [x, y]] of points.slice(1).entries()) {
    const [px, py] = points[i];
    const step = Math.hypot(x - px, y - py);
    all += step;
    done += step * clamp(x === px ? +(reach > x) : (reach - px) / (x - px));
  }
  return all ? done / all : 0;
}

/* ---- 2. The week as a rose ----------------------------------------------------- */
const PETAL = (2 * Math.PI) / 7;
/** Cells of one lattice, shared out to seven petals, the nearest first. */
function rose(counts: readonly number[], a: number, hole: number) {
  const reach =
    2 * (hole + Math.sqrt((Math.max(...counts, 1) * 25 * a * a) / 3));
  const free: { u: number; v: number; far: number }[][] = counts.map(() => []);
  for (const { u, v } of comb(reach * 2, reach * 2, a)) {
    const far = Math.hypot(u, v);
    if (far < hole) continue;
    const turn = (Math.atan2(u, -v) + PETAL / 2 + 2 * Math.PI) % (2 * Math.PI);
    const day = Math.floor(turn / PETAL) % 7;
    // Two petals never touch.
    const edge = Math.min(turn % PETAL, PETAL - (turn % PETAL));
    if (Math.sin(edge) * far > a * 1.15) free[day].push({ u, v, far });
  }
  return free.map((list, day) =>
    list.sort((p, q) => p.far - q.far).slice(0, counts[day]),
  );
}
function weekOf({ w, h, wide }: Room, { all, maker }: Asked): Picture {
  const days = byWeekday(all, maker);
  const counts = days.map(({ length }) => length);
  const best = counts.indexOf(Math.max(...counts));
  const letters = wide ? 17 : 14;
  let a = wide ? 13 : 10;
  let y = 0;
  for (; a > 2; a -= 0.1) {
    const petals = rose(counts, a, a * 7).flat();
    const [up, down] = [
      Math.min(...petals.map(({ v }) => v)),
      Math.max(...petals.map(({ v }) => v)),
    ];
    const side = Math.max(...petals.map(({ u }) => Math.abs(u)));
    const room = letters * 3.1;
    y = (h - (down - up)) / 2 - up;
    if (down - up + room * 2 < h && side * 2 + (wide ? 150 : 66) < w) break;
  }
  const x = w / 2;
  const petals = rose(counts, a, a * 7);
  const sheet = new Sheet();
  for (const [day, cells] of petals.entries())
    for (const [k, { u, v, far }] of cells.entries())
      sheet.put(days[day][k], {
        ...{ x: x + u, y: y + v, r: a * 0.93 },
        on: day === best ? rgbOf(EMBER) : QUIET,
        lag: clamp((far / a - 7) / 20),
      });
  const spots = petals.map((cells, day) => {
    const far = Math.max(a * 7, ...cells.map((one) => one.far)) + a * 1.4;
    const turn = day * PETAL;
    return [x + Math.sin(turn) * far, y - Math.cos(turn) * far, turn] as const;
  });
  const sum = counts.reduce((total, n) => total + n, 0);
  return {
    ...{ h, sheet, labels: [] },
    tell: (mark) => {
      const one = all[mark];
      if (!one || !days.some((list) => list.includes(mark))) return null;
      const day = days.findIndex((list) => list.includes(mark));
      return {
        title: one.name,
        maker: one.maker,
        lines: [`${FULL_WEEK[day]}, ${one.date}`],
      };
    },
    over(pen, v) {
      const size = Math.min(a * 6.4, wide ? 62 : 44);
      if (a > 3.6)
        pen.say(String(Math.round(sum * ease(v))), x, y + size * 0.24, {
          ...serif(size, { align: "center", alpha: v }),
        });
      if (a > 5)
        pen.say("launches", x, y + size * 0.24 + (wide ? 21 : 16), {
          ...{ size: wide ? 14 : 12.5, ink: MUTED, align: "center", alpha: v },
        });
      for (const [day, [px, py, turn]] of spots.entries()) {
        const [s, c] = [Math.sin(turn), -Math.cos(turn)];
        const align = Math.abs(s) < 0.3 ? "center" : s > 0 ? "left" : "right";
        const lead = day === best;
        const big = letters * (lead ? 1.9 : 1.35);
        const down = py + (c > 0.3 ? big * 0.9 : c < -0.3 ? -letters * 1.1 : 0);
        pen.say(String(counts[day]), px, down, {
          ...serif(big, { align, alpha: v, ink: lead ? "#ff9a5c" : STRONG }),
        });
        pen.say(WEEK[day], px, down + letters * 1.15, {
          ...{ size: letters, weight: 560, align, alpha: v },
          ink: lead ? STRONG : MUTED,
        });
      }
    },
  };
}

/* ---- 3. The words in the names ---------------------------------------------------- */
function wordsPicture({ w, h, wide }: Room, { all, group }: Asked): Picture {
  const words = wordsOf(all, group);
  const { ink } = groups[group];
  const sheet = new Sheet();
  const tall = Math.min(h / words.length, wide ? 116 : 88);
  const top = (h - tall * words.length) / 2;
  const size = Math.min(wide ? 58 : 38, tall * 0.56);
  const a = Math.min(tall * 0.12, wide ? 11 : 6.6, w / 82);
  const starts: number[] = [];
  let mark = 0;
  for (const [i, { names }] of words.entries()) {
    starts.push(mark);
    for (const [k] of names.entries())
      sheet.put(mark++, {
        x: a + k * 2 * a * 1.08,
        y: top + tall * (i + 1) - a * 1.7,
        ...{ r: a * 0.95, on: rgbOf(ink) },
        lag: clamp(k / 32),
      });
  }
  return {
    ...{ h, sheet, labels: [] },
    tell: (hit) => {
      const i = starts.filter((from) => from <= hit).length - 1;
      const name = words[i]?.names[hit - starts[i]];
      return name ? { title: name, lines: [words[i].means] } : null;
    },
    over(pen, v) {
      for (const [i, { word, means, names }] of words.entries()) {
        const mine = ease(clamp(v * 1.6 - i * 0.12));
        const line = top + tall * (i + 1) - a * 3.4 - 5;
        const at = (1 - mine) * -18;
        pen.say(word, at, line, serif(size, { alpha: mine }));
        const from = pen.wide(word, serif(size)) + (wide ? 18 : 12);
        pen.say(means, at + from, line, {
          ...{ size: wide ? 18 : 14.5, ink: MUTED, alpha: mine },
        });
        pen.say(String(names.length), w, line, {
          ...serif(size * 0.8, { align: "right", alpha: mine, ink: TEXT }),
        });
      }
    },
  };
}

/* ---- 4. Every question, and the ones it got wrong ------------------------------------ */
function wrongPicture({ w, h, wide }: Room, { sitter }: Asked): Picture {
  const wrong = wrongOf(sitter);
  const gone = wrong.reduce((sum, n) => sum + n, 0);
  const most = Math.max(
    ...sitters.map((one) => wrongOf(one).reduce((sum, n) => sum + n, 0)),
  );
  const line = wide ? 92 : 70;
  let [a, across, rows, deep] = [12, 1, 1, 1];
  for (; a > 1.6; a -= 0.05) {
    across = Math.floor((w - a) / (2 * a));
    rows = Math.ceil(ASKED / across);
    deep = Math.ceil(most / across);
    if ((rows + deep) * ROW * a + 2 * a + line <= h) break;
  }
  // The room is kept for the worst; the heap has only as much as it needs,
  // and some way to fall.
  deep = Math.min(deep, Math.ceil(gone / across) + 3);
  const left = (w - (across * 2 + 1) * a) / 2;
  const top = (h - ((rows + deep) * ROW * a + 2 * a + line)) / 2 + a;
  const ground = top + (rows + deep) * ROW * a + a + line;
  const spot = (n: number) => {
    const row = Math.floor(n / across);
    const x = left + a + (n % across) * 2 * a + (row % 2 ? a : 0);
    return { x, row };
  };
  const [before, sheet] = [new Sheet(), new Sheet()];
  const starts: number[] = [];
  let [mark, fallen] = [0, 0];
  for (const [i, { asks }] of papers.entries()) {
    starts.push(mark);
    // Which ones they were nobody says: they are spread over the test.
    const missed = new Set(
      Array.from({ length: asks }, (_, k) => k)
        .sort((p, q) => luck(p + i * 1013) - luck(q + i * 1013))
        .slice(0, wrong[i]),
    );
    for (let k = 0; k < asks; k += 1, mark += 1) {
      const { x, row } = spot(mark);
      const y = top + row * ROW * a;
      const lost = missed.has(k);
      const on = i % 2 ? ([150, 131, 116] as Rgb) : QUIET;
      before.put(mark, { ...{ x, y, r: a * 0.93, on }, lag: mark / ASKED });
      if (!lost) {
        sheet.put(mark, { ...{ x, y, r: a * 0.93, on }, lag: 0 });
        continue;
      }
      const at = spot(fallen);
      sheet.put(mark, {
        ...{ x: at.x, y: ground - a - at.row * ROW * a, r: a * 0.93 },
        ...{ on: rgbOf(FAIL), lag: 0.15 + 0.85 * (1 - row / rows) },
      });
      fallen += 1;
    }
  }
  const words = top + rows * ROW * a + (wide ? 60 : 47);
  return {
    ...{ h, sheet: before, labels: [], then: { sheet, fly: 1900 } },
    tell: (hit) => {
      const i = starts.filter((from) => from <= hit).length - 1;
      if (!papers[i] || hit >= ASKED) return null;
      const { label, asks } = papers[i];
      return {
        title: `${label}: ${wrong[i]} of ${asks} wrong`,
        lines: [papers[i].name],
      };
    },
    over(pen, v) {
      const size = wide ? 60 : 44;
      pen.say(String(Math.round(gone * ease(v))), left, words, {
        ...serif(size, { alpha: v }),
      });
      const from = left + pen.wide(String(gone), serif(size)) + 12;
      pen.say(`wrong, ${ASKED - gone} right`, from, words, {
        ...{ size: wide ? 20 : 16, weight: 560, ink: TEXT, alpha: v },
      });
      pen.icon(
        sitter.maker,
        w - left - size * 0.7,
        words - size * 0.3,
        size * 0.7,
        v,
      );
    },
  };
}

/* ---- 5. The same two, again and again --------------------------------------------------- */
function luckPicture({ w, h, wide }: Room, { close, turn }: Asked): Picture {
  const { test, pair } = close;
  const { scores } = retry(close, turn);
  const every = scores.flat();
  const [low, high] = [
    Math.floor(Math.min(...every) - 1),
    Math.ceil(Math.max(...every) + 1),
  ];
  const cols = Math.min(high - low, 34);
  const slim = (high - low) / cols;
  const piles = scores.map((list) => {
    const bins: number[][] = Array.from({ length: cols }, () => []);
    for (const [i, score] of list.entries())
      bins[Math.min(cols - 1, Math.floor((score - low) / slim))].push(i);
    return bins;
  });
  const names = wide ? 62 : 50;
  const deep = Math.max(...piles.flat().map(({ length }) => length));
  const step = w / (cols + 0.5);
  // Each bar is as many cells broad as makes them largest.
  let [a, broad] = [0, 1];
  for (const n of [1, 2, 3]) {
    const size = Math.min(
      (step - 3) / (2 * n),
      (h / 2 - names - 12) / (Math.ceil(deep / n) * 1.9 + 0.6),
      13,
    );
    if (size > a) [a, broad] = [size, n];
  }
  const left = (w - step * cols) / 2;
  const x = (score: number) => left + ((score - low) / slim) * step;
  const mid = h / 2;
  const inks = [EMBER, BLUE];
  const sheet = new Sheet();
  sheet.turn = 0.03;
  for (const [side, bins] of piles.entries())
    for (const [col, list] of bins.entries())
      for (const [k, i] of list.entries())
        sheet.put(side * TRIES + i, {
          x:
            left + (col + 0.5) * step + ((k % broad) - (broad - 1) / 2) * 2 * a,
          y:
            mid + (side ? 1 : -1) * (a * 1.5 + Math.floor(k / broad) * a * 1.9),
          ...{ r: a * 0.92, on: rgbOf(inks[side]) },
          lag: i / TRIES,
        });
  return {
    ...{ h, sheet, labels: [] },
    tell: (mark) => {
      const side = Math.floor(mark / TRIES);
      const score = scores[side]?.[mark % TRIES];
      return score === undefined
        ? null
        : {
            title: `${score.toFixed(1)}, simulated`,
            lines: [`${nameOf(pair[side])}, try ${(mark % TRIES) + 1}`],
          };
    },
    under(pen, v) {
      pen.line(
        [
          [left, mid],
          [left + step * cols, mid],
        ],
        AXIS,
        { width: 1.5, share: v },
      );
    },
    over(pen, v) {
      for (const [side, model] of pair.entries()) {
        const at = x(model.scores[test]![0]);
        const end = mid + (side ? 1 : -1) * (h / 2 - names - 2);
        pen.line(
          [
            [at, mid],
            [at, end],
          ],
          CREAM,
          { width: 1.5, dash: [4, 4], alpha: v * 0.8 },
        );
        const size = wide ? 26 : 20;
        const y = side ? h - names * 0.36 : names * 0.6;
        pen.icon(model.maker, 0, y - size * 0.32, size, v);
        pen.say(nameOf(model), size + 9, y, {
          ...{ size: wide ? 19 : 16, weight: 600, ink: STRONG, alpha: v },
        });
        pen.say(String(model.scores[test]![0]), w, y + 3, {
          ...serif(size * 1.5, { align: "right", alpha: v }),
        });
      }
      for (const [score, align] of [
        [low, "left"],
        [high, "right"],
      ] as const)
        pen.say(String(score), x(score), mid - 5, {
          ...{ size: 12, ink: SUBTLE, align, alpha: v, plate: true },
        });
    },
  };
}

/* ---- 6. A dollar of pages ------------------------------------------------------------------ */
interface Step {
  pages: number;
  models: SpaceModel[];
}
const steps: Step[] = [];
for (const { model, pages } of [...dollar].reverse()) {
  const last = steps.at(-1);
  if (last && Math.abs(last.pages - pages) < 0.5) last.models.push(model);
  else steps.push({ pages, models: [model] });
}
export { steps as dollarSteps };
/** One hue from light to dark, a shade for every step there is. */
const RAMP = ["#ffd9b8", "#ffb27a", "#f98a3f", "#dd6420", "#a94a19", "#75371a"];
const SHADES = steps.map((_, i) => {
  const at = (i / Math.max(1, steps.length - 1)) * (RAMP.length - 1);
  const [a, b] = [RAMP[Math.floor(at)], RAMP[Math.ceil(at)]].map(rgbOf);
  return `#${a
    .map((n, k) => Math.round(n + (b[k] - n) * (at % 1)))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")}`;
});
function dollarPicture({ w, h, wide }: Room): Picture {
  const most = Math.floor(steps.at(-1)!.pages);
  const names = Math.min(wide ? 236 : 182, w * 0.52);
  let [a, across] = [16, 1];
  for (; a > 2; a -= 0.1) {
    across = Math.floor((w - names) / (a * 2.3));
    if (Math.ceil(most / across) * a * 2.9 <= h - 8) break;
  }
  const rows = Math.ceil(most / across);
  const [dx, dy] = [a * 2.3, a * 2.9];
  const top = (h - rows * dy) / 2;
  const sheet = new Sheet();
  sheet.turn = 0.01;
  const bandOf = (n: number) =>
    steps.findIndex(({ pages }) => n < Math.floor(pages));
  const spots = Array.from({ length: most }, (_, n) => ({
    x: a + (n % across) * dx,
    y: top + dy / 2 + Math.floor(n / across) * dy,
    band: bandOf(n),
  }));
  for (const [n, { x, y, band }] of spots.entries())
    sheet.put(n, {
      ...{ x, y, r: a * 0.98, square: true, on: rgbOf(SHADES[band]) },
      ...{ off: [34, 28, 24] as Rgb, when: (n / most) * 0.98 },
      lag: n / most,
    });
  const size = wide ? 30 : 23;
  // The longest name, with a word for those it stands for, still fits.
  const longest = Math.max(
    ...steps.flatMap(({ models }) =>
      models.map((model) => nameOf(model).length + (models.length > 1 ? 3 : 0)),
    ),
  );
  const letters = Math.min(
    wide ? 15.5 : 13.5,
    (w - across * dx - (wide ? 86 : 60)) / (longest * 0.54),
  );
  const lines = letters * 1.32;
  const gapped = wide ? 14 : 9;
  // Where not all the names fit, the first stands for the others.
  const brief =
    steps.reduce(
      (sum, { models }) => sum + Math.max(size, lines * models.length) + gapped,
      0,
    ) > h;
  // Each stands where its pages end, or under the one before it.
  let free = top;
  const tags = steps.map(({ pages, models }, i) => {
    const from = i ? Math.floor(steps[i - 1].pages) : 0;
    const start = top + Math.floor(from / across) * dy;
    const y = Math.max(free, start);
    const names = brief
      ? [
          nameOf(models[0]) +
            (models.length > 1 ? ` +${models.length - 1}` : ""),
        ]
      : models.map(nameOf);
    free = y + Math.max(size, lines * names.length) + (brief ? 1 : gapped);
    return { y, start, pages: Math.floor(pages), names };
  });
  const over = Math.max(0, free - h);
  return {
    ...{ h, sheet, labels: [], clock: [500, 4200] },
    tell: (n) => {
      const spot = spots[n];
      if (!spot) return null;
      const { models, pages } = steps[spot.band];
      return {
        title: `Page ${n + 1}`,
        lines: [
          `${models.map(nameOf).join(", ")} ${models.length > 1 ? "stop" : "stops"} at ${Math.floor(pages)}`,
        ],
      };
    },
    over(pen, v, c) {
      const gap = across * dx + (wide ? 22 : 12);
      for (const [i, { y, start, pages, names }] of tags.entries()) {
        const from = i ? steps[i - 1].pages : 0;
        const come = v * span(c, (from / most) * 0.98, (pages / most) * 0.98);
        const top2 = y - over * (i / tags.length);
        pen.line(
          [
            [across * dx + 1, start + 2],
            [across * dx + 1, start + 2 + ((pages - from) / across) * dy - 4],
          ],
          SHADES[i],
          { width: 3, alpha: v, share: come },
        );
        const now = Math.round(from + (pages - from) * come);
        pen.say(String(now), gap, top2 + size * 0.8, {
          ...serif(size, { alpha: clamp(come * 5) }),
        });
        const at = gap + (wide ? 64 : 48);
        for (const [k, name] of names.entries())
          pen.say(name, at, top2 + size * 0.7 + k * lines, {
            ...{ size: letters, weight: 540, ink: TEXT },
            alpha: clamp(come * 5),
          });
      }
    },
  };
}

/* ---- 7. Lifelines ----------------------------------------------------------------------------- */
const long = [...lives].sort((p, q) => q.to - q.from - (p.to - p.from));
function livesPicture({ w, h, wide }: Room): Picture {
  const sheet = new Sheet();
  sheet.turn = 0.03;
  const foot = wide ? 34 : 28;
  const tall = Math.min((h - foot) / long.length, 34);
  const top = (h - foot - tall * long.length) / 2;
  const most = (long[0].to - long[0].from) / MONTH;
  const r = Math.min(tall * 0.34, 8);
  const size = clamp(tall * 0.62, 11.5, 16);
  const icon = size * 1.12;
  const months = long.map(({ from, to }) => (to - from) / MONTH);
  // Every name stands behind its line, so the longest line leaves it room.
  const reach = Math.min(
    ...long.map(
      ({ name }, i) =>
        (w - r * 3 - 12 - icon - name.length * size * 0.56) /
        (months[i] / most),
    ),
  );
  const x = (at: number) => r + (at / most) * reach;
  const y = (i: number) => top + tall * (i + 0.5);
  for (const [i] of long.entries())
    sheet.put(i, {
      ...{ x: x(months[i]), y: y(i), r },
      // Lit while it lives, empty once it is off.
      ...{ on: [74, 62, 53] as Rgb, off: rgbOf(EMBER) },
      ...{ when: (months[i] / most) * 0.96, lag: months[i] / most },
    });
  const ground = top + tall * long.length;
  return {
    ...{ h, sheet, labels: [], clock: [500, 3900] },
    tell: (i) =>
      long[i]
        ? {
            title: long[i].name,
            maker: long[i].maker,
            lines: [
              `On for ${Math.round(months[i])} months, then switched off`,
            ],
          }
        : null,
    under(pen, v, c) {
      for (let year = 0; year * 12 <= most; year += 1) {
        pen.line(
          [
            [x(year * 12), top],
            [x(year * 12), ground + 4],
          ],
          RULE,
          { alpha: v },
        );
      }
      for (const [i] of long.entries())
        pen.line(
          [
            [x(0), y(i)],
            [Math.min(x(months[i]), x(c * most)), y(i)],
          ],
          months[i] <= c * most ? "#6e4a35" : EMBER,
          { width: Math.max(2, r * 0.6), alpha: v },
        );
    },
    over(pen, v, c) {
      const at = x(usualLife);
      const come = v * span(c, 0.4, 0.6);
      const behind = (i: number) => x(months[i]) + r + 7;
      for (const [i, { name }] of long.entries()) {
        const end =
          behind(i) + icon + 9 + pen.wide(name, { size, weight: 540 });
        // It passes between the names, never through one.
        if (at > behind(i) - 5 && at < end) continue;
        pen.line(
          [
            [at, y(i) - tall / 2],
            [at, y(i) + tall / 2],
          ],
          CREAM,
          { width: 1.5, dash: [4, 4], alpha: come },
        );
      }
      for (const [i, { name, maker }] of long.entries()) {
        const mine = v * span(c, months[i] / most - 0.06, months[i] / most);
        // Too low for every name: the others say theirs when pressed.
        if (i % Math.ceil(11.5 / tall)) continue;
        const from = behind(i);
        pen.icon(maker, from, y(i), icon, mine);
        pen.say(name, from + icon + 5, y(i) + size * 0.35, {
          ...{ size, weight: 540, ink: TEXT, alpha: mine, plate: true },
        });
      }
      const small = wide ? 14 : 12.5;
      for (let year = 1; year * 12 <= most; year += 1)
        pen.say(
          `${year} year${year > 1 ? "s" : ""}`,
          x(year * 12),
          ground + foot * 0.72,
          {
            ...{ size: small, ink: SUBTLE, align: "center", alpha: v },
          },
        );
      pen.say(`Half: ${usualLife} months`, at + 6, ground + 1, {
        ...{ size: small, weight: 600, ink: CREAM, alpha: come, plate: true },
      });
    },
  };
}

/* ---- 8. Your turn --------------------------------------------------------------------------------- */
function duelPicture({ w, h, wide }: Room, { round, guess }: Asked): Picture {
  const { pair, test } = round;
  const sheet = new Sheet();
  sheet.turn = 0.02;
  const words = wide ? 104 : 88;
  const cells = hive(100, 1);
  const reach = Math.max(...cells.map(({ u, v }) => Math.hypot(u, v))) + 1.2;
  const beside = Math.min(w / 4 / reach - 0.4, (h - words) / 2 / reach);
  const under = Math.min((h / 2 - words) / 2 / reach, w / 2 / reach);
  const side = beside >= under;
  const a = Math.min(Math.max(beside, under), 17);
  const mids = pair.map((_, i) =>
    side
      ? ([(w / 4) * (1 + 2 * i), (h - words) / 2] as const)
      : ([w / 2, (h / 2) * i + reach * a + 4] as const),
  );
  const best = pair[0].scores[test]![0] > pair[1].scores[test]![0] ? 0 : 1;
  for (const [i, model] of pair.entries()) {
    const score = Math.round(model.scores[test]![0]);
    // Filled from the ground up, like a glass.
    const order = [...cells].sort((p, q) => q.v - p.v || p.u - q.u);
    for (const [k, { u, v }] of order.entries())
      sheet.put(i * 100 + k, {
        ...{ x: mids[i][0] + u * a, y: mids[i][1] + v * a, r: a * 0.93 },
        ...(guess === null
          ? { on: EMPTY, hollow: true, off: [96, 82, 72] as Rgb, when: 2 }
          : {
              on: rgbOf(i === best ? EMBER : "#8b7566"),
              off: [96, 82, 72] as Rgb,
              hollow: true,
              when: k < score ? k / 104 : 2,
            }),
        lag: k / 100,
      });
  }
  return {
    ...{ h, sheet, labels: [], clock: [120, 1700] },
    tell: (mark) => {
      const model = pair[Math.floor(mark / 100)];
      return model
        ? {
            title: nameOf(model),
            maker: model.maker,
            lines: [
              guess === null
                ? "Which one scored higher?"
                : `${model.scores[test]![0]} points`,
            ],
          }
        : null;
    },
    over(pen, v, c) {
      for (const [i, model] of pair.entries()) {
        const [x, y] = mids[i];
        const score = model.scores[test]![0];
        const size = Math.min(a * 7, wide ? 96 : 66);
        const down = y + size * 0.33;
        if (guess === null) pen.icon(model.maker, x - size * 0.5, y, size, v);
        else
          pen.say(
            (score * ease(c)).toFixed(Number.isInteger(score) ? 0 : 1),
            x,
            down,
            serif(size, { align: "center", alpha: v, edge: 6 }),
          );
        const letters = Math.min(
          wide ? 22 : 17,
          (w / 2 - 10) / (nameOf(model).length * 0.56),
        );
        const line = y + reach * a + letters * 1.25;
        pen.say(nameOf(model), x, line, {
          ...{ size: letters, weight: 600, ink: STRONG, align: "center" },
          alpha: v,
        });
        const said =
          guess === null
            ? makerWord(model.maker)
            : i === best
              ? "Higher"
              : `${Math.abs(pair[0].scores[test]![0] - pair[1].scores[test]![0]).toFixed(0)} behind`;
        pen.say(said, x, line + letters * 1.25, {
          ...{ size: letters * 0.84, align: "center", alpha: v },
          ink: guess !== null && i === best ? "#ff9a5c" : MUTED,
        });
      }
    },
  };
}

const drawn: Record<SceneId, (room: Room, asked: Asked) => Picture> = {
  pulse: pulseOf,
  week: weekOf,
  words: wordsPicture,
  wrong: wrongPicture,
  luck: luckPicture,
  dollar: dollarPicture,
  lives: livesPicture,
  duel: duelPicture,
};
export function pictureOf(id: SceneId, room: Room, asked: Asked): Picture {
  return drawn[id](room, asked);
}
