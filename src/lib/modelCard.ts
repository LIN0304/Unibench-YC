/*
 * The Model Card contract: one pure function turns the checked-in evidence
 * into everything a card page shows for one identity.
 *
 * Every input arrives through ModelCardInputs (no JSON imports, no DOM, no
 * React), so the tests build all 81 cards in Node exactly as the app does.
 * The rules it keeps:
 * - a result is only ever compared inside its own report + evaluation;
 * - missing cells keep their kind and are never zero;
 * - a relation between identities (lineage, pricing reference, API alias)
 *   never moves a score or a price from one identity to another.
 */
import type {
  CardChapter,
  CardResult,
  CardRole,
  CardRoute,
  CardSource,
  CellState,
  Density,
  DomainRef,
  FamilyEdge,
  FamilyNode,
  Joint,
  LineageRelation,
  ModelCard,
  PricingSummary,
  PricingTier,
  RankEntry,
  RelationBasis,
  ReleaseDateState,
  ReviewRef,
  ScaleSpec,
} from "./modelCard.types";
import type {
  FrontierModel,
  ScoreBenchmark,
  ScoreObservation,
  ScoreSource,
} from "./modelScores";
import {
  cellState,
  cellStateLabel,
  cohortIndex,
  cohortKey,
  competitionRank,
  jointBetween,
  scaleFor,
} from "./cohort";
import { splitIdentityName } from "./identityName";

/* ------------------------------ input shapes ----------------------------- */

/** A score source plus the capture fields the JSON keeps. */
export type CardSourceInput = ScoreSource & {
  rawPath?: string;
  sha256?: string;
};
/** A benchmark plus the protocol most bundles record. */
export type CardBenchmark = ScoreBenchmark & { protocol?: string };
/** An observation plus the coordinates the OpenAI and DeepSeek files keep. */
export type CardObservation = ScoreObservation & {
  reportedBenchmarkLabel?: string;
  reportedCell?: string;
  sourceTable?: string;
  sourceRow?: number;
  sourceColumn?: number;
  sourceLine?: number;
};

export interface RegistryEntry {
  id: string;
  name: string;
  provider: string;
  releasedAt: string | null;
  status: string;
  sourceUrl: string;
  sourceTitle: string;
  verifiedAt: string;
  scoreModelIds: string[];
  notes: string;
  releaseDateSourceUrl?: string | null;
}

export interface PricingEntry {
  modelId: string;
  modelName: string;
  provider: string;
  currency: string;
  unit: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  priceStatus: "verified" | "unavailable" | "not-published";
  sourceId: string;
  sourceUrl: string;
  verifiedAt: string;
  conditions: string;
  tiers: PricingTier[];
  verificationMethod: string;
  stale: boolean;
  freshness: {
    status: string;
    checkedAt: string;
    lastSuccessAt: string;
    scope?: string;
  };
  pricingReferenceModelId?: string;
}

export interface AuditEntry {
  modelId: string;
  role: Exclude<CardRole, "registry-only">;
  registryId: string | null;
  releaseMetadataVerified: boolean;
  notes: string;
  sourceIds: string[];
  apiLifecycle?: string;
  lifecycleSourceUrl?: string;
  earlierAnnouncementUrl?: string;
}

export interface CatalogRef {
  id: string;
  name: string;
  primaryDomain: string;
  domains: string[];
  leaves: string[];
}

export interface ReviewResolutionRef {
  status: "reviewed" | "related-review" | "unreviewed" | "unknown";
  applicable: ReviewRef[];
  related: { review: ReviewRef; relation: string; rationale: string }[];
}

/** The curated relations; every other relation is derived from records. */
export type CuratedRelation = Exclude<
  LineageRelation,
  "harness-configuration-of" | "pricing-reference" | "api-lifecycle-alias"
>;
export interface LineageLink {
  from: string;
  to: string;
  relation: CuratedRelation;
  evidence: string;
}
export interface CardCuration {
  schemaVersion: 1;
  lineage: LineageLink[];
  /** Who published each report, as a model provider string (or null). */
  sourcePublishers: Record<string, string | null>;
}

export interface ModelCardInputs {
  sources: CardSourceInput[];
  models: FrontierModel[];
  benchmarks: CardBenchmark[];
  observations: CardObservation[];
  registry: RegistryEntry[];
  /** Whether this model is ranked and other cards lead to it; without it, all are. */
  offers?: (id: string) => boolean;
  pricing: PricingEntry[];
  audit: AuditEntry[];
  /** Ontology capabilities in their fixed order. */
  domains: DomainRef[];
  catalog: (catalogId: string) => CatalogRef | undefined;
  reviews: (catalogId: string) => ReviewResolutionRef;
  curation: CardCuration;
}

/* ------------------------------- constants ------------------------------- */

export const HEADLINE_CAPTION =
  "Chosen by comparison size: in each capability, the result its report compares with the most other models. Not the best five.";

const CURATED_RELATIONS: CuratedRelation[] = [
  "base-checkpoint-of",
  "dated-snapshot-of",
  "preview-of",
  "variant-of",
  "reduced-safeguards-configuration-of",
  "successor-version-of",
];

const RELATION_LABEL: Record<LineageRelation, string> = {
  "harness-configuration-of": "harness configuration of",
  "base-checkpoint-of": "base checkpoint of",
  "dated-snapshot-of": "dated snapshot of",
  "preview-of": "preview of",
  "variant-of": "variant of",
  "reduced-safeguards-configuration-of": "reduced-safeguards configuration of",
  "successor-version-of": "successor version of",
  "pricing-reference": "refers to the token rates of",
  "api-lifecycle-alias": "API alias now routes to",
};

const BASIS_LABEL: Record<RelationBasis, string> = {
  "release-registry": "Release registry",
  "pricing-reference": "Pricing ledger",
  "api-lifecycle": "API docs",
  "curated-lineage": "Curated lineage",
};

const FALLBACK_DOMAIN_COLOR = "#998e84";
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

/** "2026-07-09" or an ISO timestamp → "9 Jul 2026" (no locale, no zone). */
export function cardDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** "Source column: X." labels in frontier.json carry the reported name. */
function reportedLabel(o: CardObservation): string | null {
  const label =
    o.reportedModelLabel ||
    /^Source column: ([\s\S]*?)\.(?:\s|$)/.exec(o.conditions)?.[1] ||
    "";
  const clean = label.replace(/\s+/g, " ").trim();
  return clean || null;
}

