import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as inks from "../src/lib/inks";

// The cosmic tokens (docs/COSMIC.md) as the colour rules state them: text
// is readable on every surface, informative lines reach 3:1, the cursor
// (LOCK, cream) stays out of the chrome's colour family so the cursor scan
// can tell them apart, gold never paints a box, and the tokens never touch
// a name the Pulse mirror shares.

type RGB = [number, number, number];
const hex = (value: string): RGB => {
  const h = value.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
};
const lin = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const luminance = ([r, g, b]: RGB) =>
  0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const oklab = (c: RGB): RGB => {
  const [r, g, b] = c.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const deltaE = (a: RGB, b: RGB) => {
  const [x, y] = [oklab(a), oklab(b)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

const SHEET = readFileSync("src/cosmic/tokens.css", "utf8");
/** The hex value a sheet gives a token. */
const tokenIn = (css: string, name: string) => {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\b`));
  if (!match) throw new Error(`missing ${name}`);
  return match[1].toLowerCase();
};
const token = (name: string) => tokenIn(SHEET, name);

const SURFACES = [
  "--bg",
  "--surface",
  "--surface-raised",
  "--surface-sunken",
  "--plate",
];
const TEXT = [
  "--text-strong",
  "--text",
  "--muted",
  "--subtle",
  "--missing",
  "--ember-text",
];

/**
 * The cursor's separation rule: LOCK must sit more than ΔE 12 (the cursor
 * scan's window) from every chrome stop that paints type or strokes, or the
 * scan could not tell a selection from chrome. Gold is not on the list: it
 * never paints a box (checked below).
 */
const lockDistances = (css: string) =>
  ["--ember", "--flare", "--ember-text"].map((name) => ({
    name,
    dE: deltaE(hex(tokenIn(css, "--lock")), hex(tokenIn(css, name))),
  }));
const lockIsApart = (css: string) =>
  lockDistances(css).every(({ dE }) => dE > 12);

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** The innermost { … } block around `index` in `css`. */
function blockAround(css: string, index: number) {
  const open = css.lastIndexOf("{", index);
  const close = css.indexOf("}", index);
  return css.slice(open + 1, close === -1 ? undefined : close);
}

describe("cosmic tokens", () => {
  for (const name of TEXT)
    it(`${name} reads at 4.5:1 or more on every surface`, () => {
      for (const surface of SURFACES)
        expect(
          contrast(hex(token(name)), hex(token(surface))),
          `${name} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
    });

  it("--line-mark reaches 3:1 on every surface", () => {
    for (const surface of SURFACES)
      expect(
        contrast(hex(token("--line-mark")), hex(token(surface))),
        surface,
      ).toBeGreaterThanOrEqual(3);
  });

  it("the cursor sits outside the chrome's colour family", () => {
    expect(lockDistances(SHEET)).toEqual(
      lockDistances(SHEET).filter(({ dE }) => dE > 12),
    );
    expect(lockIsApart(SHEET)).toBe(true);
  });

  it("a kicker ink a step from the cursor (#ffcf9e) would break that rule", () => {
    const fixture = SHEET.replace(
      /--ember-text:\s*#[0-9a-fA-F]{6}/,
      "--ember-text: #ffcf9e",
    );
    expect(tokenIn(fixture, "--ember-text")).toBe("#ffcf9e");
    expect(lockIsApart(fixture)).toBe(false);
  });

  it("gold paints no box: only background-clip:text ink may use it", () => {
    const GOLD = /var\(--gold\)|#ffb057\b|255,\s*176,\s*87\b/gi;
    const offenders: string[] = [];
    for (const file of [
      ...walk("src/cosmic"),
      ...walk("src/components"),
    ].filter((f) => f.endsWith(".css"))) {
      const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of css.matchAll(GOLD)) {
        const block = blockAround(css, match.index!);
        // The token's own declaration is not a use.
        const line = css.slice(
          css.lastIndexOf("\n", match.index!) + 1,
          css.indexOf("\n", match.index!),
        );
        if (/^\s*--gold\s*:/.test(line)) continue;
        if (/(^|[\s;-])background-clip:\s*text/.test(block)) continue;
        offenders.push(`${file}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("declares no name the Pulse mirror shares", () => {
    const declared = [...SHEET.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(40);
    expect(
      declared.filter(
        (name) =>
          /^--(motion-|ease-|ev-|z-)/.test(name) ||
          name === "--hang-lane" ||
          name === "--focus-ring",
      ),
    ).toEqual([]);
  });

  it("points the legacy accent at the cursor, so --focus-ring follows it", () => {
    expect(SHEET).toMatch(/--accent:\s*var\(--lock\)/);
    expect(SHEET).toMatch(/--accent-dark:\s*var\(--lock\)/);
    const polish = readFileSync("src/polish.css", "utf8");
    expect(polish).toContain(
      "--focus-ring: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent);",
    );
  });

  it("keeps the canvas constants equal to the tokens", () => {
    expect(inks.GROUND).toBe(token("--bg"));
    expect(inks.PLATE).toBe(token("--plate"));
    expect(inks.LOCK).toBe(token("--lock"));
    expect(inks.CHOSEN).toBe(token("--ember-text"));
    expect(inks.LINE_MARK).toBe(token("--line-mark"));
    expect(inks.MISSING).toBe(token("--missing"));
    expect([...inks.EMBER_RAMP]).toEqual(
      ["--hot", "--flare", "--ember"].map(token),
    );
    expect([...inks.BACKDROP_GLYPH]).toEqual(
      ["--hot", "--gold", "--flare", "--ember"].map(token),
    );
    expect(inks.inkRgb01("#ff7a1a")).toEqual([1, 122 / 255, 26 / 255]);
  });

  it("leaves src/polish.css §1 byte-identical to 71f1918 (Pulse mirrors it)", () => {
    // §1 is the top of the file up to the "/* 2. Shell" line: the motion
    // tokens and their light block. Sections 2-6 below belong to the shell
    // unit and may change. The digest was taken at 71f1918.
    const polish = readFileSync("src/polish.css");
    const end = polish.indexOf("/* 2. Shell");
    expect(end).toBeGreaterThan(0);
    expect(
      createHash("sha256").update(polish.subarray(0, end)).digest("hex"),
    ).toBe("de1340a0dc5cf15f35887e067f09dd5d9948da39e3101cb39a5806859fa54898");
  });
});
