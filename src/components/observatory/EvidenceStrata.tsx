import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactElement } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers3,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { downloadFile } from "../../lib/catalog";
import {
  frontierModelById,
  providerColor,
  scoreCsv,
  scoreObservations,
  scoreSources,
} from "../../lib/modelScores";
import type { ScoreObservation, ScoreSource } from "../../lib/modelScores";
import { cellState, cellStateLabel, countScale } from "../../lib/cohort";
import { formatDay } from "../../lib/modelCardLayout";
import { cardInputs } from "../../lib/modelCardData";
import { motionMs, REPLAY_STEP_MS, useReducedMotion } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import "./strata.css";

/*
 * Publication strata: one voxel per acquired score cell, sixteen to a layer,
 * one column per report in publication order. Height counts cells and says
 * so; it never measures a model. The ink is neutral, because a report holds
 * many providers' models and a column coloured by one of them would claim
 * the report for it. The four kinds of cell keep their own glyphs.
 */

/** What a report printed for a cell, in the words the Model Card uses. */
type Kind =
  | "numeric"
  | "not-reported"
  | "plotted-without-number"
  | "not-applicable";
const KINDS: Kind[] = [
  "numeric",
  "not-reported",
  "plotted-without-number",
  "not-applicable",
];
const KIND_WORDS: Record<Kind, string> = {
  numeric: "Numeric",
  "not-reported": "Not reported",
  "plotted-without-number": "Plotted without a number",
  "not-applicable": "Not applicable",
};
const kindOf = (row: ScoreObservation): Kind => {
  const state = cellState(row);
  return state === "unlabeled-chart-point" ? "plotted-without-number" : state;
};

/** One layer of a column is a 4 × 4 footprint. */
const LAYER = 16;

interface Report {
  index: number;
  source: ScoreSource;
  rows: ScoreObservation[];
  kinds: Kind[];
  counts: Record<Kind, number>;
  /** Not-applicable cells by the report's own words ("N/A (max 256K)"). */
  notApplicable: [string, number][];
  missing: number;
  layers: number;
  date: string | null;
  day: string | null;
  month: string | null;
  publisher: string | null;
  providers: string[];
}

const reports: Report[] = [...scoreSources]
  .sort(
    (a, b) =>
      (a.publishedAt || "9999").localeCompare(b.publishedAt || "9999") ||
      a.id.localeCompare(b.id),
  )
  .map((source, index) => {
    const rows = scoreObservations.filter((o) => o.sourceId === source.id);
    const kinds = rows.map(kindOf);
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<
      Kind,
      number
    >;
    const notApplicable = new Map<string, number>();
    rows.forEach((row, i) => {
      counts[kinds[i]] += 1;
      if (kinds[i] === "not-applicable") {
        const words = cellStateLabel("not-applicable", row.displayValue);
        notApplicable.set(words, (notApplicable.get(words) ?? 0) + 1);
      }
    });
    const date = source.publishedAt ? formatDay(source.publishedAt) : null;
    return {
      index,
      source,
      rows,
      kinds,
      counts,
      notApplicable: [...notApplicable],
      missing: rows.length - counts.numeric,
      layers: Math.ceil(rows.length / LAYER),
      date,
      // "10 Sep": the year is printed once, in the caption's date range.
      day: date ? date.split(" ")[0] : null,
      month: date ? date.split(" ")[1] : null,
      publisher: cardInputs.curation.sourcePublishers[source.id] ?? null,
      providers: [
        ...new Set(
          rows.map(
            (r) => frontierModelById.get(r.modelId)?.provider || "Unknown",
          ),
        ),
      ],
    };
  });
const total = reports.length;
const dated = reports.filter((r) => r.date).length;
const datedRange =
  dated > 0
    ? dated > 1
      ? `${reports[0].date} to ${reports[dated - 1].date}`
      : reports[0].date
    : null;

/** "31 without a number: 31 not reported" — every kind in its own words. */
function splitLine(report: Report) {
  const parts: [Kind, string][] = [];
  if (report.counts["not-reported"])
    parts.push([
      "not-reported",
      `${report.counts["not-reported"]} not reported`,
    ]);
  if (report.counts["plotted-without-number"])
    parts.push([
      "plotted-without-number",
      `${report.counts["plotted-without-number"]} plotted without a number`,
    ]);
  for (const [words, n] of report.notApplicable)
    parts.push(["not-applicable", `${n} ${words}`]);
  return parts;
}

/** The report list's accessible name: the whole row in one sentence. */
function reportName(report: Report) {
  const head = `Report ${report.index + 1}, ${report.source.name}, ${report.date ?? "Undated"}`;
  if (!report.rows.length) return `${head}: no score cells acquired`;
  return `${head}: ${report.rows.length} cells, ${report.counts.numeric} numeric, ${report.missing} without a number`;
}

