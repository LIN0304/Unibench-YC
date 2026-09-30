import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { domains } from "../src/data/ontology";

// Domain colours identify ontology domains. Amber means the current place,
// the current selection and the primary action, so no domain may sit in
// amber's family: a near-amber ink is one within ΔE 12 (OKLab × 100) of an
// accent and within 30° of its OKLCH hue (with chroma ≥ 0.05). Every mark
// draws its domain through .ev-ink, which in the light theme mixes the
// colour 58% toward the text ink in OKLab, so the light check uses the mix.

type RGB = [number, number, number];
const hex = (value: string): RGB => {
  const h = value.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
};
const lin = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const unlin = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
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
const fromOklab = ([L, a, b]: RGB): RGB => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => unlin(Math.min(1, Math.max(0, v)));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};
/** color-mix(in oklab, c p, ink) */
const mix = (c: RGB, p: number, ink: RGB): RGB => {
  const a = oklab(c);
  const b = oklab(ink);
  return fromOklab(a.map((v, i) => v * p + b[i] * (1 - p)) as RGB);
};
const deltaE = (a: RGB, b: RGB) => {
  const [x, y] = [oklab(a), oklab(b)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const lch = (c: RGB) => {
  const [, a, b] = oklab(c);
  return {
    chroma: Math.hypot(a, b),
    hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  };
};
const hueDistance = (a: RGB, b: RGB) => {
  const d = Math.abs(lch(a).hue - lch(b).hue) % 360;
  return Math.min(d, 360 - d);
};

// Theme tokens, read from the sheet that defines them so the test follows
// any retune of the accents or surfaces.
const themeSheet = readFileSync("src/design-v2.css", "utf8");
const block = (selector: string) => {
  const start = themeSheet.indexOf(`${selector} {`);
  return themeSheet.slice(start, themeSheet.indexOf("}", start));
};
const token = (css: string, name: string) => {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`missing ${name}`);
  return hex(match[1]);
};
const themes = {
  dark: block('[data-theme="dark"]'),
  light: block('[data-theme="light"]'),
};
const accents = {
  dark: [token(themes.dark, "--accent"), token(themes.dark, "--accent-dark")],
  light: [
    token(themes.light, "--accent"),
    token(themes.light, "--accent-dark"),
  ],
};
const surfaces = {
  dark: [
    token(themes.dark, "--surface"),
    token(themes.dark, "--surface-muted"),
  ],
  light: [
    token(themes.light, "--surface"),
    token(themes.light, "--surface-muted"),
  ],
};
// The light-theme ink mix. If .ev-ink changes, this test must change with it.
const INK = "#1c2029";
const SHARE = 0.58;
const drawnLight = (c: RGB) => mix(c, SHARE, hex(INK));

const colours: [string, string][] = [
  ...domains.map((d): [string, string] => [d.id, d.color]),
  ["unresolved", "#bcc9d8"],
];

describe("domain colours", () => {
  it("reads the tokens and the ink mix the views actually use", () => {
    expect(surfaces.dark.map((c) => c.join())).toEqual(
      ["#12151c", "#0e1016"].map((c) => hex(c).join()),
    );
    expect(surfaces.light.map((c) => c.join())).toEqual(
      ["#ffffff", "#eef0f4"].map((c) => hex(c).join()),
    );
    const evidence = readFileSync(
      "src/components/evidence/evidence.css",
      "utf8",
    );
    expect(evidence).toContain(
      `color-mix(in oklab, var(--ev-ink) ${Math.round(SHARE * 100)}%, ${INK})`,
    );
  });

  it("retunes multimodal to green and creation to orchid", () => {
    const byId = Object.fromEntries(colours);
    expect(byId.multimodal).toBe("#53bd7a");
    expect(byId.creative).toBe("#e8a8ee");
  });

  for (const [id, value] of colours)
    it(`${id} (${value}) is never near-amber and meets its contrast floors`, () => {
      const raw = hex(value);
      const cases: [string, RGB, RGB[]][] = [
        ["dark", raw, accents.dark],
        ["light", drawnLight(raw), accents.light],
      ];
      for (const [theme, drawn, themeAccents] of cases)
        for (const accent of themeAccents) {
          const dE = deltaE(drawn, accent);
          const hue = hueDistance(drawn, accent);
          const where = `${theme}: ΔE ${dE.toFixed(1)}, hue ${hue.toFixed(0)}°`;
          // Far in colour, or far in hue.
          expect(dE >= 15 || hue >= 30, where).toBe(true);
          // Never the near-amber band of the amber rule.
          const nearAmber = dE <= 12 && hue < 30 && lch(drawn).chroma >= 0.05;
          expect(nearAmber, where).toBe(false);
        }
      // Marks and labels drawn in the colour: text contrast on dark
      // surfaces, mark contrast (3:1) for the light mix.
      for (const surface of surfaces.dark)
        expect(contrast(raw, surface)).toBeGreaterThanOrEqual(4.5);
      for (const surface of surfaces.light)
        expect(contrast(drawnLight(raw), surface)).toBeGreaterThanOrEqual(3);
    });
});
