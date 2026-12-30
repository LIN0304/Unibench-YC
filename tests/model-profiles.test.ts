import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { relativeRank } from "../src/components/models/SourceProfiles";

describe("source-profile comparison semantics", () => {
  it("honors opposite optimization directions without mixing raw units", () => {
    expect(relativeRank(-15, [-15, -10, 0, 6], "higher")).toBe(0);
    expect(relativeRank(-15, [-15, -10, 0, 6], "lower")).toBe(1);
    expect(relativeRank(0, [-15, -10, 0, 6], "higher")).toBeCloseTo(2 / 3);
    expect(relativeRank(6, [-15, -10, 0, 6], "lower")).toBe(0);
  });
  it("uses tied midranks and does not imply first place for a sole observation", () => {
    expect(relativeRank(90, [50, 90, 90, 100], "higher")).toBe(0.5);
    expect(relativeRank(90, [50, 90, 90, 100], "lower")).toBe(0.5);
    expect(relativeRank(0, [0, 0, 0], "higher")).toBe(0.5);
    expect(relativeRank(0, [0], "lower")).toBe(0.5);
  });
});

describe("acquired company artwork provenance", () => {
  const manifest = JSON.parse(
    readFileSync("public/company-marks/provenance.json", "utf8"),
  );
  it("matches every stored asset to its acquired original bytes and excludes executable SVG", () => {
    const assets = manifest.assets.filter(
      (asset: { sha256?: string }) => asset.sha256,
    );
    expect(assets).toHaveLength(29);
    for (const asset of assets) {
      const content = readFileSync(`public/company-marks/${asset.id}.svg`);
      expect(createHash("sha256").update(content).digest("hex")).toBe(
        asset.sha256,
      );
      expect(content.length).toBe(asset.bytes);
      expect(content.toString()).not.toMatch(
        /<script|\bon\w+=|<foreignObject|javascript:/i,
      );
      // A commit, or one version of a package with the hash of its archive.
      if (asset.package) {
        expect(asset.package).toMatch(/@\d+\.\d+\.\d+$/);
        expect(asset.packageSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(asset.url).toMatch(/^https:\/\/registry\.npmjs\.org\//);
      } else if (asset.pageSha256) {
        // Or the company's own site, with the hash of the page it was on.
        expect(asset.pageSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(asset.url).toMatch(/^https:\/\/[a-z.]+\/$/);
      } else
        expect(asset.url).toMatch(
          /raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\//,
        );
    }
  });
});
