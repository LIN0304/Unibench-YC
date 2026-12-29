/*
 * The larger pictures: a test being taken, a globe, a flower of skills and
 * streams that run into the catalog. Same rule as figures.ts: every mark
 * that can be pointed at is one real record, and a picture at rest is true
 * without its motion.
 */
import { EMBER_RAMP, GLOW, LINE_MARK, MISSING } from "../lib/inks";
import { placeNames } from "../lib/placeNames";
import { traceHex } from "../space/comb";
import {
  blank,
  count,
  nameAt,
  naming,
  ping,
  put,
  rest,
  rows,
  textWidth,
} from "./figures";
import type { Draw, Group } from "./figures";
import type { StoryGo } from "./types";
import { clamp, ease, hash } from "./flight";

const TURN = Math.PI * 2;
/** Cells that stand for questions, before anyone has answered them. */
const ASKED = GLOW[4];
/** A part of a point fills this much of its cell's height when it is whole. */
export const PART = 0.76;

export interface Run {
  /** The model's own cell: the published result. */
  index: number;
  /** That result, 0 to 100, and as the report prints it. */
  score: number;
  value: string;
  model: string;
  test: string;
}

/**
 * A test being taken. A hundred cells leave the test, pass through the model
 * and land as points won (filled) or lost (hollow), up to the published
 * score. A cell is one point in a hundred, not a question of its own.
 */
