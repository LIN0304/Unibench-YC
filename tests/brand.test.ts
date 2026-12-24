import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
/** Every `x, y` pair of the seven tiles, in the order they light. */
const TILES = "[[0,0],[0,1],[0,2],[1,2],[2,2],[2,1],[2,0]]";
/** A source without the spacing and commas a formatter chooses. */
const bare = (path: string) =>
  read(path).replace(/\s+/g, "").replace(/,\]/g, "]");

describe("The company mark", () => {
  it("has one definition: every written file matches the generator", () => {
    expect(() =>
      execFileSync(process.execPath, ["scripts/build-brand.mjs", "--check"], {
        cwd: root,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("is the same seven tiles in the app and in Frontier Pulse", () => {
    expect(bare("scripts/build-brand.mjs")).toContain(TILES);
    expect(bare("src/components/BrandMark.tsx")).toContain(TILES);
    expect(bare("public/continuum/integration.js")).toContain(TILES);
  });

  it("is what a phone puts on its home screen", () => {
    const manifest = JSON.parse(read("public/site.webmanifest"));
    expect(read("index.html")).toContain('href="/site.webmanifest"');
    for (const icon of manifest.icons) {
      const png = readFileSync(new URL(`public${icon.src}`, root));
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(
        icon.sizes,
      );
    }
  });
});
