/*
 * Model Card contract (docs/MODEL_CARDS.md). Frozen: the data layer builds
 * these shapes and every card component reads them, so a change here is a
 * change to all of them at once.
 */
import type {
  ScoreBenchmark,
  ScoreObservation,
  ScoreSource,
} from "./modelScores";

export type CellState =
  | "numeric"
  | "not-reported"
  | "unlabeled-chart-point"
  | "not-applicable";
export type Direction = "higher" | "lower";
export type Joint = "continuous" | "splice" | "break";
export type ScaleKind = "percent" | "zero" | "signed" | "range" | "none";

export interface ScaleSpec {
  kind: ScaleKind;
  min: number;
  max: number; // "none": 0,0
  ticks: number[]; // nice ticks within [min,max]; [] for "none"
  unit: string; // verbatim ScoreBenchmark.unit
  direction: Direction;
  key: string; // `${kind}:${min}:${max}:${unit}:${direction}` — joint identity
  caption: string; // "0–100 %" | "0–120 score" | "signed · zero line" |
  // "this report's range, not from zero" | "Only result in this report"
}

export interface CohortCell {
  observationId: string;
  modelId: string;
  value: number;
  displayValue: string;
}

export interface RankEntry {
  observationId: string;
  sourceId: string;
  benchmarkId: string;
  unit: string;
  direction: Direction;
  cohortSize: number; // numeric cells in the exact (sourceId, benchmarkId) cohort
  cohortNonnumeric: number;
  position: number; // competition rank: 1 + strictly better cells
  tied: boolean;
  tiedWith: number;
  label: string; // "5 of 9" | "=1 of 9" | "Only result in this report"
  midrank: number; // identical to relativeRank()
  rankable: boolean; // cohortSize >= 2
  cohort: CohortCell[]; // best → worst, ties by model name
  nonnumericPeers: {
    observationId: string;
    modelId: string;
    state: CellState;
    label: string;
  }[];
  conditionsNote: string | null; // see §3.3
}

export type ReleaseDateState =
  | "verified"
  | "recorded-unverified"
  | "not-established";
export type CardRole =
  | "current-registry"
  | "historical-comparator"
  | "base-checkpoint"
  | "registry-only";
export type Density =
  | "instrument"
  | "compact"
  | "specimen"
  | "plotted"
  | "registered"
  | "registry-only";
export type LineageRelation =
  | "harness-configuration-of"
  | "base-checkpoint-of"
  | "dated-snapshot-of"
  | "preview-of"
  | "variant-of"
  | "reduced-safeguards-configuration-of"
  | "successor-version-of"
  | "pricing-reference"
  | "api-lifecycle-alias";
export type RelationBasis =
  | "release-registry"
  | "pricing-reference"
  | "api-lifecycle"
  | "curated-lineage";

export interface IdentityNameParts {
  base: string;
  separator: string;
  config: string | null;
} // base+separator+(config??"") === name

export interface DomainRef {
  id: string;
  label: string;
  shortLabel: string;
  color: string;
}
export interface ReviewRef {
  id: string;
  benchmarkName: string;
  benchmarkVersion: string | null;
  reviewedAt: string;
  verdict: "verified" | "flawed" | "not-enough-information";
  reviewUrl: string;
  summary: string;
  caveats: string[];
}

export interface CardSource {
  number: number; // [n]: dated ascending by publishedAt, then undated by name
  source: ScoreSource;
  publisher: string | null;
  ownProvider: boolean;
  dated: boolean;
  cells: number;
  numeric: number;
  notReported: number;
  unlabeled: number;
  notApplicable: number;
  gridScope: "table" | "not-recorded";
  absentPairs: number | null; // number only when gridScope === "table"
  reportedAs: string[]; // reportedModelLabel / "Source column: X." labels
  status: string | null; // e.g. "retrieved-no-scores"
}

export interface CardResult {
  observationId: string;
  sourceId: string;
  sourceNumber: number;
  date: string | null;
  evaluation: ScoreBenchmark & { protocol?: string };
  state: CellState;
  stateLabel: string; // "Not reported" | "Plotted without a number" | verbatim N/A text | ""
  value: number | null;
  displayValue: string; // verbatim
  isTrueZero: boolean; // value === 0
  conditions: string;
  reportedModelLabel: string | null;
  reportedBenchmarkLabel: string | null;
  sourceCoordinates: {
    table?: string;
    row?: number;
    column?: number;
    line?: number;
  } | null;
  reportOrder: number; // sourceRow ?? sourceLine ?? file index
  catalogLeaves: string[];
  domainAgreesWithCatalog: boolean | null;
  review: {
    status:
      | "reviewed"
      | "related-review"
      | "unreviewed"
      | "unknown"
      | "no-catalog-link";
    applicable: ReviewRef[];
    relatedCount: number;
  };
  rank: RankEntry | null; // null for nonnumeric
  scale: ScaleSpec; // kind "none" for nonnumeric / singleton
  joinTop: Joint; // vs the previous rendered row (see §3.3)
  ownProviderReport: boolean;
  alsoReportedIn: {
    observationId: string;
    sourceId: string;
    sourceNumber: number;
    unit: string;
    displayValue: string;
  }[];
}

