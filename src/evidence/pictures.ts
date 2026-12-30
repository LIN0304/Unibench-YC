/*
 * Four pictures for the Evidence page. One small cell is one test, and it is
 * the same cell in the first and the third; the second follows one number to
 * where it was measured, and the last says what could not be got.
 */
import { CREAM, MUTED, RULE, STRONG, SUBTLE, TEXT, AXIS } from "../pulse/pen";
import type { Pen } from "../pulse/pen";
import { STRIDE, Sheet, clamp, ease, rgbOf, span } from "../pulse/sheet";
import type { Rgb } from "../pulse/sheet";
import { PAD } from "../pulse/CellStage";
import type { Picture, Room, Told } from "../pulse/CellStage";
import { comb } from "../space/comb";
import {
  checked,
  heaps,
  limits,
  proofCounts,
  proofs,
  scored,
  named,
  whys,
} from "./facts";
import type { Trail } from "./facts";

export type SceneId = "sure" | "trail" | "scores" | "limits";
const ROW = Math.sqrt(3);
const EMPTY: Rgb = [58, 49, 42];

const paint = (proof: number, when: number) => {
  const { ink, empty } = proofs[proof];
  // One that no page stands behind never fills.
  return empty
    ? { on: rgbOf(ink), off: rgbOf(ink), hollow: true, when: 2 }
    : { on: rgbOf(ink), off: EMPTY, hollow: true, when };
};
const tellTest = (mark: number): Told | null => {
  const one = checked[mark];
  if (!one) return null;
  const { item, proof } = one;
  return {
    title: item.name,
    lines: [
      proofs[proof].word,
      scored.has(item.id)
        ? "Has a score"
        : named.has(item.id)
          ? "Named in a report"
          : "No report names it",
    ],
  };
};

/* ---- How sure: a hive with a hole, and a hand that goes round -------------- */
const HOLE = 5;
/** Which ring of the hive a cell stands in, 0 the middle one. */
const ringOf = (u: number, v: number, a: number) =>
  Math.round(
    Math.max(
      Math.abs(v) / (ROW * a),
      (Math.abs(u) + Math.abs(v) / ROW) / 2 / a,
    ),
  );
/** From the top, with the clock: 0 to 1. */
const roundOf = (u: number, v: number) =>
  (Math.atan2(u, -v) / (2 * Math.PI) + 1) % 1;
function ringed(count: number, a: number) {
  const cells: { u: number; v: number; turn: number }[] = [];
  for (let ring = HOLE; cells.length < count; ring += 1) {
    const all = comb((ring + 1) * 4 * a, (ring + 1) * 4 * a, a)
      .filter(({ u, v }) => ringOf(u, v, a) === ring)
      .map((cell) => ({ ...cell, turn: roundOf(cell.u, cell.v) }))
      .sort((p, q) => p.turn - q.turn);
    const left = count - cells.length;
    // The last ring is not full: its cells stand loose, all the way round.
    if (left < all.length)
      for (let i = 0; i < left; i += 1)
        cells.push(all[Math.floor((i * all.length) / left)]);
    else cells.push(...all);
  }
  return cells;
}
const RINGS = 14;
function sureOf({ w, h, wide }: Room): Picture {
  const sheet = new Sheet();
  sheet.turn = 0.02;
  const a = Math.min(
    w / ((RINGS * 2 + 1.4) * 2),
    h / (RINGS * 2 * ROW + 2.6),
    15,
  );
  const [x, y] = [w / 2, h / 2];
  const cells = ringed(checked.length, a);
  for (const [i, { proof }] of checked.entries()) {
    const { u, v, turn } = cells[i];
    sheet.put(i, {
      ...{ x: x + u, y: y + v, r: a * 0.94, lag: turn },
      // The last one has turned over before the clock ends.
      ...paint(proof, turn * 0.96),
    });
  }
  const opened = cells
    .slice(0, proofCounts[0])
    .map(({ turn }) => turn)
    .sort((p, q) => p - q);
  const inner = HOLE * 2 * a * 0.86 - a;
  const outer = (RINGS + 0.7) * 2 * a;
  return {
    ...{ h, sheet, labels: [], tell: tellTest, clock: [900, 4300] },
    over(pen, v, c) {
      const count = opened.filter((turn) => turn * 0.96 <= c).length;
      const size = Math.min(wide ? 84 : 54, inner * 0.92);
      pen.say(String(count), x, y + size * 0.24, {
        ...{ size, serif: true, ink: STRONG, align: "center", alpha: v },
      });
      if (inner > 40)
        pen.say("opened", x, y + size * 0.24 + (wide ? 28 : 19), {
          ...{ size: wide ? 18 : 14, weight: 500, ink: MUTED, align: "center" },
          alpha: v,
        });
      if (c <= 0 || c >= 1) return;
      // The hand that checks them one after another.
      const [s, k] = [Math.sin(c * 2 * Math.PI), Math.cos(c * 2 * Math.PI)];
      pen.line(
        [
          [x + s * inner, y - k * inner],
          [x + s * outer, y - k * outer],
        ],
        CREAM,
        { width: 2, alpha: v },
      );
    },
  };
}

