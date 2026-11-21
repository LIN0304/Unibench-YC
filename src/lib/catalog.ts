import raw from "../../data/raw/atlas.json";
import sourceOverrides from "../../data/live/source-overrides.json";
import { classifyBenchmark } from "../data/classify";
import { domains } from "../data/ontology";

export interface RawBenchmark {
  id: string;
  name: string;
  family: string;
  version_or_track: string;
  category: string;
  kind: string;
  canonical_url: string;
  code_url: string;
  dataset_url: string;
  paper_url: string;
  discovery_platform: string;
  verification_status: string;
  availability: string;
  notes: string;
  evidence_url: string;
  checked_on: string;
  release_appearances: number;
  release_names: string;
}
export interface Crosswalk {
  release: string;
  section: string;
  reported_benchmark: string;
  catalog_id: string;
  linked_name: string;
  link_relation: string;
  source_url: string;
  conditions_or_notes: string;
}
export interface Release {
  name: string;
  date: string;
  url: string;
  record_type: string;
  coverage_scope: string;
  limitations: string;
}
export interface Platform {
  name: string;
  url: string;
  scope: string;
  notes: string;
  checked_on: string;
}
export interface Classification {
  primaryDomain: string;
  domains: string[];
  leaves: string[];
  facets: Record<string, string[]>;
  rationale: string[];
  confidence: "inferred" | "reviewed" | "unresolved";
}
export type Benchmark = RawBenchmark & {
  classification: Classification;
  source: string;
};
export const atlas = raw as unknown as {
  benchmarks: RawBenchmark[];
  crosswalk: Crosswalk[];
  releases: Release[];
  platforms: Platform[];
  limitations: string[];
  stats: Record<string, unknown>;
};
export const benchmarks: Benchmark[] = atlas.benchmarks.map((b) => ({
  ...b,
  source: b.discovery_platform || "Author / primary source",
  classification: classifyBenchmark(b),
}));
export const byId = new Map(benchmarks.map((b) => [b.id, b]));
export const sourceNames = [...new Set(benchmarks.map((b) => b.source))].sort();
export const recordKinds = [...new Set(benchmarks.map((b) => b.kind))].sort();
export const evidenceNames = [
  ...new Set(benchmarks.map((b) => b.verification_status)),
].sort();
export const evidenceLabels: Record<string, string> = {
  "page-retrieved": "Page retrieved",
  "search-indexed-primary": "Search indexed",
  "source-linked": "Source linked",
  "report-only": "Report only",
};
export const domainFor = (id: string) => domains.find((d) => d.id === id);
export const leafLabel = (id: string) =>
  domains.flatMap((d) => d.children).find((c) => c.id === id)?.label || id;
export const safeUrl = (url: string) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};
const reviewedSources = new Map(
  Object.entries(sourceOverrides.overrides).flatMap(([original, review]) =>
    "url" in review ? [[original, review.url] as const] : [],
  ),
);
const sourceHref = (url: string) => safeUrl(reviewedSources.get(url) ?? url);
export const primarySourceHref = (b: RawBenchmark) =>
  sourceHref(b.canonical_url) || sourceHref(b.evidence_url);
export const references = (b: RawBenchmark) =>
  (
    [
      ["Reference", b.canonical_url],
      ["Code", b.code_url],
      ["Dataset", b.dataset_url],
      ["Paper", b.paper_url],
      ["Source evidence", b.evidence_url],
    ] as const
  ).flatMap(([label, url]) => {
    const href = sourceHref(url);
    return href ? [[label, href] as const] : [];
  });