export interface CardChapter {
  domain: DomainRef;
  results: CardResult[]; // rendered order (§3.3)
  numeric: number;
  nonnumeric: number;
  notReported: number;
  unlabeled: number;
  notApplicable: number;
  reports: number[]; // source numbers present
  units: string[];
  catalogLeaves: string[];
}

export interface FamilyNode {
  id: string;
  name: string;
  provider: string;
  role: CardRole;
  numeric: number;
  cells: number;
  current: boolean;
}
export interface FamilyEdge {
  from: string;
  to: string;
  relation: LineageRelation;
  basis: RelationBasis;
  label: string; // "harness configuration of"
  basisLabel: string;
} // "Release registry" | "Pricing ledger" | "API docs" | "Curated lineage"

export interface PricingTier {
  id: string;
  label: string;
  currency: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  conditions: string;
  [extra: string]: unknown;
}
export interface PricingSummary {
  state: "verified" | "unavailable" | "not-published" | "not-in-ledger";
  currency: string | null;
  unit: string | null;
  standard: {
    input: number | null;
    cachedInput: number | null;
    output: number | null;
  } | null;
  tiers: PricingTier[];
  conditions: string | null;
  sourceUrl: string | null;
  verifiedAt: string | null;
  verificationMethod: string | null;
  freshness: {
    status: string;
    checkedAt: string;
    lastSuccessAt: string;
  } | null;
  stale: boolean | null;
  snapshotDate: "2026-09-12";
  reference: {
    modelId: string;
    name: string;
    state: PricingSummary["state"];
  } | null; // shown, never inherited
}

export interface ModelCard {
  route: "identity" | "registry-only";
  identity: {
    id: string;
    name: string;
    nameParts: IdentityNameParts;
    provider: string;
    role: CardRole;
    aliases: { label: string; sourceNumbers: number[] }[];
    auditNote: string | null;
    apiLifecycle: { status: string; label: string; sourceUrl?: string } | null;
  };
  release: {
    state: ReleaseDateState;
    releasedAt: string | null;
    sourceUrl: string | null;
    verifiedAt: string | null;
    recordedIn: string | null /* "score import" */;
    registry: {
      id: string;
      sourceUrl: string;
      sourceTitle: string;
      verifiedAt: string;
      notes: string;
    } | null;
  };
  density: Density;
  showNumeral: boolean; // showNumeral = numeric >= 10
  coverage: {
    cells: number;
    numeric: number;
    nonnumeric: number;
    notReported: number;
    unlabeled: number;
    notApplicable: number;
    absentPairs: number | null;
    reports: number;
    datedReports: number;
    undatedReports: number;
    evaluations: number;
    domains: number;
    units: string[];
    rankable: number;
    singleton: number;
    reviewedApplicable: number;
    reviewedRelatedOnly: number;
  };
  deck: string; // generated standfirst (§5.2)
  sources: CardSource[];
  chapters: CardChapter[];
  notEvaluatedIn: DomainRef[];
  headline: { rule: "comparison-size"; caption: string; picks: CardResult[] };
  family: {
    nodes: FamilyNode[];
    edges: FamilyEdge[];
    providerIndex: { id: string; name: string; numeric: number }[];
  };
  pricing: PricingSummary;
  reviews: {
    review: ReviewRef;
    applies: "applicable" | "related";
    observationIds: string[];
  }[];
  coverageMatrix: {
    domains: DomainRef[];
    rows: {
      sourceNumber: number;
      sourceId: string;
      cells: Record<
        string,
        {
          numeric: number;
          notReported: number;
          unlabeled: number;
          notApplicable: number;
          absent: number | null;
        }
      >;
    }[];
  };
  pager: {
    previous: { id: string; name: string } | null;
    next: { id: string; name: string } | null;
    scope: string;
  };
}

export type CardRoute =
  | { kind: "identity"; modelId: string }
  | { kind: "registry-only"; registryId: string }
  | { kind: "unknown"; id: string };

export interface IdentitySummary {
  id: string;
  name: string;
  provider: string;
  numeric: number;
  cells: number;
  reports: number;
}
export type { ScoreObservation };
