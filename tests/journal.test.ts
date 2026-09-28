import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  figureReferences,
  inlineText,
  parseInline,
  parseMarkdown,
} from "../src/lib/markdown";
import type { Block, Inline } from "../src/lib/markdown";
import { splitFrontMatter } from "../src/lib/frontMatter";
import {
  articlePosts,
  citation,
  destinationForHref,
  digestSlug,
  journalFront,
  journalPosts,
  postBySlug,
  postForFile,
  relatedPosts,
  roundupSections,
  seriesParts,
} from "../src/lib/journal";
import {
  figureText,
  liveFigures,
  observationFigure,
  priceFigure,
  resolveFigure,
  withFigures,
} from "../src/lib/journalFigures";
import { collectionTotals } from "../src/lib/overview";
import {
  frontierModels,
  scoreBenchmarkById,
  scoreObservations,
} from "../src/lib/modelScores";
import { fixtureSources } from "./score-fixture";

const essayFiles = readdirSync(resolve("content/journal")).filter((name) =>
  name.endsWith(".md"),
);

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

  it("reads pull quotes and notes, ending the paragraph before them", () => {
    const doc = parseMarkdown(
      [
        "A paragraph",
        "> A pull quote",
        "> on two lines.",
        "",
        "> [!NOTE] An aside with **weight**.",
      ].join("\n"),
    );
    expect(doc.blocks.map((b) => b.type)).toEqual([
      "paragraph",
      "quote",
      "quote",
    ]);
    const [, quote, note] = doc.blocks;
    expect(quote).toMatchObject({ tone: "quote" });
    expect(quote.type === "quote" && inlineText(quote.children)).toBe(
      "A pull quote on two lines.",
    );
    expect(note).toMatchObject({ tone: "note" });
    expect(note.type === "quote" && inlineText(note.children)).toBe(
      "An aside with weight.",
    );
  });

  it("records live figure references without resolving them", () => {
    const nodes = parseInline(
      "There are {{fig:records}} records and {{obs:a-b.c}}.",
    );
    expect(nodes.filter((n) => n.type === "figure")).toEqual([
      { type: "figure", kind: "fig", key: "records" },
      { type: "figure", kind: "obs", key: "a-b.c" },
    ]);
    expect(inlineText(nodes)).toBe(
      "There are {{fig:records}} records and {{obs:a-b.c}}.",
    );
    expect(inlineText(nodes, (kind, key) => `${kind}=${key}`)).toBe(
      "There are fig=records records and obs=a-b.c.",
    );
    // Malformed tokens stay text.
    expect(parseInline("{{fig:}} {{nope:x}}")).toEqual([
      { type: "text", text: "{{fig:}} {{nope:x}}" },
    ]);
  });
});

describe("front matter", () => {
  it("splits key/value pairs and indented lists from the body", () => {
    const { data, body } = splitFrontMatter(
      "---\ntitle: A: B\npoints:\n  - one\n  - two: three\ndate: 2026-09-26\n---\n\nBody\n",
    );
    expect(data).toEqual({
      title: "A: B",
      points: ["one", "two: three"],
      date: "2026-09-26",
    });
    expect(body).toBe("\nBody\n");
    expect(splitFrontMatter("No front matter").data).toEqual({});
  });

  it("rejects malformed front matter", () => {
    expect(() => splitFrontMatter("---\ntitle: A\n")).toThrow(/not closed/);
    expect(() => splitFrontMatter("---\nnot a pair\n---\n")).toThrow(/Invalid/);
    expect(() => splitFrontMatter("---\n  - orphan\n---\n")).toThrow(
      /without a key/,
    );
    expect(() => splitFrontMatter("---\na: 1\na: 2\n---\n")).toThrow(
      /Duplicate/,
    );
  });
});

/** Every live reference an article makes: points, body, title and dek. */
const references = (post: (typeof articlePosts)[number]) => [
  ...figureReferences(post.document.blocks),
  ...figureReferences([
    { type: "paragraph", children: post.points.flat() } as Block,
  ]),
];

