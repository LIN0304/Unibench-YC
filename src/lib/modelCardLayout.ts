/*
 * Pure layouts for the Model Card's diagrams (docs/MODEL_CARDS.md,
 * "Diagrams"). No DOM and no React: the components measure one width and
 * hand it here, and the tests run every card through the same functions.
 *
 * - datelineLayout: where every number comes from, over time. One ordinal
 *   slot per dated report (publication order), a ruler at true dates, leaders
 *   between them, merged labels that never overprint, and a separate bin for
 *   undated reports, which never touch the ruler.
 * - familyLayout: the identities related to this one, in columns by typed
 *   relation, plus the indented list that says the same in words.
 */
import type {
  CardSource,
  FamilyEdge,
  FamilyNode,
  LineageRelation,
  ModelCard,
} from "./modelCard.types";

/* ------------------------------- dates ---------------------------------- */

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
const DAY_MS = 86_400_000;

/** A YYYY-MM-DD date (or the date part of a timestamp) as whole UTC days. */
export function dayOf(date: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!match) return null;
  const time = Date.UTC(+match[1], +match[2] - 1, +match[3]);
  return Number.isFinite(time) ? Math.round(time / DAY_MS) : null;
}

const parts = (day: number) => {
  const date = new Date(day * DAY_MS);
  return {
    d: date.getUTCDate(),
    m: MONTHS[date.getUTCMonth()],
    y: date.getUTCFullYear(),
  };
};

/** "9 Jul 2026": the card's one date format. Unparseable text is kept. */
export function formatDay(date: string | null | undefined): string {
  const day = dayOf(date);
  if (day == null) return date ?? "";
  const { d, m, y } = parts(day);
  return `${d} ${m} ${y}`;
}

/**
 * One label for a run of dates: "2 Sep 2026", "2–3 Sep 2026",
 * "28 Aug – 3 Sep 2026" or "28 Dec 2025 – 3 Jan 2026". Only the shared
 * parts are elided, so the label never claims a day it does not cover.
 */
