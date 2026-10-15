/*
 * What Report coverage can say about one report group, from that report's
 * own records.
 *
 * A report with no rows in the catalog crosswalk is not a report that
 * mentions zero benchmarks: its count is not known. So the state never comes
 * from a zero count alone. It comes from the report's crosswalk rows, then
 * from the score source of the same name: a page retrieved without a
 * benchmark table, a report whose cells are in Model scores but not in the
 * catalog's crosswalk, or neither. Every state that is not "captured" keeps
 * the report's own limitation text, verbatim, so the reader sees why.
 *
 * The rule is frozen for the views that read it (Report coverage owns this
 * file and adds its CSV and scope helpers; the reference views print the same
 * words in their evidence chain).
 */
import type { Benchmark, Filters } from "./catalog";
import { atlas, byId, domainFor, evidenceLabels, leafLabel } from "./catalog";
import { domains } from "../data/ontology";
import { countScale } from "./cohort";
import type { ScaleSpec } from "./modelCard.types";
import {
  DATELINE,
  datelineSlotScale,
  dayOf,
  formatDay,
  labelWidth,
} from "./modelCardLayout";
import { scoreObservations, scoreSources } from "./modelScores";

export type CaptureState =
  | { state: "captured" }
  | { state: "no-table"; words: string; limitation: string }
  | {
      state: "not-in-crosswalk";
      words: string;
      limitation: string;
      sourceId: string;
      cells: number;
    }
  | { state: "uncounted"; words: string; limitation: string };

// The snapshot is static, so each report's state is worked out once.
const known = new Map<string, CaptureState>();

/** From the release's own records, never from a zero count alone. */
export function releaseCaptureState(name: string): CaptureState {
  const cached = known.get(name);
  if (cached) return cached;
  const state = captureStateOf(name);
  known.set(name, state);
  return state;
}

function captureStateOf(name: string): CaptureState {
  // At least one crosswalk row: the report's benchmark names were captured.
  if (atlas.crosswalk.some((row) => row.release === name))
    return { state: "captured" };
  const limitation =
    atlas.releases.find((release) => release.name === name)?.limitations ?? "";
  // The score source is joined by its exact name, never by a fuzzy match.
  const source = scoreSources.find((item) => item.name === name);
  if (source?.status === "retrieved-no-scores")
    return {
      state: "no-table",
      words: "No benchmark table on the retrieved page",
      limitation,
    };
  const cells = source
    ? scoreObservations.filter((row) => row.sourceId === source.id).length
    : 0;
  if (source && cells > 0)
    return {
      state: "not-in-crosswalk",
      words: `Not in the ${formatDay(String(atlas.stats.snapshot_date))} catalog crosswalk · ${cells} cells in Model scores`,
      limitation,
      sourceId: source.id,
      cells,
    };
  return {
    state: "uncounted",
    words: "Not counted in the catalog crosswalk",
    limitation,
  };
}

/* ==========================================================================
   Report coverage's own helpers: the counts it draws, the scope it names,
   the slots its series keep, the CSV it exports and the selector's
   dateline. Everything here is a count of distinct catalog records (or a
   report's own words); nothing adds, averages or ranks across reports.
   ========================================================================== */

/** One capability row of the chart. */
export interface CoverageBucket {
  id: string;
  label: string;
  shortLabel: string;
}

const unresolvedBucket: CoverageBucket = {
  id: "unresolved",
  label: "Unresolved classification",
  shortLabel: "Unresolved",
};

/**
 * The chart's rows: every ontology domain, plus "Unresolved classification"
 * when a record in scope has no domain yet (so no record goes uncounted).
 */
export function coverageBuckets(items: readonly Benchmark[]): CoverageBucket[] {
  const rows: CoverageBucket[] = domains.map(({ id, label, shortLabel }) => ({
    id,
    label,
    shortLabel,
  }));
  return items.some(
    (item) => item.classification.primaryDomain === "unresolved",
  )
    ? [...rows, unresolvedBucket]
    : rows;
}

/** The crosswalk's distinct catalog ids per report, worked out once. */
let crosswalkIds: Map<string, Set<string>> | null = null;
function idsOf(release: string) {
  if (!crosswalkIds) {
    crosswalkIds = new Map();
    for (const row of atlas.crosswalk) {
      const ids = crosswalkIds.get(row.release) ?? new Set<string>();
      ids.add(row.catalog_id);
      crosswalkIds.set(row.release, ids);
    }
  }
  return crosswalkIds.get(release) ?? new Set<string>();
}

