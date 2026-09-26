import { describe, expect, it } from "vitest";
import {
  calculateScenario,
  compareRecordedFields,
  normalizeScenario,
  rawScoreDelta,
  releaseCoverage,
  scenarioPresets,
} from "../src/lib/frontierLab";
import type {
  ReleaseRegistryEntry,
  ScenarioAssumptions,
} from "../src/lib/frontierLab";
import type {
  ScoreBenchmark,
  ScoreDataset,
  ScoreObservation,
} from "../src/lib/modelScores";
import {
  frontierModels,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "../src/lib/modelScores";
import registry from "../data/frontier/registry.json";

const metric: ScoreBenchmark = {
  id: "evaluation",
  name: "Evaluation",
  unit: "%",
  direction: "higher",
  domain: "reasoning",
  catalogIds: [],
};
const row = (changes: Partial<ScoreObservation> = {}): ScoreObservation => ({
  id: "cell-a",
  modelId: "model-a",
  sourceId: "report-a",
  benchmarkId: metric.id,
  date: "2026-09-03",
  value: 75,
  displayValue: "75.00%",
  conditions: "Tools disabled; published report conditions.",
  ...changes,
});
const fixture: ScoreDataset = {
  models: [
    { id: "model-a", name: "Model A", provider: "Provider", releasedAt: null },
    { id: "model-b", name: "Model B", provider: "Provider", releasedAt: null },
  ],
  sources: [
    {
      id: "report-a",
      name: "Report A",
      url: "https://example.com/a",
      publishedAt: "2026-09-03",
      retrievedAt: "2026-09-12T00:00:00Z",
      kind: "official",
      notes: "",
    },
    {
      id: "report-b",
      name: "Report B",
      url: "https://example.com/b",
      publishedAt: "2026-09-03",
      retrievedAt: "2026-09-12T00:00:00Z",
      kind: "official",
      notes: "",
    },
  ],
  benchmarks: [
    metric,
    { ...metric, id: "evaluation-alternate", name: metric.name },
  ],
  observations: [],
};
const assumption = (
  changes: Partial<ScenarioAssumptions> = {},
): ScenarioAssumptions => ({
  ...scenarioPresets.Verified,
  threshold: 70,
  ...changes,
});

describe("release registry and benchmark evidence boundaries", () => {
  const release: ReleaseRegistryEntry = {
    id: "release",
    name: "Current Model",
    provider: "Provider",
    releasedAt: "2026-09-10",
    status: "verified-release",
    sourceUrl: "https://example.com/release",
    sourceTitle: "Official",
    verifiedAt: "2026-09-12T00:00:00Z",
    scoreModelIds: ["model-a", "model-a-harness"],
    notes: "Main and an explicit harness.",
  };
  it("reconciles only explicit identities, retaining zeros and original missingness", () => {
    const a = row({ value: 0, displayValue: "0.00%" });
    const harness = row({
      id: "harness",
      modelId: "model-a-harness",
      value: null,
      displayValue: "—",
    });
    const unrelated = row({ id: "similar-name", modelId: "model-a-latest" });
    const original = [a, harness, unrelated];
    const coverage = releaseCoverage(release, original);
    expect(coverage).toEqual({
      rows: [a, harness],
      numeric: 1,
      missing: 1,
      reports: 1,
      configurations: 2,
    });
    expect(original).toHaveLength(3);
    expect(coverage.rows[0].displayValue).toBe("0.00%");
  });
  it("permits a verified release with no imported scores without synthesizing observations", () => {
    expect(
      releaseCoverage({ ...release, scoreModelIds: ["no-observations"] }, [
        row(),
      ]),
    ).toEqual({
      rows: [],
      numeric: 0,
      missing: 0,
      reports: 0,
      configurations: 0,
    });
  });
  it("maps the current registry to exact known ledger identities", () => {
    const known = new Set(frontierModels.map((model) => model.id));
    for (const release of registry.models) {
      expect(
        release.scoreModelIds.every((id) => known.has(id)),
        release.name,
      ).toBe(true);
      const coverage = releaseCoverage(release, scoreObservations);
      expect(coverage.numeric + coverage.missing).toBe(coverage.rows.length);
    }
    const deepseek = registry.models.find(
      (release) => release.id === "deepseek-v4-1-flash",
    )!;
    expect(
      deepseek.scoreModelIds.filter((id) => id.includes("-harness-")),
    ).toHaveLength(8);
    expect(deepseek.scoreModelIds.some((id) => id.includes("-base"))).toBe(
      false,
    );
  });
});

describe("protocol scanner compares recorded fields, not inferred scientific equivalence", () => {
  it("keeps a model/configuration difference and a conditions difference visible", () => {
    const fields = compareRecordedFields(
      row(),
      row({ id: "cell-b", modelId: "model-b", conditions: "Tools enabled" }),
      fixture,
    );
    expect(fields.find((field) => field.key === "source")?.status).toBe("SAME");
    expect(fields.find((field) => field.key === "evaluation")?.status).toBe(
      "SAME",
    );
    expect(fields.find((field) => field.key === "configuration")?.status).toBe(
      "DIFF",
    );
    expect(fields.find((field) => field.key === "conditions")?.status).toBe(
      "DIFF",
    );
  });
  it("does not merge identically named evaluations with different retained IDs", () => {
    const fields = compareRecordedFields(
      row(),
      row({ benchmarkId: "evaluation-alternate" }),
      fixture,
    );
    expect(fields.find((field) => field.key === "evaluation")?.status).toBe(
      "DIFF",
    );
    expect(
      rawScoreDelta(
        row(),
        row({ benchmarkId: "evaluation-alternate" }),
        fixture.benchmarks,
      ),
    ).toBeNull();
  });
  it("marks missing values and unresolved identities UNKNOWN rather than SAME", () => {
    const fields = compareRecordedFields(
      row({ date: null, conditions: " " }),
      row({ date: null, conditions: " " }),
      fixture,
    );
    expect(fields.find((field) => field.key === "date")?.status).toBe(
      "UNKNOWN",
    );
    expect(fields.find((field) => field.key === "conditions")?.status).toBe(
      "UNKNOWN",
    );
    expect(
      compareRecordedFields(null, row(), fixture).every(
        (field) => field.status === "UNKNOWN",
      ),
    ).toBe(true);
    expect(
      compareRecordedFields(
        row({ sourceId: "unknown-source" }),
        row({ sourceId: "unknown-source" }),
        fixture,
      ).find((field) => field.key === "source")?.status,
    ).toBe("UNKNOWN");
  });
  it("only computes a finite delta for numeric cells from the same report and evaluation", () => {
    expect(
      rawScoreDelta(row({ value: 84.1 }), row({ value: 88 }), [metric]),
    ).toEqual({ value: 3.9, unit: "percentage points", direction: "higher" });
    expect(
      rawScoreDelta(row({ value: 0 }), row({ value: -2 }), [metric])?.value,
    ).toBe(-2);
    expect(
      rawScoreDelta(row(), row({ sourceId: "report-b" }), [metric]),
    ).toBeNull();
    expect(
      rawScoreDelta(row(), row({ value: null, displayValue: "—" }), [metric]),
    ).toBeNull();
    expect(rawScoreDelta(row(), row({ value: Infinity }), [metric])).toBeNull();
    expect(
      rawScoreDelta(row({ value: -1e308 }), row({ value: 1e308 }), [metric]),
    ).toBeNull();
    expect(rawScoreDelta(row(), row(), [])).toBeNull();
  });
  it("keeps native score units and does not present Elo as percentage points", () => {
    const elo = { ...metric, unit: "Elo" };
    expect(
      rawScoreDelta(row({ value: 1600 }), row({ value: 1700 }), [elo])?.unit,
    ).toBe("Elo");
  });
  it("uses the retained DeepSeek harness scores for the scanner's initial comparison path", () => {
    const sourceId = "deepseek-v4-1-flash-2026-09-10";
    const cells = scoreObservations.filter(
      (observation) =>
        observation.sourceId === sourceId &&
        observation.benchmarkId.includes("terminal-bench-2-1-pass-1-scaffolds"),
    );
    expect(cells).toHaveLength(8);
    const codex = cells.find((observation) =>
      observation.modelId.endsWith("-harness-codex"),
    )!;
    const claudeCode = cells.find((observation) =>
      observation.modelId.endsWith("-harness-claude-code"),
    )!;
    expect(codex.value).toBe(84.1);
    expect(claudeCode.value).toBe(88);
    expect(rawScoreDelta(codex, claudeCode, scoreBenchmarks)?.value).toBe(3.9);
    const fields = compareRecordedFields(codex, claudeCode, {
      models: frontierModels,
      sources: scoreSources,
      benchmarks: scoreBenchmarks,
      observations: scoreObservations,
    });
    expect(fields.find((field) => field.key === "conditions")?.status).toBe(
      "DIFF",
    );
  });
});

describe("transparent scenario arithmetic", () => {
  it("filters an exact report/evaluation and deduplicates candidate configurations", () => {
    const observations = [
      row(),
      row({ id: "duplicate-config", value: 80 }),
      row({ id: "b", modelId: "model-b", value: 90 }),
      row({
        id: "wrong-source",
        sourceId: "report-b",
        modelId: "wrong-source",
      }),
      row({
        id: "wrong-evaluation",
        benchmarkId: "evaluation-alternate",
        modelId: "wrong-evaluation",
      }),
      row({ id: "missing", value: null, modelId: "missing" }),
    ];
    const result = calculateScenario(
      observations,
      metric,
      "report-a",
      assumption({ threshold: 76 }),
    );
    expect(result.candidates).toEqual(["model-a", "model-b"]);
    expect(result.qualified.map((cell) => cell.id)).toEqual([
      "duplicate-config",
      "b",
    ]);
  });
  it("honors lower-is-better thresholds, signed scores, zero and exact boundaries", () => {
    const observations = [
      row({ id: "negative", modelId: "negative", value: -2 }),
      row({ id: "zero", modelId: "zero", value: 0 }),
      row({ id: "positive", modelId: "positive", value: 1 }),
    ];
    const result = calculateScenario(
      observations,
      { ...metric, direction: "lower" },
      "report-a",
      assumption({ threshold: 0 }),
    );
    expect(result.candidates).toEqual(["negative", "zero"]);
  });
  it("requires actual recorded condition text only when requested", () => {
    const missingConditions = row({ conditions: "  " });
    expect(
      calculateScenario([missingConditions], metric, "report-a", assumption())
        .blocked,
    ).toBe(true);
    expect(
      calculateScenario(
        [missingConditions],
        metric,
        "report-a",
        assumption({ requireConditions: false }),
      ).blocked,
    ).toBe(false);
  });
  it("caps fan-out by qualifying identities and derives all totals from user assumptions", () => {
    const result = calculateScenario(
      [row(), row({ id: "b", modelId: "model-b" })],
      metric,
      "report-a",
      assumption({
        workItems: 10,
        fanOut: 4,
        validationCalls: 2,
        retryLimit: 2,
        secondsPerCall: 30,
        costPerCall: 0.1,
      }),
    );
    expect(result.activeFanOut).toBe(2);
    expect(result.baseCalls).toBe(40);
    expect(result.maximumCalls).toBe(120);
    expect(result.serialSeconds).toEqual([1200, 3600]);
    expect(result.hypotheticalCost).toEqual([4, 12]);
  });
  it.each(["missing evaluation", "empty source", "unreachable threshold"])(
    "blocks %s with zero allocated calls and no fabricated candidates",
    (reason) => {
      const result = calculateScenario(
        [row()],
        reason === "missing evaluation" ? undefined : metric,
        reason === "empty source" ? "no-scores" : "report-a",
        assumption({ threshold: reason === "unreachable threshold" ? 1e6 : 0 }),
      );
      expect(result.blocked).toBe(true);
      expect(result.candidates).toEqual([]);
      expect(result.baseCalls).toBe(0);
      expect(result.maximumCalls).toBe(0);
      expect(result.hypotheticalCost).toEqual([0, 0]);
    },
  );
  it("bounds invalid inputs and permits zero assumed cost or duration", () => {
    const result = normalizeScenario(
      assumption({
        workItems: 1e20,
        fanOut: -1,
        retryLimit: Infinity,
        validationCalls: 1.7,
        threshold: NaN,
        secondsPerCall: 0,
        costPerCall: 0,
      }),
    );
    expect(result).toMatchObject({
      workItems: 10000,
      fanOut: 1,
      retryLimit: 1,
      validationCalls: 1,
      threshold: 0,
      secondsPerCall: 0,
      costPerCall: 0,
    });
    const calculation = calculateScenario([row()], metric, "report-a", result);
    expect(calculation.hypotheticalCost).toEqual([0, 0]);
    expect(calculation.serialSeconds).toEqual([0, 0]);
  });
});
