import { describe, expect, it } from "vitest";
import {
  dateNumber,
  mergeScoreDatasets,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
  frontierModels,
  type ScoreDataset,
} from "../src/lib/modelScores";
import { validateScoreDataset } from "../src/lib/scoreContracts";

const fixture = (): ScoreDataset => ({
  models: [
    { id: "model-a", name: "Model A", provider: "Provider", releasedAt: null },
  ],
  sources: [
    {
      id: "source-a",
      name: "Report A",
      url: "https://example.org/report",
      publishedAt: "2026-09-12",
      retrievedAt: "2026-09-12T08:00:00Z",
      kind: "report",
      notes: "Publisher evidence",
    },
  ],
  benchmarks: [
    {
      id: "evaluation-a",
      name: "Evaluation A",
      domain: "coding",
      unit: "%",
      direction: "higher",
      catalogIds: [],
    },
  ],
  observations: [
    {
      id: "observation-a",
      modelId: "model-a",
      sourceId: "source-a",
      benchmarkId: "evaluation-a",
      date: "2026-09-12",
      value: null,
      displayValue: "—",
      conditions: "Missing in source",
    },
  ],
});

describe("Score ingestion trust boundary", () => {
  it("accepts metadata-only releases without inventing observations", () => {
    const bundle = fixture();
    bundle.sources = [];
    bundle.benchmarks = [];
    bundle.observations = [];
    Object.assign(bundle.models[0], {
      releaseSourceUrl: "https://example.org/release",
      verifiedAt: "2026-09-12T08:00:00Z",
    });
    const merged = mergeScoreDatasets([bundle]);
    expect(merged.observations).toEqual([]);
    expect(merged.models[0].releaseSourceUrl).toBe(
      "https://example.org/release",
    );
  });

  it.each([
    { releaseSourceUrl: "javascript:alert(1)" },
    { verifiedAt: "2026-02-30T00:00:00Z" },
    { verifiedAt: "not verified" },
  ])("rejects malformed optional release provenance: %j", (provenance) => {
    const bundle = fixture();
    Object.assign(bundle.models[0], provenance);
    expect(() => mergeScoreDatasets([bundle])).toThrow(/invalid score/i);
  });
  it.each([
    null,
    [],
    {},
    { observations: [] },
    { sources: [], models: [], benchmarks: [], observations: "invalid" },
  ])("rejects malformed bundle shapes: %j", (bundle) => {
    expect(() => validateScoreDataset(bundle)).toThrow(/invalid score data/i);
  });

  it.each(["sources", "models", "benchmarks", "observations"] as const)(
    "rejects a duplicate %s identity within one bundle",
    (table) => {
      const bundle = fixture();
      (bundle[table] as { id: string }[]).push({ ...bundle[table][0] });
      expect(() => mergeScoreDatasets([bundle])).toThrow(/duplicate/i);
    },
  );

  it.each(["modelId", "sourceId", "benchmarkId"] as const)(
    "rejects unresolved %s rather than exporting unlabeled evidence",
    (field) => {
      const bundle = fixture();
      bundle.observations[0][field] = "missing-id";
      expect(() => mergeScoreDatasets([bundle])).toThrow(
        /unresolved.*relationship/i,
      );
    },
  );

  it.each([NaN, Infinity, -Infinity, "87", undefined])(
    "rejects nonnumeric and nonfinite score values: %j",
    (value) => {
      const bundle = fixture();
      Object.assign(bundle.observations[0], { value });
      expect(() => mergeScoreDatasets([bundle])).toThrow(
        /invalid numeric score/i,
      );
    },
  );

  it.each([-0.1, 100.1])(
    "rejects percentages outside their source scale: %s",
    (value) => {
      const bundle = fixture();
      bundle.observations[0].value = value;
      expect(() => mergeScoreDatasets([bundle])).toThrow(/percentage/i);
    },
  );

  it("preserves a real zero, explicit null and extra provenance without mutating inputs", () => {
    const bundle = fixture();
    const original = structuredClone(bundle);
    const merged = mergeScoreDatasets([bundle]);
    expect(merged.observations[0].value).toBeNull();
    expect(bundle).toEqual(original);
    Object.assign(bundle.observations[0], {
      value: 0,
      displayValue: "0.00%",
      sourceLine: 42,
    });
    expect(mergeScoreDatasets([bundle]).observations[0]).toMatchObject({
      value: 0,
      displayValue: "0.00%",
      sourceLine: 42,
    });
  });

  it.each([
    "2026-02-30",
    "2026-09-31",
    "2026-9-1",
    "2026-09-12 trailing",
    "invalid",
  ])(
    "does not normalize invalid dates into plausible publication dates: %s",
    (date) => {
      expect(Number.isNaN(dateNumber(date))).toBe(true);
      const bundle = fixture();
      bundle.observations[0].date = date;
      expect(() => mergeScoreDatasets([bundle])).toThrow(/invalid score date/i);
    },
  );

  it("rejects a publication date that differs from its source", () => {
    const bundle = fixture();
    bundle.observations[0].date = "2026-09-11";
    expect(() => mergeScoreDatasets([bundle])).toThrow(
      /publication date conflicts/i,
    );
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "https://secret@example.org/report",
    "not a URL",
  ])("rejects unsafe source references: %s", (url) => {
    const bundle = fixture();
    bundle.sources[0].url = url;
    expect(() => mergeScoreDatasets([bundle])).toThrow(/source URL/i);
  });

  it.each([{ name: "Different model" }, { provider: "Different provider" }])(
    "rejects a model identity collision: %j",
    (change) => {
      const original = fixture();
      const conflicting = fixture();
      conflicting.observations = [];
      Object.assign(conflicting.models[0], change);
      expect(() => mergeScoreDatasets([original, conflicting])).toThrow(
        /model identity conflict/i,
      );
    },
  );

  it("rejects a protocol collision that would change routing domains", () => {
    const original = fixture();
    const conflicting = fixture();
    conflicting.observations = [];
    conflicting.benchmarks[0].domain = "safety";
    expect(() => mergeScoreDatasets([original, conflicting])).toThrow(
      /benchmark protocol conflict/i,
    );
  });

  it("accepts the entire imported collection with all provenance retained", () => {
    const bundle = {
      sources: scoreSources,
      models: frontierModels,
      benchmarks: scoreBenchmarks,
      observations: scoreObservations,
    };
    expect(mergeScoreDatasets([bundle]).observations).toEqual(
      scoreObservations,
    );
  });
});
