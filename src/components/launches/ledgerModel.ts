/*
 * Model releases: the pure helpers behind the view (SPEC §3.3). They live in
 * the view's folder so they ride the `launches` chunk, never the entry.
 *
 * The view combines these sources:
 *  - the release ledger (src/lib/releases.ts reads and counts it);
 *  - later citation reviews scoped to a matching ledger event;
 *  - data/releases/survey-gaps.json, the hand-curated survey state of each
 *    provider. The ledger gives every provider the same window (1 Jan 2023
 *    to 21 Oct 2026), so `surveyed()` and `countsBy()` would call every
 *    period counted; the batch notes say otherwise. Survey state is read
 *    from the gaps file only;
 *  - API status from src/lib/availability.ts, joined per entry (read only).
 *
 * Rules every helper keeps: only counts and signed count differences (no
 * shares, no averages); a period a provider was not surveyed in is "Not
 * surveyed", never 0; a provider is compared only in periods it was fully
 * surveyed in; the current, partial period is never compared; every count
 * is printed with the word for what it counts (models, announcements or
 * entries).
 */

import reviewedCitations from "../../../data/releases/citation-reviews.json";
import {
  cadence,
  checkWords,
  countedReleases,
  formatDate,
  periodKey,
  periodLabel,
  placementOf,
  releaseRows,
  sameTimeLastYear,
  shiftPeriod,
  type CountOptions,
  type EventKind,
  type Ledger,
  type LedgerModel,
  type Period,
  type ReleaseEvent,
  type ReleaseRow,
  type Unit,
} from "../../lib/releases";
import {
  availabilityFor,
  availabilityWords,
  lifecycleForLedger,
  type AvailabilityRow,
} from "../../lib/availability";

type CitationReview =
  (typeof reviewedCitations)[keyof typeof reviewedCitations];
const citationReviews = new Map<string, CitationReview>(
  Object.entries(reviewedCitations),
);

function citationFor(
  id: string,
  event: ReleaseEvent | null,
): CitationReview | undefined {
  const review = citationReviews.get(id);
  if (
    review &&
    event?.date === review.recordedDate &&
    event.kind === review.kind &&
    event.sources.some((source) => source.url === review.originalUrl)
  )
    return review;
}

export const originalCitationStatus = (review: CitationReview) =>
  `Original citation returned HTTP 404 on ${review.checkedOn}.`;

export function releaseExportRow(row: ReleaseRow) {
  const review = citationFor(row.id, row.event);
  if (!review) return row;
  return {
    ...row,
    citationCheck: `${review.summary} ${originalCitationStatus(review)}`,
    sources: [
      ...new Set([...row.sources, ...review.links.map((link) => link.url)]),
    ],
  };
}

/* ---- survey gaps ---------------------------------------------------------- */

export type SurveyKind = "not-surveyed" | "partly-surveyed";
export interface SurveyGap {
  from: string;
  through: string;
  kind: SurveyKind;
  /** A verbatim passage of the provider's notes in coverage.json. */
  quote: string;
}
export interface ProviderSurvey {
  /** "none-stated": every release the notes name is in the ledger. */
  decision: "gaps" | "none-stated";
  /** The batch notes' own words when it ran without web search. */
  noSearch?: string;
  /** What the batch left out of its scope, in its own words. */
  scope?: string;
  /** For "none-stated": the releases the notes name, checked by name. */
  named?: { quote: string; names?: string[] }[];
  gaps: SurveyGap[];
}
export interface SurveyGaps {
  schemaVersion: 1;
  from: string;
  providers: Record<string, ProviderSurvey>;
}
export type SurveyState = "surveyed" | "partly-surveyed" | "not-surveyed";

/* ---- days ----------------------------------------------------------------- */

const DAY_MS = 86_400_000;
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

