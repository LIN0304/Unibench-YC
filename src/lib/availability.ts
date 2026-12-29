/**
 * API availability: is a model still served by its provider's API (SPEC §6)?
 *
 * The scheduled monitor (built to run as a GitHub workflow once
 * `ci/api-availability.yml` is installed; see ci/README.md) reads each
 * provider's own API docs and writes `data/availability/*`. A model that stops
 * being supported is marked Unavailable and never deleted. This module only
 * reads that data:
 *
 * - `status.json` and `checks.json` are imported statically. `status.json` is
 *   the compact, columnar file the eager views need (Model scores, Frontier
 *   lab, the Model Card), kept under its 60 kB budget;
 * - `models.json` (verbatim snippets, evidence and per-row history) loads only
 *   through `loadAvailabilityDetail()`, for a Why? disclosure or the API
 *   availability tab. `history.jsonl` is never imported.
 *
 * Words are built here and nowhere else, so "Unavailable" means one thing on
 * every page: retired or no longer listed. A last-supported date is printed
 * only when the provider's docs print one; it is never inferred.
 */

import { isHeld } from "./publicModels";
import statusFile from "../../data/availability/status.json";
import checksFile from "../../data/availability/checks.json";

export type AvailabilityStatus =
  | "available"
  | "deprecated"
  | "retired"
  | "unlisted"
  | "unknown"
  | "not-applicable";

export type RetirementDateKind = "exact" | "not-before" | "tba" | "none";

export type AvailabilityOrigin =
  | "monitor"
  | "history-confirmed"
  | "history-unverified"
  | "migrated-apiLifecycle"
  | "catalog"
  /** No source has said anything about this row yet. */
  | "unchecked";

export type SkuKind =
  | "api"
  | "restricted"
  | "harness-config"
  | "base-checkpoint"
  | "internal-eval-config"
  | "open-weights-only";

export const FIRST_PARTY = "first-party-api";

/** One model on one platform, as `status.json` carries it. */
export interface AvailabilityRow {
  key: string;
  modelId: string | null;
  catalogModelId: string | null;
  provider: string;
  platform: string;
  skuKind: SkuKind;
  apiIds: string[];
  status: AvailabilityStatus;
  /** The provider's term, without its parenthesis ("Legacy", "Retired"). */
  providerState: string | null;
  deprecatedAt: string | null;
  retirementDate: string | null;
  retirementDateKind: RetirementDateKind;
  retirementNotBefore: string | null;
  lastSupportedDate: string | null;
  /** The replacement's API id when the docs name one. */
  replacement: string | null;
  routesTo: string | null;
  /** Links to the sources that disagree, when they do. */
  conflict: string[] | null;
  statusSince: string | null;
  lastCheckedAt: string | null;
  firstEvidenceUrl: string | null;
  origin: AvailabilityOrigin;
}

export interface SourceCheck {
  provider: string;
  platform: string;
  role: string;
  enabled: boolean;
  url: string;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  status: "ok" | "error" | "pending";
  consecutiveFailures: number;
  failingSince: string | null;
  sha256: string | null;
  error: string | null;
}

export interface ChecksFile {
  runAt: string | null;
  seededAt?: string | null;
  lastRun?: { id: string; at: string; kind: "scheduled" | "local" } | null;
  lastScheduledRunAt?: string | null;
  sources: Record<string, SourceCheck>;
}

interface StatusFile {
  builtAt: string;
  seededAt: string | null;
  platformScopes: Record<string, string>;
  columns: string[];
  tables: Record<string, unknown[]>;
  rows: unknown[][];
}

const TABLE_COLUMNS = new Set([
  "provider",
  "platform",
  "skuKind",
  "origin",
  "firstEvidenceUrl",
]);

/**
 * `status.json` back to whole rows. The writer (backend/availability.py
 * derive_status) stores repeated strings as table indexes and drops three
 * fields it can rebuild: a `ledger:` model id equal to `ledger:` + key, a
 * catalog id equal to the model id, and API ids equal to the key's id part.
 */
