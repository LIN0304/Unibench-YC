import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

  it("is the same seven tiles in the app, on the front page, in Frontier Pulse and in the film", () => {
    expect(bare("scripts/build-brand.mjs")).toContain(TILES);
    expect(bare("src/components/BrandMark.tsx")).toContain(TILES);
    expect(bare("public/continuum/integration.js")).toContain(TILES);
    expect(bare("src/front/blocks.ts")).toContain(TILES);
    // The film has no tiles of its own: it builds the front page's.
    const film = bare("scripts/intro/film.ts");
    expect(film).toMatch(
      /import\{[^}]*\bTILES\b[^}]*\}from"..\/..\/src\/front\/blocks"/,
    );
    expect(film).toContain("TILES.map(([x,y])=>");
    expect(film).not.toContain(TILES);
    // Six are orange, and the last one, at the top right, is light.
    expect(film).toContain("i===tiles.length-1?CREAM:ORANGE");
    expect(film).toContain("i===rest.length-1?CREAM:ORANGE");
    const pen = bare("scripts/intro/pen.ts");
    expect(pen).toContain(
      '[ORANGE,BLACK,CREAM]=["#ff7a1a","#050403","#fff6e8"]',
    );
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

describe("The company folder", () => {
  const readme = read("company/README.md");

  it("matches its generator", () => {
    expect(() =>
      execFileSync(process.execPath, ["scripts/build-company.mjs", "--check"], {
        cwd: root,
        stdio: "pipe",
      }),
    ).not.toThrow();
  });

  it("points only at files that exist", () => {
    const links = [
      ...readme.matchAll(/\]\(([^)]+)\)/g),
      ...readme.matchAll(/src="([^"]+)"/g),
    ].map(([, path]) => path);
    expect(links.length).toBeGreaterThan(20);
    for (const path of links)
      expect(existsSync(new URL(`company/${path}`, root)), path).toBe(true);
  });

  it("gives every icon one white-hot tile, except the gap", () => {
    const folder = new URL("company/icon-set/", root);
    const icons = readdirSync(folder).filter(
      (name) => name.endsWith(".svg") && name !== "sheet.svg",
    );
    expect(icons).toHaveLength(12);
    for (const name of icons) {
      const hot = read(`company/icon-set/${name}`).split("#fff6e8").length - 1;
      expect(hot, name).toBe(name === "gap.svg" ? 0 : 1);
      expect(existsSync(new URL(`animated/${name}`, folder)), name).toBe(true);
    }
  });
});
