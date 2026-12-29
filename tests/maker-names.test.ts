import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import additions from "../data/releases/additions.json";
import { benchmarks } from "../src/lib/catalog";
import { isMainCompany, pick } from "../src/lib/liveModels";
import { makerWords } from "../src/lib/makerNames";
import { isHeld } from "../src/lib/publicModels";
import { releases } from "../src/lib/sinceChatGPT";
import { models } from "../src/space/data";

/*
 * A company goes by its newest name everywhere. The captures (every
 * folder called raw) and the words quoted from a source keep the one it had
 * that day.
 */
const FORMER = /^(xAI|SpaceXAI|SpaceSI|Zhipu( AI)?|Thinking Machines|Nvidia)$/;

const files = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.name === "raw") return [];
    return entry.isDirectory()
      ? files(path)
      : path.endsWith(".json")
        ? [path]
        : [];
  });
/** Every text of a file that is a name by itself, with where it stands. */
function namesIn(value: unknown, at: string, found: string[]) {
  if (typeof value === "string") {
    // The lists since ChatGPT keep a row in one text: date|maker|name|page.
    for (const part of value.split("|"))
      if (FORMER.test(part)) found.push(`${at}: ${part}`);
  } else if (value && typeof value === "object")
    for (const [key, one] of Object.entries(value))
      namesIn(one, `${at}/${key}`, found);
}

describe("company names", () => {
  it("are today's in every file the site reads", () => {
    const found: string[] = [];
    for (const path of files("data"))
      namesIn(JSON.parse(readFileSync(path, "utf8")), path, found);
    expect(found).toEqual([]);
  });

  it("are today's in every list", () => {
    const makers = [
      ...models.map(({ maker }) => maker),
      ...releases.map(({ maker }) => maker),
    ];
    expect(makers.filter((maker) => FORMER.test(maker))).toEqual([]);
    expect(makers).toContain("SpaceXSI");
    // The live list names it so too (supabase/functions/_shared).
    expect(isMainCompany("SpaceXSI")).toBe(true);
    expect(isMainCompany("xAI")).toBe(false);
    const tests = benchmarks.map(({ name }) => name).join("\n");
    expect(tests).toContain("SpaceXSI MTS Eval");
    expect(tests).not.toMatch(/\bxAI\b|SpaceXAI/);
  });

  it("are still found by the name a reader remembers", () => {
    for (const old of ["xai", "x.ai", "spacexai", "spacexsi"])
      expect(makerWords("SpaceXSI").toLowerCase()).toContain(old);
    expect(makerWords("OpenAI")).toBe("OpenAI");
    const grok = {
      id: "x-ai/grok-4.7",
      name: "Grok 4.7",
      company: "SpaceXSI",
      kind: "text",
    } as unknown as Parameters<typeof pick>[0][number];
    const filters = { query: "xAI", company: "", kind: "", sort: "newest" };
    expect(pick([grok], filters as Parameters<typeof pick>[1])).toEqual([grok]);
  });
});

describe("the newest releases, typed in by hand", () => {
  it("each have a day, a page to read and a place in the lists", () => {
    const days = additions.models.map(({ date }) => date);
    expect([...days].sort()).toEqual(days);
    for (const { name, maker, date, source, answers } of additions.models) {
      expect(date, name).toMatch(/^2026-\d\d-\d\d$/);
      expect(date <= additions.checkedAt, name).toBe(true);
      expect(source, name).toMatch(/^https:\/\//);
      expect(isHeld(name), name).toBe(false);
      expect(
        releases.some((one) => one.name === name && one.maker === maker),
        `${name} is in the list since ChatGPT`,
      ).toBe(true);
      if (!answers) continue;
      const model = models.find((one) => one.name === name)!;
      expect(model.maker, name).toBe(maker);
      expect(Object.keys(model.scores), name).toEqual([]);
    }
  });
});