/** Whole UTC days since 1970 for "YYYY-MM-DD" (a month or year is its first day). */
export function dayNumber(date: string): number {
  const y = Number(date.slice(0, 4));
  const m = date.length >= 7 ? Number(date.slice(5, 7)) : 1;
  const d = date.length >= 10 ? Number(date.slice(8, 10)) : 1;
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
/** "YYYY-MM-DD" for a day number. */
export function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}
/** The last day of a "YYYY-MM" month. */
export function monthEnd(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return isoDay(Math.round(Date.UTC(y, m, 0) / DAY_MS));
}
/** "21 Oct 2026". */
export const dayWords = (date: string) => formatDate(date, "day");
/** "21 Oct" (no year), for "through 21 Oct". */
export const shortDay = (date: string) =>
  `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
/** "22 Sep and 21 Oct 2026", or with both years when they differ. */
export function dayRangeWords(start: string, end: string, joiner = "and") {
  const first =
    start.slice(0, 4) === end.slice(0, 4) ? shortDay(start) : dayWords(start);
  return `${first} ${joiner} ${dayWords(end)}`;
}
/** "Alibaba, Anthropic and Google". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/* ---- the survey window ---------------------------------------------------- */

/** Where the sourced history ends: the newest surveyedThrough (an import date). */
export function dataEndOf(ledger: Ledger): string {
  const ends = Object.values(ledger.coverage)
    .map((c) => c.surveyedThrough)
    .filter((d): d is string => !!d)
    .sort();
  return ends.at(-1) ?? ledger.historyImportedAt ?? ledger.builtAt ?? "";
}
/**
 * Where it starts: the earliest surveyedFrom. A ledger whose coverage names
 * none starts at the first day of its earliest dated event, so the window
 * is always one the data gives, never a fixed year.
 */
export function dataStartOf(ledger: Ledger): string {
  const starts = Object.values(ledger.coverage)
    .map((c) => c.surveyedFrom)
    .filter((d): d is string => !!d)
    .sort();
  if (starts[0]) return starts[0];
  const dated = ledger.models
    .flatMap((model) => model.events.map((event) => event.date))
    .filter((d): d is string => !!d)
    .map((d) => (d.length === 7 ? `${d}-01` : d))
    .sort();
  return dated[0] ?? dataEndOf(ledger);
}

/* ---- survey state --------------------------------------------------------- */

export interface StateOver {
  state: SurveyState;
  /** The gaps that overlap the span, in file order. */
  gaps: SurveyGap[];
  /** True when the gaps file has no decision for the provider at all. */
  undecided?: boolean;
}

/**
 * A provider's survey state over [start, end] (whole days, inclusive), read
 * from the gaps file only. Not surveyed when not-surveyed gaps cover the whole
 * span; partly surveyed when any gap touches it; otherwise surveyed. A
 * provider the file does not know is never called surveyed.
 */
export function surveyStateOf(
  gaps: SurveyGaps,
  provider: string,
  start: string,
  end: string,
): StateOver {
  const entry = gaps.providers[provider];
  if (!entry) return { state: "partly-surveyed", gaps: [], undecided: true };
  const touching = entry.gaps.filter(
    (gap) => gap.from <= end && gap.through >= start,
  );
  if (!touching.length) return { state: "surveyed", gaps: [] };
  // Walk the not-surveyed gaps in order: if they cover start..end without a
  // hole, nothing in the span was surveyed.
  const missing = touching
    .filter((gap) => gap.kind === "not-surveyed")
    .sort((a, b) => a.from.localeCompare(b.from));
  let covered = dayNumber(start) - 1;
  for (const gap of missing) {
    if (dayNumber(gap.from) > covered + 1) break;
    covered = Math.max(covered, dayNumber(gap.through));
  }
  return {
    state: covered >= dayNumber(end) ? "not-surveyed" : "partly-surveyed",
    gaps: touching,
  };
}

/** "Not surveyed in Q3 2025", "Partly surveyed in Q3 2026". */
export function surveyWords(state: SurveyState, label: string): string {
  if (state === "not-surveyed") return `Not surveyed in ${label}`;
  if (state === "partly-surveyed") return `Partly surveyed in ${label}`;
  return `Surveyed in ${label}`;
}

/* ---- toggles and units ---------------------------------------------------- */

export interface Toggles {
  /** Count models (default) or announcements (co-announcements once). */
  unit: "models" | "announcements";
  previews: boolean;
  /** Snapshots and variants together. */
  snapshots: boolean;
  unverified: boolean;
}
export const DEFAULT_TOGGLES: Toggles = {
  unit: "models",
  previews: false,
  snapshots: false,
  unverified: false,
};
export const countOptions = (
  toggles: Toggles,
  providers?: string[],
): CountOptions => ({
  unit: toggles.unit,
  previews: toggles.previews,
  snapshots: toggles.snapshots,
  unverified: toggles.unverified,
  providers,
});

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * The word for what the timeline and the charts count: announcements when
 * counting announcements, entries once previews, snapshots or variants are
 * in, otherwise models. Never "models" for the 502 entries.
 */
export function unitWord(toggles: Toggles, n: number): string {
  if (toggles.unit === "announcements")
    return plural(n, "announcement", "announcements");
  if (toggles.previews || toggles.snapshots)
    return plural(n, "entry", "entries");
  return plural(n, "model", "models");
}
/** The word for what a table row is: a model, or an entry once other units are in. */
export function rowWord(toggles: Toggles, n: number): string {
  if (toggles.previews || toggles.snapshots)
    return plural(n, "entry", "entries");
  return plural(n, "model", "models");
}

/* ---- placed marks ---------------------------------------------------------- */

export type SourceType = "primary" | "secondary" | null;
export interface Mark {
  /** A model id, or "a:" + the announcement's provider|date|first source. */
  key: string;
  /** The model ids it stands for (one, or every model of an announcement). */
  ids: string[];
  provider: string;
  names: string[];
  date: string;
  precision: "day" | "month";
  check: "confirmed" | "unverified";
  /** A confirmed date whose every source is typed secondary (R-2). */
  secondaryOnly: boolean;
  kind: EventKind;
  /** The first source's host and recorded type (null: type not recorded). */
  host: string | null;
  sourceType: SourceType;
  /** A Model Card among its models, if any. */
  modelCard: string | null;
  units: Unit[];
  /** checkWords() for its date, plus the secondary-only words where they apply. */
  checkText: string;
}

/** Scheme, optional user info, then the host (and port), as `new URL().host` reads it. */
const HOST = /^([a-z][a-z0-9+.-]*):\/\/(?:[^/?#@]*@)?([^/?#]+)/i;
/** A scheme's own port, which the URL parser leaves out of `host`. */
const DEFAULT_PORT: Record<string, number> = {
  http: 80,
  https: 443,
  ws: 80,
  wss: 443,
  ftp: 21,
};
/**
 * The host a link names, "www." dropped ("openai.com"). Read from the text:
 * the rows and the marks name hundreds of links on every pass, and a URL
 * parse each was a large share of the view's first commit. The unit test
 * holds it equal to `new URL(url).host` for every link in the ledger.
 */
export const hostOf = (url: string | null | undefined): string | null => {
  const found = url ? HOST.exec(url) : null;
  if (!found) return null;
  const host = found[2].toLowerCase();
  const port = /:(\d*)$/.exec(host);
  const bare =
    port &&
    (port[1] === "" || Number(port[1]) === DEFAULT_PORT[found[1].toLowerCase()])
      ? host.slice(0, port.index)
      : host;
  return bare.replace(/^www\./, "") || null;
};
const allSecondary = (event: ReleaseEvent) =>
  event.sources.length > 0 &&
  event.sources.every((source) => source.type === "secondary");

/**
 * Every placed release under the toggles, one mark per model (or per
 * announcement). Unverified marks are included only with the toggle;
 * rejected, unplaced and undated rows never get a mark.
 */
export function placedMarks(ledger: Ledger, toggles: Toggles): Mark[] {
  const byId = new Map(ledger.models.map((model) => [model.id, model]));
  const options = countOptions(toggles);
  const marks: Mark[] = [];
  for (const row of countedReleases(ledger, options)) {
    if (!row.date || !row.check) continue;
    if (row.check === "unverified" && !toggles.unverified) continue;
    if (row.precision !== "day" && row.precision !== "month") continue;
    // An announcement counts as confirmed when any of its models is
    // (releases.ts), but a member whose own date is unverified is not
    // carried by that check: it joins the mark only when unverified dates
    // are included, and then says so by name.
    const placements = row.modelIds
      .map((id) => byId.get(id))
      .filter((m): m is LedgerModel => !!m)
      .map((model) => ({ model, placed: placementOf(model, options) }))
      .filter(
        (
          p,
        ): p is { model: LedgerModel; placed: NonNullable<typeof p.placed> } =>
          !!p.placed && (p.placed.check === "confirmed" || toggles.unverified),
      );
    const lead = placements[0];
    if (!lead) continue;
    const models = placements.map((p) => p.model);
    const event = lead.placed.event;
    const first = event.sources[0];
    const confirmed = placements.filter((p) => p.placed.check === "confirmed");
    const secondaryOnly =
      row.check === "confirmed" &&
      confirmed.length > 0 &&
      confirmed.every((p) => allSecondary(p.placed.event));
    // The words describe the date the mark stands at: an announcement's
    // confirmed member when it has one.
    const description = confirmed[0] ?? lead;
    const described = description.placed.event;
    const citation = citationFor(description.model.id, described);
    marks.push({
      key: toggles.unit === "announcements" ? `a:${row.key}` : row.key,
      ids: models.map((model) => model.id),
      provider: row.provider,
      names: placements.map(({ model, placed }) =>
        row.check === "confirmed" && placed.check === "unverified"
          ? `${model.name} (unverified)`
          : model.name,
      ),
      date: row.date,
      precision: row.precision,
      check: row.check,
      secondaryOnly,
      kind: event.kind,
      host: hostOf(first?.url),
      sourceType: first?.type ?? null,
      modelCard:
        models.find((m) => m.catalog.modelCard)?.catalog.modelCard ?? null,
      units: models.map((model) => model.unit),
      checkText:
        citation?.summary ??
        (secondaryOnly
          ? `${checkWords(row.check, described)} · ${SECONDARY_ONLY}`
          : checkWords(row.check, described)),
    });
  }
  return marks;
}

/**
 * Providers in lane order: by first confirmed placement (default units), then
 * by name. `marks` are the default placements when the caller has them.
 */
export function laneOrder(
  ledger: Ledger,
  marks: readonly Mark[] = placedMarks(ledger, DEFAULT_TOGGLES),
): string[] {
  const first = new Map<string, string>();
  for (const mark of marks) {
    if (mark.check !== "confirmed") continue;
    const day = mark.date.length === 7 ? `${mark.date}-01` : mark.date;
    const held = first.get(mark.provider);
    if (!held || day < held) first.set(mark.provider, day);
  }
  const providers = [
    ...new Set([
      ...Object.keys(ledger.coverage),
      ...ledger.models.map((m) => m.provider),
    ]),
  ];
  return providers.sort((a, b) => {
    const fa = first.get(a);
    const fb = first.get(b);
    if (fa && fb) return fa.localeCompare(fb) || a.localeCompare(b);
    if (fa) return -1;
    if (fb) return 1;
    return a.localeCompare(b);
  });
}

/* ---- periods --------------------------------------------------------------- */

export interface PeriodSpan {
  key: string;
  label: string;
  start: string;
  end: string;
  /** Runs past the data end: never compared. */
  partial: boolean;
  /** "through 21 Oct" for a partial period. */
  through: string | null;
}

/** The first and last day of a period key ("2026", "2026-Q3", "2026-09"). */
export function spanOf(key: string): { start: string; end: string } {
  if (/^\d{4}$/.test(key))
    return { start: `${key}-01-01`, end: `${key}-12-31` };
  const q = /^(\d{4})-Q([1-4])$/.exec(key);
  if (q) {
    const first = 3 * Number(q[2]) - 2;
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      start: `${q[1]}-${pad(first)}-01`,
      end: monthEnd(`${q[1]}-${pad(first + 2)}`),
    };
  }
  return { start: `${key}-01`, end: monthEnd(key) };
}

/**
 * Every period from the one holding `from` to the one holding `through`,
 * each marked partial when it runs past `through` (the data end): a
 * quarter that ends after the import date is incomplete.
 */
export function periodSpans(
  period: Period,
  from: string,
  through: string,
): PeriodSpan[] {
  const first = periodKey(from, "day", period);
  const last = periodKey(through, "day", period);
  if (!first || !last) return [];
  const spans: PeriodSpan[] = [];
  for (
    let key = first;
    key <= last && spans.length < 600;
    key = shiftPeriod(key, -1)
  ) {
    const { start, end } = spanOf(key);
    const partial = end > through;
    spans.push({
      key,
      label: periodLabel(key),
      start,
      end,
      partial,
      through: partial ? `through ${shortDay(through)}` : null,
    });
  }
  return spans;
}

/* ---- counts per provider and period --------------------------------------- */

export interface Cell {
  confirmed: number;
  unverified: number;
  state: SurveyState;
  gaps: SurveyGap[];
}
export interface PeriodTotal {
  confirmed: number;
  unverified: number;
  notSurveyed: string[];
  partlySurveyed: string[];
}
export interface PeriodTable {
  period: Period;
  spans: PeriodSpan[];
  providers: string[];
  /** provider -> one cell per span, in span order. */
  cells: Map<string, Cell[]>;
  /** Per span: every provider's placements, and who was not or partly surveyed. */
  totals: PeriodTotal[];
}

/**
 * Counts per provider and period with each cell's survey state. A cell the
 * gaps file calls not surveyed that still holds placements (another page
 * dated them) reads partly surveyed: its count is real, its survey is not
 * complete. Totals add every provider's placements; the providers not or
 * partly surveyed in a period are named with it, never hidden.
 */
export function periodTable(
  marks: readonly Mark[],
  providers: readonly string[],
  gaps: SurveyGaps,
  period: Period,
  from: string,
  through: string,
): PeriodTable {
  const spans = periodSpans(period, from, through);
  const index = new Map(spans.map((span, i) => [span.key, i]));
  const cells = new Map<string, Cell[]>();
  for (const provider of providers)
    cells.set(
      provider,
      spans.map((span) => {
        const over = surveyStateOf(gaps, provider, span.start, span.end);
        return {
          confirmed: 0,
          unverified: 0,
          state: over.state,
          gaps: over.gaps,
        };
      }),
    );
  for (const mark of marks) {
    const key = periodKey(mark.date, mark.precision, period);
    const i = key === null ? undefined : index.get(key);
    const cell = i === undefined ? undefined : cells.get(mark.provider)?.[i];
    if (!cell) continue;
    cell[mark.check] += 1;
  }
  for (const row of cells.values())
    for (const cell of row)
      if (cell.state === "not-surveyed" && cell.confirmed + cell.unverified > 0)
        cell.state = "partly-surveyed";
  const totals = spans.map((_, i) => {
    const total: PeriodTotal = {
      confirmed: 0,
      unverified: 0,
      notSurveyed: [],
      partlySurveyed: [],
    };
    for (const provider of providers) {
      const cell = cells.get(provider)![i];
      total.confirmed += cell.confirmed;
      total.unverified += cell.unverified;
      if (cell.state === "not-surveyed") total.notSurveyed.push(provider);
      else if (cell.state === "partly-surveyed")
        total.partlySurveyed.push(provider);
    }
    return total;
  });
  return { period, spans, providers: [...providers], cells, totals };
}

/** "not surveyed: NVIDIA, Tencent; partly surveyed: Z.ai" (empty when complete). */
export function totalSurveyWords(total: PeriodTotal): string {
  const parts: string[] = [];
  if (total.notSurveyed.length)
    parts.push(`not surveyed: ${total.notSurveyed.join(", ")}`);
  if (total.partlySurveyed.length)
    parts.push(`partly surveyed: ${total.partlySurveyed.join(", ")}`);
  return parts.join("; ");
}

/**
 * How many complete periods every provider was fully surveyed in, in words:
 * "No quarter is fully surveyed for all 15 providers." Counted from the gaps
 * file, so the sentence stays true when a batch is run again; the partial
 * current period never counts as fully surveyed.
 */
export function fullySurveyedWords(table: PeriodTable): string {
  const complete = table.totals.filter((_, i) => !table.spans[i].partial);
  const full = complete.filter(
    (total) => !total.notSurveyed.length && !total.partlySurveyed.length,
  ).length;
  const providers = `all ${table.providers.length} providers`;
  if (!full) return `No ${table.period} is fully surveyed for ${providers}.`;
  return `${full} of ${complete.length} complete ${table.period}s ${full === 1 ? "is" : "are"} fully surveyed for ${providers}.`;
}

/* ---- same period, compared ------------------------------------------------ */

export interface CompareChoice {
  period: Period;
  against: "last-year" | "previous";
  /** Compare complete periods only (default); off: equal spans in whole months. */
  completeOnly: boolean;
  /** The current period's key; the newest complete period when absent. */
  current?: string | null;
}
export const DEFAULT_COMPARE: CompareChoice = {
  period: "quarter",
  against: "last-year",
  completeOnly: true,
  current: null,
};

export interface CompareSide {
  label: string;
  start: string;
  end: string;
  count: number;
  state: SurveyState;
  gaps: SurveyGap[];
}
export interface CompareRow {
  provider: string;
  current: CompareSide;
  previous: CompareSide;
  compared: boolean;
  difference: number | null;
  /** "+3 vs Q3 2025", or why it is left out ("Partly surveyed in Q3 2026"). */
  words: string;
}
export interface Comparison {
  ok: boolean;
  currentLabel: string;
  previousLabel: string;
  currentKey: string | null;
  previousKey: string | null;
  /** Compared providers first (largest signed difference first), then those left out. */
  rows: CompareRow[];
  compared: CompareRow[];
  leftOut: CompareRow[];
  current: number;
  previous: number;
  /** "Total, 4 providers: 33 vs 16 models, +17 vs Q3 2025 · left out: …". */
  totalWords: string;
  /** "Q4 2026 (through 21 Oct): 5 models — incomplete, not compared". */
  partialWords: string | null;
  /** Why nothing could be compared, when `ok` is false. */
  reason: string | null;
  /** Complete periods the reader may pick as the current one, newest first. */
  choices: { key: string; label: string }[];
}

/** "+17 vs Q3 2025", "−3 vs Q3 2025" or "No change vs Q3 2025": signed counts only. */
export function signedWords(delta: number, label: string): string {
  if (delta === 0) return `No change vs ${label}`;
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta)} vs ${label}`;
}

