/*
 * The benchmark family graph (SPEC §4.1–4.2): every catalog record under a
 * family, every family under a capability domain, each family's versions in
 * their curated order.
 *
 * Loaded only by the Benchmark graph view and, through dynamic `import()`,
 * by the command palette. Everything else (the catalog inspector, Benchmark
 * intelligence) asks `recordFamily.ts`, so `families.json` and this
 * derivation never land in the initial bundle. The derivation runs on the
 * first call, never at module load, and is memoised.
 *
 * Truth rules kept here:
 *  - counts only: records, cohorts (report × evaluation), observations,
 *    reports and models roll up as counts, never as a pooled score;
 *  - a score row with no catalog link attaches to its family as "unlinked",
 *    never to a version; a row with no family is "Not in any family";
 *  - `precedes` links versions only in a curated order (or when every
 *    version has a confirmed date), and never crosses families;
 *  - a version known only from history is drawn only when a sourced check
 *    confirmed it exists (FrontierMath v3/v4 stay out until one does, D-17).
 */
import familiesData from "../../data/benchmarks/families.json";
import { domains, type DomainId } from "../data/ontology";
import { atlas, benchmarks as catalogBenchmarks } from "./catalog";
import { benchmarkReviewDataset } from "./benchmarkReviews";
import { cellState } from "./cohort";
import {
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
  type ScoreBenchmark,
  type ScoreObservation,
  type ScoreSource,
} from "./modelScores";

/* ---- the families.json shape ---------------------------------------------- */

export type DateCheck = "confirmed" | "unverified" | "rejected" | "undated";
export interface Released {
  date: string | null;
  precision: "day" | "month" | "quarter" | "year" | null;
  dateKind: "release" | "announcement" | "paper" | "leaderboard-launch" | "other";
  check: DateCheck;
  dateBasis?: "source" | "verifier-found";
  sourceUrl: string | null;
  evidence?: string | null;
  verification?: { status: string | null; url?: string | null } | null;
  alternatives?: { date: string; sourceUrl: string | null; check?: string }[];
}
export interface FamilyVersionData {
  id: string;
  label: string;
  aliases?: string[];
  records: string[];
  kind?: "version" | "edition" | "rename";
  formerly?: string | null;
  sourcedOnly?: boolean;
  existence?: { check: string; sourceUrl: string | null; batch?: string };
  released?: Released | null;
  reviewIds?: string[];
}
export interface FamilyTrackData {
  id: string;
  label: string;
  aliases?: string[];
  records: string[];
  version?: string | null;
  relation?: string;
  released?: Released | null;
  note?: string;
}
export interface FamilyImplementationData {
  label: string;
  records: string[];
  version?: string | null;
  track?: string | null;
  released?: Released | null;
}
export type FamilyKind =
  | "benchmark-family"
  | "platform-suite"
  | "report-group"
  | "implementation-only"
  | "history-only";
export interface FamilyData {
  id: string;
  label: string;
  domain?: string | null;
  kind?: FamilyKind;
  homepage?: string | null;
  maintainer?: string | null;
  hubRecord?: string | null;
  members?: string[];
  versionOrder?: string[] | null;
  versions?: FamilyVersionData[];
  tracks?: FamilyTrackData[];
  implementations?: FamilyImplementationData[];
  seedIds?: string[];
  related?: { family: string; type: string; rationale: string }[];
  unresolved?: string[];
  released?: Released | null;
  provenance?: { structure?: string; orderBasis?: string };
}
export interface FamiliesDocument {
  schemaVersion: 1;
  builtAt: string | null;
  historyImportedAt?: string | null;
  families: FamilyData[];
  aliases: Record<string, string>;
  scoreOnlyFamilies?: Record<string, string>;
  records?: Record<string, { family: string; rationale: string }>;
  unresolved?: string[];
}

/* ---- the family name rule (benchmarks-data §5) ----------------------------- */
// Mirrors derive() in scripts/build-benchmark-families.py; a test runs both
// over every catalog name. The alias table is data (families.json).

