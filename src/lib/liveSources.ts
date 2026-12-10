import { dayOf, dayRangeLabel, formatDay } from "./modelCardLayout";

export interface SourceState {
  status: string;
  checkedAt?: string | null;
  lastSuccessAt?: string | null;
  sha256?: string | null;
  contentChanged?: boolean;
  error?: string | null;
  pricingStatus?: string;
  pricingError?: string | null;
}
export interface LiveSource {
  id: string;
  kind: string;
  name: string;
  url: string;
  host: string;
  relatedIds: string[];
  state: SourceState;
}
/**
 * The five states a registered source can be in right now. The service
 * counts them under one lock, so they partition every source at every
 * moment, a refresh in flight included (a source being fetched is
 * `checking`). `changed` is the current status of the last check, not the
 * ever-changed counter (`counts.changed`, "changed since baseline").
 */
export const SOURCE_STATES = [
  "pending",
  "checking",
  "unchanged",
  "changed",
  "error",
] as const;
export type SourceStatus = (typeof SOURCE_STATES)[number];
export type SourceStatusCounts = Record<SourceStatus, number>;
export interface LiveStatus {
  service: string;
  registryVersion: string;
  counts: {
    total?: number;
    sources?: number;
    checked?: number;
    changed?: number;
    errors?: number;
    error?: number;
    byStatus?: SourceStatusCounts;
  };
  refresh: {
    running: boolean;
    queued: number;
    completed: number;
    total: number;
  };
  monitor: {
    enabled: boolean;
    intervalSeconds: number;
    nextRunAt: string | null;
    sourceIds?: string[];
  };
  lastEventId: number;
  events?: {
    id: number;
    type: string;
    sourceId?: string;
    message: string;
    at: string;
  }[];
}
export interface PriceTier {
  id: string;
  label: string;
  currency: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  conditions: string;
  cacheWrite5m?: number | null;
  cacheWrite1h?: number | null;
  cacheWrite?: number | null;
}
export interface ModelPrice {
  modelId: string;
  modelName: string;
  provider: string;
  currency: string;
  unit: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  priceStatus: "verified" | "not-published" | "unavailable";
  sourceUrl: string;
  verifiedAt: string | null;
  conditions: string;
  tiers: PriceTier[];
  pricingReferenceModelId?: string;
  conditionsSources?: {
    url: string;
    verifiedAt: string;
    sha256: string;
    scope: string;
    modelIds: string[];
  }[];
  stale?: boolean;
  freshness?: {
    status: string;
    checkedAt?: string;
    lastSuccessAt?: string;
    error?: string;
    /** "verification-age" when the service marks it stale only for age. */
    reason?: string;
  };
}
export interface PricingSnapshot {
  schemaVersion: number;
  verifiedAt: string;
  scope: string;
  models: ModelPrice[];
}

/* ---- Formatting ---------------------------------------------------------
   Formatters are built once, at module scope: the ledger renders 75 rows
   and polls every 3 seconds, and building an Intl formatter per cell was
   most of an idle render's cost. */

const currencyFormats = new Map<string, Intl.NumberFormat>();
const currencyFormat = (currency: string) => {
  let format = currencyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    });
    currencyFormats.set(currency, format);
  }
  return format;
};

export function priceLabel(value: number | null | undefined, currency: string) {
  if (value == null || !Number.isFinite(value)) return "Not verified";
  return currencyFormat(currency).format(value);
}

const utcClockFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});
const validTime = (value?: string | null) =>
  Boolean(value && Number.isFinite(Date.parse(value)));

/**
 * A service time to the second, "30 Sep 2026, 05:14:28 UTC": the day in
 * the same words as every other date on the dashboard (formatDay, read in
 * UTC) and the clock in UTC, so a source row and a price row never print
 * one day two ways.
 */
export function sourceTime(value?: string | null) {
  if (!value || !validTime(value)) return "Not fetched";
  const date = new Date(value);
  return `${formatDay(date.toISOString())}, ${utcClockFormat.format(date)} UTC`;
}

