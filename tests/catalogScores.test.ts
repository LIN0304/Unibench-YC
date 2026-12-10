import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as catalogScores from "../src/lib/catalogScores";
import {
  catalogMappingCoverage,
  catalogScoreCohortCount,
  catalogScoreCohorts,
} from "../src/lib/catalogScores";
import { atlas } from "../src/lib/catalog";
import { cellState, cohortKey } from "../src/lib/cohort";
import {
  scoreBenchmarks,
  scoreObservations,
  scoreSourceById,
} from "../src/lib/modelScores";

// Reported results for a catalog record: one entry per exact report and
// evaluation, counted by the cells' own states, never pooled.

const catalogIds = atlas.benchmarks.map((b) => b.id);

describe("catalogScoreCohorts", () => {
  it("lists Terminal-Bench 4.0's four report cohorts, each its own evaluation", () => {
    const cohorts = catalogScoreCohorts("B0125");
    expect(cohorts).toHaveLength(4);
    expect(new Set(cohorts.map((c) => c.benchmarkId)).size).toBe(4);
    expect(new Set(cohorts.map((c) => c.sourceId)).size).toBe(4);
    expect(catalogScoreCohortCount("B0125")).toBe(4);
    // Each cohort keeps its own unit and direction: three are percent, one
    // report printed a score.
    expect(cohorts.map((c) => c.unit).sort()).toEqual(["%", "%", "%", "score"]);
    expect(cohorts.every((c) => c.direction === "higher")).toBe(true);
  });

  it("gives SWE-bench Pro Public one cohort with its 10 numeric cells", () => {
    const cohorts = catalogScoreCohorts("B0007");
    expect(cohorts).toHaveLength(1);
    expect(cohorts[0].counts).toEqual({
      numeric: 10,
      notReported: 0,
      plottedWithoutNumber: 0,
      notApplicable: 0,
    });
  });

  it("reaches 85 catalog records, every one of them in the catalog", () => {
    const reached = catalogIds.filter((id) => catalogScoreCohorts(id).length);
    expect(reached).toHaveLength(85);
    const mapped = new Set(scoreBenchmarks.flatMap((b) => b.catalogIds));
    expect([...mapped].every((id) => catalogIds.includes(id))).toBe(true);
    expect(mapped.size).toBe(85);
  });

  it("gives CharXiv no cohort, so the inspector states the mapping's reach", () => {
    expect(catalogScoreCohorts("B0435")).toEqual([]);
    expect(catalogScoreCohortCount("B0435")).toBe(0);
  });

  it("counts each cohort's cells by cellState, kinds kept apart", () => {
    const expected = new Map<string, Record<string, number>>();
    for (const o of scoreObservations) {
      const key = cohortKey(o.sourceId, o.benchmarkId);
      const tally = expected.get(key) ?? {};
      const state = cellState(o);
      tally[state] = (tally[state] ?? 0) + 1;
      expected.set(key, tally);
    }
    let kinds = { notReported: 0, plotted: 0, notApplicable: 0 };
    for (const id of catalogIds)
      for (const c of catalogScoreCohorts(id)) {
        const tally = expected.get(cohortKey(c.sourceId, c.benchmarkId))!;
        expect(c.counts).toEqual({
          numeric: tally.numeric ?? 0,
          notReported: tally["not-reported"] ?? 0,
          plottedWithoutNumber: tally["unlabeled-chart-point"] ?? 0,
          notApplicable: tally["not-applicable"] ?? 0,
        });
        // Every count is a whole number of cells.
        for (const n of Object.values(c.counts))
          expect(Number.isInteger(n) && n >= 0).toBe(true);
        kinds = {
          notReported: kinds.notReported + c.counts.notReported,
          plotted: kinds.plotted + c.counts.plottedWithoutNumber,
          notApplicable: kinds.notApplicable + c.counts.notApplicable,
        };
      }
    // The mapped cohorts include missing cells of more than one kind, so the
    // split is exercised, not vacuous.
    expect(kinds.notReported).toBeGreaterThan(0);
  });

  it("names each cohort by its own report, date or null, and evaluation", () => {
    for (const id of catalogIds)
      for (const c of catalogScoreCohorts(id)) {
        const source = scoreSourceById.get(c.sourceId)!;
        expect(c.sourceName).toBe(source.name);
        expect(c.publishedAt).toBe(source.publishedAt ?? null);
        const benchmark = scoreBenchmarks.find((b) => b.id === c.benchmarkId)!;
        expect(c.benchmarkName).toBe(benchmark.name);
        expect(c.unit).toBe(benchmark.unit);
        expect(c.direction).toBe(benchmark.direction);
        expect(benchmark.catalogIds).toContain(id);
      }
    // An undated report is named as such, never given a date.
    const fable = catalogScoreCohorts("B0125").find(
      (c) => c.sourceId === "claude-fable-5-1-mythos-5-1",
    );
    expect(fable?.publishedAt).toBeNull();
  });

  it("orders by publication date, undated last, then report and evaluation name", () => {
    for (const id of catalogIds) {
      const cohorts = catalogScoreCohorts(id);
      for (let i = 1; i < cohorts.length; i++) {
        const a = cohorts[i - 1];
        const b = cohorts[i];
        if (a.publishedAt === null) expect(b.publishedAt).toBeNull();
        else if (b.publishedAt !== null && a.publishedAt !== b.publishedAt)
          expect(a.publishedAt < b.publishedAt).toBe(true);
        else if (a.publishedAt === b.publishedAt) {
          const byName = a.sourceName.localeCompare(b.sourceName, "en");
          expect(byName).toBeLessThanOrEqual(0);
          if (byName === 0)
            expect(
              a.benchmarkName.localeCompare(b.benchmarkName, "en"),
            ).toBeLessThanOrEqual(0);
        }
      }
    }
    expect(catalogScoreCohorts("B0125").map((c) => c.publishedAt)).toEqual([
      "2026-09-02",
      "2026-09-03",
      "2026-09-10",
      null,
    ]);
  });

  it("hands out copies, so one caller cannot change the next record's counts", () => {
    const first = catalogScoreCohorts("B0007");
    first[0].counts.numeric = 999;
    expect(catalogScoreCohorts("B0007")[0].counts.numeric).toBe(10);
  });
});