/* ---- Geometry ----------------------------------------------------------
   A voxel is one honeycomb cell seen from above its corner: a six-sided lid
   in a slot 8 × 4 units and faces 5 tall. Cell i of a report sits at x = i mod 4, z = ⌊i / 4⌋ mod 4 in layer
   ⌊i / 16⌋, drawn back to front so nearer voxels cover farther ones. A
   column's footprint spans −12…20 around its origin (32 units, centred on
   +4); its ground diamond, the plinth, runs from the back corner (+3) to the
   front corner (+19). A unit is 1px, or more on a plot wide enough to hold
   larger voxels (in eighths, so a voxel stays a whole number of pixels, up
   to 2px), so a wide screen gets a larger chart, not a thin strip of small
   towers.

   Everything in the plot hangs from y0, the head's zero: the line through
   every plinth's back corner, so a column of L layers tops out at its cell
   count on the head (within one pitch). The baseline under the front corners
   sits 16 units lower. y0 sits just low enough to leave room for the head's
   top tick, so "Expand layers" grows the chart downward: the top tick stays
   where it is while the floor, the labels and the layers glide down. */
const VOXEL_TOP = "M1.33 0L2.67 -2H5.33L6.67 0L5.33 2H2.67Z";
const VOXEL_LEFT = "M2.67 2H5.33V7H2.67Z";
const VOXEL_RIGHT = "M1.33 0L2.67 2V7L1.33 5ZM6.67 0L5.33 2V7L6.67 5Z";
/* Not applicable: a slash at 45° from the left face across the whole lid.
   The prism's own edges run at ±27° or upright, so the slash never reads as
   one more edge of a hollow cell, and a cell at the back of a top layer,
   whose faces are hidden, still shows it on its lid. Drawn 1.5 units wide
   with square ends that stay inside the cell, so it reads as a bar, not a
   speck, at the smallest voxel. */
const VOXEL_SLASH = "M1.4 2.7L5 -0.9";
const PLINTH = "M4 3L20 11L4 19L-12 11Z";
/** Layer pitch in voxel units: stacked, and pulled apart by "Expand layers".
    The plot hands both to strata.css (PITCH_VARS), which lifts each layer
    group by them, so the drawing and the head share one pair of numbers. */
const PITCH = { stacked: 5.2, expanded: 7.2 };
/* Set once on the plot's scroller and never changed, so they cost no
   restyle; the section's is-expanded class picks which one the layers use. */
const PITCH_VARS = {
  "--strata-pitch-stacked": `${PITCH.stacked}px`,
  "--strata-pitch-expanded": `${PITCH.expanded}px`,
} as CSSProperties;
/** Room above the head's top tick for its label. */
const TOP = 12;
/** From a plinth's back corner (the head's zero) to its front corner. */
const FLOOR = 16;
/** Below the baseline: the day, its month, then the column's cell count. */
const DAY_Y = 20;
const MONTH_Y = 34;
const COUNT_Y = 54;
const FOOT_H = 62;
/** Head lane, left of the plot and outside its scroller. */
const LANE = 48;
/** The plot's floor: with the lane, the chart never renders below 860px. */
const PLOT_MIN = 860 - LANE;
const PAD_LEFT = 14;
const PAD_RIGHT = 12;
const HALF_FOOT = 16;
const BREAK = dated > 0 && dated < total ? 24 : 0;
/** The widest slot, in voxel units: past it, columns stop spreading apart. */
const SPACING_MAX = 72;
/** The largest voxel unit, and the clear ground every unit keeps between two
    footprints. */
const UNIT_MAX = 2;
const GAP_MIN = 10;

const scale = countScale(Math.max(0, ...reports.map((r) => r.rows.length)));
const HEAD_LAYERS = scale.max / LAYER;

function plotLayout(available: number) {
  const width = Math.max(PLOT_MIN, Math.floor(available));
  const fixed = PAD_LEFT + BREAK + PAD_RIGHT;
  // The largest unit at which every footprint and the clear ground between
  // them fit, in eighths: a voxel 8 units wide stays a whole number of px.
  const fit = (width - fixed - (total - 1) * GAP_MIN) / (2 * HALF_FOOT * total);
  const s = Math.min(UNIT_MAX, Math.max(1, Math.floor(fit * 8) / 8));
  const half = HALF_FOOT * s;
  const room = width - fixed - 2 * half;
  const spacing = Math.min(SPACING_MAX * s, room / Math.max(1, total - 1));
  const x = reports.map(
    (_, i) => PAD_LEFT + half + i * spacing + (i >= dated ? BREAK : 0),
  );
  return { width, s, spacing, x };
}

/** The plot's vertical frame for a voxel unit and a layer pitch. */
function plotFrame(s: number, pitchUnits: number) {
  // Rounded to the hundredth it is exact (a pitch times an eighth), and the
  // head can print it without float noise.
  const pitch = Math.round(pitchUnits * s * 100) / 100;
  const y0 = Math.round((TOP + HEAD_LAYERS * pitch) * 100) / 100;
  const base = FLOOR * s;
  return { pitch, y0, base, height: y0 + base + FOOT_H };
}

