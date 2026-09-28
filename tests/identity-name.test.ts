import { describe, expect, it } from "vitest";
import { longestSegment, splitIdentityName } from "../src/lib/identityName";
import { frontierModels } from "../src/lib/modelScores";
import releaseRegistry from "../data/frontier/registry.json";

const registryOnly = releaseRegistry.models.filter(
  (entry) => entry.scoreModelIds.length === 0,
);
const names = [
  ...frontierModels.map((model) => model.name),
  ...registryOnly.map((entry) => entry.name),
];

describe("identity name split", () => {
  it("covers the 75 score identities and 6 registry-only releases", () => {
    expect(frontierModels).toHaveLength(75);
    expect(registryOnly).toHaveLength(6);
    expect(names).toHaveLength(81);
  });

  it("is lossless for all 81 names", () => {
    for (const name of names) {
      const parts = splitIdentityName(name);
      expect(parts.base + parts.separator + (parts.config ?? "")).toBe(name);
      expect(parts.base.length).toBeGreaterThan(0);
      if (parts.config === null) expect(parts.separator).toBe("");
      else expect(parts.config.length).toBeGreaterThan(0);
    }
  });

  it("splits a harness at the first middle dot", () => {
    expect(splitIdentityName("DeepSeek V4.1 Flash · Codex")).toEqual({
      base: "DeepSeek V4.1 Flash",
      separator: " · ",
      config: "Codex",
    });
    const harnesses = names.filter((name) => name.includes(" · "));
    expect(harnesses).toHaveLength(8);
    for (const name of harnesses)
      expect(splitIdentityName(name).base).toBe("DeepSeek V4.1 Flash");
  });

  it("splits a trailing parenthetical and keeps its closing bracket", () => {
    expect(
      splitIdentityName("Claude Mythos (Fable 5.1, fewer safeguards)"),
    ).toEqual({
      base: "Claude Mythos",
      separator: " (",
      config: "Fable 5.1, fewer safeguards)",
    });
  });

  it("leaves a plain name whole", () => {
    expect(splitIdentityName("GPT-5.6 Sol")).toEqual({
      base: "GPT-5.6 Sol",
      separator: "",
      config: null,
    });
    expect(
      splitIdentityName("Qwen3.8-LiveTranslate-Flash-Realtime").config,
    ).toBeNull();
  });

  it("measures the longest segment with a floor of 8", () => {
    expect(longestSegment(splitIdentityName("Inkling"))).toBe(8);
    expect(
      longestSegment(splitIdentityName("DeepSeek V4.1 Flash · Codex")),
    ).toBe("DeepSeek V4.1 Flash".length);
  });
});
