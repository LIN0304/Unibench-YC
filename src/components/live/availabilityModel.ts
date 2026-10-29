/**
 * The API availability tab's arithmetic and words (SPEC §3.4): every count,
 * grouping and sentence the tab prints, computed from the availability data
 * so a test can recompute each number. Pure: no React, no clock (the day is
 * passed in). It lives in the live folder so it rides the tab's own chunk;
 * src/lib/availability.ts is in the entry and keeps the shared status words.
 *
 * Units are what the data counts: a row is an "entry" (one model or
 * configuration on one platform), never a model; a source in
 * data/availability/sources.json is a "listed source"; "provider" means a
 * model maker with at least one entry.
 */
import {
  FIRST_PARTY,
  formatAvailabilityDate,
  isUnavailable,
  type AvailabilityDetailRow,
  type AvailabilityRow,
  type AvailabilityStatus,
  type ChecksFile,
} from "../../lib/availability";

/* ---------------------------------------------------------------- basics -- */

/** "Maker's own API", "Tinker", "Vertex AI": where an entry's status holds. */
const PLATFORM_WORDS: Record<string, string> = {
  [FIRST_PARTY]: "Maker's own API",
  tinker: "Tinker",
  vertex: "Vertex AI",
};
export const platformWords = (platform: string) =>
  PLATFORM_WORDS[platform] ?? platform;

/** A provider's row, or one of its platform rows ("Thinking Machines Lab · Tinker"). */
export const laneWords = (provider: string, platform: string) =>
  platform === FIRST_PARTY
    ? provider
    : `${provider} · ${platformWords(platform)}`;

/** Grouped digits ("1,529"); one formatter, as the tab counts on every row. */
const DIGITS = new Intl.NumberFormat("en");
/** One count and its unit, singular or plural: "1 entry", "67 entries". */
export const counted = (n: number, one: string, many: string) =>
  `${DIGITS.format(n)} ${n === 1 ? one : many}`;

const MONTH_WORDS = [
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
/** A date known only to the month ("2025-04"). */
export const monthOnly = (date: string) => /^\d{4}-\d{2}$/.test(date);
/** "4 Jan 2024", or "Apr 2025" for a date known only to the month. */
export function dateWords(date: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(date);
  if (month) return `${MONTH_WORDS[Number(month[2]) - 1]} ${month[1]}`;
  return formatAvailabilityDate(date);
}

/** Providers with at least one entry, in a stable reading order. */
export function providersOf(rows: readonly AvailabilityRow[]): string[] {
  return [...new Set(rows.map((row) => row.provider))].sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" }),
  );
}

/** Platforms in reading order: the maker's own API first. */
const platformOrder = (platform: string) =>
  platform === FIRST_PARTY ? "0" : `1${platformWords(platform)}`;

/** Every provider row with its platform rows nested after it (17 at HEAD). */
export function lanesOf(
  rows: readonly AvailabilityRow[],
): { key: string; provider: string; platform: string }[] {
  const lanes: { key: string; provider: string; platform: string }[] = [];
  for (const provider of providersOf(rows)) {
    const platforms = [
      ...new Set(
        rows.filter((r) => r.provider === provider).map((r) => r.platform),
      ),
    ].sort((a, b) => platformOrder(a).localeCompare(platformOrder(b)));
    for (const platform of platforms)
      lanes.push({ key: `${provider}|${platform}`, provider, platform });
  }
  return lanes;
}
export const laneKey = (row: Pick<AvailabilityRow, "provider" | "platform">) =>
  `${row.provider}|${row.platform}`;

/* ---------------------------------------------------- where a date comes from */

export type SourceKind =
  | "provider documentation"
  | "provider announcement"
  | "provider forum"
  | "independent page";

/**
 * The kind of page each first-evidence host is (SPEC §3.4 EvidenceLink).
 * Every host in data/availability/status.json is listed; a host missing here
 * reads "page of unrecorded kind" and fails the unit test, so a new source
 * is never called documentation by default.
 */
export const HOST_KINDS: Readonly<Record<string, SourceKind>> = {
  "developers.openai.com": "provider documentation",
  "platform.claude.com": "provider documentation",
  "ai.google.dev": "provider documentation",
  "tinker-docs.thinkingmachines.ai": "provider documentation",
  "api-docs.deepseek.com": "provider documentation",
  "platform.minimax.io": "provider documentation",
  "docs.x.ai": "provider documentation",
  "docs.mistral.ai": "provider documentation",
  "cloud.google.com": "provider documentation",
  "docs.cloud.google.com": "provider documentation",
  "www.deepseek.com": "provider announcement",
  "discuss.ai.google.dev": "provider forum",
  "community.openai.com": "provider forum",
  "www.spheron.network": "independent page",
  "github.com": "independent page",
  "benchlm.ai": "independent page",
  "aiweekly.co": "independent page",
  "zilliz.com": "independent page",
  "www.layer3labs.io": "independent page",
  "releases.sh": "independent page",
};

