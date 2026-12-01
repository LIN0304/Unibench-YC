/*
 * The benchmark family graph (SPEC §4.1–4.2; rebuilt SPEC §3.2): every
 * catalog record under a family, every family under a capability domain,
 * each family's versions in their curated order.
 *
 * Loaded only by the Benchmark graph view and, through dynamic `import()`,
 * by the command palette. Everything else (the catalog inspector, Benchmark
 * intelligence) asks `recordFamily.ts`, so `families.json` and this
 * derivation never land in the initial bundle. Two entry points, by cost:
 *  - `familySummary()` reads families.json alone (no score cells, no catalog
 *    classification): the counts the view prints in its first paint and the
 *    first rows of its family table;
 *  - `lineageGraph()` derives the whole graph on its first call (score
 *    cells, report mentions, reviews) and is memoised; the view runs it in
 *    an idle slice after its first paint.
 *
 * Truth rules kept here:
 *  - counts only: records, cohorts (report × evaluation), cells, reports and
 *    model configurations roll up as counts, never as a pooled score;
 *  - a score row with no catalog link attaches to its family as "unlinked",
 *    never to a version; a row with no family is "Not in any family";
 *  - `precedes` links versions only in a curated order (or when every
 *    version has a confirmed date), and never crosses families;
 *  - a version known only from history is drawn only when a sourced check
 *    confirmed it exists (FrontierMath v3/v4 stay out until one does, D-17);
 *    the versions history mentions without that check are carried as
 *    `unplacedVersions`, words only, never a node;
 *  - a date keeps its own status (confirmed, single-source, disputed) and
 *    every candidate of a dispute; the history import date is named as an
 *    import date (`historyImportedAt`), never as a check date.
 */
