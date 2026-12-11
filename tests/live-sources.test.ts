import { describe, expect, it } from "vitest";
import { priceLabel, sortPrices, sourceTime } from "../src/lib/liveSources";
import type { ModelPrice } from "../src/lib/liveSources";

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

const price = (
  modelName: string,
  provider: string,
  currency: string,
  input: number | null,
  output: number | null = input,
): ModelPrice => ({
  modelId: modelName.toLowerCase(),
  modelName,
  provider,
  currency,
  unit: "per 1M tokens",
  input,
  cachedInput: null,
  output,
  priceStatus: input == null ? "unavailable" : "verified",
  sourceUrl: "https://example.com/pricing",
  verifiedAt: null,
  conditions: "",
  tiers: [],
});

describe("pricing ledger order", () => {
  const rows = [
    price("Zeta", "B Lab", "USD", 3),
    price("Yuan", "C Lab", "CNY", 1),
    price("Alpha", "B Lab", "USD", null),
    price("Beta", "A Lab", "USD", 0.5, 4),
    price("Gamma", "A Lab", "CNY", 8),
  ];
  const names = (sorted: ModelPrice[]) => sorted.map((row) => row.modelName);

  it("defaults to provider, then model, without reordering the input", () => {
    expect(names(sortPrices(rows, "provider"))).toEqual([
      "Beta",
      "Gamma",
      "Alpha",
      "Zeta",
      "Yuan",
    ]);
    expect(rows[0].modelName).toBe("Zeta");
  });
  it("ranks rates only within a currency, USD first, and missing rates last", () => {
    expect(names(sortPrices(rows, "input"))).toEqual([
      "Beta",
      "Zeta",
      "Yuan",
      "Gamma",
      "Alpha",
    ]);
  });
  it("sorts by the chosen rate", () => {
    expect(names(sortPrices(rows, "output")).slice(0, 2)).toEqual([
      "Zeta",
      "Beta",
    ]);
  });
});