const monthKey = (date: string) => date.slice(0, 7);
const addMonths = (month: string, n: number) => {
  const total =
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};
/** "Jan-Sep 2026", "Sep 2026" or "Nov 2025-Jan 2026". */
export function monthSpanWords(first: string, last: string): string {
  const name = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
  if (first === last) return `${name(first)} ${first.slice(0, 4)}`;
  if (first.slice(0, 4) === last.slice(0, 4))
    return `${name(first)}-${name(last)} ${last.slice(0, 4)}`;
  return `${name(first)} ${first.slice(0, 4)}-${name(last)} ${last.slice(0, 4)}`;
}

function sideOf(
  marks: readonly Mark[],
  gaps: SurveyGaps,
  provider: string,
  label: string,
  start: string,
  end: string,
): CompareSide {
  // Confirmed dates only: an unverified date is never compared. A month-
  // precision date counts in its month, so spans here always run whole
  // months or whole periods.
  const first = monthKey(start);
  const last = monthKey(end);
  let count = 0;
  for (const mark of marks) {
    if (mark.provider !== provider || mark.check !== "confirmed") continue;
    const month = monthKey(mark.date);
    if (month >= first && month <= last) count += 1;
  }
  const over = surveyStateOf(gaps, provider, start, end);
  const state =
    over.state === "not-surveyed" && count > 0 ? "partly-surveyed" : over.state;
  return { label, start, end, count, state, gaps: over.gaps };
}

