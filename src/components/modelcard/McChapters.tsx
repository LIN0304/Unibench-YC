import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import { ChartNoAxesColumn, Table2 } from "lucide-react";
import type {
  CardChapter,
  CardResult,
  CardSource,
  Joint,
  ModelCard,
  RankEntry,
  ReviewRef,
  ScaleSpec,
} from "../../lib/modelCard.types";
import { jointBetween } from "../../lib/cohort";
import { cardDate } from "../../lib/modelCard";
import {
  cohortPeers,
  getModelCard,
  identityName,
  identitySummaries,
} from "../../lib/modelCardData";
import { providerColor } from "../../lib/modelScores";
import { useReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { findCapability } from "../../data/ontology";
import { CohortChart } from "../evidence/CohortChart";
import { DimensionHead } from "../evidence/DimensionHead";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { RankMark } from "../evidence/RankMark";
import { ScaleTrack } from "../evidence/ScaleTrack";
import { UnitGlyph, unitWords } from "../evidence/UnitGlyph";
import { ToDetails } from "./McHeadline";
import { ModelCardLink } from "./ModelCardLink";
import "./mc-results.css";

/*
 * Results by capability (docs/MODEL_CARDS.md, "Results by capability").
 * One full-bleed band per capability, in the ontology's fixed order. Inside
 * a band, rows are grouped by report (newest dated first, undated last) and
 * keep the report's own order; nothing here is ever ordered by value. Each
 * row is one report's number for one evaluation, drawn on that exact
 * cohort's scale, with the rest of the cohort as ghosts. Scales are printed
 * outside the frames as dimension lines; the spine between rows joins only
 * where the data layer says the scale and the report both match.
 */

/** Rows shown per chapter before "Show all". */
const PAGE = 8;
/** No promoted row retiring. */
const NONE: ReadonlySet<string> = new Set();
/** Below this card width a row takes two lines and bands start collapsed. */
const PHONE = 700;
/** The stuck scale plate's least height: the chapter name beside a scale
    head whose words fit one line. */
const PLATE_MIN = 58;
/** Its padding and rule: 14px above the content, 6px and a 1px rule below. */
const PLATE_PAD = 21;
/** The plate's scale head ends this far above the plate's bottom edge. */
const PLATE_FOOT = 7;
/** How near the next row's scale head may come to the plate's edge before
    the plate stops printing the scale above it. */
const PLATE_CLEAR = 24;

export const mcBandId = (key: string) => `mc-band-${key}`;
export const mcKickerId = (key: string) => `mc-kicker-${key}`;
/** Element ids from observation ids, which may hold any character. */
const domId = (prefix: string, id: string) =>
  `${prefix}-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/** The row control for an observation, for moving focus to it. */
const rowSelector = (id: string) =>
  `button.mc-row[data-observation-id="${CSS.escape(id)}"]`;

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** "2026-09-10" → "10 September 2026", for spoken names. */
function longDate(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match
    ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`
    : iso;
}
/** "9 Jul": the source stub's date; the year is on the report head. */
const stubDate = (iso: string) => cardDate(iso).replace(/\s\d{4}$/, "");

const VERDICT: Record<ReviewRef["verdict"], string> = {
  verified: "verified",
  flawed: "flawed",
  "not-enough-information": "not enough information",
};

/**
 * Most imports record the report id as the "protocol", and the DeepSeek
 * card also repeats the mode already in the evaluation name. Print a
 * protocol only when it adds something the name does not already say.
 */