/**
 * A moment the page itself saw, "14:03:22 UTC": when the service last
 * answered, when a row's result arrived. It prints on the same clock as the
 * service's own times ("Checked 30 Sep 2026, 05:14:26 UTC"), so one row
 * never holds two clocks.
 */
export function serviceClock(value: number | string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime())
    ? `${utcClockFormat.format(date)} UTC`
    : "";
}

/** A DOM id for a registry or model id (they are already id-safe; this keeps them so). */
export const domId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "-");
/** The ledger row of a model: a ladder link's target and a deep link's landing. */
export const priceRowId = (modelId: string) => `live-price-${domId(modelId)}`;

const SMALL_COUNTS = [
  "none",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
/** Counts below ten are words ("none", "six"); larger counts are numerals. */
export function countWords(count: number) {
  return Number.isInteger(count) && count >= 0 && count < 10
    ? SMALL_COUNTS[count]
    : count.toLocaleString("en");
}

/**
 * The last successful fetch of a source, in words. A source that was
 * checked and failed every time has "none yet"; only a source that was
 * never checked is "Not fetched".
 */
export function lastSuccessLabel(state: SourceState) {
  if (validTime(state.lastSuccessAt))
    return `Last success: ${sourceTime(state.lastSuccessAt)}`;
  if (validTime(state.checkedAt)) return "Last success: none yet";
  return "Not fetched";
}

/* ---- Why a configuration has no rate -------------------------------------
   The ledger keeps five different reasons, and each is a different fact
   about the identity. They are never merged into one "not verified", and a
   configuration that points to another identity's rates shows that identity
   as a link, never its digits: a price never transfers between identities. */

export type RateGapKind =
  | "reference"
  | "base-checkpoint"
  | "internal-configuration"
  | "unreconciled"
  | "not-published"
  | "other";
export interface RateGap {
  kind: RateGapKind;
  words: string;
  /** The identity whose rates a harness configuration uses (a link, never its rates). */
  referenceModelId?: string;
}
/** What rateGap reads: a ledger entry, or a Model Card's pricing summary shaped like one. */
export interface RateGapEntry {
  priceStatus: string;
  conditions?: string | null;
  pricingReferenceModelId?: string | null;
  verifiedAt?: string | null;
  freshness?: { lastSuccessAt?: string | null } | null;
}
const GAP_PREFIXES: [prefix: string, kind: RateGapKind, words: string][] = [
  ["Base checkpoint", "base-checkpoint", "No API rate for a base checkpoint"],
  [
    "Internal evaluation configuration",
    "internal-configuration",
    "No separately offered API SKU",
  ],
  [
    "Exact API billing identity has not been reconciled",
    "unreconciled",
    "Not reconciled to a public rate",
  ],
];
/** Why an entry has no listed rate, in fixed words; null for a verified rate. */
export function rateGap(entry: RateGapEntry): RateGap | null {
  if (entry.priceStatus === "verified") return null;
  if (entry.pricingReferenceModelId)
    return {
      kind: "reference",
      words: "Not a separate API SKU",
      referenceModelId: entry.pricingReferenceModelId,
    };
  if (entry.priceStatus === "not-published") {
    // The day the provider's page was checked and showed no rate.
    const checked = entry.verifiedAt || entry.freshness?.lastSuccessAt;
    return {
      kind: "not-published",
      words:
        dayOf(checked) != null
          ? `The provider has not published a rate (checked ${formatDay(checked)})`
          : "The provider has not published a rate",
    };
  }
  const conditions = (entry.conditions ?? "").trim();
  for (const [prefix, kind, words] of GAP_PREFIXES)
    if (conditions.startsWith(prefix)) return { kind, words };
  return {
    kind: "other",
    words: conditions || "No rate is recorded for this configuration",
  };
}

/* ---- Freshness of a verified rate ---------------------------------------- */

/** A verification older than this needs a current check (the service's own policy). */
export const PRICE_MAX_AGE_MS = 86_400_000;
/** The hour a row's expiry is judged in; a memoised row re-checks each hour. */
export const expiryBucket = (now = Date.now()) => Math.floor(now / 3_600_000);

export interface PriceFreshness {
  /** When the listed rates were last verified (ISO), or null. */
  verifiedAt: string | null;
  /** Older than 24 hours, undated, or dated in the future: a current check is needed. */
  expired: boolean;
  /**
   * The service reports that this row's own source or billing conditions
   * failed their last check. Age alone is not this: the page says that once.
   */
  sourceProblem: boolean;
}
/*
 * The service's own words when it marks a rate stale for its age alone
 * (backend/service.py prices()). Any other error on a stale row is a check
 * that ran and failed: a source that answered HTTP 403, billing conditions
 * that changed, an adapter that has not checked them. A stale `reason` is
 * not trusted on its own: an older service carried "verification-age" over
 * into a later source failure, and the failure is what the row must say.
 */
const AGE_ONLY_ERRORS = [
  "Last successful pricing verification is older than",
  "Pricing has no valid verification time",
];
const ageOnly = (freshness: ModelPrice["freshness"]) => {
  const error = freshness?.error?.trim();
  return error
    ? AGE_ONLY_ERRORS.some((words) => error.startsWith(words))
    : freshness?.reason === "verification-age";
};
export function priceFreshness(
  entry: ModelPrice,
  now = Date.now(),
): PriceFreshness {
  const verifiedAt = entry.freshness?.lastSuccessAt || entry.verifiedAt || null;
  if (entry.priceStatus !== "verified")
    return { verifiedAt, expired: false, sourceProblem: false };
  const time = Date.parse(verifiedAt || "");
  const age = now - time;
  const expired =
    !verifiedAt ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(verifiedAt) ||
    !Number.isFinite(time) ||
    age > PRICE_MAX_AGE_MS ||
    age < -300_000;
  const serviceStale = Boolean(
    entry.stale || entry.freshness?.status === "stale",
  );
  return {
    verifiedAt,
    expired: expired || serviceStale,
    sourceProblem: serviceStale && !ageOnly(entry.freshness),
  };
}

/**
 * The one page line for rates that need a current check because of their
 * age: "Rates last verified 12 Sep 2026 · a current check is needed", or
 * null when every listed rate is current. Rows whose own source failed are
 * not counted here; they carry their own label. When the line covers only
 * some of the listed rates it says how many ("24 of 32 rates last verified
 * …"), so it never reads as covering a rate that is current or that has its
 * own label.
 */
export function verificationLine(models: ModelPrice[], now = Date.now()) {
  const days: number[] = [];
  let undated = 0;
  let listed = 0;
  for (const entry of models) {
    if (entry.priceStatus === "verified") listed++;
    const freshness = priceFreshness(entry, now);
    if (!freshness.expired || freshness.sourceProblem) continue;
    const day = dayOf(freshness.verifiedAt);
    if (day == null) undated++;
    else days.push(day);
  }
  const covered = days.length + undated;
  if (!covered) return null;
  const when = days.length
    ? dayRangeLabel(Math.min(...days), Math.max(...days))
    : "at an unknown time";
  const which =
    covered === listed
      ? "Rates"
      : `${sentenceCount(covered)} of ${countWords(listed)} ${listed === 1 ? "rate" : "rates"}`;
  return `${which} last verified ${when} · a current check is needed`;
}
/** A count that opens a sentence: "Two", "24". */
const sentenceCount = (count: number) => {
  const words = countWords(count);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The page line for rates whose own source check did not confirm them (a
 * source that answered HTTP 403, billing conditions that changed and wait
 * for review): "Rates last verified 12 Sep 2026 · source checks on 30 Sep
 * 2026 did not confirm them", or null when no row is in that state. Each
 * such row keeps its own label as well; this line dates them once, above
 * the ladder that plots them. It names the check's day only when every row
 * it covers reports one, and counts what it covers when that is not every
 * listed rate. Rates that are only old are the other line's.
 */
export function checkLine(models: ModelPrice[], now = Date.now()) {
  const days: number[] = [];
  const checks: number[] = [];
  let undated = 0;
  let listed = 0;
  for (const entry of models) {
    if (entry.priceStatus === "verified") listed++;
    const freshness = priceFreshness(entry, now);
    if (!freshness.sourceProblem) continue;
    const day = dayOf(freshness.verifiedAt);
    if (day == null) undated++;
    else days.push(day);
    const checked = dayOf(entry.freshness?.checkedAt);
    if (checked != null) checks.push(checked);
  }
  const covered = days.length + undated;
  if (!covered) return null;
  const when = days.length
    ? dayRangeLabel(Math.min(...days), Math.max(...days))
    : "at an unknown time";
  const one = covered === 1;
  const which =
    covered === listed
      ? one
        ? "The rate"
        : "Rates"
      : `${sentenceCount(covered)} of ${countWords(listed)} ${listed === 1 ? "rate" : "rates"}`;
  const checkedOn =
    checks.length === covered
      ? `${one ? "a source check" : "source checks"} on ${dayRangeLabel(Math.min(...checks), Math.max(...checks))}`
      : one
        ? "a later source check"
        : "later source checks";
  return `${which} last verified ${when} · ${checkedOn} did not confirm ${one ? "it" : "them"}`;
}

/* ---- Stable payload keys --------------------------------------------------
   Polling returns the same payload most of the time. Each poll hashes what
   it received (FNV-1a over its JSON) and the view skips its state update
   when the hash is unchanged, so an idle page does no render work. */

export function payloadKey(value: unknown): string {
  const text = JSON.stringify(value) ?? "";
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}:${(hash >>> 0).toString(36)}`;
}
/**
 * A pricing payload's key without the service's per-request evaluation
 * time, which changes on every poll while the rates do not.
 */
export const pricingKey = (pricing: PricingSnapshot) =>
  payloadKey({
    ...pricing,
    pricingFreshnessPolicy: undefined,
  });

/* ---- Source health --------------------------------------------------------- */

export interface SourceHealth {
  total: number;
  parts: { status: SourceStatus; count: number }[];
}
/**
 * The service's current-state partition, or null when the service does not
 * report one (an older service) or its parts do not add up to its total.
 * Nothing is derived by subtracting overlapping counters.
 */
export function sourceHealth(
  counts: LiveStatus["counts"] | undefined,
): SourceHealth | null {
  const by = counts?.byStatus;
  if (!by) return null;
  const parts = SOURCE_STATES.map((status) => ({
    status,
    count: by[status],
  }));
  if (parts.some(({ count }) => !Number.isInteger(count) || count < 0))
    return null;
  const total = parts.reduce((sum, { count }) => sum + count, 0);
  const reported = counts?.total ?? counts?.sources;
  if (reported != null && reported !== total) return null;
  return { total, parts };
}

/* ---- Rate ladder ----------------------------------------------------------
   Listed rates compared within one currency (never converted) on a log
   scale whose ticks are 1, 2 and 5 × 10^k and whose range contains every
   listed rate. A price is not a quality rank, and the head says so. */

export interface LogScale {
  min: number;
  max: number;
  ticks: number[];
}
const tidy = (value: number) => Number(value.toPrecision(12));
const floorNice = (value: number) => {
  const power = 10 ** Math.floor(Math.log10(value));
  const m = tidy(value / power);
  return tidy((m >= 5 ? 5 : m >= 2 ? 2 : 1) * power);
};
const ceilNice = (value: number) => {
  const power = 10 ** Math.floor(Math.log10(value));
  const m = tidy(value / power);
  return tidy((m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * power);
};
/** A log scale on 1-2-5 ticks containing every positive value, or null without one. */
export function logScale(values: number[]): LogScale | null {
  const positive = values.filter((v) => Number.isFinite(v) && v > 0);
  if (!positive.length) return null;
  const min = floorNice(Math.min(...positive));
  let max = ceilNice(Math.max(...positive));
  if (max <= min) max = ceilNice(tidy(min * 1.5));
  const ticks: number[] = [];
  for (
    let power = Math.floor(Math.log10(min));
    power <= Math.ceil(Math.log10(max));
    power++
  )
    for (const step of [1, 2, 5]) {
      const tick = tidy(step * 10 ** power);
      if (tick >= min && tick <= max) ticks.push(tick);
    }
  return { min, max, ticks };
}
/** Where a value sits on a log scale, 0–100 (percent of the lane). */
export function logPosition(scale: LogScale, value: number) {
  const span = Math.log10(scale.max) - Math.log10(scale.min);
  if (!(span > 0) || !(value > 0)) return 0;
  return ((Math.log10(value) - Math.log10(scale.min)) / span) * 100;
}

export interface LadderRow {
  modelId: string;
  modelName: string;
  provider: string;
  input: number | null;
  output: number | null;
  /** Tiers beyond the listed default rate. */
  extraTiers: number;
  /** When the listed rates were last verified (ISO), or null. */
  verifiedAt: string | null;
}
export interface RateLadder {
  currency: string;
  rows: LadderRow[];
  scale: LogScale | null;
  /** The day or days its rates were last verified: "Verified 12 Sep 2026". */
  verified: string;
}
/**
 * The date of a ladder's figures, in the rows' own words: "Verified 12 Sep
 * 2026", "Verified 10–12 Sep 2026", with "· two undated" when some rows
 * carry no verification day, or "Undated" when none does.
 */
export function ladderVerified(rows: Pick<LadderRow, "verifiedAt">[]) {
  const days = rows
    .map((row) => dayOf(row.verifiedAt))
    .filter((day): day is number => day != null);
  const undated = rows.length - days.length;
  if (!days.length) return "Undated";
  const when = `Verified ${dayRangeLabel(Math.min(...days), Math.max(...days))}`;
  return undated ? `${when} · ${countWords(undated)} undated` : when;
}
/**
 * One ladder per currency: every verified identity's default listed input
 * and output, sorted by input, then output, then name. Values are the
 * ledger's own numbers; nothing is converted or combined.
 */
export function rateLadders(models: ModelPrice[]): RateLadder[] {
  const byCurrency = new Map<string, LadderRow[]>();
  for (const entry of models) {
    if (entry.priceStatus !== "verified") continue;
    const rows = byCurrency.get(entry.currency) ?? [];
    rows.push({
      modelId: entry.modelId,
      modelName: entry.modelName,
      provider: entry.provider,
      input: entry.input,
      output: entry.output,
      extraTiers: Math.max(0, (entry.tiers?.length ?? 0) - 1),
      verifiedAt: entry.freshness?.lastSuccessAt || entry.verifiedAt || null,
    });
    byCurrency.set(entry.currency, rows);
  }
  const order = (value: number | null) =>
    value != null && Number.isFinite(value) ? value : Infinity;
  return [...byCurrency]
    .map(([currency, rows]) => ({
      currency,
      rows: rows.sort(
        (a, b) =>
          order(a.input) - order(b.input) ||
          order(a.output) - order(b.output) ||
          a.modelName.localeCompare(b.modelName),
      ),
      scale: logScale(rows.flatMap((row) => [row.input ?? 0, row.output ?? 0])),
      verified: ladderVerified(rows),
    }))
    .sort(
      (a, b) =>
        b.rows.length - a.rows.length || a.currency.localeCompare(b.currency),
    );
}

export async function liveRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    signal: init?.signal || AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.error === "string"
        ? body.error
        : `Local service returned HTTP ${response.status}.`,
    );
  }
  return response.json() as Promise<T>;
}
