import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { hierarchy, treemap } from "d3-hierarchy";
import type { Benchmark, Filters } from "../lib/catalog";
import {
  benchmarks as catalog,
  byId,
  domainCounts,
  domainFor,
  emptyFilters,
  filterBenchmarks,
  leafLabel,
} from "../lib/catalog";
import { domains } from "../data/ontology";
import { motionMs, useReducedMotion, useSlidingIndicator } from "../lib/motion";
import { SETTLING_ROWS, useFlip } from "../lib/flip";
import { CountValue } from "./CountValue";
import "./capability-map.css";
import { VisualPanelBoundary } from "./VisualPanelBoundary";

const BenchmarkGalaxy = lazy(() => import("./galaxy/BenchmarkGalaxy"));
type MapMode = "galaxy" | "network" | "treemap";

type Props = {
  items: Benchmark[];
  selected: string;
  domain: string;
  onSelect: (id: string) => void;
  onDomain: (id: string) => void;
  /** Why the view may be empty: the watchlist, or the reader's filters. */
  emptyReason?: "watchlist" | "filters";
  /** The reader's filters and watchlist, to count records under the other filters. */
  filters?: Filters;
  saved?: string[];
};

/* ---- Geometry ----------------------------------------------------------
   The 2D plot is drawn in its own units: a 1000 × 630 box that the SVG
   scales to its frame. Every record has one slot, computed once from the
   whole catalog (grouped by primary capability, ordered by id), so a
   filter only hides dots: the records that stay never move, and a gap is
   where a hidden record sits. Halos and labels are placed from the whole
   group too, so they hold still as well.

   Each label sits under its own cluster, its box (text, rule, ring and
   hit pad) starting below the rings of its own lowest dots, and the box
   grows with --map-k. The anchors leave every box clear of every other
   cluster's selection and focus rings too, by a pixel or more, up to the
   largest k a fitted plot reaches (1.3, at 600px): Mathematics sits high
   above Agents, Knowledge up and right of Language, and Language and
   Retrieval a little above Safety and Unresolved. */
const VIEW_W = 1000;
const VIEW_H = 630;
const anchors: Record<string, [number, number]> = {
  coding: [245, 175],
  agents: [490, 195],
  reasoning: [675, 120],
  knowledge: [814, 230],
  science: [475, 395],
  multimodal: [230, 365],
  language: [725, 350],
  safety: [650, 510],
  professional: [320, 520],
  retrieval: [855, 452],
  efficiency: [125, 510],
  robotics: [890, 115],
  mathematics: [485, 50],
  creative: [105, 310],
  unresolved: [920, 560],
};
const UNRESOLVED = "unresolved";
const NO_SAVED: string[] = [];
/** Unresolved records have no capability, so no ontology colour: a cool grey. */
const UNRESOLVED_INK = "#bcc9d8";
/**
 * A capability's one colour, straight from the ontology. It is a raw
 * colour: every mark draws it through `.ev-ink` (`--ev-ink`, then
 * `var(--ev-ink-drawn)`), so the light theme mixes it to hold contrast.
 */
export const domainColor = (id: string) =>
  domainFor(id)?.color ?? UNRESOLVED_INK;
const inkStyle = (id: string) =>
  ({ "--ev-ink": domainColor(id) }) as CSSProperties;

const GOLDEN = 2.399963;
const SPACING = 8.4;
const SQUASH = 0.8;
/** A dot's radius, and the selected dot's (its own ink, a little larger). */
const DOT_R = 2.65;
const SELECTED_R = 4;
/** Rings sit under the dots at this radius (user units). */
const RING_R = 8;
const round2 = (value: number) => Math.round(value * 100) / 100;
const groupOf = (b: Benchmark) =>
  anchors[b.classification.primaryDomain]
    ? b.classification.primaryDomain
    : UNRESOLVED;

type Slot = { x: number; y: number; group: string };
type GroupBox = { size: number; bottom: number; rx: number; ry: number };
const { SLOTS, GROUPS } = (() => {
  const slots = new Map<string, Slot>();
  const groups = new Map<string, GroupBox>();
  const grouped = new Map<string, Benchmark[]>();
  for (const b of catalog) {
    const key = groupOf(b);
    grouped.set(key, [...(grouped.get(key) ?? []), b]);
  }
  for (const [group, records] of grouped) {
    const [cx, cy] = anchors[group];
    records.sort((a, b) => a.id.localeCompare(b.id));
    let bottom = cy;
    records.forEach((b, i) => {
      const angle = i * GOLDEN;
      const r = Math.sqrt(i + 0.6) * SPACING;
      const slot = {
        x: round2(cx + Math.cos(angle) * r),
        y: round2(cy + Math.sin(angle) * r * SQUASH),
        group,
      };
      bottom = Math.max(bottom, slot.y);
      slots.set(b.id, slot);
    });
    const reach = Math.sqrt(records.length) * SPACING;
    groups.set(group, {
      size: records.length,
      bottom,
      rx: reach + 12,
      ry: reach * SQUASH + 12,
    });
  }
  return { SLOTS: slots, GROUPS: groups };
})();

/* Text in the plot is sized in user units times --map-k, the one type
   factor that keeps every class at 12.5px or more however narrow the plot
   (EM-1). Inter's ascent and descent, as fractions of the font size, place
   labels by their boxes. */
const TYPE = {
  label: 17,
  count: 16,
  tileName: 21,
  tileCount: 34,
  tileUnit: 16,
};
const ASCENT = 0.97;
const DESCENT = 0.25;
const mapK = (width: number) =>
  Math.max(1, 12.5 / ((TYPE.count * width) / VIEW_W));

/** The padding of a label's ring and hit box around its text (user units). */
const RING_PAD = 5;
/**
 * One screen pixel in user units, at most, at type factor k: k is 1 down
 * to a 781px plot and grows as the plot narrows below it, so a pixel is
 * never more than 1.28k units. Strokes are non-scaling, so clearances
 * between drawn rings are kept in pixels through this.
 */
const pxUnits = (k: number) => (k * TYPE.count) / 12.5;

/**
 * A cluster label's baseline. Its box (the hit pad, and the ring drawn on
 * hover, focus or as a secondary capability) starts below the selection
 * and focus rings of the group's lowest dots, with a pixel between the two
 * strokes: two state marks never meet, whichever record is selected.
 */
const labelBaseline = (group: string, k: number) => {
  const box = GROUPS.get(group);
  const bottom = box ? box.bottom : anchors[group][1];
  // Half of each 2px stroke, and a pixel between them.
  return bottom + RING_R + 3 * pxUnits(k) + RING_PAD + ASCENT * TYPE.label * k;
};

type Point = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

/** A cluster label's drawn box at type factor k: text, rule, ring and halo. */
const labelBox = (
  label: { x: number; y: number; width: number },
  k: number,
): Box => {
  const size = TYPE.label * k;
  return {
    x0: label.x - label.width / 2 - RING_PAD,
    x1: label.x + label.width / 2 + RING_PAD,
    y0: label.y - ASCENT * size - RING_PAD,
    y1: label.y + DESCENT * size + 3 + RING_PAD,
  };
};

/** A line this close to a dot's centre (user units) runs through its pattern. */
const NEAR_DOT = DOT_R + 4;
/* Where the dots are, as a raster of 2-unit cells, so an edge's route asks
   "is this point on another cluster's dots?" in one lookup rather than a
   search: every route samples a few hundred points, and a crowded edge
   tries a few hundred routes in the time of one click. Each cell holds one
   bit per cluster whose dots lie within NEAR_DOT of its centre. */
