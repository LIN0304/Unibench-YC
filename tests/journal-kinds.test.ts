import { describe, expect, it } from "vitest";
import { cellState } from "../src/lib/cohort";
import {
  digestSlug,
  kindsLine,
  postBySlug,
  postDay,
  releaseKindsParts,
  releaseKindsWords,
  releaseMarks,
  releaseState,
  releaseStateCounts,
  reportAspect,
  reportCellIndex,
  reportMatrixGroups,
  reportModels,
} from "../src/lib/journal";
import type { RoundupPost } from "../src/lib/journal";
import {
  evidenceDay,
  liveFigures,
  observationFigure,
  reportFigure,
  resolveFigure,
} from "../src/lib/journalFigures";
import type { CellState } from "../src/lib/modelCard.types";
import { scoreObservations } from "../src/lib/modelScores";
import { evaluationsForSource, sourceSummaries } from "../src/lib/overview";

// The three kinds of cell without a number (not reported, plotted without a
// number, not applicable) stay apart everywhere the Journal counts them:
// digest deks and facts, live figures, the release roundup.

const tally = (sourceId?: string) => {
  const kinds: Record<CellState, number> = {
    numeric: 0,
    "not-reported": 0,
    "unlabeled-chart-point": 0,
    "not-applicable": 0,
  };
  for (const o of scoreObservations)
    if (!sourceId || o.sourceId === sourceId) kinds[cellState(o)] += 1;
  return kinds;
};

const digest = (sourceId: string) => {
  const post = postBySlug.get(digestSlug(sourceId));
  if (post?.kind !== "digest") throw new Error(`no digest for ${sourceId}`);
  return post;
};

const roundup = () => postBySlug.get("frontier-release-roundup") as RoundupPost;

describe("SourceSummary.kinds", () => {
  it("equals the cellState tallies of every report", () => {
    for (const summary of sourceSummaries) {
      expect(summary.kinds, summary.source.id).toEqual(
        tally(summary.source.id),
      );
      const { numeric, ...without } = summary.kinds;
      expect(numeric).toBe(summary.numeric);
      expect(Object.values(without).reduce((a, b) => a + b, 0)).toBe(
        summary.missing,
      );
    }
  });

  it("keeps the snapshot's 296 not reported, 60 plotted and 2 not applicable apart", () => {
    const all = tally();
    expect(all["not-reported"]).toBe(296);
    expect(all["unlabeled-chart-point"]).toBe(60);
    expect(all["not-applicable"]).toBe(2);
    // Every plotted point is in the Gemini report; every N/A in NVIDIA's.
    expect(tally("gemini-3-8-flash-flash-cyber")["unlabeled-chart-point"]).toBe(
      60,
    );
    expect(tally("nvidia-nemotron-3-ultra")["not-applicable"]).toBe(2);
  });
});

describe("digest deks and facts", () => {
  it("name each kind present, never 'missing'", () => {
    expect(digest("gemini-3-8-flash-flash-cyber").dek).toMatch(
      /^111 numeric · 60 plotted without a number, across /,
    );
    expect(digest("nvidia-nemotron-3-ultra").dek).toMatch(
      /^26 numeric · 2 not applicable, across /,
    );
    expect(digest("grok-4-6").dek).toMatch(
      /^39 numeric · 1 not reported, across /,
    );
    expect(digest("openai-gpt-6-astra-2026-09-03").dek).toBe(
      "149 numeric · 91 not reported, across 40 evaluations and 8 model configurations.",
    );
    // A report with only numbers says only that.
    expect(digest("minimax-m3").dek).toMatch(/^40 numeric, across /);
    for (const summary of sourceSummaries) {
      const dek = digest(summary.source.id).dek;
      expect(dek).not.toMatch(/missing/i);
      expect(dek).not.toMatch(/\b1 (evaluations|model configurations)\b/);
    }
  });

  it("formats a kinds line in reading order", () => {
    expect(
      kindsLine({
        numeric: 3,
        "not-reported": 1,
        "unlabeled-chart-point": 2,
        "not-applicable": 1,
      }),
    ).toBe(
      "3 numeric · 1 not reported · 2 plotted without a number · 1 not applicable",
    );
  });
});

