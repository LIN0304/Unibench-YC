/*
 * The larger pictures: a test being taken, a globe, a fan of skills, prices
 * in dollars and two tests side by side. Same rule as figures.ts: every mark
 * that can be pointed at is one real record.
 */
import { ELSE } from "../lib/makers";
import { placeNames } from "../lib/placeNames";
import { MARKS } from "../pulse/sheet";
import {
  EMPTY,
  FILL,
  STEP,
  TALL,
  blank,
  count,
  put,
  rest,
  rows,
  sorted,
  stacked,
  textWidth,
} from "./figures";
import type { Draw, Extra, Group } from "./figures";
import type { StoryGo } from "./types";
import { settle } from "./flight";

const TURN = Math.PI * 2;
/** Cells that stand for questions, before anyone has answered them. */
const ASKED = "#d8cabb";

export interface Run {
  /** The model's own mark: the published result. */
  index: number;
  /** That result, 0 to 100, and as the report prints it. */
  score: number;
  value: string;
  model: string;
  maker?: string;
  test: string;
}
/** The hundred are on their way for so many seconds. */
const RUN = 2.8;

/**
 * A test being taken. A hundred cells leave the test, pass the model and land
 * as points won (filled) or lost (hollow), up to the published score. A cell
 * is one point in a hundred, not a question of its own.
 */
export const run =
  ({ index, score, value, model, maker, test }: Run): Draw =>
  (area, n) => {
    const figure = blank(n);
    const down = area.phone;
    // Two boards of ten by ten and the model between them.
    const pitch = down
      ? Math.min((area.h - 90) / (20 * STEP), (area.w * 0.62) / 10.5, 32)
      : Math.min((area.h - 124) / (10 * STEP), area.w / 25, 42);
    const wide = pitch * 10.5;
    const half = pitch * 5 * STEP;
    const cy = area.y + area.h / 2;
    const from = down
      ? [area.x + wide / 2, area.y + half]
      : [area.x + wide / 2, cy];
    const to = down
      ? [area.x + wide / 2, area.y + area.h - half]
      : [area.x + area.w - wide / 2, cy];
    const at = down ? [area.x + wide / 2, cy] : [area.x + area.w / 2, cy];
    /** The place of one of the hundred in its honeycomb, ten by ten. */
    const seat = (column: number, row: number): [number, number] => [
      (column - 4.75 + (row % 2) / 2) * pitch,
      (row - 4.5) * STEP * pitch,
    ];
    const whole = Math.floor(score);
    const part = score - whole;
    const won = whole + (part ? 1 : 0);
    let [good, bad] = [0, won];
    figure.extra = [];
    figure.next = [];
    // An empty seat stays where each question was.
    const left: Extra[] = [];
    for (let i = 0; i < 100; i += 1) {
      const right = (i * 37 + 11) % 100 < won;
      const slot = right ? good++ : bad++;
      const start = seat(i % 10, Math.floor(i / 10));
      const end = seat(slot % 10, 9 - Math.floor(slot / 10));
      const side = pitch * FILL;
      const home = { x: from[0] + start[0], y: from[1] + start[1], side };
      figure.extra.push({ ...home, ink: ASKED });
      left.push({ ...home, ink: EMPTY, hollow: true });
      figure.next.push({
        ...{ x: to[0] + end[0], y: to[1] + end[1], side, of: index },
        ink: right ? "" : EMPTY,
        hollow: !right,
        // The last point won is only partly there: 59.3 fills 0.3 of it.
        level: right && slot === won - 1 && part ? part : undefined,
      });
    }

    figure.next.push(...left);

    for (let i = 0; i < n; i += 1) put(figure, i, at[0], at[1], 0, 0);
    put(figure, index, at[0], at[1], down ? 30 : 40);
    figure.mark = index;
    figure.lead = new Set([index]);
    const gap = down ? 30 : 42;
    if (down)
      figure.lines.push(
        [at[0], from[1] + half + pitch * 0.4, at[0], at[1] - gap],
        [at[0], at[1] + gap, at[0], to[1] - half - pitch * 0.4],
      );
    else
      figure.lines.push(
        [from[0] + wide / 2 + 12, at[1], at[0] - gap, at[1]],
        [at[0] + gap, at[1], to[0] - wide / 2 - 12, at[1]],
      );
    figure.seconds = RUN;
    // The words stand under their boards, or beside them on a phone.
    const beside = area.x + wide + 22;
    const say = (
      [x, y]: readonly number[],
      below: number,
      words: { text: string; value?: string; at?: number; maker?: string },
    ) => {
      // A name wider than its board starts where the picture starts.
      const first = !words.value && x - words.text.length * 3.7 < area.x;
      const wraps =
        down && textWidth(words.text) > area.x + area.w - beside - 4;
      figure.labels.push({
        // A score is set wide: it ends where the picture ends.
        x: down ? beside : words.value ? area.x + area.w : first ? area.x : x,
        y: down ? y - (wraps ? 22 : 0) : y + below + (words.value ? 54 : 0),
        align: down || first ? "start" : words.value ? "end" : "middle",
        max: down
          ? area.x + area.w - beside
          : area.w * (words.value ? 0.6 : 0.3),
        tone: words.value ? "score" : down && !wraps ? "item" : "wrap",
        members: words.value ? [index] : undefined,
        ...words,
      });
    };
    say(from, half + pitch * 0.5 + 14, { text: test });
    say(at, 40, { text: model, maker });
    say(to, half + pitch * 0.5, { text: "", value, at: 0.95 });
    return figure;
  };

