/**
 * Live figures for journal prose. Essays cite `{{fig:key}}` or `{{obs:id}}`
 * instead of typing numbers, so an article can never drift from the snapshot
 * the dashboard shows. Each figure names what it counts and where the reader
 * can inspect the records behind it.
 */
import releaseRegistry from "../../data/frontier/registry.json";
import pricingSnapshot from "../../data/pricing/models.json";
import sourceRegistry from "../../data/live/source-registry.json";
import { capabilityCount, domains } from "../data/ontology";
import { benchmarks } from "./catalog";
import { benchmarkReviews, researchRecords } from "./benchmarkReviews";
import { cellState, cellStateLabel } from "./cohort";
import type { PricingSnapshot } from "./liveSources";
import type { CellState } from "./modelCard.types";
import {
  frontierModelById,
  providerColor,
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreObservations,
  scoreSourceById,
} from "./modelScores";
import type { ScoreObservation } from "./modelScores";
import { formatDay } from "./modelCardLayout";
import { collectionTotals } from "./overview";
import {
  AVAILABILITY_BUILT_AT,
  AVAILABILITY_CHECKS,
  FIRST_PARTY,
  availabilityRows,
  formatAvailabilityDate,
  isUnavailable,
} from "./availability";

/**
 * A date that traces evidence (a report, a registry check, a price check),
 * in the house's one format, "6 Sep 2026" (docs/DESIGN.md, I-4), or
 * "Undated" when the record has none.
 */
export const evidenceDay = (date: string | null | undefined) =>
  date ? formatDay(date) : "Undated";

/** Dashboard workspaces a figure can open. */
export type FigureView =
  | "dashboard"
  | "observatory"
  | "space"
  | "models"
  | "model"
  | "explore"
  | "ontology"
  | "evidence"
  | "sources"
  | "frontier"
  | "live"
  | "reviews"
  | "monitor"
  | "continuum"
  | "launches"
  | "lineage";

export interface FigureDestination {
  view: FigureView;
  /** Workspace name as the reader sees it in navigation. */
  label: string;
  params?: Record<string, string>;
  /** A Frontier Pulse place (`#v=4&act=<chapter>`), for Pulse studio. */
  hash?: string;
}

export interface LiveFigure {
  kind: "fig" | "obs";
  key: string;
  /** Display text, e.g. "2,022" or "74.2". */
  text: string;
  /** What the figure counts or reports. */
  label: string;
  /** Where the value comes from. */
  detail: string;
  to: FigureDestination;
  /** An observation the report leaves without a number. */
  missing?: boolean;
  /** What the report printed for an observation, so its glyph keeps the kind. */
  state?: CellState;
  /** Provider colour of an observation's evidence cell. */
  color?: string;
}

const count = (value: number) => value.toLocaleString("en");

const workspace = {
  catalog: { view: "explore", label: "Benchmark catalog" },
  ontology: { view: "ontology", label: "Ontology" },
  evidence: { view: "evidence", label: "Evidence" },
  overview: { view: "dashboard", label: "Overview" },
  ledger: {
    view: "models",
    label: "Model scores",
    params: { scoreTab: "ledger" },
  },
  models: {
    view: "models",
    label: "Model scores",
    params: { scoreTab: "models" },
  },
  scores: { view: "models", label: "Model scores" },
  observatory: { view: "observatory", label: "Observatory" },
  frontier: { view: "frontier", label: "Frontier lab" },
  pricing: {
    view: "live",
    label: "Fetch & pricing",
    params: { liveTab: "pricing" },
  },
  sources: {
    view: "live",
    label: "Fetch & pricing",
    params: { liveTab: "sources" },
  },
  reviews: { view: "reviews", label: "Benchmark intelligence" },
  availability: {
    view: "live",
    label: "Fetch & pricing",
    params: { liveTab: "availability" },
  },
} satisfies Record<string, FigureDestination>;

const pricing = pricingSnapshot as PricingSnapshot;
const releases = releaseRegistry.models;
const observed = new Set(scoreObservations.map((o) => o.modelId));
const withNumber = new Set(
  scoreObservations.filter((o) => o.value !== null).map((o) => o.modelId),
);
const scoredReleases = releases.filter((r) =>
  r.scoreModelIds.some((id) => observed.has(id)),
);
/* A release with imported cells may still have no number among them (HY4
   Preview's two cells are points the Gemini report plotted without a
   number): counted apart, so the prose agrees with the roundup's dateline,
   which draws it a dashed mark and no bar. */
