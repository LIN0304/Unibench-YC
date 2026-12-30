import "./clock";
import { describe, expect, it } from "vitest";
import cases from "./fixtures/router-cases.json";
import start from "../data/router/start.json";
import { flowOf } from "../src/agents/flow";
import { cellsOf, pictureOf } from "../src/agents/pictures";
import type { ViewId } from "../src/agents/pictures";
import {
  YOU,
  actKinds,
  orderOf,
  playOf,
  rehearse,
  savedBy,
  stepAt,
} from "../src/agents/play";
import type { Run } from "../src/agents/play";
import {
  kindOf,
  kinds,
  publicNumbers,
  readSettings,
  route,
  startSettings,
  tasks,
  teamOf,
  winnerOf,
} from "../src/agents/routing";
import type { Settings } from "../src/agents/routing";
import { isHeld } from "../src/lib/publicModels";
import { models as known } from "../src/space/data";
import { ROOMS, cells, covering, outside, written } from "./written";

interface Case {
  name: string;
  kind: string;
  source: string;
  why: string;
  order: string[];
  scores?: Settings["scores"];
  rule?: Settings["rule"];
  lead?: string;
  off?: string[];
}
const settingsOf = ({ scores, rule, lead, off = [] }: Partial<Case>) => {
  const settings = startSettings();
  return {
    ...settings,
    ...(scores && { scores }),
    ...(rule && { rule }),
    ...(lead && { lead }),
    models: settings.models.map((model) => ({
      ...model,
      on: !off.includes(model.id),
    })),
  };
};

describe("who gets a job", () => {
  // tests/test_local_router.py reads the same cases: the page and the
  // computer must never send a job to two different models.
  it.each(cases as unknown as Case[])("$name", (one) => {
    const { source, why, models } = route(settingsOf(one), one.kind);
    expect([source, why]).toEqual([one.source, one.why]);
    expect(models.map(({ id }) => id).slice(0, one.order.length)).toEqual(
      one.order,
    );
    expect(models.map(({ id }) => id)).not.toContain(one.off?.[0]);
  });
  it("is nobody when every model is off", () => {
    const off = start.models.map(({ id }) => id);
    expect(winnerOf(settingsOf({ off }), "build")).toBeUndefined();
    expect(route(settingsOf({ off }), "write").models).toEqual([]);
  });
  it("starts with models anyone can use, measured by a test we have", () => {
    const names = new Set(known.map(({ name }) => name));
    for (const model of startSettings().models) {
      expect(names, model.name).toContain(model.name);
      expect(isHeld(model.name), model.name).toBe(false);
    }
    for (const { id, test } of kinds)
      if (test)
        expect(
          start.models.some((model) => publicNumbers[model.id][id] >= 0),
          id,
        ).toBe(true);
  });
  it("believes nothing it kept without a look", () => {
    const settings = settingsOf({ scores: { "glm-5-4": { build: 90 } } });
    expect(readSettings(JSON.stringify(settings))).toEqual(settings);
    for (const bad of [null, "", "{", "[]", "{}", '{"version":2}', "null"])
      expect(readSettings(bad), String(bad)).toBeNull();
    const odd = readSettings(
      JSON.stringify({
        ...settings,
        models: [...settings.models, { id: "x", name: "X", runner: "rm -rf" }],
        scores: {
          "glm-5-4": { build: 101, plan: 7, dance: 50, look: "9", count: 3.5 },
          nobody: { build: 5 },
        },
        rule: { mode: "worst", within: 900 },
        lead: 4,
      }),
    )!;
    expect(odd.models).toHaveLength(settings.models.length);
    expect(odd.scores).toEqual({ "glm-5-4": { plan: 7 } });
    expect(odd.rule).toEqual({ mode: "best", within: 50 });
    expect(odd.lead).toBe("");
  });
});