describe("journal registry", () => {
  it("contains every repository article, every essay, the roundup and one digest per report", () => {
    expect(articlePosts.filter((p) => p.origin === "docs")).toHaveLength(7);
    expect(articlePosts.filter((p) => p.origin === "essay")).toHaveLength(
      essayFiles.length,
    );
    expect(essayFiles.length).toBeGreaterThanOrEqual(7);
    expect(journalPosts.filter((p) => p.kind === "roundup")).toHaveLength(1);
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

  it("parses every article into sections with a title and a reading time", () => {
    for (const post of journalPosts) {
      expect(post.minutes).toBeGreaterThan(0);
      expect(post.title.length).toBeGreaterThan(0);
      expect(post.dek.length).toBeGreaterThan(0);
      if (post.kind !== "article") continue;
      if (post.origin === "docs")
        expect(post.document.title.length).toBeGreaterThan(0);
      expect(post.document.blocks.some((b) => b.type === "heading")).toBe(true);
    }
  });

  it("gives every essay valid metadata and at most one entry per day rank", () => {
    for (const post of articlePosts.filter((p) => p.origin === "essay")) {
      expect(post.date, post.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(post.related.length, post.slug).toBeGreaterThan(0);
      expect(post.file).toMatch(/^content\/journal\/.+\.md$/);
    }
    const ranks = articlePosts
      .filter((p) => p.origin === "essay")
      .map((p) => `${p.date}:${p.rank}`);
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it("resolves every live figure an article cites, and leaves no raw token in titles or deks", () => {
    for (const post of articlePosts) {
      for (const ref of references(post))
        expect(
          resolveFigure(ref.kind, ref.key),
          `${post.slug}: ${ref.key}`,
        ).toBeDefined();
    }
    for (const post of journalPosts) {
      expect(post.title, post.slug).not.toMatch(/\{\{/);
      expect(post.dek, post.slug).not.toMatch(/\{\{/);
    }
  });

  it("links only to places that exist", () => {
    const links: string[] = [];
    const walk = (nodes: Inline[]) => {
      for (const n of nodes)
        if (n.type === "link") {
          links.push(n.href);
          walk(n.children);
        } else if (n.type === "strong" || n.type === "em") walk(n.children);
    };
    for (const post of articlePosts.filter((p) => p.origin === "essay")) {
      for (const b of post.document.blocks)
        if (b.type === "paragraph" || b.type === "quote") walk(b.children);
        else if (b.type === "list") b.items.forEach(walk);
        else if (b.type === "table") [b.head, ...b.rows].flat().forEach(walk);
      post.points.forEach(walk);
    }
    expect(links.length).toBeGreaterThan(10);
    for (const href of links) {
      if (/^https:\/\//.test(href)) continue;
      if (href.startsWith("journal:")) {
        const slug = href.slice("journal:".length);
        expect(!slug || postBySlug.has(slug), href).toBe(true);
      } else if (href.startsWith("/dashboard?"))
        expect(destinationForHref(href), href).not.toBeNull();
      else expect(postForFile(href), href).toBeDefined();
    }
  });

  it("links repository documents, essays and reports to their posts", () => {
    expect(postForFile("FRONTIER_SCORE_SOURCES.md")?.slug).toBe(
      "inside-the-frontier-score-ledger",
    );
    expect(postForFile("../docs/ONTOLOGY.md#scope")?.slug).toBe(
      "a-language-for-every-capability",
    );
    expect(postForFile("start-here.md")?.slug).toBe("start-here");
    expect(postForFile("VALIDATION.md")).toBeUndefined();
    const digest = postBySlug.get(digestSlug("qwen3-8-max-0902"));
    expect(digest?.kind).toBe("digest");
    expect(digest?.dek).toContain("no score table");
    expect(
      destinationForHref("/dashboard?view=models&scoreTab=ledger"),
    ).toEqual({
      view: "models",
      label: "models",
      params: { scoreTab: "ledger" },
    });
    // A Model Card link keeps its identity and selected result.
    expect(
      destinationForHref("/dashboard?view=model&model=gpt-5-6-sol"),
    ).toEqual({
      view: "model",
      label: "model",
      params: { model: "gpt-5-6-sol" },
    });
    expect(
      destinationForHref(
        "/dashboard?view=model&model=deepseek-v4-1-flash&mcObs=obs-1",
      )?.params,
    ).toEqual({ model: "deepseek-v4-1-flash", mcObs: "obs-1" });
    expect(destinationForHref("/dashboard?view=nowhere")).toBeNull();
    expect(destinationForHref("https://example.com")).toBeNull();
  });

  it("works the Scenario essay's example from the snapshot", () => {
    // what-a-scenario-can-tell-you.md: BankerToolBench in the MiniMax M3
    // report; gate 35%, 12 work items, fan-out 2, one verification call, one
    // retry, 8 s and $0.02 per call.
    const cohort = scoreObservations.filter(
      (o) =>
        o.sourceId === "minimax-m3" &&
        o.benchmarkId === "bankertoolbench-minimax-m3" &&
        o.value !== null,
    );
    expect(cohort).toHaveLength(4);
    expect(
      scoreBenchmarkById.get("bankertoolbench-minimax-m3")?.direction,
    ).toBe("higher");
    const values = cohort.map((o) => o.value!);
    const low = Math.min(...values);
    const cutoff = low + 0.35 * (Math.max(...values) - low);
    expect(cutoff.toFixed(1)).toBe("72.0");
    const eligible = cohort.filter((o) => o.value! >= cutoff);
    expect(eligible.map((o) => o.id).sort()).toEqual([
      "minimax-m3-bankertoolbench-minimax-m3-claude-opus-4-7",
      "minimax-m3-bankertoolbench-minimax-m3-minimax-m3",
    ]);
    const base = 12 * (Math.min(2, eligible.length) + 1);
    const most = base * (1 + 1);
    expect([base, most]).toEqual([36, 72]);
    expect([base * 8, most * 8]).toEqual([288, 576]);
    expect([base * 0.02, most * 0.02].map((usd) => usd.toFixed(2))).toEqual([
      "0.72",
      "1.44",
    ]);
  });

  it("works the Compare essay's distribution from the snapshot", () => {
    // the-compare-chapter.md: the opening cohort in five equal-width bins
    // over its own range (the story's histogram), holding 1, 1, 0, 1, 1.
    const values = scoreObservations
      .filter(
        (o) =>
          o.sourceId === "minimax-m3" &&
          o.benchmarkId === "bankertoolbench-minimax-m3" &&
          o.value !== null,
      )
      .map((o) => o.value!);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const bins = [0, 0, 0, 0, 0];
    for (const value of values)
      bins[Math.min(4, Math.floor(((value - low) / (high - low)) * 5))]++;
    expect(bins).toEqual([1, 1, 0, 1, 1]);
  });

  it("works the Context essay's tint example from the snapshot", () => {
    // the-context-chapter.md: tint places a cell within its own row. In the
    // MiniMax M3 report, Claude Opus 4.7 is the highest BankerToolBench value
    // (strongest tint) and the lowest BrowseComp value (faintest).
    const row = (benchmarkId: string) =>
      scoreObservations.filter(
        (o) =>
          o.sourceId === "minimax-m3" &&
          o.benchmarkId === benchmarkId &&
          o.value !== null,
      );
    const claude = (o: { id: string }) => o.id.endsWith("-claude-opus-4-7");
    const banker = row("bankertoolbench-minimax-m3");
    const browse = row("browsecomp-minimax-m3");
    expect(banker).toHaveLength(4);
    expect(browse).toHaveLength(4);
    const top = Math.max(...banker.map((o) => o.value!));
    const bottom = Math.min(...browse.map((o) => o.value!));
    expect(banker.filter((o) => o.value === top).map(claude)).toEqual([true]);
    expect(browse.filter((o) => o.value === bottom).map(claude)).toEqual([
      true,
    ]);
    for (const benchmarkId of [
      "bankertoolbench-minimax-m3",
      "browsecomp-minimax-m3",
    ])
      expect(scoreBenchmarkById.get(benchmarkId)?.direction).toBe("higher");
    // The report's grid is full: 10 evaluations by 4 configurations.
    const cells = scoreObservations.filter((o) => o.sourceId === "minimax-m3");
    expect(new Set(cells.map((o) => o.benchmarkId)).size).toBe(10);
    expect(new Set(cells.map((o) => o.modelId)).size).toBe(4);
    expect(cells).toHaveLength(40);
  });

  it("counts the pairs inside each report's grid that have no cell", () => {
    // the-absence-chapter.md: within one report, its evaluations times its
    // configurations, less the pairs it has a cell for.
    const bySource = new Map<string, typeof scoreObservations>();
    for (const o of scoreObservations)
      bySource.set(o.sourceId, [...(bySource.get(o.sourceId) ?? []), o]);
    const empty = (cells: typeof scoreObservations) =>
      new Set(cells.map((o) => o.benchmarkId)).size *
        new Set(cells.map((o) => o.modelId)).size -
      new Set(cells.map((o) => `${o.benchmarkId}|${o.modelId}`)).size;
    const total = [...bySource.values()].reduce((n, c) => n + empty(c), 0);
    expect(resolveFigure("fig", "uncaptured")?.text).toBe(
      total.toLocaleString("en"),
    );
    const deepseek = bySource.get("deepseek-v4-1-flash-2026-09-10")!;
    expect(
      resolveFigure("fig", "report.deepseek-v4-1-flash-2026-09-10.uncaptured")
        ?.text,
    ).toBe(String(empty(deepseek)));
    // Its tables set different groups of models against different evaluations.
    const groups = new Set(
      [...new Set(deepseek.map((o) => o.benchmarkId))].map((id) =>
        deepseek
          .filter((o) => o.benchmarkId === id)
          .map((o) => o.modelId)
          .sort()
          .join("|"),
      ),
    );
    expect(groups.size).toBeGreaterThan(1);
    // A full grid, such as MiniMax M3's, has none.
    expect(resolveFigure("fig", "report.minimax-m3.uncaptured")?.text).toBe(
      "0",
    );
  });

  it("keeps the labels the Absence essay describes", () => {
    const missing = scoreObservations.filter((o) => o.value === null);
    // Most nonnumeric cells are dashes, kept as printed (three characters).
    const dashes = missing.filter((o) => /^[-–—]$/.test(o.displayValue));
    expect(dashes.length * 2).toBeGreaterThan(missing.length);
    expect(new Set(dashes.map((o) => o.displayValue)).size).toBe(3);
    // Every "Not numerically labeled" cell says it was not read off a chart.
    const unlabeled = missing.filter(
      (o) => o.displayValue === "Not numerically labeled",
    );
    expect(unlabeled.length).toBeGreaterThan(0);
    for (const o of unlabeled)
      expect(o.conditions).toMatch(
        /not visually estimated|not digitized|no pixel-derived values/,
      );
    for (const label of ["— no tools", "— partial"])
      expect(missing.some((o) => o.displayValue === label)).toBe(true);
  });

  it("quotes each report's own counts", () => {
    expect(resolveFigure("fig", "report.minimax-m3.cells")?.text).toBe(
      String(
        scoreObservations.filter((o) => o.sourceId === "minimax-m3").length,
      ),
    );
    expect(resolveFigure("fig", "report.qwen3-8-max-0902.cells")?.text).toBe(
      "0",
    );
    expect(resolveFigure("fig", "report.nowhere.cells")).toBeUndefined();
    expect(resolveFigure("fig", "report.minimax-m3.score")).toBeUndefined();
    expect(
      resolveFigure("fig", "report.minimax-m3.cells.extra"),
    ).toBeUndefined();
  });

  it("numbers every part link as the part it links to", () => {
    // "[Part 5](journal:the-context-chapter)" must name the post's own part,
    // so renumbering a series cannot leave a cross-reference behind.
    const dir = resolve(__dirname, "../content/journal");
    let links = 0;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
      const text = readFileSync(resolve(dir, file), "utf8");
      for (const [, part, slug] of text.matchAll(
        /\[Part (\d+)\]\(journal:([a-z0-9-]+)\)/g,
      )) {
        links++;
        expect(postBySlug.get(slug)?.series?.part, `${file} → ${slug}`).toBe(
          Number(part),
        );
      }
    }
    expect(links).toBeGreaterThanOrEqual(8);
  });

  it("points each Inside Frontier Pulse part at its chapter", () => {
    const chapterOf = (slug: string) =>
      postBySlug.get(slug)!.related.find((link) => link.view === "continuum")
        ?.hash;
    expect(chapterOf("the-field-chapter")).toBe("#v=4&act=opening");
    expect(chapterOf("the-origins-chapter")).toBe("#v=4&act=origins");
    expect(chapterOf("the-absence-chapter")).toBe("#v=4&act=absence");
    expect(chapterOf("the-context-chapter")).toBe("#v=4&act=context");
    expect(chapterOf("the-compare-chapter")).toBe("#v=4&act=compare");
    expect(chapterOf("the-workflow-chapter")).toBe("#v=4&act=workflow");
    expect(chapterOf("trace-a-number-to-its-source")).toBe("#v=4&act=lineage");
    expect(chapterOf("what-a-scenario-can-tell-you")).toBe("#v=4&act=horizon");
    expect(chapterOf("a-guided-tour-of-frontier-pulse")).toBeUndefined();
  });

  it("opens Pulse studio links on the chapter they name", () => {
    expect(
      destinationForHref("/dashboard?view=continuum#v=4&act=workflow"),
    ).toEqual({
      view: "continuum",
      label: "continuum",
      params: {},
      hash: "#v=4&act=workflow",
    });
    // An unknown chapter, or a hash on another workspace, is dropped.
    expect(
      destinationForHref("/dashboard?view=continuum#v=4&act=nowhere"),
    ).toEqual({ view: "continuum", label: "continuum", params: {} });
    expect(
      destinationForHref("/dashboard?view=models#v=4&act=workflow")?.hash,
    ).toBeUndefined();
  });

  it("lays out the front page with every post exactly once", () => {
    const { lead, briefs, path, pulse, essays, desk } = journalFront();
    const placed = [lead, ...briefs, ...path, ...pulse, ...essays, ...desk];
    expect(placed).toHaveLength(journalPosts.length);
    expect(new Set(placed.map((p) => p.slug)).size).toBe(journalPosts.length);
    expect(lead.kind).toBe("roundup");
    expect(briefs.map((p) => p.kind)).toEqual(["digest", "article"]);
    expect(path.map((p) => p.series?.part)).toEqual([1, 2, 3, 4]);
    // One part per chapter it covers, in the story's own order.
    expect(pulse.map((p) => p.series?.part)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(pulse.map((p) => p.slug)).toEqual([
      "a-guided-tour-of-frontier-pulse",
      "the-field-chapter",
      "the-origins-chapter",
      "the-absence-chapter",
      "the-context-chapter",
      "the-compare-chapter",
      "trace-a-number-to-its-source",
      "the-workflow-chapter",
      "what-a-scenario-can-tell-you",
    ]);
  });

  it("builds a contiguous Start here series and relevant reading suggestions", () => {
    const parts = seriesParts("start-here");
    expect(parts.map((p) => p.slug)).toEqual([
      "start-here",
      "how-to-read-a-benchmark-score",
      "never-average-across-benchmarks",
      "missing-is-a-value",
    ]);
    const related = relatedPosts(parts[1]);
    expect(related).toHaveLength(3);
    expect(related).not.toContain(parts[1]);
    expect(related.every((p) => p.kind !== "digest")).toBe(true);
    expect(related[0].kind === "article" && related[0].series?.id).toBe(
      "start-here",
    );
  });

  it("formats a citation with the post's title, kind and date", () => {
    expect(citation(postBySlug.get("start-here")!, "https://x.test/p")).toBe(
      "UniBench Journal. “Start here: UniBench in five minutes.” Guide, Sep 26, 2026. https://x.test/p",
    );
    expect(
      citation(postBySlug.get(digestSlug("qwen3-8-max-0902"))!, "u"),
    ).toContain("Report digest generated from the acquired snapshot");
  });
});

describe("live figures", () => {
  it("counts exactly what the dashboard counts", () => {
    expect(figureText("fig", "observations")).toBe(
      collectionTotals.cells.toLocaleString("en"),
    );
    expect(figureText("fig", "reports")).toBe(String(collectionTotals.sources));
    expect(figureText("fig", "missing")).toBe(String(collectionTotals.missing));
    expect(figureText("fig", "models")).toBe(String(collectionTotals.models));
    expect(liveFigures.get("releases-scored")!.text).toBe(
      String(
        journalFront().lead.kind === "roundup" &&
          journalFront().lead.releases.filter((r) => r.observations > 0).length,
      ),
    );
    expect(withFigures("{{fig:records}} records, {{fig:nope}}")).toBe(
      "527 records, {{fig:nope}}",
    );
  });

  it("quotes an exact observation as its publisher displayed it", () => {
    const astra = observationFigure(
      "openai-gpt-6-astra-2026-09-03--terminal-bench-4-0--gpt-6-astra",
    )!;
    expect(astra.text).toBe("57.9%");
    expect(astra.label).toBe("GPT-6 Astra on Terminal-Bench 4.0");
    expect(astra.to).toMatchObject({
      view: "models",
      params: {
        observation:
          "openai-gpt-6-astra-2026-09-03--terminal-bench-4-0--gpt-6-astra",
      },
    });
    const dash = observationFigure(
      "openai-gpt-6-astra-2026-09-03--agents-last-exam--claude-fable-5-1",
    )!;
    expect(dash.missing).toBe(true);
    expect(dash.text).toBe("not reported");
    expect(observationFigure("no-such-cell")).toBeUndefined();
  });

  it("quotes official rates in their own currency and counts tiers", () => {
    expect(priceFigure("price.gpt-6-astra.tiers")?.text).toBe("8");
    expect(priceFigure("price.gpt-6-astra.batch-short.input")?.text).toBe(
      "$5.00",
    );
    expect(priceFigure("price.qwen3-8-max-0902.standard.input")?.text).toBe(
      "CN¥12.00",
    );
    expect(
      priceFigure("price.deepseek-v4-1-flash.peak.cachedInput")?.text,
    ).toBe("$0.006");
    // A null rate is never quoted as a number.
    expect(
      priceFigure("price.claude-opus-5.batch.cachedInput"),
    ).toBeUndefined();
    expect(priceFigure("price.muse-spark-1-3.tiers")?.text).toBe("0");
    expect(priceFigure("price.nobody.standard.input")).toBeUndefined();
  });

  it("groups the roundup by release month with undated releases last", () => {
    const roundup = postBySlug.get("frontier-release-roundup")!;
    expect(roundup.kind).toBe("roundup");
    if (roundup.kind !== "roundup") return;
    const sections = roundupSections(roundup);
    expect(sections.at(-1)?.title).toBe("Release date not confirmed");
    expect(sections.flatMap((s) => s.releases)).toHaveLength(
      roundup.releases.length,
    );
    expect(roundup.title).toMatch(/^Frontier releases, \w+–\w+ \d{4}$/);
  });
});

describe("published documents agree with the snapshot", () => {
  const read = (file: string) => readFileSync(resolve(file), "utf8");
  const n = (value: number) => value.toLocaleString("en");

  it("keeps the score-source totals in step with the imported collections", () => {
    const doc = read("docs/SCORE_SOURCES.md");
    const combined = doc
      .split("\n")
      .find((line) => line.startsWith("| Combined, model identities"))!
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean);
    // Identities defined by the score collections themselves, before
    // metadata-only release identities are added.
    const collectionModels = new Set(
      readdirSync(resolve("data/scores"))
        .filter((f) => f.endsWith(".json") && f !== "release-metadata.json")
        .flatMap((f) =>
          (JSON.parse(read(`data/scores/${f}`)).models as { id: string }[]).map(
            (m) => m.id,
          ),
        ),
    );
    expect(combined.slice(1)).toEqual([
      String(collectionTotals.sources),
      String(collectionModels.size),
      String(collectionTotals.evaluations),
      n(collectionTotals.cells),
      n(collectionTotals.numeric),
      n(collectionTotals.missing),
    ]);
    expect(doc).toContain(
      `**${n(collectionTotals.cells)} observations from ${collectionTotals.sources} source reports`,
    );
    expect(doc).toContain(`for **${collectionTotals.models}** in total`);
  });

  it("keeps the visual guide's counts in step with the data", () => {
    const doc = read("docs/KINETIC_DESIGN.md");
    const known = frontierModels.filter((m) => m.releasedAt).length;
    expect(doc).toContain(
      `${n(collectionTotals.cells)} individual score cells; ${collectionTotals.missing} missing cells are hollow`,
    );
    expect(doc).toContain(
      `${known} known model release dates and ${frontierModels.length - known} unknown`,
    );
    expect(doc).toContain(`retain all ${collectionTotals.sources} reports`);
  });
});