const DOT_CELL = 2;
const MASK_W = Math.ceil(VIEW_W / DOT_CELL);
const MASK_H = Math.ceil(VIEW_H / DOT_CELL);
const GROUP_BIT = new Map(Object.keys(anchors).map((id, i) => [id, 1 << i]));
const DOT_MASK = (() => {
  const mask = new Uint16Array(MASK_W * MASK_H);
  const reach = Math.ceil(NEAR_DOT / DOT_CELL);
  for (const slot of SLOTS.values()) {
    const bit = GROUP_BIT.get(slot.group) ?? 0;
    const ci = Math.floor(slot.x / DOT_CELL);
    const cj = Math.floor(slot.y / DOT_CELL);
    for (let i = ci - reach; i <= ci + reach; i += 1)
      for (let j = cj - reach; j <= cj + reach; j += 1) {
        if (i < 0 || j < 0 || i >= MASK_W || j >= MASK_H) continue;
        const x = (i + 0.5) * DOT_CELL;
        const y = (j + 0.5) * DOT_CELL;
        if ((slot.x - x) ** 2 + (slot.y - y) ** 2 < NEAR_DOT * NEAR_DOT)
          mask[j * MASK_W + i] |= bit;
      }
  }
  return mask;
})();
/** The bits of every cluster but `group`: the dots an edge from it must avoid. */
const foreignBits = (group: string) => 0xffff & ~(GROUP_BIT.get(group) ?? 0);

/** What a curve costs per sample (about 4 units of its length). */
const COST = { box: 1000, offPlot: 1000, dot: 100 };

/* The cells a label box (grown by 2 units, plus a cell) touches, built once
   per set of boxes: a sample tests the boxes themselves only in a marked
   cell, so the test stays exact and most samples skip it. */
const nearBoxCache = new WeakMap<Box[], Uint8Array>();
function nearBoxes(boxes: Box[]) {
  let mask = nearBoxCache.get(boxes);
  if (mask) return mask;
  mask = new Uint8Array(MASK_W * MASK_H);
  for (const b of boxes) {
    const i0 = Math.max(0, Math.floor((b.x0 - 2) / DOT_CELL) - 1);
    const i1 = Math.min(MASK_W - 1, Math.floor((b.x1 + 2) / DOT_CELL) + 1);
    const j0 = Math.max(0, Math.floor((b.y0 - 2) / DOT_CELL) - 1);
    const j1 = Math.min(MASK_H - 1, Math.floor((b.y1 + 2) / DOT_CELL) + 1);
    for (let j = j0; j <= j1; j += 1)
      mask.fill(1, j * MASK_W + i0, j * MASK_W + i1 + 1);
  }
  nearBoxCache.set(boxes, mask);
  return mask;
}

/**
 * What a quadratic curve costs: every sample in a label box (grown by 2
 * units) or off the plot, which a route must not do, and every sample on
 * another cluster's dots, which reads as pointing at a record there. The
 * record's own cluster is free: the edge has to leave it. Sampling stops
 * once the cost reaches `limit`, since the route has already lost.
 */
function routeCost(
  from: Point,
  c: Point,
  to: Point,
  boxes: Box[],
  foreign: number,
  limit: number,
) {
  const reach =
    Math.hypot(c.x - from.x, c.y - from.y) + Math.hypot(to.x - c.x, to.y - c.y);
  const steps = Math.min(300, Math.max(30, Math.ceil(reach / 4)));
  const near = nearBoxes(boxes);
  let cost = 0;
  for (let i = 1; i < steps && cost < limit; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * from.x + 2 * u * t * c.x + t * t * to.x;
    const y = u * u * from.y + 2 * u * t * c.y + t * t * to.y;
    // Leaving the plot would crop the line at its edge.
    if (x < 6 || x > VIEW_W - 6 || y < 6 || y > VIEW_H - 6) {
      cost += COST.offPlot;
      continue;
    }
    const cell = Math.floor(y / DOT_CELL) * MASK_W + Math.floor(x / DOT_CELL);
    if (near[cell])
      for (const b of boxes)
        if (x > b.x0 - 2 && x < b.x1 + 2 && y > b.y0 - 2 && y < b.y1 + 2) {
          cost += COST.box;
          break;
        }
    if (DOT_MASK[cell] & foreign) cost += COST.dot;
  }
  return cost;
}

/**
 * A selection edge (EM-11): a quadratic curve from the record's dot to
 * its other capability's label, ending 3 units off the label's box rather
 * than running through the label to the cluster's centre.
 *
 * A label sits under its own cluster, so an edge that met its top would
 * cross the whole cluster on the way in and read as pointing at one of its
 * records. An edge meets the label at its side instead, level with its
 * middle, as a quarter arc that leaves the record vertically and turns in
 * horizontally (control point at the record's x and the landing's y); or
 * at its foot, from below, for a record beneath it. The top is the last
 * resort. Edges are ground, but a dashed line through a word reads as a
 * strike-through, so a route never crosses a label's box or leaves the
 * plot, and passes other clusters' dots as little as it can. The plain
 * arcs come first; a crowded way searches a grid of control points,
 * nearest the plain arc first, and keeps the cheapest.
 */
export function edgePath(
  from: Point,
  group: string,
  target: Box,
  boxes: Box[],
): string {
  type Landing = {
    to: Point;
    ideal: Point;
    /** The curve meets the label from outside its box. */
    outside: (c: Point) => boolean;
    penalty: number;
  };
  const middle = (target.y0 + target.y1) / 2;
  const centre = (target.x0 + target.x1) / 2;
  const landings: Landing[] = [];
  // A record over the label's own span swings out past its end.
  const left = { x: target.x0 - 3, y: middle };
  landings.push({
    to: left,
    ideal: { x: Math.min(from.x, left.x - 40), y: left.y },
    outside: (c) => c.x <= left.x - 10,
    penalty: 0,
  });
  const right = { x: target.x1 + 3, y: middle };
  landings.push({
    to: right,
    ideal: { x: Math.max(from.x, right.x + 40), y: right.y },
    outside: (c) => c.x >= right.x + 10,
    penalty: 0,
  });
  const foot = { x: centre, y: target.y1 + 3 };
  if (from.y > foot.y + 12)
    landings.push({
      to: foot,
      ideal: { x: foot.x, y: from.y },
      outside: (c) => c.y >= foot.y + 10,
      penalty: 0,
    });
  const top = { x: centre, y: target.y0 - 3 };
  landings.push({
    to: top,
    ideal: { x: (from.x + top.x) / 2, y: Math.min(from.y, top.y) - 70 },
    outside: (c) => c.y <= top.y - 10,
    penalty: 60,
  });

  // A route's rank: its landing's penalty, how far its control point
  // strays from the plain arc's, and (a little) its length.
  const rank = (landing: Landing, c: Point) =>
    landing.penalty +
    Math.hypot(c.x - landing.ideal.x, c.y - landing.ideal.y) +
    0.1 *
      (Math.hypot(c.x - from.x, c.y - from.y) +
        Math.hypot(landing.to.x - c.x, landing.to.y - c.y));
  type Candidate = { landing: Landing; c: Point; rank: number };
  const foreign = foreignBits(group);
  let best = { to: top, c: top, score: Infinity, cost: Infinity };
  const consider = (candidates: Candidate[]) => {
    candidates.sort((a, b) => a.rank - b.rank);
    for (const { landing, c, rank: r } of candidates) {
      // Sorted by rank, so no later route can beat the best one.
      if (r >= best.score) break;
      const cost = routeCost(
        from,
        c,
        landing.to,
        boxes,
        foreign,
        best.score - r,
      );
      if (r + cost < best.score)
        best = { to: landing.to, c, score: r + cost, cost };
    }
  };
  consider(
    landings.map((landing) => ({
      landing,
      c: landing.ideal,
      rank: rank(landing, landing.ideal),
    })),
  );
  // A plain arc that passes nothing stands.
  if (best.cost > 0) {
    const grid: Candidate[] = [];
    for (const landing of landings)
      for (let cx = -200; cx <= VIEW_W + 200; cx += 25)
        for (let cy = -150; cy <= VIEW_H + 150; cy += 20) {
          const c = { x: cx, y: cy };
          if (landing.outside(c))
            grid.push({ landing, c, rank: rank(landing, c) });
        }
    consider(grid);
  }
  const { c, to } = best;
  return `M${from.x},${from.y} Q${round2(c.x)},${round2(c.y)} ${round2(to.x)},${round2(to.y)}`;
}

type Group = {
  id: string;
  label: string;
  shortLabel: string;
  count: number;
};

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** True when a filter other than the capability (domain and leaf) is on. */
const hasOtherFilters = (filters: Filters) =>
  (Object.keys(emptyFilters) as (keyof Filters)[]).some(
    (key) =>
      key !== "domain" && key !== "leaf" && filters[key] !== emptyFilters[key],
  );