const numericReleases = scoredReleases.filter((r) =>
  r.scoreModelIds.some((id) => withNumber.has(id)),
);
/** Cells of one kind across the collection (cellState). */
const cellsOf = (state: CellState) =>
  scoreObservations.filter((o) => cellState(o) === state).length;
const priceStatus = (status: string) =>
  pricing.models.filter((m) => m.priceStatus === status).length;
const verdicts = (verdict: string) =>
  benchmarkReviews.filter((r) => r.verdict === verdict).length;
const snapshot = `Computed from the checked-in snapshot`;
/*
 * API availability (data/availability/status.json, already in the eager
 * bundle for Model scores, Frontier lab and the Model Card). Counts are of
 * the model makers' own APIs: a row on a partner platform (Tinker, Vertex
 * AI) says nothing about the maker's API (D-28), so it is counted apart.
 */
const ownApi = availabilityRows().filter((row) => row.platform === FIRST_PARTY);
const ownApiWith = (test: (row: (typeof ownApi)[number]) => boolean) =>
  ownApi.filter(test).length;
const availabilityRecord = `API availability record built ${formatAvailabilityDate(AVAILABILITY_BUILT_AT)} from providers’ own documentation.`;
/**
 * Evaluation × configuration pairs inside each report's own grid that hold no
 * cell: the dashes in Pulse's Context matrix. Nothing was printed for them, so
 * they are not missing values, and no mark is drawn for them.
 */
function uncapturedPairs(cells: readonly ScoreObservation[]) {
  const bySource = new Map<string, ScoreObservation[]>();
  for (const o of cells)
    bySource.set(o.sourceId, [...(bySource.get(o.sourceId) ?? []), o]);
  let total = 0;
  for (const list of bySource.values()) {
    const grid =
      new Set(list.map((o) => o.benchmarkId)).size *
      new Set(list.map((o) => o.modelId)).size;
    total +=
      grid - new Set(list.map((o) => `${o.benchmarkId}|${o.modelId}`)).size;
  }
  return total;
}