/**
 * Distinct records in `items` that each report names, per capability, for
 * every report at once. A record counts in a row when the row is one of its
 * domains or its primary domain, exactly as the catalog's own
 * releaseCoverage() and the drill-down filter count it, so a bar's number is
 * the number of rows the reader lands on.
 */
export function coverageCounts(
  items: readonly Benchmark[],
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const release of atlas.releases) {
    const ids = idsOf(release.name);
    const counts = new Map<string, number>();
    if (ids.size)
      for (const item of items) {
        if (!ids.has(item.id)) continue;
        const rows = new Set([
          ...item.classification.domains,
          item.classification.primaryDomain,
        ]);
        for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1);
      }
    out.set(release.name, counts);
  }
  return out;
}

/**
 * The largest count the chart could draw in this scope: over every report
 * with crosswalk rows and every row, not only the selected reports, so
 * choosing a report never rescales the chart. Only the scope changes it.
 */
export function scopeMax(
  items: readonly Benchmark[],
  counts: Map<string, Map<string, number>> = coverageCounts(items),
): number {
  const rows = coverageBuckets(items).map((bucket) => bucket.id);
  let max = 0;
  for (const release of atlas.releases) {
    if (releaseCaptureState(release.name).state !== "captured") continue;
    const own = counts.get(release.name);
    for (const row of rows) max = Math.max(max, own?.get(row) ?? 0);
  }
  return max;
}

/** "1 captured record", "19 captured records". */
export const capturedRecords = (count: number) =>
  `${count.toLocaleString("en")} captured ${count === 1 ? "record" : "records"}`;

/**
 * The reader's filters in words, as the scope the counts cover: "Software
 * engineering", "Agents · “swe”". Empty when nothing is filtered.
 */
export function scopeWords(filters: Filters): string {
  const parts: string[] = [];
  if (filters.domain)
    parts.push(
      filters.domain === "unresolved"
        ? unresolvedBucket.label
        : (domainFor(filters.domain)?.label ?? filters.domain),
    );
  if (filters.leaf) parts.push(leafLabel(filters.leaf));
  if (filters.query.trim()) parts.push(`“${filters.query.trim()}”`);
  if (filters.source) parts.push(filters.source);
  if (filters.kind) parts.push(filters.kind);
  if (filters.evidence)
    parts.push(evidenceLabels[filters.evidence] ?? filters.evidence);
  if (filters.release) parts.push(`records named by ${filters.release}`);
  if (filters.facet) parts.push(filters.facet.replace(":", ": "));
  if (filters.cohort) {
    const ids = filters.cohort
      .split(",")
      .map((id) => id.trim())
      .filter((id) => byId.has(id));
    parts.push(
      `a scoped cohort of ${ids.length === 1 ? "1 record" : `${ids.length} records`}`,
    );
  }
  if (filters.savedOnly) parts.push("watchlist");
  return parts.join(" · ");
}

/** The scope as one sentence: "144 of 527 records · scoped to Software engineering". */
export function scopeSentence(inScope: number, total: number, words: string) {
  return words
    ? `${inScope.toLocaleString("en")} of ${total.toLocaleString("en")} records · scoped to ${words}`
    : `All ${total.toLocaleString("en")} catalog records`;
}

const COUNT_WORDS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
];

/**
 * The chart's scope kicker (A8): a numeral at figure size and the words
 * beside it. A count under 10 is written in words instead, and a scope with
 * no records says so ("None of 527 records · …"), so the kicker never draws
 * a lone "0" or a single digit at figure size.
 */
export function scopeKicker(
  inScope: number,
  total: number,
  words: string,
): { figure: number | null; words: string } {
  const all = total.toLocaleString("en");
  const noun = inScope === 1 ? "record" : "records";
  if (inScope >= 10)
    return {
      figure: inScope,
      words: words
        ? `of ${all} records · scoped to ${words}`
        : `${noun} · the whole catalog`,
    };
  const lead = words && inScope === 0 ? "None" : COUNT_WORDS[inScope];
  return {
    figure: null,
    words: words
      ? `${lead} of ${all} records · scoped to ${words}`
      : `${lead} ${noun} · the whole catalog`,
  };
}

