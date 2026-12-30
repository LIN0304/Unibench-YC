import { describe, expect, it } from "vitest";
import { billOf, versus } from "../src/agents/cost";
import type { Bill } from "../src/agents/cost";
import { rehearse } from "../src/agents/play";
import { kinds, startSettings, tasks, teamOf } from "../src/agents/routing";
import type { Settings } from "../src/agents/routing";
import { whyOf } from "../src/agents/why";

const bill = (less: Partial<Bill>): Bill => ({
  ...{ shares: [], cost: 100, points: 90, unpriced: [], unscored: [] },
  ...less,
});
const only = (settings: Settings, ...names: string[]): Settings => ({
  ...settings,
  models: settings.models.filter(({ name }) => names.includes(name)),
});

describe.each(tasks)("the job “$name”, both ways", (task) => {
  const settings = startSettings();
  const best = billOf(task, settings, "best");
  const value = billOf(task, settings, "value");

  it("has a part for each agent, which add up to the whole", () => {
    for (const one of [best, value]) {
      expect(one.shares.map(({ agent }) => agent)).toEqual(
        task.agents.map((_, i) => i),
      );
      expect(one.shares.reduce((sum, { cost }) => sum + cost, 0)).toBeCloseTo(
        one.cost!,
        6,
      );
      for (const { model } of one.shares) expect(model).toBeDefined();
    }
    // The same work, whoever does it.
    expect(value.shares.map(({ amount }) => amount)).toEqual(
      best.shares.map(({ amount }) => amount),
    );
  });

  it("is shared by several companies, and is cheaper by value", () => {
    for (const { shares } of [best, value])
      expect(new Set(shares.map(({ model }) => model!.maker)).size).toBe(3);
    expect(value.cost!).toBeLessThan(best.cost!);
    // Good enough was at most five points below, for each kind of work.
    expect(value.points!).toBeGreaterThan(best.points! - 5);
  });

  it("is checked by a company that did not make it", () => {
    const { steps } = rehearse(task, settings);
    for (const [i, { kind, after }] of task.steps.entries()) {
      if (kind !== "check") continue;
      for (const id of after) {
        const made = steps[task.steps.findIndex((step) => step.id === id)];
        expect(made.model?.maker).not.toBe(steps[i].model?.maker);
      }
    }
  });
});

describe("what is said of the two", () => {
  it("names what is saved and what is lost", () => {
    const said = (value: Partial<Bill>) => versus(bill({}), bill(value)).words;
    expect(said({ cost: 46, points: 89 })).toBe(
      "Best value: 54% cheaper, 1 point lower.",
    );
    expect(said({ cost: 46, points: 78 })).toContain("12 points lower");
    expect(said({ cost: 80, points: 90.2 })).toBe(
      "Best value: 20% cheaper, same score.",
    );
    expect(said({ points: 92 })).toBe(
      "Best value: no cheaper here, 2 points higher.",
    );
    expect(said({ cost: 125 })).toContain("25% dearer");
    expect(said({ cost: 50, points: null })).toBe("Best value: 50% cheaper.");
  });

  it("names no saving where a price is not known", () => {
    const settings = only(startSettings(), "Kimi K3.1 Pro", "GLM-5.4");
    const best = billOf(tasks[0], settings, "best");
    expect(best.cost).toBeNull();
    expect(best.unpriced).toEqual(["Kimi K3.1 Pro"]);
    const { less, words } = versus(best, billOf(tasks[0], settings, "value"));
    expect(less).toBeNull();
    expect(words).not.toMatch(/\d/);
  });

  it("says in a sentence why a model has the work", () => {
    const say = (mode: "best" | "value", kind: string, part = {}) => {
      const settings = {
        ...startSettings(),
        ...{ rule: { mode, within: 5 }, ...part },
      };
      const { name } = kinds.find(({ id }) => id === kind)!;
      return whyOf(
        teamOf(settings)[kind],
        kinds.find(({ id }) => id === kind)!,
        mode === "value",
        Boolean(settings.lead),
      ).replace(name, "X");
    };
    expect(say("best", "build")).toBe("Best at “X”, by a public test.");
    expect(say("best", "plan")).toMatch(/^\d are too close to call, so the/);
    expect(say("best", "check")).toContain("did not make what it checks");
    expect(say("best", "write")).toContain("the planner gets it");
    expect(say("best", "write", { lead: "glm-5-4" })).toContain("your lead");
    expect(say("value", "find")).toMatch(/^\d points? below the best at “X”/);
    expect(say("value", "build")).toContain("Nobody cheaper comes close");
    expect(say("best", "build", { scores: { "glm-5-4": { build: 10 } } })).toBe(
      "Best at “X”, by your own scores.",
    );
  });
});
