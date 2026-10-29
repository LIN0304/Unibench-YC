import { describe, expect, it } from "vitest";
import {
  checkLine,
  countWords,
  domId,
  lastSuccessLabel,
  payloadKey,
  priceFreshness,
  priceLabel,
  priceRowId,
  pricingKey,
  serviceClock,
  sourceHealth,
  sourceTime,
  verificationLine,
} from "../src/lib/liveSources";
import type { ModelPrice, PricingSnapshot } from "../src/lib/liveSources";
import {
  ledgerFrameLabel,
  pricingBadge,
  pricingCountWords,
  pricingFrameLabel,
  ratesVerifiedWords,
} from "../src/components/live/LiveSources";
import pricingFile from "../data/pricing/models.json";

describe("official-price presentation", () => {
  it("keeps missing prices distinct from a published zero", () => {
    expect(priceLabel(null, "USD")).toBe("Not verified");
    expect(priceLabel(undefined, "USD")).toBe("Not verified");
    expect(priceLabel(0, "USD")).toBe("$0.00");
  });
  it("preserves small cache rates and the published currency", () => {
    expect(priceLabel(0.006, "USD")).toBe("$0.006");
    expect(priceLabel(12.5, "USD")).toBe("$12.50");
    expect(priceLabel(2.4, "CNY")).toContain("2.40");
    expect(priceLabel(2.4, "CNY")).not.toBe("$2.40");
  });
  it("does not render nonfinite values or invalid source timestamps as current data", () => {
    expect(priceLabel(Number.NaN, "USD")).toBe("Not verified");
    expect(priceLabel(Infinity, "USD")).toBe("Not verified");
    expect(sourceTime("not-a-date")).toBe("Not fetched");
    expect(sourceTime(null)).toBe("Not fetched");
  });
});

describe("service state in words", () => {
  it("says a checked source with no success yet has none, and only a never-checked one is not fetched", () => {
    expect(
      lastSuccessLabel({
        status: "error",
        checkedAt: "2026-09-12T01:00:00Z",
        lastSuccessAt: null,
      }),
    ).toBe("Last success: none yet");
    expect(lastSuccessLabel({ status: "pending", checkedAt: null })).toBe(
      "Not fetched",
    );
    expect(
      lastSuccessLabel({
        status: "unchanged",
        checkedAt: "2026-09-12T01:00:00Z",
        lastSuccessAt: "2026-09-12T01:00:00Z",
      }),
    ).toBe("Last success: 12 Sep 2026, 01:00:00 UTC");
  });
  it("prints a service time with the same day words as every other date", () => {
    // formatDay's day, read in UTC, and a UTC clock: never "Sept", never a
    // local day that differs from the price rows' "Verified 12 Sep 2026".
    expect(sourceTime("2026-09-30T05:14:28.123+00:00")).toBe(
      "30 Sep 2026, 05:14:28 UTC",
    );
    expect(sourceTime("2026-09-30T23:30:00-02:00")).toBe(
      "1 Oct 2026, 01:30:00 UTC",
    );
  });
  it("writes counts below ten in words and larger counts as numerals", () => {
    expect([0, 1, 6, 9].map(countWords)).toEqual([
      "none",
      "one",
      "six",
      "nine",
    ]);
    expect(countWords(10)).toBe("10");
    expect(countWords(1529)).toBe("1,529");
  });
  it("prints the page's own moments on the service's clock, in UTC", () => {
    // "as of" and "Updated" sit beside "Checked … UTC": one clock per row.
    expect(serviceClock(Date.UTC(2026, 8, 30, 2, 25, 32))).toBe("02:25:32 UTC");
    expect(serviceClock("2026-09-30T23:59:59Z")).toBe("23:59:59 UTC");
    expect(serviceClock("not a date")).toBe("");
  });
  it("builds a ledger row's id the same way for the row and every link to it", () => {
    expect(priceRowId("gpt-5-5")).toBe("live-price-gpt-5-5");
    expect(priceRowId("vendor/model 1.5")).toBe("live-price-vendor-model-1-5");
    expect(domId("a_b-c")).toBe("a_b-c");
  });
});

describe("the source-health partition", () => {
  const byStatus = {
    pending: 4,
    checking: 3,
    unchanged: 12,
    changed: 2,
    error: 8,
  };
  it("takes the service's five current states when they add up to its total", () => {
    const health = sourceHealth({ total: 29, byStatus });
    expect(health?.total).toBe(29);
    expect(health?.parts.map((part) => part.status)).toEqual([
      "pending",
      "checking",
      "unchanged",
      "changed",
      "error",
    ]);
    expect(health?.parts.reduce((sum, part) => sum + part.count, 0)).toBe(29);
  });
  it("never derives a partition by subtracting overlapping counters", () => {
    expect(
      sourceHealth({ total: 29, checked: 20, changed: 2, errors: 8 }),
    ).toBeNull();
    expect(sourceHealth({ total: 30, byStatus })).toBeNull();
    expect(sourceHealth(undefined)).toBeNull();
  });
});

