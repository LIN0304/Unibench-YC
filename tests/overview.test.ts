import { describe, expect, it } from "vitest";
import {
  barExtent,
  catalogCoverage,
  collectionTotals,
  defaultEvaluation,
  evaluationsForSource,
  latestSourceId,
  modelDepth,
  resultLabels,
  resultsFor,
  shortDate,
  sourceSummaries,
} from "../src/lib/overview";
import {
  fixtureMissing,
  fixtureModels,
  fixtureNumeric,
  fixtureObservations,
  fixtureSources,
} from "./score-fixture";

const latest = [...fixtureSources]
  .filter(
    (s) =>
      s.publishedAt &&
      fixtureObservations.some((o) => o.sourceId === s.id && o.value !== null),
  )
  .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))[0];

const astra = "openai-gpt-6-astra-2026-09-03";
const gemini = "gemini-3-8-flash-flash-cyber";

describe("overview data", () => {
  it("summarises every source report, newest dated report first", () => {
    expect(sourceSummaries).toHaveLength(fixtureSources.length);
    expect(sourceSummaries[0].source.id).toBe(latest.id);
    const dates = sourceSummaries
      .map((s) => s.source.publishedAt)
      .filter((d): d is string => Boolean(d));
    expect(dates).toEqual([...dates].sort().reverse());
    const firstUndated = sourceSummaries.findIndex(
      (s) => !s.source.publishedAt,
    );
    expect(
      sourceSummaries.slice(firstUndated).every((s) => !s.source.publishedAt),
    ).toBe(true);
    expect(sourceSummaries.reduce((n, s) => n + s.cells, 0)).toBe(
      fixtureObservations.length,
    );
    expect(sourceSummaries.reduce((n, s) => n + s.numeric, 0)).toBe(
      fixtureNumeric,
    );
  });

  it("keeps the report without a score table visible", () => {
    const qwen = sourceSummaries.find(
      (s) => s.source.id === "qwen3-8-max-0902",
    )!;
    expect(qwen.cells).toBe(0);
    expect(qwen.providers).toEqual([]);
  });

  it("opens on the newest report and its best-covered evaluation", () => {
    expect(latestSourceId).toBe(latest.id);
    expect(defaultEvaluation(astra)).toBe("terminal-bench-4-0");
    const options = evaluationsForSource(astra);
    expect(options).toHaveLength(40);
    for (let i = 1; i < options.length; i++)
      expect(options[i - 1].numeric).toBeGreaterThanOrEqual(options[i].numeric);
  });

  it("ranks by the evaluation's own direction and keeps missing values apart", () => {
    const higher = resultsFor(astra, "terminal-bench-4-0");
    expect(higher.ranked[0].model?.name).toBe("GPT-6 Astra");
    expect(higher.ranked[0].value).toBe(57.9);
    const values = higher.ranked.map((r) => r.value);
    expect(values).toEqual([...values].sort((a, b) => b - a));

    const lower = resultsFor(
      gemini,
      `gray-swan-ipi-attack-success-rate-15-${gemini}`,
    );
    expect(lower.benchmark?.direction).toBe("lower");
    const ascending = lower.ranked.map((r) => r.value);
    expect(ascending).toEqual([...ascending].sort((a, b) => a - b));
    for (const missing of lower.missing) expect(missing.value).toBeNull();
  });

  it("never clamps negatives and keeps percentages on a 0–100 scale", () => {
    expect(barExtent([12, 40], "%")).toEqual({
      min: 0,
      max: 100,
      signed: false,
    });
    expect(barExtent([-3, 8], "score")).toEqual({
      min: -3,
      max: 8,
      signed: true,
    });
    expect(barExtent([], "Elo").max).toBe(1);
  });

  it("partitions the catalog by primary capability", () => {
    expect(catalogCoverage.reduce((n, d) => n + d.count, 0)).toBe(527);
    for (const domain of catalogCoverage)
      expect(Object.values(domain.evidence).reduce((a, b) => a + b, 0)).toBe(
        domain.count,
      );
  });

  it("reports model depth as counts of published numeric results", () => {
    expect(modelDepth.reduce((n, d) => n + d.numeric, 0)).toBe(fixtureNumeric);
    for (let i = 1; i < modelDepth.length; i++)
      expect(modelDepth[i - 1].numeric).toBeGreaterThanOrEqual(
        modelDepth[i].numeric,
      );
  });

  it("exposes collection totals and readable dates", () => {
    expect(collectionTotals).toMatchObject({
      records: 527,
      models: fixtureModels.length,
      cells: fixtureObservations.length,
      numeric: fixtureNumeric,
      missing: fixtureMissing,
      sources: fixtureSources.length,
      latestDate: latest.publishedAt,
      catalogSnapshot: "2026-09-06",
    });
    expect(shortDate("2026-09-03")).toBe("Sep 3");
    expect(shortDate("2026-09-03", true)).toBe("Sep 3, 2026");
    expect(shortDate(null)).toBe("Undated");
  });
});

describe("resultLabels", () => {
  it("leads with the configuration when every row is one model", () => {
    expect(
      resultLabels([
        { name: "DeepSeek V4.1 Flash · Codex", provider: "DeepSeek" },
        { name: "DeepSeek V4.1 Flash · mini-SWE", provider: "DeepSeek" },
      ]),
    ).toEqual([
      { title: "Codex", detail: "DeepSeek V4.1 Flash" },
      { title: "mini-SWE", detail: "DeepSeek V4.1 Flash" },
    ]);
  });

  it("keeps the model first when rows are different models", () => {
    expect(
      resultLabels([
        { name: "DeepSeek V4.1 Flash · Codex", provider: "DeepSeek" },
        { name: "GPT-6", provider: "OpenAI" },
      ]),
    ).toEqual([
      { title: "DeepSeek V4.1 Flash", detail: "Codex · DeepSeek" },
      { title: "GPT-6", detail: "OpenAI" },
    ]);
  });

  it("gives a lone configured row its model name and configuration", () => {
    expect(resultLabels([{ name: "Model X · High", provider: "Lab" }])).toEqual(
      [{ title: "Model X", detail: "High · Lab" }],
    );
  });
});