const IMPL_SUFFIX = /\s*(?:—\s*(Inspect|Vals|AA|Perplexity search_evals|author)|-(AA))$/;
const REPORT_PREFIX = /^OpenAI Astra\s*—\s*/;
const INTERNAL = /\s*\((?:Internal)\)\s*$|\s+internal port$|^Internal\b/i;
const TRACK_HUBS = new Set([
  "swe-atlas", "prbench", "audiomultichallenge", "arena-image-edit", "arena-text",
  "arena-vision", "arena-agent", "designarena", "humanity-s-last-exam", "swe-bench-pro",
  "swe-bench", "monitorbench", "vals-rsi", "frontiermath", "aa-text-to-speech",
  "aa-speech-to-text", "hle", "kernelbench", "patcheval", "narcbench",
]);
const PREFIX_FAMILIES: [RegExp, string][] = [
  [/^Arena (?!Image Edit)/, "lmarena"],
  [/^Arena Image Edit/, "lmarena"],
  [/^AA (Text|Image|Speech)/, "aa-media-arenas"],
  [/^Inspect India /, "inspect-india"],
  [/^GDM (Dangerous|Self|Stealth)/, "gdm-dangerous-capabilities"],
  [/^CyberSecEval /, "cyberseceval"],
  [/^LAB-Bench/, "lab-bench"],
  [/^LongMemEval/, "longmemeval"],
  [/^Public Benefits Bench/, "public-benefits-bench"],
  [/^AIME/, "aime"],
  [/^DesignArena/, "designarena"],
];
const VERSION_RES: [RegExp, string][] = [
  [/^(?<base>ARC-AGI)-(?<v>\d)$/, "version-of"],
  [/^(?<base>FrontierMath) (?<v>Tier \d v\d)$/, "version-of"],
  [/^(?<base>.+?)[ -](?<v>(?:19|20)\d\d)$/, "edition-of"],
  [/^(?<base>.+?)-(?<v>V\d+)$/, "version-of"],
  [/^(?<base>.+?)\s+(?<v>v?\d+(?:\.\d+)+)$/, "version-of"],
  [/^(?<base>.+?)\s+(?<v>v\d+)$/, "version-of"],
  [/^(?<base>.+?)\s+(?<v>\d{1,2})$/, "version-of"],
  [/^(?<base>Intelligence Index) (?<v>v[\d.]+)$/, "version-of"],
];
const VERSION_GUARD = /^(MATH|SycoBench|OR-Bench Hard|Safe Completions for Users Under)/;

const norm = (text: string) =>
  text.normalize("NFKC").replace(/’/g, "'").replace(/–/g, "-").trim();

/** The slug the rule and the alias table key on. */
export function familySlug(text: string): string {
  return norm(text)
    .toLowerCase()
    .replace(/τ/g, "tau")
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/\^/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The family key the name rule gives a benchmark name (step 1–8). */
export function familyKeyOf(name: string, aliases: Record<string, string>): string {
  let n = norm(name);
  n = n.replace(REPORT_PREFIX, "");
  const impl = IMPL_SUFFIX.exec(n);
  if (impl) n = n.slice(0, impl.index).trim();
  if (INTERNAL.test(n)) n = n.replace(/\s*\(Internal\)\s*$/i, "").trim();
  if (n.includes(" — ")) {
    const [left] = n.split(" — ");
    if (TRACK_HUBS.has(familySlug(left)) || familySlug(left) in aliases) n = left.trim();
  }
  let base = n;
  for (const [pattern] of VERSION_RES) {
    const found = pattern.exec(base);
    if (found && !VERSION_GUARD.test(base)) {
      base = (found.groups?.base ?? base).trim();
      break;
    }
  }
  const key = familySlug(base);
  if (key in aliases) return aliases[key];
  for (const [pattern, family] of PREFIX_FAMILIES) if (pattern.test(norm(name))) return family;
  return key;
}

/** A score row's name without its protocol text (" · instruct", "(Pass@1)", "w/ tools" …). */
export function stripProtocol(name: string): string {
  let n = norm(name);
  n = n.replace(/\s*·.*$/, "");
  n = n.replace(
    /\s*\((?:Pass@\d|EM|F1|Score|Rating|LLM-Judge|Elo-score|f1-score|Resolved|Almost@1|Almost Solved|score|pass@5|ALE-CLI|v[\d.]+)\)/gi,
    "",
  );
  n = n.replace(/\s+(w\/|with|without|no)\s+(tools?|python|context management).*$/i, "");
  n = n.replace(
    /\s+(Pass@\d+.*|all pass rate|average cost per rollout|attack success rate.*|best harness|partial.*|strict|binary.*|Main.*|Extended.*|public v\d|public|all|original|Reasoning.*|RQ.*|text only|Standard 10|adversarial|benign|ForceAnswer|Human (Difficult|Solvable)|no search.*|with search.*|Brier.*|final submission|agentic|static|rubrics|Search|Hard|1M|Gold v1|v13|8-needle.*|\(lower is better\).*|\(no tools\)|\(with tools\)|\(w\/ tools\)|\(python tool\)|\(with tools;.*\)|\(length-adjusted\)|\(v[\d.]+.*\)|\(1 - OMR-NED\)|2h|6h|\(June-Aug 2026\))$/i,
    "",
  );
  n = n.replace(/\s*\((?:Internal)\)/g, "");
  return n.trim();
}

/* ---- the graph ------------------------------------------------------------ */

export type NodeKind = "domain" | "family" | "version" | "record";
export type EdgeType =
  | "broader"
  | "version-of"
  | "track-of"
  | "subset-of"
  | "implements"
  | "related"
  | "derived-from"
  | "precedes";
export type EdgeMethod = "source-explicit" | "curator" | "rule" | "unresolved";

export interface Counts {
  records: number;
  cohorts: number;
  observations: number;
  numeric: number;
  nonNumeric: number;
  reports: number;
  models: number;
}
export interface NodeDates {
  firstReported: string | null;
  lastReported: string | null;
  reviewedAt: string[];
  released: Released | null;
}
export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  domain: string;
  familyId: string | null;
  counts: Counts;
  dates: NodeDates;
  /** Record nodes: the catalog kind and the port platform, if any. */
  recordKind?: string;
  impl?: string | null;
  /** Version nodes. */
  versionKind?: "version" | "edition" | "rename";
  sourcedOnly?: boolean;
  formerly?: string | null;
}
export interface GraphEdge {
  source: string;
  target: string;
  type: EdgeType;
  method: EdgeMethod;
  rationale: string;
  label?: string;
}