const numeric: [string, number, string, string, FigureDestination][] = [
  [
    "records",
    benchmarks.length,
    "benchmark catalog records",
    `${snapshot}: the ${evidenceDay(collectionTotals.catalogSnapshot)} catalog.`,
    workspace.catalog,
  ],
  [
    "domains",
    domains.length,
    "capability domains",
    `${snapshot}: the UniBench ontology.`,
    workspace.ontology,
  ],
  [
    "capabilities",
    capabilityCount,
    "detailed capabilities",
    `${snapshot}: the UniBench ontology.`,
    workspace.ontology,
  ],
  [
    "report-only",
    benchmarks.filter((b) => b.verification_status === "report-only").length,
    "catalog records known only from a report",
    `${snapshot}: records whose independent public reference is unresolved.`,
    workspace.evidence,
  ],
  [
    "reports",
    collectionTotals.sources,
    "source reports",
    `${snapshot}: every imported report, dated or not.`,
    workspace.overview,
  ],
  [
    "dated-reports",
    collectionTotals.datedSources,
    "reports with a publication date",
    `${snapshot}: undated reports stay undated.`,
    workspace.overview,
  ],
  [
    "observations",
    collectionTotals.cells,
    "score observations",
    `${snapshot}: one per reported cell, numeric or not.`,
    workspace.ledger,
  ],
  [
    "numeric",
    collectionTotals.numeric,
    "numeric results",
    `${snapshot}: cells with a published number.`,
    workspace.ledger,
  ],
  [
    // All three kinds together. Each kind has its own figure below; a
    // plotted point or an N/A is not a value the report "left missing".
    "missing",
    collectionTotals.missing,
    "cells without a number",
    `${snapshot}: not reported, plotted without a number or not applicable, counted together.`,
    workspace.observatory,
  ],
  [
    "not-reported",
    cellsOf("not-reported"),
    "cells a report marks as not reported",
    `${snapshot}: a dash or blank where the table has no value.`,
    workspace.ledger,
  ],
  [
    "plotted-without-number",
    cellsOf("unlabeled-chart-point"),
    "cells plotted without a number",
    `${snapshot}: a chart point the report did not label with a value.`,
    workspace.ledger,
  ],
  [
    "not-applicable",
    cellsOf("not-applicable"),
    "cells a report marks as not applicable",
    `${snapshot}: the report's own N/A text, kept verbatim.`,
    workspace.ledger,
  ],
  [
    "uncaptured",
    uncapturedPairs(scoreObservations),
    "evaluation–configuration pairs with no cell",
    `${snapshot}: within each report, its evaluations times its configurations, less the pairs it has a cell for.`,
    workspace.scores,
  ],
  [
    "models",
    collectionTotals.models,
    "model/configuration identities",
    `${snapshot}: exact configurations, not model families.`,
    workspace.models,
  ],
  [
    "providers",
    collectionTotals.providers.length,
    "providers",
    `${snapshot}: organizations behind the scored identities.`,
    workspace.models,
  ],
  [
    "evaluations",
    collectionTotals.evaluations,
    "evaluation variants",
    `${snapshot}: each benchmark version and protocol counts once.`,
    workspace.scores,
  ],
  [
    "units",
    new Set(scoreBenchmarks.map((b) => b.unit)).size,
    "distinct score units",
    `${snapshot}: units exactly as the reports state them.`,
    workspace.scores,
  ],
  [
    "lower-better",
    scoreBenchmarks.filter((b) => b.direction === "lower").length,
    "evaluations where lower is better",
    `${snapshot}: declared improvement directions.`,
    workspace.scores,
  ],
  [
    "releases",
    releases.length,
    "tracked frontier releases",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "release-providers",
    new Set(releases.map((r) => r.provider)).size,
    "providers in the release registry",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "releases-scored",
    scoredReleases.length,
    "releases with imported score observations",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "releases-numeric",
    numericReleases.length,
    "releases with imported numeric results",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "releases-no-numeric",
    scoredReleases.length - numericReleases.length,
    "releases with imported score cells but no numeric result",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "releases-unscored",
    releases.length - scoredReleases.length,
    "releases with no imported scores yet",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "releases-undated",
    releases.filter((r) => !r.releasedAt).length,
    "releases without a confirmed date",
    `Release registry checked ${evidenceDay(releaseRegistry.verifiedAt)}.`,
    workspace.frontier,
  ],
  [
    "prices",
    pricing.models.length,
    "pricing ledger entries",
    `Official API pricing checked ${evidenceDay(pricing.verifiedAt)}.`,
    workspace.pricing,
  ],
  [
    "prices-verified",
    priceStatus("verified"),
    "entries with a verified official rate",
    `Official API pricing checked ${evidenceDay(pricing.verifiedAt)}.`,
    workspace.pricing,
  ],
  [
    "prices-unavailable",
    priceStatus("unavailable"),
    "entries with no verifiable public API rate",
    `Official API pricing checked ${evidenceDay(pricing.verifiedAt)}.`,
    workspace.pricing,
  ],
  [
    "prices-unpublished",
    priceStatus("not-published"),
    "entries whose provider publishes no rate",
    `Official API pricing checked ${evidenceDay(pricing.verifiedAt)}.`,
    workspace.pricing,
  ],
  [
    "currencies",
    new Set(pricing.models.map((m) => m.currency)).size,
    "billing currencies",
    `Official API pricing checked ${evidenceDay(pricing.verifiedAt)}.`,
    workspace.pricing,
  ],
  [
    "source-entries",
    sourceRegistry.sources.length,
    "fixed source entries",
    `${snapshot}: the registered source list.`,
    workspace.sources,
  ],
  [
    "source-urls",
    new Set(sourceRegistry.sources.map((s) => s.url)).size,
    "distinct registered URLs",
    `${snapshot}: several entries can share one URL.`,
    workspace.sources,
  ],
  [
    "reviews",
    benchmarkReviews.length,
    "scoped benchmark reviews",
    `${snapshot}: dated Epoch AI reviews.`,
    workspace.reviews,
  ],
  [
    "reviews-flawed",
    verdicts("flawed"),
    "reviews with a flawed verdict",
    `${snapshot}: dated Epoch AI reviews.`,
    workspace.reviews,
  ],
  [
    "reviews-verified",
    verdicts("verified"),
    "reviews with a verified verdict",
    `${snapshot}: dated Epoch AI reviews.`,
    workspace.reviews,
  ],
  [
    "reviews-insufficient",
    verdicts("not-enough-information"),
    "reviews without enough information for a verdict",
    `${snapshot}: dated Epoch AI reviews.`,
    workspace.reviews,
  ],
  [
    "availability-models",
    ownApi.length,
    "entries tracked on their makers’ own APIs (API model ids and score configurations)",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-available",
    ownApiWith((row) => row.status === "available"),
    "entries marked Available",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-deprecated",
    ownApiWith((row) => row.status === "deprecated"),
    "entries marked Deprecated",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-unavailable",
    ownApiWith(isUnavailable),
    "entries marked Unavailable: retired or no longer listed",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-retired-dated",
    ownApiWith(
      (row) => isUnavailable(row) && row.retirementDateKind === "exact",
    ),
    "Unavailable entries whose provider printed an exact retirement date",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-retired-undated",
    ownApiWith(
      (row) => isUnavailable(row) && row.retirementDateKind !== "exact",
    ),
    "Unavailable entries with no published retirement date",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-last-supported",
    ownApiWith((row) => Boolean(row.lastSupportedDate)),
    "entries whose provider printed a last-supported date",
    `${availabilityRecord} A last-supported date is never inferred from a retirement date.`,
    workspace.availability,
  ],
  [
    "availability-ledger-only",
    ownApiWith(
      (row) =>
        isUnavailable(row) && Boolean(row.modelId?.startsWith("ledger:")),
    ),
    "Unavailable entries that were never in the score catalog",
    `${availabilityRecord} Added from sourced release history; they have no scores.`,
    workspace.availability,
  ],
  [
    "availability-not-checked",
    ownApiWith((row) => row.status === "unknown"),
    "entries not yet checked against their provider’s documentation",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-unverified",
    ownApiWith((row) => row.origin === "history-unverified"),
    "entries whose only lifecycle record is unverified history",
    `${availabilityRecord} Shown as Not checked until a second check or the monitor confirms it.`,
    workspace.availability,
  ],
  [
    "availability-not-applicable",
    ownApiWith((row) => row.status === "not-applicable"),
    "score configurations that are not API products",
    `${availabilityRecord} Harness, base-checkpoint and internal evaluation configurations.`,
    workspace.availability,
  ],
  [
    "availability-platform",
    availabilityRows().length - ownApi.length,
    "rows on partner platforms, kept apart from the makers’ own APIs",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "availability-sources",
    Object.values(AVAILABILITY_CHECKS.sources ?? {}).filter(
      (source) => source.enabled,
    ).length,
    "provider documentation pages the monitor reads",
    availabilityRecord,
    workspace.availability,
  ],
  [
    "research-records",
    researchRecords.length,
    "preserved research records",
    `${snapshot}: research metadata, never scores.`,
    workspace.reviews,
  ],
];