/**
 * The owner's same-period comparison. Complete periods only by default: the
 * newest complete period against the same period a year earlier (or the
 * previous one). With complete periods off, the partial current period is
 * compared over an equal span of whole months (month-only dates force
 * month boundaries). A provider is compared only when neither side overlaps
 * one of its gaps; the total names every provider left out.
 */
export function compare(
  marks: readonly Mark[],
  providers: readonly string[],
  gaps: SurveyGaps,
  choice: CompareChoice,
  dataStart: string,
  dataEnd: string,
  toggles: Toggles,
): Comparison {
  const spans = periodSpans(choice.period, dataStart, dataEnd);
  const partial = spans.find((span) => span.partial) ?? null;
  const shift = (key: string) =>
    choice.against === "last-year"
      ? sameTimeLastYear(key)
      : shiftPeriod(key, 1);
  // Complete periods whose comparison period is inside the survey window.
  const choices = spans
    .filter(
      (span) => !span.partial && spanOf(shift(span.key)).start >= dataStart,
    )
    .reverse()
    .map((span) => ({ key: span.key, label: span.label }));
  const count = (n: number) => `${n} ${unitWord(toggles, n)}`;
  const confirmedIn = (start: string, end: string) =>
    marks.filter(
      (mark) =>
        mark.check === "confirmed" &&
        monthKey(mark.date) >= monthKey(start) &&
        monthKey(mark.date) <= monthKey(end) &&
        // A partial period counts only what is dated on or before the end.
        (mark.date.length === 7 || mark.date <= end),
    ).length;
  const partialWords =
    partial && choice.completeOnly
      ? `${partial.label} (${partial.through}): ${count(confirmedIn(partial.start, dataEnd))} — incomplete, not compared`
      : null;

  let currentLabel: string;
  let previousLabel: string;
  let currentKey: string | null = null;
  let previousKey: string | null = null;
  let current: { start: string; end: string };
  let previous: { start: string; end: string };
  if (choice.completeOnly) {
    const picked =
      choices.find((c) => c.key === choice.current) ?? choices[0] ?? null;
    if (!picked)
      return empty(
        `No complete ${choice.period} has a comparison period inside the survey window.`,
      );
    currentKey = picked.key;
    previousKey = shift(picked.key);
    currentLabel = periodLabel(currentKey);
    previousLabel = periodLabel(previousKey);
    current = spanOf(currentKey);
    previous = spanOf(previousKey);
  } else {
    if (!partial)
      return empty("Every period is complete; nothing is partial to compare.");
    // Whole months only: the span stops at the last complete month.
    const lastComplete =
      monthEnd(monthKey(dataEnd)) === dataEnd
        ? monthKey(dataEnd)
        : addMonths(monthKey(dataEnd), -1);
    const first = monthKey(partial.start);
    if (lastComplete < first)
      return empty(
        `${partial.label} has no complete month yet: the data ends ${dayWords(dataEnd)}.`,
      );
    const back =
      choice.against === "last-year"
        ? 12
        : choice.period === "year"
          ? 12
          : choice.period === "quarter"
            ? 3
            : 1;
    current = { start: `${first}-01`, end: monthEnd(lastComplete) };
    previous = {
      start: `${addMonths(first, -back)}-01`,
      end: monthEnd(addMonths(lastComplete, -back)),
    };
    if (previous.start < dataStart)
      return empty(
        `${monthSpanWords(addMonths(first, -back), addMonths(lastComplete, -back))} is before the survey window.`,
      );
    currentLabel = monthSpanWords(first, lastComplete);
    previousLabel = monthSpanWords(
      addMonths(first, -back),
      addMonths(lastComplete, -back),
    );
  }

  const rows = providers.map((provider): CompareRow => {
    const a = sideOf(
      marks,
      gaps,
      provider,
      currentLabel,
      current.start,
      current.end,
    );
    const b = sideOf(
      marks,
      gaps,
      provider,
      previousLabel,
      previous.start,
      previous.end,
    );
    const compared = a.state === "surveyed" && b.state === "surveyed";
    // Why a provider is left out, earlier period first: "Not surveyed in
    // Q3 2025; partly surveyed in Q3 2026", or one clause when both match.
    const why =
      a.state === b.state
        ? surveyWords(a.state, `${b.label} and ${a.label}`)
        : [b, a]
            .filter((side) => side.state !== "surveyed")
            .map((side, i) => {
              const words = surveyWords(side.state, side.label);
              return i === 0 ? words : words[0].toLowerCase() + words.slice(1);
            })
            .join("; ");
    return {
      provider,
      current: a,
      previous: b,
      compared,
      difference: compared ? a.count - b.count : null,
      words: compared ? signedWords(a.count - b.count, previousLabel) : why,
    };
  });
  const compared = rows
    .filter((row) => row.compared)
    .sort(
      (x, y) =>
        (y.difference as number) - (x.difference as number) ||
        x.provider.localeCompare(y.provider),
    );
  const leftOut = rows
    .filter((row) => !row.compared)
    .sort((x, y) => x.provider.localeCompare(y.provider));
  const a = compared.reduce((s, row) => s + row.current.count, 0);
  const b = compared.reduce((s, row) => s + row.previous.count, 0);
  const left = leftOut.map(
    (row) =>
      `${row.provider} (${row.words[0].toLowerCase()}${row.words.slice(1)})`,
  );
  const head = compared.length
    ? `Total, ${compared.length} ${plural(compared.length, "provider", "providers")}: ${a} vs ${b} ${unitWord(toggles, b === 1 && a === 1 ? 1 : 2)}, ${signedWords(a - b, previousLabel)}`
    : `No provider was fully surveyed in both ${currentLabel} and ${previousLabel}; nothing is compared`;
  return {
    ok: true,
    currentLabel,
    previousLabel,
    currentKey,
    previousKey,
    rows: [...compared, ...leftOut],
    compared,
    leftOut,
    current: a,
    previous: b,
    totalWords: left.length ? `${head} · left out: ${left.join(", ")}` : head,
    partialWords,
    reason: null,
    choices,
  };

  function empty(reason: string): Comparison {
    return {
      ok: false,
      currentLabel: "",
      previousLabel: "",
      currentKey: null,
      previousKey: null,
      rows: [],
      compared: [],
      leftOut: [],
      current: 0,
      previous: 0,
      totalWords: reason,
      partialWords,
      reason,
      choices,
    };
  }
}