describe("live figures by kind", () => {
  it("count each kind and relabel the three together", () => {
    expect(resolveFigure("fig", "not-reported")?.text).toBe("296");
    expect(resolveFigure("fig", "plotted-without-number")?.text).toBe("60");
    expect(resolveFigure("fig", "not-applicable")?.text).toBe("2");
    const missing = liveFigures.get("missing")!;
    expect(missing.text).toBe("358");
    expect(missing.label).toBe("cells without a number");
    // The kind figures draw their kind's mark.
    expect(liveFigures.get("plotted-without-number")!.state).toBe(
      "unlabeled-chart-point",
    );
    expect(liveFigures.get("records")!.state).toBeUndefined();
  });

  it("quote a cell without a number by its own kind", () => {
    const plotted = scoreObservations.find(
      (o) => cellState(o) === "unlabeled-chart-point",
    )!;
    const na = scoreObservations.find(
      (o) => cellState(o) === "not-applicable",
    )!;
    const dash = scoreObservations.find(
      (o) => cellState(o) === "not-reported",
    )!;
    expect(observationFigure(plotted.id)).toMatchObject({
      text: "plotted without a number",
      missing: true,
      state: "unlabeled-chart-point",
    });
    // N/A keeps the report's own words.
    expect(observationFigure(na.id)).toMatchObject({
      text: na.displayValue,
      state: "not-applicable",
    });
    expect(observationFigure(dash.id)).toMatchObject({
      text: "not reported",
      state: "not-reported",
    });
  });

  it("count a report's own kinds", () => {
    expect(
      reportFigure("report.gemini-3-8-flash-flash-cyber.plotted-without-number")
        ?.text,
    ).toBe("60");
    expect(
      reportFigure("report.openai-gpt-6-astra-2026-09-03.not-reported")?.text,
    ).toBe("91");
    expect(
      reportFigure("report.nvidia-nemotron-3-ultra.not-applicable")?.text,
    ).toBe("2");
  });

  it("are counts or one cell as printed, never arithmetic on values", () => {
    for (const figure of liveFigures.values())
      expect(figure.text, figure.key).toMatch(/^\d{1,3}(,\d{3})*$/);
    for (const o of scoreObservations.slice(0, 400)) {
      const figure = observationFigure(o.id)!;
      if (cellState(o) === "numeric") expect(figure.text).toBe(o.displayValue);
    }
  });
});

describe("the roundup's releases", () => {
  it("counts three states the way the dateline draws them", () => {
    const { releases } = roundup();
    // Two more are in the registry and not open to the public yet.
    expect(releases).toHaveLength(24);
    expect(releaseStateCounts(releases)).toEqual({
      numeric: 13,
      "cells-only": 1,
      none: 10,
    });
    expect(releases.filter((r) => !r.releasedAt)).toHaveLength(5);
  });

  it("keeps HY4 Preview's two cells in their own kind", () => {
    const hy4 = roundup().releases.find((r) => r.id === "hy4-preview")!;
    expect(releaseState(hy4)).toBe("cells-only");
    // Both are points the Gemini report plotted without a number.
    expect(hy4.kinds["unlabeled-chart-point"]).toBe(2);
    expect(releaseKindsWords(hy4)).toBe("2 plotted without a number");
    expect(releaseMarks(hy4)).toEqual(["unlabeled-chart-point"]);
    // A release with nothing imported has no cell of any kind: it gets no
    // cell mark (the dateline draws it a "none yet" outline of its own).
    const none = roundup().releases.find((r) => r.observations === 0)!;
    expect(releaseMarks(none)).toEqual([]);
  });

  it("prints a grouped release's total beside each identity's own count", () => {
    const deepseek = roundup().releases.find(
      (r) => r.name === "DeepSeek V4.1 Flash",
    )!;
    expect(deepseek.numeric).toBe(36);
    expect(deepseek.configurations).toHaveLength(9);
    expect(deepseek.configurations[0]).toMatchObject({
      modelId: "deepseek-v4-1-flash",
      numeric: 20,
      cells: 20,
    });
    expect(deepseek.configurations.reduce((n, c) => n + c.numeric, 0)).toBe(36);
    // Every configuration keeps its own count and its own kinds, so the
    // entry can print each one apart (the eight harnesses: 2 each).
    expect(deepseek.configurations.slice(1).map((c) => c.numeric)).toEqual(
      Array(8).fill(2),
    );
    for (const c of deepseek.configurations)
      expect(Object.values(c.kinds).reduce((n, k) => n + k, 0)).toBe(c.cells);
  });

  it("says the three states in its dek", () => {
    expect(roundup().dek).toMatch(
      /13 arrive with imported numeric results, HY4 Preview with imported score cells but no numeric results; 10 have none yet/,
    );
  });
});

