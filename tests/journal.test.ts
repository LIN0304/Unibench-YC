import { describe, expect, it } from "vitest";
import { inlineText, parseInline, parseMarkdown } from "../src/lib/markdown";
import {
  digestSlug,
  journalPosts,
  postBySlug,
  postForFile,
} from "../src/lib/journal";
import { fixtureSources } from "./score-fixture";

describe("markdown reader", () => {
  it("parses headings, tables, lists and fenced code", () => {
    const doc = parseMarkdown(
      [
        "# Title",
        "",
        "Intro with **bold**, `code` and a [link](https://example.com).",
        "",
        "## Section",
        "",
        "| Name | Count |",
        "| :--- | ---: |",
        "| A \\| B | 3 |",
        "",
        "- one",
        "  continued",
        "- two",
        "",
        "1. first",
        "2. second",
        "",
        "```sh",
        "npm test",
        "```",
        "",
        "## Section",
      ].join("\n"),
    );
    expect(doc.title).toBe("Title");
    const types = doc.blocks.map((b) => b.type);
    expect(types).toEqual([
      "paragraph",
      "heading",
      "table",
      "list",
      "list",
      "code",
      "heading",
    ]);
    const headings = doc.blocks.filter((b) => b.type === "heading");
    expect(headings.map((h) => h.type === "heading" && h.id)).toEqual([
      "section",
      "section-2",
    ]);
    const table = doc.blocks.find((b) => b.type === "table");
    expect(table?.type === "table" && table.align).toEqual(["left", "right"]);
    expect(table?.type === "table" && inlineText(table.rows[0][0])).toBe(
      "A | B",
    );
    const list = doc.blocks.find((b) => b.type === "list");
    expect(list?.type === "list" && inlineText(list.items[0])).toBe(
      "one continued",
    );
    const code = doc.blocks.find((b) => b.type === "code");
    expect(code).toEqual({ type: "code", lang: "sh", text: "npm test" });
  });

  it("parses inline markup without interpreting HTML", () => {
    const nodes = parseInline("See **[docs](DATA.md)** and <b>raw</b> `x`");
    expect(nodes[1]).toMatchObject({ type: "strong" });
    expect(inlineText(nodes)).toBe("See docs and <b>raw</b> x");
  });

  it("always makes progress on unsupported lines", () => {
    const doc = parseMarkdown("```js title\nconst a = 1;\n");
    expect(doc.blocks.length).toBeGreaterThan(0);
  });
});

describe("journal registry", () => {
  it("contains every repository article and one digest per report", () => {
    expect(journalPosts.filter((p) => p.kind === "article")).toHaveLength(7);
    expect(journalPosts.filter((p) => p.kind === "digest")).toHaveLength(
      fixtureSources.length,
    );
    expect(new Set(journalPosts.map((p) => p.slug)).size).toBe(
      journalPosts.length,
    );
  });

  it("orders posts newest first and puts undated digests last", () => {
    const dated = journalPosts.filter((p) => p.date).map((p) => p.date!);
    expect(dated).toEqual([...dated].sort().reverse());
    const firstUndated = journalPosts.findIndex((p) => !p.date);
    expect(journalPosts.slice(firstUndated).every((p) => !p.date)).toBe(true);
  });

  it("parses every article into titled sections with a reading time", () => {
    for (const post of journalPosts) {
      expect(post.minutes).toBeGreaterThan(0);
      if (post.kind !== "article") continue;
      expect(post.document.title.length).toBeGreaterThan(0);
      expect(post.document.blocks.some((b) => b.type === "heading")).toBe(true);
    }
  });

  it("links repository documents and reports to their posts", () => {
    expect(postForFile("FRONTIER_SCORE_SOURCES.md")?.slug).toBe(
      "inside-the-frontier-score-ledger",
    );
    expect(postForFile("../docs/ONTOLOGY.md#scope")?.slug).toBe(
      "a-language-for-every-capability",
    );
    expect(postForFile("VALIDATION.md")).toBeUndefined();
    const digest = postBySlug.get(digestSlug("qwen3-8-max-0902"));
    expect(digest?.kind).toBe("digest");
    expect(digest?.dek).toContain("no score table");
  });
});