describe.each(tasks.map((task) => ({ name: task.name, task })))(
  "the job “$name”",
  ({ task }) => {
    const play = rehearse(task, startSettings());
    it("waits for what a step needs, and gives an agent one step at a time", () => {
      for (const [i, step] of play.steps.entries()) {
        expect(step.end).toBeGreaterThan(step.start);
        for (const from of step.after) {
          expect(from).toBeLessThan(i);
          expect(step.start).toBeGreaterThan(play.steps[from].end);
        }
        for (const other of play.steps.slice(0, i))
          if (other.agent === step.agent)
            expect(step.start).toBeGreaterThan(other.end);
        for (const act of step.acts) {
          expect(actKinds).toContain(act.kind);
          expect(act.at).toBeGreaterThan(step.start);
          expect(act.at).toBeLessThan(step.end);
        }
      }
    });
    it("is worked on by the models the router names, and passed by the reader", () => {
      expect(play.steps.some(({ agent }) => agent === YOU)).toBe(true);
      for (const [i, step] of play.steps.entries()) {
        const { kind } = task.steps[i];
        if (kind) expect(kindOf(kind).name).toBeTruthy();
        expect(step.model?.name).toBe(
          kind
            ? startSettings().models.find(
                ({ id }) =>
                  id === teamOf(startSettings(), task)[kind].models[0].id,
              )!.name
            : undefined,
        );
      }
      const { alone, together } = savedBy(play);
      expect(together).toBeLessThanOrEqual(alone + 1e-9);
      expect(together).toBeGreaterThan(0);
      expect(stepAt(play, 0)).toBe(0);
      expect(stepAt(play, play.total)).toBe(play.steps.length - 1);
    });
    it("says what is done in a few words each, and what came of it", () => {
      for (const { agent, acts, result } of play.steps) {
        if (agent === YOU) continue;
        expect(result!.length).toBeLessThanOrEqual(32);
        for (const { text } of acts) {
          expect(text).toBeTruthy();
          expect(text!.length).toBeLessThanOrEqual(32);
        }
      }
    });
    it("goes to the next best model where one breaks, wherever it breaks", () => {
      for (const step of play.steps) {
        if (step.agent === YOU) continue;
        const order = orderOf(startSettings(), step.route!);
        for (const after of [0, 1, step.acts.length]) {
          const other = rehearse(task, startSettings(), {
            breaks: { [step.id]: after },
          });
          const broken = other.steps.find(({ id }) => id === step.id)!;
          expect(broken.tries).toHaveLength(1);
          expect(broken.tries[0].model?.name).toBe(order[0].name);
          expect(broken.model?.name).toBe(order[1].name);
          // The next one does all of it again.
          const mine = broken.acts.filter(
            ({ at }) => at > broken.tries[0].end!,
          );
          expect(mine.map(({ kind }) => kind)).toEqual(
            step.acts.map(({ kind }) => kind),
          );
          expect(broken.acts).toHaveLength(after + 1 + step.acts.length);
          expect(other.total).toBeGreaterThanOrEqual(play.total);
          // Nobody else is touched by it, only later.
          for (const [i, one] of other.steps.entries())
            if (one.id !== step.id)
              expect(one.acts).toHaveLength(play.steps[i].acts.length);
        }
      }
    });
    it("goes to the model the reader names, and to nobody who is off", () => {
      const step = play.steps[0];
      const settings = startSettings();
      const other = settings.models.find(
        ({ name }) => name !== step.model!.name,
      )!;
      const given = { [step.id]: other.id };
      expect(rehearse(task, settings, { given }).steps[0].model?.name).toBe(
        other.name,
      );
      other.on = false;
      expect(rehearse(task, settings, { given }).steps[0].model?.name).toBe(
        step.model!.name,
      );
    });
    it.each(ROOMS)("is drawn inside a $name, at any moment", (room) => {
      for (const view of ["map", "done", "time"] as ViewId[])
        for (const at of [0, 0.35, 0.7, 1]) {
          const hand = { at: () => at, going: () => false };
          const picture = pictureOf(view, play, room, hand);
          expect(outside(picture, room, 14), `${view} ${at}`).toEqual([]);
          expect(covering(written(picture)), `${view} ${at}`).toEqual([]);
          // A name stands clear of the cells of its row and the row above.
          for (const { text, x, y, size = 14 } of picture.labels)
            expect(
              cells(picture.sheet).filter(
                (cell) =>
                  cell.r > 1 &&
                  Math.abs(cell.y - y) < cell.r + size * 0.4 &&
                  cell.x - x > -cell.r &&
                  cell.x - x < text.length * size * 0.5,
              ),
              text,
            ).toEqual([]);
        }
    });
  },
);