export function dayRangeLabel(first: number, last: number): string {
  const a = parts(Math.min(first, last));
  const b = parts(Math.max(first, last));
  if (first === last) return `${a.d} ${a.m} ${a.y}`;
  if (a.y !== b.y) return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`;
  return `${a.d}–${b.d} ${a.m} ${a.y}`;
}

/* ------------------------------ dateline -------------------------------- */

/**
 * Geometry shared by the layout, McDateline and the tests (the Sources
 * staircase in mc-diagrams.css restates the slot scale, including the
 * Undated label's width). Labels are set in IBM Plex Mono at 12px,
 * whose every glyph advances 0.6em, so a label's width is known from its
 * length without measuring; `charWidth` rounds that up for fallback fonts.
 */
export const DATELINE = {
  /** A slot is never narrower than this (phone: 9 reports fit in 358px). */
  slotMin: 28,
  /** Undated slots never grow wider than this; the bin stays compact. */
  undatedSlotMax: 64,
  /** The "≈" break between the dated slots and the Undated bin. */
  breakWidth: 24,
  /** Label clusters whose ticks are closer than this merge into one. */
  mergeDistance: 56,
  /** Clear space kept between two labels on the same row. */
  labelGap: 8,
  /** Advance per character of a 12px Plex Mono label, rounded up. */
  charWidth: 7.3,
  /** Horizontal padding inside a label box, per side. */
  labelPad: 2,
  /** One evidence mark (8px) plus its gap. */
  markPitch: 10,
  markSize: 8,
  maxStackColumns: 6,
  /** Below this width, ruler labels collapse to report numbers. */
  compactBelow: 520,
  /* Vertical metrics, px from the top axis. */
  headTop: 6,
  headHeight: 16,
  stackGap: 6,
  leaderHeight: 30,
  tickLength: 5,
  labelTop: 9,
  labelRowHeight: 18,
  labelHeight: 16,
} as const;

/** How wide a label of this text is drawn (box, not ink). */
export const labelWidth = (text: string) =>
  Math.ceil([...text].length * DATELINE.charWidth + 2 * DATELINE.labelPad);

export interface DatelineStack {
  cells: number;
  numeric: number;
  notReported: number;
  unlabeled: number;
  notApplicable: number;
}

export interface DatelineSlot {
  /** The report's [n] on this card. */
  number: number;
  sourceId: string;
  name: string;
  /** YYYY-MM-DD, or null in the Undated bin. */
  date: string | null;
  /** Slot centre, px from the left of the dateline. */
  x: number;
  stack: DatelineStack;
  /** Where its leader meets the ruler (dated slots only). */
  rulerX: number | null;
}

export interface DatelineTick {
  x: number;
  day: number;
  date: string;
  numbers: number[];
}

export interface DatelineLabel {
  /** One text node: "2–3 Sep 2026", or "[3–5]" when compact. */
  text: string;
  numbers: number[];
  firstDay: number;
  lastDay: number;
  /** The ticks it names: their extent on the ruler. */
  tickLeft: number;
  tickRight: number;
  /** Where its leader or bracket meets it. */
  anchor: number;
  left: number;
  width: number;
  /** 0 sits under the ruler; 1 is the staggered second row. */
  row: 0 | 1;
}

export interface DatelineLayout {
  width: number;
  compact: boolean;
  /** Dated slots: ordinal, evenly spread over [0, datedWidth]. */
  slots: DatelineSlot[];
  datedWidth: number;
  pitch: number;
  /** Undated slots, after the break, inside the bin. */
  undatedSlots: DatelineSlot[];
  undatedPitch: number;
  bin: {
    left: number;
    width: number;
    label: string;
    labelLeft: number;
    labelWidth: number;
  } | null;
  /** The "≈" break's centre, when both dated and undated slots exist. */
  breakX: number | null;
  ruler: { left: number; right: number; ticks: DatelineTick[] } | null;
  labels: DatelineLabel[];
  release: {
    state: "verified" | "recorded-unverified";
    date: string;
    x: number;
  } | null;
  stackColumns: number;
  stackRows: number;
  /* Vertical metrics (px from the top axis). */
  stackTop: number;
  stackHeight: number;
  rulerY: number;
  height: number;
  /** Compact only: the dates the numbered ruler labels stand for. */
  dateList: { numbers: number[]; text: string }[];
}

const stackOf = (source: CardSource): DatelineStack => ({
  cells: source.cells,
  numeric: source.numeric,
  notReported: source.notReported,
  unlabeled: source.unlabeled,
  notApplicable: source.notApplicable,
});

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const numberLabel = (numbers: number[]) =>
  numbers.length === 1
    ? `[${numbers[0]}]`
    : `[${numbers[0]}–${numbers[numbers.length - 1]}]`;

interface Cluster {
  ticks: DatelineTick[];
}

/**
 * The slot x-scale, shared by the cover dateline and the Sources staircase.
 * Dated slots divide what the Undated bin leaves; the bin is at least as
 * wide as its own label, so that label never reaches into the ruler.
 */
export function datelineSlotScale(
  datedCount: number,
  undatedCount: number,
  width: number,
) {
  const hasBreak = datedCount > 0 && undatedCount > 0;
  const breakWidth = hasBreak ? DATELINE.breakWidth : 0;
  const binLabel = `Undated · ${undatedCount}`;
  const binLabelWidth = labelWidth(binLabel);
  const shared =
    datedCount + undatedCount > 0
      ? (width - breakWidth) / (datedCount + undatedCount)
      : width;
  const undatedPitch = clamp(shared, DATELINE.slotMin, DATELINE.undatedSlotMax);
  const binWidth = undatedCount
    ? datedCount
      ? Math.max(undatedCount * undatedPitch, binLabelWidth + DATELINE.labelGap)
      : width
    : 0;
  const datedWidth = datedCount
    ? Math.max(0, width - binWidth - breakWidth)
    : 0;
  const pitch = datedCount ? datedWidth / datedCount : 0;
  const binLeft = datedCount ? datedWidth + breakWidth : 0;
  return {
    pitch,
    datedWidth,
    breakWidth,
    binLeft,
    binWidth,
    binLabel,
    binLabelWidth,
    undatedPitch: undatedCount ? binWidth / undatedCount : 0,
    datedX: (index: number) => (index + 0.5) * pitch,
    undatedX: (index: number) =>
      binLeft + (index + 0.5) * (undatedCount ? binWidth / undatedCount : 0),
  };
}

/**
 * Lay out the dateline for one card at one width. Undated reports go only
 * to the bin; the release is marked only when its date is recorded (◆
 * verified, ◇ recorded but not verified), and it widens the ruler's domain
 * rather than being dropped when it falls outside the reports' dates.
 */
export function datelineLayout(
  card: ModelCard,
  { width }: { width: number },
): DatelineLayout {
  const W = Math.max(0, width);
  const compact = W < DATELINE.compactBelow;
  const sources = [...card.sources].sort((a, b) => a.number - b.number);
  const dated = sources.filter(
    (s) => s.dated && dayOf(s.source.publishedAt) != null,
  );
  const undated = sources.filter((s) => !dated.includes(s));
  const scale = datelineSlotScale(dated.length, undated.length, W);

  const slots: DatelineSlot[] = dated.map((source, index) => ({
    number: source.number,
    sourceId: source.source.id,
    name: source.source.name,
    date: (source.source.publishedAt ?? "").slice(0, 10),
    x: scale.datedX(index),
    stack: stackOf(source),
    rulerX: null,
  }));
  const undatedSlots: DatelineSlot[] = undated.map((source, index) => ({
    number: source.number,
    sourceId: source.source.id,
    name: source.source.name,
    date: null,
    x: scale.undatedX(index),
    stack: stackOf(source),
    rulerX: null,
  }));

  // Stacks share one column count, so their heights compare like counts.
  const narrowest = Math.min(
    ...[
      slots.length ? scale.pitch : Infinity,
      undated.length ? scale.undatedPitch : Infinity,
    ],
  );
  const stackColumns = clamp(
    Math.floor(
      (narrowest - 6 + (DATELINE.markPitch - DATELINE.markSize)) /
        DATELINE.markPitch,
    ),
    1,
    DATELINE.maxStackColumns,
  );
  const tallest = Math.max(0, ...sources.map((s) => s.cells));
  const stackRows = Math.max(1, Math.ceil(tallest / stackColumns));
  const stackTop = DATELINE.headTop + DATELINE.headHeight + 4;
  const stackHeight =
    stackRows * DATELINE.markPitch - (DATELINE.markPitch - DATELINE.markSize);
  const rulerY =
    stackTop + stackHeight + DATELINE.stackGap + DATELINE.leaderHeight;

  // ---- The ruler: true dates across the dated slots' span. ----
  const releaseDay =
    card.release.state !== "not-established"
      ? dayOf(card.release.releasedAt)
      : null;
  let ruler: DatelineLayout["ruler"] = null;
  let release: DatelineLayout["release"] = null;
  let labels: DatelineLabel[] = [];
  if (slots.length) {
    const days = slots.map((slot) => dayOf(slot.date)!);
    const domain = [...days, ...(releaseDay != null ? [releaseDay] : [])];
    const first = Math.min(...domain);
    const last = Math.max(...domain);
    // First and last slots meet the ruler straight down; a lone slot gets a
    // short ruler of its own so a release date on another day has room.
    const reach = Math.min(scale.pitch * 0.4, 96);
    const left = slots.length > 1 ? slots[0].x : slots[0].x - reach;
    const right =
      slots.length > 1 ? slots[slots.length - 1].x : slots[0].x + reach;
    const at = (day: number) =>
      last === first
        ? (left + right) / 2
        : left + ((day - first) / (last - first)) * (right - left);
    const ticks: DatelineTick[] = [];
    slots.forEach((slot, index) => {
      const day = days[index];
      slot.rulerX = at(day);
      const tick = ticks.find((t) => t.day === day);
      if (tick) tick.numbers.push(slot.number);
      else
        ticks.push({
          x: at(day),
          day,
          date: slot.date!,
          numbers: [slot.number],
        });
    });
    ruler = {
      left: Math.min(left, right),
      right: Math.max(left, right),
      ticks,
    };
    if (releaseDay != null && card.release.releasedAt)
      release = {
        state: card.release.state as "verified" | "recorded-unverified",
        date: card.release.releasedAt.slice(0, 10),
        x: at(releaseDay),
      };
    labels = placeLabels(
      ticks,
      compact,
      scale.datedWidth,
      W,
      undated.length > 0,
    );
  }

  const bin = undated.length
    ? {
        left: scale.binLeft,
        width: scale.binWidth,
        label: scale.binLabel,
        labelWidth: scale.binLabelWidth,
        labelLeft: clamp(
          scale.binLeft + scale.binWidth / 2 - scale.binLabelWidth / 2,
          scale.binLeft,
          Math.max(scale.binLeft, W - scale.binLabelWidth),
        ),
      }
    : null;

  const rows = labels.some((label) => label.row === 1) ? 2 : 1;
  const height =
    rulerY +
    DATELINE.labelTop +
    (rows - 1) * DATELINE.labelRowHeight +
    DATELINE.labelHeight +
    2;

  return {
    width: W,
    compact,
    slots,
    datedWidth: scale.datedWidth,
    pitch: scale.pitch,
    undatedSlots,
    undatedPitch: scale.undatedPitch,
    bin,
    breakX:
      slots.length && undated.length
        ? scale.datedWidth + scale.breakWidth / 2
        : null,
    ruler,
    labels,
    release,
    stackColumns,
    stackRows,
    stackTop,
    stackHeight,
    rulerY,
    height,
    dateList: compact
      ? (ruler?.ticks ?? []).map((tick) => ({
          numbers: tick.numbers,
          text: formatDay(tick.date),
        }))
      : [],
  };
}

/**
 * Name the ruler's ticks without overprinting. Ticks closer than
 * `mergeDistance` share one label ("2–3 Sep 2026"). A label that would
 * touch its neighbour drops to a second row on its own leader, unless that
 * leader would cross the neighbour's text; then the two merge too. Every
 * label stays inside [0, limit] (the dated region, or the whole width when
 * there is no Undated bin to its right).
 */
function placeLabels(
  ticks: DatelineTick[],
  compact: boolean,
  datedWidth: number,
  width: number,
  hasBin: boolean,
): DatelineLabel[] {
  const limit = hasBin ? datedWidth : width;
  let clusters: Cluster[] = ticks.map((tick) => ({ ticks: [tick] }));

  const box = (cluster: Cluster): Omit<DatelineLabel, "row"> => {
    const firstDay = cluster.ticks[0].day;
    const lastDay = cluster.ticks[cluster.ticks.length - 1].day;
    const numbers = cluster.ticks.flatMap((tick) => tick.numbers);
    const text = compact
      ? numberLabel(numbers)
      : dayRangeLabel(firstDay, lastDay);
    const w = labelWidth(text);
    const tickLeft = cluster.ticks[0].x;
    const tickRight = cluster.ticks[cluster.ticks.length - 1].x;
    const anchor = (tickLeft + tickRight) / 2;
    const left = clamp(anchor - w / 2, 0, Math.max(0, limit - w));
    return {
      text,
      numbers,
      firstDay,
      lastDay,
      tickLeft,
      tickRight,
      anchor,
      left,
      width: w,
    };
  };

  // 1. Merge by distance: a label is centred on its ticks, so a tick whose
  // label would centre closer than `mergeDistance` to the label on its left
  // joins that label.
  const centre = (cluster: Cluster) =>
    (cluster.ticks[0].x + cluster.ticks[cluster.ticks.length - 1].x) / 2;
  for (let i = 0; i < clusters.length - 1; ) {
    const a = clusters[i];
    const b = clusters[i + 1];
    if (b.ticks[0].x - centre(a) < DATELINE.mergeDistance) {
      clusters.splice(i, 2, { ticks: [...a.ticks, ...b.ticks] });
      i = Math.max(0, i - 1);
    } else i++;
  }

  // 2. Place on two rows; merge whatever still collides, then retry.
  for (;;) {
    const placed: DatelineLabel[] = [];
    let collision = -1;
    for (let i = 0; i < clusters.length; i++) {
      const label = box(clusters[i]);
      const rowEnd = (row: 0 | 1) => {
        const last = [...placed].reverse().find((p) => p.row === row);
        return last ? last.left + last.width + DATELINE.labelGap : -Infinity;
      };
      if (label.left >= rowEnd(0)) {
        placed.push({ ...label, row: 0 });
        continue;
      }
      // A second-row label hangs on a leader dropped from its ticks; the
      // leader must pass clear of every first-row label.
      const leaderClear = placed
        .filter((p) => p.row === 0)
        .every(
          (p) =>
            label.anchor < p.left - 3 || label.anchor > p.left + p.width + 3,
        );
      const anchoredInside =
        label.anchor >= label.left + 4 &&
        label.anchor <= label.left + label.width - 4;
      if (label.left >= rowEnd(1) && leaderClear && anchoredInside) {
        placed.push({ ...label, row: 1 });
        continue;
      }
      collision = i;
      break;
    }
    if (collision < 0) return placed;
    // Merge the colliding cluster into its left neighbour.
    const i = collision;
    clusters.splice(i - 1, 2, {
      ticks: [...clusters[i - 1].ticks, ...clusters[i].ticks],
    });
    clusters = [...clusters];
  }
}

/* ------------------------------- family --------------------------------- */

export type FamilyStroke = "solid" | "dashed" | "dotted" | "double";

/** How each relation is drawn (and named in the legend). */
export const RELATION_STROKE: Record<LineageRelation, FamilyStroke> = {
  "harness-configuration-of": "solid",
  "variant-of": "solid",
  "reduced-safeguards-configuration-of": "solid",
  "base-checkpoint-of": "dashed",
  "dated-snapshot-of": "dashed",
  "preview-of": "dashed",
  "successor-version-of": "dashed",
  "pricing-reference": "dotted",
  "api-lifecycle-alias": "double",
};

/*
 * Which end of an edge sits to the left. Earlier identities (a base
 * checkpoint, a preview, a dated snapshot, a retired alias, a predecessor)
 * sit left of the identity they lead to; configurations and variants sit to
 * its right. A pricing reference only says whose rates a SKU points to, so it
 * never sets a side: such a node goes below its partner.
 */
const FROM_LEFT: LineageRelation[] = [
  "base-checkpoint-of",
  "preview-of",
  "dated-snapshot-of",
  "api-lifecycle-alias",
];
const FROM_RIGHT: LineageRelation[] = [
  "harness-configuration-of",
  "variant-of",
  "reduced-safeguards-configuration-of",
  "successor-version-of",
];
const PRIORITY: Record<LineageRelation, number> = {
  "harness-configuration-of": 0,
  "base-checkpoint-of": 0,
  "dated-snapshot-of": 0,
  "preview-of": 0,
  "variant-of": 0,
  "reduced-safeguards-configuration-of": 0,
  "successor-version-of": 0,
  "api-lifecycle-alias": 1,
  "pricing-reference": 2,
};

export interface FamilyPlacedNode extends FamilyNode {
  column: number;
  depth: number;
  parentId: string | null;
  /** Placed under its partner by a pricing reference alone. */
  below: boolean;
}

export interface FamilyGroup {
  /** Nodes sharing the same outgoing relations, printed once. */
  ids: string[];
  relations: FamilyEdge[];
}

/**
 * A gap held open between two nodes of a column for edges that cross the
 * column without touching it, so an edge never runs behind a node it has
 * no relation to (the dummy nodes of a layered drawing).
 */
export interface FamilyPass {
  /** Before the node at this index of the column; its length: after all. */
  index: number;
  /** The routes (indices into `routes`) running through the gap. */
  routes: number[];
}

export interface FamilyColumn {
  index: number;
  nodes: FamilyPlacedNode[];
  /** Runs of ≥2 adjacent nodes whose outgoing relations are identical. */
  groups: FamilyGroup[];
  /** Gaps for edges that skip this column, top to bottom. */
  passes: FamilyPass[];
}

export interface FamilyRoute {
  edge: FamilyEdge;
  fromColumn: number;
  toColumn: number;
  kind: "across" | "within";
  stroke: FamilyStroke;
  /** Parallel edges between one pair are offset by this index. */
  lane: number;
  /** The columns it crosses between its ends, from `from` to `to`: it runs
   * through a pass in each, never behind a node. */
  via: { column: number; pass: number }[];
}

export interface FamilyTreeItem {
  node: FamilyPlacedNode;
  /** The relations printed with this node, each exactly once in the tree. */
  edges: FamilyEdge[];
  children: FamilyTreeItem[];
}

export interface FamilyLayout {
  currentId: string;
  columns: FamilyColumn[];
  currentColumn: number;
  /** The right-hand column, whenever the diagram has more than one: it
   * takes the rail lane at wide widths, with edges crossing the frame to
   * it (B7). */
  railColumn: number | null;
  routes: FamilyRoute[];
  /** Outgoing relations per node id: printed in that node's box. */
  outgoing: Record<string, FamilyEdge[]>;
  tree: FamilyTreeItem;
  isolated: boolean;
}

// Two nodes share a printed relation set only when every word matches: the
// same relation can carry different labels ("API alias now routes to" and
// "reroute announced to (still served)" are both lifecycle aliases).
const signature = (edges: FamilyEdge[]) =>
  edges
    .map((e) => `${e.relation}|${e.basis}|${e.basisLabel}|${e.label}|${e.to}`)
    .sort()
    .join(";");

/**
 * Place a family around its current node. Deterministic: the same nodes and
 * edges give the same columns, order and routes, whatever order they come in.
 */
export function familyLayout(
  nodes: FamilyNode[],
  edges: FamilyEdge[],
): FamilyLayout {
  const byName = (
    a: { name: string; id: string },
    b: { name: string; id: string },
  ) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  const sortedNodes = [...nodes].sort(byName);
  const sortedEdges = [...edges].sort(
    (a, b) =>
      PRIORITY[a.relation] - PRIORITY[b.relation] ||
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to) ||
      a.relation.localeCompare(b.relation),
  );
  const nodeById = new Map(sortedNodes.map((n) => [n.id, n]));
  const current = sortedNodes.find((n) => n.current) ?? sortedNodes[0];
  const known = sortedEdges.filter(
    (e) => nodeById.has(e.from) && nodeById.has(e.to),
  );

  // Breadth-first from the current node; the strongest relation decides a
  // node's side, and a node keeps the first place it gets.
  const placed = new Map<string, FamilyPlacedNode>();
  placed.set(current.id, {
    ...current,
    column: 0,
    depth: 0,
    parentId: null,
    below: false,
  });
  const queue = [current.id];
  while (queue.length) {
    const id = queue.shift()!;
    const here = placed.get(id)!;
    const incident = known
      .filter((e) => e.from === id || e.to === id)
      .sort(
        (a, b) =>
          PRIORITY[a.relation] - PRIORITY[b.relation] ||
          byName(
            nodeById.get(a.from === id ? a.to : a.from)!,
            nodeById.get(b.from === id ? b.to : b.from)!,
          ) ||
          a.relation.localeCompare(b.relation),
      );
    for (const edge of incident) {
      const otherId = edge.from === id ? edge.to : edge.from;
      if (placed.has(otherId)) continue;
      const otherIsFrom = edge.from === otherId;
      let step = 0;
      if (FROM_LEFT.includes(edge.relation)) step = otherIsFrom ? -1 : 1;
      else if (FROM_RIGHT.includes(edge.relation)) step = otherIsFrom ? 1 : -1;
      placed.set(otherId, {
        ...nodeById.get(otherId)!,
        column: here.column + step,
        depth: here.depth + 1,
        parentId: id,
        below: step === 0,
      });
      queue.push(otherId);
    }
  }

  const outgoing: Record<string, FamilyEdge[]> = {};
  for (const node of sortedNodes) outgoing[node.id] = [];
  for (const edge of known) outgoing[edge.from].push(edge);

  // Columns, left to right; inside one, nodes follow their parents' order,
  // then identical relation sets, then name. The current node leads its own.
  const columnIds = [
    ...new Set([...placed.values()].map((n) => n.column)),
  ].sort((a, b) => a - b);
  const order = new Map<string, number>();
  const columns: FamilyColumn[] = [];
  const byDistance = [...columnIds].sort(
    (a, b) => Math.abs(a) - Math.abs(b) || a - b,
  );
  const members = new Map<number, FamilyPlacedNode[]>();
  for (const col of byDistance) {
    const list = [...placed.values()]
      .filter((n) => n.column === col)
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          Number(a.below) - Number(b.below) ||
          (order.get(a.parentId ?? "") ?? -1) -
            (order.get(b.parentId ?? "") ?? -1) ||
          signature(outgoing[a.id]).localeCompare(signature(outgoing[b.id])) ||
          byName(a, b),
      );
    list.forEach((n, i) => order.set(n.id, i));
    members.set(col, list);
  }
  columnIds.forEach((col, index) => {
    const list = members.get(col)!;
    for (const n of list) n.column = index;
    const groups: FamilyGroup[] = [];
    for (let i = 0; i < list.length; ) {
      const sig = signature(outgoing[list[i].id]);
      let j = i + 1;
      while (
        sig &&
        !list[i].current &&
        j < list.length &&
        !list[j].current &&
        signature(outgoing[list[j].id]) === sig
      )
        j++;
      if (sig && j - i >= 2)
        groups.push({
          ids: list.slice(i, j).map((n) => n.id),
          relations: outgoing[list[i].id],
        });
      i = j;
    }
    columns.push({ index, nodes: list, groups, passes: [] });
  });
  const currentColumn = placed.get(current.id)!.column;
  const lastColumn = columns.length - 1;
  // The right-hand column takes the rail lane whenever there is a frame
  // left for it to leave: configurations and variants right of this card,
  // this card among its sibling configurations, or this card beside what
  // it was made from.
  const railColumn = lastColumn > 0 ? lastColumn : null;

  // Routes: one per edge; parallel edges between one pair get lanes.
  const pairCount = new Map<string, number>();
  const routes: FamilyRoute[] = known.map((edge) => {
    const pair = [edge.from, edge.to].sort().join("|");
    const lane = pairCount.get(pair) ?? 0;
    pairCount.set(pair, lane + 1);
    const fromColumn = placed.get(edge.from)!.column;
    const toColumn = placed.get(edge.to)!.column;
    return {
      edge,
      fromColumn,
      toColumn,
      kind: fromColumn === toColumn ? "within" : "across",
      stroke: RELATION_STROKE[edge.relation],
      lane,
      via: [],
    };
  });

  // An edge that skips a column runs through a gap held open in it, never
  // behind a node it has no relation to: drawn straight through, it would
  // seem to join them. The gap goes where the line between its ends would
  // cross the column. Columns are centred, so a node sits about its index
  // less half its column's length (in nodes) from the middle, and gap k
  // sits at k less half the length. A gap never splits a printed group.
  const offset = (id: string) => {
    const list = columns[placed.get(id)!.column].nodes;
    return list.findIndex((n) => n.id === id) - (list.length - 1) / 2;
  };
  const gapsAt = new Map<number, Map<number, number[]>>();
  const crossings: { route: number; column: number; gap: number }[] = [];
  routes.forEach((route, r) => {
    const span = route.toColumn - route.fromColumn;
    if (Math.abs(span) < 2) return;
    const from = offset(route.edge.from);
    const to = offset(route.edge.to);
    const step = Math.sign(span);
    for (let c = route.fromColumn + step; c !== route.toColumn; c += step) {
      const want = from + ((to - from) * (c - route.fromColumn)) / span;
      const { nodes: list, groups } = columns[c];
      const splits = (k: number) =>
        groups.some((g) => {
          const start = list.findIndex((n) => n.id === g.ids[0]);
          return k > start && k < start + g.ids.length;
        });
      let gap = 0;
      let cost = Infinity;
      for (let k = 0; k <= list.length; k++) {
        const here = Math.abs(k - list.length / 2 - want);
        if (splits(k) || here >= cost - 1e-9) continue;
        gap = k;
        cost = here;
      }
      const column = gapsAt.get(c) ?? new Map<number, number[]>();
      column.set(gap, [...(column.get(gap) ?? []), r]);
      gapsAt.set(c, column);
      crossings.push({ route: r, column: c, gap });
    }
  });
  for (const [c, gaps] of gapsAt)
    columns[c].passes = [...gaps.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, list]) => ({ index, routes: list }));
  for (const { route, column, gap } of crossings)
    routes[route].via.push({
      column,
      pass: columns[column].passes.findIndex((p) => p.index === gap),
    });

  // The indented list: the breadth-first tree, each edge printed once, with
  // the endpoint farther from the current node (the `from` end on a tie).
  const owner = (edge: FamilyEdge) => {
    const a = placed.get(edge.from)!;
    const b = placed.get(edge.to)!;
    return a.depth >= b.depth ? a.id : b.id;
  };
  const build = (node: FamilyPlacedNode): FamilyTreeItem => ({
    node,
    edges: known.filter((e) => owner(e) === node.id),
    children: [...placed.values()]
      .filter((n) => n.parentId === node.id)
      .sort(
        (a, b) =>
          a.column - b.column ||
          (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      )
      .map(build),
  });

  return {
    currentId: current.id,
    columns,
    currentColumn,
    railColumn,
    routes,
    outgoing,
    tree: build(placed.get(current.id)!),
    isolated: known.length === 0,
  };
}