/* ---- gaps between releases ------------------------------------------------- */

export interface CadenceMark {
  days: number;
  from: { id: string; name: string; date: string };
  to: { id: string; name: string; date: string };
  /** The span between the two releases overlaps a survey gap of the provider. */
  spansGap: boolean;
  /** "43 days, Claude Opus 5 to Claude Sonnet 5", plus "spans a survey gap". */
  words: string;
}
export interface CadenceRow {
  provider: string;
  marks: CadenceMark[];
  note: string | null;
}

/**
 * Days between consecutive confirmed, day-precision placements per provider
 * (releases.ts `cadence()`), each gap marked when its span crosses one of
 * the provider's survey gaps: a release may be missing inside it. `cadence()`
 * itself has no survey check. No average is drawn.
 */
export function cadenceRows(
  ledger: Ledger,
  gaps: SurveyGaps,
  toggles: Toggles,
  providers: readonly string[],
): CadenceRow[] {
  const byProvider = new Map(
    cadence(ledger, countOptions(toggles)).map((row) => [row.provider, row]),
  );
  return providers.map((provider) => {
    const row = byProvider.get(provider);
    const marks = (row?.gaps ?? []).map((gap): CadenceMark => {
      const spansGap =
        surveyStateOf(gaps, provider, gap.from.date, gap.to.date).state !==
        "surveyed";
      return {
        days: gap.days,
        from: gap.from,
        to: gap.to,
        spansGap,
        words: spansGap ? `${gap.words}; spans a survey gap` : gap.words,
      };
    });
    // releases.ts says "Fewer than two confirmed releases", which misreads a
    // provider whose confirmed dates are all month-only (Z.ai): only dates
    // with a day give a gap in days.
    return {
      provider,
      marks,
      note: marks.length
        ? null
        : "Fewer than two confirmed releases dated to the day",
    };
  });
}

/**
 * How many gaps chapter 04 draws, counted without building them (its frame
 * line is in the view's first commit; the gaps themselves arrive with their
 * chapter): per provider, its confirmed day-precision releases less one,
 * exactly as `cadence()` pairs them. The unit test holds it equal to the
 * marks of `cadenceRows` under the same toggles.
 */
export function gapCount(ledger: Ledger, toggles: Toggles): number {
  const perProvider = new Map<string, number>();
  for (const row of countedReleases(ledger, {
    ...countOptions(toggles),
    unit: "models",
  }))
    if (row.check === "confirmed" && row.precision === "day" && row.date)
      perProvider.set(row.provider, (perProvider.get(row.provider) ?? 0) + 1);
  let gaps = 0;
  for (const n of perProvider.values()) gaps += Math.max(0, n - 1);
  return gaps;
}

/* ---- API status ------------------------------------------------------------ */

