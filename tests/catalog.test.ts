import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  atlas,
  benchmarks,
  byId,
  domainCounts,
  emptyFilters,
  exportCsv,
  exportJson,
  filterBenchmarks,
  primarySourceHref,
  references,
  releaseCoverage,
  safeUrl,
} from "../src/lib/catalog";
import type { Benchmark, Filters } from "../src/lib/catalog";
import {
  capabilityCount,
  comparisonDimensions,
  domains,
  ontologyFacets,
} from "../src/data/ontology";
import { classifyBenchmark } from "../src/data/classify";

const originalHtml = readFileSync(
  new URL("../data/raw/benchmark_atlas.original.html", import.meta.url),
  "utf8",
);
const proof = JSON.parse(
  readFileSync(
    new URL("../data/raw/source-recovery-verification.json", import.meta.url),
    "utf8",
  ),
);
const matching = (partial: Partial<Filters>, saved: string[] = []) =>
  filterBenchmarks(benchmarks, { ...emptyFilters, ...partial }, saved);
const record = (id: string): Benchmark => {
  const found = byId.get(id);
  if (!found) throw new Error(`Missing original benchmark ${id}`);
  return found;
};

function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (char === '"') {
      if (quoted && csv[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && csv[index + 1] === "\n") index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

describe("complete original source integrity", () => {
  it("opens the maintained FRAMES implementation while exporting the captured URL", () => {
    const frames = record("B0322");
    const original =
      "https://ukgovernmentbeis.github.io/inspect_evals/evals/frames/index.html";
    const maintained =
      "https://github.com/sahil350/frames-eval/blob/2fbb1a123431d559180547e325f0765d97ab2a39/src/frames_eval/frames.py";
    expect(primarySourceHref(frames)).toBe(maintained);
    expect(references(frames)).toEqual([
      ["Reference", maintained],
      ["Source evidence", maintained],
    ]);
    expect(JSON.parse(exportJson([frames])).benchmarks[0].canonical_url).toBe(
      original,
    );
    expect(exportCsv([frames])).toContain(original);
  });

  it("matches the embedded original JSON without dropping source fields or caveats", () => {
    const match = originalHtml.match(
      /<script\s+id="atlas-data"\s+type="application\/json">([\s\S]*?)<\/script>/,
    );
    expect(match, "Original embedded data must be present").not.toBeNull();
    expect(atlas).toEqual(JSON.parse(match![1]));
    expect(createHash("sha256").update(originalHtml).digest("hex")).toBe(
      proof.originalHtmlSha256,
    );
  });

  it("contains the complete 527-record identity sequence and all original collections", () => {
    expect(benchmarks).toHaveLength(527);
    expect(new Set(benchmarks.map((b) => b.id))).toEqual(
      new Set(
        Array.from(
          { length: 527 },
          (_, index) => `B${String(index + 1).padStart(4, "0")}`,
        ),
      ),
    );
    expect(atlas.crosswalk).toHaveLength(288);
    expect(atlas.releases).toHaveLength(15);
    expect(atlas.platforms).toHaveLength(27);
    expect(atlas.limitations).toHaveLength(12);
  });

  it("preserves all original rows exactly when adding ontology annotations", () => {
    for (const original of atlas.benchmarks) {
      const annotated = record(original.id);
      for (const [key, value] of Object.entries(original))
        expect(
          annotated[key as keyof Benchmark],
          `${original.id}.${key}`,
        ).toEqual(value);
    }
  });

  it("resolves every report mention while retaining report conditions and qualified matches", () => {
    const releaseNames = new Set(atlas.releases.map((r) => r.name));
    for (const mention of atlas.crosswalk) {
      expect(byId.has(mention.catalog_id), mention.reported_benchmark).toBe(
        true,
      );
      expect(releaseNames.has(mention.release), mention.release).toBe(true);
      expect(safeUrl(mention.source_url)).not.toBeNull();
      expect(mention.link_relation.length).toBeGreaterThan(0);
    }
    expect(
      atlas.crosswalk.some((row) =>
        /protocol not verified/i.test(row.link_relation),
      ),
    ).toBe(true);
    expect(
      atlas.crosswalk.some((row) =>
        /with tools|without tools/i.test(row.reported_benchmark),
      ),
    ).toBe(true);
  });

  it("distinguishes repeated benchmark mentions from distinct reports", () => {
    const hle = record("B0010");
    const mentions = atlas.crosswalk.filter((row) => row.catalog_id === hle.id);
    expect(hle.release_appearances).toBe(11);
    expect(mentions).toHaveLength(11);
    expect(new Set(mentions.map((row) => row.release)).size).toBe(7);
    for (const benchmark of benchmarks)
      expect(benchmark.release_appearances, benchmark.id).toBe(
        atlas.crosswalk.filter((row) => row.catalog_id === benchmark.id).length,
      );
  });

  it("retains 66 report-only records with absent independent benchmark URLs", () => {
    const reports = benchmarks.filter(
      (b) => b.verification_status === "report-only",
    );
    expect(reports).toHaveLength(66);
    expect(reports.every((b) => b.canonical_url === "")).toBe(true);
    expect(reports.every((b) => safeUrl(b.evidence_url))).toBe(true);
    expect(
      new Set(benchmarks.map((b) => b.canonical_url).filter(Boolean)).size,
    ).toBe(446);
    expect(benchmarks.filter((b) => b.canonical_url)).toHaveLength(461);
    expect(
      reports.every(
        (b) => !references(b).some(([label]) => label === "Reference"),
      ),
    ).toBe(true);
  });

  it("keeps model scores absent and preserves the snapshot rather than assigning freshness", () => {
    for (const benchmark of benchmarks) {
      expect(benchmark).not.toHaveProperty("score");
      expect(benchmark).not.toHaveProperty("numericValue");
      expect(benchmark.checked_on).toBe("2026-09-06");
      expect(Number.isInteger(benchmark.release_appearances)).toBe(true);
    }
    expect(atlas.limitations.join(" ")).toMatch(/not.*live|not a live/i);
  });
});

describe("ontology identity and semantic assignments", () => {
  const domainIds = new Set<string>(domains.map((d) => d.id));
  const leafIds = new Set(domains.flatMap((d) => d.children.map((c) => c.id)));
  const facetById = new Map(ontologyFacets.map((facet) => [facet.id, facet]));

  it("has unique domain, capability, and facet identifiers with an explicit comparison contract", () => {
    expect(domainIds.size).toBe(domains.length);
    expect(leafIds.size).toBe(capabilityCount);
    expect(facetById.size).toBe(ontologyFacets.length);
    expect(comparisonDimensions.map((d) => d.id)).toEqual(
      expect.arrayContaining([
        "benchmarkVersion",
        "metricDefinitionId",
        "scorerRevision",
        "inferenceBudget",
        "toolsAndKnowledgePolicy",
        "environmentRevision",
      ]),
    );
    for (const domain of domains)
      for (const leaf of domain.children)
        expect(leaf.id.startsWith(`${domain.id}.`)).toBe(true);
  });

  it("assigns only registered domains, capabilities, and facet values throughout all 527 rows", () => {
    for (const benchmark of benchmarks) {
      const classification = benchmark.classification;
      expect(["inferred", "reviewed", "unresolved"]).toContain(
        classification.confidence,
      );
      expect(classification.rationale.length, benchmark.id).toBeGreaterThan(0);
      expect(new Set(classification.domains).size, benchmark.id).toBe(
        classification.domains.length,
      );
      expect(new Set(classification.leaves).size, benchmark.id).toBe(
        classification.leaves.length,
      );
      if (classification.primaryDomain !== "unresolved") {
        expect(domainIds.has(classification.primaryDomain), benchmark.id).toBe(
          true,
        );
        expect(classification.domains, benchmark.id).toContain(
          classification.primaryDomain,
        );
      } else expect(classification.confidence).toBe("unresolved");
      for (const domain of classification.domains)
        expect(domainIds.has(domain), `${benchmark.id}: ${domain}`).toBe(true);
      for (const leaf of classification.leaves) {
        expect(leafIds.has(leaf), `${benchmark.id}: ${leaf}`).toBe(true);
        expect(classification.domains, `${benchmark.id}: ${leaf}`).toContain(
          leaf.split(".")[0],
        );
      }
      for (const [key, values] of Object.entries(classification.facets)) {
        const facet = facetById.get(key);
        expect(facet, `${benchmark.id}: ${key}`).toBeDefined();
        for (const value of values)
          expect(
            facet!.values.some((item) => item.id === value),
            `${benchmark.id}: ${key}:${value}`,
          ).toBe(true);
        if (!facet!.multiple)
          expect(values.length, `${benchmark.id}: ${key}`).toBeLessThanOrEqual(
            1,
          );
      }
    }
  });

  it.each(["B0045", "B0093", "B0288", "B0289", "B0290"])(
    "recognizes AIME mathematics despite broad inherited source categories: %s",
    (id) => {
      expect(record(id).classification.domains).toContain("mathematics");
    },
  );

  it.each(["B0007", "B0394", "B0398"])(
    "places repository issue-solving in software engineering: %s",
    (id) => {
      expect(record(id).classification.leaves).toContain("coding.repository");
    },
  );

  it.each(["B0125", "B0450", "B0451", "B0452"])(
    "preserves both coding and terminal-agent capability: %s",
    (id) => {
      expect(record(id).classification.domains).toContain("coding");
      expect(record(id).classification.leaves).toContain("agents.terminal");
    },
  );

  it("distinguishes front-end, fullstack, and image-generation DesignArena tracks", () => {
    expect(record("B0169").classification.leaves).toEqual(
      expect.arrayContaining(["coding.frontend", "coding.design"]),
    );
    expect(record("B0177").classification.leaves).toEqual(
      expect.arrayContaining(["coding.frontend", "coding.backend"]),
    );
    expect(record("B0188").classification.domains).not.toContain("coding");
    expect(record("B0192").classification.domains).not.toContain("coding");
  });

  it("classifies deterministically without mutating original records", () => {
    const original = structuredClone(atlas.benchmarks[0]);
    const snapshot = structuredClone(original);
    expect(classifyBenchmark(original)).toEqual(classifyBenchmark(original));
    expect(original).toEqual(snapshot);
  });

  it("keeps unsupported identities and unstated evaluation conditions explicitly unknown", () => {
    const unknown = classifyBenchmark({
      name: "Uncatalogued identity z9",
      kind: "reported evaluation",
      verification_status: "report-only",
    });
    expect(unknown.confidence).toBe("unresolved");
    expect(unknown.primaryDomain).toBe("unresolved");
    expect(unknown.domains).toEqual([]);
    expect(unknown.leaves).toEqual([]);
    expect(unknown.facets.evidence).toEqual(["report-only"]);
    for (const field of [
      "inputModality",
      "outputModality",
      "environment",
      "horizon",
      "evaluation",
      "metric",
      "knowledgeAccess",
    ])
      expect(unknown.facets[field], field).toEqual(["unknown"]);
  });
});

describe("composed discovery and honest coverage counts", () => {
  it("returns all records with empty filters and uses case-insensitive AND search", () => {
    expect(matching({})).toHaveLength(527);
    const result = matching({ query: "  TERMINAL   4.0  " });
    expect(result.map((b) => b.id)).toContain("B0125");
    expect(matching({ query: "terminal impossible-unibench-token" })).toEqual(
      [],
    );
  });

  it("combines category, capability, source, kind, evidence, and saved filters", () => {
    const target = record("B0169");
    const filters: Partial<Filters> = {
      query: "website",
      domain: "coding",
      leaf: "coding.frontend",
      source: target.source,
      kind: target.kind,
      evidence: target.verification_status,
      savedOnly: true,
    };
    expect(matching(filters, [target.id]).map((b) => b.id)).toEqual([
      target.id,
    ]);
    expect(
      matching({ ...filters, source: "a missing source" }, [target.id]),
    ).toEqual([]);
    expect(matching(filters, [])).toEqual([]);
    expect(matching({ ...filters, domain: "safety" }, [target.id])).toEqual([]);
  });

  it("uses crosswalk identity for release filtering and never counts duplicate mentions as extra records", () => {
    const expected = new Set(
      atlas.crosswalk
        .filter((c) => c.release === "GPT-6 Astra")
        .map((c) => c.catalog_id),
    );
    const actual = matching({ release: "GPT-6 Astra" });
    expect(new Set(actual.map((b) => b.id))).toEqual(expected);
    expect(actual).toHaveLength(expected.size);
    expect(
      matching({ release: "GPT-6 Astra", savedOnly: true }, ["B0139"]).map(
        (b) => b.id,
      ),
    ).toEqual(["B0139"]);
    expect(matching({ release: "no such release" })).toEqual([]);
  });

  it("filters orthogonal facets independently from primary domains", () => {
    const target = benchmarks.find((b) =>
      Object.entries(b.classification.facets).some(([, values]) =>
        values.some((value) => value !== "unknown"),
      ),
    )!;
    const [key, values] = Object.entries(target.classification.facets).find(
      ([, values]) => values.some((value) => value !== "unknown"),
    )!;
    const value = values.find((value) => value !== "unknown")!;
    expect(
      matching({ facet: `${key}:${value}`, savedOnly: true }, [target.id]).map(
        (b) => b.id,
      ),
    ).toEqual([target.id]);
    expect(matching({ facet: `${key}:does-not-exist` })).toEqual([]);
  });

  it("partitions primary-domain counts and makes multi-domain overlap explicit", () => {
    const primary = domainCounts(benchmarks, true);
    const unresolved = benchmarks.filter(
      (b) => b.classification.primaryDomain === "unresolved",
    ).length;
    expect(
      primary.reduce((sum, item) => sum + item.count, 0) + unresolved,
    ).toBe(527);
    const codingAgents = benchmarks.filter(
      (b) =>
        b.classification.domains.includes("coding") &&
        b.classification.domains.includes("agents"),
    );
    expect(codingAgents.length).toBeGreaterThan(0);
    expect(
      domainCounts(codingAgents).find((d) => d.id === "coding")?.count,
    ).toBe(codingAgents.length);
    expect(
      domainCounts(codingAgents).find((d) => d.id === "agents")?.count,
    ).toBe(codingAgents.length);
  });

  it("calculates release coverage within the supplied record cohort and retains zero as a count", () => {
    const target = record("B0139");
    const domain = target.classification.domains[0];
    expect(releaseCoverage([target], "GPT-6 Astra", domain)).toBe(1);
    expect(releaseCoverage([], "GPT-6 Astra", domain)).toBe(0);
    expect(releaseCoverage([target], "no such release", domain)).toBe(0);
  });

  it("preserves the chart cohort when drill-down replaces its earlier domain and release filters", () => {
    const originalFilters = {
      ...emptyFilters,
      domain: "knowledge",
      release: "GPT-6 Astra",
    };
    const cohort = filterBenchmarks(benchmarks, originalFilters);
    const target = atlas.releases
      .filter((report) => report.name !== originalFilters.release)
      .flatMap((report) =>
        domains
          .filter((domain) => domain.id !== originalFilters.domain)
          .map((domain) => ({
            release: report.name,
            domain: domain.id,
            withinCohort: releaseCoverage(cohort, report.name, domain.id),
            withinCatalog: releaseCoverage(benchmarks, report.name, domain.id),
          })),
      )
      .find(
        (candidate) =>
          candidate.withinCohort > 0 &&
          candidate.withinCatalog > candidate.withinCohort,
      );
    expect(
      target,
      "Fixture must exercise a smaller nonempty chart cohort",
    ).toBeDefined();
    const targetRelease = target!.release;
    const targetDomain = target!.domain;
    const scoped = filterBenchmarks(benchmarks, {
      ...originalFilters,
      domain: targetDomain,
      release: targetRelease,
      cohort: cohort.map((b) => b.id).join(",") || "none",
    });
    const displayedCount = releaseCoverage(cohort, targetRelease, targetDomain);
    expect(cohort.length).toBeGreaterThan(0);
    expect(displayedCount).toBeGreaterThan(0);
    expect(scoped).toHaveLength(displayedCount);
    expect(
      scoped.every((b) => cohort.some((original) => original.id === b.id)),
    ).toBe(true);
    expect(
      matching({ domain: targetDomain, release: targetRelease }).length,
    ).toBeGreaterThan(scoped.length);
  });

  it("retains an empty chart cohort as empty rather than treating it as no filter", () => {
    expect(matching({ cohort: "none" })).toEqual([]);
    expect(
      matching({ cohort: "none", domain: "coding", release: "GPT-6 Astra" }),
    ).toEqual([]);
    expect(matching({ cohort: "" })).toHaveLength(527);
  });

  it("intersects scoped IDs with every active filter and tolerates duplicate or unknown ID tokens", () => {
    const scope = " B0001 , B0010, B0001,does-not-exist ";
    expect(matching({ cohort: scope }).map((b) => b.id)).toEqual([
      "B0001",
      "B0010",
    ]);
    expect(
      matching({ cohort: scope, query: "DrugDiscoveryBench" }).map((b) => b.id),
    ).toEqual(["B0001"]);
    expect(
      matching({ cohort: scope, savedOnly: true }, ["B0010"]).map((b) => b.id),
    ).toEqual(["B0010"]);
    expect(matching({ cohort: scope, evidence: "report-only" })).toEqual([]);
    expect(matching({ cohort: "unknown,," })).toEqual([]);
  });
});

describe("safe links and faithful exports", () => {
  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "blob:https://example.com/a",
    "//example.com",
    "",
    "not a URL",
  ])("rejects non-HTTP(S) link %s", (input) => {
    expect(safeUrl(input)).toBeNull();
  });

  it("allows and normalizes public HTTP(S) references", () => {
    expect(safeUrl("https://example.com/source?q=1#section")).toBe(
      "https://example.com/source?q=1#section",
    );
    expect(safeUrl("http://example.com")).toBe("http://example.com/");
    for (const b of benchmarks)
      for (const [, url] of references(b)) expect(safeUrl(url)).not.toBeNull();
  });

  it("exports only selected records and their report mentions with explicit limitations", () => {
    const selected = [record("B0139"), record("B0169")];
    const output = JSON.parse(exportJson(selected));
    expect(output.count).toBe(2);
    expect(output.snapshot).toBe("2026-09-06");
    expect(output.benchmarks).toEqual(selected);
    expect(output.scoreNotice).toMatch(/no numeric model scores/i);
    expect(output.classificationNotice).toMatch(/inferred/i);
    expect(output.crosswalk.length).toBeGreaterThan(0);
    expect(
      output.crosswalk.every((item: { catalog_id: string }) =>
        selected.some((b) => b.id === item.catalog_id),
      ),
    ).toBe(true);
    expect(JSON.parse(exportJson([])).crosswalk).toEqual([]);
  });

  it("round-trips CSV quotes, commas, Unicode, embedded newlines, and empty references", () => {
    const target = {
      ...record("B0493"),
      name: 'Unicode τ, "quoted"\nsecond line',
    };
    const [header, row] = parseCsv(exportCsv([target]));
    expect(row).toHaveLength(header.length);
    expect(row[header.indexOf("name")]).toBe(target.name);
    expect(row[header.indexOf("canonical_url")]).toBe("");
    expect(parseCsv(exportCsv([]))).toHaveLength(1);
  });

  it.each([
    "=SUM(1,2)",
    "+SUM(1,2)",
    "-1+2",
    "@SUM(1,2)",
    "\t=1+1",
    "\r=1+1",
    "\n=1+1",
    "  =1+1",
    "\t+SUM(1,2)",
  ])(
    "neutralizes spreadsheet formula prefixes without losing text: %j",
    (name) => {
      const [header, row] = parseCsv(exportCsv([{ ...record("B0001"), name }]));
      const cell = row[header.indexOf("name")];
      expect(cell.startsWith("'")).toBe(true);
      expect(cell.slice(1)).toBe(name);
    },
  );
});
