/*
 * The second half of the film: where a number comes from and how far to trust
 * it. These are the eight chapters of the first Frontier Pulse, told again
 * with the film's own marks: the field, the reports, the empty boxes, one
 * result printed twice, one test in two versions, a number's way back to its
 * page, a job with a check in it, and a limit of your own. Every box is a
 * result out of a company's report (film.ts, `boxes`).
 */
import { heat } from "../lib/crystal";
import {
  COMPANIES,
  LIMITS,
  attacks,
  boxes,
  companyOf,
  dayWords,
  filled,
  num,
  percent,
  ranked,
  reports,
  twice,
  versions,
  within,
} from "./film";
import { AXIS, CREAM, MUTED, RULE, STRONG, SUBTLE, TEXT } from "./pen";
import type { Pen } from "./pen";
import type { Room, Scene, Told } from "./scenes";
import { Sheet, clamp, ease, lerp, luck, rgbOf, span } from "./sheet";
import type { Rgb } from "./sheet";

export type ProofId =
  | "field"
  | "origins"
  | "absence"
  | "twice"
  | "version-1"
  | "version-2"
  | "path"
  | "work"
  | "limit";

const INKS = COMPANIES.map(({ ink }) => rgbOf(ink));
const inkOf = (maker: string) => INKS[companyOf(maker)];
const EMPTY: Rgb = [70, 60, 52];
const OUT: Rgb = [46, 39, 33];
const ROW = Math.sqrt(3) / 2;
const amber = (k: number) => heat(k).map(Math.round) as unknown as Rgb;
const dim = (tone: Rgb, k: number) =>
  tone.map((v) => Math.round(v * k)) as unknown as Rgb;

const boxTold = (i: number): Told | null => {
  const box = boxes[i];
  if (!box) return null;
  const { name, maker, day, numbers, without, url } = box.report;
  return {
    ...{ title: name, maker, url },
    lines: [
      `${num(numbers)} numbers${without ? `, ${num(without)} empty boxes` : ""}`,
      day ? `Report of ${dayWords(day)}` : "Its page gives no day",
    ],
  };
};
/** What the next scene does not need falls out of the picture. */
const drop = (sheet: Sheet, room: Room, i: number, x: number, r: number) =>
  sheet.gone.set(i, {
    x: x + (luck(i + 2) - 0.5) * 90,
    y: room.h * (1.08 + luck(i) * 0.3),
    r,
  });

/* ---- The field: every result there is, turning ---------------------------- */
function field(room: Room): Scene {
  const { w, h } = room;
  const sheet = new Sheet();
  sheet.lean = 1;
  sheet.spin = 4;
  sheet.hub = w > h ? 0.56 : 0.6;
  const [arms, wide] = [5, 7];
  const far = Math.min(w * 0.78, h * 0.62);
  const p = far / 34;
  const [cx, cy] = [w / 2, h * sheet.hub];
  // Down each arm in steps of one cell, measured along the curve itself.
  const long = Math.ceil(boxes.length / arms / wide);
  const curve: { x: number; y: number; turn: number }[] = [];
  let [radius, turn] = [far * 0.2, 0];
  for (let i = 0; i < long; i += 1) {
    const slope = 0.42;
    curve.push({
      x: Math.cos(turn) * radius,
      y: Math.sin(turn) * radius,
      turn: turn + Math.PI / 2 - slope,
    });
    radius += p * ROW * Math.sin(slope);
    turn += (p * ROW * Math.cos(slope)) / radius;
  }
  // A box's place is drawn by lot, so the empty ones lie among the others.
  const order = boxes
    .map((_, i) => i)
    .sort((a, b) => luck(a + 0.5) - luck(b + 0.5));
  order.forEach((i, spot) => {
    const arm = spot % arms;
    const place = Math.floor(spot / arms);
    const [along, across] = [Math.floor(place / wide), place % wide];
    const at = curve[Math.min(along, long - 1)];
    const side = (across - (wide - 1) / 2 + (along % 2 ? 0.25 : -0.25)) * p;
    const [x, y] = [
      at.x + Math.cos(at.turn + Math.PI / 2) * side,
      at.y + Math.sin(at.turn + Math.PI / 2) * side,
    ];
    const round = (arm * Math.PI * 2) / arms;
    const share = along / long;
    sheet.put(i, {
      x: cx + x * Math.cos(round) - y * Math.sin(round),
      y: cy + x * Math.sin(round) + y * Math.cos(round),
      r: p * 0.46,
      high: boxes[i].filled ? 4 + (1 - share) * p * 2.4 * luck(i + 9) : 1,
      on: boxes[i].filled ? amber(0.25 + luck(i + 4) * 0.7) : EMPTY,
      ...{ off: EMPTY, hollow: true },
      when: boxes[i].filled ? -1 : 9,
      lag: share,
    });
  });
  return { sheet, draw: () => {}, tell: () => null };
}

