import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { postBySlug, seriesParts } from "../src/lib/journal";
import { resolveFigure } from "../src/lib/journalFigures";
import {
  chapterForHref,
  pulseChapters,
  pulseHashState,
} from "../src/lib/pulse";
import { chapterGuides, workspaceFor } from "../src/lib/pulseGuide";

const story = readFileSync(
  new URL("../public/continuum/integration.js", import.meta.url),
  "utf8",
);

describe("chapterForHref", () => {
  it("maps every Frontier Pulse chapter link to its chapter", () => {
    expect(chapterForHref("/pulse#v=4&act=compare")?.act).toBe(4);
    // Links saved while the story stood at "/".
    expect(chapterForHref("/#v=4&act=compare")?.act).toBe(4);
    for (const chapter of pulseChapters)
      expect(chapterForHref(`/#v=4&act=${chapter.id}`)).toBe(chapter);
  });

  it("ignores links that are not a Frontier Pulse chapter", () => {
    expect(chapterForHref("/dashboard?view=models")).toBeNull();
    expect(chapterForHref("/#v=4&act=unknown")).toBeNull();
    expect(chapterForHref("https://example.com/#v=4&act=compare")).toBeNull();
  });
});

describe("pulseHashState", () => {
  it("reads the chapter, report and cell of a Frontier Pulse place", () => {
    expect(
      pulseHashState(
        "#v=4&act=lineage&report=minimax-m3&lens=orbit&material=solid&cell=c1",
      ),
    ).toEqual({ chapter: pulseChapters[5], report: "minimax-m3", cell: "c1" });
    expect(pulseHashState("#v=4&act=opening&report=r")?.cell).toBeNull();
  });

  it("ignores anything that is not a Frontier Pulse place", () => {
    expect(pulseHashState("")).toBeNull();
    expect(pulseHashState("#chapter=origins")).toBeNull();
    expect(pulseHashState("#v=4&act=nowhere")).toBeNull();
    expect(
      pulseHashState(`#v=4&act=compare&cell=${"x".repeat(7000)}`),
    ).toBeNull();
  });
});

describe("chapter guide", () => {
  it("guides every chapter, in order", () => {
    expect(chapterGuides.map((guide) => guide.act)).toEqual(
      pulseChapters.map((chapter) => chapter.act),
    );
    for (const guide of chapterGuides) {
      expect(guide.read.length, `chapter ${guide.act}`).toBeGreaterThan(0);
      expect(guide.tryThis.length, `chapter ${guide.act}`).toBeGreaterThan(0);
    }
  });

  it("cites live figures and Journal posts that exist", () => {
    for (const guide of chapterGuides) {
      for (const key of guide.figures)
        expect(resolveFigure("fig", key), key).toBeDefined();
      for (const slug of guide.articles)
        expect(postBySlug.get(slug), slug).toBeDefined();
    }
  });

  it("presses only the story's allowed controls, each in its own chapter", () => {
    const table = story.match(/const PRESS = \{([\s\S]*?)\n {2}\};/)?.[1] ?? "";
    const allowed = new Map(
      [...table.matchAll(/"([a-z-]+)": \[(\d)/g)].map((m) => [
        m[1],
        Number(m[2]),
      ]),
    );
    const tools = new Set(
      [
        ...(
          story.match(/const OPENS = new Set\(\[([^\]]*)\]\)/)?.[1] ?? ""
        ).matchAll(/"([a-z-]+)"/g),
      ].map((m) => m[1]),
    );
    expect(allowed.size).toBeGreaterThan(0);
    for (const guide of chapterGuides)
      for (const { label, action } of guide.tryThis) {
        if (action.press)
          expect(allowed.get(action.press), label).toBe(guide.act);
        else expect(tools.has(action.tool), label).toBe(true);
      }
  });

  it("carries the story's report or cell into each chapter's workspace", () => {
    const place = { report: "minimax-m3", cell: "c1" };
    expect(workspaceFor(chapterGuides[1], place)).toEqual({
      view: "models",
      label: "Model scores",
      params: { scoreSource: "minimax-m3", scoreTab: "ledger" },
    });
    expect(workspaceFor(chapterGuides[3], place).params).toEqual({
      observation: "c1",
    });
    expect(
      workspaceFor(chapterGuides[5], { report: "minimax-m3", cell: null })
        .params,
    ).toEqual({ scoreSource: "minimax-m3" });
    expect(workspaceFor(chapterGuides[4], place).params).toEqual({
      scoreSource: "minimax-m3",
    });
    expect(workspaceFor(chapterGuides[6], place)).toEqual({
      view: "monitor",
      label: "Agent monitor",
    });
    expect(workspaceFor(chapterGuides[1], null)).toEqual({
      view: "models",
      label: "Model scores",
    });
  });

  it("ends the story with the Inside Frontier Pulse series, by its Journal titles", () => {
    const list = story.match(/const SERIES = \[([\s\S]*?)\n {4}\];/)?.[1] ?? "";
    const entries = [...list.matchAll(/\["([a-z-]+)", "([^"]+)"\]/g)];
    expect(entries.map((m) => m[1])).toEqual(
      seriesParts("inside-pulse").map((post) => post.slug),
    );
    for (const [, slug, title] of entries)
      expect(postBySlug.get(slug)?.title, slug).toBe(title);
  });
});
