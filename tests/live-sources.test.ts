import { describe, expect, it } from "vitest";
import { priceLabel, sourceTime } from "../src/lib/liveSources";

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