/** Count figures of one kind of cell draw that kind's mark as their glyph. */
const kindOfFigure: Record<string, CellState> = {
  "not-reported": "not-reported",
  "plotted-without-number": "unlabeled-chart-point",
  "not-applicable": "not-applicable",
};

export const liveFigures = new Map<string, LiveFigure>(
  numeric.map(([key, value, label, detail, to]) => [
    key,
    {
      kind: "fig",
      key,
      text: count(value),
      label,
      detail,
      to,
      ...(kindOfFigure[key] ? { state: kindOfFigure[key] } : {}),
    },
  ]),
);

const observationById = new Map<string, ScoreObservation>(
  scoreObservations.map((o) => [o.id, o]),
);

/** One exact reported cell, quoted as its publisher displayed it. */
export function observationFigure(id: string): LiveFigure | undefined {
  const o = observationById.get(id);
  if (!o) return undefined;
  const model = frontierModelById.get(o.modelId);
  const evaluation = scoreBenchmarkById.get(o.benchmarkId);
  const source = scoreSourceById.get(o.sourceId);
  const state = cellState(o);
  const missing = state !== "numeric";
  return {
    kind: "obs",
    key: id,
    // The cell's own kind in words: "not reported", "plotted without a
    // number", or an N/A exactly as the report printed it.
    text: !missing
      ? o.displayValue
      : state === "not-applicable"
        ? o.displayValue
        : cellStateLabel(state, o.displayValue).toLowerCase(),
    label: `${model?.name || o.modelId} on ${evaluation?.name || o.benchmarkId}${missing ? ` (the report shows “${o.displayValue}”)` : ""}`,
    missing,
    state,
    color: providerColor(model?.provider || ""),
    detail: `${source?.name || o.sourceId}${o.date ? `, ${evidenceDay(o.date)}` : ", undated"}. Publisher-reported, not independently reproduced.`,
    to: { view: "models", label: "Model scores", params: { observation: id } },
  };
}