describe("the report matrix", () => {
  it("has a row per model in the digest's order and every evaluation under one capability", () => {
    const summary = sourceSummaries.find(
      (s) => s.source.id === "openai-gpt-6-astra-2026-09-03",
    )!;
    const models = reportModels(summary);
    // Two of its eight columns are models not open to the public yet.
    expect(summary.modelIds).toHaveLength(8);
    expect(models.map((m) => m.id)).toHaveLength(6);
    expect(models[0].id).toBe("gpt-6-astra");
    const groups = reportMatrixGroups(summary.source.id);
    const columns = groups.flatMap((g) => g.evaluations.map((e) => e.id));
    expect(new Set(columns).size).toBe(40);
    expect(columns.sort()).toEqual(
      evaluationsForSource(summary.source.id)
        .map((e) => e.benchmark.id)
        .sort(),
    );
    const cells = reportCellIndex(summary.source.id);
    expect([...cells.values()].flat()).toHaveLength(240);
  });
});

describe("evidence words and dates", () => {
  it("gives each kind of a release its own whole phrase, in the kinds' order", () => {
    const roundup = postBySlug.get("frontier-release-roundup") as RoundupPost;
    const byId = new Map(roundup.releases.map((r) => [r.id, r]));
    expect(releaseKindsParts(byId.get("gemini-3-8-flash")!)).toEqual([
      "32 not reported",
      "2 plotted without a number",
    ]);
    expect(releaseKindsParts(byId.get("hy4-preview")!)).toEqual([
      "2 plotted without a number",
    ]);
    for (const r of roundup.releases)
      expect(releaseKindsWords(r)).toBe(releaseKindsParts(r).join(" · "));
  });

  it("prints evidence dates as the house does and says Undated without one", () => {
    expect(evidenceDay("2026-09-07")).toBe("7 Sep 2026");
    expect(evidenceDay("2026-06-01T12:00:00Z")).toBe("1 Jun 2026");
    expect(evidenceDay(null)).toBe("Undated");
    expect(evidenceDay(undefined)).toBe("Undated");
    // A post's own date in the Journal is the same format.
    expect(postDay("2026-09-26")).toBe("26 Sep 2026");
  });

  it("draws a report's brief at the report's own shape, within the band", () => {
    const shape = (sourceId: string) => {
      const rows = scoreObservations.filter((o) => o.sourceId === sourceId);
      return (
        new Set(rows.map((o) => o.benchmarkId)).size /
        new Set(rows.map((o) => o.modelId)).size
      );
    };
    for (const summary of sourceSummaries.filter((s) => s.cells > 0)) {
      const aspect = reportAspect(summary.source.id, 2, 16 / 5);
      expect(aspect).toBeGreaterThanOrEqual(2);
      expect(aspect).toBeLessThanOrEqual(16 / 5);
      const own = shape(summary.source.id);
      if (own >= 2 && own <= 16 / 5) expect(aspect).toBeCloseTo(own, 10);
    }
    expect(reportAspect("no-such-report", 2, 16 / 5)).toBe(16 / 5);
  });
});