export interface EvidenceSource {
  url: string;
  host: string;
  /** null for a host not in HOST_KINDS. */
  kind: SourceKind | null;
}

/** The first evidence URL's host and kind, or null when no source is recorded. */
export function evidenceSource(
  url: string | null | undefined,
): EvidenceSource | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return { url, host: url, kind: null };
  }
  return { url, host, kind: HOST_KINDS[host] ?? null };
}
export const kindWords = (kind: SourceKind | null) =>
  kind ?? "page of unrecorded kind";

export type ReadMode = "read" | "summary";
export const READ_WORDS: Record<ReadMode, string> = {
  read: "read from the page",
  summary: "quoted from a search summary; page not opened",
};

/**
 * History batches whose own notes (data/history/coverage.json) say their
 * lifecycle evidence is search-result text, not text read from the page.
 * `quote` is copied from that batch's note (the unit test checks it is
 * there); `read` matches the evidence the same note says was read from a
 * retained page all the same. Every other evidence was read from the page:
 * retained pages for the other batches, the pricing pages and the freshness
 * audit, and a fetched document for a monitor source.
 */
export const SUMMARY_BATCHES: Readonly<
  Record<string, { quote: string; read?: RegExp }>
> = {
  "releases-openai": {
    quote:
      "every lifecycle row was taken from search-result snippets of the official deprecations page or from secondary sources",
  },
  "releases-meta-xai": {
    quote:
      "Evidence strings for non-snapshot rows are text returned by WebSearch summaries",
    read: /^https?:\/\/(x\.ai\/news|research\.meta\.ai)\//,
  },
};

/** How the entry's first evidence was read, or null when it has none. */
export function readModeOf(
  detail: Pick<AvailabilityDetailRow, "evidence"> | null | undefined,
): ReadMode | null {
  const first = detail?.evidence?.[0];
  if (!first) return null;
  const batch = /^history:(.+)$/.exec(first.sourceId)?.[1];
  const rule = batch ? SUMMARY_BATCHES[batch] : undefined;
  if (!rule) return "read";
  return rule.read?.test(first.url ?? "") ? "read" : "summary";
}

/**
 * Established first-hand (R-2, C-17): the provider's own documentation or
 * announcement, read from the page. Anything else (a forum, an independent
 * page, or a provider page known only through a search summary) is drawn
 * hollow, and its row says which.
 */
export function firstHand(
  kind: SourceKind | null,
  mode: ReadMode | null,
): boolean {
  return (
    (kind === "provider documentation" || kind === "provider announcement") &&
    mode === "read"
  );
}

/** A provider-published page: its documentation or an announcement. */
export const providerPage = (kind: SourceKind | null) =>
  kind === "provider documentation" || kind === "provider announcement";

/**
 * Established first-hand as far as the page can tell (R-6): true or false
 * once the per-entry record says how the page was read (`mode` null: no
 * evidence in it), and null for a provider's own page while that record is
 * not loaded, when the page was neither read nor known to be a summary as
 * far as anything here can say. A forum, an independent page or no page is
 * never first-hand, record or not.
 */
export function firstHandState(
  kind: SourceKind | null,
  mode: ReadMode | null | undefined,
): boolean | null {
  if (!providerPage(kind)) return false;
  if (mode === undefined) return null;
  return mode === "read";
}

/* ------------------------------------------------------------- the cells -- */

export interface Cell {
  text: string;
  /** Printed in --missing ink with the dashed under-rule (R-3). */
  missing?: boolean;
}
const NOT_CHECKED: Cell = { text: "Not checked", missing: true };
const NOT_API: Cell = { text: "–", missing: true };
/** An entry no source was read for, or an evaluation configuration. */
function unread(row: AvailabilityRow): Cell | null {
  if (row.status === "not-applicable") return NOT_API;
  if (row.status === "unknown") return NOT_CHECKED;
  return null;
}

export const RETIREMENT_KIND_WORDS = {
  exact: "exact",
  "not-before": "not before",
  tba: "to be announced",
  none: "not stated",
} as const;

/** The retirement date and its kind: "4 Jan 2024 · exact", "not before 7 Oct 2027". */
export function retirementCell(row: AvailabilityRow): Cell {
  const blank = unread(row);
  if (blank) return blank;
  if (row.retirementDateKind === "exact" && row.retirementDate)
    return { text: `${dateWords(row.retirementDate)} · exact` };
  if (row.retirementDateKind === "not-before" && row.retirementNotBefore)
    return {
      text: `not before ${dateWords(row.retirementNotBefore)}`,
    };
  if (row.retirementDateKind === "tba") return { text: "to be announced" };
  return { text: "Not stated", missing: true };
}