const hasAnyFilter = (filters: Filters) =>
  (Object.keys(emptyFilters) as (keyof Filters)[]).some(
    (key) => filters[key] !== emptyFilters[key],
  );

/**
 * How many catalog records a capability opens: every record assigned to it
 * (primary or not) that also matches the reader's other filters. The domain
 * filter is one AND term, so the records matching everything else are
 * counted once and split by capability.
 */
function useAssignedCounts(filters: Filters, saved: string[]) {
  return useMemo(() => {
    const others = filterBenchmarks(
      catalog,
      { ...filters, domain: "", leaf: "" },
      saved,
    );
    return (id: string) =>
      others.filter(
        (b) =>
          b.classification.domains.includes(id) ||
          b.classification.primaryDomain === id,
      ).length;
  }, [filters, saved]);
}

/**
 * What a label, tile or row opens, in words: the accessible name's second
 * half. Unresolved records have no capability, so nothing is "assigned"
 * to them: the group opens the very records it counts (m equals its count
 * under any filters, since every one of them is primary there).
 */
const opensWords = (
  m: number,
  otherFilters: boolean,
  group: { id: string; count: number },
) => {
  if (group.id === UNRESOLVED)
    return m === group.count
      ? `these ${plural(m, "record", "records")}`
      : `the ${plural(m, "record with no capability", "records with no capability")}${otherFilters ? " that match your other filters" : ""}`;
  return otherFilters
    ? `the ${plural(m, "assigned record that matches", "assigned records that match")} your other filters`
    : `all ${plural(m, "assigned record", "assigned records")}`;
};

const exploreName = (
  g: Group,
  inView: boolean,
  m: number,
  otherFilters: boolean,
) =>
  `Explore ${g.label}: ${plural(g.count, "primary record", "primary records")}${inView ? " in view" : ""}; opens ${opensWords(m, otherFilters, g)} in the catalog`;

/** Primary counts in view for every capability, then Unresolved. */
function groupsOf(items: Benchmark[]): Group[] {
  return [
    ...domainCounts(items, true).map((d) => ({
      id: d.id,
      label: d.label,
      shortLabel: d.shortLabel,
      count: d.count,
    })),
    {
      id: UNRESOLVED,
      label: "Unresolved identity",
      shortLabel: "Unresolved",
      count: items.filter((b) => groupOf(b) === UNRESOLVED).length,
    },
  ];
}

/**
 * Capabilities with no primary record in view, in words (the map draws no
 * cluster for them and the distribution no row, so each says why), as
 * short list items rather than one run-on line: "Efficiency & systems: 0
 * primary · 3 assigned", "Robotics & embodiment: no records in this
 * snapshot", and the capabilities a filter emptied, named together.
 */
export function zeroPrimaryParts(
  items: Benchmark[],
): { text: string; together?: boolean }[] {
  const whole = items.length === catalog.length;
  const parts: { text: string; together?: boolean }[] = [];
  const absent: string[] = [];
  for (const d of domains) {
    const primary = items.filter(
      (b) => b.classification.primaryDomain === d.id,
    ).length;
    if (primary > 0) continue;
    const assigned = items.filter((b) =>
      b.classification.domains.includes(d.id),
    ).length;
    if (assigned > 0)
      parts.push({
        text: `${d.label}: 0 primary · ${assigned.toLocaleString("en")} assigned`,
      });
    else if (
      whole ||
      !catalog.some((b) => b.classification.domains.includes(d.id))
    )
      parts.push({ text: `${d.label}: no records in this snapshot` });
    else absent.push(d.label);
  }
  // Full labels throughout, so every capability on the list reads alike.
  if (absent.length)
    parts.push({
      text: `No records in view: ${absent.join(", ")}`,
      together: true,
    });
  return parts;
}

/** The zero-primary list under the map and under the distribution rows. */
function ZeroPrimary({
  items,
  className,
}: {
  items: Benchmark[];
  className: string;
}) {
  const titleId = useId();
  const parts = useMemo(() => zeroPrimaryParts(items), [items]);
  if (!parts.length) return null;
  return (
    <div className={`zero-primary ${className}`}>
      <p id={titleId} className="zero-primary-title">
        {items.length === catalog.length
          ? "No primary record in this snapshot"
          : "No primary record in view"}
      </p>
      <ul className="zero-primary-list" aria-labelledby={titleId}>
        {parts.map((part) => (
          <li key={part.text} data-together={part.together || undefined}>
            {part.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Counts web-font loads. Labels are measured in their own face, and Inter
 * can arrive after the map's first layout: measured in the fallback face, a
 * label's rule, hit box and edge clamp would no longer match its text.
 */
function useFontGeneration() {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let live = true;
    const bump = () => {
      if (live) setGeneration((n) => n + 1);
    };
    void fonts.ready.then(bump);
    fonts.addEventListener("loadingdone", bump);
    return () => {
      live = false;
      fonts.removeEventListener("loadingdone", bump);
    };
  }, []);
  return generation;
}

/* ---- Treemap text fit ---------------------------------------------------- */
export type TreemapFit = "full" | "count" | "key" | "none";
export type TreemapText = {
  /** Widths in user units at the current --map-k. */
  nameWidth: number;
  countWidth: number;
  keyWidth: number;
  unitWidth: number;
};
/**
 * How much of a tile's text fits it at type factor k: the name, count and
 * unit words ("full"), the name and count ("count"), the count alone as a
 * key to the index under the frame ("key"), or nothing ("none"). The
 * thresholds scale with k, and the stacked boxes are checked too, so text
 * never leaves its tile.
 */
export function treemapLabelFit(
  tile: { w: number; h: number },
  text: TreemapText,
  k: number,
): TreemapFit {
  const { w, h } = tile;
  const box = (size: number) => (ASCENT + DESCENT) * size * k;
  const pad = 12 * k;
  const name = box(TYPE.tileName);
  const count = box(TYPE.tileCount);
  const unit = box(TYPE.tileUnit);
  const wide = (width: number) => w >= width + 2 * pad;
  if (
    w >= text.nameWidth + 24 * k &&
    wide(Math.max(text.nameWidth, text.countWidth, text.unitWidth)) &&
    h >= 95 * k &&
    h >= name + count + unit + 8 * k
  )
    return "full";
  // A tall, narrow tile still names itself: its name and count may sit 6k
  // from the edges (treemapTextPad) rather than 12k.
  if (
    w >= Math.max(text.nameWidth, text.countWidth) + 12 * k &&
    h >= 70 * k &&
    h >= name + count + 8 * k
  )
    return "count";
  if (w >= text.keyWidth + 12 * k && h >= 34 * k && h >= name + 8 * k)
    return "key";
  return "none";
}

/** The inset of a tile's words: 12k where they have the room, else 6k. */
export function treemapTextPad(
  w: number,
  text: TreemapText,
  fit: TreemapFit,
  k: number,
) {
  const widest = Math.max(
    text.nameWidth,
    text.countWidth,
    fit === "full" ? text.unitWidth : 0,
  );
  return w >= widest + 24 * k ? 12 * k : 6 * k;
}

/* ---- Inspector hand-off ------------------------------------------------- */
/**
 * Asks the inspector to take the reader to the record (§6.1 contract): it
 * scrolls to and focuses its aside on wide screens and opens its sheet
 * below 1,251px. Two frames first, so the selection has rendered. If
 * nothing took focus a frame later (an inspector without the listener),
 * focus the aside itself, as the map always did.
 */
function openInspector(invoker: HTMLElement | null) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      window.dispatchEvent(
        new CustomEvent("unibench:open-inspector", { detail: { invoker } }),
      );
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== invoker && active !== document.body) return;
        if (document.querySelector("dialog[open]")) return;
        const aside = document.querySelector<HTMLElement>(
          '[aria-label="Benchmark inspector"]',
        );
        aside?.scrollIntoView({ behavior: "instant", block: "start" });
        aside?.focus({ preventScroll: true });
      });
    }),
  );
}