// The file arrives as text and is parsed on first use: the browser scans one
// string literal far faster than it parses the same data written out as a
// script, which keeps the Benchmark graph's chunk quick to load (C-12).
import familiesText from "../../data/benchmarks/families.json?raw";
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
/** The dates pass's own word for a date (data/benchmarks/families.json). */
export type DateStatus = "confirmed" | "single-source" | "disputed";
/** One date a dispute is between. */
export interface DateCandidate {
  date: string;
  precision?: "day" | "month" | null;
  /** Null when the history recorded the date without its page. */
  sourceUrl: string | null;
}
export interface Released {
  date: string | null;
  precision: "day" | "month" | "quarter" | "year" | null;
  dateKind:
    | "release"
    | "announcement"
    | "paper"
    | "leaderboard-launch"
    | "other";
  check: DateCheck;
  dateStatus?: DateStatus;
  /** "verifier-found": the checker found the date; the source record had none. */
  dateBasis?: "source" | "verifier-found";
  sourceUrl: string | null;
  /** Further pages that give the same date. */
  sources?: string[];
  evidence?: string | null;
  /** The days behind a month-only agreement. */
  dayCandidates?: string[];
  /** Every date a dispute is between, the drawn one first. */
  candidates?: DateCandidate[];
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
/**
 * A version the history mentions without a sourced check that it exists
 * (existence "unverified"), or that nobody checked at all ("unknown"). It is
 * never drawn; the dossier and the shelf say why.
 */
export interface UnplacedVersion {
  label: string;
  existence: "unverified" | "unknown" | string;
  released?: Released | null;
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
  unplacedVersions?: UnplacedVersion[];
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

let familiesParsed: FamiliesDocument | null = null;

/** The committed families.json, typed (parsed once). */
export const familiesDocument = (): FamiliesDocument =>
  (familiesParsed ??= JSON.parse(familiesText) as FamiliesDocument);

/* ---- the family name rule (benchmarks-data §5) ----------------------------- */
// Mirrors derive() in scripts/build-benchmark-families.py; a test runs both
// over every catalog name. The alias table is data (families.json).

const IMPL_SUFFIX =
  /\s*(?:—\s*(Inspect|Vals|AA|Perplexity search_evals|author)|-(AA))$/;
const REPORT_PREFIX = /^OpenAI Astra\s*—\s*/;
const INTERNAL = /\s*\((?:Internal)\)\s*$|\s+internal port$|^Internal\b/i;
const TRACK_HUBS = new Set([
  "swe-atlas",
  "prbench",
  "audiomultichallenge",
  "arena-image-edit",
  "arena-text",
  "arena-vision",
  "arena-agent",
  "designarena",
  "humanity-s-last-exam",
  "swe-bench-pro",
  "swe-bench",
  "monitorbench",
  "vals-rsi",
  "frontiermath",
  "aa-text-to-speech",
  "aa-speech-to-text",
  "hle",
  "kernelbench",
  "patcheval",
  "narcbench",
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
const VERSION_GUARD =
  /^(MATH|SycoBench|OR-Bench Hard|Safe Completions for Users Under)/;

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
export function familyKeyOf(
  name: string,
  aliases: Record<string, string>,
): string {
  let n = norm(name);
  n = n.replace(REPORT_PREFIX, "");
  const impl = IMPL_SUFFIX.exec(n);
  if (impl) n = n.slice(0, impl.index).trim();
  if (INTERNAL.test(n)) n = n.replace(/\s*\(Internal\)\s*$/i, "").trim();
  if (n.includes(" — ")) {
    const [left] = n.split(" — ");
    if (TRACK_HUBS.has(familySlug(left)) || familySlug(left) in aliases)
      n = left.trim();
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
  for (const [pattern, family] of PREFIX_FAMILIES)
    if (pattern.test(norm(name))) return family;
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
  n = n.replace(
    /\s+(w\/|with|without|no)\s+(tools?|python|context management).*$/i,
    "",
  );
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
  /** Catalog records (a record is not a benchmark: atlas.stats.count_warning). */
  records: number;
  /** Score cohorts: one report × one evaluation row. */
  cohorts: number;
  /** Score cells (each imported score cell, numeric or not). */
  observations: number;
  numeric: number;
  nonNumeric: number;
  /** Score reports that carry at least one of the cells. */
  reports: number;
  /**
   * Distinct model ids in the cells. These are model configurations (one
   * model at one reported setting), not models: print them as "model
   * configurations", never "models" (SPEC R-1).
   */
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
  /**
   * Record nodes: the reports that name the record with no date (a catalog
   * report group with no date, or a score report whose cells carry none).
   */
  undatedReports?: string[];
  /** Record nodes: named in a report, but only in reports with no date. */
  namedUndated?: boolean;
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
  /** The version ids `precedes` links, in order (empty when not ordered). */
  chain: string[];
  tracks: FamilyTrackData[];
  implementations: FamilyImplementationData[];
  related: { family: string; type: string; rationale: string }[];
  unresolved: string[];
  /** Versions the history mentions without a sourced check: words only. */
  unplacedVersions: UnplacedVersion[];
  seedIds: string[];
  released: Released | null;
  /** Score rows with no catalog link, attached by name: cells, not a version. */
  unlinked: { scoreRows: number; observations: number };
  counts: Counts;
  dates: NodeDates;
  /** Named in a report, but only in reports that carry no date. */
  namedOnlyUndated: boolean;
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
/** The reports behind "first named in a report", as counts and names. */
export interface ReportInputs {
  /** Score reports (data/scores sources) and how many carry no date. */
  scoreReports: number;
  undatedScoreReports: string[];
  /** Catalog report groups (atlas releases) and how many carry no date. */
  reportGroups: number;
  undatedReportGroups: string[];
}
export interface LineageGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  families: FamilyView[];
  domains: DomainView[];
  /** recordId -> familyId */
  recordFamily: Map<string, string>;
  /** How each score row reached the graph, counted in score cells. */
  scoreAttachment: {
    linked: number;
    nameMatched: number;
    scoreOnly: number;
    unmatched: number;
    rows: {
      linked: number;
      nameMatched: number;
      scoreOnly: number;
      unmatched: number;
    };
  };
  /** "Not in any family": score rows the rule cannot place. */
  notInAnyFamily: { scoreRows: number; observations: number; names: string[] };
  /** Families known only from score rows (LongBench, GraphWalks): never nodes. */
  scoreOnly: {
    id: string;
    label: string;
    scoreRows: number;
    observations: number;
  }[];
  reports: ReportInputs;
  builtAt: string | null;
  /** The day the sourced version history was imported: an import date, not a check date. */
  historyImportedAt: string | null;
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
  reviewMappings: {
    benchmarkId: string;
    reviewId: string;
    appliesToRecord: boolean;
  }[];
}

const DOMAIN_IDS = new Set<string>(domains.map((d) => d.id));
const UNRESOLVED = "unresolved";
/** The unresolved bucket's name: families no curator or rule has placed. */
export const UNPLACED_DOMAIN_LABEL = "Not yet placed";
const UNRESOLVED_INK = "#bcc9d8";

class Tally {
  records = new Set<string>();
  cohorts = new Set<string>();
  reports = new Set<string>();
  models = new Set<string>();
  observations = 0;
  numeric = 0;
  dates: string[] = [];
  reviews = new Set<string>();
  /** Reports that name these records with no date. */
  undatedNames = new Set<string>();
  add(other: Tally) {
    other.records.forEach((x) => this.records.add(x));
    other.cohorts.forEach((x) => this.cohorts.add(x));
    other.reports.forEach((x) => this.reports.add(x));
    other.models.forEach((x) => this.models.add(x));
    other.reviews.forEach((x) => this.reviews.add(x));
    other.undatedNames.forEach((x) => this.undatedNames.add(x));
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

const versionNodeId = (familyId: string, versionId: string) =>
  `version:${familyId}@${versionId}`;
const familyNodeId = (familyId: string) => `family:${familyId}`;
const domainNodeId = (domainId: string) => `domain:${domainId}`;

/** Whether a sourced-only version may be drawn: only with a confirmed existence check. */
function drawable(version: FamilyVersionData) {
  if (!version.sourcedOnly) return true;
  return (
    version.existence?.check === "confirmed" && !!version.existence.sourceUrl
  );
}

/**
 * A family's drawn versions in display order, and the ids `precedes` links:
 * the curated order (the versions it names; the rest follow by label and
 * wait unlinked), else date order when every version has a confirmed date,
 * else label order with no links. Shared by the derivation and the summary,
 * so the table's first paint and the graph word a family the same way.
 */
export function orderVersions(family: FamilyData): {
  order: FamilyVersionData[];
  chain: string[];
  ordered: boolean;
  orderBasis: string | null;
} {
  const versions = (family.versions ?? []).filter(drawable);
  let ordered = false;
  let orderBasis: string | null = null;
  let order = [...versions].sort((a, b) => a.label.localeCompare(b.label));
  const curatedOrder = (family.versionOrder ?? []).filter((id) =>
    versions.some((v) => v.id === id),
  );
  if (curatedOrder.length >= 2) {
    const rank = (v: FamilyVersionData) => {
      const i = curatedOrder.indexOf(v.id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    order = [...versions].sort(
      (a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label),
    );
    ordered = true;
    orderBasis = family.provenance?.orderBasis ?? "curated order";
  } else if (
    versions.length >= 2 &&
    versions.every((v) => v.released?.check === "confirmed" && v.released.date)
  ) {
    order = [...versions].sort((a, b) =>
      (a.released?.date as string).localeCompare(b.released?.date as string),
    );
    ordered = true;
    orderBasis = "every version has a confirmed release date";
  }
  // A curated order links only the versions it names; the rest wait.
  const chain = ordered
    ? (curatedOrder.length >= 2
        ? order.filter((v) => curatedOrder.includes(v.id))
        : order
      ).map((v) => v.id)
    : [];
  return { order, chain, ordered, orderBasis };
}

/** The pure derivation; `lineageGraph()` runs it once on the committed data. */
export function deriveGraph(inputs: GraphInputs): LineageGraph {
  const steps = deriveGraphSteps(inputs);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** Score rows, or families, worked through between two steps of the derivation. */
const STEP_ITEMS = 32;

/**
 * The same derivation in short steps, so the view can spread it over idle
 * slices without holding the page: each `next()` runs one stage, or one
 * stretch of the two long loops (score rows, families), and the last returns
 * the graph. Stepping changes no result: `deriveGraph` runs every step at
 * once.
 */
export function* deriveGraphSteps(
  inputs: GraphInputs,
): Generator<void, LineageGraph, void> {
  const doc = inputs.families;
  const aliases = doc.aliases ?? {};
  const overrides = doc.records ?? {};
  const scoreOnlyLabels = doc.scoreOnlyFamilies ?? {};
  const recordById = new Map(inputs.records.map((r) => [r.id, r]));

  // 1. Each record's family: override, then curator membership, then the rule.
  const home = new Map<
    string,
    { family: string; method: "curator" | "rule" }
  >();
  const curated = new Map<string, FamilyData>();
  for (const family of doc.families) {
    curated.set(family.id, family);
    for (const id of listedRecords(family))
      if (!home.has(id)) home.set(id, { family: family.id, method: "curator" });
  }
  for (const [id, override] of Object.entries(overrides))
    home.set(id, { family: override.family, method: "curator" });
  const ruleFamilies = new Map<string, string[]>();
  for (const record of inputs.records) {
    if (home.has(record.id)) continue;
    const family = familyKeyOf(record.name, aliases);
    home.set(record.id, { family, method: "rule" });
    const listed = ruleFamilies.get(family);
    if (listed) listed.push(record.id);
    else ruleFamilies.set(family, [record.id]);
  }
  yield;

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
  for (const o of inputs.scoreObservations) {
    const cells = observationsByRow.get(o.benchmarkId);
    if (cells) cells.push(o);
    else observationsByRow.set(o.benchmarkId, [o]);
  }
  const add = (tally: Tally, row: ScoreBenchmark, o: ScoreObservation) => {
    tally.observations += 1;
    if (cellState(o) === "numeric") tally.numeric += 1;
    tally.cohorts.add(`${o.sourceId}|${row.id}`);
    tally.reports.add(o.sourceId);
    tally.models.add(o.modelId);
    const source = sourceById.get(o.sourceId);
    const date = o.date ?? source?.publishedAt ?? null;
    if (date) tally.dates.push(date);
    else tally.undatedNames.add(source?.name ?? o.sourceId);
  };
  const attachment = { linked: 0, nameMatched: 0, scoreOnly: 0, unmatched: 0 };
  const attachedRows = {
    linked: 0,
    nameMatched: 0,
    scoreOnly: 0,
    unmatched: 0,
  };
  const scoreOnly = new Map<string, { rows: number; observations: number }>();
  const unmatchedNames: string[] = [];
  let unmatchedRows = 0;
  const familyIds = new Set([...curated.keys(), ...ruleFamilies.keys()]);
  let rowsSeen = 0;
  for (const row of inputs.scoreBenchmarks) {
    if (++rowsSeen % STEP_ITEMS === 0) yield;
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
  // A crosswalk mention is dated only when its report group has a date;
  // one with none still names the record ("named only in a report with no
  // date"), never "never named".
  for (const mention of inputs.crosswalk) {
    if (!recordById.has(mention.catalogId)) continue;
    const date = inputs.reportDates[mention.release];
    if (date) tallyOf(mention.catalogId).dates.push(date);
    else tallyOf(mention.catalogId).undatedNames.add(mention.release);
  }
  const reviewDate = new Map(inputs.reviews.map((r) => [r.id, r.reviewedAt]));
  for (const mapping of inputs.reviewMappings) {
    const date = reviewDate.get(mapping.reviewId);
    if (mapping.appliesToRecord && date && recordById.has(mapping.benchmarkId))
      tallyOf(mapping.benchmarkId).reviews.add(date);
  }
  for (const record of inputs.records) tallyOf(record.id);
  yield;

  // 3. Families, versions, order.
  const allFamilies: FamilyData[] = [
    ...doc.families,
    ...[...ruleFamilies.entries()]
      .filter(([id]) => !curated.has(id))
      .map(([id, records]) => ({
        id,
        label: recordById.get(records[0])?.name ?? id,
        members: records,
      })),
  ];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const views: FamilyView[] = [];
  const membersOf = new Map<string, string[]>();
  for (const [id, entry] of home) {
    const members = membersOf.get(entry.family);
    if (members) members.push(id);
    else membersOf.set(entry.family, [id]);
  }

  let familiesSeen = 0;
  for (const family of allFamilies) {
    if (++familiesSeen % STEP_ITEMS === 0) yield;
    const records = (membersOf.get(family.id) ?? [])
      .filter((id) => recordById.has(id))
      .sort();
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
        rationale: version.sourcedOnly
          ? "confirmed to exist by a sourced, checked record"
          : "curated version",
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
    const ordering = orderVersions(family);
    const viewById = new Map(versionViews.map((v) => [v.id, v]));
    const order = ordering.order.map((v) => viewById.get(v.id) as VersionView);
    const { ordered, orderBasis, chain } = ordering;
    for (let i = 1; i < chain.length; i += 1)
      edges.push({
        source: versionNodeId(family.id, chain[i - 1]),
        target: versionNodeId(family.id, chain[i]),
        type: "precedes",
        method: "curator",
        rationale: orderBasis as string,
      });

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
      rationale: family.domain
        ? "curated domain"
        : "majority primary domain of its records",
    });

    // Records: which node each one hangs from, and how.
    const versionOfRecord = new Map<string, string>();
    for (const v of versionViews)
      for (const id of v.records) versionOfRecord.set(id, v.nodeId);
    const trackOf = new Map<string, FamilyTrackData>();
    for (const t of tracks) for (const id of t.records) trackOf.set(id, t);
    const portOf = new Map<string, FamilyImplementationData>();
    for (const i of implementations)
      for (const id of i.records) portOf.set(id, i);
    for (const id of records) {
      const record = recordById.get(id)!;
      const port = portOf.get(id);
      const track = trackOf.get(id);
      const method: EdgeMethod =
        home.get(id)?.method === "rule" ? "rule" : "curator";
      const tally = recordTally.get(id) as Tally;
      const dates = tally.nodeDates(
        (track?.released ?? port?.released ?? null) as Released | null,
      );
      const undatedReports = [...tally.undatedNames].sort();
      nodes.push({
        id,
        kind: "record",
        label: record.name,
        domain: record.primaryDomain || UNRESOLVED,
        familyId: family.id,
        counts: tally.counts(),
        dates,
        recordKind: record.kind,
        impl: port?.label ?? null,
        undatedReports,
        namedUndated: !dates.firstReported && undatedReports.length > 0,
      });
      if (versionOfRecord.has(id)) {
        edges.push({
          source: id,
          target: versionOfRecord.get(id)!,
          type: "version-of",
          method,
          rationale: "catalog record of this version",
        });
      } else if (port) {
        const target =
          port.version && versionViews.some((v) => v.id === port.version)
            ? versionNodeId(family.id, port.version)
            : nodeId;
        edges.push({
          source: id,
          target,
          type: "implements",
          method,
          rationale: `${port.label} port`,
        });
      } else if (track) {
        const target =
          track.version && versionViews.some((v) => v.id === track.version)
            ? versionNodeId(family.id, track.version)
            : nodeId;
        const type: EdgeType =
          track.relation === "subset-of" ? "subset-of" : "track-of";
        edges.push({
          source: id,
          target,
          type,
          method,
          rationale:
            track.relation === "variant-of"
              ? `variant: ${track.label}`
              : `track: ${track.label}`,
        });
      } else {
        // A member or the hub record: it hangs on the family itself. The
        // edge type stays "version-of" for the data model, but the page
        // calls it a "member record", never "version of".
        edges.push({
          source: id,
          target: nodeId,
          type: "version-of",
          method,
          rationale:
            id === family.hubRecord
              ? "family hub record"
              : "the benchmark itself",
        });
      }
    }

    const familyDates = familyTally.nodeDates(family.released ?? null);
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
      chain,
      tracks,
      implementations,
      related: family.related ?? [],
      unresolved: [
        ...(family.unresolved ?? []),
        ...(!ordered && versionViews.length >= 2
          ? ["Order not established"]
          : []),
      ],
      unplacedVersions: family.unplacedVersions ?? [],
      seedIds: family.seedIds ?? [],
      released: family.released ?? null,
      unlinked: {
        scoreRows: unlinked?.rows ?? 0,
        observations: unlinked?.observations ?? 0,
      },
      counts: familyTally.counts(),
      dates: familyDates,
      namedOnlyUndated:
        !familyDates.firstReported && familyTally.undatedNames.size > 0,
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
      label: meta?.label ?? UNPLACED_DOMAIN_LABEL,
      color: meta?.color ?? UNRESOLVED_INK,
      families: families.map((f) => f.id),
      counts: tally.counts(),
    });
    nodes.push({
      id: nodeId,
      kind: "domain",
      label: meta?.label ?? UNPLACED_DOMAIN_LABEL,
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
    recordFamily: new Map(
      [...home.entries()]
        .filter(([id]) => recordById.has(id))
        .map(([id, e]) => [id, e.family]),
    ),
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
    reports: {
      scoreReports: inputs.scoreSources.length,
      undatedScoreReports: inputs.scoreSources
        .filter((s) => !s.publishedAt)
        .map((s) => s.name),
      reportGroups: Object.keys(inputs.reportDates).length,
      undatedReportGroups: Object.entries(inputs.reportDates)
        .filter(([, date]) => !date)
        .map(([name]) => name),
    },
    builtAt: doc.builtAt ?? null,
    historyImportedAt: doc.historyImportedAt ?? null,
  };
}

/** Every catalog record a family lists, hub first, in data order. */
function listedRecords(family: FamilyData): string[] {
  return [
    ...(family.members ?? []),
    ...(family.hubRecord ? [family.hubRecord] : []),
    ...(family.versions ?? []).flatMap((v) => v.records),
    ...(family.tracks ?? []).flatMap((t) => t.records),
    ...(family.implementations ?? []).flatMap((i) => i.records),
  ];
}

function familyDomain(
  family: FamilyData,
  records: string[],
  recordById: Map<string, { primaryDomain: string }>,
): string {
  if (
    family.domain &&
    (DOMAIN_IDS.has(family.domain) || family.domain === UNRESOLVED)
  )
    return family.domain;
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
  const releases = Object.fromEntries(
    atlas.releases.map((r) => [r.name, r.date || null]),
  );
  return {
    families: familiesDocument(),
    records: catalogBenchmarks.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.kind,
      primaryDomain: b.classification.primaryDomain,
    })),
    scoreBenchmarks,
    scoreObservations,
    scoreSources,
    crosswalk: atlas.crosswalk.map((c) => ({
      catalogId: c.catalog_id,
      release: c.release,
    })),
    reportDates: releases,
    reviews: benchmarkReviewDataset.reviews.map((r) => ({
      id: r.id,
      reviewedAt: r.reviewedAt,
    })),
    reviewMappings: benchmarkReviewDataset.catalogMappings,
  };
}

/** The committed graph's derivation while it is under way (stepped by the view). */
let deriving: Generator<void, LineageGraph, void> | null = null;

/**
 * Runs one short step of the committed graph's derivation and says whether
 * the graph is now derived. The view calls it from its idle slices; a call
 * to `lineageGraph()` in between finishes the same derivation at once.
 */
export function lineageGraphStep(): boolean {
  if (memo) return true;
  deriving ??= deriveGraphSteps(committedInputs());
  let step: IteratorResult<void, LineageGraph>;
  try {
    step = deriving.next();
  } catch (error) {
    // A failed derivation starts over on the next call rather than
    // leaving a half-built graph behind.
    deriving = null;
    throw error;
  }
  if (!step.done) return false;
  memo = step.value;
  deriving = null;
  return true;
}

export function lineageGraph(): LineageGraph {
  while (!lineageGraphStep());
  return memo as LineageGraph;
}

/** Whether the committed graph has been derived yet (the view stages on it). */
export const lineageGraphReady = () => memo !== null;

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
export function versionFamilies(
  graph: LineageGraph = lineageGraph(),
): FamilyView[] {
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
  /** The history import date: an import date, not a check date. */
  historyImportedAt: string | null;
}

/** "Release dates confirmed for <n> of <m> versions …", as counts. */
export function lineageCoverage(
  graph: LineageGraph = lineageGraph(),
): LineageCoverage {
  const versions = graph.families.flatMap((f) => f.versions);
  const check = (v: VersionView): DateCheck => v.released?.check ?? "undated";
  return {
    families: graph.families.length,
    versionFamilies: graph.families.filter((f) => f.versions.length >= 2)
      .length,
    versions: versions.length,
    confirmed: versions.filter((v) => check(v) === "confirmed").length,
    unverified: versions.filter((v) => check(v) === "unverified").length,
    rejected: versions.filter((v) => check(v) === "rejected").length,
    undated: versions.filter((v) => check(v) === "undated").length,
    sourcedOnly: versions.filter((v) => v.sourcedOnly).length,
    historyImportedAt: graph.historyImportedAt,
  };
}

/** The D-17 note when FrontierMath has no confirmed later version. */
export function frontierMathNote(
  graph: LineageGraph = lineageGraph(),
): string | null {
  const family = graph.families.find((f) => f.id === "frontiermath");
  if (!family || family.versions.length > 1) return null;
  return "v2 is the only version in this snapshot. Later versions: not confirmed by a sourced check.";
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "12 Feb 2025", "Mar 2026" or "2025" for an ISO day, month or year. */
export function isoWords(iso: string, precision?: string | null): string {
  const [y, m, d] = iso.split("-");
  if (!m || precision === "year") return y;
  if (!d || precision === "month") return `${MONTHS[Number(m) - 1]} ${y}`;
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "12 Feb 2025", "Mar 2026" or "2025" by precision. */
export function releasedDate(released: Released | null): string | null {
  if (!released?.date) return null;
  return isoWords(released.date, released.precision);
}

/** Every date a released object could be: its candidates when disputed, else its one date. */
export function candidateDates(released: Released): string[] {
  if (released.candidates?.length)
    return released.candidates.map((c) => c.date);
  return released.date ? [released.date] : [];
}

/** "27 Jan 2026 or Jul 2026": every candidate of a disputed date, in words. */
export function disputedWords(released: Released): string {
  const candidates = released.candidates?.length
    ? released.candidates
    : released.date
      ? [
          {
            date: released.date,
            precision: released.precision as "day" | "month" | null,
            sourceUrl: released.sourceUrl,
          },
        ]
      : [];
  const words = candidates.map((c) =>
    isoWords(c.date, c.precision ?? (c.date.length > 7 ? "day" : "month")),
  );
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`
    : (words[0] ?? "");
}

/** The status of a date in the words the page uses. */
export function statusWords(released: Released): string {
  const status = released.dateStatus ?? dateStatusOf(released.check);
  if (status === "confirmed") return "confirmed";
  if (status === "disputed") return "sources disagree";
  return "unverified, one source";
}

function dateStatusOf(check: DateCheck): DateStatus | null {
  if (check === "confirmed") return "confirmed";
  if (check === "unverified") return "single-source";
  if (check === "rejected") return "disputed";
  return null;
}

/** The date kind as words: "paper", "announcement", "leaderboard launch". */
export function dateKindWords(kind: Released["dateKind"] | undefined): string {
  return kind ? kind.replace(/-/g, " ") : "";
}

/**
 * The table's words for one version: "2.0 · no date found", "2.1 · ◇ 6 May
 * 2026 (day, unverified) · announcement", "3.0 · Jul 2026 (month) ·
 * announcement · formerly FrontierBench". The date kind follows when the
 * data names it; ◇ marks a date resting on one source.
 */
export function versionWords(version: VersionView): string {
  const released = version.released;
  const formerly = version.formerly ? ` · formerly ${version.formerly}` : "";
  if (!released || released.check === "undated" || !released.date)
    return `${version.label} · no date found${formerly}`;
  const kind = released.dateKind
    ? ` · ${dateKindWords(released.dateKind)}`
    : "";
  if (released.check === "rejected")
    return `${version.label} · sources disagree: ${disputedWords(released)}${kind}${formerly}`;
  const when = releasedDate(released);
  if (released.check === "unverified")
    return `${version.label} · ◇ ${when} (${released.precision}, unverified)${kind}${formerly}`;
  return `${version.label} · ${when} (${released.precision})${kind}${formerly}`;
}

/* ---- dated entries: the release-date chapter's rows ------------------------ */

/**
 * The kinds of dated entry. "family-port": a family catalogued only through
 * a port (`kind: "implementation-only"`), whose port carries the benchmark's
 * own date (paper or announcement), never the port's. "port": the other
 * dated ports, drawn as ports.
 */
export type DatedKind = "family" | "family-port" | "version" | "track" | "port";
export const DATED_KINDS: DatedKind[] = [
  "family",
  "family-port",
  "version",
  "track",
  "port",
];
export interface DatedEntry {
  /** Stable id: the family, `family@version`, `family:track:<id>` or `family:port:<n>`. */
  id: string;
  kind: DatedKind;
  familyId: string;
  familyLabel: string;
  domain: string;
  /** The version, track or port label; the family's own label for a family date. */
  part: string;
  released: Released & { date: string };
}

const validDomain = (domain: string | null | undefined) =>
  domain && (DOMAIN_IDS.has(domain) || domain === UNRESOLVED)
    ? domain
    : UNRESOLVED;

/** Every dated family, version, track and port in families.json (268 at the 28 Oct snapshot). */
export function datedEntries(
  doc: FamiliesDocument = familiesDocument(),
): DatedEntry[] {
  const entries: DatedEntry[] = [];
  for (const family of doc.families) {
    const base = {
      familyId: family.id,
      familyLabel: family.label,
      domain: validDomain(family.domain),
    };
    const dated = (
      released: Released | null | undefined,
    ): released is Released & { date: string } => !!released?.date;
    if (dated(family.released))
      entries.push({
        ...base,
        id: family.id,
        kind: "family",
        part: family.label,
        released: family.released,
      });
    for (const version of (family.versions ?? []).filter(drawable))
      if (dated(version.released))
        entries.push({
          ...base,
          id: `${family.id}@${version.id}`,
          kind: "version",
          part: version.label,
          released: version.released,
        });
    for (const track of family.tracks ?? [])
      if (dated(track.released))
        entries.push({
          ...base,
          id: `${family.id}:track:${track.id}`,
          kind: "track",
          part: track.label,
          released: track.released,
        });
    (family.implementations ?? []).forEach((port, n) => {
      if (dated(port.released))
        entries.push({
          ...base,
          id: `${family.id}:port:${n}`,
          kind: family.kind === "implementation-only" ? "family-port" : "port",
          part: port.label,
          released: port.released,
        });
    });
  }
  return entries;
}

/** The years a date could fall in: one for a settled date, each candidate's for a dispute. */
export function yearsOf(released: Released): string[] {
  return [
    ...new Set(candidateDates(released).map((d) => d.slice(0, 4))),
  ].sort();
}

/**
 * The disputed-year rule: a date counts in a year only when every candidate
 * falls in that year; otherwise it is null ("years disagree").
 */
export function settledYear(released: Released): string | null {
  const years = yearsOf(released);
  return years.length === 1 ? years[0] : null;
}

/** The earliest date a released object could be (its earliest candidate). */
const earliestOf = (released: Released) =>
  [...candidateDates(released)].sort()[0] ?? "";
const STATUS_RANK: Record<string, number> = {
  confirmed: 0,
  "single-source": 1,
  disputed: 2,
};
const KIND_RANK: Record<DatedKind, number> = {
  family: 0,
  "family-port": 1,
  version: 2,
  track: 3,
  port: 4,
};

/**
 * Each family's first dated appearance: the entry with the earliest date (a
 * dispute counts from its earliest candidate), ties broken by status
 * (confirmed first), kind and id. Families with no dated entry are absent.
 */
export function firstDated(entries: DatedEntry[]): Map<string, DatedEntry> {
  const first = new Map<string, DatedEntry>();
  for (const entry of entries) {
    const held = first.get(entry.familyId);
    if (!held) {
      first.set(entry.familyId, entry);
      continue;
    }
    const a = earliestOf(entry.released),
      b = earliestOf(held.released);
    const better =
      a < b ||
      (a === b &&
        ((STATUS_RANK[entry.released.dateStatus ?? ""] ?? 3) -
          (STATUS_RANK[held.released.dateStatus ?? ""] ?? 3) ||
          KIND_RANK[entry.kind] - KIND_RANK[held.kind] ||
          (entry.id < held.id ? -1 : 1)) < 0);
    if (better) first.set(entry.familyId, entry);
  }
  return first;
}

export interface FirstYear {
  year: string;
  families: number;
  /** Families whose first date is confirmed (drawn as filled cells). */
  confirmed: number;
  /** The rest: one source, or disputed within the year (the hollow cap). */
  unconfirmed: number;
}
export interface FirstYearCounts {
  years: FirstYear[];
  /** Families whose first date is disputed across years: named, never placed. */
  disagree: { familyId: string; label: string; released: Released }[];
  dated: number;
  undated: number;
}

/** "Benchmark families by first dated appearance, per year" (one count per family). */
export function familiesByFirstYear(
  entries: DatedEntry[],
  familyCount: number,
): FirstYearCounts {
  const first = firstDated(entries);
  const byYear = new Map<string, FirstYear>();
  const disagree: FirstYearCounts["disagree"] = [];
  for (const entry of first.values()) {
    const year = settledYear(entry.released);
    if (!year) {
      disagree.push({
        familyId: entry.familyId,
        label: entry.familyLabel,
        released: entry.released,
      });
      continue;
    }
    const row = byYear.get(year) ?? {
      year,
      families: 0,
      confirmed: 0,
      unconfirmed: 0,
    };
    row.families += 1;
    if (entry.released.dateStatus === "confirmed") row.confirmed += 1;
    else row.unconfirmed += 1;
    byYear.set(year, row);
  }
  const years = [...byYear.keys()].sort();
  // Every year from the first to the last is listed: a year with no family
  // is a real zero, not a gap.
  const filled: FirstYear[] = [];
  if (years.length)
    for (let y = Number(years[0]); y <= Number(years.at(-1)); y += 1)
      filled.push(
        byYear.get(String(y)) ?? {
          year: String(y),
          families: 0,
          confirmed: 0,
          unconfirmed: 0,
        },
      );
  return {
    years: filled,
    disagree: disagree.sort((a, b) =>
      a.label < b.label ? -1 : a.label > b.label ? 1 : 0,
    ),
    dated: first.size,
    undated: familyCount - first.size,
  };
}

export interface KindYearTable {
  years: string[];
  rows: {
    kind: DatedKind;
    byYear: Record<string, number>;
    disagree: number;
    total: number;
  }[];
  totals: { byYear: Record<string, number>; disagree: number; total: number };
}

/** "Dated entries per year, by kind", under the disputed-year rule. */
export function datedByKindYear(entries: DatedEntry[]): KindYearTable {
  const settled = entries.map((e) => settledYear(e.released));
  const known = settled.filter((y): y is string => !!y).sort();
  const years: string[] = [];
  if (known.length)
    for (let y = Number(known[0]); y <= Number(known.at(-1)); y += 1)
      years.push(String(y));
  const zero = () =>
    Object.fromEntries(years.map((y) => [y, 0])) as Record<string, number>;
  const rows = DATED_KINDS.map((kind) => ({
    kind,
    byYear: zero(),
    disagree: 0,
    total: 0,
  }));
  const totals = { byYear: zero(), disagree: 0, total: 0 };
  entries.forEach((entry, i) => {
    const row = rows.find((r) => r.kind === entry.kind)!;
    const year = settled[i];
    if (year) {
      row.byYear[year] += 1;
      totals.byYear[year] += 1;
    } else {
      row.disagree += 1;
      totals.disagree += 1;
    }
    row.total += 1;
    totals.total += 1;
  });
  return { years, rows, totals };
}

/* ---- the release-date cell (table, CSV) ------------------------------------ */

export interface ReleaseCell {
  kind: "own" | "part" | "undated";
  /** The table's words. */
  words: string;
  /** CSV "Release date": the family's own date (every candidate of a dispute), else empty. */
  date: string;
  /** CSV "Date status": the dates pass's word for the family's own date, else empty. */
  status: string;
  /** CSV "Earliest dated part" when the family has no own date, else empty. */
  earliest: string;
}

/** How a dated part is named: "version 2.0", "track Tier 4", "Inspect port". */
export function partWords(entry: DatedEntry): string {
  if (entry.kind === "version") return `version ${entry.part}`;
  if (entry.kind === "track") return `track ${entry.part}`;
  if (entry.kind === "family-port")
    return `benchmark date, known through its ${entry.part} port`;
  if (entry.kind === "port") return `${entry.part} port`;
  return "family";
}

const csvDate = (released: Released) =>
  released.dateStatus === "disputed" || released.check === "rejected"
    ? candidateDates(released).join(" or ")
    : (released.date ?? "");

const dateInWords = (released: Released) =>
  released.dateStatus === "disputed" || released.check === "rejected"
    ? disputedWords(released)
    : (releasedDate(released) ?? "");

/**
 * The family's own date with its status (95 families at the 28 Oct
 * snapshot); else its earliest dated part (119); else "Undated" (149).
 */
export function releaseCell(
  family: FamilyData,
  entries: DatedEntry[],
): ReleaseCell {
  if (family.released?.date) {
    const r = family.released;
    return {
      kind: "own",
      words: `${dateInWords(r)} (${statusWords(r)})`,
      date: csvDate(r),
      status: r.dateStatus ?? dateStatusOf(r.check) ?? "",
      earliest: "",
    };
  }
  const own = entries.filter((e) => e.familyId === family.id);
  if (own.length) {
    const first = firstDated(own).get(family.id)!;
    const r = first.released;
    const n = own.length;
    return {
      kind: "part",
      words: `No family date · ${n} dated ${n === 1 ? "part" : "parts"}, earliest ${dateInWords(r)} (${partWords(first)}, ${dateKindWords(r.dateKind)}, ${statusWords(r)})`,
      date: "",
      status: "",
      earliest: [
        partWords(first),
        csvDate(r),
        dateKindWords(r.dateKind),
        r.dateStatus ?? dateStatusOf(r.check) ?? "",
      ].join(" · "),
    };
  }
  return {
    kind: "undated",
    words: "Undated",
    date: "",
    status: "",
    earliest: "",
  };
}

/* ---- the summary: families.json alone, for the first paint ---------------- */

export interface SummaryDomain {
  id: string;
  label: string;
  color: string;
  families: number;
  records: number;
}
export interface SummaryRow {
  id: string;
  domain: string;
  domainLabel: string;
  family: string;
  kind: FamilyKind;
  versions: string;
  versionCount: number;
  tracks: string;
  implementations: string;
  records: number;
  release: ReleaseCell;
}
export interface DatedTotals {
  entries: number;
  confirmed: number;
  unverified: number;
  disputed: number;
  day: number;
  month: number;
  families: number;
  confirmedFamilies: number;
  undatedFamilies: number;
  byKind: Record<DatedKind, number>;
  first: string | null;
  last: string | null;
}
/**
 * The two version families the owner named in the request for this graph
 * (FrontierMath v2/v3/v4 together; Terminal-Bench 2.1/4.0 together). What
 * the history leaves open about them is printed until the data closes it.
 */
export const NAMED_VERSION_FAMILIES = [
  "frontiermath",
  "terminal-bench",
] as const;
/**
 * One open item of a named family: a version nobody checked exists, a
 * version dated but not confirmed as a version of its own, or a drawn
 * version whose date rests on one source, is disputed, or was not found.
 */
export interface OpenVersionItem {
  family: string;
  version: string;
  kind:
    | "existence-unchecked"
    | "existence-unconfirmed"
    | "date-one-source"
    | "date-disputed"
    | "date-missing";
}
export interface FamilySummary {
  families: number;
  records: number;
  /** Ontology order, the unplaced bucket last (only when it holds families). */
  domains: SummaryDomain[];
  versionFamilies: number;
  /** Versions in the families with more than one. */
  chainVersions: number;
  versions: number;
  undatedVersions: number;
  dated: DatedTotals;
  /** The named families' open items, in family order (empty once closed). */
  openVersions: OpenVersionItem[];
  historyImportedAt: string | null;
  builtAt: string | null;
  /** Table order: domain (ontology order), then family name. */
  rows: SummaryRow[];
}

let summaryMemo: FamilySummary | null = null;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The counts and table words families.json alone can give, with no score
 * cells and no catalog classification: what the view prints before the
 * graph is derived. Records follow the same placement as the derivation
 * (curator lists, then the build's overrides); the graph's counts equal
 * these on the committed data (tests/benchmark-graph.test.ts).
 */
export function familySummary(
  doc: FamiliesDocument = familiesDocument(),
): FamilySummary {
  if (doc === familiesDocument() && summaryMemo) return summaryMemo;
  const home = new Map<string, string>();
  for (const family of doc.families)
    for (const id of listedRecords(family))
      if (!home.has(id)) home.set(id, family.id);
  for (const [id, override] of Object.entries(doc.records ?? {}))
    home.set(id, override.family);
  const recordCount = new Map<string, number>();
  for (const family of home.values())
    recordCount.set(family, (recordCount.get(family) ?? 0) + 1);
  const families = doc.families.filter(
    (f) => (recordCount.get(f.id) ?? 0) > 0 || f.kind === "history-only",
  );
  const entries = datedEntries(doc);
  // Each family's dated entries and drawn versions, found once: this runs in
  // the view's first paint.
  const entriesOf = new Map<string, DatedEntry[]>();
  for (const entry of entries)
    entriesOf.set(entry.familyId, [
      ...(entriesOf.get(entry.familyId) ?? []),
      entry,
    ]);
  const drawnVersions = new Map(
    families.map((f) => [f.id, orderVersions(f).order]),
  );
  // Every listed family is in the map: it was built from the same list.
  const versionsOf = (f: FamilyData) =>
    drawnVersions.get(f.id) as FamilyVersionData[];
  const domainOf = (f: FamilyData) => validDomain(f.domain);
  const order = [...domains.map((d) => d.id as string), UNRESOLVED];
  const domainList: SummaryDomain[] = [];
  for (const id of order) {
    const inDomain = families.filter((f) => domainOf(f) === id);
    if (id === UNRESOLVED && !inDomain.length) continue;
    const meta = domains.find((d) => d.id === id);
    domainList.push({
      id,
      label: meta?.label ?? UNPLACED_DOMAIN_LABEL,
      color: meta?.color ?? UNRESOLVED_INK,
      families: inDomain.length,
      records: inDomain.reduce(
        (sum, f) => sum + (recordCount.get(f.id) ?? 0),
        0,
      ),
    });
  }
  const labelOf = new Map(domainList.map((d) => [d.id, d.label]));
  const rank = new Map(order.map((id, i) => [id, i]));
  const rows: SummaryRow[] = families
    .map((family) => {
      const views = versionsOf(family).map(
        (v) =>
          ({
            label: v.label,
            released: v.released ?? null,
            formerly: v.formerly ?? null,
          }) as VersionView,
      );
      return {
        id: family.id,
        domain: domainOf(family),
        domainLabel: labelOf.get(domainOf(family)) ?? domainOf(family),
        family: family.label,
        kind: family.kind ?? "benchmark-family",
        versions: views.map(versionWords).join("; "),
        versionCount: views.length,
        tracks: (family.tracks ?? []).map((t) => t.label).join("; "),
        implementations: [
          ...new Set((family.implementations ?? []).map((i) => i.label)),
        ].join("; "),
        records: recordCount.get(family.id) ?? 0,
        release: releaseCell(family, entriesOf.get(family.id) ?? []),
      };
    })
    .sort(
      (a, b) =>
        (rank.get(a.domain) ?? 99) - (rank.get(b.domain) ?? 99) ||
        byText(a.family, b.family) ||
        byText(a.id, b.id),
    );
  const multi = families.filter((f) => versionsOf(f).length >= 2);
  const allVersions = families.flatMap(versionsOf);
  const datedFamilies = new Set(entries.map((e) => e.familyId));
  const confirmedFamilies = new Set(
    entries
      .filter((e) => e.released.dateStatus === "confirmed")
      .map((e) => e.familyId),
  );
  const sortedDates = entries.map((e) => e.released.date).sort();
  const byKind = Object.fromEntries(DATED_KINDS.map((k) => [k, 0])) as Record<
    DatedKind,
    number
  >;
  for (const entry of entries) byKind[entry.kind] += 1;
  const openVersions: OpenVersionItem[] = [];
  for (const id of NAMED_VERSION_FAMILIES) {
    const family = families.find((f) => f.id === id);
    if (!family) continue;
    const item = (version: string, kind: OpenVersionItem["kind"]) =>
      openVersions.push({ family: family.label, version, kind });
    for (const v of family.unplacedVersions ?? [])
      item(
        v.label,
        v.existence === "unknown"
          ? "existence-unchecked"
          : "existence-unconfirmed",
      );
    for (const v of versionsOf(family)) {
      const r = v.released;
      if (!r?.date) item(v.label, "date-missing");
      else if (r.dateStatus === "disputed" || r.check === "rejected")
        item(v.label, "date-disputed");
      else if (r.dateStatus === "single-source" || r.check !== "confirmed")
        item(v.label, "date-one-source");
    }
  }
  const summary: FamilySummary = {
    families: families.length,
    records: [...recordCount.values()].reduce((a, b) => a + b, 0),
    domains: domainList,
    versionFamilies: multi.length,
    chainVersions: multi.reduce((sum, f) => sum + versionsOf(f).length, 0),
    versions: allVersions.length,
    undatedVersions: allVersions.filter((v) => !v.released?.date).length,
    dated: {
      entries: entries.length,
      confirmed: entries.filter((e) => e.released.dateStatus === "confirmed")
        .length,
      unverified: entries.filter(
        (e) => e.released.dateStatus === "single-source",
      ).length,
      disputed: entries.filter((e) => e.released.dateStatus === "disputed")
        .length,
      day: entries.filter((e) => e.released.precision === "day").length,
      month: entries.filter((e) => e.released.precision === "month").length,
      families: datedFamilies.size,
      confirmedFamilies: confirmedFamilies.size,
      undatedFamilies: families.length - datedFamilies.size,
      byKind,
      first: sortedDates[0] ?? null,
      last: sortedDates.at(-1) ?? null,
    },
    openVersions,
    historyImportedAt: doc.historyImportedAt ?? null,
    builtAt: doc.builtAt ?? null,
    rows,
  };
  if (doc === familiesDocument()) summaryMemo = summary;
  return summary;
}

/* ---- the version families chapter ----------------------------------------- */

export interface LaneVersion {
  id: string;
  nodeId: string;
  label: string;
  released: Released | null;
  formerly: string | null;
  sourcedOnly: boolean;
  /** Linked by `precedes` in the curated order. */
  onChain: boolean;
}
export interface VersionLane {
  family: FamilyView;
  /** Chain versions in order, then the versions outside the order. */
  versions: LaneVersion[];
  /** `precedes` pairs, from the graph's edges. */
  links: [string, string][];
  /** Confirmed-dated and dated versions on the chain (the lane order). */
  confirmed: number;
  dated: number;
}

/**
 * The families with more than one drawn version, one lane each, in the
 * order the chapter shows them: confirmed dates on the chain (most first),
 * then dated chain versions (most first), then name.
 */
export function versionLanes(
  graph: LineageGraph = lineageGraph(),
): VersionLane[] {
  const precedes = graph.edges.filter((e) => e.type === "precedes");
  return graph.families
    .filter((f) => f.versions.length >= 2)
    .map((family) => {
      const links = precedes
        .filter((e) => e.source.startsWith(`version:${family.id}@`))
        .map((e) => [e.source, e.target] as [string, string]);
      const onChain = new Set(links.flat());
      const chainVersions = family.versions.filter((v) =>
        onChain.has(v.nodeId),
      );
      const versions: LaneVersion[] = [
        ...chainVersions,
        ...family.versions.filter((v) => !onChain.has(v.nodeId)),
      ].map((v) => ({
        id: v.id,
        nodeId: v.nodeId,
        label: v.label,
        released: v.released,
        formerly: v.formerly,
        sourcedOnly: v.sourcedOnly,
        onChain: onChain.has(v.nodeId),
      }));
      return {
        family,
        versions,
        links,
        confirmed: chainVersions.filter(
          (v) => v.released?.check === "confirmed" && v.released.date,
        ).length,
        dated: chainVersions.filter((v) => !!v.released?.date).length,
      };
    })
    .sort(
      (a, b) =>
        b.confirmed - a.confirmed ||
        b.dated - a.dated ||
        byText(a.family.label, b.family.label),
    );
}

/**
 * A shelf plate for a version the history mentions but the graph does not
 * draw: "v1 (original) — dated Nov 2024 (confirmed); not confirmed as a
 * separate version", "v3 — not checked; no date".
 */
export function shelfWords(version: UnplacedVersion): string {
  const existence =
    version.existence === "unknown"
      ? "not checked"
      : "not confirmed as a separate version";
  const released = version.released;
  if (!released?.date) return `${version.label} — ${existence}; no date`;
  const when =
    released.dateStatus === "disputed" || released.check === "rejected"
      ? disputedWords(released)
      : releasedDate(released);
  return `${version.label} — dated ${when} (${statusWords(released)}); ${existence}`;
}

/** "Tier 4 is a difficulty tier, not version 4", for each track named "Tier <n>". */
export function tierNotes(family: { tracks: FamilyTrackData[] }): string[] {
  return family.tracks
    .map((t) => /^Tier (\d+)$/.exec(t.label))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => `Tier ${m[1]} is a difficulty tier, not version ${m[1]}`);
}

/** The Benchmark intelligence record a review belongs to (a research record id), if any. */
export function reviewRecordFor(reviewId: string): string | null {
  return (
    benchmarkReviewDataset.researchMappings.find(
      (m) => m.reviewId === reviewId && m.appliesToRecord,
    )?.researchRecordId ?? null
  );
}

/* ---- first named in a report ---------------------------------------------- */

export interface ReportFirsts {
  /** Every month from the first naming to the last, with the records first named in it. */
  months: { month: string; records: number }[];
  /** Records first named in a dated report. */
  named: number;
  /** Records named only in reports with no date, and those reports' names. */
  namedUndated: { records: string[]; reports: string[] };
  /** Records never named in an imported report. */
  never: number;
  total: number;
  /** The earliest and latest dated naming. */
  first: string | null;
  last: string | null;
  reports: ReportInputs;
}

/** "Catalog records first named in a model report, by month": a count, not a ranking. */
export function reportFirsts(
  graph: LineageGraph = lineageGraph(),
): ReportFirsts {
  const records = graph.nodes.filter((n) => n.kind === "record");
  const firsts = records
    .map((n) => n.dates.firstReported)
    .filter((d): d is string => !!d);
  const lasts = records
    .map((n) => n.dates.lastReported)
    .filter((d): d is string => !!d);
  const byMonth = new Map<string, number>();
  for (const date of firsts)
    byMonth.set(date.slice(0, 7), (byMonth.get(date.slice(0, 7)) ?? 0) + 1);
  const months: ReportFirsts["months"] = [];
  const sorted = [...byMonth.keys()].sort();
  if (sorted.length) {
    let [y, m] = sorted[0].split("-").map(Number);
    const [ly, lm] = (lasts.sort().at(-1) ?? sorted.at(-1)!)
      .slice(0, 7)
      .split("-")
      .map(Number);
    while (y < ly || (y === ly && m <= lm)) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      months.push({ month: key, records: byMonth.get(key) ?? 0 });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  const undated = records.filter((n) => n.namedUndated);
  return {
    months,
    named: firsts.length,
    namedUndated: {
      records: undated.map((n) => n.id),
      reports: [
        ...new Set(undated.flatMap((n) => n.undatedReports ?? [])),
      ].sort(),
    },
    never: records.length - firsts.length - undated.length,
    total: records.length,
    first: [...firsts].sort()[0] ?? null,
    last: lasts.sort().at(-1) ?? null,
    reports: graph.reports,
  };
}

/* ---- the family table and its CSV ------------------------------------------ */

export interface FamilyRow {
  id: string;
  domain: string;
  domainLabel: string;
  family: string;
  kind: FamilyKind;
  versions: string;
  release: ReleaseCell;
  tracks: string;
  implementations: string;
  records: number;
  cohorts: number;
  reports: number;
  firstReported: string | null;
  lastReported: string | null;
  /** Named in a report, but only in reports that carry no date. */
  namedOnlyUndated: boolean;
  members: string[];
}

/** The rows of *Every family*, in the summary's table order. */
export function familyRows(graph: LineageGraph = lineageGraph()): FamilyRow[] {
  const summary = familySummary();
  const byId = new Map(graph.families.map((f) => [f.id, f]));
  const domainLabel = new Map(graph.domains.map((d) => [d.id, d.label]));
  const known = new Set(summary.rows.map((r) => r.id));
  const ordered = [
    ...summary.rows
      .map((r) => byId.get(r.id))
      .filter((f): f is FamilyView => !!f),
    // Families only the name rule knows (none at the committed snapshot).
    ...graph.families.filter((f) => !known.has(f.id)),
  ];
  const doc = familiesDocument();
  const dataById = new Map(doc.families.map((f) => [f.id, f]));
  const entries = datedEntries(doc);
  return ordered.map((family) => ({
    id: family.id,
    domain: family.domain,
    domainLabel: domainLabel.get(family.domain) ?? family.domain,
    family: family.label,
    kind: family.kind,
    versions: family.versions.map(versionWords).join("; "),
    release: releaseCell(
      dataById.get(family.id) ?? { id: family.id, label: family.label },
      entries,
    ),
    tracks: family.tracks.map((t) => t.label).join("; "),
    implementations: [
      ...new Set(family.implementations.map((i) => i.label)),
    ].join("; "),
    records: family.records.length,
    cohorts: family.counts.cohorts,
    reports: family.counts.reports,
    firstReported: family.dates.firstReported,
    lastReported: family.dates.lastReported,
    namedOnlyUndated: family.namedOnlyUndated,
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
export function familySearchEntries(
  graph: LineageGraph = lineageGraph(),
): FamilySearchEntry[] {
  const nodeLabel = new Map(
    graph.nodes.filter((n) => n.kind === "record").map((n) => [n.id, n.label]),
  );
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

/** A spreadsheet cell: a leading =, +, @ or - is escaped so no cell runs as a formula. */
export const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;

/** The CSV header, in the order the export writes it. */
export const FAMILIES_CSV_HEADER = [
  "Domain",
  "Family",
  "Kind",
  "Versions",
  "Release date",
  "Date status",
  "Earliest dated part",
  "Tracks",
  "Implementations",
  "Records",
  "Score cohorts",
  "Reports",
  "First named in a report",
  "Last named in a report",
];
/** The words a family named only in undated reports gets in place of a date. */
export const NAMED_ONLY_UNDATED = "Named only in an undated report";
export const FAMILIES_CSV_NAME = "unibench-benchmark-families.csv";

/** `unibench-benchmark-families.csv`. */
export function familiesCsv(rows: FamilyRow[]): string {
  return (
    [
      FAMILIES_CSV_HEADER,
      ...rows.map((row) => [
        row.domainLabel,
        row.family,
        row.kind,
        row.versions,
        row.release.date,
        row.release.status,
        row.release.earliest,
        row.tracks,
        row.implementations,
        row.records,
        row.cohorts,
        row.reports,
        row.firstReported ?? (row.namedOnlyUndated ? NAMED_ONLY_UNDATED : ""),
        row.lastReported ?? (row.namedOnlyUndated ? NAMED_ONLY_UNDATED : ""),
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