export function deprecationCell(row: AvailabilityRow): Cell {
  const blank = unread(row);
  if (blank) return blank;
  return row.deprecatedAt
    ? {
        text: monthOnly(row.deprecatedAt)
          ? `${dateWords(row.deprecatedAt)} (month only)`
          : dateWords(row.deprecatedAt),
      }
    : { text: "Not stated", missing: true };
}

export function replacementCell(row: AvailabilityRow): Cell {
  const blank = unread(row);
  if (blank) return blank;
  return row.replacement
    ? { text: row.replacement }
    : { text: "None named", missing: true };
}

/**
 * The last day an entry was supported (the owner's rule, 28 Oct 2026): a
 * last-supported date its source prints, or else the exact retirement date a
 * provider's own documentation or announcement gives, read from that page
 * and named with it. "Last supported <date>" once the date has passed,
 * "Supported until <date>" while it is ahead. Never inferred from a forum or
 * an independent page, from a provider page known only through a search
 * summary (`mode` "summary"), from a not-before date or from no date.
 */
export interface LastSupported {
  date: string;
  words: string;
  /** True when it is the provider page's retirement date, not a printed last-supported date. */
  fromRetirement: boolean;
}
export function lastSupported(
  row: AvailabilityRow,
  kind: SourceKind | null,
  mode: ReadMode | null | undefined,
  today: string,
): LastSupported | null {
  const say = (date: string) =>
    date < today
      ? `Last supported ${dateWords(date)}`
      : `Supported until ${dateWords(date)}`;
  if (row.status === "unknown" || row.status === "not-applicable") return null;
  if (row.lastSupportedDate)
    return {
      date: row.lastSupportedDate,
      words: say(row.lastSupportedDate),
      fromRetirement: false,
    };
  if (
    row.retirementDateKind === "exact" &&
    row.retirementDate &&
    firstHand(kind, mode ?? null)
  )
    return {
      date: row.retirementDate,
      words: say(row.retirementDate),
      fromRetirement: true,
    };
  return null;
}
export function lastSupportedCell(
  row: AvailabilityRow,
  kind: SourceKind | null,
  mode: ReadMode | null | undefined,
  today: string,
): Cell {
  const blank = unread(row);
  if (blank) return blank;
  const last = lastSupported(row, kind, mode, today);
  if (last) return { text: last.words };
  if (row.retirementDateKind === "exact" && row.retirementDate) {
    // A provider's own page whose read mode is in the record that did not
    // load: whether it was read is unknown, so nothing is said either way.
    if (firstHandState(kind, mode) === null)
      return {
        text: "Unknown: how the page was read is not loaded",
        missing: true,
      };
    // A retirement date with no provider page read behind it.
    return { text: "Not read on a provider page", missing: true };
  }
  return { text: "Not stated", missing: true };
}

/* ------------------------------------------------------------- freshness -- */

/**
 * What is still open in the availability request (SPEC §0.2), one sentence
 * built from the data; each clause drops out once the data closes it, and
 * the sentence goes with the last one.
 */
export function openItems(
  rows: readonly AvailabilityRow[],
  checks: ChecksFile,
): string | null {
  const c = coverage(rows, checks, []);
  const items: string[] = [];
  if (!checks.lastScheduledRunAt)
    items.push(
      "the scheduled monitor has not run, so no status here was set by it",
    );
  if (c.notRead > 0)
    items.push(
      `${c.notRead} of the ${c.enabled} enabled sources have not been read`,
    );
  if (c.noSource.length)
    items.push(
      `${listWords(c.noSource)} ${c.noSource.length === 1 ? "has" : "have"} no listed source`,
    );
  if (c.allDisabled.length)
    items.push(
      `${listWords(c.allDisabled.map((p) => `${p}'s`))} listed ${c.allDisabled.length === 1 ? "source is" : "sources are"} disabled`,
    );
  for (const gap of c.platformOnly)
    items.push(
      `${gap.provider}'s own API has no enabled source (${counted(gap.ownEntries, "entry", "entries")})`,
    );
  if (!items.length) return null;
  return `Open items: ${items.join("; ")}.`;
}

/** "a, b and c". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/* -------------------------------------------------------------- coverage -- */

/** A listed source's note, from data/availability/sources.json. */
export interface ListedSourceNote {
  id: string;
  role?: string;
  notes?: string | null;
}

const ROLE_WORDS: Record<string, string> = {
  changelog: "release notes",
  "models-list": "models list",
  lifecycle: "lifecycle page",
};

