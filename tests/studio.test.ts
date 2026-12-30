import "./clock";
import { afterAll, describe, expect, it, vi } from "vitest";
import history from "../data/history/lives.json";
import { isHeld } from "../src/lib/publicModels";
import { releases } from "../src/lib/sinceChatGPT";
import { dayOf, readAt } from "../src/space/data";
import {
  ASKED,
  TRIES,
  byWeekday,
  close,
  dollar,
  groups,
  lives,
  median,
  papers,
  pulses,
  retry,
  rounds,
  sitters,
  usualLife,
  weekday,
  wordsOf,
  wrongOf,
} from "../src/studio/facts";
import { pictureOf } from "../src/studio/pictures";
import type { Asked, SceneId } from "../src/studio/pictures";
import { ROOMS, cells, covering, outside, written } from "./written";

const now = dayOf(readAt);
const plain: Asked = {
  ...{ all: releases, now, maker: "", group: 0, sitter: sitters[1] },
  ...{ close: close[0], turn: 0, round: rounds[0], guess: null },
};
const asks: [SceneId, Partial<Asked>][] = [
  ["pulse", {}],
  ...["", "OpenAI", "Google", "Anthropic"].map(
    (maker): [SceneId, Partial<Asked>] => ["week", { maker }],
  ),
  ...groups.map((_, group): [SceneId, Partial<Asked>] => ["words", { group }]),
  ...sitters.map((sitter): [SceneId, Partial<Asked>] => ["wrong", { sitter }]),
  ...close.map((one): [SceneId, Partial<Asked>] => ["luck", { close: one }]),
  ["dollar", {}],
  ["lives", {}],
  ...rounds.flatMap((round): [SceneId, Partial<Asked>][] => [
    ["duel", { round }],
    ["duel", { round, guess: 0 }],
  ]),
];

describe("the eight pictures of Pulse studio", () => {
  it.each(ROOMS)("stand inside a $name, no word on another", (room) => {
    for (const [id, ask] of asks) {
      const picture = pictureOf(id, room, { ...plain, ...ask });
      expect(outside(picture, room), id).toEqual([]);
      expect(covering(written(picture)), id).toEqual([]);
    }
  });
  it("draw one cell for each thing they count", () => {
    const room = ROOMS[0];
    const drawn = (id: SceneId, ask: Partial<Asked> = {}) =>
      cells(pictureOf(id, room, { ...plain, ...ask }).sheet).length;
    const dated = releases.filter(({ date }) => date.length === 10);
    expect(drawn("week")).toBe(dated.length);
    expect(drawn("wrong")).toBe(ASKED);
    expect(drawn("luck")).toBe(TRIES * 2);
    expect(drawn("lives")).toBe(lives.length);
    expect(drawn("duel")).toBe(200);
    expect(drawn("dollar")).toBe(Math.floor(dollar[0].pages));
    for (const [group] of groups.entries())
      expect(drawn("words", { group })).toBe(
        wordsOf(releases, group).reduce((n, { names }) => n + names.length, 0),
      );
    // The wrong answers lie on their heap, the right ones where they were.
    const { sheet, then } = pictureOf("wrong", room, plain);
    const was = new Map(cells(sheet).map((cell) => [cell.mark, cell.y]));
    const fell = cells(then!.sheet).filter(
      ({ mark, y }) => Math.abs(y - was.get(mark)!) > 1,
    );
    expect(fell).toHaveLength(
      wrongOf(plain.sitter).reduce((sum, n) => sum + n, 0),
    );
  });
  it("say what a cell is", () => {
    for (const [id, ask] of asks) {
      const picture = pictureOf(id, ROOMS[0], { ...plain, ...ask });
      for (const { mark } of cells(picture.sheet)) {
        const told = picture.tell(mark);
        expect(told?.title, `${id} ${mark}`).toBeTruthy();
        expect(told!.lines.join("")).not.toMatch(/undefined|NaN/);
      }
    }
  });
});

