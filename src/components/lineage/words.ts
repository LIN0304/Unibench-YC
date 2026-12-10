/*
 * Every sentence the Benchmark graph prints (rebuilt SPEC §3.2), built from
 * counts the data gives, so no number is ever a literal here. The units in
 * words match what is counted (SPEC R-1): catalog records are "records",
 * never benchmarks; score-row model ids are "model configurations"; dated
 * nodes are "dated entries" or "dates". An import date is named as an import
 * date, never as a check date (R-2).
 */
import {
  candidateDates,
  dateKindWords,
  disputedWords,
  isoWords,
  releasedDate,
  statusWords,
  type DatedEntry,
  type FamilyKind,
  type FamilyView,
  type OpenVersionItem,
  type Released,
  type ReportFirsts,
  type VersionLane,
} from "../../lib/benchmarkGraph";

// One formatter for every count (toLocaleString builds one per call, and the
// first paint prints dozens of counts).
const numbers = new Intl.NumberFormat("en");
const en = (value: number) => numbers.format(value);

/** "1 family" / "363 families". */
export const plural = (count: number, one: string, many: string) =>
  `${en(count)} ${count === 1 ? one : many}`;
export const familiesWord = (count: number) =>
  plural(count, "family", "families");
export const recordsWord = (count: number) =>
  plural(count, "record", "records");
export const catalogRecordsWord = (count: number) =>
  plural(count, "catalog record", "catalog records");