export interface Coverage {
  listed: number;
  enabled: number;
  /** Providers with at least one entry. */
  providers: number;
  /** Of those, providers with at least one enabled source on any platform. */
  covered: number;
  disabled: number;
  /** Disabled provider pages whose URL is not confirmed: provider names. */
  unconfirmed: string[];
  /** Disabled provider pages without a reviewed adapter: "MiniMax release notes". */
  noAdapter: string[];
  /** Disabled pages the sourced history cites (ids starting "history-"). */
  historyCited: number;
  /** Disabled for any other reason. */
  otherDisabled: number;
  /** Providers with entries and no listed source at all. */
  noSource: string[];
  /** Providers whose listed sources are all disabled. */
  allDisabled: string[];
  /** Providers whose enabled sources cover a partner platform only. */
  platformOnly: {
    provider: string;
    enabled: number;
    platforms: string[];
    ownEntries: number;
  }[];
  /** Enabled sources read at least once, and not read. */
  read: number;
  notRead: number;
  /** When every read was the last run's and that run was local: its date. */
  localRunOn: string | null;
}

export function coverage(
  rows: readonly AvailabilityRow[],
  checks: ChecksFile,
  notes: readonly ListedSourceNote[],
): Coverage {
  const sources = Object.entries(checks.sources ?? {});
  const enabled = sources.filter(([, s]) => s.enabled);
  const providers = providersOf(rows);
  const noteOf = new Map(notes.map((n) => [n.id, n]));
  const unconfirmed: string[] = [];
  const noAdapter: string[] = [];
  let historyCited = 0;
  let otherDisabled = 0;
  for (const [id, s] of sources) {
    if (s.enabled) continue;
    const note = noteOf.get(id)?.notes ?? "";
    if (id.startsWith("history-")) historyCited += 1;
    else if (/unverified url/i.test(note)) unconfirmed.push(s.provider);
    else if (/reviewed adapter/i.test(note))
      noAdapter.push(
        `${s.provider} ${ROLE_WORDS[noteOf.get(id)?.role ?? s.role] ?? "page"}`,
      );
    else otherDisabled += 1;
  }
  const listedBy = (p: string) => sources.filter(([, s]) => s.provider === p);
  const noSource = providers.filter((p) => listedBy(p).length === 0);
  const allDisabled = providers.filter(
    (p) => listedBy(p).length > 0 && listedBy(p).every(([, s]) => !s.enabled),
  );
  const platformOnly = providers.flatMap((provider) => {
    const on = enabled.filter(([, s]) => s.provider === provider);
    const ownEntries = rows.filter(
      (r) => r.provider === provider && r.platform === FIRST_PARTY,
    ).length;
    if (!on.length || ownEntries === 0) return [];
    if (on.some(([, s]) => s.platform === FIRST_PARTY)) return [];
    return [
      {
        provider,
        enabled: on.length,
        platforms: [...new Set(on.map(([, s]) => platformWords(s.platform)))],
        ownEntries,
      },
    ];
  });
  const read = enabled.filter(([, s]) => s.lastSuccessAt).length;
  const lastRun = checks.lastRun ?? null;
  const localRunOn =
    read > 0 &&
    lastRun?.kind === "local" &&
    !checks.lastScheduledRunAt &&
    enabled.every(([, s]) => !s.lastSuccessAt || s.lastSuccessAt === lastRun.at)
      ? lastRun.at
      : null;
  return {
    listed: sources.length,
    enabled: enabled.length,
    providers: providers.length,
    covered: providers.filter((p) => enabled.some(([, s]) => s.provider === p))
      .length,
    disabled: sources.length - enabled.length,
    unconfirmed,
    noAdapter,
    historyCited,
    otherDisabled,
    noSource,
    allDisabled,
    platformOnly,
    read,
    notRead: enabled.length - read,
    localRunOn,
  };
}

/** The coverage line (SPEC §3.4 item 2), every number from `coverage()`. */
export function coverageSentence(c: Coverage): string {
  const parts: string[] = [
    `${c.enabled} of ${c.listed} listed sources are enabled, covering ${c.covered} of the ${c.providers} providers with entries.`,
  ];
  if (c.disabled > 0) {
    const reasons: string[] = [];
    if (c.unconfirmed.length)
      reasons.push(
        `${counted(c.unconfirmed.length, "provider page", "provider pages")} whose URL has not been confirmed (${listWords(c.unconfirmed)})`,
      );
    if (c.noAdapter.length)
      reasons.push(
        `${counted(c.noAdapter.length, "provider page", "provider pages")} without a reviewed adapter (${listWords(c.noAdapter)})`,
      );
    if (c.historyCited)
      reasons.push(
        `${counted(c.historyCited, "page", "pages")} cited by the sourced history that no person has reviewed yet`,
      );
    if (c.otherDisabled)
      reasons.push(
        `${counted(c.otherDisabled, "other source", "other sources")}`,
      );
    parts.push(`${c.disabled} stay disabled: ${listWords(reasons)}.`);
  }
  if (c.noSource.length)
    parts.push(
      `${listWords(c.noSource)} ${c.noSource.length === 1 ? "has" : "have"} no listed source.`,
    );
  for (const gap of c.platformOnly)
    parts.push(
      `${gap.provider}'s ${counted(gap.enabled, "enabled source covers", "enabled sources cover")} ${listWords(gap.platforms)} only; its own ${counted(gap.ownEntries, "API entry has", "API entries have")} none.`,
    );
  if (c.enabled > 0) {
    if (c.read === 0)
      parts.push(`None of the ${c.enabled} enabled sources has been read.`);
    else
      parts.push(
        `${c.read} of the ${c.enabled} enabled sources ${c.read === 1 ? "has" : "have"} been read${
          c.localRunOn
            ? ` once, in a local run on ${formatAvailabilityDate(c.localRunOn)}`
            : ""
        }; ${c.notRead} ${c.notRead === 1 ? "has" : "have"} not been read.`,
      );
  }
  return parts.join(" ");
}