/* ---- One number, followed home --------------------------------------------- */
const RUNNERS = 26;
function trailOf({ w, h, wide }: Room, trail: Trail): Picture {
  const sheet = new Sheet();
  const { stops, model } = trail;
  const pace = Math.min(wide ? 138 : 104, h / (stops.length + 0.35));
  const top = (h - pace * (stops.length + 0.35)) / 2 + pace * 0.72;
  const big = Math.min(wide ? 40 : 28, pace * 0.36);
  const small = big * 0.62;
  const x = wide ? Math.max(big + 8, w / 2 - 250) : big + 6;
  const spot = (i: number) => top + i * pace;
  const at = (i: number) => i / stops.length;
  for (const [i] of stops.entries())
    sheet.put(i, {
      ...{ x, y: spot(i), r: i ? small : big, lag: i / stops.length },
      ...{ on: rgbOf(i ? "#5a4c42" : "#f26a1b"), off: EMPTY, hollow: true },
      when: at(i),
    });
  const first = 20;
  for (let k = 0; k < RUNNERS; k += 1)
    sheet.put(first + k, {
      ...{ x, y: spot(stops.length - 1), r: 0.01, lag: k / RUNNERS },
      on: rgbOf("#f26a1b"),
    });
  const tx = x + big + (wide ? 34 : 20);
  const r = wide ? 5 : 3.8;
  const long = spot(stops.length - 1) - spot(0);
  return {
    ...{ h, sheet, labels: [], clock: [700, 3300] },
    tell: (mark) =>
      stops[mark]
        ? {
            title: stops[mark].is,
            lines: [stops[mark].what, stops[mark].more ?? ""].filter(Boolean),
          }
        : null,
    under(pen, v, c) {
      const points = [
        [x, spot(0)],
        [x, spot(stops.length - 1)],
      ] as const;
      pen.line(points, RULE, { width: 2, alpha: v });
      pen.line(points, AXIS, {
        width: 2,
        alpha: v,
        share: clamp(c * (stops.length / (stops.length - 1))),
      });
    },
    over(pen, v, c) {
      for (const [i, { what, is, more }] of stops.entries()) {
        const come = ease(span(c, at(i), at(i) + 0.14)) * v;
        const slide = (1 - come) * 16;
        const y = spot(i);
        if (!i) {
          const size = Math.min(wide ? 104 : 74, pace * 0.86);
          const under = y + size * 0.33;
          pen.say(is, tx + slide - 3, under, {
            ...{ size, serif: true, ink: STRONG, alpha: come },
          });
          // The name takes the room the number leaves, on two lines if need be.
          const from = tx + pen.wide(is, { size, serif: true }) + 12;
          const letters = wide ? 19 : 16;
          const lines = folded(pen, more ?? "", w - from - 8, letters);
          for (const [k, line] of lines.entries())
            pen.say(
              line,
              from + slide,
              under - (lines.length - 1 - k) * letters * 1.24,
              { size: letters, weight: 560, ink: TEXT, alpha: come },
            );
          pen.icon(model.maker, x - big * 0.6, y, big * 1.2, come);
          continue;
        }
        const size = wide ? 25 : 19;
        pen.say(String(i), x, y + small * 0.34, {
          ...{ size: small * 0.94, weight: 600, ink: TEXT, align: "center" },
          alpha: come,
        });
        if (pace < 56) {
          // A phone on its side: one line for each.
          const line = `${what}: ${is}`;
          const size = Math.min(15, (w - tx) / (line.length * 0.54));
          pen.say(line, tx + slide, y + 5, {
            ...{ size, weight: 500, ink: TEXT, alpha: come },
          });
          continue;
        }
        pen.say(what, tx + slide, y - size * 0.62, {
          ...{ size: wide ? 15 : 13, ink: SUBTLE, alpha: come },
        });
        pen.say(is, tx + slide, y + size * 0.42, {
          ...{ size, weight: 560, ink: STRONG, alpha: come },
        });
        const words = folded(pen, more ?? "", w - tx - 4, wide ? 16 : 14);
        // As many lines as there is room for above the next stop.
        const step = wide ? 24 : 19;
        const fit = Math.max(1, Math.floor((pace - size * 1.04 - 14) / step));
        const lines = words.slice(0, fit);
        if (words.length > fit)
          lines[fit - 1] = `${lines[fit - 1].replace(/[.,]$/, "")} …`;
        for (const [k, line] of lines.entries())
          pen.say(line, tx + slide, y + size * 0.42 + step * (k + 1), {
            ...{ size: wide ? 16 : 14, ink: MUTED, alpha: come },
          });
      }
    },
    // From where it was measured up to the number, again and again.
    live(seconds, data) {
      for (let k = 0; k < RUNNERS; k += 1) {
        const t = (k / RUNNERS + seconds * 0.07) % 1;
        const y = spot(stops.length - 1) - t * long;
        const near = Math.min(
          ...stops.map((_, i) => Math.abs(y - spot(i)) - (i ? small : big)),
        );
        data.set(
          [x + PAD.x, y + PAD.y, r * clamp(near / 6)],
          (first + k) * STRIDE,
        );
      }
    },
  };
}
/** Words on as few lines as they need. */
function folded(pen: Pen, text: string, room: number, size: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && pen.wide(next, { size }) > room) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/* ---- Which have a score ------------------------------------------------------ */
function scoresOf({ w, h, wide }: Room): Picture {
  const sheet = new Sheet();
  sheet.turn = 0.02;
  const foot = wide ? 104 : 88;
  const gap = wide ? 34 : 14;
  const room = (w - gap * (heaps.length - 1)) / heaps.length;
  const most = Math.max(...heaps.map(({ marks }) => marks.length));
  let [a, across] = [wide ? 12 : 9, 1];
  for (; a > 2; a -= 0.1) {
    across = Math.floor((room - a) / (2 * a));
    if (Math.ceil(most / across) * ROW * a + a <= h - foot) break;
  }
  const tall = Math.ceil(most / across) * ROW * a + a;
  const ground = (h - foot - tall) / 2 + tall;
  const left = (i: number) =>
    i * (room + gap) + (room - (across * 2 + 1) * a) / 2;
  for (const [i, { marks }] of heaps.entries())
    for (const [k, mark] of marks.entries()) {
      const row = Math.floor(k / across);
      sheet.put(mark, {
        x: left(i) + a + (k % across) * 2 * a + (row % 2 ? a : 0),
        y: ground - a - row * ROW * a,
        r: a * 0.94,
        // They fall in, the lowest first.
        lag: clamp((row * ROW * a) / tall) * 0.9 + (k % 3) * 0.03,
        ...paint(checked[mark].proof, -1),
      });
    }
  return {
    ...{ h, sheet, labels: [], tell: tellTest },
    under(pen, v) {
      for (const [i] of heaps.entries())
        pen.line(
          [
            [left(i), ground + 4],
            [left(i) + (across * 2 + 1) * a, ground + 4],
          ],
          AXIS,
          { width: 1.5, share: v },
        );
    },
    over(pen, v) {
      for (const [i, { word, marks }] of heaps.entries()) {
        const x = left(i);
        const size = wide ? 54 : 38;
        pen.say(
          String(Math.round(marks.length * ease(clamp(v * 1.05)))),
          x,
          ground + size * 0.98,
          { size, serif: true, ink: STRONG, alpha: v },
        );
        const letters = wide ? 17 : 14;
        for (const [k, line] of folded(pen, word, room - 2, letters).entries())
          pen.say(
            line,
            x,
            ground + size * 0.98 + (wide ? 25 : 20) + k * letters * 1.25,
            { size: letters, weight: 500, ink: MUTED, alpha: v },
          );
      }
    },
  };
}

