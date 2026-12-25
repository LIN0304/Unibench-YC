/*
 * The larger pictures: a test being taken, a globe, a flower of skills and
 * streams that run into the catalog. Same rule as figures.ts: every mark
 * that can be pointed at is one real record, and a picture at rest is true
 * without its motion.
 */
import { EMBER_RAMP, LINE_MARK, MISSING } from "../lib/inks";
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
import { clamp, ease, hash } from "./flight";

const TURN = Math.PI * 2;
/** Cells that stand for questions, before anyone has answered them. */
const ASKED = "#c1b4a8";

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
      seconds: 6.5,
      move: (t, out) => {
        const busy = Math.sin(Math.PI * clamp((t - 0.08) / 0.84));
        out[index * 4 + 2] *= 1 + 0.07 * busy * Math.abs(Math.sin(t * 150));
      },
    };
    figure.under = (ink, { fade, t, color, seconds }) => {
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
          fade(0.9);
          ink.fillStyle = ASKED;
          cell(ink, x, y, size);
          ink.fill();
          continue;
        }
        const s = 1 - (2 - u * 2) ** 3;
        const bow =
          Math.sin(Math.PI * s) * pitch * 2.4 * (hash(i, 0.754877) - 0.5);
        const x = at[0] + (q.toX - at[0]) * s + (down ? bow : 0);
        const y = at[1] + (q.toY - at[1]) * s + (down ? 0 : bow);
        fade(1);
        if (!q.right || q.share < 1) {
          ink.strokeStyle = q.right ? ink100 : MISSING;
          ink.lineWidth = 1.2;
          fade(q.right ? 1 : 0.8);
          cell(ink, x, y, tile - 1.2);
          ink.stroke();
        }
        if (q.right) {
          ink.fillStyle = ink100;
          cell(ink, x, y, tile);
          if (q.share < 1) {
            // Filled from below, as far as the share goes.
            ink.save();
            ink.clip();
            ink.beginPath();
            ink.rect(x - tile, y + tile * (0.5 - q.share), tile * 2, tile);
          }
          ink.fill();
          if (q.share < 1) ink.restore();
        }
        // A point just won lights up once.
        const fresh = 1 - (t - q.leaves - TRIP * 0.8) / 0.05;
        if (q.right && t < 1 && fresh > 0 && fresh <= 1) {
          fade(fresh * 0.8);
          ink.fillStyle = "#fff6e8";
          cell(ink, x, y, tile);
          ink.fill();
        }
      }
    };
    figure.over = (ink, { fade, t }) => {
      if (t >= 1) return;
      const beat = (t - 0.1) / 0.055;
      for (let r = 0; r < 2; r += 1)
        if (t > 0.12 && t < 0.88)
          ping(ink, fade, at[0], at[1], gate + 9, (beat + r / 2) % 1, 0.7);
      ping(ink, fade, to[0], to[1], wide, (t - 0.94) / 0.06, 0.12);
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
        y: down ? y : y + high / 2 + (value ? said / 2 + 12 : 30),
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

/** A flower: one petal per group, as long as the group is large. */
export const petals =
  (groups: readonly Group[]): Draw =>
  (area, n) => {
    const said = (g: Group) => g.value ?? count(g.members.length);
    const words = Math.max(
      ...groups.map((g) => textWidth(`${g.label} ${said(g)}`)),
    );
    const reach = Math.min(area.h / 2 - 8, area.w / 2 - words - 24);
    // No room for names all around: the same groups as rows.
    if (area.phone || reach < 170) return rows(groups)(area, n);
    const figure = blank(n);
    const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
    const slice = TURN / groups.length;
    const core = 40;
    let pitch = 22;
    let tips: number[] = [];
    let at: { index: number; far: number; turn: number }[] = [];
    for (; pitch > 4; pitch -= 0.25) {
      at = [];
      tips = groups.map((group, g) => {
        const middle = slice * (g + 0.5) - TURN / 4;
        let far = core;
        for (let i = 0; i < group.members.length; far += pitch) {
          const fit = Math.max(1, Math.floor((slice * 0.82 * far) / pitch));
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
      if (Math.max(...tips) <= reach) break;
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
      const a = slice * (g + 0.5) - TURN / 4;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const out = Math.max(tips[g] + 6, reach * 0.62);
      figure.lines.push([
        cx + c * (tips[g] + 2),
        cy + s * (tips[g] + 2),
        cx + c * out,
        cy + s * out,
      ]);
      figure.labels.push({
        x: cx + c * (out + 8),
        y: cy + s * (out + 8),
        align: c > 0 ? "start" : "end",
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
    const end = area.x + area.w - (area.phone ? 22 : 60);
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
    const unit = area.phone ? 11 : 19;
    figure.over = (ink, { fade, seconds, moves }) => {
      const tiles = [0, 3, 6, 7, 8, 5, 2];
      for (const [i, t] of tiles.entries()) {
        const beat = moves ? Math.sin(seconds * 2.4 - i * 0.7) : 1;
        fade(0.78 + 0.22 * beat);
        ink.fillStyle = i === 6 ? EMBER_RAMP[0] : EMBER_RAMP[2];
        ink.fillRect(
          end + unit * 0.2 + ((t % 3) - 1.5) * unit,
          mouth + (Math.floor(t / 3) - 1.5) * unit,
          unit * 0.9,
          unit * 0.9,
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