const priceFields = {
  input: "input",
  cachedInput: "cached input",
  output: "output",
} as const;

/**
 * An official rate from the pricing ledger: `price.<model>.<tier>.<field>`
 * quotes one tier's rate, `price.<model>.tiers` counts its published tiers.
 */
export function priceFigure(key: string): LiveFigure | undefined {
  const [prefix, modelId, tierId, field] = key.split(".");
  const entry = pricing.models.find((m) => m.modelId === modelId);
  if (prefix !== "price" || !entry) return undefined;
  const checked = `Official ${entry.provider} rate, checked ${evidenceDay(entry.verifiedAt)}.`;
  const to: FigureDestination = {
    view: "live",
    label: "Fetch & pricing",
    params: { liveTab: "pricing", priceModel: modelId },
  };
  if (tierId === "tiers" && !field)
    return {
      kind: "fig",
      key,
      text: count(entry.tiers.length),
      label: `published rate tiers for ${entry.modelName}`,
      detail: checked,
      to,
    };
  const tier = entry.tiers.find((t) => t.id === tierId);
  if (!tier || !(field in priceFields)) return undefined;
  const value = tier[field as keyof typeof priceFields];
  if (value == null) return undefined;
  return {
    kind: "fig",
    key,
    text: new Intl.NumberFormat("en", {
      style: "currency",
      currency: tier.currency,
      maximumFractionDigits: 3,
    }).format(value),
    label: `${entry.modelName} ${priceFields[field as keyof typeof priceFields]}, ${tier.label}, ${entry.unit}`,
    detail: checked,
    to,
  };
}

const reportFields = {
  cells: "original cells",
  numeric: "numeric results",
  missing: "cells without a number",
  "not-reported": "cells marked not reported",
  "plotted-without-number": "cells plotted without a number",
  "not-applicable": "cells marked not applicable",
  models: "model/configuration identities",
  evaluations: "evaluation variants",
  uncaptured: "evaluation–configuration pairs with no cell",
} as const;

/**
 * One source report's counts, `report.<source id>.<field>`: its original
 * cells, numeric cells, cells without a number (together or by kind),
 * configurations, evaluations, or the pairs of those with no cell.
 */
export function reportFigure(key: string): LiveFigure | undefined {
  const [prefix, sourceId, field, extra] = key.split(".");
  const source = scoreSourceById.get(sourceId);
  if (prefix !== "report" || !source || extra !== undefined) return undefined;
  if (!(field in reportFields)) return undefined;
  const cells = scoreObservations.filter((o) => o.sourceId === sourceId);
  const value = {
    cells: cells.length,
    numeric: cells.filter((o) => o.value !== null).length,
    missing: cells.filter((o) => o.value === null).length,
    "not-reported": cells.filter((o) => cellState(o) === "not-reported").length,
    "plotted-without-number": cells.filter(
      (o) => cellState(o) === "unlabeled-chart-point",
    ).length,
    "not-applicable": cells.filter((o) => cellState(o) === "not-applicable")
      .length,
    models: new Set(cells.map((o) => o.modelId)).size,
    evaluations: new Set(cells.map((o) => o.benchmarkId)).size,
    uncaptured: uncapturedPairs(cells),
  }[field as keyof typeof reportFields];
  return {
    kind: "fig",
    key,
    text: count(value),
    label: `${reportFields[field as keyof typeof reportFields]} in ${source.name}`,
    detail: `${snapshot}: this report's imported cells.`,
    to: {
      view: "models",
      label: "Model scores",
      params: { scoreSource: sourceId, scoreTab: "ledger" },
    },
  };
}

export function resolveFigure(kind: "fig" | "obs", key: string) {
  if (kind === "obs") return observationFigure(key);
  if (key.startsWith("price.")) return priceFigure(key);
  if (key.startsWith("report.")) return reportFigure(key);
  return liveFigures.get(key);
}

/** Plain-text substitution for titles, deks and search. */
export const figureText = (kind: "fig" | "obs", key: string) =>
  resolveFigure(kind, key)?.text;

/** Replaces `{{fig:key}}` tokens in a plain string (front matter fields). */
export const withFigures = (text: string) =>
  text.replace(
    /\{\{(fig|obs):([A-Za-z0-9._:-]+)\}\}/g,
    (token, kind: "fig" | "obs", key: string) => figureText(kind, key) ?? token,
  );
