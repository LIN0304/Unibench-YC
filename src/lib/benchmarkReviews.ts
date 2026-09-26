import reviewData from "../../data/reviews/epoch-reviews.json";
import researchData from "../../data/reviews/research-seeds.json";
import researchSourceData from "../../data/reviews/research-sources.json";
import { byId } from "./catalog";

export type ReviewVerdict = "verified" | "flawed" | "not-enough-information";
export type ReviewRelation =
  | "exact-version"
  | "same-benchmark"
  | "related-family"
  | "different-version"
  | "implementation-variant"
  | "unresolved-version";

export interface ResearchRecord {
  id: string;
  name: string;
  entity_kind: string;
  category: string;
  family_id: string;
  version_scope: string | null;
  url: string;
  reference_url: string;
  reference_role: string;
  research_status: string;
  research_checked_on: string;
  x_announcements: string[];
  notes: string;
  review_findings: {
    reviewer: string;
    verdict: string;
    benchmark_version_scope: string;
    review_date: string;
    review_url: string;
    interpretation: string;
  }[];
  capability_mapping_status: string;
  access_and_license_status: string;
  source_activation_status: string;
  frontier_discrimination_status: string;
  score_import_status: string;
  reproduction_status: string;
  adapter_implementation_status: string;
}

export interface ReviewEvidence {
  quote: string;
  sourceUrl: string;
  rawPath: string;
  sha256: string;
}

export interface BenchmarkReview {
  id: string;
  reviewer: "Epoch AI";
  benchmarkName: string;
  benchmarkFamily: string;
  benchmarkVersion: string | null;
  reviewedAt: string;
  verdict: ReviewVerdict;
  reviewUrl: string;
  catalogUrl: string;
  methodologyUrl: string;
  rubricVersion: "1";
  checkedAt: string;
  evidence: ReviewEvidence;
  summary: string;
  caveats: string[];
  researchRecordIds: string[];
}

export interface ReviewMapping {
  reviewId: string;
  relation: ReviewRelation;
  appliesToRecord: boolean;
  rationale: string;
}

export interface ReviewMatch {
  review: BenchmarkReview;
  relation: ReviewRelation;
  rationale: string;
}

export interface ReviewResolution {
  status: "reviewed" | "related-review" | "unreviewed" | "unknown";
  applicable: BenchmarkReview[];
  related: ReviewMatch[];
}

export const researchRecords = researchData.records as ResearchRecord[];
export const researchMetadata = {
  schemaVersion: researchData.schema_version,
  researchAsOf: researchData.research_as_of,
  purpose: researchData.purpose,
  coverageStatement: researchData.coverage_statement,
  verificationStatement: researchData.verification_statement,
  freshnessStatement: researchData.source_freshness_statement,
  scopeCaveats: researchData.scope_caveats,
};
export const benchmarkReviewDataset = reviewData;
export const benchmarkReviews = reviewData.reviews as BenchmarkReview[];
export const reviewById = new Map(
  benchmarkReviews.map((review) => [review.id, review]),
);
export const researchRecordById = new Map(
  researchRecords.map((record) => [record.id, record]),
);
export const methodMetadata = reviewData.methodology;
export const researchPrimarySources = researchSourceData.sources;
export const reviewVerdictLabels: Record<ReviewVerdict, string> = {
  verified: "Verified",
  flawed: "Flawed",
  "not-enough-information": "Not enough information",
};

const catalogMappings = reviewData.catalogMappings as (ReviewMapping & {
  benchmarkId: string;
})[];
const researchMappings = reviewData.researchMappings as (ReviewMapping & {
  researchRecordId: string;
})[];

function resolveReviews(
  exists: boolean,
  mappings: ReviewMapping[],
): ReviewResolution {
  if (!exists) return { status: "unknown", applicable: [], related: [] };
  const applicable: BenchmarkReview[] = [];
  const related: ReviewMatch[] = [];
  for (const mapping of mappings) {
    const review = reviewById.get(mapping.reviewId);
    if (!review) continue;
    // Only a curated identity/version match can apply a verdict. Family names
    // and the word “Verified” never determine an independent review outcome.
    if (
      mapping.appliesToRecord &&
      ["exact-version", "same-benchmark"].includes(mapping.relation)
    ) {
      applicable.push(review);
    } else {
      related.push({
        review,
        relation: mapping.relation,
        rationale: mapping.rationale,
      });
    }
  }
  return {
    status: applicable.length
      ? "reviewed"
      : related.length
        ? "related-review"
        : "unreviewed",
    applicable,
    related,
  };
}

export function reviewsForBenchmark(benchmarkId: string): ReviewResolution {
  return resolveReviews(
    byId.has(benchmarkId),
    catalogMappings.filter((mapping) => mapping.benchmarkId === benchmarkId),
  );
}

export function reviewsForResearchRecord(
  researchRecordId: string,
): ReviewResolution {
  return resolveReviews(
    researchRecordById.has(researchRecordId),
    researchMappings.filter(
      (mapping) => mapping.researchRecordId === researchRecordId,
    ),
  );
}

export function catalogIdsForResearchRecord(
  researchRecordId: string,
): string[] {
  return reviewData.researchCatalogMappings
    .filter((mapping) => mapping.researchRecordId === researchRecordId)
    .map((mapping) => mapping.benchmarkId);
}