export const run =
  ({ index, score, value, model, test }: Run): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    // The height of the score, as the stylesheet sets it.
    const said = Math.min(76, Math.max(38, area.W * 0.06));
    const down = area.phone;
    const pitch = down
      ? Math.min((area.h * 0.33) / 10, 18)
      : Math.min((area.h - said - 24) / 10, (area.w * 0.31) / 10, 40);
    const wide = pitch * 10;
    const gate = down ? pitch * 3.4 : Math.min(96, pitch * 3.2);
    const middle = down ? area.x + wide / 2 : area.y + (area.h - said - 24) / 2;
    const spot = (share: number): [number, number] =>
      down
        ? [middle, area.y + wide / 2 + (area.h - wide) * share]
        : [area.x + wide / 2 + (area.w - wide) * share, middle];
    const [from, at, to] = [spot(0), spot(0.5), spot(1)];
    const tile = pitch * 0.86;
    /** The place of one of the hundred in its honeycomb, ten by ten. */
    const seat = (column: number, row: number): [number, number] => [
      (column - 4.5) * pitch * 0.9,
      (row - 4.5 + (column % 2 ? 0.25 : -0.25)) * pitch,
    ];
    const cell = (
      ink: CanvasRenderingContext2D,
      x: number,
      y: number,
      high: number,
    ) => {
      ink.beginPath();
      traceHex(ink, x, y, high / 2);
    };

    const whole = Math.floor(score);
    const part = score - whole;
    const won = whole + (part ? 1 : 0);
    let [good, bad] = [0, won];
    const tiles = Array.from({ length: 100 }, (_, i) => {
      const right = (i * 37 + 11) % 100 < won;
      const slot = right ? good++ : bad++;
      return {
        right,
        // The last point won is only partly there: 59.3 fills 0.3 of it.
        share: right && slot === won - 1 && part ? part : 1,
        x: from[0] + seat(i % 10, Math.floor(i / 10))[0],
        y: from[1] + seat(i % 10, Math.floor(i / 10))[1],
        toX: to[0] + seat(slot % 10, 0)[0],
        toY: to[1] + seat(slot % 10, 9 - Math.floor(slot / 10))[1],
        leaves: 0.03 + i * 0.0074,
      };
    });
    const TRIP = 0.2;

    figure.spots.fill(0);
    for (let i = 0; i < n; i += 1) put(figure, i, at[0], at[1], 0, 0);
    put(figure, index, at[0], at[1], gate);
    figure.mark = index;
    figure.scene = {
      seconds: 4.2,
      move: (t, out) => {
        const busy = Math.sin(Math.PI * clamp((t - 0.08) / 0.84));
        out[index * 4 + 2] *= 1 + 0.07 * busy * Math.abs(Math.sin(t * 150));
      },
    };
    figure.under = (ink, { fade, t, color, seconds, solid, glow }) => {
      const ink100 = color(index);
      // The belt: from the test, through the model, to the points.
      ink.strokeStyle = LINE_MARK;
      fade(0.8);
      ink.lineWidth = 1;
      ink.setLineDash([4, 7]);
      ink.lineDashOffset = t < 1 ? -seconds * 60 : 0;
      ink.beginPath();
      for (const shift of [-1, 1]) {
        const off = shift * tile;
        const edge = wide / 2 + 10;
        for (const [a, b] of [
          [from, at],
          [at, to],
        ]) {
          const [e1, e2] = [a === at ? gate : edge, b === at ? gate : edge];
          if (down) {
            ink.moveTo(a[0] + off, a[1] + e1);
            ink.lineTo(b[0] + off, b[1] - e2);
          } else {
            ink.moveTo(a[0] + e1, a[1] + off);
            ink.lineTo(b[0] - e2, b[1] + off);
          }
        }
      }
      ink.stroke();
      ink.setLineDash([]);
      ink.lineDashOffset = 0;
      for (const [i, q] of tiles.entries()) {
        const u = clamp((t - q.leaves) / TRIP);
        if (u > 0) {
          fade(0.5);
          ink.fillStyle = LINE_MARK;
          cell(ink, q.x, q.y, 4);
          ink.fill();
        }
        if (u < 0.5) {
          const s = ease(u * 2);
          const bow = Math.sin(Math.PI * s) * pitch * 3 * (hash(i) - 0.5);
          const x = q.x + (at[0] - q.x) * s + (down ? bow : 0);
          const y = q.y + (at[1] - q.y) * s + (down ? 0 : bow);
          const size = tile * (1 - 0.35 * s);
          solid(x, y, size, ASKED);
          continue;
        }
        const s = 1 - (2 - u * 2) ** 3;
        const bow =
          Math.sin(Math.PI * s) * pitch * 2.4 * (hash(i, 0.754877) - 0.5);
        const x = at[0] + (q.toX - at[0]) * s + (down ? bow : 0);
        const y = at[1] + (q.toY - at[1]) * s + (down ? 0 : bow);
        if (!q.right) solid(x, y, tile, MISSING, { alpha: 0.8, hollow: true });
        else if (q.share < 1) {
          // As much of the cell's face as was won of its point.
          solid(x, y, tile, ink100, { hollow: true });
          solid(x, y, tile * PART * Math.sqrt(q.share), ink100);
        } else solid(x, y, tile, ink100);
        // A point just won lights up once.
        const fresh = 1 - (t - q.leaves - TRIP * 0.8) / 0.05;
        if (q.right && t < 1 && fresh > 0 && fresh <= 1)
          glow(x, y, tile * 2, EMBER_RAMP[1], fresh);
      }
    };
    figure.over = (ink, { fade, t }) => {
      if (t >= 1) return;
      const beat = (t - 0.1) / 0.055;
      for (let r = 0; r < 2; r += 1)
        if (t > 0.12 && t < 0.88)
          ping(ink, fade, at[0], at[1], gate + 9, (beat + r / 2) % 1, {
            reach: 0.7,
            cell: true,
          });
      ping(ink, fade, to[0], to[1], wide, (t - 0.94) / 0.06, {
        reach: 0.12,
        cell: true,
      });
    };

    const say = (
      [x, y]: readonly [number, number],
      high: number,
      text: string,
      value?: string,
      at?: number,
    ) => {
      const side = x + wide / 2 + 18;
      figure.labels.push({
        x: down ? side : x,
        y: down ? y : y + high / 2 + (value ? said / 2 + 12 : 40),
        align: down ? "start" : "middle",
        max: down ? area.x + area.w - side : area.w * 0.32,
        text,
        value,
        at,
        tone: value ? "score" : "item",
        members: value ? [index] : undefined,
      });
    };
    say(from, wide, test);
    say(at, down ? wide : gate, model);
    say(to, wide, "", value, 0.95);
    return figure;
  };

