import { describe, expect, it } from "vitest";
import { YOU, playOf, rehearse } from "../src/agents/play";
import type { Play, Run } from "../src/agents/play";
import { startSettings, tasks } from "../src/agents/routing";
import {
  countAt,
  headlineOf,
  momentOf,
  mostDone,
  planFile,
  saidIn,
} from "../src/lib/taskPlan";

const report = rehearse(tasks[0], startSettings());
const at = (play: Play, share: number) => momentOf(play, share * play.total);
const step = (play: Play, id: string) =>
  play.steps.findIndex((one) => one.id === id);

describe("A job at one moment", () => {
  it("counts what has been done, both ends included", () => {
    const acts = [1, 2, 2, 5].map((time) => ({ at: time }));
    expect([0, 1, 2, 4, 5, 9].map((now) => countAt(acts, now))).toEqual([
      0, 1, 3, 3, 4, 4,
    ]);
  });

  for (const task of tasks)
    it(`goes from nothing to everything, and never back: ${task.name}`, () => {
      const play = rehearse(task, startSettings());
      const whole = play.steps.reduce((sum, { acts }) => sum + acts.length, 0);
      let [finished, acts] = [0, 0];
      for (let i = 0; i <= 400; i += 1) {
        const moment = at(play, i / 400);
        expect(moment.finished).toBeGreaterThanOrEqual(finished);
        expect(moment.acts).toBeGreaterThanOrEqual(acts);
        [finished, acts] = [moment.finished, moment.acts];
        // Nobody starts before the work they wait for is there.
        for (const [k, { is }] of moment.steps.entries())
          if (is !== "queued")
            for (const from of play.steps[k].after)
              expect(moment.steps[from].is).toBe("done");
        expect(headlineOf(play, moment)).toMatch(/^[A-Z].+[.]$/);
      }
      expect(at(play, 0).finished).toBe(0);
      expect(at(play, 1)).toMatchObject({
        finished: play.steps.length,
        ...{ acts: whole, over: true, busy: [] },
      });
    });

  it("has one key for all moments that say the same", () => {
    const keys = new Set<string>();
    const told = new Map<string, string>();
    for (let i = 0; i <= 2000; i += 1) {
      const moment = at(report, i / 2000);
      keys.add(moment.key);
      const words = headlineOf(report, moment);
      expect(told.get(moment.key) ?? words).toBe(words);
      told.set(moment.key, words);
    }
    // The page is drawn again a few times a second at most, not every frame.
    expect(keys.size).toBeLessThan(80);
  });

  it("waits for the reader, and not after they have said yes", () => {
    const you = report.steps.findIndex(({ agent }) => agent === YOU);
    const { asks } = report.steps[you];
    const before = momentOf(report, asks!);
    expect(before.steps[you].is).toBe("waiting");
    expect(headlineOf(report, before)).toBe("Your word is next.");
    const after = momentOf(report, asks! + 0.01);
    expect(after.steps[you].is).toBe("done");
    expect(headlineOf(report, after)).toBe("On its way to Lead.");
  });

  it("names those who work side by side", () => {
    const [facts, sums] = [step(report, "facts"), step(report, "numbers")];
    expect(facts).toBeGreaterThan(0);
    expect(sums).toBeGreaterThan(0);
    const now = Math.max(report.steps[facts].start, report.steps[sums].start);
    expect(headlineOf(report, momentOf(report, now + 0.5))).toBe(
      "Finder and Counter, side by side.",
    );
  });
});