/** Every record a cell on one slowly turning ball, each skill a belt. */
export const globe =
  (groups: readonly Group[]): Draw =>
  (area, n) => {
    const figure = blank(n);
    const order = groups.flatMap((group) => group.members);
    const r = Math.min(area.w, area.h) * 0.49;
    const [x, y] = [area.x + area.w / 2, area.y + area.h / 2];
    // Together they cover the ball, with a hairline between them.
    const side =
      r * Math.sqrt((4 * Math.PI) / (order.length * 2 * Math.sqrt(3)));
    figure.ball = { x, y, r };
    figure.live = (seconds, out) => {
      // It nods as it turns, so that its lowest belts come up as well.
      const tilt = 0.42 * Math.cos(seconds * 0.09);
      const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
      order.forEach((index, i) => {
        const up = 1 - (2 * i + 1) / order.length;
        const flat = Math.sqrt(1 - up * up);
        const a = i * 2.399963 + seconds * 0.16;
        const z = flat * Math.sin(a);
        // The far side is out of sight.
        const near = up * st + z * ct;
        out[index * 4] = x + flat * Math.cos(a) * r;
        out[index * 4 + 1] = y - (up * ct - z * st) * r;
        out[index * 4 + 2] = side * FILL * 1.9;
        out[index * 4 + 3] = near > 0.02 ? Math.min(1, near * 5) : 0;
      });
    };
    figure.live(0, figure.spots);
    return rest(figure, area);
  };

/** The largest in the middle, and the others to its left and right in turn. */
const domed = <T>(items: readonly T[]) =>
  items.reduce<T[]>(
    (all, item, i) => (i % 2 ? [item, ...all] : [...all, item]),
    [],
  );

/** A fan: one ray per group, as long as the group is large. */
export const petals =
  (all: readonly Group[]): Draw =>
  (area, n, order) => {
    const groups = domed(sorted(all, order));
    const said = (g: Group) => g.value ?? count(g.members.length);
    const words = Math.max(
      ...groups.map((g) => textWidth(`${g.label} ${said(g)}`)),
    );
    const high = area.h - 44;
    // No room for names all around: the same groups as rows.
    if (area.phone || Math.min(high, area.w / 2 - words - 24) < 170)
      return rows(all)(area, n, order);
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
    for (const { index, far, turn } of at)
      put(
        figure,
        index,
        cx + far * Math.cos(turn),
        cy + far * Math.sin(turn),
        pitch * 0.86,
      );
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
    figure.inks = new Map(
      all.flatMap(({ ink, members }) =>
        ink ? members.map((index) => [index, ink] as const) : [],
      ),
    );
    return rest(figure, area);
  };