/* ---- Slots --------------------------------------------------------------- */

/** Every bar row reserves this many slot lanes, whatever the selection. */
export const SLOT_COUNT = 4;

/**
 * Which slot lane (0–3) each selected report draws in. A report keeps the
 * slot it already has until it is deselected; a newly selected report takes
 * the lowest free slot. `reserved` are slots still held by reports retiring
 * from the chart; a new report takes one of them only when no other slot is
 * free (the newest choice wins).
 */
export function assignSlots(
  previous: ReadonlyMap<string, number>,
  selected: readonly string[],
  reserved: Iterable<number> = [],
): Map<string, number> {
  const next = new Map<string, number>();
  for (const name of selected) {
    const kept = previous.get(name);
    if (kept !== undefined && kept < SLOT_COUNT) next.set(name, kept);
  }
  const held = new Set(reserved);
  for (const name of selected) {
    if (next.has(name)) continue;
    const taken = new Set(next.values());
    let slot = -1;
    for (let s = 0; s < SLOT_COUNT; s++)
      if (!taken.has(s) && !held.has(s)) {
        slot = s;
        break;
      }
    if (slot < 0)
      for (let s = 0; s < SLOT_COUNT; s++)
        if (!taken.has(s)) {
          slot = s;
          break;
        }
    if (slot < 0) continue; // More than four: the rest are not drawn.
    next.set(name, slot);
  }
  return next;
}

/* ---- CSV ----------------------------------------------------------------- */

/** A CSV cell that a spreadsheet can never read as a formula. */
export const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;

/**
 * The chart's data: one line per row and selected report. A report without
 * crosswalk rows has an empty count (its count is not known, and is not 0)
 * and its capture state says why.
 */
