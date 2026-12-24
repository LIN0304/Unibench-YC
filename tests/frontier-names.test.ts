import { describe, expect, it } from "vitest";
import {
  configurationLabel,
  noteParts,
  pairWords,
} from "../src/lib/frontierLab";
import { frontierModels, scoreSources } from "../src/lib/modelScores";

describe("identity names in the lab's words", () => {
  it("shortens only a ' · ' configuration, never a parenthesised one", () => {
    expect(configurationLabel("DeepSeek V4.1 Flash · Codex")).toBe("Codex");
    expect(
      configurationLabel("Claude Mythos (Fable 5.1, fewer safeguards)"),
    ).toBe("Claude Mythos (Fable 5.1, fewer safeguards)");
    expect(configurationLabel("GPT-6 Astra")).toBe("GPT-6 Astra");
    // Every parenthesised identity in the snapshot keeps its whole name.
    for (const model of frontierModels.filter((m) => / \(/.test(m.name)))
      expect(configurationLabel(model.name)).toBe(model.name);
  });

  it("names a pair by configuration only when both share one model", () => {
    expect(
      pairWords(
        { name: "DeepSeek V4.1 Flash · Codex", displayValue: "84.1" },
        { name: "DeepSeek V4.1 Flash · Claude Code", displayValue: "88.0" },
      ),
    ).toBe("A 84.1 (Codex) and B 88.0 (Claude Code)");
    const words = pairWords(
      {
        name: "Claude Mythos (Fable 5.1, fewer safeguards)",
        displayValue: "30.4%",
      },
      {
        name: "Claude Mythos (Fable 5, fewer safeguards)",
        displayValue: "28.4%",
      },
    );
    expect(words).toBe(
      "A 30.4% for Claude Mythos (Fable 5.1, fewer safeguards) and B 28.4% for Claude Mythos (Fable 5, fewer safeguards)",
    );
    expect(words).not.toContain("))");
    expect(
      pairWords(
        { name: "Model X · high", displayValue: "1" },
        { name: "Model Y · high", displayValue: "2" },
      ),
    ).toBe("A 1 for Model X · high and B 2 for Model Y · high");
  });

  it("sets dated identifiers in notes apart, losslessly", () => {
    const note =
      "It describes snapshot alias qwen3.8-max-2026-09-02, pricing and capabilities.";
    const parts = noteParts(note);
    expect(parts.map((p) => p.text).join("")).toBe(note);
    expect(parts.filter((p) => p.code).map((p) => p.text)).toEqual([
      "qwen3.8-max-2026-09-02",
    ]);
    // Every report note: rejoined exactly, and no ISO date left as prose.
    for (const source of scoreSources) {
      const split = noteParts(source.notes);
      expect(split.map((p) => p.text).join("")).toBe(source.notes);
      for (const part of split.filter((p) => !p.code))
        expect(part.text).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    }
  });
});