describe("the facts behind them", () => {
  it("counts days by the calendar", () => {
    // Christmas 2026 is a Friday, ChatGPT came out on a Wednesday.
    expect(weekday(dayOf("2026-12-25"))).toBe(4);
    expect(weekday(dayOf("2022-11-30"))).toBe(2);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(byWeekday(releases, "").flat()).toHaveLength(
      new Set(byWeekday(releases, "").flat()).size,
    );
  });
  it("puts the most overdue company first, and never guesses a day", () => {
    const rows = pulses(releases, now);
    expect(rows.length).toBeGreaterThan(5);
    const late = rows.map(({ silent, usual }) => silent / usual);
    expect(late).toEqual([...late].sort((a, b) => b - a));
    for (const { silent, usual, beats } of rows) {
      expect(silent).toBeGreaterThanOrEqual(0);
      expect(usual).toBeGreaterThanOrEqual(1);
      expect(beats.every(({ date }) => date.length === 10)).toBe(true);
    }
  });
  it("shows no model that nobody can use", () => {
    const names = [
      ...rounds.flatMap(({ pair }) => pair),
      ...close.flatMap(({ pair }) => pair),
      ...dollar.map(({ model }) => model),
      ...sitters,
      ...lives,
      ...groups.flatMap((_, i) =>
        wordsOf(releases, i).flatMap(({ names }) =>
          names.map((name) => ({ name })),
        ),
      ),
    ].map(({ name }) => name);
    expect(names.filter((name) => isHeld(name))).toEqual([]);
  });
  it("asks as many questions as the tests say", () => {
    expect(papers.map(({ asks }) => asks)).toEqual([45, 100, 100, 198, 1000]);
    for (const model of sitters)
      for (const [i, n] of wrongOf(model).entries()) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(papers[i].asks);
      }
  });
  it("simulates the same tries again, round the printed scores", () => {
    for (const one of close) {
      const { scores, upset } = retry(one, 0);
      expect(retry(one, 0)).toEqual({ scores, upset });
      expect(retry(one, 1).scores).not.toEqual(scores);
      expect(upset).toBeLessThan(TRIES / 2);
      for (const [side, list] of scores.entries()) {
        const [score, error] = one.pair[side].scores[one.test]!;
        const mean = list.reduce((sum, n) => sum + n, 0) / list.length;
        expect(Math.abs(mean - score)).toBeLessThan(error! * 0.4);
      }
    }
  });
  it("tells of lives that have ended, each once", () => {
    expect(new Set(lives.map(({ name }) => name)).size).toBe(lives.length);
    const last = dayOf(history.checkedAt);
    for (const { from, to } of lives) {
      expect(to).toBeGreaterThan(from);
      expect(to).toBeLessThanOrEqual(last);
    }
    expect(usualLife).toBeGreaterThan(6);
    for (const { source } of history.lives)
      expect(source).toMatch(/^https:\/\//);
  });
  it("asks fair questions: two companies, one clear answer, no pair twice", () => {
    expect(rounds.length).toBeGreaterThan(8);
    for (const { test, pair } of rounds) {
      expect(pair[0].maker).not.toBe(pair[1].maker);
      const [a, b] = pair.map((model) => model.scores[test]![0]);
      expect(Math.abs(a - b)).toBeGreaterThanOrEqual(4);
    }
    const keys = rounds.map(
      ({ test, pair }) =>
        test +
        pair
          .map(({ name }) => name)
          .sort()
          .join(),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

/*
 * The page counts its sixty days from the reader's own clock, and our lists
 * may not have been read again since: it still has eight pictures to show.
 */
describe("on a later day", () => {
  afterAll(() => {
    vi.setSystemTime(new Date(`${readAt}T12:00:00`));
    vi.resetModules();
  });
  it.each([10, 25, 40, 47, 52, 58, 75, 200])("%i days on", async (days) => {
    vi.setSystemTime((now + days) * 86_400_000 + 43_200_000);
    vi.resetModules();
    const facts = await import("../src/studio/facts");
    const { pictureOf } = await import("../src/studio/pictures");
    expect(facts.sitters.length).toBeGreaterThan(2);
    expect(facts.close.length).toBe(3);
    expect(facts.rounds.length).toBeGreaterThan(5);
    const ask: Asked = {
      ...{ all: releases, now, maker: "", group: 0, sitter: facts.sitters[1] },
      ...{ close: facts.close[0], turn: 0, round: facts.rounds[0] },
      guess: 1,
    };
    for (const room of ROOMS)
      for (const id of new Set(asks.map(([id]) => id)))
        expect(outside(pictureOf(id, room, ask), room), id).toEqual([]);
  });
});
