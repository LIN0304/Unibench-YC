import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as scores from "../src/lib/modelScores";
import { domains } from "../src/data/ontology";
import originalAtlas from "../data/raw/atlas.json";

const bundleDirectory = resolve("data/scores");
const bundles = readdirSync(bundleDirectory)
  .filter((name) => name.endsWith(".json"))
  .map((name) => ({
    name,
    data: JSON.parse(
      readFileSync(resolve(bundleDirectory, name), "utf8"),
    ) as scores.ScoreDataset,
  }))
  .filter(({ data }) => Array.isArray(data.observations));
const rawObservations = bundles.flatMap(({ data }) => data.observations);
const rawModels = bundles.flatMap(({ data }) => data.models);
const rawSources = bundles.flatMap(({ data }) => data.sources);
const openai = bundles.find(({ name }) => name === "openai.json")!.data;

function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === '"') {
      if (quoted && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && char === ",") {
      row.push(cell);
      cell = "";
    } else if (!quoted && (char === "\r" || char === "\n")) {
      if (char === "\r" && csv[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  expect(quoted).toBe(false);
  return rows;
}

function fixture(
  overrides: Partial<scores.ScoreObservation> = {},
): scores.ScoreObservation {
  return { ...scores.scoreObservations[0], ...overrides };
}

function openaiCell(source: string, benchmark: string, model: string) {
  return openai.observations.find(
    (o) =>
      o.sourceId.includes(source) &&
      (o as scores.ScoreObservation & { reportedBenchmarkLabel: string })
        .reportedBenchmarkLabel === benchmark &&
      o.reportedModelLabel === model,
  )!;
}

describe("complete score bundle ingestion", () => {
  it("loads every score JSON bundle and retains every published table cell", () => {
    expect(bundles.length).toBeGreaterThanOrEqual(1);
    expect(new Set(rawObservations.map((o) => o.id)).size).toBe(
      rawObservations.length,
    );
    expect(scores.scoreObservations).toHaveLength(rawObservations.length);
    expect(new Set(scores.scoreObservations.map((o) => o.id))).toEqual(
      new Set(rawObservations.map((o) => o.id)),
    );
  });

  it("preserves each observation's numeric/null value, display, source, date and conditions", () => {
    const byId = new Map(scores.scoreObservations.map((o) => [o.id, o]));
    for (const raw of rawObservations) {
      expect(byId.get(raw.id), raw.id).toMatchObject({
        modelId: raw.modelId,
        sourceId: raw.sourceId,
        date: raw.date,
        value: raw.value,
        displayValue: raw.displayValue,
        conditions: raw.conditions,
      });
    }
  });

  it("lists all model/configuration identities, including columns with missing cells", () => {
    expect(new Set(scores.frontierModels.map((m) => m.id))).toEqual(
      new Set(rawModels.map((m) => m.id)),
    );
    expect(new Set(scores.scoreSources.map((s) => s.id))).toEqual(
      new Set(rawSources.map((s) => s.id)),
    );
    for (const model of scores.frontierModels) {
      expect(model.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(model.name.trim()).not.toBe("");
      expect(model.provider.trim()).not.toBe("");
    }
  });

  it("does not erase a known release date when a comparison-only source has no date", () => {
    for (const model of scores.frontierModels) {
      const dated = rawModels.filter(
        (m) => m.id === model.id && m.releasedAt !== null,
      );
      if (dated.length) {
        expect(
          model.releasedAt,
          `${model.id}: a source provides a supported release date`,
        ).not.toBeNull();
        expect(
          dated.map((m) => m.releasedAt),
          model.id,
        ).toContain(model.releasedAt);
      }
    }
  });

  it("resolves every source, model, benchmark, ontology domain and catalog reference", () => {
    const domainIds = new Set(domains.map((domain) => domain.id));
    const catalogIds = new Set(originalAtlas.benchmarks.map((b) => b.id));
    for (const o of scores.scoreObservations) {
      expect(scores.frontierModelById.has(o.modelId), o.id).toBe(true);
      expect(scores.scoreSourceById.has(o.sourceId), o.id).toBe(true);
      expect(scores.scoreBenchmarkById.has(o.benchmarkId), o.id).toBe(true);
    }
    for (const b of scores.scoreBenchmarks) {
      expect(
        domainIds.has(b.domain as (typeof domains)[number]["id"]),
        b.id,
      ).toBe(true);
      expect(
        b.catalogIds.every((id) => catalogIds.has(id)),
        b.id,
      ).toBe(true);
      expect(["higher", "lower"]).toContain(b.direction);
      expect(b.unit.trim()).not.toBe("");
    }
  });

  it("uses finite numbers or explicit nulls and supported calendar dates", () => {
    const validDate = (value: string | null) =>
      value === null ||
      (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(scores.dateNumber(value)) &&
        scores.dateString(scores.dateNumber(value)) === value);
    for (const o of scores.scoreObservations) {
      expect(
        o.value === null ||
          (typeof o.value === "number" && Number.isFinite(o.value)),
        o.id,
      ).toBe(true);
      expect(validDate(o.date), o.id).toBe(true);
      const benchmark = scores.scoreBenchmarkById.get(o.benchmarkId)!;
      if (o.value !== null && benchmark.unit === "%") {
        expect(o.value, o.id).toBeGreaterThanOrEqual(0);
        expect(o.value, o.id).toBeLessThanOrEqual(100);
      }
    }
    for (const source of scores.scoreSources) {
      expect(validDate(source.publishedAt), source.id).toBe(true);
      expect(["https:", "http:"]).toContain(new URL(source.url).protocol);
    }
    for (const model of scores.frontierModels)
      expect(validDate(model.releasedAt), model.id).toBe(true);
  });

  it("keeps each source's benchmark unit, direction and full protocol definition", () => {
    const merged = new Map(scores.scoreObservations.map((o) => [o.id, o]));
    for (const { data } of bundles) {
      const sourceBenchmarks = new Map(data.benchmarks.map((b) => [b.id, b]));
      for (const o of data.observations) {
        const expected = sourceBenchmarks.get(o.benchmarkId)!;
        const actual = scores.scoreBenchmarkById.get(
          merged.get(o.id)!.benchmarkId,
        )!;
        expect(actual.unit, `${o.sourceId}: ${expected.name}`).toBe(
          expected.unit,
        );
        expect(actual.direction, `${o.sourceId}: ${expected.name}`).toBe(
          expected.direction,
        );
        expect(actual.name, `${o.sourceId}: ${expected.name}`).toBe(
          expected.name,
        );
      }
    }
  });
});

describe("OpenAI table and protocol regressions", () => {
  it("includes all 79 report rows and 542 cells with their original missingness", () => {
    expect(openai.models).toHaveLength(17);
    expect(openai.benchmarks).toHaveLength(66);
    expect(openai.observations).toHaveLength(542);
    expect(openai.observations.filter((o) => o.value !== null)).toHaveLength(
      388,
    );
    expect(openai.observations.filter((o) => o.value === null)).toHaveLength(
      154,
    );
    const astra = openai.observations.filter((o) =>
      o.sourceId.includes("astra"),
    );
    expect(astra).toHaveLength(240);
    expect(new Set(astra.map((o) => o.benchmarkId)).size).toBe(40);
    expect(
      new Set(
        openai.observations
          .filter((o) => !o.sourceId.includes("astra"))
          .map((o) => o.benchmarkId),
      ).size,
    ).toBe(39);
  });

  it("keeps genuine zeroes distinct from unavailable scores and parses Elo exactly", () => {
    expect(
      openaiCell(
        "astra",
        "Internal circumvention benchmark (lower is better)",
        "GPT-6 Astra",
      ).value,
    ).toBe(0);
    expect(
      openaiCell("astra", "Humanity's Last Exam (w/ tools)", "GPT-5.6 Sol")
        .value,
    ).toBeNull();
    expect(openaiCell("2026-07-09", "GDPval-AA v2", "GPT-5.6 Sol").value).toBe(
      1747.8,
    );
    expect(
      openaiCell("2026-07-09", "Terminal-Bench 2.1", "GPT-5.6 Sol Ultra").value,
    ).toBe(91.9);
  });

  it("separates explicitly disclosed Mythos configurations from guarded Fable", () => {
    expect(
      openaiCell("astra", "ScreenSpot-Pro (no tools)", "Claude Fable 5")
        .modelId,
    ).toBe("claude-mythos-fable-5-fewer-safeguards");
    expect(openaiCell("astra", "ExploitGym", "Claude Fable 5.1").modelId).toBe(
      "claude-mythos-fable-5-1-fewer-safeguards",
    );
    expect(
      openaiCell("astra", "AutomationBench", "Claude Fable 5").modelId,
    ).toBe("claude-fable-5");
    expect(
      openaiCell("astra", "ExploitGym", "Claude Fable 5.1").conditions,
    ).toContain("fewer safeguards");
  });

  it.each(["BenchCAD", "GeneBench Pro", "LifeSciBench"])(
    "does not merge %s protocols across source snapshots",
    (label) => {
      expect(openaiCell("astra", label, "GPT-5.6 Sol").benchmarkId).not.toBe(
        openaiCell("2026-07-09", label, "GPT-5.6 Sol").benchmarkId,
      );
    },
  );

  it("preserves heterogeneous units and all explicitly lower-is-better metrics", () => {
    expect(new Set(openai.benchmarks.map((b) => b.unit))).toEqual(
      new Set(["%", "score", "Index score", "Elo", "1 - OMR-NED"]),
    );
    const lower = openai.benchmarks.filter((b) => b.direction === "lower");
    expect(lower).toHaveLength(5);
    expect(lower.every((b) => b.name.includes("lower is better"))).toBe(true);
  });
});

describe("score time window and model selection", () => {
  it("includes both window boundaries and excludes unknown or invalid dates", () => {
    const items = [
      fixture({ id: "before", date: "2026-07-08" }),
      fixture({ id: "start", date: "2026-07-09" }),
      fixture({ id: "middle", date: "2026-08-01" }),
      fixture({ id: "end", date: "2026-09-03" }),
      fixture({ id: "after", date: "2026-09-04" }),
      fixture({ id: "unknown", date: null }),
      fixture({ id: "invalid", date: "not-a-date" }),
    ];
    expect(
      scores
        .observationsInWindow(
          scores.dateNumber("2026-07-09"),
          scores.dateNumber("2026-09-03"),
          items,
        )
        .map((o) => o.id),
    ).toEqual(["start", "middle", "end"]);
    expect(scores.observationsInWindow(1, 0, items)).toEqual([]);
  });

  it("retains dated missing-value rows in the time window", () => {
    const day = scores.dateNumber("2026-09-03");
    const row = fixture({ date: "2026-09-03", value: null });
    expect(scores.observationsInWindow(day, day, [row])).toEqual([row]);
  });

  it("covers every dated observation and round-trips UTC day boundaries", () => {
    for (const o of scores.scoreObservations)
      if (o.date !== null) {
        const day = scores.dateNumber(o.date);
        expect(day).toBeGreaterThanOrEqual(scores.timelineMin);
        expect(day).toBeLessThanOrEqual(scores.timelineMax);
        expect(scores.dateString(day)).toBe(o.date);
      }
    expect(
      scores.dateNumber("2026-09-04") - scores.dateNumber("2026-09-03"),
    ).toBe(1);
  });

  it("model selection composes with an explicit time-window cohort", () => {
    const model = openaiCell(
      "astra",
      "Terminal-Bench 4.0",
      "GPT-6 Astra",
    ).modelId;
    const items = scores.observationsInWindow(
      scores.dateNumber("2026-09-03"),
      scores.dateNumber("2026-09-03"),
    );
    const result = scores.observationsFor(model, items);
    expect(result.length).toBeGreaterThan(0);
    expect(
      result.every((o) => o.modelId === model && o.date === "2026-09-03"),
    ).toBe(true);
    expect(scores.observationsFor("unknown-model", items)).toEqual([]);
  });
});

describe("score CSV", () => {
  it("keeps every real negative score numeric while protecting formula-like text", () => {
    const negatives = scores.scoreObservations.filter(
      (o) => o.value !== null && o.value < 0,
    );
    expect(negatives.length).toBeGreaterThan(0);
    const [header, ...rows] = csvRows(scores.scoreCsv(negatives));
    expect(rows.map((row) => row[header.indexOf("value")])).toEqual(
      negatives.map((o) => String(o.value)),
    );
  });
  it("exports the exact selected values, nulls, units, directions, source and conditions", () => {
    const selected = [
      openaiCell("2026-07-09", "GDPval-AA v2", "GPT-5.6 Sol"),
      openaiCell(
        "astra",
        "Internal circumvention benchmark (lower is better)",
        "GPT-6 Astra",
      ),
      openaiCell("astra", "Humanity's Last Exam (w/ tools)", "GPT-5.6 Sol"),
    ];
    const [header, ...rows] = csvRows(scores.scoreCsv(selected));
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row[header.indexOf("value")])).toEqual([
      "1747.8",
      "0",
      "",
    ]);
    for (const [i, row] of rows.entries()) {
      expect(row[header.indexOf("source")]).toBe(
        scores.scoreSourceById.get(selected[i].sourceId)!.url,
      );
      expect(row[header.indexOf("conditions")]).toBe(selected[i].conditions);
    }
    expect(rows[0][header.indexOf("unit")]).toBe("Elo");
    expect(rows[1][header.indexOf("direction")]).toBe("lower");
  });

  it("round-trips commas, quotes, Unicode and multiline conditions", () => {
    const conditions =
      'Report says "partial credit", α\nSecond line\r\nThird line';
    const [header, row] = csvRows(scores.scoreCsv([fixture({ conditions })]));
    expect(row[header.indexOf("conditions")]).toBe(conditions);
    expect(csvRows(scores.scoreCsv([]))).toHaveLength(1);
  });

  it("preserves reported precision and the column label behind a disclosed model substitution", () => {
    const zero = openaiCell(
      "astra",
      "Internal circumvention benchmark (lower is better)",
      "GPT-6 Astra",
    );
    const substituted = openaiCell("astra", "ExploitGym", "Claude Fable 5.1");
    const [header, first, second] = csvRows(
      scores.scoreCsv([zero, substituted]),
    );
    expect(first[header.indexOf("reported_value")]).toBe("0.00%");
    expect(second[header.indexOf("reported_model_label")]).toBe(
      "Claude Fable 5.1",
    );
    // The number is another configuration's, and that one is not open to the
    // public: the file says so, and leaves its name out.
    expect(second[header.indexOf("model")]).toMatch(
      /^Not public yet \(Anthropic [A-Z]\)$/,
    );
    expect(second[header.indexOf("reported_value")]).toBe(
      substituted.displayValue,
    );
  });

  it.each([
    "=1+1",
    "+SUM(1,2)",
    "-1+2",
    "@SUM(1,2)",
    " \t=1",
    "\r\n+1",
    "\u0001@A1",
  ])(
    "neutralizes spreadsheet formulas including leading control characters: %j",
    (conditions) => {
      const [header, row] = csvRows(scores.scoreCsv([fixture({ conditions })]));
      expect(row[header.indexOf("conditions")]).toBe("'" + conditions);
    },
  );
});

describe("source-specific benchmark conflict detection", () => {
  it.each([
    { unit: "Elo" },
    { direction: "lower" as const },
    { name: "A different benchmark protocol" },
  ])(
    "rejects an ID collision that would relabel an earlier source's metadata: %j",
    (changed) => {
      const merge = (
        scores as unknown as {
          mergeScoreDatasets?: (
            data: scores.ScoreDataset[],
          ) => scores.ScoreDataset;
        }
      ).mergeScoreDatasets;
      expect(
        merge,
        "Export a validated merge to prevent silent last-source benchmark overwrites",
      ).toBeTypeOf("function");
      const first: scores.ScoreDataset = {
        sources: [],
        models: [],
        observations: [],
        benchmarks: [
          {
            id: "same-id",
            name: "Same displayed benchmark",
            unit: "%",
            direction: "higher",
            domain: "reasoning",
            catalogIds: [],
          },
        ],
      };
      const conflict = structuredClone(first);
      Object.assign(conflict.benchmarks[0], changed);
      expect(() => merge!([first, conflict])).toThrow(
        /benchmark|conflict|unit/i,
      );
    },
  );

  it.each([false, true])(
    "retains a supported model release date when another source has null (reverse=%s)",
    (reverse) => {
      const merge = (
        scores as unknown as {
          mergeScoreDatasets?: (
            data: scores.ScoreDataset[],
          ) => scores.ScoreDataset;
        }
      ).mergeScoreDatasets;
      expect(merge).toBeTypeOf("function");
      const known: scores.ScoreDataset = {
        sources: [],
        benchmarks: [],
        observations: [],
        models: [
          {
            id: "gpt-6-astra",
            name: "GPT-6 Astra",
            provider: "OpenAI",
            releasedAt: "2026-09-03",
          },
        ],
      };
      const unknown = structuredClone(known);
      unknown.models[0].releasedAt = null;
      const merged = merge!(reverse ? [unknown, known] : [known, unknown]);
      expect(merged.models).toHaveLength(1);
      expect(merged.models[0].releasedAt).toBe("2026-09-03");
    },
  );

  it("unions compatible catalog references without mutating either source bundle", () => {
    const first: scores.ScoreDataset = {
      sources: [],
      models: [],
      observations: [],
      benchmarks: [
        {
          id: "compatible",
          name: "Compatible protocol",
          unit: "%",
          direction: "higher",
          domain: "reasoning",
          catalogIds: ["B0048"],
        },
      ],
    };
    const second = structuredClone(first);
    second.benchmarks[0].catalogIds = ["B0048", "B0125"];
    const merged = scores.mergeScoreDatasets([first, second]);
    expect(merged.benchmarks).toHaveLength(1);
    expect(merged.benchmarks[0].catalogIds).toEqual(["B0048", "B0125"]);
    expect(first.benchmarks[0].catalogIds).toEqual(["B0048"]);
    expect(second.benchmarks[0].catalogIds).toEqual(["B0048", "B0125"]);
  });

  it("rejects duplicate observation IDs instead of dropping a published cell", () => {
    const bundle: scores.ScoreDataset = {
      sources: [],
      models: [],
      benchmarks: [],
      observations: [fixture()],
    };
    expect(() =>
      scores.mergeScoreDatasets([bundle, structuredClone(bundle)]),
    ).toThrow(/duplicate.*observation/i);
  });

  it("retains source-specific benchmark identities even when their display names coincide", () => {
    const first: scores.ScoreDataset = {
      sources: [],
      models: [],
      observations: [],
      benchmarks: [
        {
          id: "source-a-protocol",
          name: "Unspecified-version benchmark",
          unit: "%",
          direction: "higher",
          domain: "reasoning",
          catalogIds: [],
        },
      ],
    };
    const second = structuredClone(first);
    second.benchmarks[0].id = "source-b-protocol";
    expect(scores.mergeScoreDatasets([first, second]).benchmarks).toHaveLength(
      2,
    );
  });
});