export interface VersionView {
  id: string;
  nodeId: string;
  label: string;
  kind: "version" | "edition" | "rename";
  records: string[];
  implementations: FamilyImplementationData[];
  tracks: FamilyTrackData[];
  formerly: string | null;
  sourcedOnly: boolean;
  released: Released | null;
  reviewIds: string[];
  counts: Counts;
}
export interface FamilyView {
  id: string;
  nodeId: string;
  label: string;
  domain: string;
  kind: FamilyKind;
  homepage: string | null;
  maintainer: string | null;
  hubRecord: string | null;
  members: string[];
  /** Every catalog record of the family, in id order. */
  records: string[];
  versions: VersionView[];
  /** True when the versions' order is curated (or every one is confirmed-dated). */
  ordered: boolean;
  orderBasis: string | null;
  tracks: FamilyTrackData[];
  implementations: FamilyImplementationData[];
  related: { family: string; type: string; rationale: string }[];
  unresolved: string[];
  seedIds: string[];
  released: Released | null;
  /** Score rows with no catalog link, attached by name: cells, not a version. */
  unlinked: { scoreRows: number; observations: number };
  counts: Counts;
  dates: NodeDates;
  method: "curator" | "rule";
}
export interface DomainView {
  id: string;
  nodeId: string;
  label: string;
  color: string;
  families: string[];
  counts: Counts;
}
export interface LineageGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  families: FamilyView[];
  domains: DomainView[];
  /** recordId -> familyId */
  recordFamily: Map<string, string>;
  /** How each score row reached the graph, counted in observations. */
  scoreAttachment: {
    linked: number;
    nameMatched: number;
    scoreOnly: number;
    unmatched: number;
    rows: { linked: number; nameMatched: number; scoreOnly: number; unmatched: number };
  };
  /** "Not in any family": score rows the rule cannot place. */
  notInAnyFamily: { scoreRows: number; observations: number; names: string[] };
  /** Families known only from score rows (LongBench, GraphWalks): never nodes. */
  scoreOnly: { id: string; label: string; scoreRows: number; observations: number }[];
  builtAt: string | null;
  checkedThrough: string | null;
}

export interface GraphInputs {
  families: FamiliesDocument;
  records: { id: string; name: string; kind: string; primaryDomain: string }[];
  scoreBenchmarks: ScoreBenchmark[];
  scoreObservations: ScoreObservation[];
  scoreSources: ScoreSource[];
  /** Report name -> date, for crosswalk mentions with no score cells. */
  crosswalk: { catalogId: string; release: string }[];
  reportDates: Record<string, string | null>;
  reviews: { id: string; reviewedAt: string }[];
  reviewMappings: { benchmarkId: string; reviewId: string; appliesToRecord: boolean }[];
}

const DOMAIN_IDS = new Set<string>(domains.map((d) => d.id));
const UNRESOLVED = "unresolved";

class Tally {
  records = new Set<string>();
  cohorts = new Set<string>();
  reports = new Set<string>();
  models = new Set<string>();
  observations = 0;
  numeric = 0;
  dates: string[] = [];
  reviews = new Set<string>();
  add(other: Tally) {
    other.records.forEach((x) => this.records.add(x));
    other.cohorts.forEach((x) => this.cohorts.add(x));
    other.reports.forEach((x) => this.reports.add(x));
    other.models.forEach((x) => this.models.add(x));
    other.reviews.forEach((x) => this.reviews.add(x));
    this.observations += other.observations;
    this.numeric += other.numeric;
    this.dates.push(...other.dates);
    return this;
  }
  counts(): Counts {
    return {
      records: this.records.size,
      cohorts: this.cohorts.size,
      observations: this.observations,
      numeric: this.numeric,
      nonNumeric: this.observations - this.numeric,
      reports: this.reports.size,
      models: this.models.size,
    };
  }
  nodeDates(released: Released | null): NodeDates {
    const sorted = [...this.dates].sort();
    return {
      firstReported: sorted[0] ?? null,
      lastReported: sorted[sorted.length - 1] ?? null,
      reviewedAt: [...this.reviews].sort(),
      released,
    };
  }
}

