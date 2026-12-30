/*
 * The app's Model Card data: the checked-in evidence bound once into
 * ModelCardInputs, a memoized card per id, and the cheap lookups (names and
 * counts) that links, the palette and the page title use without building a
 * card.
 */
import type {
  CardRoute,
  IdentitySummary,
  ModelCard,
  ReviewRef,
  ScaleSpec,
} from "./modelCard.types";
import {
  buildModelCard,
  resolveCardRoute,
  validateCardCuration,
} from "./modelCard";
import type {
  AuditEntry,
  CardCuration,
  ModelCardInputs,
  PricingEntry,
  RegistryEntry,
  ReviewResolutionRef,
} from "./modelCard";
import { cellState, cohortIndex, cohortKey, scaleFor } from "./cohort";
import {
  frontierModelById,
  frontierModels,
  isHeldModel,
  openObservations,
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "./modelScores";
import { domains } from "../data/ontology";
import { byId } from "./catalog";
import { reviewsForBenchmark } from "./benchmarkReviews";
import type { BenchmarkReview } from "./benchmarkReviews";
import releaseRegistry from "../../data/frontier/registry.json";
import pricingSnapshot from "../../data/pricing/models.json";
import freshnessAudit from "../../data/frontier/freshness-audit.json";
import { isHeld } from "./publicModels";
import cardCuration from "../../data/frontier/card-curation.json";

const reviewRef = (review: BenchmarkReview): ReviewRef => ({
  id: review.id,
  benchmarkName: review.benchmarkName,
  benchmarkVersion: review.benchmarkVersion,
  reviewedAt: review.reviewedAt,
  verdict: review.verdict,
  reviewUrl: review.reviewUrl,
  summary: review.summary,
  caveats: review.caveats,
});

/** A record of a model nobody outside can use, without its name. */
const unnamed = (id: string) =>
  frontierModelById.get(id)?.name ?? "Not public yet";
const registryModels = (releaseRegistry.models as RegistryEntry[]).map(
  (entry) =>
    isHeld(entry.id, entry.name)
      ? { ...entry, name: unnamed(entry.scoreModelIds[0] ?? entry.id) }
      : entry,
);
const pricedModels = (pricingSnapshot.models as PricingEntry[]).map((entry) =>
  isHeld(entry.modelId, entry.modelName)
    ? { ...entry, modelName: unnamed(entry.modelId) }
    : entry,
);

const curation = cardCuration as CardCuration;
const curationProblems = validateCardCuration(curation, {
  models: frontierModels,
  sources: scoreSources,
});
if (curationProblems.length)
  throw new Error(`Model card curation: ${curationProblems.join("; ")}`);

export const cardInputs: ModelCardInputs = {
  sources: scoreSources,
  models: frontierModels,
  benchmarks: scoreBenchmarks,
  observations: scoreObservations,
  registry: registryModels,
  pricing: pricedModels,
  offers: (id) => !isHeldModel(id),
  audit: freshnessAudit.models as AuditEntry[],
  domains: domains.map((d) => ({
    id: d.id,
    label: d.label,
    shortLabel: d.shortLabel,
    color: d.color,
  })),
  catalog: (catalogId) => {
    const record = byId.get(catalogId);
    return record
      ? {
          id: record.id,
          name: record.name,
          primaryDomain: record.classification.primaryDomain,
          domains: record.classification.domains,
          leaves: record.classification.leaves,
        }
      : undefined;
  },
  reviews: (catalogId): ReviewResolutionRef => {
    const resolution = reviewsForBenchmark(catalogId);
    return {
      status: resolution.status,
      applicable: resolution.applicable.map(reviewRef),
      related: resolution.related.map((match) => ({
        review: reviewRef(match.review),
        relation: match.relation,
        rationale: match.rationale,
      })),
    };
  },
  curation,
};

const cards = new Map<string, { route: CardRoute; card: ModelCard | null }>();

/** One card per id, built on first use. An unknown id gets no card. */
export function getModelCard(id: string): {
  route: CardRoute;
  card: ModelCard | null;
} {
  const cached = cards.get(id);
  if (cached) return cached;
  const route = resolveCardRoute(id, cardInputs);
  // Unknown ids come from the URL, so they are not remembered.
  if (route.kind === "unknown") return { route, card: null };
  const entry = { route, card: buildModelCard(route, cardInputs) };
  cards.set(id, entry);
  return entry;
}

const registryOnlyNames = new Map(
  registryModels
    .filter((entry) => !entry.scoreModelIds.length)
    .map((entry) => [entry.id, entry.name]),
);

/** Display name for a score identity or a registry-only release. */
export function identityName(id: string): string | null {
  return frontierModelById.get(id)?.name ?? registryOnlyNames.get(id) ?? null;
}

/** Announced, but nobody outside can use it (publicModels.ts). */
export const heldBack = (id: string) => isHeldModel(id) || isHeld(id);

/**
 * The card a reader can open, with its title. A model held back has none,
 * and neither has an id nobody knows.
 */
export function openCard(id: string): { name: string; card: ModelCard } | null {
  if (heldBack(id)) return null;
  const { card } = getModelCard(id);
  const name = identityName(id);
  return card && name ? { name, card } : null;
}

/** Counts for the 75 score identities, from the observations alone. */
export const identitySummaries = new Map<string, IdentitySummary>(
  frontierModels.map((model) => [
    model.id,
    {
      id: model.id,
      name: model.name,
      provider: model.provider,
      numeric: 0,
      cells: 0,
      reports: 0,
    },
  ]),
);
{
  const reports = new Map<string, Set<string>>();
  for (const o of scoreObservations) {
    const summary = identitySummaries.get(o.modelId);
    if (!summary) continue;
    summary.cells++;
    if (cellState(o) === "numeric") summary.numeric++;
    const set = reports.get(o.modelId) ?? new Set<string>();
    set.add(o.sourceId);
    reports.set(o.modelId, set);
  }
  for (const [id, set] of reports)
    identitySummaries.get(id)!.reports = set.size;
}

let cohorts: Map<string, typeof scoreObservations> | null = null;

/**
 * The exact cohort behind one report + evaluation, with the scale its
 * numeric cells share. A row without a number has no rank of its own, so a
 * surface that draws its peers as ghosts reads them from here.
 */
export function cohortPeers(
  sourceId: string,
  benchmarkId: string,
): {
  scale: ScaleSpec;
  cells: {
    observationId: string;
    modelId: string;
    value: number | null;
    displayValue: string;
  }[];
} | null {
  const benchmark = scoreBenchmarkById.get(benchmarkId);
  if (!benchmark) return null;
  // The same company every ranking on the site keeps (modelScores.ts).
  cohorts ??= cohortIndex(openObservations);
  const list = cohorts.get(cohortKey(sourceId, benchmarkId)) ?? [];
  return {
    scale: scaleFor(
      benchmark.unit,
      benchmark.direction,
      list
        .filter((o) => cellState(o) === "numeric")
        .map((o) => o.value as number),
    ),
    cells: list.map((o) => ({
      observationId: o.id,
      modelId: o.modelId,
      value: cellState(o) === "numeric" ? o.value : null,
      displayValue: o.displayValue,
    })),
  };
}
