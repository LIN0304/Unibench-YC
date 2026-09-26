import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import originalResearch from "../research/benchmark-upgrade/BENCHMARK_REGISTRY.json";
import rawReviews from "../data/reviews/epoch-reviews.json";
import rawSources from "../data/reviews/raw/2026-09-20/manifest.json";
import primarySources from "../data/reviews/research-sources.json";
import { byId } from "../src/lib/catalog";
import {
  benchmarkReviews,
  catalogIdsForResearchRecord,
  methodMetadata,
  researchRecords,
  reviewById,
  reviewsForBenchmark,
  reviewsForResearchRecord,
} from "../src/lib/benchmarkReviews";

const bytes = (path: string) => readFileSync(resolve(process.cwd(), path));
const sha256 = (path: string) =>
  createHash("sha256").update(bytes(path)).digest("hex");
const visibleText = (path: string) =>
  bytes(path)
    .toString("utf8")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("sourced benchmark review overlay", () => {
  it("retains all 190 original research records and their statuses without promoting seeds to measurements", () => {
    expect(researchRecords).toEqual(originalResearch.records);
    expect(researchRecords).toHaveLength(190);
    expect(new Set(researchRecords.map((record) => record.id)).size).toBe(190);
    expect(bytes("data/reviews/research-seeds.json")).toEqual(
      bytes("research/benchmark-upgrade/BENCHMARK_REGISTRY.json"),
    );
    for (const record of researchRecords) {
      expect(record.score_import_status).toBe("no_scores_imported");
      expect(record.reproduction_status).toBe("not_run");
      expect(record.source_activation_status).toBe("research_seed_only");
    }
  });

  it("pins every primary capture to retrieved bytes and an explicit source URL", () => {
    expect(rawSources.sources).toHaveLength(16);
    for (const source of rawSources.sources) {
      expect(source.httpStatus).toBe(200);
      expect(new URL(source.url).hostname).toBe("epoch.ai");
      expect(source.finalUrl).toBe(source.url);
      expect(sha256(source.rawPath)).toBe(source.sha256);
      expect(bytes(source.rawPath).length).toBe(source.bytes);
      expect(Date.parse(source.retrievedAt)).not.toBeNaN();
    }
  });

  it("confirms the three activated primary pages without activating or certifying all research seeds", () => {
    expect(
      primarySources.sources.map((source) => source.researchRecordId).sort(),
    ).toEqual(["cua-bench", "weirdml-v2", "weirdml-v3"]);
    for (const source of primarySources.sources) {
      expect(source.activation).toBe("fixed-source-monitor-only");
      expect(sha256(source.evidence.rawPath)).toBe(source.evidence.sha256);
      expect(visibleText(source.evidence.rawPath)).toContain(
        source.evidence.quote,
      );
      expect(source.evidence.sourceUrl).toBe(source.url);
    }
    const v3 = primarySources.sources.find(
      (source) => source.researchRecordId === "weirdml-v3",
    )!;
    expect(v3.version).toBe("3");
    expect(v3.url).toBe("https://htihle.github.io/weirdml.html");
    expect(reviewsForResearchRecord(v3.researchRecordId).applicable).toEqual(
      [],
    );
  });

  it("supports each reviewed verdict with the captured primary text and review date", () => {
    expect(benchmarkReviews).toHaveLength(15);
    expect(reviewById.size).toBe(15);
    expect(
      benchmarkReviews.filter((review) => review.verdict === "verified"),
    ).toHaveLength(4);
    expect(
      benchmarkReviews.filter((review) => review.verdict === "flawed"),
    ).toHaveLength(9);
    expect(
      benchmarkReviews.filter(
        (review) => review.verdict === "not-enough-information",
      ),
    ).toHaveLength(2);
    for (const review of benchmarkReviews) {
      expect(new URL(review.reviewUrl).hostname).toBe("epoch.ai");
      expect(review.evidence.sourceUrl).toBe(review.reviewUrl);
      expect(sha256(review.evidence.rawPath)).toBe(review.evidence.sha256);
      expect(visibleText(review.evidence.rawPath)).toContain(
        review.evidence.quote,
      );
      expect(Date.parse(review.checkedAt)).toBeGreaterThan(
        Date.parse(review.reviewedAt),
      );
      if (review.verdict !== "not-enough-information") {
        expect(visibleText(review.evidence.rawPath)).toContain(
          review.benchmarkName,
        );
        const date = new Date(`${review.reviewedAt}T00:00:00Z`);
        const month = date.getUTCMonth() === 8 ? "Sep." : "Aug.";
        expect(visibleText(review.evidence.rawPath)).toContain(
          `Reviewed: ${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`,
        );
      } else {
        expect(review.reviewUrl).toBe(rawReviews.sourceCatalog.url);
        expect(visibleText(review.evidence.rawPath)).toContain(
          review.benchmarkName,
        );
      }
    }
  });

  it("keeps mappings referentially valid and permits verdicts only for curated identity matches", () => {
    for (const mapping of rawReviews.catalogMappings) {
      expect(byId.has(mapping.benchmarkId)).toBe(true);
      expect(reviewById.has(mapping.reviewId)).toBe(true);
      expect(mapping.appliesToRecord).toBe(
        ["exact-version", "same-benchmark"].includes(mapping.relation),
      );
      expect(mapping.rationale.length).toBeGreaterThan(20);
    }
    for (const mapping of rawReviews.researchMappings) {
      expect(
        researchRecords.some(
          (record) => record.id === mapping.researchRecordId,
        ),
      ).toBe(true);
      expect(reviewById.has(mapping.reviewId)).toBe(true);
      expect(mapping.appliesToRecord).toBe(
        ["exact-version", "same-benchmark"].includes(mapping.relation),
      );
    }
    expect(
      rawReviews.catalogMappings.filter((mapping) => mapping.appliesToRecord),
    ).toHaveLength(7);
  });

  it("does not transfer the WeirdML v2 verdict to v3", () => {
    expect(reviewsForResearchRecord("weirdml-v2").applicable[0]?.verdict).toBe(
      "verified",
    );
    const newer = reviewsForResearchRecord("weirdml-v3");
    expect(newer.status).toBe("related-review");
    expect(newer.applicable).toEqual([]);
    expect(newer.related[0].relation).toBe("different-version");
    expect(newer.related[0].review.benchmarkVersion).toBe("2");
  });

  it("preserves the actual version and scoring distinctions in the WeirdML maintainer captures", () => {
    const v2 = visibleText(
      "data/reviews/raw/2026-09-20/weirdml-v2-primary.html",
    );
    const v3 = visibleText(
      "data/reviews/raw/2026-09-20/weirdml-v3-primary.html",
    );
    expect(v2).toContain("WeirdML v2");
    expect(v2).toContain("all the 17 tasks");
    expect(v2).toContain("maximum accuracy of the 5 iterations");
    expect(v3).toContain("WeirdML v3");
    expect(v3).toContain(
      "agentic benchmark featuring 11 complex hand-made tasks",
    );
    expect(v3).toContain("80% normalized area");
    expect(v3).toContain("20% of its final value");
    expect(v3).toContain("they are not raw accuracy");
    for (const id of ["weirdml-v2", "weirdml-v3"]) {
      const record = researchRecords.find((item) => item.id === id)!;
      expect(record.score_import_status).toBe("no_scores_imported");
      expect(record.capability_mapping_status).toBe(
        "proposed_not_validated_for_workload_transfer",
      );
      expect(record.adapter_implementation_status).toBe(
        "not_implemented_by_this_package",
      );
    }
  });

  it("keeps CUA-bench's game-specific scope and observed-trial limits separate from capability claims", () => {
    const source = visibleText(
      "data/reviews/raw/2026-09-20/cua-bench-primary.html",
    );
    expect(source).toContain("Updated 9/18/2026");
    expect(source).toContain("Six commercial titles");
    expect(source).toContain("keyboard and mouse only");
    expect(source).toContain("Three games are public");
    expect(source).toContain("held-out game");
    expect(source).toContain("one trial per cell");
    expect(reviewsForResearchRecord("cua-bench").status).toBe("unreviewed");
    expect(catalogIdsForResearchRecord("cua-bench")).toEqual([]);
  });

  it("keeps Terminal-Bench versions, internal ports, and implementation records separate", () => {
    expect(reviewsForBenchmark("B0125").applicable[0]?.benchmarkVersion).toBe(
      "4.0.0",
    );
    for (const id of [
      "B0450",
      "B0451",
      "B0452",
      "B0127",
      "B0126",
      "B0056",
      "B0061",
      "B0072",
      "B0088",
      "B0497",
      "B0320",
    ]) {
      expect(reviewsForBenchmark(id).applicable, id).toEqual([]);
      expect(reviewsForBenchmark(id).status, id).toBe("related-review");
    }
    expect(reviewsForBenchmark("B0155").related[0].relation).toBe(
      "unresolved-version",
    );
  });

  it("does not infer a positive review from Verified in a benchmark name", () => {
    expect(reviewsForBenchmark("B0394").applicable[0]?.verdict).toBe("flawed");
    expect(reviewsForBenchmark("B0460").applicable).toEqual([]);
    expect(
      reviewsForResearchRecord("simpleqa-verified").applicable[0]?.verdict,
    ).toBe("verified");
    expect(reviewsForResearchRecord("simpleqa-original").applicable).toEqual(
      [],
    );
    expect(reviewsForBenchmark("B0272").applicable).toEqual([]);
  });

  it("confines SWE-Bench Pro review applicability to the publicly audited split", () => {
    expect(reviewsForBenchmark("B0007").applicable[0]?.benchmarkVersion).toBe(
      "public split",
    );
    expect(reviewsForBenchmark("B0008").applicable).toEqual([]);
    expect(reviewsForBenchmark("B0008").related[0].rationale).toContain(
      "private",
    );
  });

  it("distinguishes unknown IDs, unreviewed records, unresolved versions, and an explicit NEI verdict", () => {
    expect(reviewsForResearchRecord("not-a-seed").status).toBe("unknown");
    expect(reviewsForBenchmark("not-a-benchmark").status).toBe("unknown");
    expect(reviewsForResearchRecord("osworld-v2").status).toBe("unreviewed");
    expect(reviewsForBenchmark("B0003").status).toBe("unreviewed");
    expect(reviewsForResearchRecord("critpt").applicable[0]?.verdict).toBe(
      "not-enough-information",
    );
    expect(
      reviewsForResearchRecord("frontiercode").applicable[0]?.verdict,
    ).toBe("not-enough-information");
    expect(reviewsForBenchmark("B0129").applicable).toEqual([]);
    expect(reviewsForBenchmark("B0129").related[0].relation).toBe(
      "unresolved-version",
    );
  });

  it("provides only curated safe catalog destinations and retains methodology boundaries", () => {
    expect(catalogIdsForResearchRecord("terminal-bench-4")).toEqual(["B0125"]);
    expect(catalogIdsForResearchRecord("bfcl-v4")).toEqual(["B0392"]);
    expect(catalogIdsForResearchRecord("weirdml-v3")).toEqual([]);
    expect(catalogIdsForResearchRecord("exploitbench-v0-1")).toEqual([]);
    expect(methodMetadata.rubricVersion).toBe("1");
    expect(methodMetadata.caveats.join(" ")).toContain(
      "does not multiply them by reliability weights",
    );
    expect(sha256(methodMetadata.rawPath)).toBe(methodMetadata.sha256);
  });
});