/* ---- The map ------------------------------------------------------------ */
export function CapabilityMap({
  items,
  selected,
  domain,
  onSelect,
  onDomain,
  emptyReason = "filters",
  filters,
  saved,
}: Props) {
  const [mode, setMode] = useState<MapMode>(() => {
    const stored = new URLSearchParams(location.search).get("map");
    return stored === "network" || stored === "treemap" ? stored : "galaxy";
  });
  // Only a mode the reader picks fades in; the page's arrival carries the first.
  const [modeSwitched, setModeSwitched] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    params.set("map", mode);
    history.replaceState(
      null,
      "",
      `${location.pathname}?${params}${location.hash}`,
    );
  }, [mode]);
  const modeSwitch = useRef<HTMLDivElement>(null);
  useSlidingIndicator(modeSwitch, 'button[aria-pressed="true"]', mode);
  const choose = (next: MapMode) => {
    if (next === mode) return;
    setModeSwitched(true);
    setMode(next);
  };

  // B9: a selection's edges draw only when the reader makes it here, in the
  // constellation. The selection the map first rendered with (B0125 by
  // default, a URL restore), a mode switch and a remount show them at rest.
  const [edgeDraw, setEdgeDraw] = useState({ selected, mode, draw: false });
  if (edgeDraw.selected !== selected || edgeDraw.mode !== mode)
    setEdgeDraw({
      selected,
      mode,
      draw: edgeDraw.selected !== selected && mode === "network",
    });
  useEffect(() => {
    if (!edgeDraw.draw) return;
    // Once drawn, the edges rest: a filter that hides and shows the record
    // again never replays the draw.
    const timer = window.setTimeout(
      () => setEdgeDraw((d) => (d.draw ? { ...d, draw: false } : d)),
      motionMs("--motion-disclose", 200) + 120,
    );
    return () => window.clearTimeout(timer);
  }, [edgeDraw.draw]);

  return (
    <section
      id="benchmark-universe"
      className={`panel map-panel ${mode === "galaxy" ? "galaxy-map-panel" : ""}`}
      aria-label="Interactive capability map"
    >
      <div className="panel-header">
        <div>
          <span className="panel-kicker">Capability landscape</span>
          <h2 className="panel-title">The benchmark universe</h2>
        </div>
        <div
          className="segmented-control has-sliding-indicator"
          ref={modeSwitch}
          role="group"
          aria-label="Map visualization"
        >
          <button
            aria-pressed={mode === "galaxy"}
            onClick={() => choose("galaxy")}
          >
            Galaxy 3D
          </button>
          <button
            aria-pressed={mode === "network"}
            onClick={() => choose("network")}
          >
            Constellation
          </button>
          <button
            aria-pressed={mode === "treemap"}
            onClick={() => choose("treemap")}
          >
            Treemap
          </button>
        </div>
      </div>
      {mode === "galaxy" ? (
        <div
          className="ontology-map galaxy-map-viewport"
          data-mode-in={modeSwitched || undefined}
        >
          <VisualPanelBoundary
            fallbackLabel="Use the 2D map"
            onFallback={() => choose("treemap")}
          >
            <Suspense
              fallback={
                <div className="galaxy-loading" role="status">
                  <span className="galaxy-loading-orbit" aria-hidden="true" />
                  <strong>Mapping the benchmark galaxy</strong>
                  <span>
                    {items.length} catalog records · primary capability systems
                  </span>
                </div>
              }
            >
              <BenchmarkGalaxy
                items={items}
                selected={selected}
                domain={domain}
                onSelect={onSelect}
                onDomain={onDomain}
                emptyReason={emptyReason}
                onInspect={async (id) => {
                  const invoker =
                    document.activeElement instanceof HTMLElement
                      ? document.activeElement
                      : null;
                  onSelect(id);
                  if (document.fullscreenElement)
                    await document.exitFullscreen();
                  openInspector(invoker);
                }}
              />
            </Suspense>
          </VisualPanelBoundary>
        </div>
      ) : (
        <MapFigure
          mode={mode}
          items={items}
          selected={selected}
          onSelect={onSelect}
          onDomain={onDomain}
          emptyReason={emptyReason}
          filters={filters ?? emptyFilters}
          saved={saved ?? NO_SAVED}
          modeSwitched={modeSwitched}
          drawEdges={edgeDraw.draw}
        />
      )}
    </section>
  );
}

type Target = { id: string; x: number; y: number };

/** Arrow keys by position, Home and End by order: one tab stop per group. */
function nextTarget(
  event: KeyboardEvent,
  id: string,
  targets: Target[],
): Target | null | undefined {
  const current = targets.find((target) => target.id === id);
  if (!current) return undefined;
  if (event.key === "Home") return targets[0];
  if (event.key === "End") return targets[targets.length - 1];
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
    return undefined;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  const sign = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
  return (
    targets
      .filter(
        (target) =>
          target.id !== id &&
          (horizontal ? target.x - current.x : target.y - current.y) * sign >
            0.01,
      )
      .map((target) => ({
        target,
        distance:
          Math.hypot(target.x - current.x, target.y - current.y) +
          Math.abs(horizontal ? target.y - current.y : target.x - current.x) *
            0.6,
      }))
      .sort(
        (a, b) =>
          a.distance - b.distance || a.target.id.localeCompare(b.target.id),
      )[0]?.target ?? null
  );
}

type NodeApi = {
  select: (id: string) => void;
  key: (event: KeyboardEvent<SVGGElement>, id: string) => void;
  hover: (id: string) => void;
  focus: (id: string, visible: boolean) => void;
  blur: () => void;
  register: (key: string, element: SVGGElement | null) => void;
};

/**
 * One record's dot. Memoised on its own: a new selection or tab stop
 * re-renders the two records it concerns, not all 527, and the selected
 * dot keeps its place in the paint order (never raised).
 */
const MapNode = memo(function MapNode({
  b,
  isSelected,
  isTabStop,
  entering,
  helpId,
  api,
}: {
  b: Benchmark;
  isSelected: boolean;
  isTabStop: boolean;
  entering: boolean;
  helpId: string;
  api: { current: NodeApi };
}) {
  const slot = SLOTS.get(b.id)!;
  const reportOnly = b.verification_status === "report-only";
  const register = useCallback(
    (element: SVGGElement | null) =>
      api.current.register(`record:${b.id}`, element),
    [api, b.id],
  );
  return (
    <g
      className={`map-node${isSelected ? " is-selected" : ""}`}
      data-id={b.id}
      data-entering={entering || undefined}
      role="button"
      ref={register}
      tabIndex={isTabStop ? 0 : -1}
      aria-label={`Inspect ${b.name}`}
      aria-pressed={isSelected}
      aria-describedby={reportOnly ? `map-report-only ${helpId}` : helpId}
      onClick={() => api.current.select(b.id)}
      onKeyDown={(event) => api.current.key(event, b.id)}
      onMouseEnter={() => api.current.hover(b.id)}
      onMouseLeave={() => api.current.hover("")}
      onFocus={(event) =>
        api.current.focus(b.id, event.currentTarget.matches(":focus-visible"))
      }
      onBlur={() => api.current.blur()}
    >
      <circle className="map-hit" cx={slot.x} cy={slot.y} r="7" />
      <circle
        className={`map-dot${reportOnly ? " is-report-only" : ""}`}
        cx={slot.x}
        cy={slot.y}
        r={isSelected ? SELECTED_R : DOT_R}
      />
    </g>
  );
});

type DotGroupProps = {
  group: string;
  records: Benchmark[];
  /** The selected record and the tab stop, when they are in this group. */
  selected: string;
  tabStop: string;
  entering: Set<string>;
  helpId: string;
  api: { current: NodeApi };
};

/** One capability's dots, carrying its ink once. */
const DotGroup = memo(function DotGroup({
  group,
  records,
  selected,
  tabStop,
  entering,
  helpId,
  api,
}: DotGroupProps) {
  return (
    <g className="map-dots ev-ink" style={inkStyle(group)}>
      {records.map((b) => (
        <MapNode
          key={b.id}
          b={b}
          isSelected={selected === b.id}
          isTabStop={tabStop === b.id}
          entering={entering.has(b.id)}
          helpId={helpId}
          api={api}
        />
      ))}
    </g>
  );
});