export interface Filters {
  query: string;
  domain: string;
  leaf: string;
  source: string;
  kind: string;
  evidence: string;
  release: string;
  facet: string;
  cohort: string;
  savedOnly: boolean;
}
export const emptyFilters: Filters = {
  query: "",
  domain: "",
  leaf: "",
  source: "",
  kind: "",
  evidence: "",
  release: "",
  facet: "",
  cohort: "",
  savedOnly: false,
};
export function filterBenchmarks(
  items: Benchmark[],
  filters: Filters,
  saved: string[] = [],
) {
  const words = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const releaseIds = filters.release
    ? new Set(
        atlas.crosswalk
          .filter((c) => c.release === filters.release)
          .map((c) => c.catalog_id),
      )
    : null;
  // A nonempty scope with no matching IDs (including "none") is an empty cohort.
  const cohortIds = filters.cohort
    ? new Set(
        filters.cohort
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean),
      )
    : null;
  return items.filter((b) => {
    const text = [
      b.name,
      b.family,
      b.category,
      b.notes,
      b.source,
      b.kind,
      b.id,
      b.release_names,
      ...b.classification.leaves.map(leafLabel),
      ...b.classification.domains.map((d) => domainFor(d)?.label || d),
    ]
      .join(" ")
      .toLowerCase();
    return (
      words.every((w) => text.includes(w)) &&
      (!filters.domain ||
        b.classification.domains.includes(filters.domain) ||
        b.classification.primaryDomain === filters.domain) &&
      (!filters.leaf || b.classification.leaves.includes(filters.leaf)) &&
      (!filters.source || b.source === filters.source) &&
      (!filters.kind || b.kind === filters.kind) &&
      (!filters.evidence || b.verification_status === filters.evidence) &&
      (!releaseIds || releaseIds.has(b.id)) &&
      (!cohortIds || cohortIds.has(b.id)) &&
      (!filters.savedOnly || saved.includes(b.id)) &&
      (!filters.facet ||
        Object.entries(b.classification.facets).some(([k, v]) =>
          v.some((x) => `${k}:${x}` === filters.facet),
        ))
    );
  });
}
export const domainCounts = (items: Benchmark[], primaryOnly = false) =>
  domains.map((d) => ({
    ...d,
    count: items.filter((b) =>
      primaryOnly
        ? b.classification.primaryDomain === d.id
        : b.classification.domains.includes(d.id),
    ).length,
  }));
export function releaseCoverage(
  items: Benchmark[],
  release: string,
  domain: string,
) {
  const ids = new Set(
    atlas.crosswalk
      .filter((c) => c.release === release)
      .map((c) => c.catalog_id),
  );
  return items.filter(
    (b) =>
      ids.has(b.id) &&
      (b.classification.domains.includes(domain) ||
        b.classification.primaryDomain === domain),
  ).length;
}
export function exportCsv(items: Benchmark[]) {
  const cell = (x: unknown) => {
    const value = String(x ?? "");
    return `"${(/^[\s\u0000-\u001f]*[=+@-]/.test(value) ? "'" + value : value).replace(/"/g, '""')}"`;
  };
  const keys = [
    "id",
    "name",
    "family",
    "version_or_track",
    "kind",
    "source",
    "primary_domain",
    "capabilities",
    "evidence",
    "canonical_url",
    "source_url",
    "checked_on",
    "classification_status",
  ];
  return [
    keys,
    ...items.map((b) => [
      b.id,
      b.name,
      b.family,
      b.version_or_track,
      b.kind,
      b.source,
      b.classification.primaryDomain,
      b.classification.leaves.join(" | "),
      b.verification_status,
      b.canonical_url,
      b.evidence_url,
      b.checked_on,
      b.classification.confidence,
    ]),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
export function downloadFile(
  name: string,
  content: string,
  type = "application/json",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const exportJson = (items: Benchmark[]) =>
  JSON.stringify(
    {
      schemaVersion: "unibench-ontology/1",
      snapshot: "2026-09-06",
      exportedAt: new Date().toISOString(),
      count: items.length,
      classificationNotice:
        "Ontology assignments are inferred navigation metadata; original source fields are preserved.",
      scoreNotice:
        "No numeric model scores were present in the source catalog.",
      benchmarks: items,
      crosswalk: atlas.crosswalk.filter((c) =>
        items.some((b) => b.id === c.catalog_id),
      ),
    },
    null,
    2,
  );
