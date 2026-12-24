import { describe, expect, it } from "vitest";
import {
  cellState,
  cellStateLabel,
  cohortConditionsNote,
  cohortIndex,
  cohortKey,
  competitionRank,
  jointBetween,
  niceTicks,
  positionOn,
  relativeRank,
  scaleFor,
} from "../src/lib/cohort";
import {
  frontierModelById,
  scoreBenchmarkById,
  scoreObservations,
} from "../src/lib/modelScores";
import type { ScoreObservation } from "../src/lib/modelScores";

const nameOf = (id: string) => frontierModelById.get(id)?.name ?? id;
const cohorts = cohortIndex(scoreObservations);
const rankOf = (o: ScoreObservation) =>
  competitionRank(
    o,
    cohorts.get(cohortKey(o.sourceId, o.benchmarkId))!,
    scoreBenchmarkById.get(o.benchmarkId)!,
    nameOf,
  );
const find = (
  modelId: string,
  sourceId: string,
  test: (benchmarkId: string, name: string) => boolean,
) =>
  scoreObservations.filter(
    (o) =>
      o.modelId === modelId &&
      o.sourceId === sourceId &&
      test(o.benchmarkId, scoreBenchmarkById.get(o.benchmarkId)!.name),
  );

// The implementation SourceProfiles shipped before the move, kept verbatim.
function oldRelativeRank(
  value: number,
  values: number[],
  direction: "higher" | "lower",
) {
  if (values.length < 2) return 0.5;
  const worse = values.filter((v) =>
    direction === "higher" ? v < value : v > value,
  ).length;
  const tied = values.filter((v) => v === value).length;
  return (worse + (tied - 1) / 2) / (values.length - 1);
}

// Small deterministic generator so property checks are repeatable.
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe("cell states", () => {
  it("keeps the three missing kinds distinct and never numeric", () => {
    const counts = {
      numeric: 0,
      "not-reported": 0,
      "unlabeled-chart-point": 0,
      "not-applicable": 0,
    };
    for (const o of scoreObservations) counts[cellState(o)]++;
    expect(counts).toEqual({
      numeric: 1664,
      "not-reported": 296,
      "unlabeled-chart-point": 60,
      "not-applicable": 2,
    });
  });

  it("reads the report's own words for each state", () => {
    expect(cellState({ value: 0, displayValue: "0.0%" })).toBe("numeric");
    expect(cellState({ value: null, displayValue: "—" })).toBe("not-reported");
    expect(cellState({ value: null, displayValue: "— partial" })).toBe(
      "not-reported",
    );
    expect(cellState({ value: null, displayValue: "null" })).toBe(
      "not-reported",
    );
    expect(
      cellState({ value: null, displayValue: "Not numerically labeled" }),
    ).toBe("unlabeled-chart-point");
    expect(cellState({ value: null, displayValue: "N/A (max 256K)" })).toBe(
      "not-applicable",
    );
    expect(cellState({ value: Number.NaN, displayValue: "-" })).toBe(
      "not-reported",
    );
    expect(cellStateLabel("numeric", "58%")).toBe("");
    expect(cellStateLabel("not-reported", "—")).toBe("Not reported");
    expect(
      cellStateLabel("unlabeled-chart-point", "Not numerically labeled"),
    ).toBe("Plotted without a number");
    expect(cellStateLabel("not-applicable", "N/A (max 256K)")).toBe(
      "N/A (max 256K)",
    );
  });
});