const versionNodeId = (familyId: string, versionId: string) => `version:${familyId}@${versionId}`;
const familyNodeId = (familyId: string) => `family:${familyId}`;
const domainNodeId = (domainId: string) => `domain:${domainId}`;

/** Whether a sourced-only version may be drawn: only with a confirmed existence check. */
function drawable(version: FamilyVersionData) {
  if (!version.sourcedOnly) return true;
  return version.existence?.check === "confirmed" && !!version.existence.sourceUrl;
}

/** The pure derivation; `lineageGraph()` runs it once on the committed data. */
export function deriveGraph(inputs: GraphInputs): LineageGraph {
  const doc = inputs.families;
  const aliases = doc.aliases ?? {};
  const overrides = doc.records ?? {};
  const scoreOnlyLabels = doc.scoreOnlyFamilies ?? {};
  const recordById = new Map(inputs.records.map((r) => [r.id, r]));

  // 1. Each record's family: override, then curator membership, then the rule.
  const home = new Map<string, { family: string; method: "curator" | "rule" }>();
  const curated = new Map<string, FamilyData>();
  for (const family of doc.families) {
    curated.set(family.id, family);
    const listed = [
      ...(family.members ?? []),
      ...(family.hubRecord ? [family.hubRecord] : []),
      ...(family.versions ?? []).flatMap((v) => v.records),
      ...(family.tracks ?? []).flatMap((t) => t.records),
      ...(family.implementations ?? []).flatMap((i) => i.records),
    ];
    for (const id of listed) if (!home.has(id)) home.set(id, { family: family.id, method: "curator" });
  }
  for (const [id, override] of Object.entries(overrides))
    home.set(id, { family: override.family, method: "curator" });
  const ruleFamilies = new Map<string, string[]>();
  for (const record of inputs.records) {
    if (home.has(record.id)) continue;
    const family = familyKeyOf(record.name, aliases);
    home.set(record.id, { family, method: "rule" });
    ruleFamilies.set(family, [...(ruleFamilies.get(family) ?? []), record.id]);
  }

  // 2. Record tallies from the score cells, crosswalk mentions and reviews.
  const sourceById = new Map(inputs.scoreSources.map((s) => [s.id, s]));
  const recordTally = new Map<string, Tally>();
  const tallyOf = (id: string) => {
    let tally = recordTally.get(id);
    if (!tally) {
      tally = new Tally();
      tally.records.add(id);
      recordTally.set(id, tally);
    }
    return tally;
  };
  const familyUnlinked = new Map<string, Tally & { rows: number }>();
  const observationsByRow = new Map<string, ScoreObservation[]>();
  for (const o of inputs.scoreObservations)
    observationsByRow.set(o.benchmarkId, [...(observationsByRow.get(o.benchmarkId) ?? []), o]);
  const add = (tally: Tally, row: ScoreBenchmark, o: ScoreObservation) => {
    tally.observations += 1;
    if (cellState(o) === "numeric") tally.numeric += 1;
    tally.cohorts.add(`${o.sourceId}|${row.id}`);
    tally.reports.add(o.sourceId);
    tally.models.add(o.modelId);
    const date = o.date ?? sourceById.get(o.sourceId)?.publishedAt ?? null;
    if (date) tally.dates.push(date);
  };
  const attachment = { linked: 0, nameMatched: 0, scoreOnly: 0, unmatched: 0 };
  const attachedRows = { linked: 0, nameMatched: 0, scoreOnly: 0, unmatched: 0 };
  const scoreOnly = new Map<string, { rows: number; observations: number }>();
  const unmatchedNames: string[] = [];
  let unmatchedRows = 0;
  const familyIds = new Set([...curated.keys(), ...ruleFamilies.keys()]);
  for (const row of inputs.scoreBenchmarks) {
    const cells = observationsByRow.get(row.id) ?? [];
    const linked = row.catalogIds.filter((id) => recordById.has(id));
    if (linked.length) {
      for (const id of linked) for (const o of cells) add(tallyOf(id), row, o);
      attachment.linked += cells.length;
      attachedRows.linked += 1;
      continue;
    }
    const family = familyKeyOf(stripProtocol(row.name), aliases);
    if (familyIds.has(family)) {
      let tally = familyUnlinked.get(family);
      if (!tally) {
        tally = Object.assign(new Tally(), { rows: 0 });
        familyUnlinked.set(family, tally);
      }
      tally.rows += 1;
      for (const o of cells) add(tally, row, o);
      attachment.nameMatched += cells.length;
      attachedRows.nameMatched += 1;
    } else if (family in scoreOnlyLabels) {
      const entry = scoreOnly.get(family) ?? { rows: 0, observations: 0 };
      entry.rows += 1;
      entry.observations += cells.length;
      scoreOnly.set(family, entry);
      attachment.scoreOnly += cells.length;
      attachedRows.scoreOnly += 1;
    } else {
      unmatchedRows += 1;
      unmatchedNames.push(row.name);
      attachment.unmatched += cells.length;
      attachedRows.unmatched += 1;
    }
  }
  for (const mention of inputs.crosswalk) {
    const date = inputs.reportDates[mention.release];
    if (date && recordById.has(mention.catalogId)) {
      const tally = tallyOf(mention.catalogId);
      tally.dates.push(date);
    }
  }
  const reviewDate = new Map(inputs.reviews.map((r) => [r.id, r.reviewedAt]));
  for (const mapping of inputs.reviewMappings) {
    const date = reviewDate.get(mapping.reviewId);
    if (mapping.appliesToRecord && date && recordById.has(mapping.benchmarkId))
      tallyOf(mapping.benchmarkId).reviews.add(date);
  }
  for (const record of inputs.records) tallyOf(record.id);

  // 3. Families, versions, order.
  const allFamilies: FamilyData[] = [
    ...doc.families,
    ...[...ruleFamilies.entries()]
      .filter(([id]) => !curated.has(id))
      .map(([id, records]) => ({ id, label: recordById.get(records[0])?.name ?? id, members: records })),
  ];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const views: FamilyView[] = [];
  const membersOf = new Map<string, string[]>();
  for (const [id, entry] of home) membersOf.set(entry.family, [...(membersOf.get(entry.family) ?? []), id]);

  for (const family of allFamilies) {
    const records = (membersOf.get(family.id) ?? []).filter((id) => recordById.has(id)).sort();
    if (!records.length && family.kind !== "history-only") continue;
    const domain = familyDomain(family, records, recordById);
    const versions = (family.versions ?? []).filter(drawable);
    const tracks = family.tracks ?? [];
    const implementations = family.implementations ?? [];
    const familyTally = new Tally();
    for (const id of records) familyTally.add(recordTally.get(id) as Tally);
    const unlinked = familyUnlinked.get(family.id);
    if (unlinked) familyTally.add(unlinked);

    const versionViews: VersionView[] = versions.map((version) => {
      const tally = new Tally();
      const ports = implementations.filter((i) => i.version === version.id);
      const versionTracks = tracks.filter((t) => t.version === version.id);
      for (const id of [
        ...version.records,
        ...ports.flatMap((p) => p.records),
        ...versionTracks.flatMap((t) => t.records),
      ])
        if (recordTally.has(id)) tally.add(recordTally.get(id) as Tally);
      const nodeId = versionNodeId(family.id, version.id);
      nodes.push({
        id: nodeId,
        kind: "version",
        label: version.label,
        domain,
        familyId: family.id,
        counts: tally.counts(),
        dates: tally.nodeDates(version.released ?? null),
        versionKind: version.kind ?? "version",
        sourcedOnly: !!version.sourcedOnly,
        formerly: version.formerly ?? null,
      });
      edges.push({
        source: nodeId,
        target: familyNodeId(family.id),
        type: "version-of",
        method: version.sourcedOnly ? "source-explicit" : "curator",
        rationale: version.sourcedOnly ? "confirmed to exist by a sourced, checked record" : "curated version",
      });
      if (version.formerly)
        edges.push({
          source: nodeId,
          target: familyNodeId(family.id),
          type: "derived-from",
          method: "curator",
          rationale: `formerly ${version.formerly}`,
          label: version.formerly,
        });
      return {
        id: version.id,
        nodeId,
        label: version.label,
        kind: version.kind ?? "version",
        records: version.records,
        implementations: ports,
        tracks: versionTracks,
        formerly: version.formerly ?? null,
        sourcedOnly: !!version.sourcedOnly,
        released: version.released ?? null,
        reviewIds: version.reviewIds ?? [],
        counts: tally.counts(),
      };
    });

    // Order: curated, else by confirmed dates when every version has one.
    let ordered = false;
    let orderBasis: string | null = null;
    let order: VersionView[] = [...versionViews].sort((a, b) => a.label.localeCompare(b.label));
    const curatedOrder = (family.versionOrder ?? []).filter((id) => versionViews.some((v) => v.id === id));
    if (curatedOrder.length >= 2) {
      const rank = (v: VersionView) => {
        const i = curatedOrder.indexOf(v.id);
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      order = [...versionViews].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
      ordered = true;
      orderBasis = family.provenance?.orderBasis ?? "curated order";
    } else if (
      versionViews.length >= 2 &&
      versionViews.every((v) => v.released?.check === "confirmed" && v.released.date)
    ) {
      order = [...versionViews].sort((a, b) =>
        (a.released?.date as string).localeCompare(b.released?.date as string),
      );
      ordered = true;
      orderBasis = "every version has a confirmed release date";
    }
    if (ordered) {
      // A curated order links only the versions it names; the rest wait.
      const chain = curatedOrder.length >= 2 ? order.filter((v) => curatedOrder.includes(v.id)) : order;
      for (let i = 1; i < chain.length; i += 1)
        edges.push({
          source: chain[i - 1].nodeId,
          target: chain[i].nodeId,
          type: "precedes",
          method: "curator",
          rationale: orderBasis as string,
        });
    }

    const nodeId = familyNodeId(family.id);
    nodes.push({
      id: nodeId,
      kind: "family",
      label: family.label,
      domain,
      familyId: family.id,
      counts: familyTally.counts(),
      dates: familyTally.nodeDates(family.released ?? null),
    });
    edges.push({
      source: nodeId,
      target: domainNodeId(domain),
      type: "broader",
      method: family.domain ? "curator" : "rule",
      rationale: family.domain ? "curated domain" : "majority primary domain of its records",
    });

    // Records: which node each one hangs from, and how.
    const versionOfRecord = new Map<string, string>();
    for (const v of versionViews) for (const id of v.records) versionOfRecord.set(id, v.nodeId);
    const trackOf = new Map<string, FamilyTrackData>();
    for (const t of tracks) for (const id of t.records) trackOf.set(id, t);
    const portOf = new Map<string, FamilyImplementationData>();
    for (const i of implementations) for (const id of i.records) portOf.set(id, i);
    for (const id of records) {
      const record = recordById.get(id)!;
      const port = portOf.get(id);
      const track = trackOf.get(id);
      const method: EdgeMethod = home.get(id)?.method === "rule" ? "rule" : "curator";
      nodes.push({
        id,
        kind: "record",
        label: record.name,
        domain: record.primaryDomain || UNRESOLVED,
        familyId: family.id,
        counts: (recordTally.get(id) as Tally).counts(),
        dates: (recordTally.get(id) as Tally).nodeDates(
          (track?.released ?? port?.released ?? null) as Released | null,
        ),
        recordKind: record.kind,
        impl: port?.label ?? null,
      });
      if (versionOfRecord.has(id)) {
        edges.push({ source: id, target: versionOfRecord.get(id)!, type: "version-of", method, rationale: "catalog record of this version" });
      } else if (port) {
        const target = port.version && versionViews.some((v) => v.id === port.version)
          ? versionNodeId(family.id, port.version)
          : nodeId;
        edges.push({ source: id, target, type: "implements", method, rationale: `${port.label} port` });
      } else if (track) {
        const target = track.version && versionViews.some((v) => v.id === track.version)
          ? versionNodeId(family.id, track.version)
          : nodeId;
        const type: EdgeType = track.relation === "subset-of" ? "subset-of" : "track-of";
        edges.push({ source: id, target, type, method, rationale: track.relation === "variant-of" ? `variant: ${track.label}` : `track: ${track.label}` });
      } else {
        edges.push({ source: id, target: nodeId, type: "version-of", method, rationale: id === family.hubRecord ? "family hub record" : "the benchmark itself" });
      }
    }

    views.push({
      id: family.id,
      nodeId,
      label: family.label,
      domain,
      kind: family.kind ?? "benchmark-family",
      homepage: family.homepage ?? null,
      maintainer: family.maintainer ?? null,
      hubRecord: family.hubRecord ?? null,
      members: family.members ?? [],
      records,
      versions: order,
      ordered,
      orderBasis,
      tracks,
      implementations,
      related: family.related ?? [],
      unresolved: [
        ...(family.unresolved ?? []),
        ...(!ordered && versionViews.length >= 2 ? ["Order not established"] : []),
      ],
      seedIds: family.seedIds ?? [],
      released: family.released ?? null,
      unlinked: { scoreRows: unlinked?.rows ?? 0, observations: unlinked?.observations ?? 0 },
      counts: familyTally.counts(),
      dates: familyTally.nodeDates(family.released ?? null),
      method: curated.has(family.id) ? "curator" : "rule",
    });
  }

  // Related families, both drawn; never a precedes edge.
  const viewIds = new Set(views.map((v) => v.id));
  for (const view of views)
    for (const edge of view.related)
      if (viewIds.has(edge.family))
        edges.push({
          source: view.nodeId,
          target: familyNodeId(edge.family),
          type: "related",
          method: "curator",
          rationale: edge.rationale,
        });

  // Domains in ontology order, then unresolved.
  const domainViews: DomainView[] = [];
  for (const domain of [...domains.map((d) => d.id as string), UNRESOLVED]) {
    const families = views.filter((v) => v.domain === domain);
    if (domain === UNRESOLVED && !families.length) continue;
    const tally = new Tally();
    for (const family of families) {
      for (const id of family.records) tally.add(recordTally.get(id) as Tally);
      const unlinked = familyUnlinked.get(family.id);
      if (unlinked) tally.add(unlinked);
    }
    const meta = domains.find((d) => d.id === domain);
    const nodeId = domainNodeId(domain);
    domainViews.push({
      id: domain,
      nodeId,
      label: meta?.label ?? "No domain rule",
      color: meta?.color ?? "#847f7a",
      families: families.map((f) => f.id),
      counts: tally.counts(),
    });
    nodes.push({
      id: nodeId,
      kind: "domain",
      label: meta?.label ?? "No domain rule",
      domain,
      familyId: null,
      counts: tally.counts(),
      dates: tally.nodeDates(null),
    });
  }

  return {
    nodes,
    edges,
    families: views,
    domains: domainViews,
    recordFamily: new Map([...home.entries()].filter(([id]) => recordById.has(id)).map(([id, e]) => [id, e.family])),
    scoreAttachment: { ...attachment, rows: attachedRows },
    notInAnyFamily: {
      scoreRows: unmatchedRows,
      observations: attachment.unmatched,
      names: unmatchedNames.sort(),
    },
    scoreOnly: [...scoreOnly.entries()].map(([id, entry]) => ({
      id,
      label: scoreOnlyLabels[id] ?? id,
      scoreRows: entry.rows,
      observations: entry.observations,
    })),
    builtAt: doc.builtAt ?? null,
    checkedThrough: doc.historyImportedAt ?? null,
  };
}

function familyDomain(
  family: FamilyData,
  records: string[],
  recordById: Map<string, { primaryDomain: string }>,
): string {
  if (family.domain && (DOMAIN_IDS.has(family.domain) || family.domain === UNRESOLVED)) return family.domain;
  const counts = new Map<string, number>();
  for (const id of records) {
    const domain = recordById.get(id)?.primaryDomain || UNRESOLVED;
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  let best = UNRESOLVED,
    most = 0;
  for (const [domain, n] of counts)
    if (n > most) {
      best = domain;
      most = n;
    }
  return best;
}

/* ---- the committed graph, derived on first call --------------------------- */

let memo: LineageGraph | null = null;

/** The committed inputs, gathered only when the graph is first asked for. */
export function committedInputs(): GraphInputs {
  const releases = Object.fromEntries(atlas.releases.map((r) => [r.name, r.date || null]));
  return {
    families: familiesData as unknown as FamiliesDocument,
    records: catalogBenchmarks.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.kind,
      primaryDomain: b.classification.primaryDomain,
    })),
    scoreBenchmarks,
    scoreObservations,
    scoreSources,
    crosswalk: atlas.crosswalk.map((c) => ({ catalogId: c.catalog_id, release: c.release })),
    reportDates: releases,
    reviews: benchmarkReviewDataset.reviews.map((r) => ({ id: r.id, reviewedAt: r.reviewedAt })),
    reviewMappings: benchmarkReviewDataset.catalogMappings,
  };
}

