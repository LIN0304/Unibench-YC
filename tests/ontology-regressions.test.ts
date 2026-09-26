import { describe, expect, it } from "vitest";
import {
  benchmarks,
  byId,
  emptyFilters,
  filterBenchmarks,
  releaseCoverage,
  atlas,
} from "../src/lib/catalog";
import { classifyBenchmark } from "../src/data/classify";

const record = (id: string) => {
  const result = byId.get(id);
  if (!result) throw new Error(`Missing source record ${id}`);
  return result;
};

describe("classification purpose regressions", () => {
  it.each(["B0405", "B0406", "B0407", "B0408"])(
    "keeps executable web tasks separate from human-preference arenas: %s",
    (id) => {
      const classification = record(id).classification;
      expect(classification.leaves).toContain("agents.browser");
      expect(classification.leaves).not.toContain("creative.preference");
      expect(classification.facets.evaluation).not.toContain("human-pairwise");
    },
  );

  it("does not assign forecasting to taste merely because its name contains Arena", () => {
    const classification = record("B0457").classification;
    expect(classification.leaves).toContain("reasoning.metacognition");
    expect(classification.leaves).not.toContain("creative.preference");
  });

  it.each(["B0097", "B0169", "B0188", "B0205", "B0421"])(
    "retains named human-preference collection memberships: %s",
    (id) => {
      expect(record(id).classification.leaves).toContain("creative.preference");
    },
  );

  it.each(["B0259", "B0303", "B0486"])(
    "retains safety as the assessed purpose when mathematics is an incidental task: %s",
    (id) => {
      expect(record(id).classification.primaryDomain).toBe("safety");
      expect(record(id).classification.rationale.join(" ")).toMatch(/safety/i);
    },
  );

  it("keeps harmful-action compliance separate from prompt-injection resistance", () => {
    const classification = record("B0221").classification;
    expect(classification.leaves).toContain("safety.harm");
    expect(classification.leaves).not.toContain("safety.injection");
  });

  it("preserves visual reasoning and tool use together for VisualToolBench", () => {
    const classification = record("B0019").classification;
    expect(classification.primaryDomain).toBe("multimodal");
    expect(classification.leaves).toEqual(
      expect.arrayContaining(["multimodal.visual-reasoning", "agents.tools"]),
    );
    expect(classification.facets.inputModality).toEqual(
      expect.arrayContaining(["image", "text"]),
    );
    expect(classification.facets.evaluation).toContain("model-judge");
  });

  it("retains distinct output modalities for named audio response tracks", () => {
    expect(record("B0013").classification.facets.outputModality).toEqual([
      "audio",
    ]);
    expect(record("B0014").classification.facets.outputModality).toEqual([
      "text",
    ]);
    expect(record("B0209").classification.facets.outputModality).toEqual([
      "text",
    ]);
    expect(record("B0210").classification.facets.outputModality).toEqual([
      "audio",
    ]);
  });

  it("distinguishes BabyVision-Gen visual outputs from the original question-answering record", () => {
    const original = record("B0429");
    const generative = record("B0430");
    expect(generative.classification.primaryDomain).toBe("multimodal");
    expect(generative.classification.facets.outputModality).toEqual([
      "image",
      "video",
    ]);
    expect(original.classification.facets.outputModality).not.toEqual(
      generative.classification.facets.outputModality,
    );
    expect(generative.version_or_track).toBe("Gen");
    expect(generative.notes).toMatch(/not identical/i);
  });
});

describe("unresolved records remain discoverable", () => {
  const unresolvedIds = ["B0068", "B0511", "B0517", "B0520", "B0525"];

  it("returns all unresolved records through the same domain filter used by the UI", () => {
    const results = filterBenchmarks(benchmarks, {
      ...emptyFilters,
      domain: "unresolved",
    });
    expect(results.map((b) => b.id)).toEqual(unresolvedIds);
    for (const item of results) {
      expect(item.classification.confidence).toBe("unresolved");
      expect(item.classification.domains).toEqual([]);
      expect(item.classification.leaves).toEqual([]);
    }
  });

  it("combines unresolved selection with report-only evidence without dropping either condition", () => {
    const results = filterBenchmarks(benchmarks, {
      ...emptyFilters,
      domain: "unresolved",
      evidence: "report-only",
    });
    expect(results.map((b) => b.id)).toEqual(
      unresolvedIds.filter((id) => id !== "B0068"),
    );
    expect(results.every((b) => b.canonical_url === "")).toBe(true);
  });

  it("keeps openness metadata outside task-capability coverage", () => {
    const openness = record("B0068");
    expect(openness.classification.primaryDomain).toBe("unresolved");
    expect(openness.classification.rationale.join(" ")).toMatch(/openness/i);
    expect(openness.classification.facets.entityType).toEqual(["index"]);
    expect(openness.classification.facets.metric).toEqual(["composite"]);
  });

  it("does not guess a task domain for a new opaque provider-only acronym", () => {
    const input = {
      name: "ZZZZX Internal Evaluation",
      category: "Provider-reported / unresolved",
      kind: "reported evaluation",
      verification_status: "report-only",
    };
    const result = classifyBenchmark(input);
    expect(result.primaryDomain).toBe("unresolved");
    expect(result.facets.evidence).toEqual(["report-only"]);
    expect(result.facets.entityType).toEqual(["report-evaluation"]);
  });
});

describe("coverage drill-down consistency", () => {
  it("every nonzero report-domain count opens exactly that many distinct matching records", () => {
    const domainIds = [
      ...new Set(
        benchmarks.flatMap((b) => [
          ...b.classification.domains,
          b.classification.primaryDomain,
        ]),
      ),
    ];
    for (const release of atlas.releases) {
      for (const domain of domainIds) {
        const chartCount = releaseCoverage(benchmarks, release.name, domain);
        const results = filterBenchmarks(benchmarks, {
          ...emptyFilters,
          release: release.name,
          domain,
        });
        expect(results.length, `${release.name} / ${domain}`).toBe(chartCount);
        expect(new Set(results.map((b) => b.id)).size).toBe(chartCount);
      }
    }
  });
});