/** Every record a dot on one turning ball, each skill a belt of its own. */
export const globe =
  (order: readonly number[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const room = area.H - area.y;
    const cx = area.x + area.w / 2;
    const cy = area.y + room / 2;
    const R = Math.min(area.W * (area.phone ? 0.42 : 0.3), room * 0.42);
    const side = Math.min(area.phone ? 11 : 20, (R * 2.6) / Math.sqrt(n));
    let [turn, tilt] = [0, 0.42];
    const place = (y: number, a: number) => {
      const flat = Math.sqrt(1 - y * y);
      const [x, z] = [flat * Math.cos(a + turn), flat * Math.sin(a + turn)];
      const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
      const deep = y * st + z * ct;
      const m = 1 / (1 - 0.2 * deep);
      return [cx + x * R * m, cy + (y * ct - z * st) * R * m, (deep + 1) / 2];
    };
    figure.live = (seconds, out, lean) => {
      turn = seconds * 0.17 + (lean?.x ?? 0) * 0.8;
      tilt = 0.42 + (lean?.y ?? 0) * 0.45;
      order.forEach((index, i) => {
        const [x, y, near] = place(1 - (2 * i + 1) / n, i * 2.399963);
        out[index * 4] = x;
        out[index * 4 + 1] = y;
        out[index * 4 + 2] = side * (0.45 + 0.75 * near);
        out[index * 4 + 3] = 0.16 + 0.84 * near ** 1.6;
      });
    };
    figure.live(0, figure.spots);
    // Its circles of latitude, and a ring around it.
    figure.under = (ink, { fade }) => {
      ink.strokeStyle = LINE_MARK;
      ink.lineWidth = 1;
      fade(0.4);
      ink.beginPath();
      for (const y of [-0.8, -0.4, 0, 0.4, 0.8])
        for (let a = 0; a <= 48; a += 1) {
          const [px, py] = place(y, (a / 48) * TURN);
          if (a) ink.lineTo(px, py);
          else ink.moveTo(px, py);
        }
      ink.stroke();
      ink.beginPath();
      ink.ellipse(cx, cy, R * 1.34, R * (0.2 + tilt * 0.3), -0.3, 0, TURN);
      ink.stroke();
    };
    return rest(figure, area);
  };

/** The largest in the middle, and the others to its left and right in turn. */
const domed = <T>(items: readonly T[]) =>
  items.reduce<T[]>(
    (all, item, i) => (i % 2 ? [item, ...all] : [...all, item]),
    [],
  );

/** A rising sun: one ray per group, as long as the group is large. */
export const petals =
  (all: readonly Group[]): Draw =>
  (area, n) => {
    const groups = domed(all);
    const said = (g: Group) => g.value ?? count(g.members.length);
    const words = Math.max(
      ...groups.map((g) => textWidth(`${g.label} ${said(g)}`)),
    );
    const high = area.h - 44;
    // No room for names all around: the same groups as rows.
    if (area.phone || Math.min(high, area.w / 2 - words - 24) < 170)
      return rows(all)(area, n);
    const figure = blank(n);
    const [cx, cy] = [area.x + area.w / 2, area.y + area.h - 16];
    const slice = TURN / 2 / groups.length;
    const turnOf = (g: number) => slice * (g + 0.5) - TURN / 2;
    const core = high * 0.19;
    // Every ray ends inside the room, with its name beyond its tip.
    const fits = (tip: number, g: number) =>
      Math.abs(Math.sin(turnOf(g))) * tip <= high &&
      Math.abs(Math.cos(turnOf(g))) * tip + words + 12 <= area.w / 2;
    let pitch = 26;
    let tips: number[] = [];
    let at: { index: number; far: number; turn: number }[] = [];
    for (; pitch > 4; pitch -= 0.25) {
      at = [];
      tips = groups.map((group, g) => {
        const middle = turnOf(g);
        let far = core;
        for (let i = 0; i < group.members.length; far += pitch) {
          const fit = Math.max(1, Math.floor((slice * 0.86 * far) / pitch));
          const here = Math.min(fit, group.members.length - i);
          for (let c = 0; c < here; c += 1)
            at.push({
              index: group.members[i + c],
              far,
              turn: middle + ((c - (here - 1) / 2) * pitch) / far,
            });
          i += here;
        }
        return far;
      });
      if (tips.every(fits)) break;
    }
    // It opens and closes a little, from the middle outwards.
    figure.live = (seconds, out) => {
      for (const { index, far, turn } of at) {
        const wave = Math.sin(seconds * 1.5 - far * 0.03);
        const r = far + (wave - 1) * 3.5;
        const a = turn + 0.025 * Math.sin(seconds * 0.6);
        out[index * 4] = cx + r * Math.cos(a);
        out[index * 4 + 1] = cy + r * Math.sin(a);
        out[index * 4 + 2] = pitch * (0.7 + 0.1 * wave);
        out[index * 4 + 3] = 1;
      }
    };
    figure.live(0, figure.spots);
    groups.forEach((group, g) => {
      const a = turnOf(g);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const out = tips[g] + 4;
      figure.labels.push({
        x: cx + c * out,
        y: cy + s * out - (Math.abs(c) < 0.2 ? 8 : 0),
        align: Math.abs(c) < 0.2 ? "middle" : c > 0 ? "start" : "end",
        text: group.label,
        value: said(group),
        go: group.go,
        members: group.members,
      });
    });
    return rest(figure, area);
  };

/** Streams: every group runs from its name into the catalog, and on. */
export const rivers =
  (groups: readonly Group[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const high = area.h / groups.length;
    const said = groups.map((g) => `${g.label} ${count(g.members.length)}`);
    const name = naming(said, area, high);
    const left = area.x + name.names;
    const end = area.x + area.w - (area.phone ? 24 : 76);
    const mouth = area.y + area.h / 2;
    const length = end - left;
    let pitch = area.phone ? 13 : 22;
    let deep: number[] = [];
    for (; pitch > 2.4; pitch -= 0.2) {
      deep = groups.map((g) =>
        Math.ceil(g.members.length / Math.floor(length / (pitch * 1.12))),
      );
      if (deep.every((d) => d * pitch <= (high - name.above) * 0.86)) break;
    }
    // Names above their streams need the first half to themselves.
    const turn = name.above ? 0.5 : 0.25;
    const banks = groups.map((group, g) => ({
      y: area.y + high * (g + 0.5) + name.above / 2,
      to:
        mouth + ((g + 0.5) / groups.length - 0.5) * Math.min(area.h * 0.2, 90),
      long: Math.ceil(group.members.length / deep[g]),
    }));
    figure.live = (seconds, out) =>
      groups.forEach((group, g) => {
        const { y, to, long } = banks[g];
        group.members.forEach((index, i) => {
          const lane = i % deep[g];
          const u =
            ((Math.floor(i / deep[g]) + (lane % 2) / 2) / long +
              seconds * 0.028 +
              hash(g)) %
            1;
          const bend = ease(clamp((u - turn) / (0.97 - turn)));
          const off = (lane - (deep[g] - 1) / 2) * pitch;
          out[index * 4] = left + length * u;
          out[index * 4 + 1] = y + (to - y) * bend + off * (1 - 0.72 * bend);
          out[index * 4 + 2] = pitch * 0.76 * (1 - 0.35 * bend);
          out[index * 4 + 3] = 0.12 + 0.88 * Math.min(1, u * 12, (1 - u) * 9);
        });
      });
    figure.live(0, figure.spots);
    // Where they all arrive: the company mark.
    const unit = area.phone ? 12 : 26;
    figure.under = (_, { seconds, moves, solid, glow }) => {
      glow(end, mouth, unit * 5, EMBER_RAMP[2], 0.5);
      for (const [i, t] of [0, 3, 6, 7, 8, 5, 2].entries()) {
        const beat = moves ? Math.sin(seconds * 2.4 - i * 0.7) : 1;
        solid(
          end + unit * 0.65 + ((t % 3) - 1.5) * unit,
          mouth + (Math.floor(t / 3) - 1) * unit,
          unit * 0.9,
          i === 6 ? EMBER_RAMP[0] : EMBER_RAMP[2],
          { alpha: 0.86 + 0.14 * beat, as: "tile" },
        );
      }
    };
    groups.forEach((group, g) =>
      figure.labels.push({
        ...nameAt(area, name, area.y + high * (g + 0.5), high),
        text: group.label,
        value: count(group.members.length),
        go: group.go,
        members: group.members,
        ...(name.above && { tone: "plate" as const }),
      }),
    );
    return rest(figure, area);
  };

const STEP = Math.sqrt(3) / 2;

export interface Tower {
  index: number;
  label: string;
  value: string;
  /** How many cells high it is, together with what is left over. */
  at: number;
  go?: StoryGo;
}

/**
 * One tower per price, cheapest first, on a scale that starts at zero: a cell
 * for each dollar, the last one as full as the cents. The lowest cell is the
 * record itself; the whole tower answers to the pointer.
 */
export const towers =
  (items: readonly Tower[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    figure.cells = true;
    const own = [...items].sort((a, b) => a.at - b.at);
    const slot = area.w / own.length;
    const most = own[own.length - 1].at;
    const room = area.h - 62;
    let [pitch, across] = [0, 1];
    for (let a = 1; a <= 5; a += 1) {
      const p = Math.min(
        (slot * 0.9) / (a * STEP + 0.32),
        room / (Math.ceil(most / a) + (a > 1 ? 0.5 : 0)),
      );
      if (p > pitch) [pitch, across] = [p, a];
    }
    const base = area.y + area.h - 16;
    const side = pitch * 0.88;
    const built = own.map((item, c) => {
      const wide = Math.min(across, Math.ceil(item.at));
      const middle = area.x + slot * (c + 0.5);
      const left = middle - ((wide - 1) * pitch * STEP) / 2;
      const cells = Array.from({ length: Math.ceil(item.at) }, (_, i) => ({
        x: left + (i % across) * pitch * STEP,
        y:
          base -
          (Math.floor(i / across) + 0.5 + ((i % across) % 2) / 2) * pitch,
        share: Math.min(1, item.at - i),
      }));
      const top = Math.min(...cells.map((cell) => cell.y)) - pitch / 2;
      return { ...item, middle, cells, top };
    });
    for (const { index, cells } of built)
      put(
        figure,
        index,
        cells[0].x,
        cells[0].y,
        side * Math.sqrt(cells[0].share),
      );
    const grown = (c: number, t: number) =>
      t >= 1 ? 1 : ease(clamp((t - (c / built.length) * 0.45) / 0.55));
    figure.scene = { seconds: 1.5 };
    figure.under = (_, { t, color, solid, strength }) =>
      built.forEach(({ index, cells }, c) => {
        const high = grown(c, t) * cells.length;
        cells.forEach(({ x, y, share }, i) => {
          if (i > high) return;
          const alpha = strength(index);
          if (share < 1)
            solid(x, y, side, color(index), { alpha, hollow: true });
          if (i) solid(x, y, side * Math.sqrt(share), color(index), { alpha });
        });
      });
    figure.lines.push([area.x, base + 7, area.x + area.w, base + 7]);
    // Those at one price share a name plate; the ends of the scale choose.
    const plates = [...new Set(own.map((item) => item.at))].map((at) => {
      const same = built.filter((item) => item.at === at);
      const more = same.length - 1;
      return {
        same,
        text: more ? `${same[0].label} and ${more} more` : same[0].label,
        x: (same[0].middle + same[more].middle) / 2,
        y: same[0].top,
        value: same[0].value,
        order: Math.min(
          own.indexOf(same[0]),
          own.length - own.indexOf(same[more]),
        ),
      };
    });
    plates.sort((a, b) => a.order - b.order);
    const places = placeNames(
      plates.map(({ x, y, text, value }) => ({
        x,
        y: y - 8,
        widths: [`${text} ${value}`, value].map((w) => textWidth(w) + 8),
      })),
      {
        inside: {
          x1: area.x - 4,
          x2: area.x + area.w + 4,
          y1: area.y - 6,
          y2: base,
        },
        lines: built.map(({ middle, top }) => ({
          x1: middle - slot / 2,
          x2: middle + slot / 2,
          y1: top - 8,
          y2: base,
        })),
        reach: 9,
        high: 22,
      },
    );
    plates.forEach(({ same, text, value }, i) => {
      const place = places[i];
      if (!place) return;
      const c = built.indexOf(same[0]);
      figure.labels.push({
        x: place.x,
        y: place.y - 6,
        align: place.align,
        text: place.fit ? "" : text,
        value,
        go: same[0].go,
        members: same.map((item) => item.index),
        at: 0.55 + (c / built.length) * 0.4,
      });
    });
    figure.hit = (x, y) =>
      built.find(
        ({ middle, top }) =>
          Math.abs(x - middle) < slot / 2 && y > top - 6 && y < base + 6,
      )?.index;
    return rest(figure, area);
  };

export interface Slope {
  label: string;
  /** Its two marks, how far up each scale (0 to 1), and what each says. */
  ends: readonly { index: number; at: number; value: string }[];
  go?: StoryGo;
}

/**
 * Two scales, and a line for everyone who stands on both. Each scale is its
 * own test's: a line that falls says the other test asks for something else.
 */
export const slopes =
  (names: readonly [string, string], items: readonly Slope[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const { phone } = area;
    const full = Math.max(
      ...items.flatMap((item) =>
        item.ends.map((end) => textWidth(`${item.label} ${end.value}`)),
      ),
    );
    const short = Math.max(
      ...items.map((item) => textWidth(item.ends[0].value)),
    );
    const cap = area.w * (phone ? 0.5 : 0.33);
    const wide = [
      phone ? short + 4 : Math.min(cap, full + 4),
      Math.min(cap, full + 4),
    ];
    const side = phone ? 16 : 26;
    const gap = side / 2 + (phone ? 9 : 16);
    const X = [area.x + wide[0] + gap, area.x + area.w - wide[1] - gap];
    const [top, foot] = [area.y + 44, area.y + area.h - 14];
    const Y = (at: number) => foot - at * (foot - top);
    names.forEach((name, s) => {
      figure.lines.push([X[s], top - 14, X[s], foot + 14]);
      figure.labels.push({
        x: phone ? (s ? area.x + area.w : area.x) : X[s],
        y: area.y + 12,
        align: phone ? (s ? "end" : "start") : "middle",
        text: name,
        tone: "head",
        max: phone ? area.w / 2 - 8 : X[1] - X[0] - 16,
      });
    });
    const shades = new Map<number, string>();
    items.forEach(({ ends }, i) => {
      for (const { index } of ends) shades.set(index, GLOW[i % GLOW.length]);
      ends.forEach(({ index, at }, s) => put(figure, index, X[s], Y(at), side));
    });
    figure.heat = (index) => shades.get(index);
    // Names keep a line's height apart, each as near its mark as it can be.
    const room = (foot + 10 - top) / Math.max(1, items.length - 1);
    const line = Math.max(15, Math.min(21, room));
    for (const s of [0, 1]) {
      const own = [...items].sort((a, b) => b.ends[s].at - a.ends[s].at);
      const ys = own.map((item) => Y(item.ends[s].at));
      for (let i = 1; i < ys.length; i += 1)
        ys[i] = Math.max(ys[i], ys[i - 1] + line);
      let floor = foot + 10;
      for (let i = ys.length - 1; i >= 0; i -= 1) {
        ys[i] = Math.min(ys[i], floor);
        floor = ys[i] - line;
      }
      own.forEach((item, i) => {
        const { at, value } = item.ends[s];
        const out = s ? 1 : -1;
        const from = X[s] + out * (side / 2 + 3);
        const to = X[s] + out * (gap - 3);
        if (Math.abs(ys[i] - Y(at)) > 2)
          figure.lines.push([from, Y(at), to, ys[i]]);
        figure.labels.push({
          x: X[s] + out * gap,
          y: ys[i],
          align: s ? "start" : "end",
          text: phone && !s ? "" : item.label,
          value,
          max: wide[s],
          go: item.go,
          members: item.ends.map((end) => end.index),
          at: s ? 0.86 : undefined,
        });
      });
    }
    const front = (t: number) => (t >= 1 ? 1 : ease(clamp(t / 0.85)));
    figure.scene = {
      seconds: 1.4,
      move: (t, out) => {
        for (const { ends } of items) {
          const u = front(t);
          const k = ends[1].index * 4;
          out[k] = X[0] + (X[1] - X[0]) * u;
          out[k + 1] = Y(ends[0].at) + (Y(ends[1].at) - Y(ends[0].at)) * u;
        }
      },
    };
    figure.alive = true;
    figure.under = (
      ink,
      { fade, t, color, strength, seconds, moves, glow },
    ) => {
      const u = front(t);
      items.forEach(({ ends }, i) => {
        const [y1, y2] = ends.map((end) => Y(end.at));
        const [x, y] = [X[0] + (X[1] - X[0]) * u, y1 + (y2 - y1) * u];
        const strong = strength(ends[0].index);
        ink.strokeStyle = color(ends[0].index);
        for (const [width, alpha] of [
          [9, 0.1],
          [strong < 1 ? 1 : 2.4, 0.9],
        ]) {
          ink.lineWidth = width;
          fade(alpha * strong);
          ink.beginPath();
          ink.moveTo(X[0], y1);
          ink.lineTo(x, y);
          ink.stroke();
        }
        if (!moves || t < 1) return;
        const at = (seconds * 0.22 + hash(i)) % 1;
        glow(
          X[0] + (X[1] - X[0]) * at,
          y1 + (y2 - y1) * at,
          16,
          EMBER_RAMP[1],
          Math.sin(Math.PI * at) * strong,
        );
      });
    };
    return rest(figure, area);
  };
