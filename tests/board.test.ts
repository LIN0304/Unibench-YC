import { describe, expect, it } from "vitest";
import {
  battle,
  deals,
  fighters,
  finding,
  fought,
  race,
  standings,
  tableOf,
  tested,
  tests,
} from "../src/board/facts";
import type { PictureId } from "../src/board/facts";
import { pictureOf } from "../src/board/pictures";
import { MARKS, STRIDE } from "../src/pulse/sheet";
import { RECENT, models, within } from "../src/space/data";

const IDS: PictureId[] = ["rank", "exams", "battles", "race", "value", "duel"];
const field = models.filter((model) => within(model, RECENT) && tested(model));
const many = models.filter(tested).slice(-40);
const pair = [field[0], field[1]] as const;

describe("what the leaderboard says", () => {
  it("ranks by the score, and a place never lies outside its margin", () => {
    for (const { id } of tests) {
      const table = standings(id, many);
      expect(table.length, id).toBeGreaterThan(0);
      table.forEach((one, i) => {
        if (i) expect(one.score).toBeLessThanOrEqual(table[i - 1].score);
        expect(one.place).toBe(
          1 + table.filter(({ score }) => score > one.score).length,
        );
        expect(one.best).toBeLessThanOrEqual(one.place);
        expect(one.worst).toBeGreaterThanOrEqual(one.place);
        expect(one.worst).toBeLessThanOrEqual(table.length);
      });
    }
  });

  it("counts a battle once for each side", () => {
    for (const a of field)
      for (const b of field) {
        if (a === b) continue;
        const [ours, theirs] = [battle(a, b), battle(b, a)];
        expect(ours.won).toBe(theirs.lost);
        expect(ours.tied).toBe(theirs.tied);
        expect(fought(ours)).toBeLessThanOrEqual(tests.length);
      }
    const all = fighters(field);
    expect(all.reduce((sum, { battles }) => sum + battles, 0) % 2).toBe(0);
    // A tie is half a win, so the wins of all are half of all battles.
    const wins = all.reduce((sum, one) => sum + one.share * one.battles, 0);
    const battles = all.reduce((sum, one) => sum + one.battles, 0);
    expect(wins).toBeCloseTo(battles / 2, 6);
  });

  it("a company never falls behind its own best in the race", () => {
    for (const { id } of tests) {
      const best = new Map<string, number>();
      for (const { order } of race(id))
        for (const { maker, score } of order) {
          expect(score).toBeGreaterThanOrEqual(best.get(maker) ?? 0);
          best.set(maker, score);
        }
    }
  });

  it("a better deal costs no more and scores no less", () => {
    for (const { id } of tests)
      for (const { model, beatenBy } of deals(id, many)) {
        if (!beatenBy) continue;
        expect(beatenBy.price![0]).toBeLessThanOrEqual(model.price![0]);
        expect(beatenBy.scores[id]![0]).toBeGreaterThanOrEqual(
          model.scores[id]![0],
        );
        expect(beatenBy).not.toBe(model);
      }
  });

  it("has a sentence and a table for every picture and exam", () => {
    for (const id of IDS)
      for (const { id: test } of tests) {
        const { head, body, figure } = finding(id, { field, test, pair });
        const text = `${head} ${body} ${figure}`;
        expect(head, id).toMatch(/\.$/);
        expect(text, `${id} ${test}`).not.toMatch(/undefined|NaN|Infinity/);
        const { heads, rows } = tableOf(id, { field, test, pair });
        expect(rows.length).toBeGreaterThan(0);
        for (const { cells } of rows) expect(cells).toHaveLength(heads.length);
        expect(new Set(rows.map(({ key }) => key)).size).toBe(rows.length);
      }
  });
});

describe("the pictures", () => {
  const WIDTHS = [272, 358, 408, 760, 880];
  it("stand inside their frame at every width, for few and for many", () => {
    for (const who of [field, many])
      for (const id of IDS)
        for (const { id: test } of tests)
          for (const w of WIDTHS) {
            const name = `${id} ${test} at ${w}`;
            const { h, sheet, labels } = pictureOf(id, {
              ...{ field: who, test, pair: [who[0], who[1]] },
              ...{ w, wide: w >= 620, maker: "" },
            });
            expect(h, name).toBeGreaterThan(150);
            expect(h, name).toBeLessThan(1400);
            let marks = 0;
            const out: number[] = [];
            for (let i = 0; i < MARKS; i += 1) {
              if (!sheet.has(i)) continue;
              marks += 1;
              const [x, y, r] = sheet.data.subarray(i * STRIDE);
              const fits =
                r > 1 &&
                x - r >= -1 &&
                x + r <= w + 1 &&
                y - r >= -1 &&
                y + r <= h + 1;
              if (!fits) out.push(i);
            }
            expect(out, name).toEqual([]);
            expect(marks, name).toBeGreaterThan(3);
            expect(new Set(labels.map((label) => label.id)).size, name).toBe(
              labels.length,
            );
            for (const { x, y } of labels) {
              expect(x).toBeGreaterThanOrEqual(0);
              expect(x).toBeLessThanOrEqual(w);
              expect(y).toBeGreaterThanOrEqual(0);
              expect(y).toBeLessThanOrEqual(h);
            }
          }
  });

  it("every cell that stands for something says what, and names its models", () => {
    for (const id of IDS) {
      const { sheet, tell } = pictureOf(id, {
        ...{ field, test: "maths", pair, w: 408, wide: false, maker: "" },
      });
      let told = 0;
      for (let i = 0; i < MARKS; i += 1) {
        const it = tell(i);
        if (!it) continue;
        told += 1;
        expect(sheet.has(i)).toBe(true);
        expect(it.title.length).toBeGreaterThan(1);
        expect(it.models.length).toBeGreaterThan(0);
        expect(it.lines.join()).not.toMatch(/undefined|NaN/);
      }
      expect(told, id).toBeGreaterThan(3);
    }
  });

  it("one company stands out and the others step back", () => {
    const alphas = (maker: string) => {
      const { sheet } = pictureOf("rank", {
        ...{ field, test: "maths", pair, w: 408, wide: false, maker },
      });
      return Array.from({ length: MARKS }, (_, i) =>
        sheet.has(i) ? sheet.data[i * STRIDE + 7] : 0,
      ).filter(Boolean);
    };
    expect(Math.min(...alphas(""))).toBe(1);
    const google = alphas("Google");
    expect(Math.max(...google)).toBe(1);
    expect(Math.min(...google)).toBeLessThan(0.3);
  });
});
