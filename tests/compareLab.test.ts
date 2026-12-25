import { describe, expect, it } from "vitest";
import { benchmarks, byId } from "../src/lib/catalog";
import {
  MAX_TESTS,
  STARTING_SETS,
  cohortId,
  factsOf,
  findTests,
  linksOf,
  mentionsOf,
  openingReports,
  reportsOf,
  resultsOf,
  sharedModels,
} from "../src/lib/compareLab";
import { scoreObservations, scoreSourceById } from "../src/lib/modelScores";

// The Comparison lab's reading of the snapshot. Every number it shows is one
// a report published, missing ones are words, and nothing is averaged.

const scored = benchmarks.filter((b) => reportsOf(b.id).length > 0);

describe("starting sets", () => {
  it("offer real tests that fit and that have published scores", () => {
    for (const set of STARTING_SETS) {
      expect(set.ids.length).toBeGreaterThan(1);
      expect(set.ids.length).toBeLessThanOrEqual(MAX_TESTS);
      for (const id of set.ids) {
        expect(byId.get(id), id).toBeDefined();
        expect(reportsOf(id).length, id).toBeGreaterThan(0);
      }
    }
  });
});

describe("reports", () => {
  it("run newest first, with undated ones last", () => {
    for (const { id } of scored) {
      const dates = reportsOf(id).map((r) => r.publishedAt ?? "");
      expect(dates, id).toEqual([...dates].sort().reverse());
    }
  });

  it("open each column on one of that test's own reports", () => {
    const ids = STARTING_SETS.flatMap((set) => set.ids);
    const open = openingReports(ids);
    for (const id of ids)
      expect(
        reportsOf(id).map((r) => cohortId(r)),
        id,
      ).toContain(open.get(id));
  });

  it("open every column on one shared report when there is one", () => {
    let shared = 0;
    for (const { ids } of STARTING_SETS) {
      const common = ids
        .map((id) => new Set(reportsOf(id).map((r) => r.sourceId)))
        .reduce((a, b) => new Set([...a].filter((s) => b.has(s))));
      if (!common.size) continue;
      shared += 1;
      const open = openingReports(ids);
      const sources = ids.map((id) => open.get(id)!.split("|")[0]);
      expect(new Set(sources).size).toBe(1);
      expect(common).toContain(sources[0]);
    }
    expect(shared).toBeGreaterThan(0);
  });
});

describe("results", () => {
  const cohorts = scored.flatMap((b) => reportsOf(b.id));

  it("print exactly the cells their report published", () => {
    const real = new Set(
      scoreObservations.map(
        (o) => `${o.sourceId}|${o.benchmarkId}|${o.modelId}`,
      ),
    );
    for (const cohort of cohorts)
      for (const row of resultsOf(cohort).rows)
        expect(
          real.has(`${cohort.sourceId}|${cohort.benchmarkId}|${row.modelId}`),
          `${cohort.sourceId} ${cohort.benchmarkId} ${row.modelId}`,
        ).toBe(true);
  });

  it("say a missing score in words and never draw it", () => {
    let missing = 0;
    for (const cohort of cohorts)
      for (const row of resultsOf(cohort).rows)
        if (row.value === null) {
          missing += 1;
          expect(row.text).toMatch(/[a-z]{3}/i);
          expect(row.text).not.toMatch(/^0/);
          expect(row.at).toBeNull();
        }
    expect(missing).toBeGreaterThan(0);
  });

  it("keep every mark on its scale and light only the best", () => {
    for (const cohort of cohorts) {
      const { rows } = resultsOf(cohort);
      for (const row of rows)
        if (row.at !== null) {
          expect(row.at).toBeGreaterThanOrEqual(0);
          expect(row.at).toBeLessThanOrEqual(1);
        }
      const best = rows.filter((r) => r.best);
      const values = new Set(best.map((r) => r.value));
      expect(values.size).toBeLessThanOrEqual(1);
      expect(best.every((r) => r.value !== null)).toBe(true);
    }
  });
});

describe("what the tests share", () => {
  it("follows only models with a number in two or more columns", () => {
    const columns = ["B0125", "B0128"].map((id) => resultsOf(reportsOf(id)[0]));
    for (const model of sharedModels(columns)) {
      const found = columns.filter((c) =>
        c.rows.some((r) => r.modelId === model.modelId && r.value !== null),
      );
      expect(found.length, model.name).toBeGreaterThan(1);
    }
  });

  it("splits the record into what differs and what is the same", () => {
    const tests = ["B0125", "B0128", "B0129"].map((id) => byId.get(id)!);
    const { differ, same } = factsOf(tests);
    for (const row of differ)
      expect(new Set(row.values).size).toBeGreaterThan(1);
    const labels = [...differ, ...same].map((row) => row.label);
    expect(new Set(labels).size).toBe(labels.length);
    // One test has nothing to be the same as.
    expect(factsOf([tests[0]]).same).toEqual([]);
  });

  it("links only to addresses the record or a report gives", () => {
    for (const b of benchmarks) {
      for (const link of linksOf(b)) expect(link.url).toMatch(/^https?:/);
      for (const m of mentionsOf(b))
        if (m.url) expect(m.url).toMatch(/^https?:/);
    }
    expect(scoreSourceById.size).toBeGreaterThan(0);
  });
});

describe("the picker's search", () => {
  it("needs every word and puts tests with scores first", () => {
    const all = findTests("");
    expect(all).toHaveLength(benchmarks.length);
    const counts = all.map((r) => r.reports);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    const terminal = findTests("terminal bench");
    expect(terminal.length).toBeGreaterThan(0);
    expect(findTests("terminal zzzz")).toEqual([]);
  });
});