function protocolNote(r: CardResult): string | null {
  const raw = r.evaluation.protocol?.trim();
  if (!raw) return null;
  const rest = raw
    .replace(
      new RegExp(`^${r.sourceId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      "",
    )
    .replace(/^\s*\/\s*/, "")
    .trim();
  if (!rest) return null;
  return r.evaluation.name.toLowerCase().includes(rest.toLowerCase())
    ? null
    : rest;
}
const evaluationName = (r: CardResult) => {
  const protocol = protocolNote(r);
  return protocol ? `${r.evaluation.name} (${protocol})` : r.evaluation.name;
};

const sourceDate = (source: CardSource | undefined) =>
  source?.dated && source.source.publishedAt ? source.source.publishedAt : null;

/** "90.6 score, higher is better"; a value that prints its unit keeps it. */
function valueWords(r: CardResult) {
  const { unit, direction } = r.evaluation;
  const words = unitWords(unit, direction);
  return r.displayValue.toLowerCase().includes(unit.toLowerCase())
    ? `${r.displayValue}, ${words}`
    : `${r.displayValue} ${words}`;
}

/**
 * The row's accessible name: evaluation, the verbatim value (or what is
 * missing), unit and direction in words, rank, report number and name, and
 * the date or "Undated". A missing value says it is not zero.
 */
function rowName(r: CardResult, source: CardSource | undefined) {
  const report = `report ${r.sourceNumber}, ${source?.source.name ?? r.sourceId}`;
  const date = sourceDate(source);
  const when = date ? `published ${longDate(date)}` : "Undated";
  const by =
    source?.ownProvider && source.publisher
      ? `, report by ${source.publisher}`
      : "";
  if (r.state !== "numeric")
    return `${evaluationName(r)}: ${r.stateLabel} in ${report}, ${when}${by}. Measured in ${unitWords(
      r.evaluation.unit,
      r.evaluation.direction,
    )}. No rank. Not zero.`;
  const rank = r.rank;
  const place = !rank
    ? `in ${report}`
    : !rank.rankable
      ? `${rank.label}: ${report}`
      : `${rank.label}${rank.tied ? " (tied)" : ""} in ${report}`;
  return `${evaluationName(r)}: ${valueWords(r)}, ${place}, ${when}${by}.`;
}

/** Conditions, reported labels and scope notes: the row's description. */
function rowDescription(
  r: CardResult,
  scale: ScaleSpec | null,
  modelName: string,
) {
  return [
    scale?.kind === "range"
      ? `Drawn on this report's range, not from zero.`
      : "",
    r.conditions ? `Conditions: ${r.conditions}` : "",
    r.reportedModelLabel ? `Reported as ${r.reportedModelLabel}.` : "",
    r.rank?.conditionsNote ? `${r.rank.conditionsNote}.` : "",
    ...r.review.applicable.map(
      (review) =>
        `Scope note: ${review.benchmarkName}${
          review.benchmarkVersion ? ` ${review.benchmarkVersion}` : ""
        } reviewed ${longDate(review.reviewedAt)}, ${VERDICT[review.verdict]}. This verdict describes the benchmark's scope, not ${modelName}'s result.`,
    ),
    r.alsoReportedIn.length
      ? `Also reported in ${alsoIn(r)
          .map((n) => `report ${n}`)
          .join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The other reports that print this evaluation for this model. */
const alsoIn = (r: CardResult) =>
  [...new Set(r.alsoReportedIn.map((a) => a.sourceNumber))].sort(
    (a, b) => a - b,
  );

const nameOf = (modelId: string) => identityName(modelId) ?? modelId;
const providerOf = (modelId: string) =>
  identitySummaries.get(modelId)?.provider ?? "";

/**
 * What a row draws: its own cohort scale and the other cohort values as
 * ghosts. A missing value has no scale of its own (the data layer gives it
 * "none"), but its peers still printed numbers, so they stay as ghosts on
 * the scale they share. Singletons and cohorts with no number draw nothing.
 */
interface Track {
  scale: ScaleSpec;
  ghosts: number[];
}
function trackFor(r: CardResult): Track | null {
  if (r.state === "numeric") {
    if (r.scale.kind === "none" || !r.rank) return null;
    return {
      scale: r.scale,
      ghosts: r.rank.cohort
        .filter((c) => c.observationId !== r.observationId)
        .map((c) => c.value),
    };
  }
  const peers = cohortPeers(r.sourceId, r.evaluation.id);
  if (!peers || peers.scale.kind === "none") return null;
  const ghosts = peers.cells
    .filter((c) => c.observationId !== r.observationId && c.value !== null)
    .map((c) => c.value as number);
  return ghosts.length ? { scale: peers.scale, ghosts } : null;
}

/**
 * The cohort a promoted row grows into. A numeric row has its own rank; a
 * missing one borrows the rank entry of a peer that printed a number, which
 * lists the same exact cohort (and this model among its peers without a
 * number). No rank is computed here.
 */
function cohortFor(
  r: CardResult,
): { rank: RankEntry; scale: ScaleSpec } | null {
  if (r.rank) return { rank: r.rank, scale: r.scale };
  const peers = cohortPeers(r.sourceId, r.evaluation.id);
  const peer = peers?.cells.find((c) => c.value !== null);
  if (!peers || !peer) return null;
  const card = getModelCard(peer.modelId).card;
  for (const chapter of card?.chapters ?? [])
    for (const result of chapter.results)
      if (result.observationId === peer.observationId && result.rank)
        return { rank: result.rank, scale: peers.scale };
  return null;
}

/* ------------------------------ the plan ------------------------------ */

interface RowPlan {
  r: CardResult;
  /** Position in the card's own row order (joinTop's reference). */
  flat: number;
  track: Track | null;
  /** The joint with the row rendered above it (the spine's top). */
  joint: Joint;
  /** A dimension line is printed above this row. */
  head: boolean;
  /** This row starts a new report group. */
  groupStart: boolean;
}

interface Chapter {
  key: string;
  label: string;
  short: string;
  color: string;
  chapter: CardChapter | null;
  results: CardResult[];
}

interface BandPlan extends Omit<Chapter, "results"> {
  /** Every cell of the chapter. */
  all: CardResult[];
  /** After the report filter. */
  rows: CardResult[];
  /** Rows the chart renders (after paging). */
  visible: RowPlan[];
  hidden: number;
  view: "chart" | "table";
  collapsed: boolean;
}

/**
 * The joint between a row and the row rendered above it. The data layer's
 * joinTop is measured against the row before this one in the card's own
 * order; when that is the row rendered above, it is used as is. When the
 * report filter, paging or a table between them put another row (or none)
 * there, the same rule from the data layer is asked again, so a line never
 * claims to continue from a row that is not drawn.
 */
const jointAt = (
  row: CardResult,
  flat: number,
  prev: { r: CardResult; flat: number } | null,
): Joint =>
  (prev && prev.flat === flat - 1) || (!prev && flat === 0)
    ? row.joinTop
    : jointBetween(
        prev ? { scaleKey: prev.r.scale.key, sourceId: prev.r.sourceId } : null,
        { scaleKey: row.scale.key, sourceId: row.sourceId },
      );

function reportGroups(rows: RowPlan[]) {
  const groups: { number: number; rows: RowPlan[] }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && !row.groupStart) last.rows.push(row);
    else groups.push({ number: row.r.sourceNumber, rows: [row] });
  }
  return groups;
}

/* ----------------------------- the plate ------------------------------ */

/** The top bar's foot, when the bar stays on screen while the page scrolls. */
function topbarFoot() {
  const topbar = document.querySelector<HTMLElement>(".topbar");
  if (!topbar) return 0;
  const { position } = getComputedStyle(topbar);
  return position === "sticky" || position === "fixed"
    ? Math.max(0, topbar.getBoundingClientRect().bottom)
    : 0;
}

/**
 * How far the scroll reveal still holds an element below where it will
 * settle. A band waiting to rise sits 18px low and its kicker waiting to
 * wipe up 14px more; both shifts are gone once they have played. Only the
 * reveal's own translations count, so a lasting transform is never undone.
 */
function revealShift(el: Element) {
  let shift = 0;
  for (
    let node: Element | null = el;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { classList } = node;
    if (
      !classList.contains("reveal-pending") &&
      !classList.contains("reveal-in")
    )
      continue;
    const { transform } = getComputedStyle(node);
    if (transform && transform !== "none")
      shift += new DOMMatrixReadOnly(transform).m42;
  }
  return shift;
}

/** An element's box top where it will rest once its reveal has played. */
const settledTop = (el: Element) =>
  el.getBoundingClientRect().top - revealShift(el);

/**
 * Where the stuck plate stands from the page's geometry alone: hung from
 * the top bar's foot over the chart that runs beneath it. Its height is
 * the chart's tallest scale head (heads wrap their words at narrow plot
 * lanes), so a head it prints never rises out of it, and it stays the same
 * while that chart scrolls. `cover` is the lowest edge of what stays on
 * screen over the rows: the plate's, or the bar's when no plate shows.
 */
interface PlateSpot {
  top: number;
  cover: number;
  height: number;
  sheet: HTMLElement | null;
}
function plateSpot(root: HTMLElement, settled = false): PlateSpot {
  const top = Math.round(topbarFoot());
  const line = top + 8;
  for (const sheet of root.querySelectorAll<HTMLElement>("[data-mc-chart]")) {
    // Only the one-line layout has a plate.
    if (!sheet.querySelector(".mc-stuck")) break;
    // Settled: where the chart will stand once its band's reveal has
    // played, for placing something that has to stay clear of the plate.
    const lift = settled ? revealShift(sheet) : 0;
    const rect = sheet.getBoundingClientRect();
    const box = { top: rect.top - lift, bottom: rect.bottom - lift };
    if (box.top >= line || box.bottom <= line) continue;
    // Only the inline heads are measured: nothing on the plate itself, so
    // what the plate shows never changes its height.
    let content = 0;
    for (const el of sheet.querySelectorAll<HTMLElement>(
      ".mc-dimline .ev-head, .ev-cohort-head .ev-head",
    ))
      content = Math.max(content, el.getBoundingClientRect().height);
    const height = Math.max(PLATE_MIN, Math.ceil(content + PLATE_PAD));
    // Shown only while the chart runs under it with room to spare, so it
    // never hangs past the chart into the next band.
    if (box.bottom <= top + height + PLATE_CLEAR) break;
    return { top, cover: top + height, height, sheet };
  }
  return { top, cover: top, height: 0, sheet: null };
}

/**
 * What the plate says, and which inline heads lie over it. The plate
 * speaks for the first row showing below it and prints that row's scale
 * only once the row's own heads (its dimension line, and the cohort
 * chart's head when it is promoted) have reached the plate's head slot:
 * until then they are in view and the plate keeps quiet, so a scale is
 * never printed twice. An inline head crossing the plate's edge is lifted
 * over the plate, whole, until it reaches the slot, where the plate's copy
 * sits at exactly the same x and y and takes over; no tick label is ever
 * cut by the plate's edge. The plate also keeps quiet while the next scale
 * head comes within PLATE_CLEAR of it.
 */
interface Stuck {
  band: string;
  row: string;
  scale: boolean;
  /** The row's dimension line lies over the plate. */
  liftHead: boolean;
  /** The promoted chart's head lies over the plate. */
  liftPromo: boolean;
  height: number;
}
function plateState({ sheet, cover, height }: PlateSpot): Stuck | null {
  if (!sheet) return null;
  const slot = cover - PLATE_FOOT;
  // An inline head is still in view while its own scale ends below the
  // plate's slot.
  const pending = (print: Element | null | undefined) => {
    const head = print?.querySelector(".ev-head");
    return head ? head.getBoundingClientRect().bottom > slot + 0.5 : false;
  };
  const items = [
    ...sheet.querySelectorAll<HTMLElement>(".mc-dimline, [data-mc-row]"),
  ];
  const band = sheet.dataset.mcChart ?? "";
  for (const [i, item] of items.entries()) {
    if (!item.hasAttribute("data-mc-row")) continue;
    if (item.getBoundingClientRect().bottom <= cover) continue;
    const before = item.previousElementSibling;
    const liftHead = pending(
      before?.classList.contains("mc-dimline") ? before : null,
    );
    const liftPromo = pending(item.querySelector(".mc-promo"));
    const next = items
      .slice(i + 1)
      .find((el) => el.classList.contains("mc-dimline"));
    const approaching = next
      ? next.getBoundingClientRect().top < cover + PLATE_CLEAR
      : false;
    return {
      band,
      row: item.dataset.mcRow ?? "",
      scale: !liftHead && !liftPromo && !approaching,
      liftHead,
      liftPromo,
      height,
    };
  }
  return {
    band,
    row: "",
    scale: false,
    liftHead: false,
    liftPromo: false,
    height,
  };
}

const sameStuck = (a: Stuck | null, b: Stuck | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.band === b.band &&
    a.row === b.row &&
    a.scale === b.scale &&
    a.liftHead === b.liftHead &&
    a.liftPromo === b.liftPromo &&
    a.height === b.height);

/**
 * The plate's state lives outside the chapters' render: the scroll reads it
 * every frame, and a change re-renders only the one plate it concerns, never
 * the bands and rows around it.
 */
function plateStore() {
  let current: Stuck | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next: Stuck | null) {
      if (sameStuck(current, next)) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type PlateStore = ReturnType<typeof plateStore>;

/**
 * Lays the inline heads the plate state names over the plate (data-lift)
 * and lowers any other. Written straight onto the elements for the same
 * reason: a scroll frame never re-renders a row.
 */
function liftHeads(root: HTMLElement, stuck: Stuck | null) {
  const want = new Set<Element>();
  const item =
    stuck?.row && (stuck.liftHead || stuck.liftPromo)
      ? root.querySelector(
          `[data-mc-chart="${CSS.escape(stuck.band)}"] [data-mc-row="${CSS.escape(stuck.row)}"]`,
        )
      : null;
  if (item && stuck) {
    const before = item.previousElementSibling;
    if (stuck.liftHead && before?.classList.contains("mc-dimline"))
      want.add(before);
    const promo = item.querySelector(".mc-promo");
    if (stuck.liftPromo && promo) want.add(promo);
  }
  for (const el of root.querySelectorAll("[data-lift]"))
    if (!want.has(el)) el.removeAttribute("data-lift");
  for (const el of want)
    if (!el.hasAttribute("data-lift")) el.setAttribute("data-lift", "");
}

/* ------------------------------ component ----------------------------- */

export function McChapters(p: {
  card: ModelCard;
  selectedId: string | null;
  reportFilter: number | null;
  onClearReportFilter: () => void;
  onSelect: (observationId: string, el: HTMLElement) => void;
}) {
  const { card, selectedId, reportFilter, onClearReportFilter, onSelect } = p;
  const rootRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const sources = useMemo(
    () => new Map(card.sources.map((s) => [s.number, s])),
    [card],
  );
  const ink = providerColor(card.identity.provider);
  const specimen = card.density === "specimen";

  // Specimen cards show every number as a promoted chart under "At a
  // glance"; what is left for this section is the cells without a number.
  // Cards without results have no section at all.
  const chapters = useMemo<Chapter[]>(() => {
    if (card.density === "specimen") {
      const order = new Map(
        card.chapters
          .flatMap((c) => c.results)
          .map((r, i) => [r.observationId, i]),
      );
      const results = card.chapters
        .flatMap((c) => c.results)
        .filter((r) => r.state !== "numeric");
      if (!results.length) return [];
      // One band across capabilities: group by report as the chapters do
      // (dated reports newest first, undated last; the card numbers dated
      // reports by date) and keep each report's own order inside.
      const reportRank = (n: number) => (sources.get(n)?.dated ? -n : 1000 + n);
      results.sort(
        (a, b) =>
          reportRank(a.sourceNumber) - reportRank(b.sourceNumber) ||
          order.get(a.observationId)! - order.get(b.observationId)!,
      );
      return [
        {
          key: "other",
          label: "Without a number",
          short: "without a number",
          color: "var(--muted)",
          chapter: null,
          results,
        },
      ];
    }
    if (card.density !== "instrument" && card.density !== "compact") return [];
    return card.chapters.map((c) => ({
      key: c.domain.id,
      label: c.domain.label,
      short: c.domain.shortLabel,
      color: c.domain.color,
      chapter: c,
      results: c.results,
    }));
  }, [card, sources]);

  const flatIndex = useMemo(
    () =>
      new Map(
        card.chapters
          .flatMap((c) => c.results)
          .map((r, i) => [r.observationId, i]),
      ),
    [card],
  );
  const tracks = useMemo(() => {
    const map = new Map<string, Track | null>();
    for (const c of chapters)
      for (const r of c.results) map.set(r.observationId, trackFor(r));
    return map;
  }, [chapters]);

  /* ---- per-band view state ---- */
  // Bands that have arrived once. A band a report filter removes mounts
  // again when the filter clears, and its bars must not grow a second time.
  const [arrivals] = useState<Set<string>>(() => new Set());
  const [tables, setTables] = useState<Set<string>>(() => new Set());
  const [showAll, setShowAll] = useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [phone, setPhone] = useState(false);

  // Paging never hides the selected result, and the rows a selection
  // showed stay shown after it clears: Escape and Close return focus to the
  // row that opened the inspector, so that row must still be there. Held as
  // observation ids, so a report filter keeps a row shown only where it is
  // still in the list. Hiding a band forgets its rows; each card starts
  // with none (the app mounts a new card per model).
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(NONE);
  if (selectedId && !revealed.has(selectedId))
    setRevealed(new Set(revealed).add(selectedId));

  // Rows switch to two lines below PHONE (the card's container width, the
  // same measure the card's own layout uses); the stuck scale plate only
  // exists in the one-line layout.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const frame = root.closest<HTMLElement>(".mc") ?? root;
    const measure = () => {
      const width = frame.getBoundingClientRect().width;
      if (width) setPhone(width < PHONE);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // On a phone the Sol card would be tens of thousands of pixels tall, so
  // every band but the first starts as a disclosure. Decided once, when the
  // card arrives; the band holding a deep-linked result stays open.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const width = (root.closest(".mc") ?? root).getBoundingClientRect().width;
    if (!width || width >= PHONE) return;
    const open = chapters.find((c) =>
      c.results.some((r) => r.observationId === selectedId),
    )?.key;
    setCollapsed(
      new Set(
        chapters
          .slice(1)
          .map((c) => c.key)
          .filter((key) => key !== open),
      ),
    );
    // Only when the card changes: a band the reader opened stays open.
  }, [card.identity.id]);

  // A result selected elsewhere (a headline figure, a scope note, the
  // inspector) opens its band if it was collapsed.
  useEffect(() => {
    if (!selectedId) return;
    const key = chapters.find((c) =>
      c.results.some((r) => r.observationId === selectedId),
    )?.key;
    if (!key) return;
    setCollapsed((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  }, [selectedId, chapters]);

  /* ---- the plan: what every band renders ---- */
  const plans = useMemo<BandPlan[]>(() => {
    const out: BandPlan[] = [];
    // The last row rendered above, when nothing but band ground separates
    // it from the next band's first row.
    let carry: { r: CardResult; flat: number } | null = null;
    for (const c of chapters) {
      const rows =
        reportFilter === null
          ? c.results
          : c.results.filter((r) => r.sourceNumber === reportFilter);
      const view = tables.has(c.key) ? "table" : "chart";
      const isCollapsed = collapsed.has(c.key);
      // Paging never hides the selected result, nor a row an earlier
      // selection showed (see revealed).
      const selectedAt = rows.findIndex((r) => r.observationId === selectedId);
      let revealedAt = -1;
      if (revealed.size)
        for (const [i, r] of rows.entries())
          if (revealed.has(r.observationId)) revealedAt = i;
      const limit = showAll.has(c.key)
        ? rows.length
        : Math.max(PAGE, selectedAt + 1, revealedAt + 1);
      const shown = rows.slice(0, limit);
      const drawn = view === "chart" && !isCollapsed;
      const visible: RowPlan[] = [];
      let prev: { r: CardResult; flat: number } | null = drawn ? carry : null;
      for (const [i, r] of shown.entries()) {
        const flat = flatIndex.get(r.observationId) ?? -1;
        const joint = jointAt(r, flat, prev);
        const track = tracks.get(r.observationId) ?? null;
        visible.push({
          r,
          flat,
          track,
          joint,
          // A new scale prints its dimension line; so does a band's first
          // row, even when its scale continues from the band above. No
          // spine is drawn through the band's lead: it would run through
          // the kicker, the tally and the report head (Law 2), so the head
          // restates the scale and the row's spine starts beneath it.
          head: Boolean(track) && (joint === "break" || i === 0),
          groupStart: i === 0 || shown[i - 1].sourceNumber !== r.sourceNumber,
        });
        prev = { r, flat };
      }
      const hidden = rows.length - shown.length;
      out.push({
        key: c.key,
        label: c.label,
        short: c.short,
        color: c.color,
        chapter: c.chapter,
        all: c.results,
        rows,
        visible,
        hidden,
        view,
        collapsed: isCollapsed,
      });
      // Carry across the seam only when the band ends on its own last row
      // and is drawn as a chart; a table, a collapsed band or a "Show all"
      // button in between breaks the line.
      if (rows.length)
        carry =
          drawn && hidden === 0 && visible.length
            ? {
                r: visible[visible.length - 1].r,
                flat: visible[visible.length - 1].flat,
              }
            : null;
    }
    return out;
  }, [
    chapters,
    reportFilter,
    tables,
    collapsed,
    showAll,
    selectedId,
    revealed,
    flatIndex,
    tracks,
  ]);

  /* ---- promotion: the previous row retires, then the next one grows ---- */
  // Decided while rendering, not in an effect after it: the row that was
  // selected must keep its promotion element through the change, so its
  // retirement turns back from the height it has reached instead of
  // starting over from a fresh element. Every row still retiring stays
  // until its own transition has run out (Promotion reports it), so a quick
  // A, B, C lets A finish; a row selected again while it retires stops
  // retiring and grows back from where it is. Reduced motion has none.
  const [promo, setPromo] = useState<{
    selected: string | null;
    leaving: ReadonlySet<string>;
  }>(() => ({ selected: selectedId, leaving: NONE }));
  let { leaving } = promo;
  if (promo.selected !== selectedId || (reduced && leaving.size > 0)) {
    const drawn = new Set(
      plans.flatMap((plan) =>
        plan.view === "chart" && !plan.collapsed
          ? plan.visible.map((row) => row.r.observationId)
          : [],
      ),
    );
    const next = new Set(
      reduced ? [] : [...leaving].filter((id) => drawn.has(id)),
    );
    const prev = promo.selected;
    if (selectedId) next.delete(selectedId);
    if (!reduced && prev && prev !== selectedId && drawn.has(prev))
      next.add(prev);
    leaving = next.size ? next : NONE;
    setPromo({ selected: selectedId, leaving });
  }
  const onRetired = useCallback(
    (id: string) =>
      setPromo((current) => {
        if (!current.leaving.has(id)) return current;
        const next = new Set(current.leaving);
        next.delete(id);
        return { ...current, leaving: next.size ? next : NONE };
      }),
    [],
  );

  /* ---- the stuck scale plate ---- */
  // One plate per chapter stays under the top bar while its rows scroll
  // beneath it, showing the scale of the row it is standing over. It is a
  // copy of that row's own dimension line, so it never states a scale the
  // rows beneath do not use; a row without a scale shows none. See
  // plateState for when it prints the scale and when a head lies over it.
  const [plate] = useState(plateStore);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (phone) {
      liftHeads(root, null);
      plate.set(null);
      return;
    }
    let frame = 0;
    const read = () => {
      const spot = plateSpot(root);
      root.style.setProperty("--mcr-stick-top", `${spot.top + 8}px`);
      const next = plateState(spot);
      liftHeads(root, next);
      return next;
    };
    const update = () => {
      frame = 0;
      const next = read();
      // Committed before this frame paints: a head lifted over the plate
      // and the plate's own copy of it change places in the same frame.
      // Only the plate that changed renders.
      flushSync(() => plate.set(next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    plate.set(read());
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    // A promotion growing, "Show all" or a font arriving moves the rows
    // without a scroll.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(schedule);
    observer?.observe(root);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [phone, plans, plate]);

  /* ---- keyboard focus is never hidden under the plate or the bar ---- */
  // The browser leaves a focused element where it is while any of it is on
  // screen, which can be entirely beneath the top bar and the plate. After
  // its own scroll, a focused control that starts under either is brought
  // down just clear of them, with its row's dimension line, so the ring,
  // the row and its scale can all be read (WCAG 2.4.11).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const reveal = (target: HTMLElement) => {
      if (document.activeElement !== target) return;
      if (!target.matches(":focus-visible")) return;
      const item = target.classList.contains("mc-row")
        ? target.closest(".mc-item")
        : null;
      const head = item?.previousElementSibling?.classList.contains(
        "mc-dimline",
      )
        ? item.previousElementSibling
        : null;
      // Bringing a row down can bring its own chart under the stick line,
      // and that chart's plate then covers what was just placed below the
      // bar; so the cover is measured again after each step (two at most
      // in practice). Everything is measured where it will rest once a
      // pending reveal has played, since the band rises by that much.
      for (let step = 0; step < 3; step++) {
        const { cover } = plateSpot(root, true);
        const shift = revealShift(target);
        const box = target.getBoundingClientRect();
        if (box.top - shift >= cover || box.bottom - shift <= 0) return;
        const top =
          Math.min(box.top, head?.getBoundingClientRect().top ?? box.top) -
          shift;
        window.scrollBy({ top: top - cover - 8, behavior: "instant" });
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      const target = event.target;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => reveal(target));
    };
    root.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("focusin", onFocus);
    };
  }, []);

  /* ---- focus after a control replaces itself ---- */
  // "Show all" focuses the first new row; opening a collapsed band focuses
  // its first row, and hiding it focuses the button that opens it again.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const selector = focusNext.current;
    if (!selector) return;
    focusNext.current = null;
    rootRef.current?.querySelector<HTMLElement>(selector)?.focus();
  });

  const toggle = useCallback(
    (set: typeof setTables, key: string, on: boolean) =>
      set((current) => {
        if (current.has(key) === on) return current;
        const next = new Set(current);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      }),
    [],
  );
  const onView = useCallback(
    (key: string, view: "chart" | "table") =>
      toggle(setTables, key, view === "table"),
    [toggle],
  );
  const onShowAll = useCallback(
    (key: string, firstNew: string | null) => {
      focusNext.current = firstNew ? rowSelector(firstNew) : null;
      toggle(setShowAll, key, true);
    },
    [toggle],
  );
  const onDisclose = useCallback(
    (key: string, open: boolean) => {
      const band = `#${CSS.escape(mcBandId(key))}`;
      focusNext.current = open
        ? `${band} button.mc-row, ${band} .mc-results-table-wrap`
        : `${band} .mc-disclose`;
      toggle(setCollapsed, key, !open);
      // A band opened again starts from its first page.
      if (open) return;
      const ids = new Set(
        chapters
          .find((c) => c.key === key)
          ?.results.map((r) => r.observationId),
      );
      setRevealed((current) => {
        const kept = [...current].filter((id) => !ids.has(id));
        return kept.length === current.size
          ? current
          : kept.length
            ? new Set(kept)
            : NONE;
      });
    },
    [toggle, chapters],
  );

  // The chip that clears the report filter leaves with it, so the keyboard
  // lands on the section's heading, just above where it was, and the rows
  // it brings back follow from there.
  const clearReportFilter = useCallback(() => {
    const heading = document.getElementById("mc-results-title");
    heading?.focus({ preventScroll: true });
    onClearReportFilter();
    if (!heading) return;
    // Only when it is off screen or under the top bar: the view stays put.
    const box = heading.getBoundingClientRect();
    const top = settledTop(heading) - topbarFoot() - 16;
    if (top < 0 || box.bottom > window.innerHeight)
      window.scrollBy({ top, behavior: "instant" });
  }, [onClearReportFilter]);

  if (!chapters.length) return null;

  const filterSource = reportFilter === null ? null : sources.get(reportFilter);
  const shownPlans = plans.filter((plan) => plan.rows.length > 0);
  const emptyUnderFilter = plans.filter((plan) => plan.rows.length === 0);
  const totalAll = plans.reduce((n, plan) => n + plan.all.length, 0);
  const totalShown = plans.reduce((n, plan) => n + plan.rows.length, 0);

  return (
    <section
      className="mc-results"
      id="mc-results"
      aria-labelledby="mc-results-title"
      ref={rootRef}
      data-phone={phone || undefined}
      data-density={card.density}
      style={{ "--mcr-ink": ink } as CSSProperties}
    >
      <header className="mc-results-head">
        <h2
          className="mc-results-title mc-section-head"
          id="mc-results-title"
          tabIndex={-1}
        >
          {specimen ? "Other cells in these reports" : "Results by capability"}
        </h2>
        <p className="mc-results-deck">
          {specimen
            ? "Each numeric result is charted above. These cells printed no number: each keeps its reason, and none of them is zero."
            : "Each row is one report's result for one evaluation, compared only with the other models in that report and evaluation. Units and directions stay as printed."}
        </p>
        {reportFilter !== null && (
          <div className="mc-results-actions">
            <button
              type="button"
              className="mc-filter-chip"
              onClick={clearReportFilter}
              aria-label={`Only report ${reportFilter}${
                filterSource ? `, ${filterSource.source.name}` : ""
              }. Show every report`}
            >
              Only report [{reportFilter}] <span aria-hidden="true">×</span>
            </button>
            <span className="mc-filter-note">
              {totalShown} of {plural(totalAll, "result")}
              {filterSource ? ` from ${filterSource.source.name}` : ""}
              {emptyUnderFilter.length > 0 &&
                ` · none in ${emptyUnderFilter
                  .map((plan) => plan.label)
                  .join(", ")}`}
            </span>
          </div>
        )}
        {/* The card announces the filter in its own live region, once. */}
      </header>

      {shownPlans.map((plan, i) => (
        <Band
          key={plan.key}
          plan={plan}
          index={i}
          next={shownPlans[i + 1] ?? null}
          card={card}
          sources={sources}
          ink={ink}
          selectedId={selectedId}
          leaving={leaving}
          onRetired={onRetired}
          filtered={reportFilter !== null}
          phone={phone}
          arrivals={arrivals}
          plate={plate}
          onSelect={onSelect}
          onView={onView}
          onShowAll={onShowAll}
          onDisclose={onDisclose}
        />
      ))}

      <p className="mc-not-evaluated" id="mc-results-end" tabIndex={-1}>
        {card.notEvaluatedIn.length > 0 && !specimen ? (
          <>
            <span className="mc-not-evaluated-lead">Not evaluated in:</span>{" "}
            {card.notEvaluatedIn.map((d) => d.label).join(", ")}
          </>
        ) : (
          <span className="mc-not-evaluated-lead">End of results</span>
        )}
      </p>
    </section>
  );
}