export type ApiJoin =
  | { kind: "rows"; rows: AvailabilityRow[]; agree: boolean }
  | { kind: "none" };

/**
 * An entry's API status rows: its own id first, then its Model Card's id,
 * then its API ids among first-party rows. No row is "No availability
 * entry", never "Available".
 */
export function apiJoin(model: LedgerModel): ApiJoin {
  const own = availabilityFor(model.id);
  if (own) return { kind: "rows", rows: [own], agree: true };
  const card = model.catalog.modelCard
    ? availabilityFor(model.catalog.modelCard)
    : null;
  if (card) return { kind: "rows", rows: [card], agree: true };
  const rows = lifecycleForLedger(model.apiIds);
  if (!rows.length) return { kind: "none" };
  return { kind: "rows", rows, agree: rowsAgree(rows) };
}

/** Rows that would print the same words agree; otherwise each id gets its own tag. */
export function rowsAgree(rows: readonly AvailabilityRow[]): boolean {
  const today = "2000-01-01"; // the label never depends on the day for agreement
  const words = rows.map(
    (row) => `${row.status}|${availabilityWords(row, today).label}`,
  );
  return new Set(words).size <= 1;
}

export interface ApiTally {
  /** Entries with a known status (retired, deprecated, available, unlisted, not applicable). */
  withStatus: number;
  retired: number;
  deprecated: number;
  available: number;
  unlisted: number;
  notApplicable: number;
  /** Rows of status unknown: "Not checked". */
  notChecked: number;
  /** No row at all: "No availability entry". */
  none: number;
}
/** Tally of the status cells, one per entry (the first row's status when several agree). */
export function apiTally(joins: readonly ApiJoin[]): ApiTally {
  const tally: ApiTally = {
    withStatus: 0,
    retired: 0,
    deprecated: 0,
    available: 0,
    unlisted: 0,
    notApplicable: 0,
    notChecked: 0,
    none: 0,
  };
  for (const join of joins) {
    if (join.kind === "none") {
      tally.none += 1;
      continue;
    }
    const status = join.rows[0].status;
    if (status === "unknown") tally.notChecked += 1;
    else {
      tally.withStatus += 1;
      if (status === "retired") tally.retired += 1;
      else if (status === "deprecated") tally.deprecated += 1;
      else if (status === "available") tally.available += 1;
      else if (status === "unlisted") tally.unlisted += 1;
      else tally.notApplicable += 1;
    }
  }
  return tally;
}

/* ---- the table -------------------------------------------------------------- */

export interface SourceLink {
  url: string;
  host: string;
  type: SourceType;
}
export interface TableRow extends ReleaseRow {
  /** The check words: checkWords(), plus the secondary-only words where they apply. */
  checkText: string;
  citation?: CitationReview;
  secondaryOnly: boolean;
  /** "12 Oct 2026", "Mar 2026", or null when the row has no release date. */
  dateText: string | null;
  kindText: string | null;
  links: SourceLink[];
  api: ApiJoin;
}

const KIND_WORDS: Record<EventKind, string> = {
  announcement: "Announcement",
  ga: "General availability",
  "api-availability": "API availability",
  preview: "Preview",
  "open-weights": "Open weights",
  paper: "Paper",
  other: "Other platform",
};
export const kindWords = (kind: EventKind | null) =>
  kind ? KIND_WORDS[kind] : null;
export const SECONDARY_ONLY = "confirmed from secondary sources only";

/**
 * One Every entry row with everything its cells print: its check words, its
 * sources' hosts and recorded types, and its API status. `options` are the
 * ones the row was listed under (releaseRows); the table fills each row in
 * as it renders it, so rows the reader has not reached cost nothing yet.
 */
export function enrichRow(
  model: LedgerModel,
  row: ReleaseRow,
  options: CountOptions,
): TableRow {
  const placed = placementOf(model, options);
  const secondaryOnly =
    placed?.check === "confirmed" && allSecondary(placed.event);
  const types = new Map<string, SourceType>();
  const citation = citationFor(row.id, row.event);
  for (const event of model.events)
    for (const source of event.sources)
      if (!types.has(source.url)) types.set(source.url, source.type ?? null);
  return {
    ...row,
    citation,
    checkText:
      citation?.summary ??
      (secondaryOnly
        ? `${checkWords(row.check, row.event)} · ${SECONDARY_ONLY}`
        : checkWords(row.check, row.event)),
    secondaryOnly,
    dateText: row.date ? formatDate(row.date, row.precision) : null,
    kindText: row.date ? kindWords(row.dateKind) : null,
    links: row.sources.map((url) => ({
      url,
      host: hostOf(url) ?? url,
      type: types.get(url) ?? null,
    })),
    api: apiJoin(model),
  };
}

/**
 * The Every entry rows (releases.ts order: confirmed newest first, then
 * unverified, sources disagree, no release date, no date), each filled in
 * by `enrichRow`.
 */
export function tableRows(ledger: Ledger, toggles: Toggles): TableRow[] {
  const byId = new Map(ledger.models.map((model) => [model.id, model]));
  const options = countOptions(toggles);
  return releaseRows(ledger, options).map((row) =>
    enrichRow(byId.get(row.id)!, row, options),
  );
}

/** "primary", "secondary" or "source type not recorded" (never a default). */
export const typeWords = (type: SourceType) =>
  type ?? "source type not recorded";

/** "12 Oct 2026", or "Mar 2026 (month only)". */
export const markDateWords = (mark: Pick<Mark, "date" | "precision">) =>
  mark.precision === "month"
    ? `${formatDate(mark.date, "month")} (month only)`
    : formatDate(mark.date, "day");

/**
 * Everything a timeline mark encodes, in words: its name (or the models of
 * an announcement), then provider and date at its precision, the date's
 * kind, the check words, the first source's host and recorded type, and
 * whether a model card exists. The tip prints these lines; the mark's
 * accessible name reads them in order (T-7: "Unverified" when it is).
 */
export function markWords(mark: Mark): { title: string; lines: string[] } {
  const title =
    mark.key.startsWith("a:") && mark.names.length > 1
      ? `Announcement of ${mark.names.length} ${unitNoun(mark.units)}: ${mark.names.join(", ")}`
      : mark.names.join(", ");
  return {
    title,
    lines: [
      `${mark.provider} · ${markDateWords(mark)}`,
      kindWords(mark.kind) ?? "",
      mark.checkText,
      `First source: ${mark.host ?? "no link recorded"} (${typeWords(mark.sourceType)})`,
      ...(mark.modelCard
        ? ["Has a model card: its row below links to it"]
        : []),
    ].filter(Boolean),
  };
}
const unitNoun = (units: Unit[]) =>
  units.every((unit) => unit === "model") ? "models" : "entries";