describe("price freshness", () => {
  const entry = (patch: Partial<ModelPrice>): ModelPrice => ({
    modelId: "m",
    modelName: "M",
    provider: "P",
    currency: "USD",
    unit: "per 1M tokens",
    input: 1,
    cachedInput: null,
    output: 2,
    priceStatus: "verified",
    sourceUrl: "https://example.com",
    verifiedAt: "2026-09-12T00:00:00Z",
    conditions: "",
    tiers: [],
    ...patch,
  });
  const now = Date.parse("2026-09-30T12:00:00Z");
  it("tells rates that are only old from a row whose own source failed", () => {
    expect(priceFreshness(entry({}), now)).toEqual({
      verifiedAt: "2026-09-12T00:00:00Z",
      expired: true,
      sourceProblem: false,
    });
    expect(
      priceFreshness(
        entry({
          stale: true,
          freshness: { status: "stale", reason: "verification-age" },
        }),
        now,
      ).sourceProblem,
    ).toBe(false);
    expect(
      priceFreshness(
        entry({
          stale: true,
          freshness: { status: "stale", error: "HTTP 403" },
        }),
        now,
      ).sourceProblem,
    ).toBe(true);
    // The service's own age-only words are age, whatever else it says.
    expect(
      priceFreshness(
        entry({
          stale: true,
          freshness: {
            status: "stale",
            reason: "verification-age",
            error:
              "Last successful pricing verification is older than 24 hours. Fetch official pricing to verify current rates.",
          },
        }),
        now,
      ).sourceProblem,
    ).toBe(false);
  });
  it("keeps a failed check on its row even when the service also calls it old", () => {
    // An older service carried "verification-age" into a later source
    // failure; the failure decides the label, so two rows with the same
    // failed check never read differently.
    const failed = (reason?: string) =>
      entry({
        stale: true,
        freshness: {
          status: "stale",
          checkedAt: "2026-09-30T05:15:03Z",
          lastSuccessAt: "2026-09-12T09:44:45Z",
          error:
            "Claude context billing paragraph changed; manual review required",
          ...(reason ? { reason } : {}),
        },
      });
    expect(priceFreshness(failed("verification-age"), now).sourceProblem).toBe(
      true,
    );
    expect(priceFreshness(failed(), now).sourceProblem).toBe(true);
    expect(
      verificationLine([failed("verification-age"), failed()], now),
    ).toBeNull();
  });
  it("says once that old rates need a check, and how many when it covers only some", () => {
    expect(verificationLine([entry({}), entry({ modelId: "n" })], now)).toBe(
      "Rates last verified 12 Sep 2026 · a current check is needed",
    );
    // Covering only some listed rates, the line says how many.
    const current = entry({
      modelId: "c",
      freshness: { status: "fresh", lastSuccessAt: "2026-09-30T11:00:00Z" },
    });
    const failing = entry({
      modelId: "f",
      stale: true,
      freshness: { status: "stale", error: "Source returned HTTP 403" },
    });
    expect(
      verificationLine(
        [entry({}), entry({ modelId: "n" }), current, failing],
        now,
      ),
    ).toBe(
      "Two of four rates last verified 12 Sep 2026 · a current check is needed",
    );
    expect(
      verificationLine(
        [
          ...Array.from({ length: 24 }, (_, i) => entry({ modelId: `o${i}` })),
          ...Array.from({ length: 8 }, (_, i) => ({
            ...failing,
            modelId: `f${i}`,
          })),
        ],
        now,
      ),
    ).toBe(
      "24 of 32 rates last verified 12 Sep 2026 · a current check is needed",
    );
    expect(
      verificationLine(
        [
          entry({
            freshness: {
              status: "fresh",
              lastSuccessAt: "2026-09-30T11:00:00Z",
            },
          }),
        ],
        now,
      ),
    ).toBeNull();
  });
  it("dates once the rates a later source check did not confirm", () => {
    const failed = (id: string, checkedAt?: string) =>
      entry({
        modelId: id,
        stale: true,
        freshness: {
          status: "stale",
          lastSuccessAt: "2026-09-12T09:44:45Z",
          error: "Source returned HTTP 403",
          ...(checkedAt ? { checkedAt } : {}),
        },
      });
    // The real service's state: every verified rate failed its check.
    expect(
      checkLine(
        [
          failed("a", "2026-09-30T05:15:03Z"),
          failed("b", "2026-09-30T05:15:09Z"),
        ],
        now,
      ),
    ).toBe(
      "Rates last verified 12 Sep 2026 · source checks on 30 Sep 2026 did not confirm them",
    );
    // Checked on different days; one row without a check day drops the day.
    expect(
      checkLine(
        [
          failed("a", "2026-09-28T05:15:03Z"),
          failed("b", "2026-09-30T05:15:09Z"),
        ],
        now,
      ),
    ).toContain("source checks on 28–30 Sep 2026 did not confirm them");
    expect(
      checkLine([failed("a", "2026-09-30T05:15:03Z"), failed("b")], now),
    ).toBe(
      "Rates last verified 12 Sep 2026 · later source checks did not confirm them",
    );
    // Covering some of the listed rates, it counts them; one is singular.
    const old = entry({ modelId: "o" });
    expect(checkLine([failed("a", "2026-09-30T05:15:03Z"), old], now)).toBe(
      "One of two rates last verified 12 Sep 2026 · a source check on 30 Sep 2026 did not confirm it",
    );
    expect(checkLine([failed("a")], now)).toBe(
      "The rate last verified 12 Sep 2026 · a later source check did not confirm it",
    );
    // Rates only old, current rates and rows without a rate are not its.
    expect(checkLine([old], now)).toBeNull();
    expect(
      checkLine(
        [
          entry({
            freshness: {
              status: "fresh",
              lastSuccessAt: "2026-09-30T11:00:00Z",
            },
          }),
          entry({ modelId: "u", priceStatus: "unavailable", stale: true }),
        ],
        now,
      ),
    ).toBeNull();
    // The two lines never cover the same row.
    const mixed = [old, failed("a", "2026-09-30T05:15:03Z")];
    expect(verificationLine(mixed, now)).toBe(
      "One of two rates last verified 12 Sep 2026 · a current check is needed",
    );
  });
  it("never marks a configuration without a rate as stale", () => {
    expect(
      priceFreshness(entry({ priceStatus: "unavailable", stale: true }), now),
    ).toMatchObject({ expired: false, sourceProblem: false });
  });
  it("keys a pricing payload without the service's per-request evaluation time", () => {
    const snapshot = {
      schemaVersion: 1,
      verifiedAt: "",
      scope: "",
      models: [entry({})],
    };
    expect(
      pricingKey({
        ...snapshot,
        pricingFreshnessPolicy: { evaluatedAt: "a" },
      } as never),
    ).toBe(
      pricingKey({
        ...snapshot,
        pricingFreshnessPolicy: { evaluatedAt: "b" },
      } as never),
    );
    expect(payloadKey({ a: 1 })).not.toBe(payloadKey({ a: 2 }));
  });
});