describe("A model that gives up", () => {
  const broken = rehearse(tasks[0], startSettings(), { breaks: { facts: 3 } });
  const i = step(broken, "facts");
  const { tries, start } = broken.steps[i];

  it("has the step until it breaks, then the next one has it", () => {
    const [first] = tries;
    expect(first.model?.name).not.toBe(broken.steps[i].model?.name);
    const early = momentOf(broken, start + 1).steps[i];
    expect(early).toMatchObject({ broke: 0, model: first.model });
    const late = momentOf(broken, first.end! + 0.01).steps[i];
    expect(late).toMatchObject({ broke: 1, model: broken.steps[i].model });
    expect(late.is).toBe("running");
  });

  it("is said in the room, once, when it happens", () => {
    const words = saidIn(broken).filter(({ is }) => is === "broke");
    expect(words).toHaveLength(1);
    expect(words[0]).toMatchObject({ at: tries[0].end, step: i });
    expect(words[0].text).toContain(tries[0].model!.name);
  });

  it("stays in the plan that is taken along", () => {
    const file = planFile(broken, at(broken, 1), false);
    expect(file.is).toContain("rehearsal");
    expect(file.steps[i].gaveUp).toEqual([
      { model: tries[0].model!.name, why: tries[0].why },
    ]);
    expect(file.steps.map(({ state }) => state)).toEqual(
      broken.steps.map(() => "done"),
    );
    // Each names where its work comes from by an id that is in the file.
    const ids = file.steps.map(({ id }) => id);
    for (const { after } of file.steps)
      for (const id of after) expect(ids).toContain(id);
  });
});

describe("What is said in the room", () => {
  it("stands in the order it was said, and each has its own name", () => {
    for (const task of tasks) {
      const said = saidIn(rehearse(task, startSettings()));
      expect(said.map((one) => one.at)).toEqual(
        said.map((one) => one.at).sort((a, b) => a - b),
      );
      expect(new Set(said.map(({ id }) => id)).size).toBe(said.length);
      expect(said.filter(({ is }) => is === "ask")).toHaveLength(1);
    }
  });

  it("hands every step over but the first", () => {
    const hands = saidIn(report).filter(({ is }) => is === "hand");
    expect(hands.map((one) => one.step)).toEqual(
      report.steps.flatMap(({ after }, i) => (after.length ? [i] : [])),
    );
    // Two who worked side by side hand it over together.
    expect(hands.some(({ from }) => from.length === 2)).toBe(true);
  });
});

it("counts what they mostly do, failed runs among the runs", () => {
  const whole = report.steps.reduce((sum, { acts }) => sum + acts.length, 0);
  const done = mostDone(report);
  expect(done.reduce((sum, [, n]) => sum + n, 0)).toBe(whole);
  expect(done.map(([kind]) => kind)).not.toContain("fail");
  expect(done.map(([, n]) => n)).toEqual(
    done.map(([, n]) => n).sort((a, b) => b - a),
  );
  expect(mostDone(report, 0)).toEqual([]);
});

describe("A real run", () => {
  const run = (status: Run["status"]): Run => ({
    ...{ id: "r", name: "Write a report", goal: "Why?", status, error: "" },
    ...{ seconds: 20, folder: "/x", agents: [{ id: "lead", name: "Lead" }] },
    steps: [
      {
        ...{ id: "plan", title: "Plan the work", agent: "lead", after: [] },
        ...{ status: "done", model: "claude-opus-5-6", began: 0, ended: 8 },
        acts: [{ at: 3, kind: "write", text: "Two parts" }],
        tries: [{ model: "gpt-6-3-sol", why: "Not signed in", at: 2 }],
        ...{ tokens: 90, cost: 0.01, output: "Two parts.\nMore." },
      },
      {
        ...{ id: "text", title: "Write it", agent: "lead", after: ["plan"] },
        ...{ status: status === "failed" ? "failed" : "running" },
        ...{ model: "claude-opus-5-6", began: 8, acts: [], tries: [] },
        ...{ tokens: 0, cost: null, output: "" },
        ...(status === "failed" ? { ended: 20 } : {}),
      },
    ],
  });

  it("says what goes on, and that it failed where it failed", () => {
    const live = playOf(run("running"), startSettings().models);
    expect(headlineOf(live, momentOf(live, live.total))).toBe(
      "Lead: write it.",
    );
    const over = playOf(run("failed"), startSettings().models);
    expect(headlineOf(over, momentOf(over, over.total))).toBe(
      "It failed: write it.",
    );
    expect(planFile(over, momentOf(over, over.total), true).is).toBe(
      "a real run",
    );
  });

  it("tells who gave up and what came out, in the first line of it", () => {
    const live = playOf(run("running"), startSettings().models);
    const words = saidIn(live).map(({ is, text }) => [is, text]);
    expect(words).toContainEqual(["word", "Two parts."]);
    expect(words.find(([is]) => is === "broke")?.[1]).toContain(
      "gave up: not signed in.",
    );
  });
});