describe("cohorts and competition ranks", () => {
  it("indexes the 329 exact report + evaluation cohorts", () => {
    expect(cohorts.size).toBe(329);
    for (const [key, list] of cohorts)
      for (const o of list)
        expect(cohortKey(o.sourceId, o.benchmarkId)).toBe(key);
  });

  it("ranks 1,650 cells, leaves 14 singletons and marks 32 tie cohorts (77 cells)", () => {
    let rankable = 0,
      singleton = 0,
      tiedCells = 0;
    const tieCohorts = new Set<string>();
    for (const o of scoreObservations) {
      const rank = rankOf(o);
      if (cellState(o) !== "numeric") {
        expect(rank).toBeNull();
        continue;
      }
      expect(rank).not.toBeNull();
      if (rank!.rankable) rankable++;
      else {
        singleton++;
        expect(rank!.label).toBe("Only result in this report");
      }
      if (rank!.tied) {
        tiedCells++;
        tieCohorts.add(cohortKey(o.sourceId, o.benchmarkId));
        expect(rank!.label.startsWith("=")).toBe(true);
      }
    }
    expect(rankable).toBe(1650);
    expect(singleton).toBe(14);
    expect(tieCohorts.size).toBe(32);
    expect(tiedCells).toBe(77);
  });

  it("gives the checked ranks", () => {
    const [sol] = find(
      "gpt-5-6-sol",
      "openai-gpt-5-6-2026-07-09",
      (id) => id === "gpqa-diamond",
    );
    const solRank = rankOf(sol)!;
    expect(solRank.label).toBe("=1 of 9");
    expect(solRank.tiedWith).toBe(1);
    expect(
      solRank.cohort
        .slice(0, 2)
        .map((c) => c.modelId)
        .sort(),
    ).toEqual(["claude-mythos-preview", "gpt-5-6-sol"]);

    const [inkling] = find(
      "inkling-small",
      "inkling-small",
      (id) => id === "aa-omniscience-index-inkling-small",
    );
    expect(inkling.value).toBe(-9);
    expect(rankOf(inkling)!.label).toBe("6 of 10");

    const [gemini] = find(
      "gemini-3-8-flash",
      "openai-gpt-6-astra-2026-09-03",
      (id) => id === "deepswe-v1-1",
    );
    expect(rankOf(gemini)!.position).toBe(2);
  });

  it("inverts for lower-is-better and orders the cohort best to worst", () => {
    for (const o of scoreObservations) {
      const rank = rankOf(o);
      if (!rank) continue;
      const values = rank.cohort.map((c) => c.value);
      for (let i = 1; i < values.length; i++)
        if (rank.direction === "higher")
          expect(values[i]).toBeLessThanOrEqual(values[i - 1]);
        else expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
      const better = values.filter((v) =>
        rank.direction === "higher" ? v > o.value! : v < o.value!,
      ).length;
      expect(rank.position).toBe(better + 1);
      expect(rank.cohortSize + rank.cohortNonnumeric).toBe(
        cohorts.get(cohortKey(o.sourceId, o.benchmarkId))!.length,
      );
      expect(rank.nonnumericPeers).toHaveLength(rank.cohortNonnumeric);
    }
  });

  it("never widens a cohort beyond its own report and evaluation", () => {
    const [sol] = find(
      "gpt-5-6-sol",
      "openai-gpt-5-6-2026-07-09",
      (id) => id === "gpqa-diamond",
    );
    const everything = competitionRank(
      sol,
      scoreObservations,
      scoreBenchmarkById.get("gpqa-diamond")!,
      nameOf,
    )!;
    expect(everything.label).toBe("=1 of 9");
  });

  it("keeps midrank identical to relativeRank", () => {
    for (const o of scoreObservations) {
      const rank = rankOf(o);
      if (!rank) continue;
      expect(rank.midrank).toBe(
        relativeRank(
          o.value!,
          rank.cohort.map((c) => c.value),
          rank.direction,
        ),
      );
    }
  });

  it("notes when a cohort's conditions differ", () => {
    const cell = (displayValue: string, conditions = "") =>
      ({ displayValue, conditions }) as ScoreObservation;
    expect(cohortConditionsNote([cell("42.0†"), cell("40")])).toBe(
      "Some results carry the report's footnote marks",
    );
    expect(
      cohortConditionsNote([
        cell("40", "Same row does not imply identical harness settings."),
      ]),
    ).toBe("The report notes that one row can use different harnesses");
    expect(cohortConditionsNote([cell("40"), cell("41")])).toBeNull();
  });
});

describe("relativeRank moved from SourceProfiles", () => {
  it("matches the old implementation exactly", () => {
    const next = random(7);
    for (let i = 0; i < 2000; i++) {
      const values = Array.from({ length: 1 + Math.floor(next() * 12) }, () =>
        Math.round(next() * 20 - 10),
      );
      const value = values[Math.floor(next() * values.length)];
      for (const direction of ["higher", "lower"] as const)
        expect(relativeRank(value, values, direction)).toBe(
          oldRelativeRank(value, values, direction),
        );
    }
    expect(relativeRank(-15, [-15, -10, 0, 6], "higher")).toBe(0);
    expect(relativeRank(90, [50, 90, 90, 100], "higher")).toBe(0.5);
    expect(relativeRank(0, [0], "lower")).toBe(0.5);
  });
});

