import { describe, expect, it } from "vitest";
import { squeeze } from "../src/cosmic/press";

describe("a press gives way by the same few px at every size", () => {
  it("squeezes an icon more than a row, and nothing out of shape", () => {
    expect(squeeze(40, 40)).toBeCloseTo(0.92);
    expect(squeeze(140, 44)).toBeCloseTo(0.95);
    expect(squeeze(420, 72)).toBeCloseTo(0.983, 2);
    expect(squeeze(1400, 600)).toBeCloseTo(0.988);
  });
});