/** "A, B and C" with every name after the first in lower case when asked. */
export function listWords(names: string[], lowerTail = false): string {
  const items = names.map((name, i) =>
    lowerTail && i > 0 ? name.toLowerCase() : name,
  );
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "6 Sep 2026" for a day, "Sep 2026" for a month. */
export const dayWords = (iso: string | null | undefined) =>
  iso ? isoWords(iso, iso.length > 7 ? "day" : "month") : "";

/* ---- the status line and the chapter heads -------------------------------- */

/**
 * "Catalog snapshot 6 Sep 2026 · version history imported 21 Oct 2026 — an
 * import date, not a check date." Never "checked", "as of" or "now".
 */
export function statusLine(
  snapshot: string | null,
  imported: string | null,
): string {
  const parts = [
    snapshot
      ? `Catalog snapshot ${dayWords(snapshot)}`
      : "Catalog snapshot date not recorded",
    imported
      ? `version history imported ${dayWords(imported)}`
      : "version history import date not recorded",
  ];
  return `${parts.join(" · ")}${imported ? " — an import date, not a check date." : "."}`;
}

const upper = (text: string) => text.toUpperCase();

export const frames = {
  universe: (families: number, records: number) =>
    upper(
      `01 :: Universe :: ${familiesWord(families)} :: ${recordsWord(records)}`,
    ),
  universeShort: (families: number) => upper(`01 :: ${familiesWord(families)}`),
  versions: (families: number, versions: number) =>
    upper(
      `02 :: Version families :: ${familiesWord(families)} :: ${plural(versions, "version", "versions")}`,
    ),
  versionsShort: (families: number) => upper(`02 :: ${familiesWord(families)}`),
  dates: (dated: number, undated: number) =>
    upper(
      `03 :: Release dates :: ${en(dated)} dated :: ${familiesWord(undated)} undated`,
    ),
  datesShort: (dated: number) => upper(`03 :: ${en(dated)} dated`),
  reports: (records: number | null) =>
    upper(
      `04 :: First named in a report${records === null ? "" : ` :: ${recordsWord(records)}`}`,
    ),
  reportsShort: (records: number | null) =>
    upper(`04 :: ${records === null ? "First named" : recordsWord(records)}`),
  every: (families: number, records: number) =>
    upper(
      `05 :: Every family :: ${familiesWord(families)} :: ${recordsWord(records)}`,
    ),
  everyShort: (families: number) => upper(`05 :: ${familiesWord(families)}`),
};

/**
 * Chapter 01's deck: what a record is, how many domains hold families, and
 * which do not (yet).
 */
export function universeDeck(input: {
  families: number;
  records: number;
  domains: number;
  emptyDomains: string[];
  unplaced: number;
}): string {
  const lead = `${catalogRecordsWord(input.records)} in ${familiesWord(input.families)}, under ${en(input.domains)} capability domains. A record is one catalog entry — a dataset, suite, version, track, port, index or report-only evaluation — so records are not a count of independent benchmarks.`;
  const empty = input.emptyDomains.length
    ? ` ${listWords(input.emptyDomains, true)} ${input.emptyDomains.length === 1 ? "holds" : "hold"} no family yet`
    : "";
  const unplaced = input.unplaced
    ? `${empty ? ";" : ""} ${familiesWord(input.unplaced)} ${input.unplaced === 1 ? "is" : "are"} not yet placed in a domain`
    : "";
  return `${lead}${empty}${unplaced}${empty || unplaced ? "." : ""}`;
}

/** "45 families · 69 records", or "No families yet". */
export const domainCountWords = (families: number, records: number) =>
  families
    ? `${familiesWord(families)} · ${recordsWord(records)}`
    : "No families yet";

/** The words line under the filters: what is lit, and that the rest is dimmed in place. */
export function filterWords(input: {
  lit: number;
  total: number;
  domains: string[];
  onlyVersions: boolean;
  singles: boolean;
}): string {
  const parts = [
    input.domains.length ? `in ${listWords(input.domains)}` : "",
    input.onlyVersions ? "with more than one version" : "",
    !input.singles ? "with more than one record" : "",
  ].filter(Boolean);
  if (!parts.length) return `Showing all ${familiesWord(input.total)}.`;
  const rest = input.total - input.lit;
  return `Showing ${en(input.lit)} of ${familiesWord(input.total)}: those ${parts.join(" and ")}. The other ${en(rest)} ${rest === 1 ? "is" : "are"} dimmed, in place.`;
}

export const preparingWords = (families: number) =>
  `Preparing the graph of ${familiesWord(families)}`;
export const drawnWords = (families: number) =>
  `The graph of ${familiesWord(families)} is drawn: Tab into it, then use the arrow keys.`;
export const universeName = (domains: number, families: number) =>
  `Universe: ${en(domains)} domains, ${familiesWord(families)}`;
export const exportedWords = (families: number) =>
  `Exported ${familiesWord(families)} as CSV`;

/* ---- dates in words --------------------------------------------------------- */

/** Why a date is not drawn solid, in words the dossier and the tips share. */
export function dateWhy(released: Released): string {
  if (released.dateStatus === "disputed" || released.check === "rejected") {
    const unsourced = (released.candidates ?? []).filter((c) => !c.sourceUrl);
    return `sources disagree: ${disputedWords(released)}${
      unsourced.length
        ? `; no source recorded for ${listWords(unsourced.map((c) => isoWords(c.date, c.precision ?? (c.date.length > 7 ? "day" : "month"))))}`
        : ""
    }`;
  }
  if (
    released.dateStatus === "single-source" ||
    released.check === "unverified"
  )
    return released.dateBasis === "verifier-found"
      ? "found by the checker alone, one source"
      : "one source, no independent check";
  return "confirmed by a second, independent check";
}

/**
 * A date with its status for an accessible name: "7 Nov 2025, confirmed",
 * "6 May 2026, Unverified date (one source)", "sources disagree: 3 May 2023
 * or Dec 2024". A hollow mark's name always carries "Unverified" (T-7).
 */
export function dateName(released: Released | null | undefined): string {
  if (!released?.date) return "no date found";
  if (released.dateStatus === "disputed" || released.check === "rejected")
    return `sources disagree: ${disputedWords(released)}`;
  const when = releasedDate(released);
  if (released.check === "confirmed") return `${when}, confirmed`;
  return `${when}, Unverified date (${released.dateBasis === "verifier-found" ? "found by the checker alone, one source" : "one source"})`;
}

/** A version for a name or a tip: "2.1 (6 May 2026, Unverified date (one source))". */
export const versionName = (version: {
  label: string;
  released: Released | null;
}) => `${version.label} (${dateName(version.released)})`;

/** The words for a family's versions: in order (→ for a precedes link), then any outside the order. */
export function versionsName(family: FamilyView): string {
  if (!family.versions.length) return "no versions";
  const chain = new Set(family.chain);
  const linked = family.versions.filter((v) => chain.has(v.id));
  const loose = family.versions.filter((v) => !chain.has(v.id));
  const parts: string[] = [];
  if (linked.length)
    parts.push(`versions ${linked.map(versionName).join(" → ")}`);
  if (loose.length)
    parts.push(
      `${linked.length ? "outside the order" : "versions, order not established"}: ${loose.map(versionName).join(", ")}`,
    );
  return parts.join("; ");
}

export const KIND_WORDS: Record<FamilyKind, string> = {
  "benchmark-family": "benchmark family",
  "platform-suite": "platform suite",
  "report-group": "report group",
  "implementation-only": "known here only through its ports",
  "history-only": "known only from the version history",
};

/** A family's own date, in words for a name: "release date May 2025 (confirmed)". */
export function familyDateName(
  family: FamilyView,
  releaseWords: string,
): string {
  if (family.released?.date) return `release date ${releaseWords}`;
  return releaseWords === "Undated" ? "no date in this snapshot" : releaseWords;
}

/** A focusable family's accessible name: family, domain, records, versions and dates with status. */
export function familyName(
  family: FamilyView,
  domainLabel: string,
  releaseWords: string,
): string {
  return `${family.label} · ${domainLabel} · ${catalogRecordsWord(family.records.length)} · ${versionsName(family)} · ${familyDateName(family, releaseWords)}`;
}

/** A domain sector's or chip's name: "Agentic execution, 45 families · 69 records". */
export const domainName = (label: string, families: number, records: number) =>
  `${label}, ${domainCountWords(families, records)}`;

/* ---- chapter 02: version families ----------------------------------------- */

/** The deck, with whether date order and number order agree in every dated chain. */
export function versionsDeck(lanes: VersionLane[]): string {
  const dated = lanes.filter(
    (lane) =>
      lane.versions.filter((v) => v.onChain && v.released?.date).length >= 2,
  );
  const agree = dated.filter((lane) => {
    const dates = lane.versions
      .filter((v) => v.onChain && v.released?.date)
      .map((v) => [...candidateDates(v.released as Released)].sort()[0]);
    return dates.every((d, i) => i === 0 || d >= dates[i - 1]);
  });
  const orders =
    agree.length === dated.length
      ? "in every dated chain the two orders agree"
      : `in ${en(agree.length)} of ${en(dated.length)} dated chains the two orders agree`;
  return `${familiesWord(lanes.length)} ${lanes.length === 1 ? "has" : "have"} more than one version in this snapshot. Each lane places a family's versions at their dates and links them in the curated version-number order; ${orders}. Hollow marks are dates from one source only.`;
}

/** "Order not established for: 1". */
export const outsideOrderWords = (labels: string[]) =>
  `Order not established for: ${labels.join(", ")}`;

/** "FrontierMath v3 and v4", "FrontierMath v1 (original) and Terminal-Bench 1.0": versions grouped by family. */
function versionsByFamily(items: OpenVersionItem[]): string {
  const groups = new Map<string, string[]>();
  for (const item of items)
    groups.set(item.family, [...(groups.get(item.family) ?? []), item.version]);
  return listWords(
    [...groups].map(([family, versions]) => `${family} ${listWords(versions)}`),
  );
}

/**
 * What the version history leaves open about the two families the owner
 * named (SPEC §0.2), in one sentence; each clause drops out once the data
 * closes it, and the sentence goes with the last one. "Open items: whether
 * FrontierMath v3 and v4 exist is not checked; FrontierMath v1 (original)
 * and Terminal-Bench 1.0 are not confirmed as separate versions;
 * Terminal-Bench 2.1's date has one source."
 */
export function openItemsWords(items: OpenVersionItem[]): string | null {
  const of = (kind: OpenVersionItem["kind"]) =>
    items.filter((item) => item.kind === kind);
  const clauses: string[] = [];
  const unchecked = of("existence-unchecked");
  if (unchecked.length)
    clauses.push(
      `whether ${versionsByFamily(unchecked)} ${unchecked.length === 1 ? "exists" : "exist"} is not checked`,
    );
  const unconfirmed = of("existence-unconfirmed");
  if (unconfirmed.length)
    clauses.push(
      `${versionsByFamily(unconfirmed)} ${unconfirmed.length === 1 ? "is not confirmed as a separate version" : "are not confirmed as separate versions"}`,
    );
  const one = of("date-one-source");
  if (one.length)
    clauses.push(
      one.length === 1
        ? `${versionsByFamily(one)}'s date has one source`
        : `the dates of ${versionsByFamily(one)} have one source each`,
    );
  const disputed = of("date-disputed");
  if (disputed.length)
    clauses.push(
      `sources disagree on the ${disputed.length === 1 ? "date" : "dates"} of ${versionsByFamily(disputed)}`,
    );
  const missing = of("date-missing");
  if (missing.length)
    clauses.push(`no date was found for ${versionsByFamily(missing)}`);
  return clauses.length ? `Open items: ${clauses.join("; ")}.` : null;
}

/** Each graph level's keys, printed under its key and read with it. */
export const KEYS_WORDS = {
  universe:
    "Keys: Left and Right move round the domains, or along one domain's families; Down goes in to a domain's families and Up back out; Enter or Space opens; Escape goes back up a level.",
  domain:
    "Keys: Up and Down move between the families, Home and End to the first and last; Enter or Space opens a family; Escape goes back to the Universe.",
} as const;

/* ---- chapter 03: release dates -------------------------------------------- */

export function datesDeck(input: {
  entries: number;
  confirmed: number;
  unverified: number;
  disputed: number;
  month: number;
  undatedFamilies: number;
  families: number;
  portDates: number;
  portKinds: string[];
  first: string | null;
  last: string | null;
}): string {
  const span =
    input.first && input.last
      ? `, ${dayWords(input.first.slice(0, 7))} to ${dayWords(input.last.slice(0, 7))}`
      : "";
  return [
    `${en(input.entries)} dates across families, versions, tracks and ports${span}: ${en(input.confirmed)} confirmed, ${plural(input.unverified, "unverified date", "unverified dates")} (one source), ${plural(input.disputed, "date where sources disagree", "dates where sources disagree")}.`,
    `${plural(input.month, "date is", "dates are")} known only to the month.`,
    `${en(input.undatedFamilies)} of ${familiesWord(input.families)} have no date at all; they are listed apart, never placed at the start of the axis.`,
    `${en(input.portDates)} of the dates belong to benchmarks catalogued only through a port: each is the benchmark's own date (${listWords(input.portKinds).replace(" and ", " or ")}), not the port's.`,
  ].join(" ");
}

export const KIND_ROW_WORDS: Record<DatedEntry["kind"], string> = {
  family: "Family",
  "family-port": "Family, known through its port",
  version: "Version",
  track: "Track",
  port: "Port",
};

/** An entry's name in the timeline, the tips and the table. */
export function entryName(entry: DatedEntry): string {
  if (entry.kind === "family") return entry.familyLabel;
  if (entry.kind === "version") return `${entry.familyLabel} ${entry.part}`;
  if (entry.kind === "track") return `${entry.familyLabel} · ${entry.part}`;
  if (entry.kind === "family-port")
    return `${entry.familyLabel}, known here through its ${entry.part} port · benchmark date (${dateKindWords(entry.released.dateKind)})`;
  return `${entry.part} port of ${entry.familyLabel}`;
}

/** A timeline mark's full words: entry, kind, date with status, date kind. */
export function entryWords(entry: DatedEntry): string {
  const kind =
    entry.kind === "family-port"
      ? ""
      : ` · ${dateKindWords(entry.released.dateKind)}`;
  return `${entryName(entry)} · ${KIND_ROW_WORDS[entry.kind].toLowerCase()} · ${dateName(entry.released)}${kind}`;
}

export const firstYearWords = (count: number, year: string) =>
  `${familiesWord(count)} first dated in ${year}`;

/**
 * The per-year chart's note. The year is the catalog snapshot's, from the
 * data (none recorded: "this catalog").
 */
export const chartNote = (snapshot: string | null) =>
  `Dates of this catalog's families; earlier years hold only the families ${snapshot ? `a ${snapshot.slice(0, 4)} catalog` : "this catalog"} still lists. A count, not a release rate.`;

export const undatedShelfWords = (families: number, versions: number) =>
  `${familiesWord(families)} and ${plural(versions, "drawn version", "drawn versions")} have no date`;

/* ---- chapter 04: first named in a report ---------------------------------- */

export const monthRecordsWords = (
  records: number,
  month: string,
  through: string | null,
) =>
  `${catalogRecordsWord(records)} first named in ${dayWords(month)}${through ? ` (through ${through})` : ""}`;

/**
 * The whole catalog, once: records first named in a dated report, named only
 * in undated reports, and never named (the three add up to every record).
 */
export function reportTally(firsts: ReportFirsts): string {
  const undated = firsts.namedUndated.records.length;
  const reports = firsts.namedUndated.reports;
  return `${catalogRecordsWord(firsts.named)} first named in a dated report; ${catalogRecordsWord(undated)} named only in reports with no date${reports.length ? ` (${reports.join(", ")})` : ""}; ${en(firsts.never)} never named in an imported report.`;
}

export function reportNote(firsts: ReportFirsts): string {
  const span =
    firsts.first && firsts.last
      ? `Report dates run from ${dayWords(firsts.first)} to ${dayWords(firsts.last)}`
      : "No report carries a date";
  const r = firsts.reports;
  return `${span}; ${en(r.undatedScoreReports.length)} of ${plural(r.scoreReports, "score report", "score reports")} and ${en(r.undatedReportGroups.length)} of ${plural(r.reportGroups, "catalog report group", "catalog report groups")} carry no date. This is when a report first names a record, not a release date.`;
}

/* ---- chapter 05 and the dossier ------------------------------------------- */

export const tableCaption = (families: number, records: number) =>
  `${familiesWord(families)} · ${catalogRecordsWord(records)}`;

/** "9 catalog records · 21 score cohorts · 129 score cells (14 of them in 2 score rows not linked to a record) · 16 reports · 55 model configurations". */
export function dossierCounts(family: FamilyView): string {
  const c = family.counts;
  const unlinked = family.unlinked.scoreRows
    ? ` (${en(family.unlinked.observations)} of them in ${plural(family.unlinked.scoreRows, "score row", "score rows")} not linked to a record)`
    : "";
  return [
    catalogRecordsWord(c.records),
    plural(c.cohorts, "score cohort", "score cohorts"),
    `${plural(c.observations, "score cell", "score cells")}${unlinked}`,
    plural(c.reports, "report", "reports"),
    plural(c.models, "model configuration", "model configurations"),
  ].join(" · ");
}

/** "First named 4 Jun 2026 · last named 10 Sep 2026", or why there is no date. */
export function namedWords(
  first: string | null,
  last: string | null,
  onlyUndated: boolean,
): [string, string] {
  if (first && last) return [dayWords(first), dayWords(last)];
  if (onlyUndated)
    return [
      "Named only in an undated report",
      "Named only in an undated report",
    ];
  return ["Not named", "Not named"];
}

export const unplacedHead = "Mentioned, not confirmed";

/** A disputed date's candidate list for the dossier, each with its source or "no source recorded". */
export function candidateWords(released: Released): string[] {
  return (released.candidates ?? []).map(
    (c) =>
      `${isoWords(c.date, c.precision ?? (c.date.length > 7 ? "day" : "month"))}${c.sourceUrl ? "" : " — no source recorded"}`,
  );
}

export const dateKindWord = dateKindWords;
export const dateStatusWords = statusWords;