/** One row per provider and platform: entries and the sources behind them. */
export interface ProviderCoverageRow {
  key: string;
  provider: string;
  platform: string;
  entries: number;
  enabled: number;
  listed: number;
  read: number;
}
export function providerCoverage(
  rows: readonly AvailabilityRow[],
  checks: ChecksFile,
): ProviderCoverageRow[] {
  const sources = Object.values(checks.sources ?? {});
  return lanesOf(rows).map(({ key, provider, platform }) => {
    const mine = sources.filter(
      (s) => s.provider === provider && s.platform === platform,
    );
    return {
      key,
      provider,
      platform,
      entries: rows.filter(
        (r) => r.provider === provider && r.platform === platform,
      ).length,
      enabled: mine.filter((s) => s.enabled).length,
      listed: mine.length,
      read: mine.filter((s) => s.enabled && s.lastSuccessAt).length,
    };
  });
}

/* ------------------------------------------------------- status per entry -- */

/** The glyph groups in reading order (R-16). */
export const STATUS_ORDER: readonly AvailabilityStatus[] = [
  "available",
  "deprecated",
  "retired",
  "unlisted",
  "unknown",
  "not-applicable",
];
/** Each state's words in a count: "28 deprecated", "13 not checked". */
export const STATUS_COUNT_WORDS: Record<AvailabilityStatus, [string, string]> =
  {
    available: ["available", "available"],
    deprecated: ["deprecated", "deprecated"],
    retired: ["unavailable (retired)", "unavailable (retired)"],
    unlisted: [
      "unavailable (no longer listed)",
      "unavailable (no longer listed)",
    ],
    unknown: ["not checked", "not checked"],
    "not-applicable": [
      "evaluation configuration or base checkpoint",
      "evaluation configurations or base checkpoints",
    ],
  };

export type StatusCounts = Record<AvailabilityStatus, number>;
export function statusCounts(rows: readonly AvailabilityRow[]): StatusCounts {
  const counts = Object.fromEntries(
    STATUS_ORDER.map((s) => [s, 0]),
  ) as StatusCounts;
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return counts;
}

/**
 * "252 entries — one model or configuration on one platform each: 216 API
 * entries on the makers' own APIs, 20 on Tinker, 3 on Vertex AI, and 13
 * evaluation configurations or base checkpoints that are not API models."
 */
export function entryMixWords(rows: readonly AvailabilityRow[]): string {
  const api = rows.filter((r) => r.status !== "not-applicable");
  const own = api.filter((r) => r.platform === FIRST_PARTY).length;
  const partners = [...new Set(api.map((r) => r.platform))]
    .filter((p) => p !== FIRST_PARTY)
    .map((p) => ({ p, n: api.filter((r) => r.platform === p).length }))
    .sort((a, b) => b.n - a.n || a.p.localeCompare(b.p));
  const others = partners.map(({ p, n }) => `${n} on ${platformWords(p)}`);
  const configs = rows.length - api.length;
  const parts = [
    `${counted(own, "API entry", "API entries")} on the makers' own APIs`,
    ...others,
  ];
  if (configs)
    parts.push(
      `${counted(configs, "evaluation configuration or base checkpoint", "evaluation configurations or base checkpoints")} that ${configs === 1 ? "is not an API model" : "are not API models"}`,
    );
  return `${counted(rows.length, "entry", "entries")} — one model or configuration on one platform each: ${listWords(parts)}.`;
}

/** The status totals line: "25 available · 46 deprecated · 102 unavailable · …". */
export function totalsWords(counts: StatusCounts): string {
  const unavailable = counts.retired + counts.unlisted;
  const parts = [
    `${counts.available} available`,
    `${counts.deprecated} deprecated`,
    `${unavailable} unavailable (retired or no longer listed)`,
    `${counts.unknown} not checked`,
    counted(
      counts["not-applicable"],
      "evaluation configuration or base checkpoint",
      "evaluation configurations or base checkpoints",
    ),
  ];
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  return `${parts.join(" · ")} = ${counted(total, "entry", "entries")}`;
}