/** Evaluation names match across reports only by their base name. */
const normalizedEvaluation = (name: string) =>
  name
    .split(" · ")[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const byText = (a: string, b: string) => a.localeCompare(b);

/* ----------------------------- derived index ----------------------------- */

interface PagerEntry {
  id: string;
  name: string;
  provider: string;
  registryOnly: boolean;
}

interface Derived {
  modelById: Map<string, FrontierModel>;
  sourceById: Map<string, CardSourceInput>;
  benchById: Map<string, CardBenchmark>;
  domainById: Map<string, DomainRef>;
  domainRank: Map<string, number>;
  cohorts: Map<string, CardObservation[]>;
  inputIndex: Map<string, number>;
  rowsByModel: Map<string, CardObservation[]>;
  pricingById: Map<string, PricingEntry>;
  auditById: Map<string, AuditEntry>;
  registryByScoreId: Map<string, RegistryEntry>;
  registryOnlyById: Map<string, RegistryEntry>;
  /** Sources with at least one cell for any identity. */
  sourcesWithCells: Set<string>;
  /** Sources where every observation records its table. */
  tableSources: Set<string>;
  /** `${sourceId}|${table}` → row key → evaluations printed in that row. */
  tableRows: Map<string, Map<string, Set<string>>>;
  edges: FamilyEdge[];
  neighbours: Map<string, Set<string>>;
  pager: PagerEntry[];
  /** Whether other cards may lead to this model. */
  offers: (id: string) => boolean;
  scales: Map<string, ScaleSpec>;
  catalog: Map<string, CatalogRef | undefined>;
  reviews: Map<string, ReviewResolutionRef>;
}

const derivedCache = new WeakMap<ModelCardInputs, Derived>();

const rowKey = (o: CardObservation) =>
  o.sourceRow !== undefined ? `row:${o.sourceRow}` : `eval:${o.benchmarkId}`;

function derive(inputs: ModelCardInputs): Derived {
  const cached = derivedCache.get(inputs);
  if (cached) return cached;
  const modelById = new Map(inputs.models.map((m) => [m.id, m]));
  const inputIndex = new Map(inputs.observations.map((o, i) => [o.id, i]));
  const rowsByModel = new Map<string, CardObservation[]>();
  for (const o of inputs.observations) {
    const list = rowsByModel.get(o.modelId);
    if (list) list.push(o);
    else rowsByModel.set(o.modelId, [o]);
  }
  const registryByScoreId = new Map<string, RegistryEntry>();
  const registryOnlyById = new Map<string, RegistryEntry>();
  for (const entry of inputs.registry) {
    for (const id of entry.scoreModelIds)
      if (!registryByScoreId.has(id)) registryByScoreId.set(id, entry);
    if (!entry.scoreModelIds.length && !modelById.has(entry.id))
      registryOnlyById.set(entry.id, entry);
  }

  // A grid is "recorded" only when the source keeps every cell's table.
  const sourceTables = new Map<string, boolean>();
  const tableRows = new Map<string, Map<string, Set<string>>>();
  for (const o of inputs.observations) {
    const recorded = o.sourceTable !== undefined;
    sourceTables.set(
      o.sourceId,
      (sourceTables.get(o.sourceId) ?? true) && recorded,
    );
    if (!recorded) continue;
    const gridKey = `${o.sourceId}|${o.sourceTable}`;
    const rows = tableRows.get(gridKey) ?? new Map<string, Set<string>>();
    tableRows.set(gridKey, rows);
    const evaluations = rows.get(rowKey(o)) ?? new Set<string>();
    rows.set(rowKey(o), evaluations);
    evaluations.add(o.benchmarkId);
  }
  const tableSources = new Set(
    [...sourceTables].filter(([, all]) => all).map(([id]) => id),
  );

  const { edges, neighbours } = familyEdges(inputs, modelById);

  // Provider, then name (the frontierModels sort); registry-only releases
  // follow their provider's scored identities.
  const pager: PagerEntry[] = [
    ...inputs.models.map((m) => ({
      id: m.id,
      name: m.name,
      provider: m.provider,
      registryOnly: false,
    })),
    ...[...registryOnlyById.values()].map((r) => ({
      id: r.id,
      name: r.name,
      provider: r.provider,
      registryOnly: true,
    })),
  ].sort(
    (a, b) =>
      a.provider.localeCompare(b.provider) ||
      Number(a.registryOnly) - Number(b.registryOnly) ||
      a.name.localeCompare(b.name),
  );

  const derived: Derived = {
    modelById,
    sourceById: new Map(inputs.sources.map((s) => [s.id, s])),
    benchById: new Map(inputs.benchmarks.map((b) => [b.id, b])),
    domainById: new Map(inputs.domains.map((d) => [d.id, d])),
    domainRank: new Map(inputs.domains.map((d, i) => [d.id, i])),
    cohorts: cohortIndex(
      inputs.offers
        ? inputs.observations.filter((o) => inputs.offers!(o.modelId))
        : inputs.observations,
    ) as Map<string, CardObservation[]>,
    inputIndex,
    rowsByModel,
    pricingById: new Map(inputs.pricing.map((p) => [p.modelId, p])),
    auditById: new Map(inputs.audit.map((a) => [a.modelId, a])),
    registryByScoreId,
    registryOnlyById,
    sourcesWithCells: new Set(sourceTables.keys()),
    tableSources,
    tableRows,
    edges,
    neighbours,
    pager,
    offers: inputs.offers ?? (() => true),
    scales: new Map(),
    catalog: new Map(),
    reviews: new Map(),
  };
  derivedCache.set(inputs, derived);
  return derived;
}

/* ------------------------------ relations ------------------------------- */

function lifecycleWords(status: string, target: string) {
  if (status.startsWith("retired-alias"))
    return {
      label: `Retired alias: routes to ${target}`,
      edge: "API alias now routes to",
    };
  if (status.startsWith("continued-service"))
    return {
      label: `Still served in the current pricing docs; a reroute to ${target} was announced`,
      edge: "reroute announced to (still served)",
    };
  const words = status.replace(/-/g, " ");
  return {
    label: words.charAt(0).toUpperCase() + words.slice(1),
    edge: RELATION_LABEL["api-lifecycle-alias"],
  };
}

/** The identity an API lifecycle note points at, found by its source URL. */
function lifecycleTarget(
  audit: AuditEntry,
  inputs: ModelCardInputs,
  modelById: Map<string, FrontierModel>,
): string | null {
  const urls = [audit.lifecycleSourceUrl, audit.earlierAnnouncementUrl].filter(
    (url): url is string => Boolean(url),
  );
  const entry = inputs.registry.find(
    (r) =>
      r.id !== audit.modelId &&
      modelById.has(r.id) &&
      urls.some((url) => url === r.sourceUrl || url === r.releaseDateSourceUrl),
  );
  return entry?.id ?? null;
}

function familyEdges(
  inputs: ModelCardInputs,
  modelById: Map<string, FrontierModel>,
) {
  const edges: FamilyEdge[] = [];
  const seen = new Set<string>();
  const push = (
    from: string,
    to: string,
    relation: LineageRelation,
    basis: RelationBasis,
    label = RELATION_LABEL[relation],
  ) => {
    const key = `${from}|${to}|${relation}`;
    if (from === to || seen.has(key)) return;
    if (!modelById.has(from) || !modelById.has(to)) return;
    seen.add(key);
    edges.push({
      from,
      to,
      relation,
      basis,
      label,
      basisLabel: BASIS_LABEL[basis],
    });
  };
  // 1. Release registry: the other members of a release group are its
  //    separately identified configurations (the eight V4.1 Flash harnesses).
  for (const entry of inputs.registry)
    if (entry.scoreModelIds.includes(entry.id))
      for (const id of entry.scoreModelIds)
        push(id, entry.id, "harness-configuration-of", "release-registry");
  // 2. Pricing ledger: a reference is shown, never inherited.
  for (const price of inputs.pricing)
    if (price.pricingReferenceModelId)
      push(
        price.modelId,
        price.pricingReferenceModelId,
        "pricing-reference",
        "pricing-reference",
      );
  // 3. API lifecycle notes from the freshness audit.
  for (const audit of inputs.audit) {
    if (!audit.apiLifecycle) continue;
    const target = lifecycleTarget(audit, inputs, modelById);
    if (!target) continue;
    const words = lifecycleWords(
      audit.apiLifecycle,
      shortName(modelById.get(target)!),
    );
    push(
      audit.modelId,
      target,
      "api-lifecycle-alias",
      "api-lifecycle",
      words.edge,
    );
  }
  // 4. Curated lineage, reviewed by hand; never inferred from ids.
  for (const link of inputs.curation.lineage)
    push(link.from, link.to, link.relation, "curated-lineage");
  const neighbours = new Map<string, Set<string>>();
  for (const edge of edges) {
    for (const [a, b] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      const set = neighbours.get(a) ?? new Set<string>();
      set.add(b);
      neighbours.set(a, set);
    }
  }
  return { edges, neighbours };
}

/** "DeepSeek V4.1 Flash" → "V4.1 Flash" when the provider leads the name. */
function shortName(model: { name: string; provider: string }) {
  return model.name.startsWith(`${model.provider} `)
    ? model.name.slice(model.provider.length + 1)
    : model.name;
}

/* ------------------------------- routing -------------------------------- */

export function resolveCardRoute(
  id: string,
  inputs: ModelCardInputs,
): CardRoute {
  const derived = derive(inputs);
  if (derived.modelById.has(id)) return { kind: "identity", modelId: id };
  if (derived.registryOnlyById.has(id))
    return { kind: "registry-only", registryId: id };
  return { kind: "unknown", id };
}

/* ------------------------------ curation -------------------------------- */

/**
 * Problems in the curated file: unknown ids, self-links, unknown relations,
 * missing evidence, duplicate links, cycles, and publishers that are not a
 * model provider. An empty list means the file can be trusted.
 */
export function validateCardCuration(
  curation: CardCuration,
  inputs: Pick<ModelCardInputs, "models" | "sources">,
): string[] {
  const problems: string[] = [];
  if (curation.schemaVersion !== 1)
    problems.push(`Unknown curation schema version ${curation.schemaVersion}`);
  const ids = new Set(inputs.models.map((m) => m.id));
  const seen = new Set<string>();
  const next = new Map<string, string[]>();
  for (const link of curation.lineage) {
    const name = `${link.from} → ${link.to}`;
    if (!ids.has(link.from)) problems.push(`Unknown lineage id ${link.from}`);
    if (!ids.has(link.to)) problems.push(`Unknown lineage id ${link.to}`);
    if (link.from === link.to) problems.push(`Self-link ${name}`);
    if (!CURATED_RELATIONS.includes(link.relation))
      problems.push(`Unknown relation ${link.relation} on ${name}`);
    if (!link.evidence?.trim()) problems.push(`No evidence for ${name}`);
    const key = `${link.from}|${link.to}`;
    if (seen.has(key)) problems.push(`Duplicate link ${name}`);
    seen.add(key);
    if (link.from !== link.to)
      next.set(link.from, [...(next.get(link.from) ?? []), link.to]);
  }
  // Depth-first search for a directed cycle.
  const state = new Map<string, "open" | "done">();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "open") {
      problems.push(`Lineage cycle ${[...path, id].join(" → ")}`);
      return;
    }
    state.set(id, "open");
    for (const to of next.get(id) ?? []) visit(to, [...path, id]);
    state.set(id, "done");
  };
  for (const id of next.keys()) visit(id, []);
  const sources = new Set(inputs.sources.map((s) => s.id));
  const providers = new Set(inputs.models.map((m) => m.provider));
  for (const [sourceId, publisher] of Object.entries(
    curation.sourcePublishers,
  )) {
    if (!sources.has(sourceId))
      problems.push(`Unknown publisher source ${sourceId}`);
    if (publisher !== null && !providers.has(publisher))
      problems.push(`Publisher ${publisher} is not a model provider`);
  }
  return problems;
}