/**
 * The dots, grouped by capability. Memoised by group: pointing at a dot
 * changes the readout, never this layer, and a new selection or tab stop
 * renders only the one or two groups it leaves and enters.
 */
const NodeLayer = memo(function NodeLayer({
  items,
  selected,
  tabStop,
  entering,
  helpId,
  api,
}: {
  items: Benchmark[];
  selected: string;
  tabStop: string | undefined;
  entering: Set<string>;
  helpId: string;
  api: { current: NodeApi };
}) {
  const byGroup = useMemo(() => {
    const grouped = new Map<string, Benchmark[]>();
    for (const b of items) {
      const group = groupOf(b);
      const records = grouped.get(group);
      if (records) records.push(b);
      else grouped.set(group, [b]);
    }
    return [...grouped];
  }, [items]);
  const selectedGroup = SLOTS.get(selected)?.group;
  const tabGroup = tabStop ? SLOTS.get(tabStop)?.group : undefined;
  return (
    <g className="map-nodes">
      {byGroup.map(([group, records]) => (
        <DotGroup
          key={group}
          group={group}
          records={records}
          selected={group === selectedGroup ? selected : ""}
          tabStop={group === tabGroup ? tabStop! : ""}
          entering={entering}
          helpId={helpId}
          api={api}
        />
      ))}
    </g>
  );
});

type FigureProps = {
  mode: "network" | "treemap";
  items: Benchmark[];
  selected: string;
  onSelect: (id: string) => void;
  onDomain: (id: string) => void;
  emptyReason: "watchlist" | "filters";
  filters: Filters;
  saved: string[];
  modeSwitched: boolean;
  drawEdges: boolean;
};

type LabelBox = { id: string; x: number; y: number; width: number };
type TileText = TreemapText & { id: string };

/**
 * The 2D figure: the count kicker piercing the frame's top rule (A8), the
 * plot, and a caption whose first child is the selection plate crossing
 * the frame's bottom seam (A9). Nothing is laid over the plot itself.
 */