export function expandStatus(file: StatusFile): AvailabilityRow[] {
  return file.rows.map((values) => {
    const raw: Record<string, unknown> = {};
    file.columns.forEach((column, index) => {
      let value = index < values.length ? values[index] : null;
      if (TABLE_COLUMNS.has(column) && typeof value === "number")
        value = file.tables[column][value];
      raw[column] = value ?? null;
    });
    const key = raw.key as string;
    const platform = raw.platform as string;
    const modelId =
      (raw.modelId as string | null) ??
      (platform === FIRST_PARTY && !raw.catalogModelId
        ? `ledger:${key}`
        : null);
    return {
      ...(raw as unknown as AvailabilityRow),
      modelId,
      catalogModelId:
        raw.catalogModelId === true
          ? modelId
          : ((raw.catalogModelId as string | null) ?? null),
      apiIds: (raw.apiIds as string[] | null) ?? [
        key.slice(key.indexOf(":") + 1),
      ],
      skuKind: ((raw.skuKind as SkuKind | null) ?? "api") as SkuKind,
      retirementDateKind:
        ((raw.retirementDateKind as RetirementDateKind | null) ??
          "none") as RetirementDateKind,
    };
  });
}

const STATUS = statusFile as unknown as StatusFile;
const ROWS: readonly AvailabilityRow[] = expandStatus(STATUS);
export const AVAILABILITY_CHECKS = checksFile as unknown as ChecksFile;
export const AVAILABILITY_BUILT_AT = STATUS.builtAt;

const fold = (value: string) => value.trim().toLowerCase();
const BY_MODEL = new Map<string, AvailabilityRow>();
const BY_API = new Map<string, AvailabilityRow>();
/**
 * Whether a row is the one its model id is named after. A release-ledger
 * model can hold several API ids (gemini-2.0-flash and gemini-2.0-flash-001),
 * each its own row with the same model id; the model's own status is the row
 * of the id it is named after, never the last row read.
 */
const namesake = (row: AvailabilityRow) => {
  if (!row.modelId) return false;
  if (row.catalogModelId === row.modelId) return true;
  const tail = fold(row.modelId.slice(row.modelId.lastIndexOf(":") + 1));
  return row.apiIds.some((apiId) => fold(apiId) === tail);
};
for (const row of ROWS) {
  if (row.modelId) {
    const id = `${row.platform}|${row.modelId}`;
    const held = BY_MODEL.get(id);
    if (!held || (!namesake(held) && namesake(row))) BY_MODEL.set(id, row);
  }
  BY_MODEL.set(`${row.platform}|${row.key}`, row);
  for (const apiId of row.apiIds) {
    const id = `${row.platform}|${fold(apiId)}`;
    if (!BY_API.has(id)) BY_API.set(id, row);
  }
}

/** Every row, catalog and ledger-only identities and platform rows alike. */
export function availabilityRows(): readonly AvailabilityRow[] {
  return ROWS;
}

/**
 * The row for a catalog or ledger model id, a row key, or an API id
 * (case-folded), on one platform. A Tinker or Vertex row never answers for
 * the model maker's own API (D-28): pass its platform to read it.
 */
export function availabilityFor(
  id: string,
  platform: string = FIRST_PARTY,
): AvailabilityRow | null {
  return (
    BY_MODEL.get(`${platform}|${id}`) ??
    BY_API.get(`${platform}|${fold(id)}`) ??
    null
  );
}

/** First-party rows for a release-ledger model's API ids. */
export function lifecycleForLedger(
  apiIds: readonly string[],
  platform: string = FIRST_PARTY,
): AvailabilityRow[] {
  const found: AvailabilityRow[] = [];
  for (const apiId of apiIds) {
    const row = BY_API.get(`${platform}|${fold(apiId)}`);
    if (row && !found.includes(row)) found.push(row);
  }
  return found;
}

/** Retired or no longer listed: the only two states the site calls Unavailable. */
export function isUnavailable(
  row: Pick<AvailabilityRow, "status"> | null | undefined,
): boolean {
  return row?.status === "retired" || row?.status === "unlisted";
}

