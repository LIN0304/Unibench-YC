import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { domains } from "../src/data/ontology";
import { providerColor } from "../src/lib/modelScores";
import { categoryColors } from "../src/lib/journal";

// Data inks on the ember ground (docs/COSMIC.md, data palettes). They are
// the company's own family: cream, sand, copper and clay. Chrome is ember
// and the cursor is cream (LOCK), so a data ink may be kin to them but never
// the same: every domain, provider and Journal ink is ΔE > 12 from each
// chrome stop (OKLab × 100; the browser audit's own window), or 30° of hue
// away, or nearly grey (chroma < 0.05) — rule 1. Each clears 4.5:1 on all
// five surfaces, since inks also colour labels — rule 2. Close pairs are
// accepted because every chart prints the name beside its mark; the inks
// tuned for it keep ΔE ≥ 4.5 from their nearest neighbour — rule 3. None is
// a blue, a green or a violet — rule 4.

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

// The chrome stops and surfaces, read from the sheet that defines them so
// the test follows any retune.
const tokens = readFileSync("src/cosmic/tokens.css", "utf8");
const token = (name: string) => {
  const match = tokens.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\b`));
  if (!match) throw new Error(`missing ${name} in src/cosmic/tokens.css`);
  return match[1].toLowerCase();
};
const CHROME = ["--ember", "--flare", "--gold", "--ember-text", "--lock"];
const chrome = CHROME.map((name) => [name, hex(token(name))] as const);
const SURFACES = [
  "--bg",
  "--surface",
  "--surface-raised",
  "--surface-sunken",
  "--plate",
];
const surfaces = SURFACES.map((name) => [name, hex(token(name))] as const);

/** Rule 1 for one ink: the stops it breaks, with the numbers. */
function chromeClashes(ink: string) {
  const c = hex(ink);
  return chrome
    .map(([name, stop]) => ({
      name,
      dE: deltaE(c, stop),
      hue: hueDistance(c, stop),
      chroma: lch(c).chroma,
    }))
    .filter(({ dE, hue, chroma }) => !(dE > 12 || hue >= 30 || chroma < 0.05))
    .map(
      ({ name, dE, hue }) => `${name}: ΔE ${dE.toFixed(1)}, ${hue.toFixed(0)}°`,
    );
}

const domainInks: [string, string][] = [
  ...domains.map((d): [string, string] => [d.id, d.color]),
  ["unresolved", "#847f7a"],
];
const PROVIDERS = [
  "OpenAI",
  "Anthropic",
  "Google",
  "DeepSeek",
  "Moonshot AI",
  "Meta",
  "Alibaba",
  "Z.ai",
  "NVIDIA",
  "Mistral AI",
  "SpaceXAI",
  "MiniMax",
  "Thinking Machines Lab",
  "Xiaomi",
  "Tencent",
];
// Names outside the map land in the 4-way hash fallback; one per bucket
// (their character codes sum to 0, 1, 2 and 3 mod 4).
const fallbackNames = [0, 1, 2, 3].map((bucket) => {
  for (let n = 0; ; n += 1) {
    const name = `Unknown lab ${n}`;
    const sum = [...name].reduce((a, ch) => a + ch.charCodeAt(0), 0);
    if (sum % 4 === bucket) return name;
  }
});
const providerInks: [string, string][] = [
  ...PROVIDERS.map((p): [string, string] => [p, providerColor(p)]),
  ...fallbackNames.map((p, i): [string, string] => [
    `fallback ${i}`,
    providerColor(p),
  ]),
];
const journalInks = Object.entries(categoryColors);

describe("chrome and surfaces", () => {
  it("reads the tokens and the ink mix the views actually use", () => {
    expect(surfaces.map(([, c]) => c.join())).toEqual(
      ["#0e0804", "#140b06", "#1c1008", "#0a0502", "#21130a"].map((c) =>
        hex(c).join(),
      ),
    );
    expect(token("--lock")).toBe("#ffd08a");
    expect(token("--ember-text")).toBe("#ff8f3a");
  });

  it("draws data in the company's warm family only (rule 4)", () => {
    for (const [id, ink] of [...domainInks, ...providerInks, ...journalInks]) {
      const { chroma, hue } = lch(hex(ink));
      expect(chroma < 0.02 || (hue > 20 && hue < 95), `${id} ${ink}`).toBe(
        true,
      );
    }
  });

  it("an ink in the cursor's family fails rule 1 (old Mistral #f0d368)", () => {
    expect(chromeClashes("#f0d368").join("; ")).toMatch(/--lock/);
    // Old Xiaomi sat 9.9 from gold.
    expect(chromeClashes("#c6a93b").join("; ")).toMatch(/--gold/);
  });
});

describe("provider inks", () => {
  it("maps every alias of a company to one ink", () => {
    expect(providerColor("xAI")).toBe(providerColor("SpaceXAI"));
    expect(providerColor("Zhipu")).toBe(providerColor("Z.ai"));
    expect(providerColor("Moonshot")).toBe(providerColor("Moonshot AI"));
  });

  for (const retuned of ["Mistral AI", "Xiaomi", "Tencent"])
    it(`${retuned} keeps ΔE ≥ 4.5 from its nearest provider neighbour (rule 3)`, () => {
      const own = providerColor(retuned);
      const others = PROVIDERS.filter((p) => p !== retuned).map(providerColor);
      const nearest = Math.min(
        ...others.map((ink) => deltaE(hex(own), hex(ink))),
      );
      expect(nearest).toBeGreaterThanOrEqual(4.5);
    });
});

for (const [group, inks] of [
  ["domain", domainInks],
  ["provider", providerInks],
  ["Journal", journalInks],
] as const)
  describe(`${group} inks`, () => {
    for (const [id, value] of inks)
      it(`${id} (${value}) is never near-amber and meets its contrast floors`, () => {
        expect(chromeClashes(value), `${id} ${value}`).toEqual([]);
        for (const [name, surface] of surfaces)
          expect(
            contrast(hex(value), surface),
            `${id} on ${name}`,
          ).toBeGreaterThanOrEqual(4.5);
      });
  });