describe("nice ticks and scales", () => {
  const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

  it("never emits more than two decimals", () => {
    const next = random(11);
    for (let i = 0; i < 3000; i++) {
      const a = (next() - 0.5) * 10 ** Math.floor(next() * 8 - 3);
      const b = a + next() * 10 ** Math.floor(next() * 8 - 3);
      const ticks = niceTicks(a, b, 2 + Math.floor(next() * 8));
      for (const t of ticks) {
        expect(decimals(t)).toBeLessThanOrEqual(2);
        expect(t).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
        expect(t).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
      }
    }
    expect(niceTicks(0, 47.05)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(-30, 10)).toEqual([-30, -20, -10, 0, 10]);
    expect(niceTicks(0, 0.15)).toEqual([0, 0.05, 0.1, 0.15]);
  });

  it("gives every real cohort nice ticks inside its domain", () => {
    for (const list of cohorts.values()) {
      const b = scoreBenchmarkById.get(list[0].benchmarkId)!;
      const values = list.flatMap((o) =>
        cellState(o) === "numeric" ? [o.value!] : [],
      );
      const scale = scaleFor(b.unit, b.direction, values);
      expect(scale.key).toBe(
        `${scale.kind}:${scale.min}:${scale.max}:${b.unit}:${b.direction}`,
      );
      for (const t of scale.ticks) {
        expect(decimals(t)).toBeLessThanOrEqual(2);
        expect(t).toBeGreaterThanOrEqual(scale.min);
        expect(t).toBeLessThanOrEqual(scale.max);
      }
      if (values.length < 2) {
        expect(scale.kind).toBe("none");
        continue;
      }
      // Every value fits: nothing is clamped to an edge it lies beyond.
      for (const v of values) {
        expect(v).toBeGreaterThanOrEqual(scale.min);
        expect(v).toBeLessThanOrEqual(scale.max);
      }
    }
  });

  it("picks the scale kind from the unit and the values", () => {
    const percent = scaleFor("%", "higher", [58, 64.6, 90.4]);
    expect(percent).toMatchObject({
      kind: "percent",
      min: 0,
      max: 100,
      caption: "0–100 %",
    });
    expect(percent.ticks).toEqual([0, 25, 50, 75, 100]);
    expect(scaleFor("%", "lower", [1, 27]).key).not.toBe(percent.key);

    const elo = scaleFor("Elo", "higher", [1495, 1748]);
    expect(elo.kind).toBe("range");
    expect(elo.min).toBeGreaterThan(0);
    expect(elo.min).toBeLessThan(1495);
    expect(elo.max).toBeGreaterThan(1748);
    expect(elo.caption).toBe("this report's range, not from zero");
    expect(scaleFor("rating", "higher", [3289, 3471]).kind).toBe("range");

    const signed = scaleFor("score", "higher", [-29.8, -9, 6.9]);
    expect(signed).toMatchObject({
      kind: "signed",
      min: -30,
      max: 10,
      caption: "signed · zero line",
    });
    expect(signed.ticks).toContain(0);

    const zero = scaleFor("score", "higher", [12, 118]);
    expect(zero.kind).toBe("zero");
    expect(zero.min).toBe(0);
    expect(zero.max).toBeGreaterThanOrEqual(118);
    expect(zero.caption).toBe(`0–${zero.max} score`);
    for (const unit of [
      "tasks solved",
      "F1 score",
      "USD",
      "Index score",
      "Brier score",
      "Brier index",
      "1 - OMR-NED",
    ])
      expect(scaleFor(unit, "higher", [0.2, 3]).kind).toBe("zero");

    expect(scaleFor("%", "higher", [58])).toMatchObject({
      kind: "none",
      ticks: [],
      caption: "Only result in this report",
    });
    expect(scaleFor("%", "higher", []).kind).toBe("none");
  });

  it("places values on the scale, clamped to 0…1", () => {
    const signed = scaleFor("score", "higher", [-29.8, 6.9]);
    expect(positionOn(signed, 0)).toBeCloseTo(0.75);
    expect(positionOn(signed, -30)).toBe(0);
    expect(positionOn(scaleFor("%", "higher", [1, 2]), 150)).toBe(1);
    expect(positionOn(scaleFor("%", "higher", [1]), 50)).toBe(0);
  });
});

describe("joints", () => {
  const percentA = scaleFor("%", "higher", [10, 20]).key;
  const percentLower = scaleFor("%", "lower", [10, 20]).key;
  const none = scaleFor("%", "higher", [10]).key;

  it("follows the truth table", () => {
    expect(jointBetween(null, { scaleKey: percentA, sourceId: "a" })).toBe(
      "break",
    );
    expect(
      jointBetween(
        { scaleKey: percentA, sourceId: "a" },
        { scaleKey: percentA, sourceId: "a" },
      ),
    ).toBe("continuous");
    expect(
      jointBetween(
        { scaleKey: percentA, sourceId: "a" },
        { scaleKey: percentA, sourceId: "b" },
      ),
    ).toBe("splice");
    expect(
      jointBetween(
        { scaleKey: percentA, sourceId: "a" },
        { scaleKey: percentLower, sourceId: "a" },
      ),
    ).toBe("break");
    expect(
      jointBetween(
        { scaleKey: none, sourceId: "a" },
        { scaleKey: none, sourceId: "a" },
      ),
    ).toBe("break");
    expect(
      jointBetween(
        { scaleKey: percentA, sourceId: "a" },
        { scaleKey: none, sourceId: "a" },
      ),
    ).toBe("break");
  });
});