/* ------------------------------- helpers -------------------------------- */

function domainRef(derived: Derived, id: string): DomainRef {
  return (
    derived.domainById.get(id) ?? {
      id,
      label: id,
      shortLabel: id,
      color: FALLBACK_DOMAIN_COLOR,
    }
  );
}

const domainOrderOf = (derived: Derived, id: string) =>
  derived.domainRank.get(id) ?? Number.MAX_SAFE_INTEGER;

function catalogRef(
  derived: Derived,
  inputs: ModelCardInputs,
  catalogId: string,
) {
  if (!derived.catalog.has(catalogId))
    derived.catalog.set(catalogId, inputs.catalog(catalogId));
  return derived.catalog.get(catalogId);
}

function reviewResolution(
  derived: Derived,
  inputs: ModelCardInputs,
  catalogId: string,
) {
  let resolution = derived.reviews.get(catalogId);
  if (!resolution) {
    resolution = inputs.reviews(catalogId);
    derived.reviews.set(catalogId, resolution);
  }
  return resolution;
}

function cohortScale(derived: Derived, o: CardObservation, b: CardBenchmark) {
  const key = cohortKey(o.sourceId, o.benchmarkId);
  let scale = derived.scales.get(key);
  if (!scale) {
    const values = (derived.cohorts.get(key) ?? [])
      .map((x) => x.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    scale = scaleFor(b.unit, b.direction, values);
    derived.scales.set(key, scale);
  }
  return scale;
}

/** Report order inside a chapter: dated newest first, then undated by name. */
function compareReports(a: CardSourceInput, b: CardSourceInput) {
  if (a.publishedAt && b.publishedAt)
    return (
      b.publishedAt.localeCompare(a.publishedAt) ||
      byText(a.name, b.name) ||
      byText(a.id, b.id)
    );
  if (a.publishedAt) return -1;
  if (b.publishedAt) return 1;
  return byText(a.name, b.name) || byText(a.id, b.id);
}

/** Source numbers [n]: dated ascending, then undated by name. */
function compareSourceNumbers(a: CardSourceInput, b: CardSourceInput) {
  if (a.publishedAt && b.publishedAt)
    return (
      a.publishedAt.localeCompare(b.publishedAt) ||
      byText(a.name, b.name) ||
      byText(a.id, b.id)
    );
  if (a.publishedAt) return -1;
  if (b.publishedAt) return 1;
  return byText(a.name, b.name) || byText(a.id, b.id);
}

/* ---------------------------- headline picks ----------------------------- */

/**
 * The declared "comparison size" rule: per capability, the numeric result
 * whose report compares it with the most models; then the largest cohorts
 * first, in ontology order, at most five. Never the best values.
 */
export function headlinePicks(
  results: CardResult[],
  domainOrder: string[],
): CardResult[] {
  const rank = (domain: string) => {
    const i = domainOrder.indexOf(domain);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const tieBreak = (a: CardResult, b: CardResult) => {
    if (a.date !== b.date) {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return b.date.localeCompare(a.date);
    }
    return (
      a.reportOrder - b.reportOrder ||
      byText(a.evaluation.name, b.evaluation.name) ||
      byText(a.sourceId, b.sourceId) ||
      byText(a.observationId, b.observationId)
    );
  };
  const best = new Map<string, CardResult>();
  for (const result of results) {
    if (result.state !== "numeric" || !result.rank?.rankable) continue;
    const domain = result.evaluation.domain;
    const current = best.get(domain);
    if (
      !current ||
      result.rank.cohortSize > current.rank!.cohortSize ||
      (result.rank.cohortSize === current.rank!.cohortSize &&
        tieBreak(result, current) < 0)
    )
      best.set(domain, result);
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        b.rank!.cohortSize - a.rank!.cohortSize ||
        rank(a.evaluation.domain) - rank(b.evaluation.domain),
    )
    .slice(0, 5);
}

/* ------------------------------- pricing -------------------------------- */

const NOT_IN_LEDGER: PricingSummary = {
  state: "not-in-ledger",
  currency: null,
  unit: null,
  standard: null,
  tiers: [],
  conditions: null,
  sourceUrl: null,
  verifiedAt: null,
  verificationMethod: null,
  freshness: null,
  stale: null,
  snapshotDate: "2026-09-12",
  reference: null,
};

function pricingSummary(
  derived: Derived,
  id: string,
  nameOf: (id: string) => string,
): PricingSummary {
  const price = derived.pricingById.get(id);
  if (!price) return { ...NOT_IN_LEDGER, tiers: [] };
  const referenceId = price.pricingReferenceModelId;
  return {
    state: price.priceStatus,
    currency: price.currency,
    unit: price.unit,
    // Top-level rates exist only when the exact identity's rate is verified.
    standard:
      price.priceStatus === "verified"
        ? {
            input: price.input,
            cachedInput: price.cachedInput,
            output: price.output,
          }
        : null,
    tiers: price.tiers.map((tier) => ({ ...tier })),
    conditions: price.conditions,
    sourceUrl: price.sourceUrl,
    verifiedAt: price.verifiedAt,
    verificationMethod: price.verificationMethod,
    freshness: {
      status: price.freshness.status,
      checkedAt: price.freshness.checkedAt,
      lastSuccessAt: price.freshness.lastSuccessAt,
    },
    stale: price.stale,
    snapshotDate: "2026-09-12",
    // The reference names another identity and its state, never its digits.
    reference: referenceId
      ? {
          modelId: referenceId,
          name: nameOf(referenceId),
          state:
            derived.pricingById.get(referenceId)?.priceStatus ??
            "not-in-ledger",
        }
      : null,
  };
}

/* ------------------------------- builder -------------------------------- */

function densityFor(numeric: number, cells: number): Density {
  if (numeric >= 13) return "instrument";
  if (numeric >= 4) return "compact";
  if (numeric >= 1) return "specimen";
  return cells ? "plotted" : "registered";
}

function deckFor(
  name: string,
  totalReports: number,
  sources: CardSource[],
  cells: number,
  numeric: number,
  domains: number,
): string {
  const withCells = sources.filter((s) => s.cells > 0);
  if (!withCells.length) {
    // A report listed here with no cell is still about this identity (its
    // registry entry cites it), so "no report includes it" would contradict
    // the card's own Sources list. Name those reports instead.
    if (!sources.length)
      return `${name} has no imported benchmark results: no report in this snapshot includes it.`;
    const quoted = (list: CardSource[]) => {
      const names = list.map((s) => `“${s.source.name}”`);
      return names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    };
    // "Retrieved" is the report's recorded status; a report without it is
    // only known to have no cell here, so it is not said to publish none.
    const verb = (list: CardSource[], retrieved: boolean) =>
      retrieved
        ? list.length === 1
          ? "was retrieved and publishes no scores"
          : "were retrieved and publish no scores"
        : list.length === 1
          ? "has no imported score"
          : "have no imported score";
    if (sources.length === 1)
      return `${name} has no imported benchmark results: the one report about it in this snapshot, ${quoted(
        sources,
      )}, ${verb(sources, sources[0].status === "retrieved-no-scores")}.`;
    const retrieved = sources.filter((s) => s.status === "retrieved-no-scores");
    const other = sources.filter((s) => s.status !== "retrieved-no-scores");
    const clauses = [
      retrieved.length ? `${quoted(retrieved)} ${verb(retrieved, true)}` : "",
      other.length ? `${quoted(other)} ${verb(other, false)}` : "",
    ].filter(Boolean);
    return `${name} has no imported benchmark results. Of the ${sources.length} reports about it in this snapshot, ${clauses.join("; ")}.`;
  }
  const dated = withCells
    .filter((s) => s.dated)
    .map((s) => s.source.publishedAt!)
    .sort();
  const undated = withCells.length - dated.length;
  const first = cardDate(dated[0] ?? "");
  const last = cardDate(dated.at(-1) ?? "");
  let where: string;
  if (withCells.length === 1)
    where = `${name} appears in 1 of ${totalReports} reports, ${
      dated.length ? `published ${first}` : "undated"
    }.`;
  else {
    const clauses: string[] = [];
    if (dated.length)
      clauses.push(
        dated.length === 1
          ? `1 dated, ${first}`
          : first === last
            ? `${dated.length} dated, all ${first}`
            : `${dated.length} dated, ${first} to ${last}`,
      );
    if (undated) clauses.push(`${undated} undated`);
    where = `${name} appears in ${withCells.length} of ${totalReports} reports: ${clauses.join(", and ")}.`;
  }
  const capabilities = plural(domains, "capability", "capabilities");
  const numbers = numeric
    ? `${numeric} of ${plural(cells, "cell")} ${numeric === 1 ? "is" : "are"} numeric, across ${capabilities}.`
    : `Its ${plural(cells, "cell")}, in ${capabilities}, ${
        cells === 1 ? "carries" : "carry"
      } no number.`;
  return [
    where,
    numbers,
    numeric
      ? "Each result is compared only with the other models in the same report and evaluation."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function stateCounts(states: CellState[]) {
  let numeric = 0,
    notReported = 0,
    unlabeled = 0,
    notApplicable = 0;
  for (const state of states) {
    if (state === "numeric") numeric++;
    else if (state === "not-reported") notReported++;
    else if (state === "unlabeled-chart-point") unlabeled++;
    else notApplicable++;
  }
  return {
    numeric,
    nonnumeric: states.length - numeric,
    notReported,
    unlabeled,
    notApplicable,
  };
}

interface Pieces {
  id: string;
  name: string;
  provider: string;
  role: CardRole;
}

function familyFor(derived: Derived, current: Pieces) {
  const component = new Set([current.id]);
  const queue = [current.id];
  while (queue.length) {
    const id = queue.shift()!;
    for (const next of derived.neighbours.get(id) ?? [])
      if (!component.has(next) && derived.offers(next)) {
        component.add(next);
        queue.push(next);
      }
  }
  const numericOf = (id: string) =>
    (derived.rowsByModel.get(id) ?? []).filter(
      (o) => cellState(o) === "numeric",
    ).length;
  const roleOf = (id: string): CardRole =>
    derived.registryOnlyById.has(id)
      ? "registry-only"
      : (derived.auditById.get(id)?.role ??
        (derived.registryByScoreId.has(id)
          ? "current-registry"
          : "historical-comparator"));
  const nodes: FamilyNode[] = derived.pager
    .filter((entry) => component.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      provider: entry.provider,
      role: entry.id === current.id ? current.role : roleOf(entry.id),
      numeric: numericOf(entry.id),
      cells: derived.rowsByModel.get(entry.id)?.length ?? 0,
      current: entry.id === current.id,
    }));
  const edges = derived.edges.filter(
    (edge) => component.has(edge.from) && component.has(edge.to),
  );
  const providerIndex = derived.pager
    .filter(
      (entry) =>
        entry.provider === current.provider &&
        entry.id !== current.id &&
        derived.offers(entry.id),
    )
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      numeric: numericOf(entry.id),
    }));
  return { nodes, edges, providerIndex };
}