export function coverageCsv({
  buckets,
  counts,
  reports,
  scope,
}: {
  buckets: readonly CoverageBucket[];
  counts: Map<string, Map<string, number>>;
  reports: readonly string[];
  scope: string;
}): string {
  const snapshot = String(atlas.stats.snapshot_date);
  const rows: unknown[][] = [
    [
      "domain",
      "report",
      "unique_catalog_records",
      "capture_state",
      "scope",
      "snapshot",
      "interpretation",
    ],
  ];
  for (const bucket of buckets)
    for (const report of reports) {
      const state = releaseCaptureState(report).state;
      rows.push([
        bucket.label,
        report,
        state === "captured" ? (counts.get(report)?.get(bucket.id) ?? 0) : "",
        state,
        scope,
        snapshot,
        "Captured benchmark mentions, not model performance",
      ]);
    }
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/* ---- The selector's dateline -------------------------------------------- */

/** One report in the selector: its place in date order and its own count. */
export interface ReportEntry {
  name: string;
  /** 1-based, in date order (undated last): the [n] on the dateline. */
  number: number;
  /** YYYY-MM-DD, or null when the report is undated. */
  date: string | null;
  day: number | null;
  /** "2 Sep 2026" or "Undated". */
  dateLabel: string;
  /** Distinct catalog records the report names; null when not captured. */
  count: number | null;
  capture: CaptureState;
  limitation: string;
}

/**
 * Every report group in date order, undated last; reports of the same day
 * keep the catalog's own order. The numbers are the dateline's slots.
 */
export function reportsInDateOrder(): ReportEntry[] {
  const withDays = atlas.releases.map((release, index) => ({
    release,
    index,
    day: dayOf(release.date),
  }));
  const ordered = [
    ...withDays
      .filter((r) => r.day != null)
      .sort((a, b) => a.day! - b.day! || a.index - b.index),
    ...withDays.filter((r) => r.day == null),
  ];
  return ordered.map(({ release, day }, i) => {
    const capture = releaseCaptureState(release.name);
    return {
      name: release.name,
      number: i + 1,
      date: day == null ? null : release.date.slice(0, 10),
      day,
      dateLabel: day == null ? "Undated" : formatDay(release.date),
      count: capture.state === "captured" ? idsOf(release.name).size : null,
      capture,
      limitation: release.limitations ?? "",
    };
  });
}

/** What an option's description says: date, count or state, limitation. */
export function reportDescription(entry: ReportEntry): string {
  const what =
    entry.capture.state === "captured"
      ? `${capturedRecords(entry.count ?? 0)} in the catalog`
      : entry.capture.words;
  return [entry.dateLabel, what, entry.limitation]
    .filter(Boolean)
    .map((part) => part.replace(/\.\s*$/, ""))
    .join(". ")
    .concat(".");
}

/** Geometry constants of the selector's dateline (px). */
export const SELECTOR_DATELINE = {
  /** Below this container width the selector is a dated list instead. */
  minWidth: 700,
  /** The count head's tick labels, left of the slots. */
  lane: 36,
  /** The head's words line. */
  wordsHeight: 16,
  /** Top of the bar band. */
  bandTop: 26,
  /** Tallest possible bar: the head's last tick. */
  band: 64,
  barWidth: 12,
  numberTop: 5,
  numberHeight: 16,
  /** From the slot numbers' foot to the ruler. */
  leader: 24,
  monthTick: 5,
  labelTop: 8,
  labelHeight: 16,
  /** Ruler labels whose ticks are closer than this merge into one. */
  mergeDistance: DATELINE.mergeDistance,
  labelGap: DATELINE.labelGap,
} as const;

const MONTH_NAMES = [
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
const DAY_MS = 86_400_000;

export interface SelectorSlot extends ReportEntry {
  /** Slot centre, px from the dateline's left edge. */
  x: number;
  /** Where its leader meets the ruler; null for undated reports. */
  rulerX: number | null;
  /** Bar height in px on the count head; 0 when it draws no bar. */
  height: number;
}

export interface SelectorLabel {
  text: string;
  left: number;
  width: number;
  /** The month ticks it names. */
  tickLeft: number;
  tickRight: number;
}

export interface SelectorDateline {
  width: number;
  scale: ScaleSpec;
  slots: SelectorSlot[];
  pitch: number;
  /** The head's ticks: value and y. */
  ticks: { value: number; y: number }[];
  baseline: number;
  numberTop: number;
  rulerY: number;
  ruler: { left: number; right: number; datedEnd: number } | null;
  months: { x: number; day: number }[];
  labels: SelectorLabel[];
  breakX: number | null;
  bin: {
    left: number;
    width: number;
    label: string;
    labelLeft: number;
    labelWidth: number;
  } | null;
  height: number;
}

/** Month labels on one row: merged where their ticks sit closer than 56px or their boxes meet. */
function placeMonthLabels(
  months: { x: number; day: number }[],
  min: number,
  max: number,
): SelectorLabel[] {
  const name = (day: number) => new Date(day * DAY_MS);
  let clusters = months.map((month) => [month]);
  const text = (cluster: { day: number }[], first: boolean) => {
    const a = name(cluster[0].day);
    const b = name(cluster[cluster.length - 1].day);
    const year = (d: Date) => ` ${d.getUTCFullYear()}`;
    if (cluster.length === 1)
      return `${MONTH_NAMES[a.getUTCMonth()]}${first || a.getUTCMonth() === 0 ? year(a) : ""}`;
    if (a.getUTCFullYear() !== b.getUTCFullYear())
      return `${MONTH_NAMES[a.getUTCMonth()]}${year(a)} – ${MONTH_NAMES[b.getUTCMonth()]}${year(b)}`;
    return `${MONTH_NAMES[a.getUTCMonth()]}–${MONTH_NAMES[b.getUTCMonth()]}${first ? year(a) : ""}`;
  };
  const box = (cluster: { x: number; day: number }[], first: boolean) => {
    const label = text(cluster, first);
    const width = labelWidth(label);
    const tickLeft = cluster[0].x;
    const tickRight = cluster[cluster.length - 1].x;
    const anchor = (tickLeft + tickRight) / 2;
    const left = Math.min(
      Math.max(anchor - width / 2, min),
      Math.max(min, max - width),
    );
    return { text: label, left, width, tickLeft, tickRight };
  };
  for (;;) {
    const labels = clusters.map((cluster, i) => box(cluster, i === 0));
    const clash = labels.findIndex(
      (label, i) =>
        i > 0 &&
        (label.tickLeft -
          (labels[i - 1].tickLeft + labels[i - 1].tickRight) / 2 <
          SELECTOR_DATELINE.mergeDistance ||
          label.left <
            labels[i - 1].left +
              labels[i - 1].width +
              SELECTOR_DATELINE.labelGap),
    );
    if (clash < 0) return labels;
    clusters = [
      ...clusters.slice(0, clash - 1),
      [...clusters[clash - 1], ...clusters[clash]],
      ...clusters.slice(clash + 1),
    ];
  }
}

/**
 * The selector as a release dateline: the reports in ordinal slots in date
 * order (datelineSlotScale, as on the Model Card and in the Journal), each
 * with a bar of its own captured records on one count head, leaders to a
 * true-date ruler with month ticks, and the undated reports in their own
 * bin after a "≈" break. Reports without crosswalk rows draw no bar.
 */
export function selectorDateline(
  width: number,
  entries: readonly ReportEntry[] = reportsInDateOrder(),
): SelectorDateline {
  const G = SELECTOR_DATELINE;
  const W = Math.max(0, width);
  const dated = entries.filter((entry) => entry.day != null);
  const undated = entries.filter((entry) => entry.day == null);
  const slotScale = datelineSlotScale(
    dated.length,
    undated.length,
    Math.max(0, W - G.lane),
  );
  const scale = countScale(
    Math.max(0, ...entries.map((entry) => entry.count ?? 0)),
  );
  const baseline = G.bandTop + G.band;
  const heightOf = (entry: ReportEntry) =>
    entry.count == null ? 0 : (entry.count / scale.max) * G.band;
  const slots: SelectorSlot[] = [
    ...dated.map((entry, i) => ({
      ...entry,
      x: G.lane + slotScale.datedX(i),
      rulerX: null as number | null,
      height: heightOf(entry),
    })),
    ...undated.map((entry, i) => ({
      ...entry,
      x: G.lane + slotScale.undatedX(i),
      rulerX: null,
      height: heightOf(entry),
    })),
  ];
  const numberTop = baseline + G.numberTop;
  const rulerY = numberTop + G.numberHeight + G.leader;
  const datedEnd = G.lane + slotScale.datedWidth;
  let ruler: SelectorDateline["ruler"] = null;
  let months: SelectorDateline["months"] = [];
  let labels: SelectorLabel[] = [];
  if (dated.length) {
    const datedSlots = slots.slice(0, dated.length);
    const first = datedSlots[0].day!;
    const last = datedSlots[datedSlots.length - 1].day!;
    const left = datedSlots[0].x;
    const right = datedSlots[datedSlots.length - 1].x;
    const at = (day: number) =>
      last === first
        ? (left + right) / 2
        : left + ((day - first) / (last - first)) * (right - left);
    for (const slot of datedSlots) slot.rulerX = at(slot.day!);
    ruler = { left, right, datedEnd };
    // A tick on the first of every month the reports span.
    const start = new Date(first * DAY_MS);
    for (
      let m = new Date(
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1),
      );
      Math.round(m.getTime() / DAY_MS) <= last;
      m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))
    ) {
      const day = Math.round(m.getTime() / DAY_MS);
      if (day >= first) months.push({ x: at(day), day });
    }
    labels = placeMonthLabels(months, 0, datedEnd);
  }
  const bin = undated.length
    ? {
        left: G.lane + slotScale.binLeft,
        width: slotScale.binWidth,
        label: slotScale.binLabel,
        labelWidth: slotScale.binLabelWidth,
        labelLeft: Math.min(
          Math.max(
            G.lane +
              slotScale.binLeft +
              slotScale.binWidth / 2 -
              slotScale.binLabelWidth / 2,
            G.lane + slotScale.binLeft,
          ),
          Math.max(G.lane + slotScale.binLeft, W - slotScale.binLabelWidth),
        ),
      }
    : null;
  return {
    width: W,
    scale,
    slots,
    pitch: slotScale.pitch,
    ticks: scale.ticks.map((value) => ({
      value,
      y: baseline - (value / scale.max) * G.band,
    })),
    baseline,
    numberTop,
    rulerY,
    ruler,
    months,
    labels,
    breakX:
      dated.length && undated.length
        ? datedEnd + slotScale.breakWidth / 2
        : null,
    bin,
    height: rulerY + G.monthTick + G.labelTop + G.labelHeight,
  };
}
