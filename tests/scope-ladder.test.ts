import { describe, expect, it } from "vitest";
import {
  researchRecordById,
  researchRecords,
  reviewsForResearchRecord,
} from "../src/lib/benchmarkReviews";
import {
  familyRecords,
  ladderBreaks,
} from "../src/components/reviews/ScopeLadder";
import { countWords } from "../src/components/reviews/VerdictLedger";

const record = (id: string) => researchRecordById.get(id)!;
const related = (id: string) => {
  const match = reviewsForResearchRecord(id);
  return match.related.filter(
    (item) => !match.applicable.some((review) => review.id === item.review.id),
  );
};

describe("scope ladder", () => {
  it("lists a family in registry order", () => {
    expect(familyRecords(record("weirdml-v2")).map((r) => r.id)).toEqual([
      "weirdml-v2",
      "weirdml-v3",
    ]);
    expect(
      familyRecords(record("swe-bench-multilingual")).map((r) => r.id),
    ).toEqual([
      "swe-bench-family",
      "swe-bench-verified",
      "swe-bench-multilingual",
      "swe-bench-multimodal",
    ]);
    // 14 families have two or more records; 158 records are alone.
    const sizes = new Map<string, number>();
    for (const r of researchRecords)
      sizes.set(r.family_id, (sizes.get(r.family_id) ?? 0) + 1);
    expect([...sizes.values()].filter((n) => n > 1)).toHaveLength(14);
    expect(
      researchRecords.filter((r) => sizes.get(r.family_id) === 1),
    ).toHaveLength(158);
  });

  it("hangs each applicable review only from its own record", () => {
    for (const r of researchRecords)
      for (const review of reviewsForResearchRecord(r.id).applicable)
        expect(review.researchRecordIds).toContain(r.id);
  });

  it("breaks a related review with its words, never a tick of this record", () => {
    const kinds = Object.fromEntries(
      researchRecords
        .filter((r) => related(r.id).length)
        .map((r) => [r.id, ladderBreaks(r, related(r.id)).map((b) => b.kind)]),
    );
    expect(kinds).toEqual({
      "simpleqa-original": ["scope-differs"],
      "swe-bench-family": ["scope-differs"],
      "swe-bench-multilingual": ["scope-differs"],
      "swe-bench-multimodal": ["scope-differs"],
      "weirdml-v3": ["scope-differs"],
      "terminal-bench-science": ["different-family"],
      "healthbench-inspect": ["different-family"],
    });
    for (const r of researchRecords)
      for (const item of ladderBreaks(r, related(r.id)))
        expect(item.targets.map((t) => t.id)).not.toContain(r.id);
  });

  it("writes counts under ten as words", () => {
    expect([0, 2, 4, 9, 10, 15].map(countWords)).toEqual([
      "zero",
      "two",
      "four",
      "nine",
      "10",
      "15",
    ]);
  });
});