describe("the chapters' counted words (SPEC 3.4 Restyle)", () => {
  const pricing = pricingFile as unknown as PricingSnapshot;
  const verified = pricing.models.filter(
    (m) => m.priceStatus === "verified",
  ).length;

  it("names the pricing chapter by its snapshot's own counts", () => {
    expect(pricingFrameLabel(pricing)).toBe(
      `02 :: API PRICING :: ${pricing.models.length} MODEL CONFIGURATIONS :: ${verified} WITH VERIFIED RATES`,
    );
    // The committed snapshot (re-pinned when the pricing data changes).
    expect(pricingFrameLabel(pricing)).toBe(
      "02 :: API PRICING :: 75 MODEL CONFIGURATIONS :: 32 WITH VERIFIED RATES",
    );
    expect(pricingBadge(pricing)).toBe(75);
    expect(pricingCountWords(12, pricing)).toBe(
      "12 of 75 model configurations",
    );
    const one = { ...pricing, models: pricing.models.slice(0, 1) };
    expect(pricingFrameLabel(one)).toMatch(/:: 1 MODEL CONFIGURATION :: /);
  });

  it("prints no count, no badge and no zero without a snapshot", () => {
    for (const none of [null, undefined]) {
      expect(pricingFrameLabel(none)).toBe("02 :: API PRICING :: NO SNAPSHOT");
      expect(pricingBadge(none)).toBeNull();
      expect(pricingCountWords(0, none)).toBe("No pricing snapshot");
      expect(ratesVerifiedWords(none, true)).toBe("");
    }
    expect(pricingCountWords(0, null)).not.toMatch(/\d/);
  });

  it("names the pricing date as a verification, of the snapshot or the service", () => {
    expect(ratesVerifiedWords(pricing, true)).toBe(
      "Rates verified 12 Sep 2026 (pricing snapshot).",
    );
    expect(ratesVerifiedWords(pricing, false)).toBe(
      "Rates verified 12 Sep 2026 (as the local service reports them).",
    );
    expect(ratesVerifiedWords({ ...pricing, verifiedAt: "" }, true)).toBe("");
  });

  it("counts the ledger only when the service gave a count", () => {
    expect(ledgerFrameLabel(null)).toBe(
      "03 :: SOURCE LEDGER :: SOURCE COUNT UNKNOWN",
    );
    expect(ledgerFrameLabel(undefined)).toBe(
      "03 :: SOURCE LEDGER :: SOURCE COUNT UNKNOWN",
    );
    expect(ledgerFrameLabel(1)).toBe("03 :: SOURCE LEDGER :: 1 SOURCE");
    expect(ledgerFrameLabel(1529)).toBe("03 :: SOURCE LEDGER :: 1,529 SOURCES");
  });
});