/** A mark's accessible name: its words as one sentence each. */
export function markLabel(mark: Mark): string {
  const { title, lines } = markWords(mark);
  return [title, ...lines].join(". ") + ".";
}

/**
 * A "+n" plate's words: how many, on which lane, and each one by name and
 * date, with the words its own mark would have drawn (unverified; the
 * secondary-only halo, which a plate cannot draw per member).
 */
export function plateWords(
  members: readonly Mark[],
  provider: string,
  toggles: Toggles,
): string {
  const n = members.length;
  return `${n} more ${unitWord(toggles, n)} close together on the ${provider} lane: ${members
    .map(
      (m) =>
        `${m.names.join(", ")} (${markDateWords(m)}${m.check === "unverified" ? ", unverified" : ""}${m.secondaryOnly ? `, ${SECONDARY_ONLY}` : ""})`,
    )
    .join("; ")}`;
}

export interface Tally {
  rejected: number;
  unplaced: number;
  undated: number;
}
/** Per provider, what is not on the axis: sources disagree, no release date, no date. */
export function tallies(
  ledger: Ledger,
  toggles: Toggles,
  providers: readonly string[],
): Map<string, Tally> {
  const out = new Map<string, Tally>(
    providers.map((p) => [p, { rejected: 0, unplaced: 0, undated: 0 }]),
  );
  for (const row of countedReleases(ledger, countOptions(toggles))) {
    if (row.date && row.check) continue;
    const tally = out.get(row.provider);
    if (!tally) continue;
    if (row.state === "rejected") tally.rejected += 1;
    else if (row.state === "unplaced") tally.unplaced += 1;
    else tally.undated += 1;
  }
  return out;
}

/* ---- words ------------------------------------------------------------------ */

/** Chapter 00: the ledger's build and import days, each named as what it is. */
export function statusLine(ledger: Ledger): string {
  const built = ledger.builtAt ? dayWords(ledger.builtAt) : null;
  const imported = ledger.historyImportedAt
    ? dayWords(ledger.historyImportedAt)
    : null;
  if (built && imported)
    return `Ledger built ${built} from sourced history imported ${imported} — build and import dates, not check dates.`;
  if (built) return `Ledger built ${built} — a build date, not a check date.`;
  return "The ledger names no build date.";
}

/** The Model card caption, for the rows shown. */
export function cardCaption(
  rows: readonly Pick<ReleaseRow, "modelCard">[],
  toggles: Toggles,
): string {
  const none = rows.filter((row) => !row.modelCard).length;
  return `A linked name opens its model card; ${none} of ${rows.length} ${rowWord(toggles, rows.length)} have none.`;
}

/** "Exported 415 models as CSV". */
export const exportWords = (n: number, toggles: Toggles) =>
  `Exported ${n} ${rowWord(toggles, n)} as CSV`;

/** Units in the ledger, for the deck: "51 previews, 18 snapshots and 18 variants". */
export function unitCounts(ledger: Ledger): Record<Unit, number> {
  const counts: Record<Unit, number> = {
    model: 0,
    preview: 0,
    snapshot: 0,
    variant: 0,
  };
  for (const model of ledger.models) counts[model.unit] += 1;
  return counts;
}

/** Score identities folded into one model: configurations, never counted. */
export function foldedIdentities(ledger: Ledger) {
  let configurations = 0;
  let models = 0;
  for (const model of ledger.models) {
    const extra = model.catalog.scoreIdentities.length - 1;
    if (extra > 0) {
      configurations += extra;
      models += 1;
    }
  }
  return { configurations, models };
}

/**
 * Providers whose survey stops before the data end, grouped by the last day
 * surveyed ("12 Sep 2026" -> DeepSeek, MiniMax, …), and those only partly
 * surveyed through the end.
 */
export function cutoffs(gaps: SurveyGaps, dataEnd: string) {
  const groups = new Map<string, string[]>();
  for (const [provider, entry] of Object.entries(gaps.providers))
    for (const gap of entry.gaps)
      if (gap.kind === "not-surveyed" && gap.through >= dataEnd) {
        const last = isoDay(dayNumber(gap.from) - 1);
        groups.set(last, [...(groups.get(last) ?? []), provider]);
      }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([last, providers]) => ({
      last,
      providers: providers.sort((a, b) => a.localeCompare(b)),
    }));
}

export interface IntroFacts {
  start: string;
  end: string;
  /** Models (confirmed) placed in the window by the providers surveyed through it. */
  marks: Mark[];
  byProvider: { provider: string; n: number }[];
  surveyed: string[];
  cutoffs: { last: string; providers: string[] }[];
  partly: string[];
  /** Placements in the window by providers only partly surveyed in it. */
  partlyMarks: Mark[];
  secondaryOnly: number;
}

/** The intro band: the last 30 days of the survey window, and who was surveyed through them. */
export function introFacts(
  ledger: Ledger,
  gaps: SurveyGaps,
  marks: readonly Mark[],
  providers: readonly string[],
): IntroFacts {
  const end = dataEndOf(ledger);
  const start = isoDay(dayNumber(end) - 29);
  const states = new Map(
    providers.map((p) => [p, surveyStateOf(gaps, p, start, end)] as const),
  );
  const surveyed = providers
    .filter((p) => states.get(p)!.state === "surveyed")
    .sort((a, b) => a.localeCompare(b));
  const cut = cutoffs(gaps, end).map((group) => ({
    ...group,
    providers: group.providers.filter((p) => providers.includes(p)),
  }));
  const cutNames = new Set(cut.flatMap((group) => group.providers));
  const partly = providers
    .filter((p) => states.get(p)!.state !== "surveyed" && !cutNames.has(p))
    .sort((a, b) => a.localeCompare(b));
  const inWindow = (mark: Mark) =>
    mark.check === "confirmed" &&
    mark.precision === "day" &&
    mark.date >= start &&
    mark.date <= end;
  const picked = marks.filter(
    (m) => inWindow(m) && surveyed.includes(m.provider),
  );
  const counts = new Map<string, number>();
  for (const mark of picked)
    counts.set(mark.provider, (counts.get(mark.provider) ?? 0) + 1);
  return {
    start,
    end,
    marks: picked,
    byProvider: [...counts.entries()]
      .map(([provider, n]) => ({ provider, n }))
      .sort((a, b) => b.n - a.n || a.provider.localeCompare(b.provider)),
    surveyed,
    cutoffs: cut.filter((group) => group.providers.length),
    partly,
    partlyMarks: marks.filter(
      (m) => inWindow(m) && partly.includes(m.provider),
    ),
    secondaryOnly: picked.filter((m) => m.secondaryOnly).length,
  };
}