function pagerFor(derived: Derived, current: Pieces) {
  const scope = derived.pager.filter(
    (e) =>
      e.provider === current.provider &&
      (e.id === current.id || derived.offers(e.id)),
  );
  const at = scope.findIndex((e) => e.id === current.id);
  const link = (e: PagerEntry | undefined) =>
    e ? { id: e.id, name: e.name } : null;
  return {
    previous: at > 0 ? link(scope[at - 1]) : null,
    next: at >= 0 ? link(scope[at + 1]) : null,
    scope: current.provider,
  };
}

function buildRegistryOnly(
  derived: Derived,
  inputs: ModelCardInputs,
  entry: RegistryEntry,
): ModelCard {
  const pieces: Pieces = {
    id: entry.id,
    name: entry.name,
    provider: entry.provider,
    role: "registry-only",
  };
  const verified = Boolean(entry.releasedAt && entry.verifiedAt);
  return {
    route: "registry-only",
    identity: {
      id: entry.id,
      name: entry.name,
      nameParts: splitIdentityName(entry.name),
      provider: entry.provider,
      role: "registry-only",
      aliases: [],
      auditNote: entry.notes || null,
      apiLifecycle: null,
    },
    release: {
      state: !entry.releasedAt
        ? "not-established"
        : verified
          ? "verified"
          : "recorded-unverified",
      releasedAt: entry.releasedAt,
      sourceUrl: entry.releaseDateSourceUrl ?? entry.sourceUrl ?? null,
      verifiedAt: verified ? entry.verifiedAt : null,
      recordedIn: null,
      registry: {
        id: entry.id,
        sourceUrl: entry.sourceUrl,
        sourceTitle: entry.sourceTitle,
        verifiedAt: entry.verifiedAt,
        notes: entry.notes,
      },
    },
    density: "registry-only",
    showNumeral: false,
    coverage: {
      cells: 0,
      numeric: 0,
      nonnumeric: 0,
      notReported: 0,
      unlabeled: 0,
      notApplicable: 0,
      absentPairs: null,
      reports: 0,
      datedReports: 0,
      undatedReports: 0,
      evaluations: 0,
      domains: 0,
      units: [],
      rankable: 0,
      singleton: 0,
      reviewedApplicable: 0,
      reviewedRelatedOnly: 0,
    },
    deck: `${entry.name} is in the release registry (verified ${cardDate(
      entry.verifiedAt,
    )}). No benchmark observations or rates are imported for it.`,
    sources: [],
    chapters: [],
    notEvaluatedIn: inputs.domains.map((d) => domainRef(derived, d.id)),
    headline: { rule: "comparison-size", caption: HEADLINE_CAPTION, picks: [] },
    family: familyFor(derived, pieces),
    pricing: { ...NOT_IN_LEDGER, tiers: [] },
    reviews: [],
    coverageMatrix: { domains: [], rows: [] },
    pager: pagerFor(derived, pieces),
  };
}