/* ---- What could not be got ---------------------------------------------------- */
const mix = (hex: string, share: number): Rgb => {
  const ground = [20, 15, 12];
  const [r, g, b] = rgbOf(hex).map((part, i) =>
    Math.round(ground[i] + (part - ground[i]) * share),
  );
  return [r, g, b];
};
function limitsOf({ w, h, wide }: Room): Picture {
  const sheet = new Sheet();
  const across = w / h > 1.25 ? 4 : 3;
  const rows = Math.ceil(limits.length / across);
  const a = Math.min(
    w / (across * 2 + 1.1),
    h / ((rows - 1) * ROW + 2.42),
    wide ? 96 : 76,
  );
  const left = (w - (across * 2 + 1) * a) / 2;
  const top = (h - ((rows - 1) * ROW + 2 * 1.155) * a) / 2;
  const spots = limits.map((_, i) => {
    const row = Math.floor(i / across);
    return {
      x: left + a + (i % across) * 2 * a + (row % 2 ? a : 0),
      y: top + 1.155 * a + row * ROW * a,
    };
  });
  for (const [i, { why }] of limits.entries())
    sheet.put(i, {
      ...{ ...spots[i], r: a * 0.955, lag: i / limits.length },
      on: mix(whys[why].ink, 0.34),
    });
  return {
    ...{ h, sheet, labels: [] },
    tell: (mark) =>
      limits[mark]
        ? { title: limits[mark].short, lines: [limits[mark].line] }
        : null,
    over(pen, v, _, held) {
      for (const [i, { short, why }] of limits.entries()) {
        const { x, y } = spots[i];
        const mine = clamp(v * 2 - i / limits.length);
        edge(pen, x, y, a * 0.9, held === i ? STRONG : whys[why].ink, mine);
        const size = clamp(a * 0.27, 12.5, 20);
        // Too small for words: a number, and the words when it is pressed.
        const lines =
          a < 42 ? [String(i + 1)] : folded(pen, short, a * 1.55, size);
        for (const [k, line] of lines.entries())
          pen.say(
            line,
            x,
            y + (k - (lines.length - 1) / 2) * size * 1.2 + size * 0.34,
            { size, weight: 560, ink: STRONG, align: "center", alpha: mine },
          );
      }
    },
  };
}
function edge(
  pen: Pen,
  x: number,
  y: number,
  r: number,
  ink: string,
  share: number,
) {
  const points = Array.from({ length: 7 }, (_, k) => {
    const turn = (k * Math.PI) / 3 - Math.PI / 2;
    return [
      x + Math.cos(turn) * r * 1.155,
      y + Math.sin(turn) * r * 1.155,
    ] as const;
  });
  pen.line(points, ink, { width: 1.75, share });
}

export function pictureOf(id: SceneId, room: Room, trail: Trail): Picture {
  if (id === "sure") return sureOf(room);
  if (id === "trail") return trailOf(room, trail);
  return id === "scores" ? scoresOf(room) : limitsOf(room);
}