/** The beacons the field can draw (BEACONS_MAX in src/cosmic/field/starfield.ts). */
export const BEACONS_DRAWN = 12;

/** The intro band's words, every number computed. */
export function introWords(facts: IntroFacts, ledger: Ledger): string[] {
  const n = facts.marks.length;
  const window =
    ledger.historyImportedAt === facts.end
      ? ", the 30 days up to the import date"
      : "";
  const out = [
    `${n} ${plural(n, "model", "models")} placed between ${dayRangeWords(facts.start, facts.end)}${window}${
      n
        ? `: ${facts.byProvider.map((p) => `${p.provider} ${p.n}`).join(", ")}`
        : ""
    }.`,
    `They are counted over the ${facts.surveyed.length} ${plural(facts.surveyed.length, "provider", "providers")} surveyed through that window: ${listWords(facts.surveyed)}.`,
  ];
  const missing = facts.cutoffs.map(
    (group) =>
      `${listWords(group.providers)} ${plural(group.providers.length, "was", "were")} not surveyed after ${dayWords(group.last)}`,
  );
  if (facts.partly.length)
    missing.push(
      `${listWords(facts.partly)} ${plural(facts.partly.length, "was", "were")} only partly surveyed`,
    );
  if (missing.length) out.push(`${missing.join("; ")}.`);
  if (facts.partlyMarks.length)
    out.push(
      `${facts.partlyMarks.length} more placed by providers only partly surveyed are not in that count.`,
    );
  if (facts.secondaryOnly)
    out.push(
      `${facts.secondaryOnly} of the ${n} rest only on secondary pages.`,
    );
  if (n > BEACONS_DRAWN)
    out.push(
      `The field marks ${BEACONS_DRAWN} of them; the timeline below has all ${n}.`,
    );
  return out;
}

export interface DeckFacts {
  confirmed: number;
  total: number;
  unverified: number;
  /** Every unverified placement rests on exactly one source. */
  oneSourceEach: boolean;
  secondaryOnly: number;
  rejected: number;
  unplaced: number;
  undated: number;
  start: string;
  end: string;
  cutoffs: { last: string; providers: string[] }[];
  noSearch: string[];
  folded: { configurations: number; models: number };
  units: Record<Unit, number>;
  entries: number;
}

/** Chapter 01's numbers, in the view's default units (models, confirmed). */
export function deckFacts(ledger: Ledger, gaps: SurveyGaps): DeckFacts {
  const options = countOptions(DEFAULT_TOGGLES);
  const rows = countedReleases(ledger, options);
  const byId = new Map(ledger.models.map((model) => [model.id, model]));
  let secondaryOnly = 0;
  let oneSourceEach = true;
  for (const row of rows) {
    const model = byId.get(row.key)!;
    const placed = placementOf(model, options);
    if (!placed) continue;
    if (placed.check === "confirmed" && allSecondary(placed.event))
      secondaryOnly += 1;
    if (placed.check === "unverified" && placed.event.sources.length !== 1)
      oneSourceEach = false;
  }
  const count = (state: string) =>
    rows.filter((row) => row.state === state).length;
  const end = dataEndOf(ledger);
  return {
    confirmed: count("confirmed"),
    total: rows.length,
    unverified: count("unverified"),
    oneSourceEach,
    secondaryOnly,
    rejected: count("rejected"),
    unplaced: count("unplaced"),
    undated: count("undated"),
    start: dataStartOf(ledger),
    end,
    cutoffs: cutoffs(gaps, end),
    noSearch: Object.entries(gaps.providers)
      .filter(([, entry]) => entry.noSearch)
      .map(([provider]) => provider)
      .sort((a, b) => a.localeCompare(b)),
    folded: foldedIdentities(ledger),
    units: unitCounts(ledger),
    entries: ledger.models.length,
  };
}

/** Chapter 01's deck, sentence by sentence. */
export function deckWords(facts: DeckFacts, ledger: Ledger): string[] {
  const days = facts.cutoffs.map((group) => shortDay(group.last));
  const year = facts.cutoffs.at(-1)?.last.slice(0, 4) ?? "";
  const cutProviders = facts.cutoffs.reduce(
    (n, group) => n + group.providers.length,
    0,
  );
  const imported =
    ledger.historyImportedAt === facts.end ? " (the import date)" : "";
  const out = [
    `${facts.unverified} more have a date ${facts.oneSourceEach ? "from one source only" : "no independent check confirmed"} (unverified); they appear only when you include them, and stay apart.`,
    `${facts.secondaryOnly} of the ${facts.confirmed} rest only on secondary pages.`,
    `Not on the timeline: ${facts.rejected} where sources disagree, ${facts.unplaced} with no release date (only a paper, preview or other date), ${facts.undated} with no date found.`,
    `Survey window ${dayWords(facts.start)} to ${dayWords(facts.end)}${imported}; nothing earlier was surveyed.`,
  ];
  const clauses: string[] = [];
  if (cutProviders)
    clauses.push(
      `For ${cutProviders} providers nothing after ${days.length > 1 ? `${days.slice(0, -1).join(", ")} or ${days.at(-1)}` : days[0]} ${year} was surveyed`,
    );
  if (facts.noSearch.length)
    clauses.push(
      `${facts.noSearch.length} providers' batches ran without web search`,
    );
  if (clauses.length)
    out.push(
      `${clauses.join(", and ")}; the timeline and the grid mark each provider's gaps.`,
    );
  if (facts.folded.configurations)
    out.push(
      `${facts.folded.configurations} model configurations are folded into ${facts.folded.models} ${plural(facts.folded.models, "model", "models")} and never counted.`,
    );
  const u = facts.units;
  out.push(
    `${facts.entries} entries include ${u.preview} previews, ${u.snapshot} snapshots and ${u.variant} variants, counted only when you include them.`,
  );
  if (facts.noSearch.length)
    out.push(
      `Not done yet: the ${facts.noSearch.length} batches that ran without web search have not been run again, so their gaps stay marked.`,
    );
  return out;
}

/** Scope lines: each batch's own words on what it left out, once per batch. */
export function scopeLines(
  gaps: SurveyGaps,
): { providers: string[]; quote: string }[] {
  const byQuote = new Map<string, string[]>();
  for (const [provider, entry] of Object.entries(gaps.providers))
    if (entry.scope)
      byQuote.set(entry.scope, [...(byQuote.get(entry.scope) ?? []), provider]);
  return [...byQuote.entries()].map(([quote, providers]) => ({
    providers: providers.sort((a, b) => a.localeCompare(b)),
    quote,
  }));
}