export function buildModelCard(
  route: Exclude<CardRoute, { kind: "unknown" }>,
  inputs: ModelCardInputs,
): ModelCard {
  const derived = derive(inputs);
  if (route.kind === "registry-only") {
    const entry = derived.registryOnlyById.get(route.registryId);
    if (!entry) throw new Error(`No registry-only release ${route.registryId}`);
    return buildRegistryOnly(derived, inputs, entry);
  }
  const model = derived.modelById.get(route.modelId);
  if (!model) throw new Error(`No score identity ${route.modelId}`);
  const id = model.id;
  const provider = model.provider;
  const audit = derived.auditById.get(id) ?? null;
  const registry = derived.registryByScoreId.get(id) ?? null;
  const role: CardRole =
    audit?.role ?? (registry ? "current-registry" : "historical-comparator");
  const pieces: Pieces = { id, name: model.name, provider, role };
  const nameOf = (modelId: string) =>
    derived.modelById.get(modelId)?.name ??
    derived.registryOnlyById.get(modelId)?.name ??
    modelId;
  const publisherOf = (sourceId: string) =>
    inputs.curation.sourcePublishers[sourceId] ?? null;
  const rows = derived.rowsByModel.get(id) ?? [];

  /* ---- sources: every report with a cell, plus a report with no scores
         that this identity's registry entry cites by URL ---- */
  const sourceIds = [...new Set(rows.map((o) => o.sourceId))];
  if (registry)
    for (const source of inputs.sources)
      if (
        !sourceIds.includes(source.id) &&
        !derived.sourcesWithCells.has(source.id) &&
        (source.url === registry.sourceUrl ||
          source.url === registry.releaseDateSourceUrl)
      )
        sourceIds.push(source.id);
  const orderedSources = sourceIds
    .map((sid) => derived.sourceById.get(sid))
    .filter((s): s is CardSourceInput => Boolean(s))
    .sort(compareSourceNumbers);
  const numberOf = new Map(orderedSources.map((s, i) => [s.id, i + 1]));

  // Absent pairs, only where the report records its table grid: the
  // evaluations printed in rows of this identity's tables where it has no
  // cell at all. Paired cells split into two evaluations are one position.
  // A comparator column (Sol in DeepSeek's table) is as recorded as the
  // publisher's own, so it gets the same count, never "Grid not recorded".
  const absentFor = (sourceId: string, mine: CardObservation[]) => {
    const byDomain = new Map<string, number>();
    let total = 0;
    const tables = new Set(mine.map((o) => o.sourceTable!));
    for (const table of tables) {
      const grid = derived.tableRows.get(`${sourceId}|${table}`);
      if (!grid) continue;
      const printed = new Set(
        mine.filter((o) => o.sourceTable === table).map(rowKey),
      );
      for (const [key, evaluations] of grid) {
        if (printed.has(key)) continue;
        // One printed row is one absence, however many evaluations the
        // import split it into (HLE's full set and text-only subset). It is
        // filed under a single capability, the earliest in the ontology,
        // so a report's capability cells add up to its total.
        total++;
        const [domain] = [...evaluations]
          .map((b) => derived.benchById.get(b)?.domain ?? "")
          .sort(
            (a, b) =>
              domainOrderOf(derived, a) - domainOrderOf(derived, b) ||
              byText(a, b),
          );
        byDomain.set(domain, (byDomain.get(domain) ?? 0) + 1);
      }
    }
    return { total, byDomain };
  };

  const absentBySource = new Map<string, ReturnType<typeof absentFor>>();
  const sources: CardSource[] = orderedSources.map((source) => {
    const mine = rows.filter((o) => o.sourceId === source.id);
    const counts = stateCounts(mine.map(cellState));
    const table = derived.tableSources.has(source.id) && mine.length > 0;
    const absent = table ? absentFor(source.id, mine) : null;
    if (absent) absentBySource.set(source.id, absent);
    const publisher = publisherOf(source.id);
    return {
      number: numberOf.get(source.id)!,
      source,
      publisher,
      ownProvider: publisher === provider,
      dated: source.publishedAt !== null,
      cells: mine.length,
      numeric: counts.numeric,
      notReported: counts.notReported,
      unlabeled: counts.unlabeled,
      notApplicable: counts.notApplicable,
      gridScope: table ? "table" : "not-recorded",
      absentPairs: absent ? absent.total : null,
      reportedAs: [
        ...new Set(
          mine.map(reportedLabel).filter((l): l is string => Boolean(l)),
        ),
      ],
      status: source.status ?? null,
    };
  });

  /* ---- results ---- */
  const byEvaluation = new Map<string, CardObservation[]>();
  for (const o of rows) {
    const b = derived.benchById.get(o.benchmarkId);
    if (!b) continue;
    const key = normalizedEvaluation(b.name);
    byEvaluation.set(key, [...(byEvaluation.get(key) ?? []), o]);
  }
  const results: CardResult[] = rows.map((o) => {
    const b = derived.benchById.get(o.benchmarkId);
    if (!b) throw new Error(`Unknown benchmark ${o.benchmarkId}`);
    const state = cellState(o);
    const catalog = b.catalogIds
      .map((c) => catalogRef(derived, inputs, c))
      .filter((c): c is CatalogRef => Boolean(c));
    const resolutions = b.catalogIds.map((c) =>
      reviewResolution(derived, inputs, c),
    );
    const applicable = [
      ...new Map(
        resolutions.flatMap((r) => r.applicable).map((r) => [r.id, r]),
      ).values(),
    ];
    const relatedCount = resolutions.reduce((n, r) => n + r.related.length, 0);
    const reviewStatus: CardResult["review"]["status"] = !b.catalogIds.length
      ? "no-catalog-link"
      : applicable.length
        ? "reviewed"
        : relatedCount
          ? "related-review"
          : resolutions.some((r) => r.status === "unknown")
            ? "unknown"
            : "unreviewed";
    const cohort = derived.cohorts.get(
      cohortKey(o.sourceId, o.benchmarkId),
    ) ?? [o];
    const rank: RankEntry | null =
      state === "numeric" ? competitionRank(o, cohort, b, nameOf) : null;
    const coords =
      o.sourceTable !== undefined ||
      o.sourceRow !== undefined ||
      o.sourceColumn !== undefined ||
      o.sourceLine !== undefined
        ? {
            ...(o.sourceTable !== undefined && { table: o.sourceTable }),
            ...(o.sourceRow !== undefined && { row: o.sourceRow }),
            ...(o.sourceColumn !== undefined && { column: o.sourceColumn }),
            ...(o.sourceLine !== undefined && { line: o.sourceLine }),
          }
        : null;
    const publisher = publisherOf(o.sourceId);
    return {
      observationId: o.id,
      sourceId: o.sourceId,
      sourceNumber: numberOf.get(o.sourceId)!,
      date: o.date,
      evaluation: b,
      state,
      stateLabel: cellStateLabel(state, o.displayValue),
      value: state === "numeric" ? o.value : null,
      displayValue: o.displayValue,
      isTrueZero: state === "numeric" && o.value === 0,
      conditions: o.conditions,
      reportedModelLabel: reportedLabel(o),
      reportedBenchmarkLabel: o.reportedBenchmarkLabel ?? null,
      sourceCoordinates: coords,
      reportOrder: o.sourceRow ?? o.sourceLine ?? derived.inputIndex.get(o.id)!,
      catalogLeaves: [...new Set(catalog.flatMap((c) => c.leaves))],
      domainAgreesWithCatalog: catalog.length
        ? catalog.every((c) => c.primaryDomain === b.domain)
        : null,
      review: { status: reviewStatus, applicable, relatedCount },
      rank,
      // Singletons and missing cells have no scale to share.
      scale:
        state === "numeric"
          ? cohortScale(derived, o, b)
          : scaleFor(b.unit, b.direction, []),
      joinTop: "break" as Joint,
      ownProviderReport: publisher !== null && publisher === provider,
      alsoReportedIn: (byEvaluation.get(normalizedEvaluation(b.name)) ?? [])
        .filter((x) => x.sourceId !== o.sourceId)
        .sort(
          (x, y) =>
            numberOf.get(x.sourceId)! - numberOf.get(y.sourceId)! ||
            derived.inputIndex.get(x.id)! - derived.inputIndex.get(y.id)!,
        )
        .map((x) => ({
          observationId: x.id,
          sourceId: x.sourceId,
          sourceNumber: numberOf.get(x.sourceId)!,
          unit: derived.benchById.get(x.benchmarkId)?.unit ?? "",
          displayValue: x.displayValue,
        })),
    };
  });

  /* ---- chapters: ontology order; inside, reports newest first, then the
         report's own order. Never by value. ---- */
  const byDomain = new Map<string, CardResult[]>();
  for (const r of results)
    byDomain.set(r.evaluation.domain, [
      ...(byDomain.get(r.evaluation.domain) ?? []),
      r,
    ]);
  let previous: CardResult | null = null;
  const chapters: CardChapter[] = [...byDomain.keys()]
    .sort(
      (a, b) =>
        domainOrderOf(derived, a) - domainOrderOf(derived, b) || byText(a, b),
    )
    .map((domain) => {
      const list = byDomain
        .get(domain)!
        .sort(
          (a, b) =>
            compareReports(
              derived.sourceById.get(a.sourceId)!,
              derived.sourceById.get(b.sourceId)!,
            ) ||
            a.reportOrder - b.reportOrder ||
            derived.inputIndex.get(a.observationId)! -
              derived.inputIndex.get(b.observationId)!,
        );
      // A chapter's first row joins the previous chapter's last row, so a
      // spine can run truthfully through a band seam.
      for (const result of list) {
        result.joinTop = jointBetween(
          previous
            ? { scaleKey: previous.scale.key, sourceId: previous.sourceId }
            : null,
          { scaleKey: result.scale.key, sourceId: result.sourceId },
        );
        previous = result;
      }
      const counts = stateCounts(list.map((r) => r.state));
      return {
        domain: domainRef(derived, domain),
        results: list,
        numeric: counts.numeric,
        nonnumeric: counts.nonnumeric,
        notReported: counts.notReported,
        unlabeled: counts.unlabeled,
        notApplicable: counts.notApplicable,
        reports: [...new Set(list.map((r) => r.sourceNumber))].sort(
          (a, b) => a - b,
        ),
        units: [
          ...new Set(
            list
              .filter((r) => r.state === "numeric")
              .map((r) => r.evaluation.unit),
          ),
        ],
        catalogLeaves: [
          ...new Set(list.flatMap((r) => r.catalogLeaves)),
        ].sort(),
      };
    });
  const chapterDomains = new Set(chapters.map((c) => c.domain.id));

  /* ---- coverage ---- */
  const counts = stateCounts(results.map((r) => r.state));
  const withCells = sources.filter((s) => s.cells > 0);
  const ranks = results
    .map((r) => r.rank)
    .filter((r): r is RankEntry => r !== null);
  // A card-level absence total is only a number when every report behind
  // the card records its grid; otherwise it would read as complete.
  const tableScoped = withCells.filter((s) => s.gridScope === "table");
  const absentPairs =
    withCells.length && tableScoped.length === withCells.length
      ? tableScoped.reduce((n, s) => n + (s.absentPairs ?? 0), 0)
      : null;
  const coverage: ModelCard["coverage"] = {
    cells: results.length,
    numeric: counts.numeric,
    nonnumeric: counts.nonnumeric,
    notReported: counts.notReported,
    unlabeled: counts.unlabeled,
    notApplicable: counts.notApplicable,
    absentPairs,
    reports: withCells.length,
    datedReports: withCells.filter((s) => s.dated).length,
    undatedReports: withCells.filter((s) => !s.dated).length,
    evaluations: new Set(rows.map((o) => o.benchmarkId)).size,
    domains: chapters.length,
    units: [
      ...new Set(
        results
          .filter((r) => r.state === "numeric")
          .map((r) => r.evaluation.unit),
      ),
    ].sort(byText),
    rankable: ranks.filter((r) => r.rankable).length,
    singleton: ranks.filter((r) => !r.rankable).length,
    reviewedApplicable: results.filter((r) => r.review.status === "reviewed")
      .length,
    reviewedRelatedOnly: results.filter(
      (r) => r.review.status === "related-review",
    ).length,
  };

  /* ---- identity ---- */
  const aliasSources = new Map<string, Set<number>>();
  for (const o of rows) {
    const label = reportedLabel(o);
    if (!label) continue;
    const set = aliasSources.get(label) ?? new Set<number>();
    set.add(numberOf.get(o.sourceId)!);
    aliasSources.set(label, set);
  }
  const aliases = [...aliasSources]
    .map(([label, numbers]) => ({
      label,
      sourceNumbers: [...numbers].sort((a, b) => a - b),
    }))
    .sort(
      (a, b) =>
        a.sourceNumbers[0] - b.sourceNumbers[0] || byText(a.label, b.label),
    );
  let apiLifecycle: ModelCard["identity"]["apiLifecycle"] = null;
  if (audit?.apiLifecycle) {
    const target = lifecycleTarget(audit, inputs, derived.modelById);
    const words = lifecycleWords(
      audit.apiLifecycle,
      target ? shortName(derived.modelById.get(target)!) : "another identity",
    );
    apiLifecycle = {
      status: audit.apiLifecycle,
      label: words.label,
      ...(audit.lifecycleSourceUrl && { sourceUrl: audit.lifecycleSourceUrl }),
    };
  }

  /* ---- release: a date is verified only by the registry or the audit ---- */
  const releasedAt = model.releasedAt ?? null;
  const verified = Boolean(
    releasedAt &&
      ((registry &&
        registry.releasedAt === releasedAt &&
        Boolean(registry.verifiedAt)) ||
        audit?.releaseMetadataVerified),
  );
  const releaseState: ReleaseDateState = !releasedAt
    ? "not-established"
    : verified
      ? "verified"
      : "recorded-unverified";

  /* ---- reviews, keyed by review and how it applies ---- */
  const reviewMap = new Map<
    string,
    {
      review: ReviewRef;
      applies: "applicable" | "related";
      observationIds: string[];
    }
  >();
  const addReview = (
    review: ReviewRef,
    applies: "applicable" | "related",
    observationId: string,
  ) => {
    const key = `${applies}|${review.id}`;
    const entry = reviewMap.get(key) ?? { review, applies, observationIds: [] };
    if (!entry.observationIds.includes(observationId))
      entry.observationIds.push(observationId);
    reviewMap.set(key, entry);
  };
  for (const r of results)
    for (const review of r.review.applicable)
      addReview(review, "applicable", r.observationId);
  for (const r of results) {
    const own = new Set(r.review.applicable.map((x) => x.id));
    for (const c of r.evaluation.catalogIds)
      for (const match of reviewResolution(derived, inputs, c).related)
        if (!own.has(match.review.id))
          addReview(match.review, "related", r.observationId);
  }

  /* ---- coverage matrix: reports × capabilities ---- */
  const matrixDomains = new Set(chapterDomains);
  for (const absent of absentBySource.values())
    for (const [domain, n] of absent.byDomain) if (n) matrixDomains.add(domain);
  const matrixDomainList = [...matrixDomains]
    .sort(
      (a, b) =>
        domainOrderOf(derived, a) - domainOrderOf(derived, b) || byText(a, b),
    )
    .map((d) => domainRef(derived, d));
  const matrixRows = withCells.map((s) => {
    const cells: ModelCard["coverageMatrix"]["rows"][number]["cells"] = {};
    const absent = absentBySource.get(s.source.id);
    for (const d of matrixDomainList) {
      const inCell = results.filter(
        (r) => r.sourceId === s.source.id && r.evaluation.domain === d.id,
      );
      const c = stateCounts(inCell.map((r) => r.state));
      cells[d.id] = {
        numeric: c.numeric,
        notReported: c.notReported,
        unlabeled: c.unlabeled,
        notApplicable: c.notApplicable,
        absent: absent ? (absent.byDomain.get(d.id) ?? 0) : null,
      };
    }
    return { sourceNumber: s.number, sourceId: s.source.id, cells };
  });

  const price = pricingSummary(derived, id, nameOf);
  return {
    route: "identity",
    identity: {
      id,
      name: model.name,
      nameParts: splitIdentityName(model.name),
      provider,
      role,
      aliases,
      auditNote: audit?.notes ?? null,
      apiLifecycle,
    },
    release: {
      state: releaseState,
      releasedAt,
      sourceUrl:
        model.releaseSourceUrl ?? registry?.releaseDateSourceUrl ?? null,
      verifiedAt: verified
        ? (registry?.verifiedAt ?? model.verifiedAt ?? null)
        : null,
      recordedIn:
        releaseState === "recorded-unverified" ? "score import" : null,
      registry: registry
        ? {
            id: registry.id,
            sourceUrl: registry.sourceUrl,
            sourceTitle: registry.sourceTitle,
            verifiedAt: registry.verifiedAt,
            notes: registry.notes,
          }
        : null,
    },
    density: densityFor(counts.numeric, results.length),
    showNumeral: counts.numeric >= 10,
    coverage,
    deck: deckFor(
      model.name,
      inputs.sources.length,
      sources,
      results.length,
      counts.numeric,
      chapters.length,
    ),
    sources,
    chapters,
    notEvaluatedIn: inputs.domains
      .filter((d) => !chapterDomains.has(d.id))
      .map((d) => domainRef(derived, d.id)),
    headline: {
      rule: "comparison-size",
      caption: HEADLINE_CAPTION,
      picks: headlinePicks(
        chapters.flatMap((c) => c.results),
        inputs.domains.map((d) => d.id),
      ),
    },
    family: familyFor(derived, pieces),
    pricing: price,
    reviews: [
      ...[...reviewMap.values()].filter((r) => r.applies === "applicable"),
      ...[...reviewMap.values()].filter((r) => r.applies === "related"),
    ],
    coverageMatrix: { domains: matrixDomainList, rows: matrixRows },
    pager: pagerFor(derived, pieces),
  };
}