export interface GlyphRow {
  key: string;
  provider: string;
  platform: string;
  /** The entries' glyphs grouped by state, e.g. "◐◐◐⊘⊘???". */
  glyphs: string;
  counts: StatusCounts;
  total: number;
  /** Enabled listed sources for this provider and platform. */
  enabled: number;
}
export function glyphRows(
  rows: readonly AvailabilityRow[],
  checks: ChecksFile,
  glyphFor: (status: AvailabilityStatus) => string,
): GlyphRow[] {
  const sources = Object.values(checks.sources ?? {});
  return lanesOf(rows).map(({ key, provider, platform }) => {
    const mine = rows.filter(
      (r) => r.provider === provider && r.platform === platform,
    );
    const counts = statusCounts(mine);
    return {
      key,
      provider,
      platform,
      glyphs: STATUS_ORDER.map((s) => glyphFor(s).repeat(counts[s])).join(""),
      counts,
      total: mine.length,
      enabled: sources.filter(
        (s) => s.enabled && s.provider === provider && s.platform === platform,
      ).length,
    };
  });
}
/** "OpenAI: 67 entries — 28 deprecated, 26 unavailable (retired), 13 not checked. No enabled source." */
export function glyphRowWords(row: GlyphRow): string {
  const parts = STATUS_ORDER.filter((s) => row.counts[s] > 0).map((s) => {
    const [one, many] = STATUS_COUNT_WORDS[s];
    return `${row.counts[s]} ${row.counts[s] === 1 ? one : many}`;
  });
  return `${laneWords(row.provider, row.platform)}: ${counted(row.total, "entry", "entries")} — ${listWords(parts)}.${
    row.enabled ? "" : " No enabled source."
  }`;
}

/* -------------------------------------------------------- retirement axis -- */

export type MarkKind =
  | "retired"
  | "scheduled"
  | "deprecation"
  | "not-before"
  | "last-supported";

/** One entry's date on the axis. */
export interface AxisEntry {
  row: AvailabilityRow;
  kind: MarkKind;
  date: string;
  /**
   * Every kind of date is drawn by how its source was read (R-6): true is
   * established first-hand (drawn filled or solid), false is not (hollow,
   * an outlined half or dashed: unverified), null is a provider page whose
   * read mode is not loaded (drawn as not established, and named so).
   */
  firstHand: boolean | null;
}

/**
 * Marks of one kind on one day in one lane whose dates were read the same
 * way: one mark, or a plate with a count. A plate is never part first-hand,
 * so its own drawing (solid or dashed edge) is true of every entry in it.
 */
export interface AxisMark {
  id: string;
  lane: string;
  kind: MarkKind;
  date: string;
  firstHand: boolean | null;
  entries: AxisEntry[];
}

/** A mark's fill state as a word, for ids and data attributes. */
export const fillWord = (firstHand: boolean | null) =>
  firstHand === true ? "filled" : firstHand === false ? "hollow" : "unknown";

export interface AxisModel {
  /** Lanes that hold at least one mark, in lane order. */
  lanes: {
    key: string;
    provider: string;
    platform: string;
    marks: AxisMark[];
  }[];
  from: string;
  to: string;
  /** "No retirement date announced": per provider, the entries in it. */
  notAnnounced: { provider: string; rows: AvailabilityRow[] }[];
  /** The rows the axis draws a date for, in table order. */
  dated: AvailabilityRow[];
}

/**
 * Entries whose retirement is not announced (SPEC §3.4 item 4): deprecated
 * with no date or "to be announced", retired with no published date, and
 * available with a date "to be announced". Never an unchecked entry or an
 * evaluation configuration (those read "Not checked" and "–").
 */
export function notAnnounced(row: AvailabilityRow): boolean {
  if (row.status === "deprecated")
    return (
      row.retirementDateKind === "tba" || row.retirementDateKind === "none"
    );
  if (row.status === "retired") return row.retirementDateKind === "none";
  if (row.status === "available") return row.retirementDateKind === "tba";
  return false;
}

/**
 * The dates the axis draws for one entry. `firstHand` says how each entry's
 * source was read (`firstHandState`): one entry's dates share one source.
 */
export function axisEntries(
  row: AvailabilityRow,
  firstHand: (row: AvailabilityRow) => boolean | null,
): AxisEntry[] {
  const out: AxisEntry[] = [];
  if (row.status === "unknown" || row.status === "not-applicable") return out;
  const add = (kind: MarkKind, date: string) =>
    out.push({ row, kind, date, firstHand: firstHand(row) });
  if (row.deprecatedAt) add("deprecation", row.deprecatedAt);
  if (row.retirementDateKind === "exact" && row.retirementDate) {
    if (isUnavailable(row)) add("retired", row.retirementDate);
    else if (row.status === "deprecated") add("scheduled", row.retirementDate);
  }
  if (row.retirementDateKind === "not-before" && row.retirementNotBefore)
    add("not-before", row.retirementNotBefore);
  if (
    row.lastSupportedDate &&
    !(
      row.retirementDateKind === "exact" &&
      row.retirementDate === row.lastSupportedDate
    )
  )
    add("last-supported", row.lastSupportedDate);
  return out;
}