describe("a real run", () => {
  const run: Run = {
    ...{ id: "20261230-000000-abcd", name: "Write a report", goal: "Why?" },
    ...{ status: "waiting", error: "", seconds: 4000, folder: "/tmp" },
    agents: [
      { id: "lead", name: "Lead" },
      { id: "finder", name: "Finder" },
    ],
    steps: [
      {
        ...{ id: "plan", title: "Plan", agent: "lead", after: [] },
        ...{ status: "done", model: "claude-opus-5-6", began: 0, ended: 20 },
        acts: [{ at: 5, kind: "write", text: "The plan" }],
        ...{ tries: [], tokens: 10, cost: null, output: "One, two." },
      },
      {
        ...{ id: "ok", title: "You agree", agent: "you", after: ["plan"] },
        ...{ status: "waiting", model: null, began: 20, acts: [] },
        ...{ tries: [], tokens: 0, cost: null, output: "" },
      },
      {
        ...{ id: "facts", title: "Find", agent: "finder", after: ["ok"] },
        ...{ status: "queued", model: null, acts: [] },
        ...{ tries: [], tokens: 0, cost: null, output: "" },
      },
    ],
  };
  it("does not count the hour the reader was away as work", () => {
    const play = playOf(run, startSettings());
    expect(play.waits).toBe(true);
    expect(play.total).toBeLessThan(400);
    expect(play.steps[0]).toMatchObject({ agent: 0, start: 0, end: 20 });
    expect(play.steps[0].model?.name).toBe("Claude Opus 5.6");
    expect(play.steps[1].agent).toBe(YOU);
    expect(play.steps[2].start).toBe(Infinity);
    expect(savedBy(play)).toEqual({ alone: 20, together: 20 });
  });
  it("is drawn while it waits, with an act it has no name for", () => {
    const odd = {
      ...run,
      steps: run.steps.map((step) => ({
        ...step,
        acts: step.acts.map((act) => ({ ...act, kind: "juggle" })),
      })),
    };
    const play = playOf(odd, startSettings());
    expect(play.steps[0].acts[0].kind).toBe("run");
    for (const room of ROOMS)
      for (const view of ["map", "done", "time"] as ViewId[]) {
        const hand = { at: () => 1, going: () => false };
        const picture = pictureOf(view, play, room, hand);
        expect(outside(picture, room, 14), view).toEqual([]);
      }
  });
  it("lets one cell stand for several things done, and loses none", () => {
    const acts = Array.from({ length: 700 }, (_, at) => ({
      ...{ at, kind: "read" as const },
    }));
    const cells = cellsOf(acts, 60);
    expect(cells.length).toBeLessThanOrEqual(60);
    expect(cells.reduce((sum, { count }) => sum + count, 0)).toBe(700);
  });
});

describe("the router's own picture", () => {
  it.each(ROOMS)("stands inside a $name", (room) => {
    const off = start.models.slice(1).map(({ id }) => id);
    const each = Object.fromEntries(
      kinds.map(({ id }, i) => [start.models[i].id, { [id]: 90 }]),
    );
    for (const one of [{}, { off }, { scores: each }]) {
      const picture = flowOf(settingsOf(one), room);
      expect(outside(picture, room, 14)).toEqual([]);
      for (const { x, y, text } of picture.labels) {
        expect(x, text).toBeGreaterThanOrEqual(0);
        expect(x, text).toBeLessThanOrEqual(room.w);
        expect(y, text).toBeGreaterThanOrEqual(0);
        expect(y, text).toBeLessThanOrEqual(room.h);
      }
    }
    const nobody = settingsOf({ off: start.models.map(({ id }) => id) });
    expect(outside(flowOf(nobody, room), room, 14)).toEqual([]);
  });
});
