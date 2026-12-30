import { describe, expect, it } from "vitest";
import { YOU, rehearse } from "../src/agents/play";
import { startSettings, tasks } from "../src/agents/routing";
import {
  TOOLS,
  agentAt,
  lanesOf,
  roadOf,
  rowAt,
  rowsAt,
  streamAt,
  teamOf,
  toolOf,
  waysOf,
} from "../src/components/monitor/missionLayout";

const plays = tasks.map((task) =>
  rehearse(task, startSettings(), { breaks: { [task.steps[1].id]: 2 } }),
);
const HIGH = 488;

describe("The living map", () => {
  for (const play of plays) {
    it(`always fills its picture, row under row: ${play.name}`, () => {
      for (let i = 0; i <= 200; i += 1) {
        const rows = rowsAt(play, (i / 200) * play.total, HIGH);
        expect(rows.reduce((sum, { h }) => sum + h, 0)).toBeCloseTo(HIGH, 6);
        for (const [k, row] of rows.entries()) {
          // Room for a title and a line under it, at any moment.
          expect(row.h).toBeGreaterThan(36);
          const top = k ? rows[k - 1].y + rows[k - 1].h / 2 : 0;
          expect(row.y - row.h / 2).toBeCloseTo(top, 6);
          expect(rowAt(rows, row.y)).toBe(k);
        }
      }
    });

    it(`opens a row while it runs, and has all folded in the end: ${play.name}`, () => {
      for (const [i, { start, end, agent }] of play.steps.entries()) {
        const middle = rowsAt(play, (start + end) / 2, HIGH);
        expect(middle[i].open).toBe(1);
        if (agent !== YOU)
          expect(middle[i].h).toBe(Math.max(...middle.map(({ h }) => h)));
        expect(rowsAt(play, start - play.total * 0.05, HIGH)[i].open).toBe(0);
      }
      for (const { open } of rowsAt(play, play.total, HIGH))
        expect(open).toBe(0);
    });

    it(`moves without a jump: ${play.name}`, () => {
      const near = play.total / 4000;
      let last = rowsAt(play, 0, HIGH);
      for (let now = near; now < play.total * 0.999; now += near) {
        const rows = rowsAt(play, now, HIGH);
        for (const [i, { y }] of rows.entries())
          expect(Math.abs(y - last[i].y)).toBeLessThan(HIGH * 0.02);
        last = rows;
      }
    });

    it(`draws every hand-over, and the agents' own lines: ${play.name}`, () => {
      const ways = waysOf(play);
      for (const [to, { after, agent }] of play.steps.entries())
        for (const from of after) {
          const way = ways.find((one) => one.from === from && one.to === to)!;
          expect(way).toBeDefined();
          expect(way.own).toBe(
            play.steps[from].agent === agent && agent !== YOU,
          );
          // It leaves when the work is done and is there as it starts.
          expect(way.start).toBeGreaterThanOrEqual(play.steps[from].end - 1e-9);
          expect(way.end).toBe(play.steps[to].start);
        }
    });

    it(`knows where each agent is, forwards and backwards: ${play.name}`, () => {
      const ways = waysOf(play);
      for (const agent of play.agents.keys()) {
        const mine = play.steps.flatMap((step, i) =>
          step.agent === agent ? [i] : [],
        );
        expect(agentAt(play, ways, agent, 0).last).toBeUndefined();
        for (const i of [...mine].reverse()) {
          const { start, end } = play.steps[i];
          expect(agentAt(play, ways, agent, (start + end) / 2)).toMatchObject({
            last: i,
            next: undefined,
          });
        }
      }
    });
  }

  it("leaves the words more than half of a small phone", () => {
    for (const w of [288, 343, 408])
      for (const play of plays) {
        const lanes = lanesOf(play, w, false);
        const xs = [...play.agents.keys(), YOU].map(lanes.x);
        for (const [i, x] of xs.entries())
          if (i) expect(x - xs[i - 1]).toBeGreaterThan(15);
        expect(lanes.text).toBeGreaterThan(Math.max(...xs) + lanes.stop);
        expect(w - lanes.text).toBeGreaterThan(w * 0.5);
      }
  });

  it("goes down, over between the rows, and in", () => {
    const road = roadOf([20, 10], [80, 110], 60, 10);
    expect(road[0]).toEqual([20, 10]);
    expect(road.at(-1)).toEqual([80, 110]);
    for (const [i, [x, y]] of road.entries())
      if (i) {
        expect(x).toBeGreaterThanOrEqual(road[i - 1][0] - 1e-9);
        expect(y).toBeGreaterThanOrEqual(road[i - 1][1] - 1e-9);
      }
    expect(roadOf([20, 10], [20, 110], 60, 10)).toHaveLength(2);
  });
});

describe("Who does what", () => {
  for (const play of plays)
    it(`has every single thing once, on one stream: ${play.name}`, () => {
      const team = teamOf(play, 400, 56);
      const things = team.ribbons.flatMap(({ agent, tool, acts }) =>
        acts.map(({ step, act, kind }) => {
          expect(play.steps[step].agent).toBe(agent);
          expect(toolOf(kind)).toBe(tool);
          expect(play.steps[step].acts[act].kind).toBe(kind);
          return `${step}-${act}`;
        }),
      );
      const whole = play.steps.reduce((sum, { acts }) => sum + acts.length, 0);
      expect(new Set(things).size).toBe(whole);
      expect(things).toHaveLength(whole);
      expect(team.agents.reduce((sum, { total }) => sum + total, 0)).toBe(
        whole,
      );
      expect(team.tools.reduce((sum, { total }) => sum + total, 0)).toBe(whole);
      expect(team.tools.map(({ tool }) => tool)).toEqual([...TOOLS]);
      // As thick as there is of it, the thickest of all as said.
      const thick = [...team.agents, ...team.tools].map(({ h }) => h);
      expect(Math.max(...thick)).toBeCloseTo(56, 6);
      for (const { h, total } of [...team.agents, ...team.tools])
        expect(h / Math.max(1, total)).toBeCloseTo(
          total ? team.agents[0].h / team.agents[0].total : 0,
          6,
        );
      for (const one of team.ribbons) {
        expect(streamAt(one, 100, 300, 0)).toEqual([100, one.y0]);
        const [x, y] = streamAt(one, 100, 300, 1);
        expect(x).toBe(300);
        expect(y).toBeCloseTo(one.y1, 9);
        const times = one.acts.map(({ at }) => at);
        expect(times).toEqual([...times].sort((a, b) => a - b));
      }
    });
});