/** Filled marks first where two plates share a day (a mixed same-day batch). */
const FILL_ORDER = { filled: 0, hollow: 1, unknown: 2 } as const;

export function axisModel(
  rows: readonly AvailabilityRow[],
  firstHand: (row: AvailabilityRow) => boolean | null,
): AxisModel {
  const lanes: AxisModel["lanes"] = [];
  const dated: AvailabilityRow[] = [];
  let from = "";
  let to = "";
  for (const lane of lanesOf(rows)) {
    const groups = new Map<string, AxisMark>();
    for (const row of rows) {
      if (laneKey(row) !== lane.key) continue;
      const entries = axisEntries(row, firstHand);
      if (entries.length) dated.push(row);
      for (const entry of entries) {
        // One day's batch splits by how its dates were read, so a plate's
        // solid or dashed edge is true of every entry it holds.
        const id = `${lane.key}|${entry.kind}|${entry.date}|${fillWord(entry.firstHand)}`;
        const mark = groups.get(id);
        if (mark) mark.entries.push(entry);
        else
          groups.set(id, {
            id,
            lane: lane.key,
            kind: entry.kind,
            date: entry.date,
            firstHand: entry.firstHand,
            entries: [entry],
          });
        const span = daySpan(entry.date);
        if (span && (!from || span[0] < daySpan(from)![0])) from = entry.date;
        if (span && (!to || span[1] > daySpan(to)![1])) to = entry.date;
      }
    }
    if (groups.size)
      lanes.push({
        ...lane,
        marks: [...groups.values()].sort(
          (a, b) =>
            spanMid(a.date) - spanMid(b.date) ||
            a.kind.localeCompare(b.kind) ||
            FILL_ORDER[fillWord(a.firstHand)] -
              FILL_ORDER[fillWord(b.firstHand)],
        ),
      });
  }
  const notAnnouncedRows = rows.filter(notAnnounced);
  return {
    lanes,
    from,
    to,
    notAnnounced: providersOf(notAnnouncedRows).map((provider) => ({
      provider,
      rows: notAnnouncedRows.filter((r) => r.provider === provider),
    })),
    dated,
  };
}

