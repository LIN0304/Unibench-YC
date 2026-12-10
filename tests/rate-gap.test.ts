import { describe, expect, it } from "vitest";
import pricing from "../data/pricing/models.json";
import {
  ladderVerified,
  logPosition,
  logScale,
  priceLabel,
  rateGap,
  rateLadders,
} from "../src/lib/liveSources";
import type { ModelPrice, RateGapKind } from "../src/lib/liveSources";

const models = pricing.models as unknown as ModelPrice[];

describe("why a configuration has no listed rate", () => {
  it("keeps the five kinds apart, with the ledger's counts and nothing left over", () => {
    const counts: Record<RateGapKind | "verified", number> = {
      verified: 0,
      reference: 0,
      "base-checkpoint": 0,
      "internal-configuration": 0,
      unreconciled: 0,
      "not-published": 0,
      other: 0,
    };
    for (const entry of models) counts[rateGap(entry)?.kind ?? "verified"]++;
    expect(counts).toEqual({
      verified: 32,
      reference: 8,
      "base-checkpoint": 3,
      "internal-configuration": 2,
      unreconciled: 26,
      "not-published": 4,
      other: 0,
    });
  });

  it("says each kind in its fixed words", () => {
    const words = (id: string) =>
      rateGap(models.find((entry) => entry.modelId === id)!)?.words;
    expect(words("deepseek-v4-1-flash-harness-codex")).toBe(
      "Not a separate API SKU",
    );
    expect(words("deepseek-v4-1-flash-base")).toBe(
      "No API rate for a base checkpoint",
    );
    expect(words("claude-mythos-fable-5-fewer-safeguards")).toBe(
      "No separately offered API SKU",
    );
    expect(words("gpt-5-5")).toBe("Not reconciled to a public rate");
    expect(words("muse-spark-1-3")).toBe(
      "The provider has not published a rate (checked 12 Sep 2026)",
    );
    expect(words("claude-opus-5")).toBeUndefined();
  });

  it("names a reference identity and borrows none of its digits", () => {
    const references = models.filter(
      (entry) => rateGap(entry)?.kind === "reference",
    );
    expect(references).toHaveLength(8);
    for (const entry of references) {
      const gap = rateGap(entry)!;
      expect(gap.referenceModelId).toBe(entry.pricingReferenceModelId);
      expect(models.some((m) => m.modelId === gap.referenceModelId)).toBe(true);
      expect(gap.words).not.toMatch(/\d/);
    }
    // No kind's words carry a rate: the only digits are a not-published check date.
    for (const entry of models) {
      const gap = rateGap(entry);
      if (!gap) continue;
      const words =
        gap.kind === "not-published"
          ? gap.words.replace(/\(checked [^)]*\)/, "")
          : gap.words;
      expect(words).not.toMatch(/\d/);
    }
  });

  it("keeps an unknown condition verbatim instead of guessing a kind", () => {
    expect(
      rateGap({
        priceStatus: "unavailable",
        conditions: "Priced per seat, not per token.",
      }),
    ).toEqual({ kind: "other", words: "Priced per seat, not per token." });
    expect(
      rateGap({
        priceStatus: "not-published",
        conditions: "",
        verifiedAt: null,
      }),
    ).toEqual({
      kind: "not-published",
      words: "The provider has not published a rate",
    });
  });

  it("leaves the missing-price label unchanged", () => {
    expect(priceLabel(null, "USD")).toBe("Not verified");
  });
});

describe("the rate ladder", () => {
  const ladders = rateLadders(models);

  it("has one ladder per currency, never converted, with every verified identity once", () => {
    expect(ladders.map((ladder) => ladder.currency)).toEqual(["USD", "CNY"]);
    for (const ladder of ladders) {
      const expected = models.filter(
        (m) => m.priceStatus === "verified" && m.currency === ladder.currency,
      );
      expect(ladder.rows.map((row) => row.modelId).sort()).toEqual(
        expected.map((m) => m.modelId).sort(),
      );
      // Rows carry the ledger's own default rates.
      for (const row of ladder.rows) {
        const entry = expected.find((m) => m.modelId === row.modelId)!;
        expect([row.input, row.output]).toEqual([entry.input, entry.output]);
        expect(row.extraTiers).toBe(Math.max(0, entry.tiers.length - 1));
      }
    }
    expect(ladders[0].rows).toHaveLength(30);
    expect(ladders[1].rows).toHaveLength(2);
  });

  it("puts every listed rate inside a 1-2-5 log scale", () => {
    for (const ladder of ladders) {
      const scale = ladder.scale!;
      for (const row of ladder.rows)
        for (const value of [row.input, row.output]) {
          expect(value! >= scale.min && value! <= scale.max).toBe(true);
          const at = logPosition(scale, value!);
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThanOrEqual(100);
        }
      expect(scale.ticks[0]).toBe(scale.min);
      expect(scale.ticks.at(-1)).toBe(scale.max);
      for (const tick of scale.ticks)
        expect(
          [1, 2, 5].includes(
            Number((tick / 10 ** Math.floor(Math.log10(tick))).toFixed(6)),
          ),
        ).toBe(true);
    }
    expect(ladders[0].scale).toEqual({
      min: 0.1,
      max: 50,
      ticks: [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50],
    });
    expect(ladders[1].scale).toEqual({
      min: 0.5,
      max: 50,
      ticks: [0.5, 1, 2, 5, 10, 20, 50],
    });
  });

  it("sorts by the listed input rate, a price and not a quality rank", () => {
    for (const ladder of ladders)
      for (let i = 1; i < ladder.rows.length; i++)
        expect(ladder.rows[i].input!).toBeGreaterThanOrEqual(
          ladder.rows[i - 1].input!,
        );
  });

  it("dates each ladder's figures in the rows' own words", () => {
    // The snapshot's rates were all verified on one day.
    for (const ladder of ladders)
      expect(ladder.verified).toBe("Verified 12 Sep 2026");
    for (const row of ladders[0].rows) {
      const entry = models.find((m) => m.modelId === row.modelId)!;
      expect(row.verifiedAt).toBe(
        entry.freshness?.lastSuccessAt || entry.verifiedAt,
      );
    }
    expect(
      ladderVerified([
        { verifiedAt: "2026-09-10T08:00:00Z" },
        { verifiedAt: "2026-09-12T09:00:00Z" },
      ]),
    ).toBe("Verified 10–12 Sep 2026");
    expect(
      ladderVerified([
        { verifiedAt: "2026-09-12T09:00:00Z" },
        { verifiedAt: null },
        { verifiedAt: "" },
      ]),
    ).toBe("Verified 12 Sep 2026 · two undated");
    expect(ladderVerified([{ verifiedAt: null }])).toBe("Undated");
  });

  it("widens a scale whose values are all one nice number, and has none without a positive value", () => {
    expect(logScale([5, 5])).toEqual({ min: 5, max: 10, ticks: [5, 10] });
    expect(logScale([0, Number.NaN])).toBeNull();
    expect(logPosition({ min: 1, max: 100, ticks: [] }, 10)).toBeCloseTo(50);
  });
});