/* -------------------------------- band -------------------------------- */

interface BandProps {
  plan: BandPlan;
  index: number;
  next: BandPlan | null;
  card: ModelCard;
  sources: Map<number, CardSource>;
  ink: string;
  selectedId: string | null;
  /** Rows whose promotion is retiring. */
  leaving: ReadonlySet<string>;
  onRetired: (observationId: string) => void;
  filtered: boolean;
  phone: boolean;
  /** Keys of the bands that have already arrived on this card. */
  arrivals: Set<string>;
  /** The stuck plate's state, read by this band's plate alone. */
  plate: PlateStore;
  onSelect: (observationId: string, el: HTMLElement) => void;
  onView: (key: string, view: "chart" | "table") => void;
  onShowAll: (key: string, firstNew: string | null) => void;
  onDisclose: (key: string, open: boolean) => void;
}

const Band = memo(function Band({
  plan,
  index,
  next,
  card,
  sources,
  ink,
  selectedId,
  leaving,
  onRetired,
  filtered,
  phone,
  arrivals,
  plate,
  onSelect,
  onView,
  onShowAll,
  onDisclose,
}: BandProps) {
  const toolsRef = useRef<HTMLDivElement>(null);
  // Keyed on the disclosure too: a collapsed band mounts its control later.
  useSlidingIndicator(
    toolsRef,
    'button[aria-pressed="true"]',
    `${plan.view}:${plan.collapsed}`,
  );
  const { key, chapter, rows, all } = plan;
  // Bars grow once, as the band first arrives; rows that appear later (Show
  // all, a disclosed band, or the whole band back from under a cleared
  // report filter) are simply drawn.
  const arrived = useRef(arrivals.has(key));
  useEffect(() => {
    arrivals.add(key);
    arrived.current = true;
  }, [arrivals, key]);
  const sheetId = `mc-chart-${key}`;

  const count = (list: CardResult[]) => {
    const numeric = list.filter((r) => r.state === "numeric").length;
    return {
      results: list.length,
      numeric,
      missing: list.length - numeric,
      reports: new Set(list.map((r) => r.sourceNumber)).size,
    };
  };
  const total = count(all);
  const shown = count(rows);
  // "41 results · 37 numeric · 4 without a number · 9 reports"; under a
  // report filter each count reads "x of n".
  const of = (x: number, n: number, one: string, many?: string) =>
    filtered ? `${x} of ${plural(n, one, many)}` : plural(n, one, many);
  const tally = [
    of(shown.results, total.results, "result"),
    filtered
      ? `${shown.numeric} of ${total.numeric} numeric`
      : `${total.numeric} numeric`,
    filtered
      ? `${shown.missing} of ${total.missing} without a number`
      : `${total.missing} without a number`,
    of(shown.reports, total.reports, "report"),
  ].join(" · ");
  const units = chapter?.units ?? [];
  const leaves = (chapter?.catalogLeaves ?? []).map((id) => ({
    id,
    label: findCapability(id)?.label ?? id,
  }));

  const skipTarget = next ? mcKickerId(next.key) : "mc-results-end";
  const skip = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    // Focus moves without a fragment in the URL, which the app owns.
    event.preventDefault();
    const target = document.getElementById(skipTarget);
    if (!target) return;
    target.focus({ preventScroll: true });
    // Just clear of the top bar, which would otherwise cover the kicker.
    // Measured where the kicker comes to rest: a band still waiting for its
    // reveal holds it lower, and it rises that far once the scroll brings
    // it into view.
    window.scrollBy({
      top: settledTop(target) - topbarFoot() - 16,
      behavior: "instant",
    });
  };

  const firstNew = rows[plan.visible.length]?.observationId ?? null;
  const tableSelected =
    plan.view === "table" && rows.some((r) => r.observationId === selectedId)
      ? selectedId
      : null;

  return (
    <section
      className="mc-band"
      id={mcBandId(key)}
      data-domain={key}
      data-tone={index % 2 ? "b" : "a"}
      data-first={index === 0 || undefined}
      data-view={plan.view}
      data-collapsed={plan.collapsed || undefined}
      aria-labelledby={mcKickerId(key)}
      style={{ "--mc-domain": plan.color } as CSSProperties}
    >
      <div className="mc-band-lead">
        <h2 className="mc-kicker" id={mcKickerId(key)} tabIndex={-1}>
          {plan.label}
        </h2>
        <div className="mc-band-meta">
          <p className="mc-tally">
            <span className="mc-tally-counts">{tally}</span>
            {units.length > 0 && (
              <span className="mc-tally-units">
                {" · "}
                {units.length === 1 ? "unit" : "units"}: {units.join(", ")}
              </span>
            )}
          </p>
          {leaves.length > 0 && (
            <p className="mc-catalog">
              <span className="mc-catalog-lead">Catalog:</span>{" "}
              {leaves.map((leaf, i) => (
                <Fragment key={leaf.id}>
                  {i > 0 && (
                    <span className="mc-catalog-sep" aria-hidden="true">
                      {" · "}
                    </span>
                  )}
                  <span className="mc-catalog-leaf">{leaf.label}</span>
                  {i < leaves.length - 1 && <span className="sr-only">,</span>}
                </Fragment>
              ))}
            </p>
          )}
        </div>
        <div className="mc-band-tools">
          {plan.collapsed ? (
            <button
              type="button"
              className="mc-disclose"
              aria-expanded="false"
              aria-controls={sheetId}
              onClick={() => onDisclose(key, true)}
            >
              Show {plural(rows.length, `${plan.short} result`)}
            </button>
          ) : (
            <>
              <div
                className="segmented-control has-sliding-indicator mc-view"
                ref={toolsRef}
                role="group"
                aria-label={`Show ${plan.label} as`}
              >
                <button
                  type="button"
                  aria-pressed={plan.view === "chart"}
                  onClick={() => onView(key, "chart")}
                >
                  <ChartNoAxesColumn size={15} aria-hidden="true" /> Chart
                </button>
                <button
                  type="button"
                  aria-pressed={plan.view === "table"}
                  onClick={() => onView(key, "table")}
                >
                  <Table2 size={15} aria-hidden="true" /> Table
                </button>
              </div>
              {phone && index > 0 && (
                <button
                  type="button"
                  className="mc-disclose mc-disclose-hide"
                  aria-expanded="true"
                  aria-controls={sheetId}
                  onClick={() => onDisclose(key, false)}
                >
                  Hide
                  <span className="sr-only"> {plan.label} results</span>
                </button>
              )}
            </>
          )}
          <a className="mc-skip-next" href={`#${skipTarget}`} onClick={skip}>
            {next ? "Skip to next capability" : "Skip to the end of results"}
          </a>
        </div>
      </div>

      {!plan.collapsed &&
        (plan.view === "table" ? (
          <ChapterTable
            plan={plan}
            sources={sources}
            id={sheetId}
            selectedId={tableSelected}
          />
        ) : (
          <div className="mc-chart" id={sheetId} data-mc-chart={key}>
            {!phone && <Plate plan={plan} store={plate} />}
            {reportGroups(plan.visible).map((group, g) => {
              const source = sources.get(group.number);
              const date = sourceDate(source);
              return (
                <div
                  className="mc-group"
                  key={`${group.number}-${g}`}
                  data-report={group.number}
                >
                  <h3 className="mc-report-head">
                    <span className="mc-report-n mc-ref" aria-hidden="true">
                      [{group.number}]
                    </span>
                    <span className="sr-only">Report {group.number}: </span>{" "}
                    <span className="mc-report-name">
                      {source?.source.name ?? group.rows[0].r.sourceId}
                    </span>{" "}
                    <span className="mc-report-date">
                      {date ? cardDate(date) : "Undated"}
                    </span>
                    {source?.ownProvider && source.publisher && (
                      <>
                        {" "}
                        <span className="ev-chip ev-chip-publisher mc-report-by">
                          Report by {source.publisher}
                        </span>
                      </>
                    )}
                  </h3>
                  <ol className="mc-rows">
                    {group.rows.map((row) => (
                      <Fragment key={row.r.observationId}>
                        {row.head && row.track && (
                          <li
                            className="mc-dimline"
                            aria-hidden="true"
                            data-scale-key={row.track.scale.key}
                          >
                            <DimensionHead
                              scale={row.track.scale}
                              compact
                              className="mc-dimline-scale"
                            />
                          </li>
                        )}
                        <Row
                          row={row}
                          card={card}
                          source={source}
                          ink={ink}
                          expanded={selectedId === row.r.observationId}
                          leaving={leaving.has(row.r.observationId)}
                          afterRetire={
                            selectedId === row.r.observationId &&
                            leaving.size > 0 &&
                            !leaving.has(row.r.observationId)
                          }
                          onRetired={onRetired}
                          animate={!arrived.current}
                          onSelect={onSelect}
                        />
                      </Fragment>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>
        ))}

      {!plan.collapsed && plan.view === "chart" && plan.hidden > 0 && (
        <button
          type="button"
          className="mc-more"
          aria-controls={sheetId}
          onClick={() => onShowAll(key, firstNew)}
        >
          Show all {plural(rows.length, `${plan.short} result`)}
          <span className="mc-more-count">{plan.hidden} more</span>
        </button>
      )}
    </section>
  );
});

/* -------------------------------- plate ------------------------------- */

/**
 * The chart's stuck plate: a zero-height sticky anchor with the plate
 * hanging from it. It subscribes to the plate state on its own, so the
 * scroll re-renders this and nothing else. It names the chapter and the
 * report of the row it stands over, and prints that row's scale when
 * plateState says the row's own heads have passed under it.
 */
function Plate({ plan, store }: { plan: BandPlan; store: PlateStore }) {
  const stuck = useSyncExternalStore(store.subscribe, () => {
    const current = store.get();
    return current?.band === plan.key ? current : null;
  });
  const row = stuck
    ? (plan.visible.find((r) => r.r.observationId === stuck.row) ?? null)
    : null;
  return (
    <div className="mc-stuck-anchor" aria-hidden="true">
      <div
        className="mc-stuck"
        data-shown={row ? "" : undefined}
        style={row && stuck ? { height: stuck.height } : undefined}
      >
        <span className="mc-stuck-label">
          {plan.label}
          {row && (
            <span className="mc-stuck-ref"> · [{row.r.sourceNumber}]</span>
          )}
        </span>
        {row?.track && stuck?.scale && (
          <DimensionHead
            scale={row.track.scale}
            compact
            className="mc-stuck-head"
          />
        )}
      </div>
    </div>
  );
}

/* --------------------------------- row -------------------------------- */

const Row = memo(function Row({
  row,
  card,
  source,
  ink,
  expanded,
  leaving,
  afterRetire,
  animate,
  onSelect,
  onRetired,
}: {
  row: RowPlan;
  card: ModelCard;
  source: CardSource | undefined;
  ink: string;
  expanded: boolean;
  leaving: boolean;
  afterRetire: boolean;
  animate: boolean;
  onSelect: (observationId: string, el: HTMLElement) => void;
  onRetired: (observationId: string) => void;
}) {
  const { r, track, joint } = row;
  // Whether the bar grows is decided once, when the row first appears.
  const [grows] = useState(animate);
  const numeric = r.state === "numeric";
  const descId = domId("mc-desc", r.observationId);
  const promoId = domId("mc-promo", r.observationId);
  const summaryId = domId("mc-sum", r.observationId);
  const description = rowDescription(
    r,
    track?.scale ?? null,
    card.identity.name,
  );
  const date = sourceDate(source);
  const scoped = r.review.applicable.length > 0;
  const also = alsoIn(r);
  const promoted = expanded || leaving;

  return (
    <li
      className="mc-item"
      data-mc-row={r.observationId}
      data-scale-key={track?.scale.key}
      data-promoted={promoted || undefined}
    >
      <button
        type="button"
        className="mc-row"
        data-observation-id={r.observationId}
        data-state={r.state}
        data-joint={joint}
        data-kind={track?.scale.kind ?? "none"}
        data-direction={r.evaluation.direction}
        aria-expanded={expanded}
        aria-controls={expanded ? promoId : undefined}
        aria-label={rowName(r, source)}
        aria-describedby={
          [description ? descId : "", expanded ? summaryId : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onClick={(event) => onSelect(r.observationId, event.currentTarget)}
      >
        <span className="mc-row-label">
          <UnitGlyph
            unit={r.evaluation.unit}
            direction={r.evaluation.direction}
            hang
          />
          <span className="mc-row-eval">{evaluationName(r)}</span>
          <span className="mc-row-meta">
            {numeric ? (
              <RankMark rank={r.rank} />
            ) : (
              <span className="mc-row-norank">No rank</span>
            )}
            {also.length > 0 && (
              <span className="ev-chip mc-chip-also">
                Also in {also.map((n) => `[${n}]`).join(" ")}
              </span>
            )}
            {scoped && (
              <span className="ev-chip mc-chip-scope">Scope note</span>
            )}
          </span>
        </span>
        <span className="mc-row-plot">
          {track && (
            <ScaleTrack
              scale={track.scale}
              value={numeric ? r.value : null}
              ghosts={track.ghosts}
              ink={ink}
              joinTop={joint}
              selected={expanded}
              trueZero={r.isTrueZero}
              animate={grows}
            />
          )}
          {joint === "splice" && track && (
            <span className="mc-splice" aria-hidden="true">
              [{r.sourceNumber}]
            </span>
          )}
        </span>
        <span className="mc-row-value">
          {numeric ? (
            <span className="mc-value">{r.displayValue}</span>
          ) : (
            <span className="mc-value mc-missing">
              <EvidenceMark state={r.state} size={12} />
              <span className="mc-missing-words">{r.stateLabel}</span>
            </span>
          )}
          <span className="mc-stub" aria-hidden="true" />
        </span>
        <span className="mc-row-note" aria-hidden="true">
          <span className="mc-note-n mc-ref">[{r.sourceNumber}]</span>
          <span className="mc-note-date">
            {date ? stubDate(date) : "Undated"}
          </span>
        </span>
      </button>
      {/* In the rail layout the inspector comes after every chapter in the
          page's order: this link, hidden until it has focus, is the
          keyboard's short way there from the row that opened it. Selecting
          keeps focus on the row. Outside the rail the inspector is a modal
          sheet that takes focus itself, and the stylesheet drops the link. */}
      {expanded && <ToDetails />}
      {description && (
        <span id={descId} hidden>
          {description}
        </span>
      )}
      {promoted && (
        <Promotion
          r={r}
          card={card}
          ink={ink}
          id={promoId}
          summaryId={summaryId}
          state={leaving && !expanded ? "leaving" : "open"}
          afterRetire={afterRetire}
          onRetired={onRetired}
        />
      )}
    </li>
  );
});

/* ------------------------------ promotion ----------------------------- */

/**
 * The row grown in place into its cohort (B4): every model in this report
 * and evaluation on the row's own scale, so the ticks read the same before
 * and after. Peers link to their cards; this model has the amber outline.
 */
function Promotion({
  r,
  card,
  ink,
  id,
  summaryId,
  state,
  afterRetire,
  onRetired,
}: {
  r: CardResult;
  card: ModelCard;
  ink: string;
  id: string;
  summaryId: string;
  state: "open" | "leaving";
  afterRetire: boolean;
  onRetired: (observationId: string) => void;
}) {
  const cohort = useMemo(() => cohortFor(r), [r]);
  const current = card.identity.id;
  const ref = useRef<HTMLDivElement>(null);
  // A retiring promotion stays until its own height transition has run
  // out, or was cut short; with none running (it had not grown yet, or
  // motion is off) it goes at once. Never on a fixed timer, which would
  // pull it out mid-way when the retirement started from partway.
  const { observationId } = r;
  useEffect(() => {
    if (state !== "leaving") return;
    let live = true;
    const done = () => {
      if (!live) return;
      live = false;
      onRetired(observationId);
    };
    // Where the Web Animations API is missing there is nothing to wait for.
    const el = ref.current;
    const running =
      el && typeof el.getAnimations === "function"
        ? el
            .getAnimations()
            .filter(
              (a) =>
                "transitionProperty" in a &&
                a.transitionProperty === "grid-template-rows",
            )
        : [];
    if (running.length)
      void Promise.allSettled(running.map((a) => a.finished)).then(done);
    else done();
    return () => {
      live = false;
    };
  }, [state, observationId, onRetired]);
  return (
    <div
      className="mc-promo"
      ref={ref}
      id={id}
      data-state={state}
      data-after={afterRetire || undefined}
      role="group"
      aria-label={`Every model in report ${r.sourceNumber} for ${evaluationName(r)}`}
      aria-hidden={state === "leaving" || undefined}
      style={{ "--ev-cohort-current-ink": ink } as CSSProperties}
    >
      <div className="mc-promo-inner">
        {cohort ? (
          <CohortChart
            rank={cohort.rank}
            scale={cohort.scale}
            currentModelId={current}
            providerOf={providerOf}
            nameOf={nameOf}
            renderName={(modelId, name) =>
              modelId === current ? (
                name
              ) : (
                <ModelCardLink modelId={modelId}>{name}</ModelCardLink>
              )
            }
            summaryId={summaryId}
          />
        ) : (
          <p className="mc-promo-empty" id={summaryId}>
            No model printed a number for this evaluation in report{" "}
            {r.sourceNumber}. {card.identity.name}: {r.stateLabel}, not zero.
          </p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------- table ------------------------------- */

/** The chapter as a table: every cell, in the same order as the chart. */
function ChapterTable({
  plan,
  sources,
  id,
  selectedId,
}: {
  plan: BandPlan;
  sources: Map<number, CardSource>;
  id: string;
  selectedId: string | null;
}) {
  const captionId = `${id}-caption`;
  const reports = new Set(plan.rows.map((r) => r.sourceNumber)).size;
  return (
    <div
      className="mc-results-table-wrap"
      id={id}
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
    >
      <table className="mc-results-table">
        {/* The caption belongs to the table, which is wider than a phone;
            its words sit in a block as wide as the visible region and stay
            in it while the table scrolls sideways, so no sentence is cut at
            the region's edge. */}
        <caption id={captionId}>
          <span className="mc-results-table-caption">
            {plan.label}: {plural(plan.rows.length, "result")} from{" "}
            {plural(reports, "report")}, grouped by report in each report's own
            order. Values are verbatim; units are never combined.
          </span>
        </caption>
        <thead>
          <tr>
            <th scope="col">Evaluation</th>
            <th scope="col">Report</th>
            <th scope="col">Date</th>
            <th scope="col">Reported value</th>
            <th scope="col">Unit</th>
            <th scope="col">Direction</th>
            <th scope="col">Rank</th>
            <th scope="col">Conditions</th>
          </tr>
        </thead>
        <tbody>
          {plan.rows.map((r) => {
            const source = sources.get(r.sourceNumber);
            const date = sourceDate(source);
            return (
              <tr
                key={r.observationId}
                data-state={r.state}
                data-selected={r.observationId === selectedId || undefined}
              >
                <th scope="row">{evaluationName(r)}</th>
                <td>
                  <span className="mc-results-table-n mc-ref">
                    [{r.sourceNumber}]
                  </span>{" "}
                  {source?.source.name ?? r.sourceId}
                </td>
                <td className="mc-results-table-nowrap">
                  {date ? cardDate(date) : "Undated"}
                </td>
                <td className="mc-results-table-value">{r.displayValue}</td>
                <td>{r.evaluation.unit}</td>
                <td className="mc-results-table-nowrap">
                  {r.evaluation.direction === "higher"
                    ? "Higher is better"
                    : "Lower is better"}
                </td>
                <td className="mc-results-table-nowrap">
                  {r.rank ? (
                    r.rank.label
                  ) : (
                    <span className="mc-results-table-missing">
                      {r.stateLabel} · not zero
                    </span>
                  )}
                </td>
                <td className="mc-results-table-conditions">
                  {r.conditions || "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