/**
 * The floor the columns stand on, from x1 to x2 and `depth` deep: its back
 * edge is the head's zero, its front edge the baseline. An outer end comes
 * to a point at mid-depth, as every plinth does, so the band reads as ground
 * receding from the baseline back to zero rather than a strip below it; an
 * end at the ≈ break is cut square.
 */
function floorPath(
  x1: number,
  x2: number,
  depth: number,
  pointed: { left: boolean; right: boolean },
) {
  const mid = depth / 2;
  const points = [
    ...(pointed.left
      ? [
          [x1, mid],
          [x1 + depth, 0],
        ]
      : [
          [x1, depth],
          [x1, 0],
        ]),
    ...(pointed.right
      ? [
          [x2 - depth, 0],
          [x2, mid],
          [x2 - depth, depth],
        ]
      : [
          [x2, 0],
          [x2, depth],
        ]),
    ...(pointed.left ? [[x1 + depth, depth]] : []),
  ];
  return `M${points.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
}

/** The top of a column's drawing in voxel units, relative to its origin. */
const columnTop = (report: Report, pitchUnits: number) =>
  report.rows.length ? -2 - (report.layers - 1) * pitchUnits : 3;

/** One cell glyph at legend size, drawn with the chart's own classes. */
function CellGlyph({ kind }: { kind: Kind }) {
  return (
    <svg
      className="strata-glyph"
      data-state={kind}
      width="14"
      height="14"
      viewBox="-1 -3 10 11"
      aria-hidden="true"
      focusable="false"
    >
      <path d={VOXEL_TOP} className="voxel-top" />
      <path d={VOXEL_LEFT} className="voxel-left" />
      <path d={VOXEL_RIGHT} className="voxel-right" />
      {kind === "not-applicable" && (
        <path d={VOXEL_SLASH} className="voxel-slash" />
      )}
    </svg>
  );
}

/** One whole layer, drawn at the chart's own size: sixteen cells. */
function LayerGlyph() {
  return (
    <svg
      className="strata-layer-glyph"
      width="34"
      height="22"
      viewBox="-13 -3 34 22"
      aria-hidden="true"
      focusable="false"
    >
      {Array.from({ length: LAYER }, (_, i) => {
        const x = i % 4;
        const z = Math.floor(i / 4);
        return (
          <g
            key={i}
            className="strata-glyph-cell"
            data-state="numeric"
            transform={`translate(${(x - z) * 4},${(x + z) * 2})`}
          >
            <path d={VOXEL_TOP} className="voxel-top" />
            <path d={VOXEL_LEFT} className="voxel-left" />
            <path d={VOXEL_RIGHT} className="voxel-right" />
          </g>
        );
      })}
    </svg>
  );
}

/* Static elements are built once: React skips an element it has already
   rendered, so a selection or a replay step never rebuilds them. */
const GLYPHS = Object.fromEntries(
  KINDS.map((kind) => [kind, <CellGlyph key={kind} kind={kind} />]),
) as Record<Kind, ReactElement>;
const LAYER_GLYPH = <LayerGlyph />;
const ICONS = {
  layers: <Layers3 size={16} />,
  play: <Play size={16} />,
  pause: <Pause size={16} />,
  showAll: <RotateCcw size={15} />,
  previous: <ChevronLeft size={15} />,
  next: <ChevronRight size={15} />,
  open: <ArrowUpRight size={15} />,
  download: <ArrowDownToLine size={15} />,
  external: <ArrowUpRight size={14} aria-hidden="true" />,
};

/** Every report's cells, built once and grouped by layer: a voxel's place in
    its layer never changes. */
const LAYER_CELLS: ReactElement[][][] = reports.map((report) => {
  const layers: ReactElement[][] = [];
  report.rows.forEach((row, ri) => {
    const cx = ri % 4;
    const cz = Math.floor(ri / 4) % 4;
    const layer = Math.floor(ri / LAYER);
    const kind = report.kinds[ri];
    (layers[layer] ??= []).push(
      <g
        key={row.id}
        className="strata-voxel"
        transform={`translate(${(cx - cz) * 4},${(cx + cz) * 2})`}
        data-observation-id={row.id}
        data-state={kind}
        data-missing={kind !== "numeric"}
      >
        <path d={VOXEL_TOP} className="voxel-top" />
        <path d={VOXEL_LEFT} className="voxel-left" />
        <path d={VOXEL_RIGHT} className="voxel-right" />
        {kind === "not-applicable" && (
          <path d={VOXEL_SLASH} className="voxel-slash" />
        )}
      </g>,
    );
  });
  return layers;
});

/**
 * A report's cells, back to front, on its plinth, one group per layer. Each
 * group knows only its layer number; strata.css turns it into a height from
 * the section's is-expanded class, so "Expand layers" restyles about 140
 * layer groups and re-renders none of this. The stack is one element per
 * report, built once, so a selection, a focus or a replay step never walks
 * into it either.
 */
function VoxelStack({ report }: { report: Report }) {
  return (
    <>
      <path className="strata-plinth" d={PLINTH} />
      {LAYER_CELLS[report.index].map((cells, layer) => (
        <g
          key={layer}
          className="strata-layer"
          style={{ "--layer": layer } as CSSProperties}
        >
          {cells}
        </g>
      ))}
    </>
  );
}
const STACKS = reports.map((report) => <VoxelStack report={report} />);

/**
 * A report's column. Memoised, so a replay step re-renders only the columns
 * whose state changed, not all 2,022 voxels.
 */
const StrataColumn = memo(function StrataColumn({
  report,
  x,
  spacing,
  s,
  pitch,
  y0,
  height,
  revealed,
  selected,
  focused,
  onPick,
}: {
  report: Report;
  x: number;
  spacing: number;
  /** The voxel unit in px. */
  s: number;
  /** Layer pitch in voxel units. */
  pitch: number;
  /** The head's zero and the chart's height, for the full-height hit area. */
  y0: number;
  height: number;
  revealed: boolean;
  selected: boolean;
  focused: boolean;
  onPick: (index: number) => void;
}) {
  // The column is drawn in the plot's stage, whose origin is the head's
  // zero: the plinth's back corner sits on it, its front corner on the
  // baseline 16 units lower.
  const base = FLOOR * s;
  const top = (columnTop(report, pitch) - 3) * s - 5;
  const bottom = base + 5;
  return (
    <g
      className={`strata-column${revealed ? " is-revealed" : ""}${selected ? " is-selected" : ""}${focused ? " is-focused" : ""}`}
      data-source-id={report.source.id}
      data-cells={report.rows.length}
      data-layers={report.layers}
      tabIndex={-1}
      onClick={() => onPick(report.index)}
    >
      <title>
        {report.source.name} · {report.rows.length} acquired cells ·{" "}
        {report.date ?? "Undated"}
      </title>
      <rect
        className="strata-hit"
        x={x - spacing / 2}
        y={-y0}
        width={spacing}
        height={height}
      />
      <g
        className="strata-voxels"
        transform={`translate(${x - 4 * s},${-3 * s})${s === 1 ? "" : ` scale(${s})`}`}
        aria-hidden="true"
      >
        {STACKS[report.index]}
      </g>
      {(selected || focused) && (
        <rect
          className="strata-outline"
          x={x - HALF_FOOT * s - 5}
          y={top}
          width={2 * HALF_FOOT * s + 10}
          height={bottom - top}
          rx="12"
          aria-hidden="true"
        />
      )}
      <line
        className="strata-slot-tick"
        x1={x}
        x2={x}
        y1={base}
        y2={base + 6}
      />
      {/* "10 Sep" in full under every dated column, the month under its
          day, so even a narrow slot never drops the month. */}
      {report.day && (
        <text
          className="strata-date-label"
          x={x}
          y={base + DAY_Y}
          textAnchor="middle"
        >
          <tspan>{report.day}</tspan>
          <tspan x={x} y={base + MONTH_Y}>
            {report.month}
          </tspan>
        </text>
      )}
      <text
        className="strata-count"
        x={x}
        y={base + COUNT_Y}
        textAnchor="middle"
      >
        {report.rows.length}
      </text>
    </g>
  );
});

export function EvidenceStrata({
  onSource,
}: {
  onSource: (source: string) => void;
}) {
  const [through, setThrough] = useState(total);
  const throughRef = useRef(total);
  throughRef.current = through;
  const [selectedId, setSelectedId] = useState(
    reports.filter((r) => r.date && r.rows.length > 0).at(-1)?.source.id ||
      reports[0]?.source.id ||
      "",
  );
  // The record whose details landed at once (a replay step or a scrub), not
  // with the swap fade. It is set together with the selection and kept while
  // that record stays mounted, so pausing or ending a replay never restarts
  // a fade on a record that has not changed.
  const [instantId, setInstantId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const [expanded, setExpanded] = useState(false);
  // Layers glide only when the reader expands or stacks them; a resize or
  // the first measurement redraws the plot at once.
  const [glide, setGlide] = useState(0);
  // The system preference or the dashboard's Motion switch: either stops the
  // replay and makes column scrolling immediate, live.
  const reduced = useReducedMotion();
  const section = useRef<HTMLElement>(null);
  const chartScroller = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(PLOT_MIN);
  const [revealRequest, setRevealRequest] = useState(0);
  const [visible, setVisible] = useState(false);
  const selected =
    reports.find((r) => r.source.id === selectedId) || reports[0];
  const selectedIndex = selected.index;
  const pitchUnits = expanded ? PITCH.expanded : PITCH.stacked;
  const plot = useMemo(() => plotLayout(available), [available]);
  const frame = plotFrame(plot.s, pitchUnits);
  const scrollable = available < PLOT_MIN - 0.5;
  const revealedCounts = useMemo(() => {
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<
      Kind,
      number
    >;
    for (const report of reports.slice(0, through))
      for (const kind of KINDS) counts[kind] += report.counts[kind];
    return counts;
  }, [through]);
  const revealedCells = KINDS.reduce((n, k) => n + revealedCounts[k], 0);
  const replaying = playing && visible && !reduced;

  // Reduce motion stops a running replay; the reports it had not reached yet
  // are shown at once rather than left waiting as ghosts.
  useEffect(() => {
    if (!reduced) return;
    if (playingRef.current) {
      throughRef.current = total;
      setThrough(total);
    }
    setPlaying(false);
  }, [reduced]);
  // The glide ends when the plot's stage arrives. A busy page can start it a
  // few frames late, so the timer only backs the event up: removing the
  // transitions early would cut a glide still in flight.
  useEffect(() => {
    if (!glide) return;
    const root = section.current;
    const done = (event: TransitionEvent) => {
      if (
        event.propertyName === "transform" &&
        event.target instanceof Element &&
        event.target.matches(".strata-svg > .strata-stage")
      )
        setGlide(0);
    };
    root?.addEventListener("transitionend", done);
    const timer = window.setTimeout(
      () => setGlide(0),
      motionMs("--motion-continuity", 340) + 1000,
    );
    return () => {
      root?.removeEventListener("transitionend", done);
      window.clearTimeout(timer);
    };
  }, [glide]);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    if (section.current) observer.observe(section.current);
    return () => observer.disconnect();
  }, []);
  // The plot is drawn 1:1 at the scroller's width (never below its floor),
  // so type keeps its size; a wide plot draws larger voxels and a narrow one
  // keeps its floor and scrolls.
  useLayoutEffect(() => {
    const scroller = chartScroller.current;
    if (!scroller) return;
    const measure = () => setAvailable(scroller.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);
  // One report per step, on the replay tick the timeline shares.
  useEffect(() => {
    if (!replaying) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const next = Math.min(total, throughRef.current + 1);
      const id = reports[Math.max(0, next - 1)].source.id;
      throughRef.current = next;
      setThrough(next);
      setInstantId(id);
      setSelectedId(id);
      if (next >= total) setPlaying(false);
    }, REPLAY_STEP_MS);
    return () => window.clearInterval(timer);
  }, [replaying]);

  /** Scrolls a report's column into the scroller's view when it is not. */
  const revealColumn = (id: string, animate: boolean) => {
    const scroller = chartScroller.current;
    if (!scroller) return;
    const column = [
      ...scroller.querySelectorAll<SVGGElement>(".strata-column"),
    ].find((element) => element.dataset.sourceId === id);
    if (!column) return;
    const viewport = scroller.getBoundingClientRect();
    const bounds = column.getBoundingClientRect();
    const left =
      bounds.left - viewport.left - scroller.clientLeft + scroller.scrollLeft;
    const right = left + bounds.width;
    const inset = Math.min(20, scroller.clientWidth / 10);
    if (
      left >= scroller.scrollLeft + inset &&
      right <= scroller.scrollLeft + scroller.clientWidth - inset
    )
      return;
    const destination = Math.max(
      0,
      Math.min(
        scroller.scrollWidth - scroller.clientWidth,
        (left + right - scroller.clientWidth) / 2,
      ),
    );
    scroller.scrollTo({
      left: destination,
      top: scroller.scrollTop,
      behavior: animate && !reduced ? "smooth" : "instant",
    });
  };
  const revealRef = useRef(revealColumn);
  revealRef.current = revealColumn;
  useEffect(() => {
    const scroller = chartScroller.current;
    if (!scroller) return;
    revealRef.current(selectedId, true);
    let width = scroller.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === scroller.clientWidth) return;
      width = scroller.clientWidth;
      revealRef.current(selectedId, false);
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selectedId, reduced, revealRequest, plot.spacing]);
  // A report focused in the list brings its column into view too, so the
  // outline that follows focus is never off-screen. Losing focus scrolls
  // nothing.
  useEffect(() => {
    if (focusedId) revealRef.current(focusedId, true);
  }, [focusedId]);

  const pick = (index: number) => {
    if (index < 0 || index >= total) return;
    const id = reports[index].source.id;
    // Another record swaps in with its fade; the same record stays as it is.
    setInstantId((current) => (current === id ? current : null));
    setSelectedId(id);
    setRevealRequest((request) => request + 1);
    setThrough((n) => Math.max(n, index + 1));
    setPlaying(false);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const onPick = useMemo(() => (index: number) => pickRef.current(index), []);
  const split = useMemo(() => splitLine(selected), [selected]);
  const undatedCount = total - dated;
  const breakX = BREAK > 0 ? (plot.x[dated - 1] + plot.x[dated]) / 2 : null;

  // The legend, the report list and the inspector are memoised on what
  // they show, so "Expand layers", a resize or a focus change re-renders
  // only the plot.
  const legend = useMemo(
    () => (
      <ul
        className="strata-legend"
        aria-label="Cell kinds in the revealed reports"
      >
        {KINDS.map((kind) => (
          <li key={kind} data-state={kind}>
            {GLYPHS[kind]}
            <span>{KIND_WORDS[kind]}</span>
            <b>{revealedCounts[kind].toLocaleString("en")}</b>
          </li>
        ))}
        <li className="strata-legend-layer">
          {LAYER_GLYPH}
          <span>1 layer = 16 cells</span>
        </li>
      </ul>
    ),
    [revealedCounts],
  );
  const reportList = useMemo(
    () => (
      <ul
        className="strata-report-list"
        aria-label="Source reports in publication order"
      >
        {reports.map((report) => (
          <li key={report.source.id}>
            <button
              aria-label={reportName(report)}
              aria-pressed={report.source.id === selectedId}
              onClick={() => onPick(report.index)}
              onFocus={() => setFocusedId(report.source.id)}
              onBlur={() =>
                setFocusedId((id) => (id === report.source.id ? null : id))
              }
            >
              <span className="strata-report-n" aria-hidden="true">
                [{report.index + 1}]
              </span>
              <span className="strata-report-name">
                {report.source.name}
                <small>{report.date ?? "Undated"}</small>
              </span>
              <span className="strata-report-cells">{report.rows.length}</span>
            </button>
          </li>
        ))}
      </ul>
    ),
    [selectedId, onPick],
  );
  const instant = instantId === selected.source.id;
  const inspector = useMemo(
    () => (
      <aside
        className="strata-inspector"
        aria-label="Selected publication details"
        data-swap={instant ? "instant" : undefined}
      >
        <span className="instrument-kicker">Selected publication</span>
        <div
          className="strata-publication-nav"
          role="group"
          aria-label="Browse publications"
        >
          <button
            type="button"
            aria-label="Previous publication"
            disabled={selectedIndex === 0}
            onClick={() => onPick(selectedIndex - 1)}
          >
            {ICONS.previous}
            <span>Previous</span>
          </button>
          <span
            className="strata-publication-index"
            aria-live="polite"
            aria-atomic="true"
          >
            {String(selectedIndex + 1).padStart(2, "0")} / {total}
          </span>
          <button
            type="button"
            aria-label="Next publication"
            disabled={selectedIndex === total - 1}
            onClick={() => onPick(selectedIndex + 1)}
          >
            <span>Next</span>
            {ICONS.next}
          </button>
        </div>
        {/* The publication's own text is keyed by its id and crossfades
            in (at once after a replay step or a scrub); the browse and
            export controls keep their place and focus. */}
        <div
          className="strata-provider-marks strata-swap"
          key={`marks-${selected.source.id}`}
        >
          {selected.providers.map((provider) => (
            <span
              key={provider}
              className="ev-ink"
              title={provider}
              style={
                {
                  "--ev-ink": providerColor(provider),
                  color: "var(--ev-ink-drawn)",
                } as CSSProperties
              }
            >
              <CompanyMark provider={provider} size={26} />
            </span>
          ))}
          {selected.publisher && (
            <span className="strata-publisher">
              Report by {selected.publisher}
            </span>
          )}
        </div>
        <h3 className="strata-swap" key={`name-${selected.source.id}`}>
          {selected.source.name}
        </h3>
        <span
          className="strata-date strata-swap"
          key={`date-${selected.source.id}`}
        >
          {selected.date ?? "Undated"}
        </span>
        <div
          className="strata-count-pair strata-swap"
          key={`counts-${selected.source.id}`}
        >
          <div>
            <strong>{selected.counts.numeric}</strong>
            <span>numeric values</span>
          </div>
          <div>
            <strong>{selected.missing}</strong>
            <span>without a number</span>
          </div>
        </div>
        {selected.rows.length > 0 && (
          <p
            className="strata-split strata-swap"
            key={`split-${selected.source.id}`}
          >
            {split.length ? (
              <>
                <span>{selected.missing} without a number:</span>
                {split.map(([kind, words], i) => (
                  // The separators are text for the reading order; the
                  // flex gap spaces them on screen.
                  <Fragment key={words}>
                    {i > 0 ? " · " : " "}
                    <span className="strata-split-part">
                      {GLYPHS[kind]}
                      {words}
                    </span>
                  </Fragment>
                ))}
              </>
            ) : (
              <span>Every acquired cell has a number.</span>
            )}
          </p>
        )}
        {selected.rows.length === 0 && (
          <p className="strata-no-cells">
            No score cells acquired. This source record remains in the
            collection.
          </p>
        )}
        <p
          className="strata-notes strata-swap"
          data-verbatim
          key={`notes-${selected.source.id}`}
        >
          {selected.source.notes}
        </p>
        <dl className="strata-swap" key={`facts-${selected.source.id}`}>
          <div>
            <dt>Captured</dt>
            <dd>{formatDay(selected.source.retrievedAt)}</dd>
          </div>
          <div>
            <dt>Model configurations</dt>
            <dd>{new Set(selected.rows.map((r) => r.modelId)).size}</dd>
          </div>
          <div>
            <dt>Evaluation variants</dt>
            <dd>{new Set(selected.rows.map((r) => r.benchmarkId)).size}</dd>
          </div>
        </dl>
        <button
          className="button primary"
          onClick={() => onSource(selected.source.id)}
        >
          Inspect exact scores
          {ICONS.open}
        </button>
        <button
          className="button"
          onClick={() =>
            downloadFile(
              `unibench-${selected.source.id}.csv`,
              scoreCsv(selected.rows),
              "text/csv;charset=utf-8",
            )
          }
        >
          {ICONS.download}
          Export report cells
        </button>
        <a
          className="strata-source-link"
          href={selected.source.url}
          target="_blank"
          rel="noreferrer"
        >
          Original source {ICONS.external}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </aside>
    ),
    [selected, split, instant, onPick, onSource],
  );

  return (
    <section
      className={`evidence-strata ${expanded ? "is-expanded" : ""}`}
      ref={section}
      aria-label="Evidence publication strata"
      data-motion={replaying ? "playing" : "paused"}
      data-glide={glide ? "" : undefined}
    >
      <header className="strata-header">
        <div>
          <span className="instrument-kicker">Evidence over time</span>
          <h2>Every observation leaves a trace.</h2>
          <p>
            One cell for each acquired score, sixteen to a layer, one
            column per report in publication order.
          </p>
        </div>
        <button
          className="button"
          onClick={() => {
            setGlide((n) => n + 1);
            setExpanded(!expanded);
          }}
          aria-pressed={expanded}
        >
          {ICONS.layers}
          {expanded ? "Stack layers" : "Expand layers"}
        </button>
      </header>
      {/* The figure (the readout and the plot) spans the whole section where
          it is wide enough, over the inspector's column, so the chart is
          drawn at poster scale; the legend, the replay and the report list
          share the row below it with the inspector. Narrower, the inspector
          keeps the right column beside both. */}
      <div className="strata-workspace">
        <div className="strata-stack">
          <div className="strata-figure">
            <div className="strata-readout">
              <span className="strata-head-words">
                cells acquired · a count, not a score
              </span>
              <span className="strata-tally">
                <span>
                  <strong>{through}</strong> of {total} reports
                </span>
                <span>
                  <strong>{revealedCells.toLocaleString("en")}</strong> score
                  cells
                </span>
              </span>
            </div>
            <div className="strata-plot">
              <svg
                className="strata-head"
                width={LANE}
                height={frame.height}
                style={{ height: frame.height }}
                data-scale-max={scale.max}
                data-direction="count"
                data-pitch={frame.pitch}
                data-zero={frame.y0}
                data-voxel-scale={plot.s}
                aria-hidden="true"
                focusable="false"
              >
                <g
                  className="strata-stage"
                  style={{ transform: `translateY(${frame.y0}px)` }}
                >
                  <rect
                    className="strata-head-line"
                    x="41.5"
                    width="1"
                    y={-HEAD_LAYERS * frame.pitch}
                    height={HEAD_LAYERS * frame.pitch}
                  />
                  {scale.ticks.map((tick) => (
                    <g
                      key={tick}
                      className="strata-head-tick"
                      data-tick={tick}
                      style={{
                        transform: `translateY(${(-tick / LAYER) * frame.pitch}px)`,
                      }}
                    >
                      <line x1="37" x2={LANE} y1="0" y2="0" />
                      <text x="33" y="0" dy="0.35em" textAnchor="end">
                        {tick.toLocaleString("en")}
                      </text>
                    </g>
                  ))}
                </g>
              </svg>
              <div
                className="strata-scroll"
                ref={chartScroller}
                style={PITCH_VARS}
                tabIndex={scrollable ? 0 : undefined}
                role="region"
                aria-label={
                  scrollable
                    ? "Publication cell chart, scroll horizontally for all reports"
                    : "Publication cell chart"
                }
              >
                <svg
                  className="strata-svg"
                  width={plot.width}
                  height={frame.height}
                  style={{ height: frame.height }}
                  role="img"
                  aria-label={`${revealedCells.toLocaleString("en")} acquired score cells across ${through} of ${total} reports, one cell per score, sixteen to a layer. Height counts cells, not model performance. The report list below names every report.`}
                >
                  {/* The stage's origin is the head's zero, so expanding the
                    layers moves this one group and the layers inside it. */}
                  <g
                    className="strata-stage"
                    style={{ transform: `translateY(${frame.y0}px)` }}
                  >
                    {/* The floor the columns stand on: its back edge is the
                      head's zero, its front edge the baseline. It is ground,
                      like the lines, and breaks where the dates stop. */}
                    {breakX === null ? (
                      <path
                        className="strata-floor"
                        d={floorPath(0, plot.width - 4, frame.base, {
                          left: true,
                          right: true,
                        })}
                      />
                    ) : (
                      <>
                        <path
                          className="strata-floor"
                          d={floorPath(0, breakX - 11, frame.base, {
                            left: true,
                            right: false,
                          })}
                        />
                        <path
                          className="strata-floor is-undated"
                          d={floorPath(
                            breakX + 11,
                            plot.width - 4,
                            frame.base,
                            { left: false, right: true },
                          )}
                        />
                      </>
                    )}
                    {/* Extension lines of the layer head: ground under the
                      columns. The zero line is the floor's back edge. */}
                    {scale.ticks.map((tick) => (
                      <line
                        key={tick}
                        className={`strata-ext${tick === 0 ? " is-zero" : ""}`}
                        x1="0"
                        x2={plot.width}
                        y1="0"
                        y2="0"
                        style={{
                          transform: `translateY(${(-tick / LAYER) * frame.pitch}px)`,
                        }}
                      />
                    ))}
                    {/* The baseline is the floor's front edge: it starts
                        where the floor's pointed ends meet the front. */}
                    {breakX === null ? (
                      <line
                        className="strata-baseline"
                        x1={frame.base}
                        x2={plot.width - 4 - frame.base}
                        y1={frame.base}
                        y2={frame.base}
                      />
                    ) : (
                      <>
                        <line
                          className="strata-baseline"
                          x1={frame.base}
                          x2={breakX - 11}
                          y1={frame.base}
                          y2={frame.base}
                        />
                        <text
                          className="strata-break"
                          x={breakX}
                          y={frame.base}
                          dy="0.32em"
                          textAnchor="middle"
                        >
                          ≈
                        </text>
                        <line
                          className="strata-baseline is-undated"
                          x1={breakX + 11}
                          x2={plot.width - 4 - frame.base}
                          y1={frame.base}
                          y2={frame.base}
                        />
                      </>
                    )}
                    {reports.map((report, i) => (
                      <StrataColumn
                        key={report.source.id}
                        report={report}
                        x={plot.x[i]}
                        spacing={plot.spacing}
                        s={plot.s}
                        pitch={pitchUnits}
                        y0={frame.y0}
                        height={frame.height}
                        revealed={i < through}
                        selected={report.source.id === selectedId}
                        focused={report.source.id === focusedId}
                        onPick={onPick}
                      />
                    ))}
                    {undatedCount > 0 && (
                      <text
                        className="strata-undated-label"
                        x={(plot.x[dated] + plot.x[total - 1]) / 2}
                        y={frame.base + DAY_Y}
                        textAnchor="middle"
                      >
                        Undated · {undatedCount}{" "}
                        {undatedCount === 1 ? "report" : "reports"}
                      </text>
                    )}
                  </g>
                </svg>
              </div>
            </div>
          </div>
          <div className="strata-main">
            {legend}
            <div className="strata-controls">
              <button
                className="icon-button"
                aria-label={
                  playing ? "Pause publication replay" : "Replay publications"
                }
                aria-describedby={reduced ? "strata-replay-state" : undefined}
                disabled={reduced}
                onClick={() => {
                  if (playing) {
                    setPlaying(false);
                    return;
                  }
                  // From the full view (or an empty one) a replay starts with
                  // the first report on screen and selected, never with an
                  // empty chart under the last selection.
                  if (through === total || through === 0) {
                    const first = reports[0].source.id;
                    throughRef.current = 1;
                    setThrough(1);
                    setInstantId(first);
                    setSelectedId(first);
                  }
                  setPlaying(true);
                }}
              >
                {playing ? ICONS.pause : ICONS.play}
              </button>
              <button
                className="icon-button"
                aria-label="Show all publications"
                onClick={() => {
                  setPlaying(false);
                  setThrough(total);
                }}
              >
                {ICONS.showAll}
              </button>
              <label className="strata-scrubber">
                <span className="sr-only">Publication replay position</span>
                <input
                  type="range"
                  min="0"
                  max={total}
                  step="1"
                  value={through}
                  aria-valuetext={`${through} of ${total} reports`}
                  style={
                    { "--fill": `${(through / total) * 100}%` } as CSSProperties
                  }
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setPlaying(false);
                    setThrough(n);
                    if (!n) return;
                    // The scrubber is direct manipulation: the record follows
                    // the thumb at once, with no fade per report passed.
                    const id = reports[n - 1].source.id;
                    setInstantId(id);
                    setSelectedId(id);
                  }}
                />
              </label>
              <span id="strata-replay-state" className="strata-replay-state">
                {reduced
                  ? "Replay is off while Reduce motion is on; step through the reports instead."
                  : replaying
                    ? "Replaying one report at a time"
                    : playing
                      ? "Replay waits while the chart is out of view"
                      : "Publication order"}
              </span>
            </div>
            {reportList}
          </div>
        </div>
        {inspector}
      </div>
      <div className="strata-caption">
        <p>
          Height counts acquired cells, not model performance. Columns follow
          publication order, one slot per report, so their spacing is ordinal,
          not time{datedRange ? ` (dated reports run from ${datedRange})` : ""}.
          {undatedCount > 0 &&
            " Reports without a publication date follow the ≈ break."}{" "}
          Model release dates are separate.
        </p>
      </div>
    </section>
  );
}