export function lineageGraph(): LineageGraph {
  memo ??= deriveGraph(committedInputs());
  return memo;
}

export function familyById(id: string): FamilyView | null {
  return lineageGraph().families.find((f) => f.id === id) ?? null;
}

export function familyOfRecord(recordId: string): FamilyView | null {
  const id = lineageGraph().recordFamily.get(recordId);
  return id ? familyById(id) : null;
}

/** Families per domain, in ontology order, multi-version families first. */
export function familiesByDomain(graph: LineageGraph = lineageGraph()) {
  return graph.domains.map((domain) => ({
    domain,
    families: graph.families
      .filter((f) => f.domain === domain.id)
      .sort(
        (a, b) =>
          b.versions.length - a.versions.length ||
          b.records.length - a.records.length ||
          a.label.localeCompare(b.label),
      ),
  }));
}

/** Families with two or more versions or editions. */
export function versionFamilies(graph: LineageGraph = lineageGraph()): FamilyView[] {
  return graph.families.filter((f) => f.versions.length >= 2);
}

/* ---- coverage, rows, search and CSV --------------------------------------- */

export interface LineageCoverage {
  families: number;
  versionFamilies: number;
  versions: number;
  confirmed: number;
  unverified: number;
  rejected: number;
  undated: number;
  sourcedOnly: number;
  checkedThrough: string | null;
}