/** Whole days since 1970 for an ISO day; the axis is drawn in days. */
export function dayIndex(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

/** The middle of the days a date covers (its place on the axis). */
export function spanMid(date: string): number {
  const span = daySpan(date);
  return span ? (span[0] + span[1]) / 2 : Number.NaN;
}

/**
 * The days a date covers: one day, or every day of its month for a date
 * known only to the month, which is drawn across the month (R-6), never on
 * its first day.
 */
export function daySpan(date: string): [number, number] | null {
  const day = dayIndex(date);
  if (Number.isFinite(day)) return [day, day];
  const m = /^(\d{4})-(\d{2})$/.exec(date);
  if (!m) return null;
  return [
    Date.UTC(Number(m[1]), Number(m[2]) - 1, 1) / 86_400_000,
    Date.UTC(Number(m[1]), Number(m[2]), 0) / 86_400_000,
  ];
}

/**
 * A mark's footprint on its sub-row, in px either side of its date: a point
 * mark's 24px hit shape, a plate's 32px one, a not-before band's open run.
 */
export const BAND_LENGTH = 40;
export function markExtent(mark: AxisMark, monthPx = 0): [number, number] {
  if (mark.kind === "not-before") return [12, BAND_LENGTH + 4];
  if (mark.entries.length > 1) return [16, 16];
  const half = Math.max(12, Math.ceil(monthPx / 2));
  return [half, half];
}

/**
 * Packs a lane's marks into sub-rows so no two hit shapes overlap: marks in
 * date order, each on the first sub-row whose last footprint ends before it
 * starts. Pure, so a resize re-lays the lane the same way every time.
 */
export function packLane(
  marks: readonly AxisMark[],
  xOf: (date: string) => number,
  extentOf: (mark: AxisMark) => [number, number] = (mark) => markExtent(mark),
): { mark: AxisMark; x: number; row: number }[] {
  const ends: number[] = [];
  return marks.map((mark) => {
    const x = xOf(mark.date);
    const [left, right] = extentOf(mark);
    let row = ends.findIndex((e) => e <= x - left);
    if (row < 0) {
      row = ends.length;
      ends.push(x + right);
    } else ends[row] = x + right;
    return { mark, x, row };
  });
}

/* ------------------------------------------------------------ unavailable -- */

/**
 * The Unavailable section's deck, every number computed. `firstHand` is
 * `firstHandState` per entry: null while the per-entry record (how each
 * page was read) is not loaded, which is never counted as either.
 */
export function unavailableDeck(
  rows: readonly AvailabilityRow[],
  firstHand: (row: AvailabilityRow) => boolean | null,
): string[] {
  const gone = rows.filter(isUnavailable);
  const sourced = gone.filter((r) => r.firstEvidenceUrl);
  const second = sourced.filter((r) => firstHand(r) === false).length;
  const unread = sourced.filter((r) => firstHand(r) === null).length;
  const partner = gone.filter((r) => r.platform !== FIRST_PARTY);
  const words = [
    "Retired or no longer listed, according to the source in each row.",
  ];
  if (second)
    words.push(
      // Without the record no provider page is known to be a summary, so
      // the count is of other pages only and says so.
      `${second} of these ${gone.length} entries rest on a page other than the provider's own documentation or announcement${unread ? "" : ", or on a search summary of it"}; their rows say which.`,
    );
  if (unread)
    words.push(
      `For ${counted(unread, "entry", "entries")} on the provider's own documentation or announcement, how the page was read is not loaded.`,
    );
  for (const platform of [...new Set(partner.map((r) => r.platform))]) {
    const mine = partner.filter((r) => r.platform === platform);
    const n = mine.length;
    const what = mine.every((r) => r.status === "retired")
      ? n === 1
        ? "is a retirement"
        : "are retirements"
      : n === 1
        ? "is retired or no longer listed"
        : "are retired or no longer listed";
    // Tinker is Thinking Machines Lab's own API retiring other makers'
    // open-weights models (the history batch's notes): the makers' APIs
    // are not covered by its rows. Any other platform is named with the
    // provider its rows list, and nothing is said about the maker's own API.
    const makers = [...new Set(mine.map((r) => r.provider))];
    words.push(
      platform === "tinker"
        ? `${n} of them ${what} on Tinker only, not on the model maker's own API.`
        : `${n} of them ${what} on ${platformWords(platform)}${makers.length === 1 ? ` (${makers[0]})` : ""}.`,
    );
  }
  if (gone.some((r) => !r.catalogModelId))
    words.push(
      "Models UniBench never scored are included. A linked name opens its model card or its Model releases entry; a name without a page there is plain text.",
    );
  return words;
}

/** What a model name links to (SPEC §3.4 ModelCell). */
export type NameLink = "card" | "release" | "none";
export function nameLink(
  row: AvailabilityRow,
  hasCard: (catalogModelId: string) => boolean,
): NameLink {
  if (row.catalogModelId && hasCard(row.catalogModelId)) return "card";
  if (row.platform === FIRST_PARTY && row.modelId?.startsWith("ledger:"))
    return "release";
  return "none";
}
/** The Model releases deep link for a release-ledger entry. */
export const releaseHref = (ledgerId: string) =>
  `/dashboard?view=launches&rlRelease=${encodeURIComponent(ledgerId)}`;

/* ----------------------------------------------------------- change record -- */

export interface ChangeRecordInput {
  key: string;
  history?: { at: string; sourceId: string }[];
}
/**
 * The empty change feed's words: no change has been confirmed by the
 * monitor, and what the seed took each entry from (each entry's first
 * history step: "history:" sourced history, "pricing:" the pricing pages,
 * "migrated:" the earlier freshness audit; none: no status yet).
 */
export function seedWords(models: readonly ChangeRecordInput[]): string {
  let history = 0;
  let pricing = 0;
  let migrated = 0;
  let other = 0;
  let none = 0;
  let seededOn = "";
  for (const model of models) {
    const first = model.history?.[0];
    if (!first) {
      none += 1;
      continue;
    }
    if (!seededOn || first.at < seededOn) seededOn = first.at;
    const prefix = first.sourceId.split(":")[0];
    if (prefix === "history") history += 1;
    else if (prefix === "pricing") pricing += 1;
    else if (prefix === "migrated") migrated += 1;
    else other += 1;
  }
  const parts: string[] = [];
  if (history)
    parts.push(
      `${counted(history, "entry was", "entries were")} seeded from sourced history`,
    );
  if (pricing) parts.push(`${pricing} from the pricing pages`);
  if (migrated)
    parts.push(`${migrated} from an earlier UniBench freshness audit`);
  if (other) parts.push(`${other} from other sources`);
  const seeded = parts.length
    ? ` On ${formatAvailabilityDate(seededOn)}, ${listWords(parts)}`
    : "";
  const rest = none
    ? `${seeded ? ";" : ""} ${counted(none, "entry has", "entries have")} no status yet.`
    : ".";
  return `No change has been confirmed by the monitor yet.${seeded}${rest}`;
}

/** The discovered-ids line while the list is empty (SPEC §3.4 item 6). */
export function discoveredWords(
  checks: ChecksFile,
  count: number,
): string | null {
  if (count > 0) return null;
  return checks.lastScheduledRunAt
    ? "No unmapped id has been seen."
    : "No unmapped id has been reported: the scheduled monitor has not run yet.";
}