function MapFigure({
  mode,
  items,
  selected,
  onSelect,
  onDomain,
  emptyReason,
  filters,
  saved,
  modeSwitched,
  drawEdges,
}: FigureProps) {
  const kickerId = useId();
  const helpId = useId();
  const empty = items.length === 0;
  // The count counts once, on the panel's first arrival. A figure mounted by
  // a switch from the galaxy, or a count returning after an empty view, is
  // inside a panel the reader has already seen, so its numeral starts at its
  // value (§3.2: arrival never replays). `from` is fixed for each stretch
  // the numeral is shown, so a later render never restarts it.
  const [kicker, setKicker] = useState(() => ({
    empty,
    from: modeSwitched ? items.length : 10,
  }));
  if (kicker.empty !== empty) setKicker({ empty, from: items.length });
  const maskBase = useId().replace(/:/g, "");
  const frameRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scratchRef = useRef<SVGTextElement>(null);
  const [k, setK] = useState(1);
  const [scrolls, setScrolls] = useState(false);
  const [hover, setHover] = useState("");
  const [keyboardRecord, setKeyboardRecord] = useState("");
  const [focusRecord, setFocusRecord] = useState("");
  const [rovingRecord, setRovingRecord] = useState(selected);
  const [rovingDomain, setRovingDomain] = useState("");
  const [rovingLabel, setRovingLabel] = useState("");
  const [indexed, setIndexed] = useState("");
  const targetRefs = useRef(new Map<string, SVGGElement>());
  const inView = hasAnyFilter(filters) || items.length !== catalog.length;
  const otherFilters = hasOtherFilters(filters);
  const assigned = useAssignedCounts(filters, saved);
  const selectedItem = selected ? byId.get(selected) : undefined;
  const selectedInView = items.some((b) => b.id === selected);

  // The plate swaps (a 200ms fade keyed by id) only for a selection made
  // while the figure is on screen; the one it opened with simply rests.
  const [openedWith] = useState(selected);
  const plateSwaps = selected !== openedWith;

  /* Entering dots fade in; leaving ones fade out as ghosts and unmount on a
     timer. Under reduced motion no ghost is drawn at all, so the old view
     never paints again, not even for the one frame a 0ms timer would leave
     it. Kept dots never move. */
  const reduced = useReducedMotion();
  const signature = useMemo(() => items.map((b) => b.id).join(" "), [items]);
  const [flux, setFlux] = useState(() => ({
    signature,
    ids: new Set(items.map((b) => b.id)),
    entering: new Set<string>(),
    leaving: new Set<string>(),
  }));
  if (flux.signature !== signature) {
    const ids = new Set(items.map((b) => b.id));
    setFlux({
      signature,
      ids,
      entering: new Set([...ids].filter((id) => !flux.ids.has(id))),
      leaving: reduced
        ? new Set<string>()
        : new Set([...flux.ids, ...flux.leaving].filter((id) => !ids.has(id))),
    });
  }
  useEffect(() => {
    if (!flux.leaving.size) return;
    const gone = flux.leaving;
    const timer = window.setTimeout(
      () =>
        setFlux((f) =>
          f.leaving === gone ? { ...f, leaving: new Set<string>() } : f,
        ),
      motionMs("--motion-ack", 110),
    );
    return () => window.clearTimeout(timer);
  }, [flux.leaving]);

  const groups = useMemo(() => groupsOf(items), [items]);
  const groupById = useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );

  /* EM-1: the frame reports the plot's drawn width. --map-k follows it, and
     below a 600px frame (the 760px scroller) the frame fades its edge and
     the caption says it scrolls, only while there is more to see. */
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const svg = svgRef.current;
    if (!frame || !svg) return;
    const edges = () => {
      frame.classList.toggle("is-scrolled-start", frame.scrollLeft > 4);
      frame.classList.toggle(
        "is-scrolled-end",
        frame.scrollLeft + frame.clientWidth >= frame.scrollWidth - 4,
      );
    };
    const update = () => {
      const width = parseFloat(getComputedStyle(svg).width);
      if (width > 0) {
        const next = Math.round(mapK(width) * 1000) / 1000;
        setK((prev) => (Math.abs(prev - next) > 0.002 ? next : prev));
      }
      const over = frame.scrollWidth > frame.clientWidth + 1;
      frame.toggleAttribute("data-scrolls", over);
      frame.classList.toggle("edge-fade-x", over);
      edges();
      setScrolls(over);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    observer.observe(svg);
    frame.addEventListener("scroll", edges, { passive: true });
    return () => {
      observer.disconnect();
      frame.removeEventListener("scroll", edges);
    };
  }, [mode]);

  /* Phones: the plate under the frame names the selected record, so the
     scroller brings its dot into view, centred, when the figure opens or
     starts to scroll, the mode changes, or a selection lands outside the
     visible part. With no selected record in view, a filter that leaves
     the visible part empty brings the records that remain into view (all
     of them centred when they fit, else from the first). A dot the reader
     can already see never moves it. */
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const svg = svgRef.current;
    if (!frame || !svg || mode !== "network" || !items.length) return;
    if (frame.scrollWidth <= frame.clientWidth + 1) return;
    const scale = svg.getBoundingClientRect().width / VIEW_W;
    const margin = 32;
    const seen = (x: number) =>
      x - margin >= frame.scrollLeft &&
      x + margin <= frame.scrollLeft + frame.clientWidth;
    const slot = selectedInView ? SLOTS.get(selected) : undefined;
    if (slot) {
      const x = slot.x * scale;
      if (!seen(x)) frame.scrollLeft = x - frame.clientWidth / 2;
      return;
    }
    const xs = items.map((b) => SLOTS.get(b.id)!.x * scale);
    if (xs.some(seen)) return;
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    frame.scrollLeft =
      hi - lo + 2 * margin <= frame.clientWidth
        ? (lo + hi) / 2 - frame.clientWidth / 2
        : lo - margin;
  }, [mode, selected, selectedInView, scrolls, items]);

  /* Labels: measured at the current k, so each one's rule matches its
     text and it is kept inside the plot. */
  const labelGroups = useMemo(() => {
    const shown = groups.filter((g) => g.count > 0);
    if (mode !== "network" || !selectedItem || !selectedInView) return shown;
    // A selection's secondary capabilities keep a label to land on, even
    // with no primary record in view.
    const extra = selectedItem.classification.domains
      .filter(
        (id) =>
          id !== selectedItem.classification.primaryDomain &&
          anchors[id] &&
          !shown.some((g) => g.id === id),
      )
      .map((id) => groupById.get(id))
      .filter((g): g is Group => Boolean(g));
    return [...shown, ...extra];
  }, [groups, groupById, mode, selectedItem, selectedInView]);
  const [labelWidths, setLabelWidths] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [tileText, setTileText] = useState<Map<string, TileText>>(
    () => new Map(),
  );
  const labelKey = labelGroups.map((g) => `${g.id}:${g.count}`).join(" ");
  const fontGeneration = useFontGeneration();
  useLayoutEffect(() => {
    const scratch = scratchRef.current;
    if (!scratch) return;
    const measure = (className: string, text: string) => {
      scratch.setAttribute("class", `map-measure ${className}`);
      scratch.textContent = text;
      return scratch.getComputedTextLength();
    };
    if (mode === "network") {
      const next = new Map<string, number>();
      for (const g of labelGroups) {
        // The name and its count are two sizes: measure each, plus the space.
        next.set(
          g.id,
          measure("map-label", `${g.shortLabel} `) +
            measure("map-count", String(g.count)),
        );
      }
      setLabelWidths((prev) =>
        [...next].every(([id, w]) => Math.abs((prev.get(id) ?? -9) - w) < 0.5)
          ? prev
          : next,
      );
    } else {
      const next = new Map<string, TileText>();
      for (const g of groups.filter((d) => d.count > 0))
        next.set(g.id, {
          id: g.id,
          nameWidth: measure("treemap-label", g.shortLabel),
          countWidth: measure("treemap-count", String(g.count)),
          keyWidth: measure("treemap-label treemap-key", String(g.count)),
          unitWidth: measure(
            "treemap-unit",
            g.count === 1 ? "primary record" : "primary records",
          ),
        });
      setTileText(next);
    }
    scratch.textContent = "";
  }, [mode, k, labelKey, groups, fontGeneration]);

  const labels: LabelBox[] = useMemo(
    () =>
      labelGroups.map((g) => {
        const width = labelWidths.get(g.id) ?? 0;
        const [ax] = anchors[g.id];
        const half = width / 2 + 8;
        return {
          id: g.id,
          x: round2(Math.min(VIEW_W - half, Math.max(half, ax))),
          y: round2(labelBaseline(g.id, k)),
          width,
        };
      }),
    [labelGroups, labelWidths, k],
  );
  // Reading order for Home and End.
  const labelTargets = useMemo(
    () =>
      [...labels]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((l) => ({ id: l.id, x: l.x, y: l.y })),
    [labels],
  );
  const labelTabStop = labels.some((l) => l.id === rovingLabel)
    ? rovingLabel
    : labelTargets[0]?.id;

  const recordTargets = useMemo(
    () =>
      items.map((b) => {
        const slot = SLOTS.get(b.id)!;
        return { id: b.id, x: slot.x, y: slot.y };
      }),
    [items],
  );
  const recordTabStop = items.some((b) => b.id === rovingRecord)
    ? rovingRecord
    : selectedInView
      ? selected
      : items[0]?.id;
  const preview = byId.get(hover) ?? byId.get(keyboardRecord);

  const tree = useMemo(() => {
    const present = groups.filter((g) => g.count > 0);
    if (!present.length) return [];
    const root = hierarchy<{
      name: string;
      value?: number;
      children?: { name: string; value: number }[];
    }>({
      name: "atlas",
      children: present.map((g) => ({ name: g.id, value: g.count })),
    })
      .sum((d) => d.value || 0)
      .sort((a, b) => (b.value || 0) - (a.value || 0));
    return treemap<{
      name: string;
      value?: number;
      children?: { name: string; value: number }[];
    }>()
      .size([VIEW_W, VIEW_H])
      .padding(5)
      .round(true)(root)
      .leaves();
  }, [groups]);
  const tiles = useMemo(
    () =>
      tree.map((n) => {
        const g = groupById.get(n.data.name)!;
        const w = n.x1 - n.x0;
        const h = n.y1 - n.y0;
        const text = tileText.get(g.id);
        const fit: TreemapFit = text
          ? treemapLabelFit({ w, h }, text, k)
          : "none";
        const pad = text ? treemapTextPad(w, text, fit, k) : 12 * k;
        return { g, x: n.x0, y: n.y0, w, h, fit, pad };
      }),
    [tree, groupById, tileText, k],
  );
  const treeTargets = useMemo(
    () =>
      tiles.map((t) => ({ id: t.g.id, x: t.x + t.w / 2, y: t.y + t.h / 2 })),
    [tiles],
  );
  const treeTabStop = treeTargets.some((n) => n.id === rovingDomain)
    ? rovingDomain
    : treeTargets[0]?.id;
  const indexedTiles = tiles.filter((t) => t.fit === "key" || t.fit === "none");

  const register = (key: string, element: SVGGElement | null) => {
    if (element) targetRefs.current.set(key, element);
    else targetRefs.current.delete(key);
  };
  /** Focus the next target, then bring it into view below the top bar. */
  const moveFocus = (
    event: KeyboardEvent<SVGGElement>,
    id: string,
    targets: Target[],
    kind: "record" | "domain" | "label",
  ) => {
    const next = nextTarget(event, id, targets);
    if (next === undefined) return;
    event.preventDefault();
    if (!next) return;
    if (kind === "record") setRovingRecord(next.id);
    else if (kind === "domain") setRovingDomain(next.id);
    else setRovingLabel(next.id);
    const element = targetRefs.current.get(`${kind}:${next.id}`);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: "instant",
    });
  };

  const api = useRef<NodeApi>(null!);
  api.current = {
    select: (id) => {
      setRovingRecord(id);
      onSelect(id);
    },
    key: (event, id) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setRovingRecord(id);
        onSelect(id);
      } else moveFocus(event, id, recordTargets, "record");
    },
    hover: setHover,
    focus: (id, visible) => {
      setRovingRecord(id);
      setKeyboardRecord(id);
      setFocusRecord(visible ? id : "");
      setHover("");
    },
    blur: () => {
      setKeyboardRecord("");
      setFocusRecord("");
    },
    register,
  };

  const selectedSlot = selectedInView ? SLOTS.get(selected) : undefined;
  const focusSlot = focusRecord ? SLOTS.get(focusRecord) : undefined;
  const secondary =
    mode === "network" && selectedItem && selectedSlot
      ? selectedItem.classification.domains.filter(
          (id) =>
            id !== selectedItem.classification.primaryDomain && anchors[id],
        )
      : [];
  /* Each edge ends 3 units off its target label's box (its side, or its
     foot from below), routed clear of every label's box and of other
     clusters' dots. Before the labels are measured (no width yet), an
     edge waits for them. */
  const secondaryKey = secondary.join(" ");
  const edgePaths = useMemo(() => {
    const paths = new Map<string, string>();
    if (!selectedSlot || !secondaryKey) return paths;
    if (labels.some((l) => l.width <= 0)) return paths;
    const boxes = labels.map((l) => labelBox(l, k));
    for (const id of secondaryKey.split(" ")) {
      const index = labels.findIndex((l) => l.id === id);
      if (index < 0) continue;
      paths.set(
        id,
        edgePath(selectedSlot, selectedSlot.group, boxes[index], boxes),
      );
    }
    return paths;
  }, [selectedSlot, secondaryKey, labels, k]);
  const kind = selectedItem?.kind ?? "";
  const primaryId = selectedItem?.classification.primaryDomain ?? "";
  const primaryLeaf =
    selectedItem?.classification.leaves.find((leaf) =>
      leaf.startsWith(`${primaryId}.`),
    ) ?? selectedItem?.classification.leaves[0];
  const path = selectedItem
    ? [
        "Capabilities",
        domainFor(primaryId)?.label ?? "Unresolved identity",
        ...(primaryLeaf ? [leafLabel(primaryLeaf)] : []),
      ].join(" › ")
    : "";
  const leavingItems = [...flux.leaving]
    .map((id) => byId.get(id))
    .filter((b): b is Benchmark => Boolean(b));

  return (
    <figure className="map-figure" data-mode={mode} aria-labelledby={kickerId}>
      <p id={kickerId} className="map-kicker">
        {!empty && (
          <CountValue
            as="span"
            className="map-kicker-figure"
            value={items.length}
            from={kicker.from}
            changes="swap"
          />
        )}
        <span className="map-kicker-words">
          {empty
            ? "No records in view"
            : `${items.length === 1 ? "record" : "records"}${inView ? " in view" : ""} · grouped by primary capability · ${mode === "network" ? "label" : "tile"} numbers count primary records`}
        </span>
      </p>
      <div
        key={mode}
        ref={frameRef}
        className="ontology-map"
        data-mode-in={modeSwitched || undefined}
        data-empty={empty || undefined}
      >
        <svg
          ref={svgRef}
          className="map-svg"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="group"
          aria-describedby={helpId}
          aria-label={
            mode === "network"
              ? `${plural(items.length, "catalog record", "catalog records")} grouped by primary capability. Select a capability label to filter, or a dot to inspect a record.`
              : `${plural(items.length, "catalog record", "catalog records")} as tiles by primary capability. Select a tile to filter the catalog.`
          }
          style={{ "--map-k": k } as CSSProperties}
        >
          <text ref={scratchRef} className="map-measure" aria-hidden="true" />
          {mode === "network" ? (
            <>
              <g className="map-halos" aria-hidden="true">
                {groups
                  .filter((g) => g.count > 0)
                  .map((g) => {
                    const box = GROUPS.get(g.id);
                    if (!box) return null;
                    const [x, y] = anchors[g.id];
                    return (
                      <ellipse
                        key={g.id}
                        className="map-halo ev-ink"
                        style={inkStyle(g.id)}
                        cx={x}
                        cy={y}
                        rx={box.rx}
                        ry={box.ry}
                      />
                    );
                  })}
              </g>
              {secondary.length > 0 && selectedSlot && (
                <g
                  key={selected}
                  className="relationship-edges ev-ink"
                  style={inkStyle(groupOf(selectedItem!))}
                  aria-hidden="true"
                  data-draw={drawEdges || undefined}
                  data-drawn-at-rest={!drawEdges || undefined}
                >
                  {secondary.map((id) => {
                    const d = edgePaths.get(id);
                    if (!d) return null;
                    const maskId = `${maskBase}-${selected}-${id}`;
                    return (
                      <g key={id}>
                        <mask
                          id={maskId}
                          maskUnits="userSpaceOnUse"
                          x="0"
                          y="0"
                          width={VIEW_W}
                          height={VIEW_H}
                        >
                          <path
                            className="relationship-edge-reveal"
                            d={d}
                            pathLength={1}
                          />
                        </mask>
                        <path
                          className="relationship-edge"
                          data-domain={id}
                          d={d}
                          mask={`url(#${maskId})`}
                        />
                      </g>
                    );
                  })}
                </g>
              )}
              <g className="map-rings" aria-hidden="true">
                {selectedSlot && (
                  <circle
                    className="map-selected-ring"
                    cx={selectedSlot.x}
                    cy={selectedSlot.y}
                    r={RING_R}
                  />
                )}
                {focusSlot && items.some((b) => b.id === focusRecord) && (
                  <circle
                    className="focus-ring"
                    cx={focusSlot.x}
                    cy={focusSlot.y}
                    r={RING_R}
                  />
                )}
              </g>
              {leavingItems.length > 0 && (
                <g className="map-ghosts" aria-hidden="true">
                  {leavingItems.map((b) => {
                    const slot = SLOTS.get(b.id)!;
                    return (
                      <circle
                        key={b.id}
                        className={`map-ghost ev-ink${b.verification_status === "report-only" ? " is-report-only" : ""}`}
                        data-leaving=""
                        style={inkStyle(slot.group)}
                        cx={slot.x}
                        cy={slot.y}
                        r={DOT_R}
                      />
                    );
                  })}
                </g>
              )}
              <NodeLayer
                items={items}
                selected={selected}
                tabStop={recordTabStop}
                entering={flux.entering}
                helpId={helpId}
                api={api}
              />
              <g className="map-labels">
                {labels.map((l) => {
                  const g = groupById.get(l.id)!;
                  const size = TYPE.label * k;
                  const top = -ASCENT * size;
                  const ruleY = DESCENT * size + 1;
                  const ringPad = RING_PAD;
                  return (
                    <g
                      key={l.id}
                      className={`cluster-label${secondary.includes(l.id) ? " is-secondary" : ""}`}
                      data-domain={l.id}
                      role="button"
                      ref={(element) => register(`label:${l.id}`, element)}
                      tabIndex={labelTabStop === l.id ? 0 : -1}
                      aria-label={exploreName(
                        g,
                        inView,
                        assigned(l.id),
                        otherFilters,
                      )}
                      aria-describedby={helpId}
                      transform={`translate(${l.x} ${l.y})`}
                      onFocus={() => setRovingLabel(l.id)}
                      onClick={() => onDomain(l.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onDomain(l.id);
                        } else moveFocus(e, l.id, labelTargets, "label");
                      }}
                    >
                      {l.width > 0 && (
                        <>
                          {/* The whole label is the control: a target at
                              least 24px tall, over the label's own ground. */}
                          <rect
                            className="map-label-hit"
                            x={round2(-l.width / 2 - ringPad)}
                            y={round2(top - ringPad)}
                            width={round2(l.width + 2 * ringPad)}
                            height={round2(ruleY + 2 - top + 2 * ringPad)}
                          />
                          <rect
                            className="map-label-ring"
                            x={round2(-l.width / 2 - ringPad)}
                            y={round2(top - ringPad)}
                            width={round2(l.width + 2 * ringPad)}
                            height={round2(ruleY + 2 - top + 2 * ringPad)}
                            rx="4"
                          />
                          <rect
                            className="focus-ring"
                            x={round2(-l.width / 2 - ringPad)}
                            y={round2(top - ringPad)}
                            width={round2(l.width + 2 * ringPad)}
                            height={round2(ruleY + 2 - top + 2 * ringPad)}
                            rx="4"
                          />
                          <rect
                            className="map-label-rule ev-ink"
                            style={inkStyle(l.id)}
                            x={round2(-l.width / 2)}
                            y={round2(ruleY)}
                            width={round2(l.width)}
                            height="2"
                          />
                        </>
                      )}
                      <text className="map-label" textAnchor="middle">
                        {g.shortLabel}
                        {" "}
                        <tspan className="map-count">{g.count}</tspan>
                      </text>
                    </g>
                  );
                })}
              </g>
            </>
          ) : (
            <g className="map-tiles">
              {tiles.map(({ g, x, y, w, h, fit, pad }) => {
                const name = TYPE.tileName * k;
                const count = TYPE.tileCount * k;
                const unit = TYPE.tileUnit * k;
                // 4k above the first box; treemapLabelFit keeps 4k below the last.
                const top = y + 4 * k;
                const nameBase = top + ASCENT * name;
                const countBase = nameBase + DESCENT * name + ASCENT * count;
                const unitBase = countBase + DESCENT * count + ASCENT * unit;
                return (
                  <g
                    key={g.id}
                    className="treemap-group"
                    data-domain={g.id}
                    data-fit={fit}
                    data-indexed={indexed === g.id || undefined}
                    ref={(element) => register(`domain:${g.id}`, element)}
                    tabIndex={treeTabStop === g.id ? 0 : -1}
                    role="button"
                    aria-describedby={helpId}
                    aria-label={exploreName(
                      g,
                      inView,
                      assigned(g.id),
                      otherFilters,
                    )}
                    onFocus={() => setRovingDomain(g.id)}
                    onClick={() => onDomain(g.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onDomain(g.id);
                      } else moveFocus(e, g.id, treeTargets, "domain");
                    }}
                  >
                    <rect
                      className={`treemap-tile ev-ink${g.id === UNRESOLVED ? " is-unresolved" : ""}`}
                      style={inkStyle(g.id)}
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      rx="3"
                    />
                    <rect
                      className="focus-ring"
                      x={x + 3}
                      y={y + 3}
                      width={Math.max(0, w - 6)}
                      height={Math.max(0, h - 6)}
                      rx="2"
                    />
                    {fit === "key" && (
                      <text
                        x={x + 6 * k}
                        y={round2(nameBase)}
                        className="treemap-label treemap-key"
                      >
                        {g.count}
                      </text>
                    )}
                    {(fit === "full" || fit === "count") && (
                      <>
                        <text
                          x={round2(x + pad)}
                          y={round2(nameBase)}
                          className="treemap-label"
                        >
                          {g.shortLabel}
                        </text>
                        <text
                          x={round2(x + pad)}
                          y={round2(countBase)}
                          className="treemap-count"
                        >
                          {g.count}
                        </text>
                      </>
                    )}
                    {fit === "full" && (
                      <text
                        x={round2(x + pad)}
                        y={round2(unitBase)}
                        className="treemap-unit"
                      >
                        {g.count === 1 ? "primary record" : "primary records"}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          )}
        </svg>
        {empty && (
          <div className="empty-state map-empty-state" role="status">
            {emptyReason === "watchlist" ? (
              <p>
                Your watchlist is empty. Save a record with the bookmark in its
                inspector.
              </p>
            ) : (
              <>
                <strong>No records in this view</strong>
                <p>Clear filters or choose another capability.</p>
              </>
            )}
          </div>
        )}
      </div>
      <figcaption className="map-caption">
        {selectedItem && !empty && (
          <div
            key={selectedItem.id}
            className="map-selection"
            data-id={selectedItem.id}
            data-swap={plateSwaps || undefined}
          >
            <p className="map-selection-name">{selectedItem.name}</p>
            <p className="map-selection-meta">
              <span>
                {kind} · {path}
                {!selectedInView && " · not in this view"}
              </span>
              <button
                type="button"
                className="text-button map-selection-open"
                onClick={(event) => openInspector(event.currentTarget)}
              >
                View record
              </button>
            </p>
          </div>
        )}
        {/* Silent while the view is empty: no plate names the record then. */}
        <p className="sr-only" role="status">
          {selectedItem && !empty
            ? `Selected: ${selectedItem.name}, ${kind}`
            : ""}
        </p>
        {scrolls && !empty && (
          <p className="map-scroll-hint">Scroll the map sideways</p>
        )}
        {!empty && (
          <div className="map-notes">
            <p className="map-readout" aria-hidden="true">
              {preview
                ? `${preview.name} · ${preview.kind}`
                : mode === "network"
                  ? "Point at a dot or use the arrow keys to preview a record"
                  : "Choose a tile to show its capability in the catalog"}
            </p>
            <p className="map-caveat">
              {mode === "network"
                ? "Position is schematic: distance does not measure similarity."
                : "Area counts primary records; tile position carries no meaning."}
            </p>
            <p className="map-legend">
              {mode === "network"
                ? "1 dot = 1 catalog record · ring = report-only record · dashed line = also assigned to another capability"
                : "1 tile = 1 primary capability · the unresolved tile holds records with no capability assigned"}
            </p>
            <ZeroPrimary items={items} className="map-zero" />
          </div>
        )}
        {mode === "treemap" && indexedTiles.length > 0 && (
          <div className="treemap-index-block">
            <p className="treemap-index-title">Tiles too small to name</p>
            <ol className="treemap-index">
              {indexedTiles.map(({ g }) => (
                <li key={g.id}>
                  <button
                    type="button"
                    data-domain={g.id}
                    onClick={() => onDomain(g.id)}
                    onMouseEnter={() => setIndexed(g.id)}
                    onMouseLeave={() => setIndexed("")}
                    onFocus={() => setIndexed(g.id)}
                    onBlur={() => setIndexed("")}
                  >
                    <span
                      className="treemap-index-key ev-ink"
                      style={inkStyle(g.id)}
                      aria-hidden="true"
                    />
                    {g.label} ·{" "}
                    {plural(g.count, "primary record", "primary records")}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
        <p id="map-report-only" className="sr-only">
          Report-only record: no public reference established.
        </p>
        <p id={helpId} className="sr-only">
          Use arrow keys to move between records, capability labels or treemap
          tiles. Home and End move to the first and last. Enter or Space opens
          the focused record or capability. Tab moves from the records to the
          capability labels and on. Focus previews a record without changing the
          selection. The dots are small; every record is also a row in the
          catalog table below, which is the full-size way to reach it.
        </p>
      </figcaption>
    </figure>
  );
}

export function MiniDomainBars({
  items,
  onDomain,
  filters,
  saved,
}: {
  items: Benchmark[];
  onDomain: (id: string) => void;
  /** The reader's filters and watchlist, to count records under the other filters. */
  filters?: Filters;
  saved?: string[];
}) {
  const active = filters ?? emptyFilters;
  const assigned = useAssignedCounts(active, saved ?? NO_SAVED);
  const filtered = hasAnyFilter(active) || items.length !== catalog.length;
  const otherFilters = hasOtherFilters(active);
  // Primary assignments partition the records in view: every capability
  // with a primary record, then Unresolved, so the rows sum to the view.
  const unresolved = items.filter((b) => groupOf(b) === UNRESOLVED).length;
  const rows = [
    ...domainCounts(items, true)
      .sort((a, b) => b.count - a.count)
      .filter((d) => d.count > 0),
    ...(unresolved
      ? [
          {
            id: UNRESOLVED,
            label: "Unresolved identity",
            shortLabel: "Unresolved",
            count: unresolved,
          },
        ]
      : []),
  ];
  const max = Math.max(1, ...rows.map((d) => d.count));
  const list = useRef<HTMLDivElement>(null);
  // When filtering reorders the domains, each row glides to its new rank
  // by domain id instead of another domain's row taking its place.
  useFlip(list, rows.map((d) => d.id).join(" "), SETTLING_ROWS);
  // Bar lengths are relative to the largest domain. When that reference
  // changes, the bars take their new lengths at once: a glide would pass
  // through lengths that belong to neither scale. Counts on the same scale
  // still glide.
  const scale = useRef(max);
  const rescaled = scale.current !== max;
  useEffect(() => {
    scale.current = max;
  });
  return (
    <>
      <div
        className="mini-domain-bars"
        ref={list}
        data-rescaled={rescaled || undefined}
      >
        {rows.map((d) => {
          const m = assigned(d.id);
          const isUnresolved = d.id === UNRESOLVED;
          return (
            <button
              key={d.id}
              data-flip={d.id}
              className="mini-row"
              onClick={() => onDomain(d.id)}
              aria-label={`${d.label}: ${plural(d.count, "primary record", "primary records")}${
                isUnresolved ? ", no capability assigned" : ""
              }. Explore ${opensWords(m, otherFilters, d)}.`}
            >
              <span className="mini-row-label">{d.shortLabel}</span>
              <span className="mini-bar-track">
                <span
                  className={isUnresolved ? "is-unresolved" : "ev-ink"}
                  style={
                    {
                      width: `${(d.count / max) * 100}%`,
                      "--ev-ink": domainColor(d.id),
                    } as CSSProperties
                  }
                />
              </span>
              <strong className="mini-row-count">{d.count} primary</strong>
              {isUnresolved ? (
                <span className="mini-row-assigned">
                  no capability assigned
                </span>
              ) : (
                !filtered && (
                  <span className="mini-row-assigned">
                    {m} assigned in catalog
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>
      <ZeroPrimary items={items} className="mini-domain-zero" />
    </>
  );
}

export function DomainLegend({ onDomain }: { onDomain: (id: string) => void }) {
  return (
    <div className="map-legend">
      {domains.map((d) => (
        <button
          key={d.id}
          className="legend-item"
          onClick={() => onDomain(d.id)}
        >
          <span
            className="legend-dot ev-ink"
            style={
              {
                "--ev-ink": domainColor(d.id),
                background: "var(--ev-ink-drawn)",
              } as CSSProperties
            }
          />
          {d.shortLabel}
        </button>
      ))}
    </div>
  );
}