/** "Release dates confirmed for <n> of <m> versions …", as counts. */
export function lineageCoverage(graph: LineageGraph = lineageGraph()): LineageCoverage {
  const versions = graph.families.flatMap((f) => f.versions);
  const check = (v: VersionView): DateCheck => v.released?.check ?? "undated";
  return {
    families: graph.families.length,
    versionFamilies: graph.families.filter((f) => f.versions.length >= 2).length,
    versions: versions.length,
    confirmed: versions.filter((v) => check(v) === "confirmed").length,
    unverified: versions.filter((v) => check(v) === "unverified").length,
    rejected: versions.filter((v) => check(v) === "rejected").length,
    undated: versions.filter((v) => check(v) === "undated").length,
    sourcedOnly: versions.filter((v) => v.sourcedOnly).length,
    checkedThrough: graph.checkedThrough,
  };
}

/** The D-17 note when FrontierMath has no confirmed later version. */
export function frontierMathNote(graph: LineageGraph = lineageGraph()): string | null {
  const family = graph.families.find((f) => f.id === "frontiermath");
  if (!family || family.versions.length > 1) return null;
  return "v2 is the only version in this snapshot. Later versions: not confirmed by a sourced check.";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Feb 2025", "Mar 2026" or "2025" by precision. */
export function releasedDate(released: Released | null): string | null {
  if (!released?.date) return null;
  const [y, m, d] = released.date.split("-");
  if (!m || released.precision === "year") return y;
  if (!d || released.precision === "month") return `${MONTHS[Number(m) - 1]} ${y}`;
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** The table's words for one version: "2.0 · no date found", "2.1 · ◇ 12 Feb 2025 (day, unverified)". */
export function versionWords(version: VersionView): string {
  const released = version.released;
  if (!released || released.check === "undated") return `${version.label} · no date found`;
  if (released.check === "rejected") return `${version.label} · sources disagree`;
  const when = releasedDate(released);
  if (released.check === "unverified") return `${version.label} · ◇ ${when} (${released.precision}, unverified)`;
  return `${version.label} · ${when} (${released.precision})`;
}

export interface FamilyRow {
  id: string;
  domain: string;
  domainLabel: string;
  family: string;
  kind: FamilyKind;
  versions: string;
  tracks: string;
  implementations: string;
  records: number;
  cohorts: number;
  reports: number;
  firstReported: string | null;
  lastReported: string | null;
  members: string[];
}

/** The rows of *Every family* (chapter 04). */
export function familyRows(graph: LineageGraph = lineageGraph()): FamilyRow[] {
  const domainLabel = new Map(graph.domains.map((d) => [d.id, d.label]));
  return graph.families.map((family) => ({
    id: family.id,
    domain: family.domain,
    domainLabel: domainLabel.get(family.domain) ?? family.domain,
    family: family.label,
    kind: family.kind,
    versions: family.versions.map(versionWords).join("; "),
    tracks: family.tracks.map((t) => t.label).join("; "),
    implementations: [...new Set(family.implementations.map((i) => i.label))].join("; "),
    records: family.records.length,
    cohorts: family.counts.cohorts,
    reports: family.counts.reports,
    firstReported: family.dates.firstReported,
    lastReported: family.dates.lastReported,
    members: family.records,
  }));
}

export interface FamilySearchEntry {
  id: string;
  label: string;
  domain: string;
  versions: string[];
  /** Words a search can match: the family, its versions, tracks and records. */
  terms: string[];
}

/** Entries for Search everything (U19). */
export function familySearchEntries(graph: LineageGraph = lineageGraph()): FamilySearchEntry[] {
  const nodeLabel = new Map(graph.nodes.filter((n) => n.kind === "record").map((n) => [n.id, n.label]));
  return graph.families.map((family) => ({
    id: family.id,
    label: family.label,
    domain: family.domain,
    versions: family.versions.map((v) => v.label),
    terms: [
      family.label,
      ...family.versions.map((v) => v.label),
      ...family.tracks.map((t) => t.label),
      ...family.records.map((id) => nodeLabel.get(id) ?? id),
    ],
  }));
}

const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;

/** `unibench-benchmark-families.csv`. */
export function familiesCsv(rows: FamilyRow[]): string {
  const head = [
    "Domain",
    "Family",
    "Kind",
    "Versions",
    "Tracks",
    "Implementations",
    "Records",
    "Score cohorts",
    "Reports",
    "First named in a report",
    "Last named in a report",
  ];
  return (
    [
      head,
      ...rows.map((row) => [
        row.domainLabel,
        row.family,
        row.kind,
        row.versions,
        row.tracks,
        row.implementations,
        row.records,
        row.cohorts,
        row.reports,
        row.firstReported ?? "",
        row.lastReported ?? "",
      ]),
    ]
      .map((line) => line.map(csvCell).join(","))
      .join("\n") + "\n"
  );
}

/** Domain ids that are valid ontology domains (or "unresolved"). */
export function isGraphDomain(id: string): id is DomainId | "unresolved" {
  return id === UNRESOLVED || DOMAIN_IDS.has(id);
}