/* ---- Origins: a line of cells for each report ----------------------------- */
function origins(room: Room): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.12;
  const row = plot.h / reports.length;
  const names = wide ? 250 : clamp(plot.w * 0.43, 132, 174);
  const most = Math.max(...reports.map((r) => r.numbers + r.without));
  const space = plot.w - names - 36;
  // The largest cells with which the longest line still fits.
  let p = 14;
  let deep = 1;
  for (; p > 1.5; p -= 0.1) {
    deep = Math.max(1, Math.floor((row * 0.86 - p * 0.3) / (p * ROW)));
    if (Math.ceil(most / deep) * p <= space) break;
  }
  const x0 = plot.x + names;
  const mid = (i: number) => plot.y + row * (i + 0.5);
  const ends: number[] = [];
  let i = 0;
  reports.forEach((report, at) => {
    const n = report.numbers + report.without;
    for (let k = 0; k < n; k += 1, i += 1) {
      const [col, line] = [Math.floor(k / deep), k % deep];
      const x = x0 + col * p + (line % 2 ? p : p / 2);
      sheet.put(i, {
        x,
        y: mid(at) + (line - (deep - 1) / 2) * p * ROW,
        r: p * 0.47,
        on: inkOf(report.maker),
        off: boxes[i].filled ? amber(0.35 + luck(i) * 0.4) : EMPTY,
        when: 0.05 + (at / reports.length) * 0.5 + (col * p) / space / 4,
        lag: at / reports.length,
      });
    }
    ends.push(x0 + Math.ceil(n / deep) * p + p / 2);
  });
  return {
    sheet,
    draw(pen, v, c) {
      reports.forEach(({ name, maker, numbers, without }, at) => {
        const alpha = span(v, 0.55 + at * 0.015, 0.75 + at * 0.015);
        const size = wide ? 15 : plot.w < 320 ? 12 : 12.5;
        pen.icon(maker, plot.x, mid(at), size + 1, alpha);
        fit(pen, name, plot.x + size + 8, mid(at) + size * 0.35, {
          ...{ size, weight: 520, ink: TEXT, alpha },
          wide: names - size - 14,
        });
        pen.say(num(numbers + without), ends[at] + 5, mid(at) + size * 0.35, {
          ...{ size, weight: 600, ink: STRONG },
          alpha: alpha * span(c, at * 0.03, at * 0.03 + 0.2),
        });
      });
    },
    tell: boxTold,
  };
}
/** Words that end in an ellipsis where they would run into the chart. */
function fit(
  pen: Pen,
  text: string,
  x: number,
  y: number,
  { wide, ...words }: Parameters<Pen["say"]>[3] & { wide: number },
) {
  let shown = text;
  while (shown.length > 3 && pen.wide(shown, words) > wide)
    shown = `${shown.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  pen.say(shown, x, y, words);
}

/* ---- Absence: with a number and without ------------------------------------ */
function absence(room: Room): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.16;
  const empty = boxes.length - filled;
  const head = wide ? 46 : 38;
  let p = 26;
  let [cols, one, two] = [1, 1, 1];
  for (; p > 2; p -= 0.1) {
    cols = Math.floor(plot.w / p - 0.5);
    [one, two] = [Math.ceil(filled / cols), Math.ceil(empty / cols)];
    if ((one + two) * p * ROW + head * 2 + p <= plot.h) break;
  }
  const tops = [plot.y + head, plot.y + head * 2 + one * p * ROW + p * 0.4];
  const x0 = plot.x + (plot.w - (cols + 0.5) * p) / 2;
  const seen = [0, 0];
  boxes.forEach(({ filled: has }, i) => {
    const part = has ? 0 : 1;
    const n = seen[part]++;
    const [col, line] = [n % cols, Math.floor(n / cols)];
    const x = x0 + col * p + (line % 2 ? p : p / 2);
    sheet.put(i, {
      x,
      y: tops[part] + p * 0.577 + line * p * ROW,
      r: p * 0.46,
      on: has ? amber(0.3 + luck(i + 4) * 0.6) : EMPTY,
      off: has ? EMPTY : amber(0.5),
      lag: part * 0.5 + (line / one) * 0.5,
    });
    if (!has) {
      // An empty box turns over to show that nothing is in it.
      sheet.put(i, {
        x,
        y: tops[part] + p * 0.577 + line * p * ROW,
        ...{ r: p * 0.46, on: EMPTY, off: EMPTY, hollow: true, when: 9 },
        lag: 0.5 + (line / two) * 0.5,
      });
    }
    drop(sheet, room, i, x, p * 0.46);
  });
  return {
    sheet,
    draw(pen, v, c) {
      const size = wide ? 34 : 28;
      [
        [filled, "with a number"],
        [empty, "left empty"],
      ].forEach(([n, say], part) => {
        const alpha = span(v, 0.6 + part * 0.15, 0.85 + part * 0.15);
        const count = num(Math.round(+n * ease(span(c, 0, 0.35))));
        const y = tops[part] - 12;
        pen.say(count, x0, y, {
          ...{ size, serif: true, ink: STRONG, alpha },
        });
        pen.say(
          String(say),
          x0 + pen.wide(count, { size, serif: true }) + 9,
          y,
          {
            ...{ size: wide ? 16 : 14, ink: TEXT, alpha },
          },
        );
      });
    },
    tell: boxTold,
  };
}

/* ---- Context: one result, printed twice ------------------------------------ */
function again(room: Room): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.12;
  const { rows } = twice;
  const head = 34;
  const row = (plot.h - head) / rows.length;
  const [x0, x1] = [plot.x + 6, plot.x + plot.w - 14];
  const [low, high] = [
    Math.floor(Math.min(...rows.flatMap((r) => [r.was, r.now])) / 10) * 10,
    100,
  ];
  const at = (value: number) => x0 + ((value - low) / (high - low)) * (x1 - x0);
  const lane = (i: number) =>
    plot.y + head + row * (i + 0.5) + (wide ? 13 : 11);
  const step = (at(low + 1) - at(low)) * 1;
  const big = Math.min(wide ? 13 : 9.5, row * 0.2);
  const owner = new Map<number, number>();
  let mark = 0;
  rows.forEach(({ was, now, maker }, i) => {
    const ink = inkOf(maker);
    const y = lane(i);
    const put = (value: number, r: number, on: Rgb, when: number) => {
      owner.set(mark, i);
      sheet.put(mark, {
        ...{ x: at(value), y, r, on, off: EMPTY, hollow: true },
        ...{ when, lag: i / rows.length },
      });
      mark += 1;
    };
    const begins = 0.08 + i * 0.07;
    put(was, big, dim(ink, 0.55), begins);
    const way = Math.sign(now - was);
    for (let k = 1; k < Math.abs(now - was); k += 1)
      if (
        Math.abs(at(was + way * k) - at(was)) > big + 2 &&
        Math.abs(at(was + way * k) - at(now)) > big + 2
      )
        put(was + way * k, step * 0.36, ink, begins + 0.06 + k * 0.015);
    // The two can lie on one place: the later one stands over the earlier.
    put(now, big, ink, begins + 0.22);
  });
  return {
    sheet,
    draw(pen, v, c) {
      for (let tick = low; tick <= 100; tick += 20) {
        pen.line(
          [
            [at(tick), plot.y + 22],
            [at(tick), plot.y + plot.h],
          ],
          RULE,
          { alpha: v },
        );
        pen.say(`${tick}%`, at(tick), plot.y + 14, {
          ...{ size: 12.5, alpha: v },
          align: tick === 100 ? "right" : tick === low ? "left" : "center",
        });
      }
      rows.forEach(({ name, maker, test, was, now }, i) => {
        const alpha = span(v, 0.5 + i * 0.03, 0.75 + i * 0.03);
        const y = lane(i) - big - (wide ? 12 : 9);
        const size = wide ? 15 : 13;
        const diff = `${now > was ? "+" : "−"}${Math.abs(now - was).toFixed(1)}`;
        const right = pen.wide(diff, { size, weight: 640 });
        pen.icon(maker, plot.x, y - size * 0.34, size, alpha);
        fit(pen, `${test} · ${name}`, plot.x + size + 6, y, {
          ...{ size, weight: 500, ink: TEXT, alpha, plate: true },
          wide: plot.w - size - right - 22,
        });
        pen.say(diff, plot.x + plot.w, y, {
          ...{ size, weight: 640, ink: STRONG, align: "right", plate: true },
          alpha: alpha * span(c, 0.25 + i * 0.07, 0.4 + i * 0.07),
        });
      });
    },
    tell(mark) {
      const i = owner.get(mark);
      if (i === undefined) return null;
      const { name, maker, test, was, now } = rows[i];
      return {
        ...{ title: name, maker, url: twice.reports[1].url },
        lines: [
          test,
          ...[was, now].map(
            (value, k) =>
              `${dayWords(twice.reports[k].day!)}: ${value.toFixed(1)}%`,
          ),
        ],
      };
    },
  };
}

/* ---- Compare: the same six, in an easy test and a hard one ----------------- */
function version(room: Room, which: number): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.06;
  const order = ranked(which);
  const row = plot.h / order.length;
  const label = wide ? 30 : 25;
  // A hundred cells for a hundred points, in as many lines as make them large.
  const [{ p, deep }] = [2, 3, 4, 5]
    .map((deep) => ({
      deep,
      p: Math.min(
        plot.w / (100 / deep + 0.5),
        (row - label - 8) / ((deep - 1) * ROW + 1.155),
      ),
    }))
    .sort((a, b) => b.p - a.p);
  const top = (at: number) => plot.y + row * at;
  versions.rows.forEach((model, m) => {
    const at = order.indexOf(model);
    const score = Math.round(model.values[which]);
    for (let point = 0; point < 100; point += 1) {
      const [col, line] = [Math.floor(point / deep), point % deep];
      sheet.put(m * 100 + point, {
        x: plot.x + col * p + (line % 2 ? p : p / 2),
        y: top(at) + label + p * 0.577 + (deep - 1 - line) * p * ROW,
        r: p * 0.45,
        on: inkOf(model.maker),
        ...{ off: EMPTY, hollow: true },
        when: point < score ? 0.02 + (point / 100) * 0.6 + at * 0.03 : 9,
        lag: at / order.length,
      });
    }
  });
  return {
    sheet,
    draw(pen, v, c) {
      order.forEach(({ name, maker, values }, at) => {
        const alpha = span(v, 0.6 + at * 0.03, 0.85 + at * 0.03);
        const size = wide ? 17 : 14.5;
        const y = top(at) + label - 7;
        const share = ease(span(c, 0.02 + at * 0.03, 0.62 + at * 0.03));
        pen.say(`${at + 1}`, plot.x, y, { size, ink: MUTED, alpha });
        pen.icon(maker, plot.x + 18, y - size * 0.34, size + 1, alpha);
        pen.say(name, plot.x + 26 + size, y, {
          ...{ size, weight: 560, ink: STRONG, alpha },
        });
        pen.say(
          `${(values[which] * share).toFixed(1)}%`,
          plot.x + Math.min(plot.w, (100 / deep + 0.5) * p),
          y + 2,
          {
            ...{ size: size * 1.45, serif: true, ink: STRONG, alpha },
            align: "right",
          },
        );
      });
    },
    tell(mark) {
      const model = versions.rows[Math.floor(mark / 100)];
      return model
        ? {
            ...{ title: model.name, maker: model.maker },
            url: versions.report.url,
            lines: versions.tests.map(
              (test, i) => `${test}: ${model.values[i].toFixed(1)}%`,
            ),
          }
        : null;
    },
  };
}

/* ---- Lineage: a number's way back to its page ------------------------------ */
/** Cells round a middle, ring by ring. */
function ring(n: number, p: number) {
  const spots: { x: number; y: number }[] = [];
  const reach = Math.ceil(Math.sqrt(n / 2.6)) + 2;
  for (let line = -reach; line <= reach; line += 1)
    for (let col = -reach; col <= reach; col += 1)
      spots.push({ x: (col + (line & 1) / 2) * p, y: line * p * ROW });
  return spots
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))
    .slice(0, n);
}
export const [followed] = ranked(0);
export const steps = [
  {
    n: Math.round(followed.values[0]),
    of: 100,
    title: `${followed.values[0].toFixed(1)}%`,
    say: "The number you see",
  },
  {
    ...{ n: versions.rows.length, of: versions.rows.length },
    title: versions.tests[0],
    say: `The test: ${versions.rows.length} models sat it`,
  },
  {
    ...{ n: versions.report.numbers, of: versions.report.numbers },
    title: `${versions.report.name} report`,
    say: `${versions.report.numbers} numbers in one report`,
  },
  {
    ...{ n: 1, of: 1 },
    title: new URL(versions.report.url).hostname,
    say: `Its page, ${dayWords(versions.report.day!)}`,
  },
];
function path(room: Room): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.1;
  const row = plot.h / steps.length;
  const reach = Math.min(row * 0.42, wide ? 92 : 62);
  const x = plot.x + reach + 6;
  const y = (at: number) => plot.y + row * (at + 0.5);
  const p = (reach * 2) / 13.4;
  const owner = new Map<number, number>();
  let mark = 0;
  steps.forEach(({ n, of }, at) => {
    const big = of < 10 ? Math.min(p * 2.6, reach * 0.62) : p;
    const size = of === 1 ? reach * 1.1 : big;
    ring(of, size).forEach((spot, k) => {
      owner.set(mark, at);
      sheet.put(mark, {
        ...{ x: x + spot.x, y: y(at) + spot.y, r: size * 0.46 },
        on:
          k < n
            ? at === 0
              ? inkOf(followed.maker)
              : amber(0.4 + luck(mark) * 0.5)
            : EMPTY,
        ...{ off: EMPTY, hollow: true },
        when: k < n ? 0.02 + at * 0.24 + (k / of) * 0.14 : 9,
        lag: at / steps.length,
      });
      mark += 1;
    });
  });
  return {
    sheet,
    draw(pen, v, c) {
      const left = x + reach + (wide ? 34 : 20);
      steps.forEach(({ title, say }, at) => {
        const alpha =
          span(v, 0.6, 0.9) * lerp(0.4, 1, span(c, at * 0.24, at * 0.24 + 0.1));
        if (at) {
          const from = y(at - 1) + reach * 1.02;
          const to = y(at) - reach * 1.02;
          const share = span(c, at * 0.24 - 0.12, at * 0.24 + 0.02);
          pen.line(
            [
              [x, from],
              [x, to],
            ],
            AXIS,
            { width: 2, alpha: v, dash: [2, 5] },
          );
          pen.line(
            [
              [x, from],
              [x, to],
            ],
            CREAM,
            { width: 2.5, share },
          );
          if (share > 0 && share < 1)
            pen.cell(x, lerp(from, to, share), 5, CREAM);
        }
        const size = at ? (wide ? 24 : 19) : wide ? 60 : 46;
        fit(pen, title, left, y(at) + (at ? 0 : size * 0.16), {
          ...{ size, serif: true, ink: STRONG, alpha },
          wide: plot.x + plot.w - left,
        });
        fit(pen, say, left, y(at) + (at ? 22 : size * 0.16 + 24), {
          ...{ size: wide ? 16 : 14, ink: TEXT, alpha },
          wide: plot.x + plot.w - left,
        });
      });
    },
    tell(mark) {
      const at = owner.get(mark);
      if (at === undefined) return null;
      return {
        ...{ title: steps[at].title, maker: "", url: versions.report.url },
        lines: [steps[at].say],
      };
    },
  };
}

/* ---- Workflow: a job with a check in it ------------------------------------ */
export const stations = [
  { name: "Ask", say: "You say what you want" },
  { name: "Plan", say: "A model splits it into steps" },
  { name: "Route", say: "Each step gets a model that fits" },
  { name: "Do", say: "They work and write files" },
  { name: "Check", say: "Someone else tests the result" },
  { name: "Send", say: "Only now does it leave" },
] as const;
/** Where the work is at each moment: the check says no once, or not at all. */
export const routeOf = (refused: boolean) =>
  refused ? [0, 1, 2, 3, 4, 3, 4, 5] : [0, 1, 2, 3, 4, 5];
/** The station where someone else looks. */
const CHECK = 4;
function work(room: Room, refused: boolean): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.08;
  const route = routeOf(refused);
  const row = plot.h / stations.length;
  const r = Math.min(row * 0.33, wide ? 50 : 38);
  const loop = wide ? 74 : plot.w < 320 ? 26 : 44;
  const x = plot.x + r + loop;
  const y = (at: number) => plot.y + row * (at + 0.5);
  const leg = 0.86 / (route.length - 1);
  const small = 19;
  const p = (r * 2) / 5.4;
  let mark = 0;
  const owner = new Map<number, number>();
  stations.forEach((_, at) => {
    const first = route.indexOf(at) * leg + 0.02;
    const last = route.lastIndexOf(at) * leg + 0.02;
    ring(small, p).forEach((spot, k) => {
      owner.set(mark, at);
      sheet.put(mark, {
        ...{ x: x + spot.x, y: y(at) + spot.y, r: p * 0.46 },
        on: at === CHECK ? rgbOf("#ffe0c4") : amber(0.45 + luck(mark) * 0.4),
        ...{ off: EMPTY, hollow: true },
        when: (at === CHECK ? last : first) + (k / small) * 0.05,
        lag: at / stations.length,
      });
      mark += 1;
    });
  });
  const back = Array.from({ length: 25 }, (_, k) => {
    const s = k / 24;
    const out = Math.sin(Math.PI * s) ** 0.6 * loop * 0.85;
    return [x - r - 3 - out, lerp(y(CHECK), y(CHECK - 1), s)] as const;
  });
  return {
    sheet,
    draw(pen, v, c) {
      const now = clamp((c - 0.02) / leg, 0, route.length - 1);
      const [at, share] = [Math.floor(now), ease(clamp((now % 1) * 1.5 - 0.5))];
      for (let i = 0; i < stations.length - 1; i += 1)
        pen.line(
          [
            [x, y(i) + r + 4],
            [x, y(i + 1) - r - 4],
          ],
          AXIS,
          {
            ...{ width: 2, alpha: v, dash: [2, 5] },
          },
        );
      if (refused) pen.line(back, AXIS, { width: 2, alpha: v, dash: [2, 5] });
      for (let i = 0; i <= Math.min(at, route.length - 2); i += 1) {
        const [a, b] = [route[i], route[i + 1]];
        const s = i < at ? 1 : share;
        if (!s) continue;
        const line =
          b < a
            ? back
            : ([
                [x, y(a) + r + 4],
                [x, y(b) - r - 4],
              ] as const);
        pen.line(line, b < a ? "#ff8a78" : CREAM, { width: 3, share: s });
        if (i === at && s < 1) {
          const spot = line[Math.round(s * (line.length - 1))];
          const [px, py] = b < a ? spot : [x, lerp(line[0][1], line[1][1], s)];
          pen.cell(px, py, 6, b < a ? "#ff8a78" : CREAM);
        }
      }
      const said =
        refused && now >= CHECK - 0.1 && now < CHECK + 1.6 ? CHECK : -1;
      stations.forEach(({ name, say }, i) => {
        const here = route[Math.round(now)] === i;
        const alpha =
          span(v, 0.6, 0.9) * (route.slice(0, at + 1).includes(i) ? 1 : 0.5);
        const left = x + r + (wide ? 30 : 18);
        const size = wide ? 28 : 23;
        // On a phone on its side there is one line for each.
        const low = row < 54;
        pen.say(name, left, y(i) + (low ? size * 0.32 : -1), {
          ...{ size, serif: true, ink: here ? CREAM : STRONG, alpha },
        });
        fit(
          pen,
          said === i ? "It says no, and sends it back" : say,
          left + (low ? 78 : 0),
          y(i) + (low ? size * 0.28 : 22),
          {
            ...{ size: wide ? 16 : plot.w < 320 ? 13 : 14, alpha },
            ink: said === i ? "#ff9d8d" : TEXT,
            wide: plot.x + plot.w - left - (low ? 78 : 0),
          },
        );
      });
    },
    tell(mark) {
      const at = owner.get(mark);
      return at === undefined
        ? null
        : { title: stations[at].name, maker: "", lines: [stations[at].say] };
    },
  };
}

/* ---- Scenario: your own limit ----------------------------------------------- */
/** Where the limit stands at a moment of the clock. */
export const limitAt = (c: number) =>
  Math.round(lerp(LIMITS[0], LIMITS[1], ease(span(c, 0.08, 0.92))));
function limit(room: Room): Scene {
  const { plot, wide } = room;
  const sheet = new Sheet();
  sheet.turn = 0.04;
  const { rows } = attacks;
  const head = 34;
  const row = (plot.h - head) / rows.length;
  const names = wide ? 200 : clamp(plot.w * 0.37, 128, 140);
  const [x0, x1] = [plot.x + names, plot.x + plot.w - (wide ? 58 : 42)];
  const at = (value: number) => x0 + (value / LIMITS[0]) * (x1 - x0);
  // A column of cells stands for one point, or for more where that would
  // make them too small to see.
  const per = [1, 2, 4].find((n) => at(n) - at(0) >= 5.5) ?? 4;
  const p = at(per) - at(0);
  const lines = clamp(Math.floor((row * 0.64 - p * 0.3) / (p * ROW)), 1, 4);
  const y = (i: number) => plot.y + head + row * (i + 0.5);
  /** The moment the limit passes a value. */
  const passes = (value: number) => {
    let [a, b] = [0, 1];
    for (let k = 0; k < 24; k += 1) {
      const c = (a + b) / 2;
      const now = lerp(LIMITS[0], LIMITS[1], ease(span(c, 0.08, 0.92)));
      if (now > value) a = c;
      else b = c;
    }
    return a;
  };
  const owner = new Map<number, number>();
  let mark = 0;
  rows.forEach(({ maker, values: [value] }, i) => {
    const out = value > LIMITS[1] ? passes(value) : 9;
    const end = Math.max(1, Math.round(value / per));
    for (let point = 0; point < end; point += 1)
      for (let line = 0; line < lines; line += 1) {
        owner.set(mark, i);
        sheet.put(mark, {
          x: x0 + point * p + (line % 2 ? p : p / 2),
          y: y(i) + (line - (lines - 1) / 2) * p * ROW,
          r: p * 0.45,
          ...{ on: OUT, off: inkOf(maker), when: out + point * per * 0.0004 },
          lag: i / rows.length,
        });
        mark += 1;
      }
  });
  return {
    sheet,
    draw(pen, v, c) {
      const now = lerp(LIMITS[0], LIMITS[1], ease(span(c, 0.08, 0.92)));
      for (const tick of [0, 20, 40, 60])
        pen.say(`${tick}%`, at(tick), plot.y + 12, {
          ...{ size: 12.5, align: "center", ink: SUBTLE },
          alpha: v * span(Math.abs(at(now) - at(tick)), 28, 38),
        });
      const x = at(now);
      pen.line(
        [
          [x, plot.y + 20],
          [x, plot.y + plot.h],
        ],
        CREAM,
        {
          ...{ width: 2, alpha: v },
        },
      );
      rows.forEach(({ name, maker, values: [value] }, i) => {
        const stays = value <= now;
        const alpha = span(v, 0.55, 0.85) * (stays ? 1 : 0.42);
        const size = wide ? 15 : 13;
        pen.icon(maker, plot.x, y(i), size, alpha);
        fit(pen, name, plot.x + size + 7, y(i) + size * 0.35, {
          ...{ size, weight: stays ? 580 : 450, ink: stays ? STRONG : MUTED },
          ...{ alpha, wide: names - size - 14 },
        });
        pen.say(
          percent(value),
          at(Math.max(per, value)) + p / 2 + 7,
          y(i) + size * 0.35,
          {
            ...{ size, weight: 580, ink: stays ? STRONG : MUTED, alpha },
            plate: Math.abs(at(value) + p / 2 + 24 - at(now)) < 34,
          },
        );
      });
      pen.say(`${Math.round(now)}%`, x, plot.y + 13, {
        ...{ size: 15, weight: 660, align: "center", ink: CREAM, alpha: v },
      });
    },
    date: (c) => `${within(limitAt(c))} of ${rows.length} left`,
    tell(mark) {
      const i = owner.get(mark);
      if (i === undefined) return null;
      const { name, maker, values } = rows[i];
      return {
        ...{ title: name, maker, url: attacks.report.url },
        lines: [`${values[0]}% of the attacks got through`],
      };
    },
  };
}

export interface Asked {
  /** The check in the workflow says no the first time. */
  refused: boolean;
}
export function proofScene(id: ProofId, room: Room, asked: Asked): Scene {
  switch (id) {
    case "field":
      return field(room);
    case "origins":
      return origins(room);
    case "absence":
      return absence(room);
    case "twice":
      return again(room);
    case "version-1":
    case "version-2":
      return version(room, Number(id.slice(-1)) - 1);
    case "path":
      return path(room);
    case "work":
      return work(room, asked.refused);
    case "limit":
      return limit(room);
  }
}