export interface Tower {
  index: number;
  label: string;
  maker?: string;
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
    const own = [...items].sort((a, b) => a.at - b.at);
    const slot = area.w / own.length;
    const most = Math.ceil(own[own.length - 1].at);
    const room = area.h - 62;
    let [pitch, across] = [0, 1];
    for (let a = 1; a <= 5; a += 1) {
      const p = Math.min(
        (slot * 0.94) / (a > 1 ? a + 0.5 : 1),
        room / (a > 1 ? (Math.ceil(most / a) - 1) * STEP + TALL : most * TALL),
      );
      if (p > pitch) [pitch, across] = [p, a];
    }
    const base = area.y + area.h - 16;
    const side = pitch * FILL;
    const built = own.map((item, c) => {
      const wide = Math.min(across, Math.ceil(item.at));
      const middle = area.x + slot * (c + 0.5);
      const cells = Array.from({ length: Math.ceil(item.at) }, (_, i) => {
        const { x, y } = stacked(i, wide);
        return {
          ...{ x: middle + x * pitch, y: base - y * pitch },
          share: Math.min(1, item.at - i),
        };
      });
      const top = Math.min(...cells.map((cell) => cell.y)) - pitch * 0.58;
      return { ...item, middle, cells, top };
    });
    // The lowest cell is the record's own; the painters have room for so many.
    figure.levels = new Map();
    figure.extra = [];
    for (const { index, cells } of built)
      cells.forEach(({ x, y, share }, i) => {
        const level = share < 1 ? share : undefined;
        if (i) figure.extra!.push({ x, y, side, ink: "", of: index, level });
        else {
          put(figure, index, x, y, side);
          if (level) figure.levels!.set(index, level);
        }
      });
    figure.extra = figure.extra.slice(0, MARKS - n);
    figure.lead = new Set([own[own.length - 1].index]);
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
      figure.labels.push({
        x: place.x,
        y: place.y - 6,
        align: place.align,
        text: place.fit ? "" : text,
        value,
        go: same[0].go,
        members: same.map((item) => item.index),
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
  maker?: string;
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
        item.ends.map(
          (end) =>
            textWidth(`${item.label} ${end.value}`) + (item.maker ? 23 : 0),
        ),
      ),
    );
    const short = Math.max(
      ...items.map((item) => textWidth(item.ends[0].value)),
    );
    const cap = area.w * (phone ? 0.5 : 0.36);
    const wide = [
      phone ? short + 4 : Math.min(cap, full + 14),
      Math.min(cap, full + 14),
    ];
    const side = phone ? 16 : 20;
    const gap = side / 2 + (phone ? 9 : 14);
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
    items.forEach(({ ends }) =>
      ends.forEach(({ index, at }, s) => put(figure, index, X[s], Y(at), side)),
    );
    // Whoever is first on the left: does the other test agree?
    const first = items.reduce((a, b) => (b.ends[0].at > a.ends[0].at ? b : a));
    figure.lead = new Set(first.ends.map((end) => end.index));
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
          maker: phone && !s ? undefined : item.maker,
          value,
          max: wide[s],
          go: item.go,
          members: item.ends.map((end) => end.index),
        });
      });
    }
    figure.seconds = 0.8;
    figure.under = ({ ink, fade, t, color }) => {
      const u = settle(t);
      // Whoever leads on the left lies on top.
      for (const { ends } of [...items.filter((i) => i !== first), first]) {
        const [y1, y2] = ends.map((end) => Y(end.at));
        const own = color(ends[0].index);
        ink.strokeStyle = own;
        ink.lineWidth = ends === first.ends ? 3 : own === ELSE ? 1 : 1.75;
        fade(1);
        ink.beginPath();
        ink.moveTo(X[0], y1);
        ink.lineTo(X[0] + (X[1] - X[0]) * u, y1 + (y2 - y1) * u);
        ink.stroke();
      }
    };
    return rest(figure, area);
  };