const GLYPHS: Record<AvailabilityStatus, string> = {
  available: "●",
  deprecated: "◐",
  retired: "⊘",
  unlisted: "◌",
  unknown: "?",
  "not-applicable": "–",
};

export function glyphFor(status: AvailabilityStatus): string {
  return GLYPHS[status] ?? "?";
}

/** The overlay glyph for stale and conflicting rows (SPEC §6.2). */
export const OVERLAY_GLYPH = "▲";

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

const dayNumber = (date: string): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return null;
  const value = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isNaN(value) ? null : value / 86_400_000;
};

/** "20 Apr 2026" from "2026-04-20" or an ISO time. The provider's calendar date, no zone shift. */
export function formatAvailabilityDate(
  date: string | null | undefined,
): string {
  if (!date) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return date;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

/** Whole days from `today` to `date` (negative once it has passed). */
export function daysUntil(date: string, today: string): number {
  const target = dayNumber(date);
  const from = dayNumber(today);
  if (target == null || from == null) return Number.NaN;
  return Math.round(target - from);
}

/**
 * The day countdowns count from: the build date in production, the client's
 * date in local development. Countdowns never tick; more than 7 days after
 * the build they read "as of <build date>" (SPEC §6.6).
 */
export function countdownToday(clientNow: Date = new Date()): {
  today: string;
  asOf: string | null;
} {
  const client = clientNow.toISOString().slice(0, 10);
  const build =
    (import.meta.env?.VITE_BUILD_DATE as string | undefined) ?? null;
  if (!build || import.meta.env?.DEV) return { today: client, asOf: null };
  return { today: build, asOf: daysUntil(client, build) < -7 ? build : null };
}

export interface StaleInfo {
  /** The last day the failing source answered. */
  asOf: string | null;
  /** When the current run of failures began. */
  since: string | null;
}

const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * Stale when an enabled source for this row's provider and platform has
 * failed for more than 48 hours. The row keeps its last known status.
 */
export function staleFor(
  row: Pick<AvailabilityRow, "provider" | "platform">,
  checks: ChecksFile = AVAILABILITY_CHECKS,
  now: Date = new Date(),
): StaleInfo | null {
  for (const entry of Object.values(checks.sources ?? {})) {
    if (entry.provider !== row.provider || entry.platform !== row.platform)
      continue;
    if (!entry.enabled || entry.status !== "error") continue;
    const reference = entry.lastSuccessAt ?? entry.failingSince;
    if (!reference) continue;
    if (now.getTime() - Date.parse(reference) > STALE_AFTER_MS)
      return { asOf: entry.lastSuccessAt, since: entry.failingSince };
  }
  return null;
}

export interface AvailabilityWords {
  status: AvailabilityStatus;
  glyph: string;
  headline:
    | "Available"
    | "Deprecated"
    | "Unavailable"
    | "Not checked"
    | "Not an API model";
  /** The tag's words, e.g. "Unavailable · retired 20 Apr 2026". */
  label: string;
  /** Further facts in order: Legacy, a countdown, Last supported, routing. */
  qualifiers: string[];
  /** Stale and conflict overlays, each with its own words. */
  overlays: string[];
  /** Under 30 days to an exact retirement date. */
  soon: boolean;
  platformNote: string;
}

export interface WordOptions {
  /** Prints "as of <date>" after a countdown (production builds older than 7 days). */
  asOf?: string | null;
  stale?: StaleInfo | null;
  /** Override for the platform sentence; by default it comes from the data. */
  platformScopes?: Record<string, string>;
}

const PLATFORM_NOTES: Record<string, string> = {
  tinker:
    "On Tinker, Thinking Machines Lab's platform. The model maker's own API is not covered.",
  vertex: "On Google Cloud Vertex AI. The Gemini API sets its own dates.",
};

/** Where the status holds: "On the first-party API. Partner clouds set their own dates." */
export function platformNote(
  row: Pick<AvailabilityRow, "provider" | "platform">,
  scopes: Record<string, string> = STATUS.platformScopes ?? {},
): string {
  if (row.platform !== FIRST_PARTY)
    return (
      PLATFORM_NOTES[row.platform] ??
      `On ${row.platform}. The model maker's own API is not covered.`
    );
  const scope = scopes[`${row.provider}|${row.platform}`];
  if (scope) return `On ${scope}.`;
  return "On the first-party API. Partner clouds set their own dates.";
}

const legacy = (row: AvailabilityRow) =>
  /^legacy\b/i.test(row.providerState ?? "");

/**
 * The words for one row on one day (SPEC §6.2). Pure: `today` is passed in.
 * "Unavailable" is returned only for retired and unlisted rows.
 */
export function availabilityWords(
  row: AvailabilityRow | null | undefined,
  today: string,
  options: WordOptions = {},
): AvailabilityWords {
  const status: AvailabilityStatus = row?.status ?? "unknown";
  const qualifiers: string[] = [];
  const overlays: string[] = [];
  let headline: AvailabilityWords["headline"];
  let detail: string | null = null;
  let soon = false;
  const date = formatAvailabilityDate;
  if (!row || status === "unknown") {
    headline = "Not checked";
  } else if (status === "not-applicable") {
    headline = "Not an API model";
  } else if (status === "available") {
    headline = "Available";
    if (legacy(row)) qualifiers.push("Legacy");
  } else if (status === "deprecated") {
    headline = "Deprecated";
    if (row.retirementDateKind === "exact" && row.retirementDate) {
      detail = `retires ${date(row.retirementDate)}`;
      const days = daysUntil(row.retirementDate, today);
      if (days < 0)
        qualifiers.push(
          "retirement date passed · not confirmed by a docs check",
        );
      else if (days < 30) {
        soon = true;
        const count =
          days === 0 ? "today" : `in ${days} ${days === 1 ? "day" : "days"}`;
        qualifiers.push(
          options.asOf ? `${count} as of ${date(options.asOf)}` : count,
        );
      }
    } else if (
      row.retirementDateKind === "not-before" &&
      row.retirementNotBefore
    ) {
      // A passed not-before date changes nothing: it was never a retirement date.
      detail = `retirement not before ${date(row.retirementNotBefore)}`;
    } else {
      detail = "retirement date not announced";
    }
  } else if (status === "retired") {
    headline = "Unavailable";
    if (row.retirementDateKind === "exact" && row.retirementDate)
      detail = `retired ${date(row.retirementDate)}`;
    else {
      detail = "retirement date not published";
      if (row.retirementDateKind === "not-before" && row.retirementNotBefore)
        qualifiers.push(
          `shutdown announced for no earlier than ${date(row.retirementNotBefore)}`,
        );
    }
  } else {
    headline = "Unavailable";
    detail = row.statusSince
      ? `no longer listed since ${date(row.statusSince)}`
      : "no longer listed";
  }
  if (
    row &&
    (status === "retired" || status === "unlisted") &&
    row.lastSupportedDate
  )
    qualifiers.push(`Last supported ${date(row.lastSupportedDate)}`);
  if (row?.routesTo && status === "retired")
    qualifiers.push(
      `the provider's notice said requests to this id would be routed to ${row.routesTo}`,
    );
  if (row && options.stale) {
    const parts = [];
    if (options.stale.asOf) parts.push(`as of ${date(options.stale.asOf)}`);
    if (options.stale.since)
      parts.push(`docs unreachable since ${date(options.stale.since)}`);
    if (parts.length) overlays.push(parts.join(" · "));
  }
  if (row?.conflict?.length) overlays.push("sources disagree");
  return {
    status,
    glyph: glyphFor(status),
    headline,
    label: detail ? `${headline} · ${detail}` : headline,
    qualifiers,
    overlays,
    soon,
    platformNote: row
      ? platformNote(row, options.platformScopes)
      : "On the first-party API. Partner clouds set their own dates.",
  };
}

export interface Freshness {
  state: "seeded" | "fresh" | "stale";
  /** Real text for the frame line, e.g. "API DOCS MONITOR :: CHECKED 21 OCT 2026". */
  frame: string;
  words: string;
  checkedAt: string | null;
}

/**
 * How current the monitor is, from the date of its last scheduled run. A local
 * run also writes each source's lastSuccessAt, so the newest source read is not
 * evidence that the schedule ran; only lastScheduledRunAt is. Before the first
 * scheduled run it says so (SPEC §6.5).
 */
export function freshness(
  checks: ChecksFile = AVAILABILITY_CHECKS,
  now: Date = new Date(),
): Freshness {
  const upper = (date: string) => formatAvailabilityDate(date).toUpperCase();
  const lastRun = checks.lastScheduledRunAt ?? null;
  if (!lastRun) {
    const seeded = checks.seededAt ?? STATUS.seededAt;
    return {
      state: "seeded",
      frame: seeded
        ? `API DOCS MONITOR :: SEEDED ${upper(seeded)}`
        : "API DOCS MONITOR :: NOT RUN",
      words: seeded
        ? `Seeded from sourced history on ${formatAvailabilityDate(seeded)}; the scheduled monitor has not run yet.`
        : "The scheduled monitor has not run yet.",
      checkedAt: null,
    };
  }
  if (now.getTime() - Date.parse(lastRun) > STALE_AFTER_MS)
    return {
      state: "stale",
      frame: `API DOCS MONITOR :: LAST SCHEDULED RUN ${upper(lastRun)}`,
      words: `No scheduled run since ${formatAvailabilityDate(lastRun)}.`,
      checkedAt: lastRun,
    };
  return {
    state: "fresh",
    frame: `API DOCS MONITOR :: LAST SCHEDULED RUN ${upper(lastRun)}`,
    words:
      "Checked every 6 hours by a scheduled job; a change is recorded after two consecutive checks agree.",
    checkedAt: lastRun,
  };
}

/** The provider tiles of the API availability tab, in providers.py order. */
export const AVAILABILITY_PROVIDERS = [
  "Alibaba",
  "Anthropic",
  "DeepSeek",
  "Google",
  "Meta",
  "MiniMax",
  "Mistral AI",
  "Moonshot AI",
  "NVIDIA",
  "OpenAI",
  "SpaceXSI",
  "Tencent",
  "Thinking Machines Lab",
  "Xiaomi",
  "Z.ai",
] as const;

export interface AvailabilityCounts {
  available: number;
  deprecated: number;
  unavailable: number;
  notChecked: number;
  notApplicable: number;
  /** API products (configurations excluded): the meter's whole. */
  mapped: number;
  /** API products whose status is known: the meter's part. */
  checked: number;
}

export interface ProviderSummary {
  provider: string;
  platform: string;
  counts: AvailabilityCounts;
  sources: { enabled: number; lastSuccessAt: string | null; failing: number };
  /** Third-party platform rows operated by this provider (Tinker, Vertex AI). */
  platforms: ProviderSummary[];
}

function countRows(rows: readonly AvailabilityRow[]): AvailabilityCounts {
  const counts: AvailabilityCounts = {
    available: 0,
    deprecated: 0,
    unavailable: 0,
    notChecked: 0,
    notApplicable: 0,
    mapped: 0,
    checked: 0,
  };
  for (const row of rows) {
    if (row.status === "available") counts.available += 1;
    else if (row.status === "deprecated") counts.deprecated += 1;
    else if (isUnavailable(row)) counts.unavailable += 1;
    else if (row.status === "not-applicable") counts.notApplicable += 1;
    else counts.notChecked += 1;
    if (row.status !== "not-applicable") {
      counts.mapped += 1;
      if (row.status !== "unknown") counts.checked += 1;
    }
  }
  return counts;
}

function sourceHealth(checks: ChecksFile, provider: string, platform: string) {
  const entries = Object.values(checks.sources ?? {}).filter(
    (entry) =>
      entry.provider === provider &&
      entry.platform === platform &&
      entry.enabled,
  );
  const successes = entries
    .map((entry) => entry.lastSuccessAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  return {
    enabled: entries.length,
    lastSuccessAt: successes.at(-1) ?? null,
    failing: entries.filter((entry) => entry.status === "error").length,
  };
}

/** Counts per provider, with platform rows nested under their operator (D-28). */
export function providerSummary(
  rows: readonly AvailabilityRow[] = ROWS,
  checks: ChecksFile = AVAILABILITY_CHECKS,
): ProviderSummary[] {
  return AVAILABILITY_PROVIDERS.map((provider) => {
    const own = rows.filter((row) => row.provider === provider);
    const platforms = [...new Set(own.map((row) => row.platform))].filter(
      (platform) => platform !== FIRST_PARTY,
    );
    return {
      provider,
      platform: FIRST_PARTY,
      counts: countRows(own.filter((row) => row.platform === FIRST_PARTY)),
      sources: sourceHealth(checks, provider, FIRST_PARTY),
      platforms: platforms.map((platform) => ({
        provider,
        platform,
        counts: countRows(own.filter((row) => row.platform === platform)),
        sources: sourceHealth(checks, provider, platform),
        platforms: [],
      })),
    };
  });
}

/* ------------------------------------------------------------- detail -- */

export interface AvailabilityEvidence {
  sourceId: string;
  url: string | null;
  finalUrl?: string;
  sha256: string | null;
  rawPath?: string | null;
  checkedAt: string | null;
  adapter?: string;
  adapterVersion?: number;
  snippet: string;
  ref?: string;
}

export interface AvailabilityDetailRow {
  key: string;
  name?: string;
  status: AvailabilityStatus;
  providerState?: string | null;
  origin: AvailabilityOrigin;
  evidence: AvailabilityEvidence[];
  history: {
    at: string;
    from: AvailabilityStatus;
    to: AvailabilityStatus;
    sourceId: string;
    runIds: string[];
  }[];
  replacement?: {
    apiId: string | null;
    modelId: string | null;
    name?: string;
  } | null;
  conflict?: { sources: string[]; note?: string } | null;
  unverifiedClaim?: {
    providerState: string | null;
    deprecationDate: string | null;
    retirementDate: string | null;
    retirementDateKind: string | null;
    retirementNotBefore: string | null;
    sourceUrl: string | null;
    snippet: string;
  };
  [field: string]: unknown;
}

export interface AvailabilityDetail {
  builtAt: string;
  recentChanges: {
    at: string;
    key: string;
    modelId: string | null;
    provider: string;
    platform: string;
    apiId: string | null;
    from: AvailabilityStatus;
    to: AvailabilityStatus;
    retirementDate: string | null;
    retirementDateKind: RetirementDateKind | null;
    url: string | null;
    sourceId: string;
  }[];
  models: AvailabilityDetailRow[];
}

let detail: Promise<AvailabilityDetail> | null = null;

/** models.json, loaded once and only when a disclosure or the tab needs it. */
export function loadAvailabilityDetail(): Promise<AvailabilityDetail> {
  detail ??= import("../../data/availability/models.json").then((module) => {
    const all = (module.default ?? module) as unknown as AvailabilityDetail;
    return {
      ...all,
      models: all.models.filter((m) => !isHeld(m.key, m.name)),
    };
  });
  return detail;
}

/**
 * The Why? disclosure line for a row the sourced history describes but no
 * independent check confirmed. The claimed date appears only here, marked.
 */
export function unverifiedNote(
  row: AvailabilityDetailRow | null | undefined,
): string | null {
  if (!row || row.origin !== "history-unverified" || !row.unverifiedClaim)
    return null;
  const claim = row.unverifiedClaim;
  const state = (claim.providerState ?? "").toLowerCase();
  const verb =
    state.startsWith("retired") || state.startsWith("shut")
      ? "retired"
      : state.startsWith("deprecat")
        ? "deprecated"
        : state.startsWith("discontinu")
          ? "discontinued"
          : state
            ? `"${claim.providerState}"`
            : "a lifecycle change";
  const when =
    claim.retirementDate &&
    (claim.retirementDateKind === "exact" || !claim.retirementDateKind)
      ? ` (Unverified: ${formatAvailabilityDate(claim.retirementDate)})`
      : claim.retirementNotBefore
        ? ` (Unverified: not before ${formatAvailabilityDate(claim.retirementNotBefore)})`
        : "";
  return `Sourced history says ${verb}${when}; not yet independently checked or seen by the monitor.`;
}