describe("catalogMappingCoverage", () => {
  it("links 165 of the 316 evaluations in the Model scores snapshot", () => {
    expect(catalogMappingCoverage()).toEqual({ linked: 165, total: 316 });
  });
});

describe("no pooled figures and no absence claims", () => {
  it("exports only the three cohort functions: nothing returns a total of values", () => {
    const exported = Object.entries(catalogScores)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name)
      .sort();
    expect(exported).toEqual([
      "catalogMappingCoverage",
      "catalogScoreCohortCount",
      "catalogScoreCohorts",
    ]);
    // A cohort carries counts of cells and no value field at all.
    const keys = Object.keys(catalogScoreCohorts("B0125")[0]).sort();
    expect(keys).toEqual([
      "benchmarkId",
      "benchmarkName",
      "counts",
      "direction",
      "publishedAt",
      "sourceId",
      "sourceName",
      "unit",
    ]);
    const source = readFileSync("src/lib/catalogScores.ts", "utf8");
    expect(source).not.toMatch(/\.value\b/);
  });

  it("never claims a record has no results or that none were imported", () => {
    for (const file of [
      "src/components/Inspector.tsx",
      "src/lib/catalogScores.ts",
    ]) {
      const source = readFileSync(file, "utf8");
      for (const phrase of [
        /no reported results/i,
        /no results/i,
        /none imported/i,
        /not in the snapshot/i,
      ])
        expect(source, `${file} ${phrase}`).not.toMatch(phrase);
    }
  });
});
