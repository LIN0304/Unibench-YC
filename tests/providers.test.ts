import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fallbackColors,
  providerColor,
  providerOf,
  providers,
} from "../src/lib/providers";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const json = (path: string) => JSON.parse(read(path));

/** Every provider name the committed data uses, with where it appears. */
function providersInData() {
  const seen = new Map<string, Set<string>>();
  const add = (name: unknown, where: string) => {
    if (typeof name !== "string" || !name) return;
    seen.set(name, (seen.get(name) ?? new Set()).add(where));
  };
  for (const file of readdirSync(new URL("../data/scores", import.meta.url)))
    if (file.endsWith(".json"))
      for (const model of json(`data/scores/${file}`).models ?? [])
        add(model.provider, `data/scores/${file}`);
  for (const model of json("data/frontier/registry.json").models)
    add(model.provider, "data/frontier/registry.json");
  for (const price of json("data/pricing/models.json").models)
    add(price.provider, "data/pricing/models.json");
  for (const source of json("data/pricing/sources.json").sources)
    add(source.provider, "data/pricing/sources.json");
  return seen;
}

describe("provider registry", () => {
  it("registers every provider the data names", () => {
    const missing = [...providersInData()]
      .filter(([name]) => !providerOf(name))
      .map(([name, where]) => `${name} (${[...where].join(", ")})`);
    expect(missing).toEqual([]);
  });

  it("has artwork, with provenance, for every mark", () => {
    const provenance = json("public/company-marks/provenance.json");
    const assets = new Map(
      provenance.assets.map((asset: { id: string; sha256: string }) => [
        asset.id,
        asset.sha256,
      ]),
    );
    for (const [name, provider] of Object.entries(providers)) {
      if (!provider.mark) continue;
      const path = new URL(
        `../public/company-marks/${provider.mark}.svg`,
        import.meta.url,
      );
      expect(existsSync(path), `${name}: ${provider.mark}.svg`).toBe(true);
      const sha256 = createHash("sha256")
        .update(readFileSync(path))
        .digest("hex");
      expect(assets.get(provider.mark), `${name}: provenance`).toBe(sha256);
    }
  });

  it("gives every provider a colour, registered or not", () => {
    for (const provider of Object.values(providers))
      expect(provider.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(providerColor("OpenAI")).toBe("#99eab5");
    // Unregistered names keep a stable colour from the fallback palette.
    const unknown = providerColor("A Provider Not In The Data");
    expect(fallbackColors).toContain(unknown);
    expect(providerColor("A Provider Not In The Data")).toBe(unknown);
    expect(providerColor("constructor")).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("draws each spelling of one company the same way", () => {
    for (const [a, b] of [
      ["Mistral", "Mistral AI"],
      ["Moonshot", "Moonshot AI"],
      ["Zhipu", "Z.ai"],
      ["xAI", "SpaceXAI"],
    ]) {
      expect(providerOf(a)?.color).toBe(providerOf(b)?.color);
      expect(providerOf(a)?.mark).toBe(providerOf(b)?.mark);
    }
    expect(providerOf("SpaceXAI")?.brand).toBe("xAI");
  });

  it("matches the Pulse page's copy of the colours", () => {
    const script = read("public/continuum/integration.js");
    const table = script.match(/const PROVIDER = \{([^}]*)\};/)?.[1];
    expect(table).toBeTruthy();
    const pulse = Object.fromEntries(
      [
        ...table!.matchAll(/(?:"([^"]+)"|([A-Za-z.]+)):\s*"(#[0-9a-f]{6})"/g),
      ].map(([, quoted, bare, color]) => [quoted ?? bare, color]),
    );
    expect(pulse).toEqual(
      Object.fromEntries(
        Object.entries(providers).map(([name, provider]) => [
          name,
          provider.color,
        ]),
      ),
    );
    const palette = script.match(
      /const providerColor = [^;]*?\[("#[0-9a-f]{6}"(?:, "#[0-9a-f]{6}")*)\]/,
    )?.[1];
    expect(palette?.split(", ").map((color) => JSON.parse(color))).toEqual(
      fallbackColors,
    );
  });
});
