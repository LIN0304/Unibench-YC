// Proposed additions to tests/frontier-lab.test.ts (owned by no unit; the
// frontier unit may not edit it). Run here with:
//   npx vitest run -c .cache/dashboard-build/frontier/vitest.config.ts
import { describe, expect, it } from "vitest";
import {
  formatDelta,
  identitySplitWords,
  kindCounts,
  missingKinds,
  missingNote,
  plural,
  rawScoreDelta,
  releaseIdentities,
  thresholdStep,
  thresholdWords,
  valueWithUnit,
} from "../src/lib/frontierLab";
import type { ReleaseRegistryEntry } from "../src/lib/frontierLab";
import {
  frontierModelById,
  scoreBenchmarks,
  scoreObservations,
} from "../src/lib/modelScores";
import registry from "../data/frontier/registry.json";

const releases = registry.models as ReleaseRegistryEntry[];
const nameOf = (id: string) => frontierModelById.get(id)?.name ?? id;

describe("missing kinds stay apart and are never zero", () => {
  it("counts every kind of cell on its own (296 / 60 / 2 beside 1,664)", () => {
    const counts = kindCounts(scoreObservations);
    expect(counts).toEqual({
      numeric: 1664,
      "not-reported": 296,
      "unlabeled-chart-point": 60,
      "not-applicable": 2,
    });
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(
      scoreObservations.length,
    );
    expect(missingKinds(counts).map((kind) => kind.words)).toEqual([
      "296 not reported",
      "60 plotted without a number",
      "2 not applicable",
    ]);
  });
  it("lists only the kinds that are present", () => {
    expect(
      missingKinds({
        numeric: 3,
        "not-reported": 0,
        "unlabeled-chart-point": 1,
        "not-applicable": 0,
      }).map((kind) => kind.state),
    ).toEqual(["unlabeled-chart-point"]);
  });
  it("says what a missing cell is, in the report's terms", () => {
    const [notReported] = scoreObservations.filter(
      (o) =>
        o.value === null &&
        o.displayValue !== "Not numerically labeled" &&
        !o.displayValue.startsWith("N/A"),
    );
    expect(missingNote(notReported)).toBe(
      "Not reported by this report. Not zero.",
    );
    const plotted = scoreObservations.find(
      (o) => o.displayValue === "Not numerically labeled",
    )!;
    expect(missingNote(plotted)).toBe(
      "Plotted without a number in this report. Not zero.",
    );
    const na = scoreObservations.find((o) => o.displayValue.startsWith("N/A"))!;
    expect(missingNote(na)).toContain(na.displayValue);
    expect(missingNote(na)).toContain("Not zero.");
  });
});

describe("identities never inherit a release's counts", () => {
  const deepseek = releases.find((r) => r.id === "deepseek-v4-1-flash")!;
  it("splits DeepSeek V4.1 Flash into its primary and eight harness configurations", () => {
    const split = releaseIdentities(deepseek, scoreObservations);
    expect(split.numeric).toBe(36);
    expect(split.primary).toMatchObject({
      id: "deepseek-v4-1-flash",
      numeric: 20,
      reports: 1,
    });
    expect(split.others).toEqual({
      configurations: 8,
      numeric: 16,
      harness: true,
    });
    expect(identitySplitWords(deepseek, scoreObservations, nameOf)).toBe(
      "36 numeric across 9 configurations: 20 for DeepSeek V4.1 Flash, 16 across 8 harness configurations",
    );
  });
  it("prints no split for a release with one identity or none", () => {
    for (const release of releases.filter((r) => r.scoreModelIds.length < 2))
      expect(
        identitySplitWords(release, scoreObservations, nameOf),
        release.id,
      ).toBeNull();
  });
  it("every identity's count is its own rows, and the parts add up to the release", () => {
    for (const release of releases) {
      const split = releaseIdentities(release, scoreObservations);
      for (const identity of split.identities)
        expect(identity.numeric, identity.id).toBe(
          scoreObservations.filter(
            (o) => o.modelId === identity.id && o.value !== null,
          ).length,
        );
      expect(split.numeric, release.id).toBe(
        (split.primary?.numeric ?? 0) + split.others.numeric,
      );
    }
  });
});

describe("one language for numbers", () => {
  it("signs deltas with + and U+2212 and keeps the exact difference", () => {
    expect(formatDelta({ value: 3.9, unit: "score" })).toBe("+3.9 score");
    expect(formatDelta({ value: -2.5, unit: "percentage points" })).toBe(
      "−2.5 percentage points",
    );
    expect(formatDelta({ value: 0, unit: "Elo" })).toBe("0 Elo");
    const cells = scoreObservations.filter((o) =>
      o.benchmarkId.includes("terminal-bench-2-1-pass-1-scaffolds"),
    );
    const codex = cells.find((o) => o.modelId.endsWith("-harness-codex"))!;
    const claude = cells.find((o) =>
      o.modelId.endsWith("-harness-claude-code"),
    )!;
    expect(formatDelta(rawScoreDelta(codex, claude, scoreBenchmarks)!)).toBe(
      "+3.9 score",
    );
    expect(formatDelta(rawScoreDelta(claude, codex, scoreBenchmarks)!)).toBe(
      "−3.9 score",
    );
  });
  it("appends a unit only when the display value lacks it", () => {
    expect(valueWithUnit("84.1", "score")).toBe("84.1 score");
    expect(valueWithUnit("71.2%", "%")).toBe("71.2%");
    expect(valueWithUnit("71.2", "%")).toBe("71.2%");
    expect(valueWithUnit("3471 Elo", "Elo")).toBe("3471 Elo");
    expect(valueWithUnit("0.42", "")).toBe("0.42");
  });
  it("says counts with their nouns", () => {
    expect(plural(1, "report")).toBe("1 report");
    expect(plural(18, "report")).toBe("18 reports");
    expect(plural(1664, "cell")).toBe("1,664 cells");
    expect(plural(2, "release entry", "release entries")).toBe(
      "2 release entries",
    );
  });
});

describe("the threshold ruler", () => {
  it("states the threshold and how many numeric cells qualify", () => {
    expect(thresholdWords("higher", 88.1, "score", 7, 9)).toBe(
      "at least 88.1 score, 7 of 9 numeric cells qualify",
    );
    expect(thresholdWords("lower", 12, "%", 1, 1)).toBe(
      "at most 12%, 1 of 1 numeric cell qualifies",
    );
    expect(thresholdWords("higher", -3.5, "score", 0, 4)).toBe(
      "at least −3.5 score, 0 of 4 numeric cells qualify",
    );
  });
  it("steps by the finest decimal the report printed", () => {
    expect(thresholdStep([84.1, 88, 90.6])).toBe(0.1);
    expect(thresholdStep([3471, 3302])).toBe(1);
    expect(thresholdStep([0.125, 0.5])).toBe(0.001);
  });
});
