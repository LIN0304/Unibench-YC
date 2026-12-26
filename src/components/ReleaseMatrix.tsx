import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, FocusEvent, RefObject } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Download,
  Info,
  Table2,
} from "lucide-react";
import type { Benchmark, Filters } from "../lib/catalog";
import { atlas, downloadFile, safeUrl } from "../lib/catalog";
import { countScale, positionOn } from "../lib/cohort";
import { formatDay } from "../lib/modelCardLayout";
import {
  motionMs,
  prefersReducedMotion,
  useSlidingIndicator,
} from "../lib/motion";
import {
  SELECTOR_DATELINE,
  SLOT_COUNT,
  assignSlots,
  capturedRecords,
  coverageBuckets,
  coverageCounts,
  coverageCsv,
  releaseCaptureState,
  reportDescription,
  reportsInDateOrder,
  scopeKicker,
  scopeMax,
  scopeSentence,
  scopeWords,
  selectorDateline,
} from "../lib/releaseCoverage";
import type {
  CaptureState,
  ReportEntry,
  SelectorDateline,
} from "../lib/releaseCoverage";
import { CountValue } from "./CountValue";
import { DimensionHead } from "./evidence/DimensionHead";
import { domainColor } from "./CapabilityMap";
import "./release-matrix.css";

/*
 * Report coverage: how many distinct catalog records each selected report
 * names, per capability domain. Every number is a count within one report
 * and one scope; nothing here adds, averages or ranks reports. A report
 * whose benchmarks never reached the catalog crosswalk is written in words
 * from its own record (releaseCaptureState), never drawn as zeros.
 *
 * The page never moves under the reader: each bar row reserves four slot
 * lanes, so choosing or dropping a report grows or retires only its own
 * bars; the count head is fixed per scope (over every captured report), so
 * a selection never rescales it. Only a new scope restages the chart.
 */

/** What each series slot draws in: tokens tuned per theme in release-matrix.css. */
const seriesInk = (slot: number) => `var(--series-${slot + 1})`;

/** The words a report without crosswalk rows carries on its chips and cells. */
const shortState = (capture: CaptureState) =>
  capture.state === "no-table"
    ? "No table"
    : capture.state === "not-in-crosswalk"
      ? "Not in crosswalk"
      : capture.state === "uncounted"
        ? "Not counted"
        : "";

/**
 * The selector's status line. It always holds one line, so the page below
 * never moves when the fourth report is chosen; it explains the disabled
 * options when four are selected.
 */
const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four"];
function statusLine(selected: number) {
  if (selected >= SLOT_COUNT)
    return "Four reports are selected. Deselect one to add another.";
  if (selected <= 0) return "No reports selected; choose up to four.";
  return `${NUMBER_WORDS[selected]} of up to four reports selected.`;
}

/* A no-break space before each "·", so wrapped words never start a line
   with the dot: it stays with the words it follows. */
const HEAD_WORDS = "distinct catalog records\u00a0· a count, not a ranking";
/* The dateline always counts each report over the whole catalog; when a
   filter scopes the chart below it, its words say so. */
const datelineWords = (scoped: boolean) =>
  scoped
    ? "captured records in the whole catalog\u00a0· a count, not a ranking"
    : "captured records\u00a0· a count, not a ranking";

/**
 * The block whose arrival is still growing this element's bars: a revealed
 * block not yet marked grown, or one still waiting to scroll in (its
 * animations wait paused on their first frame).
 */
const arrivalOf = (element: Element | null) =>
  element?.closest(".reveal-pending, .reveal-in:not([data-grown])") ?? null;

/**
 * The laid-out width of an element in whole pixels, kept current by a
 * ResizeObserver. It is measured before the first paint, so nothing is drawn
 * at a guessed width; offsetWidth, not the client rect, so an arrival that
 * is still scaling the block never skews it.
 */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.offsetWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * Which slot each selected report draws in, and which reports are arriving
 * or leaving. A report keeps its slot (and its colour) for as long as it is
 * selected; a new one takes the lowest free slot. A deselected report's bars
 * retire in place and unmount on a timer (never on an animation event, so
 * with Reduce motion they are simply gone); an added report's bars carry
 * data-entering while they grow.
 */
interface SlotTrack {
  key: string;
  slots: Map<string, number>;
  leaving: Map<string, number>;
  entering: Set<string>;
}

function useSlotTrack(
  names: string[],
  block: RefObject<HTMLElement | null>,
): SlotTrack {
  const key = names.join("\n");
  const [track, setTrack] = useState<SlotTrack>(() => ({
    key,
    slots: assignSlots(new Map(), names),
    leaving: new Map(),
    entering: new Set(),
  }));
  let current = track;
  if (track.key !== key) {
    const still = !prefersReducedMotion();
    // A report chosen again while it is still retiring returns to its slot.
    const previous = new Map(track.slots);
    for (const [name, slot] of track.leaving)
      if (names.includes(name)) previous.set(name, slot);
    const leaving = new Map(
      [...track.leaving].filter(([name]) => !names.includes(name)),
    );
    if (still)
      for (const [name, slot] of track.slots)
        if (!names.includes(name)) leaving.set(name, slot);
    const slots = assignSlots(previous, names, leaving.values());
    const taken = new Set(slots.values());
    for (const [name, slot] of [...leaving])
      if (taken.has(slot)) leaving.delete(name);
    const entering = new Set(
      still
        ? names.filter(
            (name) => !track.slots.has(name) || track.entering.has(name),
          )
        : [],
    );
    current = { key, slots, leaving, entering };
    setTrack(current);
  }
  useEffect(() => {
    if (!track.leaving.size) return;
    const timer = window.setTimeout(
      () => setTrack((t) => ({ ...t, leaving: new Map() })),
      motionMs("--motion-ack", 110),
    );
    return () => window.clearTimeout(timer);
  }, [track.leaving]);
  // The entering fills grow for 400ms. If the chart's own arrival is still
  // running (a report chosen just as the panel scrolled in), they keep
  // data-entering until that arrival is over: dropping it earlier would hand
  // them back to the arrival rule, which would take them to zero and grow
  // them a second time.
  useEffect(() => {
    if (!track.entering.size) return;
    let observer: MutationObserver | null = null;
    const settle = () => {
      const arriving = prefersReducedMotion() ? null : arrivalOf(block.current);
      if (!arriving) {
        observer?.disconnect();
        setTrack((t) => ({ ...t, entering: new Set() }));
        return;
      }
      if (observer) return;
      observer = new MutationObserver(settle);
      observer.observe(arriving, {
        attributes: true,
        attributeFilter: ["class", "data-grown"],
      });
    };
    const timer = window.setTimeout(settle, prefersReducedMotion() ? 0 : 400);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }, [track.entering, block]);
  return current;
}

type ReleaseProps = {
  items: Benchmark[];
  selectedReleases: string[];
  onToggleRelease: (name: string) => void;
  onCell: (release: string, domain: string) => void;
  /** The reader's catalog filters, which scope every count here. */
  filters: Filters;
  /** Records in the whole catalog, to name the scope against. */
  total: number;
  /** Clears the filters so the counts cover the whole catalog. */
  onShowAll: () => void;
  /** Opens a report's own cells in Model scores. */
  onOpenScores: (sourceId: string) => void;
};

export function ReleaseMatrix({
  items,
  selectedReleases,
  onToggleRelease,
  onCell,
  filters,
  total,
  onShowAll,
  onOpenScores,
}: ReleaseProps) {
  const uid = useId();
  const ids = {
    heading: `${uid}-heading`,
    scope: `${uid}-scope`,
    status: `${uid}-status`,
    name: (n: number) => `${uid}-name-${n}`,
    desc: (n: number) => `${uid}-desc-${n}`,
  };

  /* ---- Encoding: bars, or the matrix on a narrow panel ---------------- */
  const [chosen, setChosen] = useState<"bars" | "matrix" | null>(null);
  const [narrow, setNarrow] = useState(false);
  const mode = chosen ?? (narrow ? "matrix" : "bars");
  // After the reader switches encodings, the new one swaps in (a short
  // fade in place); the first encoding simply arrives with its panel.
  const [swapped, setSwapped] = useState(false);
  const choose = (next: "bars" | "matrix") => {
    if (next !== mode) setSwapped(true);
    setChosen(next);
  };
  const panel = useRef<HTMLDivElement>(null);
  // A phone opens on the table: the bars need a lane wider than a phone
  // leaves them. Measured once, at the first render; the reader's own
  // choice always wins afterwards.
  useLayoutEffect(() => {
    const width = panel.current?.offsetWidth ?? 0;
    if (width > 0 && width < 700) setNarrow(true);
  }, []);
  const encoding = useRef<HTMLDivElement>(null);
  useSlidingIndicator(encoding, 'button[aria-pressed="true"]', mode);

  /* ---- Reports, slots and colours -------------------------------------- */
  const entries = useMemo(() => reportsInDateOrder(), []);
  // The legend keeps a cell for each of the four slots, and each cell is as
  // tall as the tallest chip any report could put there (a hidden stack of
  // every report's chip): choosing or dropping a report never changes the
  // legend's height, so the rows below never move.
  const legendSizers = useMemo(
    () =>
      Array.from({ length: SLOT_COUNT }, (_, slot) => (
        <div
          key={`sizer-${slot}`}
          className="release-legend-sizer"
          data-slot={slot + 1}
          aria-hidden="true"
        >
          {entries.map((entry) => (
            <span key={entry.name}>
              <i />
              <LegendWords name={entry.name} capture={entry.capture} />
            </span>
          ))}
        </div>
      )),
    [entries],
  );
  const known = new Set(atlas.releases.map((release) => release.name));
  const selectedNames = selectedReleases
    .filter((name) => known.has(name))
    .slice(0, SLOT_COUNT);
  const track = useSlotTrack(selectedNames, panel);
  const slotOf = (name: string) =>
    track.slots.get(name) ?? track.leaving.get(name) ?? 0;
  const colorOf = (name: string) => seriesInk(slotOf(name));
  // Reports in slot order: the legend, the table columns, the source notes
  // and the CSV all read series 1 to 4 in the same order as the bars.
  const reports = [...track.slots]
    .sort((a, b) => a[1] - b[1])
    .map(([name]) => name);
  const lanes: { name: string; leaving: boolean }[] = Array.from(
    { length: SLOT_COUNT },
    () => ({ name: "", leaving: false }),
  );
  for (const [name, slot] of track.leaving)
    lanes[slot] = { name, leaving: true };
  for (const [name, slot] of track.slots)
    lanes[slot] = { name, leaving: false };
  const captureOf = (name: string) => releaseCaptureState(name);
  const uncounted = reports.filter(
    (name) => captureOf(name).state !== "captured",
  );

  /* ---- Counts, scale and scope ----------------------------------------- */
  const counts = useMemo(() => coverageCounts(items), [items]);
  const buckets = useMemo(() => coverageBuckets(items), [items]);
  const max = useMemo(() => scopeMax(items, counts), [items, counts]);
  const scale = useMemo(() => countScale(max), [max]);
  const countOf = (name: string, bucket: string) =>
    counts.get(name)?.get(bucket) ?? 0;
  const words = scopeWords(filters);
  const scopeText = scopeSentence(items.length, total, words);
  const kicker = scopeKicker(items.length, total, words);
  // The numeral counts up once, from 10, as the chart first arrives. A
  // numeral that returns after a scope written in words is inside a chart
  // the reader has already seen, so it starts at its value (arrival never
  // replays).
  const [figureFrom, setFigureFrom] = useState({
    shown: kicker.figure !== null,
    from: 10,
  });
  if (figureFrom.shown !== (kicker.figure !== null))
    setFigureFrom({
      shown: kicker.figure !== null,
      from: Number.MAX_SAFE_INTEGER,
    });
  // The header keeps the room of the last scoped form the chart has shown
  // (its words and the "Show all records" line), laid out beside the
  // widest numeral it can draw, the whole catalog's. So showing all
  // records, which widens the numeral (or brings it back after a count
  // written in words), writes shorter words and drops the button, never
  // changes the header's height and never moves the chart under it. A
  // chart that has never been scoped keeps only the room of its own words:
  // its scope cannot change while it is on screen (the filters live on
  // other views), so it needs no band for a scope it will not show.
  const scopedForm = (scope: string) =>
    scopeKicker(items.length, total, scope).words;
  const [reserve, setReserve] = useState<string | null>(() =>
    words ? scopedForm(words) : null,
  );
  if (words && reserve !== scopedForm(words)) setReserve(scopedForm(words));
  // "Show all records" removes itself, so focus moves to the scope it has
  // just rewritten (never to the page's body): a screen reader reads the
  // new count and the reader's next Tab continues from the chart.
  const scopeLine = useRef<HTMLSpanElement>(null);
  const focusScope = useRef(false);
  useEffect(() => {
    if (!focusScope.current || words) return;
    focusScope.current = false;
    scopeLine.current?.focus({ preventScroll: true });
  }, [words]);

  // A new scope is the only restage, and every new scope restages: every
  // fill re-grows once from its baseline, keyed on the scale and the scope
  // together, so a count never glides to its new length while its numeral
  // has already changed (a scope can change the counts and keep the same
  // scale). The head's labels cross-fade only when the scale itself
  // changes; the same labels stay put. Toggling a report never gets here,
  // because the scale covers every captured report in scope.
  const stage = `${scale.key} · ${scopeText}`;
  const [staged, setStaged] = useState({ scale: scale.key, stage });
  const [restaged, setRestaged] = useState<"scale" | "scope" | null>(null);
  if (staged.stage !== stage) {
    setRestaged(staged.scale !== scale.key ? "scale" : "scope");
    setStaged({ scale: scale.key, stage });
  }
  useEffect(() => {
    if (!restaged) return;
    const timer = window.setTimeout(() => setRestaged(null), 600);
    return () => window.clearTimeout(timer);
  }, [restaged, staged]);

  /* ---- The selector's width decides dateline or dated list ------------- */
  // The panel's width decides; the option list's is the dateline's own.
  const picker = useRef<HTMLDivElement>(null);
  const selector = useRef<HTMLDivElement>(null);
  const pickerWidth = useWidth(picker);
  const plotWidth = useWidth(selector);
  const wide = pickerWidth >= SELECTOR_DATELINE.minWidth && plotWidth > 0;
  const dateline = useMemo(
    () => (wide ? selectorDateline(plotWidth, entries) : null),
    [wide, plotWidth, entries],
  );
  const full = selectedNames.length >= SLOT_COUNT;

  /* ---- The table scrolls sideways only when its columns overflow ------- */
  // Only then is it a tab stop (the keyboard's way to scroll it); a table
  // that fits is read through its cells.
  const matrixScroll = useRef<HTMLDivElement>(null);
  const [sideways, setSideways] = useState(false);
  // How many report columns are cut by the scroller's edges at the current
  // scroll position, for the words that say the table scrolls (the edge
  // fade alone is not enough to say a column is off screen).
  const [cutColumns, setCutColumns] = useState(0);
  const remeasure = useRef<(() => void) | null>(null);
  const hasMatrix = mode === "matrix" && reports.length > 0;
  useLayoutEffect(() => {
    const element = matrixScroll.current;
    if (!hasMatrix || !element) {
      setSideways(false);
      setCutColumns(0);
      return;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      setSideways(element.scrollWidth > element.clientWidth + 1);
      // Layout offsets, not client rects: an arrival that is still scaling
      // the panel never skews them. The table sits at the scroller's origin.
      const from = element.scrollLeft - 1;
      const to = element.scrollLeft + element.clientWidth + 1;
      const heads = [
        ...element.querySelectorAll<HTMLElement>("thead th"),
      ].slice(1);
      setCutColumns(
        heads.filter(
          (head) =>
            head.offsetLeft < from || head.offsetLeft + head.offsetWidth > to,
        ).length,
      );
    };
    measure();
    remeasure.current = measure;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    element.addEventListener("scroll", schedule, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => {
      remeasure.current = null;
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", schedule);
      observer?.disconnect();
    };
  }, [hasMatrix]);
  // Short enough to fit two lines of the phone's domain column.
  const cue =
    cutColumns > 0
      ? `Scroll for ${cutColumns} more ${cutColumns === 1 ? "report" : "reports"}`
      : "Scroll back for domains";
  // The table keeps a column for each of the four slots, as the bars keep
  // four lanes: a report stays in its own column while it is selected, and a
  // free slot is ground (on a phone it folds to nothing, so the table never
  // scrolls for an empty column). The head row is as tall as the tallest
  // name any report could put there, from a hidden stack of every name at a
  // report column's width, so choosing a report never moves a row.
  const columns = lanes.map((lane) =>
    lane.name && !lane.leaving ? lane.name : "",
  );
  // A report chosen or dropped changes the columns in this same commit:
  // the words are counted again before the paint, not a resize later, so
  // they never show the previous selection's count on a busy page.
  const columnsKey = columns.join("\n");
  useLayoutEffect(() => {
    remeasure.current?.();
  }, [columnsKey]);
  const matrixTable = useRef<HTMLTableElement>(null);
  const matrixSizer = useMemo(
    () => (
      <span className="release-th-sizer" aria-hidden="true">
        {entries.map((entry) => (
          <span key={entry.name}>
            {entry.name}
            <span className="release-th-marker" />
          </span>
        ))}
      </span>
    ),
    [entries],
  );
  useLayoutEffect(() => {
    const table = matrixTable.current;
    if (!hasMatrix || !table) return;
    const measure = () => {
      const cells = [...(table.tBodies[0]?.rows[0]?.cells ?? [])].slice(1);
      const width = Math.max(
        0,
        ...cells.map((cell) => cell.getBoundingClientRect().width),
      );
      if (width > 0) table.style.setProperty("--rc-colw", `${width}px`);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => observer.disconnect();
  }, [hasMatrix]);
  // The table is taller than a phone's screen, so bringing it into view for
  // focus aligns whichever edge is nearer and can leave its top, with the
  // ring and the column heads, under the sticky top bar. On keyboard focus
  // its top settles just below the bar instead.
  const keepBelowBar = (event: FocusEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    if (event.target !== element || !element.matches(":focus-visible")) return;
    const settle = () => {
      const bar =
        document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
      const top = element.getBoundingClientRect().top;
      if (top < bar + 8)
        window.scrollBy({ top: top - bar - 8, behavior: "instant" });
    };
    settle();
    requestAnimationFrame(settle);
  };

  const exportCoverage = () =>
    downloadFile(
      "unibench-report-coverage.csv",
      coverageCsv({ buckets, counts, reports, scope: scopeText }),
      "text/csv;charset=utf-8",
    );

  const barName = (name: string, bucket: { label: string }, count: number) =>
    `${name}, ${bucket.label}: ${capturedRecords(count)}. Explore these records.`;

  return (
    <section className="release-view" aria-labelledby={ids.heading}>
      <div className="release-heading">
        <div>
          <h2 id={ids.heading} className="release-title">
            Report coverage by capability
          </h2>
          <p>
            Select up to four reports to compare their captured evaluation
            coverage.
          </p>
        </div>
        <button
          className="button small"
          disabled={!reports.length}
          onClick={exportCoverage}
        >
          <Download size={12} /> Export chart data
        </button>
      </div>

      <div
        className="panel release-picker"
        ref={picker}
        data-layout={wide ? "dateline" : "list"}
      >
        {dateline && (
          <ReportDateline
            layout={dateline}
            words={datelineWords(Boolean(words))}
            slotOf={(name) => track.slots.get(name)}
            full={full}
            onToggle={onToggleRelease}
          />
        )}
        <div
          className="release-selector"
          ref={selector}
          role="group"
          aria-label="Select reports to compare"
        >
          {entries.map((entry) => {
            const pressed = track.slots.has(entry.name);
            const state = shortState(entry.capture);
            return (
              <button
                key={entry.name}
                className={`release-option${pressed ? " selected" : ""}`}
                aria-pressed={pressed}
                aria-labelledby={ids.name(entry.number)}
                aria-describedby={ids.desc(entry.number)}
                disabled={!pressed && full}
                onClick={() => onToggleRelease(entry.name)}
              >
                <span
                  className="release-option-check"
                  style={
                    pressed
                      ? {
                          background: colorOf(entry.name),
                          borderColor: colorOf(entry.name),
                        }
                      : undefined
                  }
                >
                  {pressed && <Check size={12} strokeWidth={3} />}
                </span>
                <span className="release-option-text">
                  <span
                    className="release-option-name"
                    id={ids.name(entry.number)}
                  >
                    {entry.name}
                  </span>
                  <span className="release-option-meta">
                    <span className="release-option-n">[{entry.number}]</span>
                    <span>{entry.dateLabel}</span>
                    {state && (
                      <span className="release-option-state">{state}</span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="release-selector-status" role="status" id={ids.status}>
          {statusLine(selectedNames.length)}
        </p>
        <div hidden>
          {entries.map((entry) => (
            <span key={entry.name} id={ids.desc(entry.number)}>
              {reportDescription(entry)}
            </span>
          ))}
          <span id={ids.scope}>Scope: {scopeText}.</span>
        </div>
      </div>

      <div className="panel release-chart-panel" ref={panel}>
        {reports.length > 0 && (
          <div className="release-chart-legend">
            {reports.map((name) => (
              <span key={name} data-slot={slotOf(name) + 1}>
                <i style={{ background: colorOf(name) }} />
                <LegendWords name={name} capture={captureOf(name)} />
              </span>
            ))}
            {/* A free slot says so in its own cell, in plain words with no
                key (a hollow or dashed mark means a missing value here), so
                its empty lane in every row, and its empty column in the
                table, reads as a place kept for the next report. */}
            {columns.map((name, slot) =>
              name ? null : (
                <div
                  key={`free-${slot}`}
                  className="release-legend-free"
                  data-slot={slot + 1}
                  aria-hidden="true"
                >
                  Free slot
                </div>
              ),
            )}
            {legendSizers}
          </div>
        )}
        <div className="release-chart-header">
          {/* The chart's count of records in scope, always (A8): with no
              filter it is the whole catalog, so clearing a scope swaps the
              numeral and its words in place and nothing below moves. Two
              layers share one cell: a hidden room (the whole catalog's
              numeral beside the last scoped form) sets the height, and the
              live line sits at its foot. The live numeral keeps the width
              of its final value while it counts, so its words never
              slide. */}
          <div className="release-scope" data-scoped={words ? "" : undefined}>
            <span className="release-scope-room" aria-hidden="true">
              <span className="release-scope-numeral">
                {total.toLocaleString("en")}
              </span>
              <span className="release-scope-text">
                <span className="release-scope-reserve">
                  {reserve ?? kicker.words}
                </span>
                {reserve !== null && (
                  <span className="release-scope-all">Show all records</span>
                )}
              </span>
            </span>
            <span
              className="release-scope-line"
              ref={scopeLine}
              tabIndex={-1}
              role="group"
              aria-labelledby={ids.scope}
            >
              {kicker.figure !== null && (
                <span className="release-scope-numeral">
                  <span className="release-scope-sizer" aria-hidden="true">
                    {kicker.figure.toLocaleString("en")}
                  </span>
                  <CountValue
                    as="span"
                    className="release-scope-figure"
                    value={kicker.figure}
                    from={figureFrom.from}
                    changes="swap"
                  />
                </span>
              )}
              <span className="release-scope-text">
                <span className="release-scope-words">{kicker.words}</span>
                {words && (
                  <button
                    className="text-button release-scope-all"
                    onClick={() => {
                      focusScope.current = true;
                      onShowAll();
                    }}
                  >
                    Show all records
                  </button>
                )}
              </span>
            </span>
          </div>
          <div
            className="segmented-control has-sliding-indicator"
            ref={encoding}
            role="group"
            aria-label="Report coverage encoding"
          >
            <button
              aria-pressed={mode === "bars"}
              onClick={() => choose("bars")}
            >
              <BarChart3 size={12} /> Grouped bars
            </button>
            <button
              aria-pressed={mode === "matrix"}
              onClick={() => choose("matrix")}
            >
              <Table2 size={12} /> Matrix
            </button>
          </div>
        </div>
        <div className="release-plot">
          {!reports.length ? (
            <div className="empty-state">
              <BarChart3 size={28} />
              <strong>Select a report to begin.</strong>
              <p>
                Choose up to four reports above. Their coverage will share a
                common count scale.
              </p>
            </div>
          ) : mode === "bars" ? (
            <figure
              className="release-bars"
              data-swap={swapped || undefined}
              data-restaged={restaged || undefined}
              aria-label="Report coverage grouped bar chart"
            >
              <div
                className="release-bar-grid"
                style={
                  {
                    "--rc-ticks": scale.ticks.length,
                  } as CSSProperties
                }
              >
                <div className="release-bar-headrow">
                  <DimensionHead
                    key={scale.key}
                    scale={scale}
                    words={HEAD_WORDS}
                  />
                </div>
                <div className="release-bar-rows">
                  <div className="release-spine" aria-hidden="true">
                    {scale.ticks.map((tick) => (
                      <span
                        key={`${scale.key}-${tick}`}
                        style={{ left: `${positionOn(scale, tick) * 100}%` }}
                      />
                    ))}
                  </div>
                  {buckets.map((bucket, row) => (
                    <div className="release-bar-row" key={bucket.id}>
                      <span className="release-domain-label">
                        <i
                          className="ev-ink"
                          style={
                            {
                              "--ev-ink": domainColor(bucket.id),
                            } as CSSProperties
                          }
                        />
                        {bucket.shortLabel}
                      </span>
                      <div className="release-bar-group">
                        {lanes.map((lane, slot) => {
                          // A report the chart cannot draw keeps its lane
                          // empty of marks in every row. Its state is
                          // written once, at the head of its lane in the
                          // first row (the full words are under the rows),
                          // in the report's series ink, as its legend key
                          // is, so the lane names its own report.
                          const state =
                            lane.name && !lane.leaving && row === 0
                              ? shortState(captureOf(lane.name))
                              : "";
                          if (
                            !lane.name ||
                            captureOf(lane.name).state !== "captured"
                          )
                            return (
                              <span
                                className="release-bar-slot"
                                key={`slot-${slot}`}
                                data-slot={
                                  lane.name && !lane.leaving
                                    ? slot + 1
                                    : undefined
                                }
                                aria-hidden="true"
                              >
                                {state && (
                                  <span
                                    className="release-bar-state"
                                    style={{ color: seriesInk(slot) }}
                                  >
                                    {state}
                                  </span>
                                )}
                              </span>
                            );
                          const count = countOf(lane.name, bucket.id);
                          const at = positionOn(scale, count);
                          return (
                            <button
                              className="release-bar-track"
                              key={lane.name}
                              data-slot={slot + 1}
                              data-leaving={lane.leaving || undefined}
                              aria-hidden={lane.leaving || undefined}
                              tabIndex={lane.leaving ? -1 : undefined}
                              onClick={
                                lane.leaving
                                  ? undefined
                                  : () => onCell(lane.name, bucket.id)
                              }
                              aria-label={barName(lane.name, bucket, count)}
                              aria-describedby={ids.scope}
                            >
                              <span
                                key={stage}
                                className="release-bar-fill"
                                data-entering={
                                  track.entering.has(lane.name) || undefined
                                }
                                style={{
                                  width: `calc((100% - var(--rc-gutter)) * ${at})`,
                                  background: seriesInk(slot),
                                }}
                              />
                              {count === 0 && (
                                <span className="release-bar-zero" />
                              )}
                              <strong>{count}</strong>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <figcaption className="release-caption">
                Distinct catalog records each report names, per capability, in
                the catalog snapshot of{" "}
                {formatDay(String(atlas.stats.snapshot_date))}. Select a bar to
                open its records. Domains overlap, so a record can count in
                several rows and the rows do not add up.
              </figcaption>
            </figure>
          ) : (
            <div
              className="release-matrix-scroll edge-fade-x"
              ref={matrixScroll}
              data-swap={swapped || undefined}
              tabIndex={sideways ? 0 : undefined}
              onFocus={sideways ? keepBelowBar : undefined}
              role="region"
              aria-label={
                sideways
                  ? "Report coverage table (scrolls sideways)"
                  : "Report coverage table"
              }
            >
              <table
                className="release-matrix"
                ref={matrixTable}
                style={{ "--rc-cols": reports.length } as CSSProperties}
              >
                <caption className="sr-only">
                  Distinct catalog records per capability domain and selected
                  report. A zero is a captured zero, not zero model capability;
                  a report without crosswalk rows is named in words, not
                  counted.
                </caption>
                <colgroup>
                  <col className="release-col-domain" />
                  {columns.map((name, slot) => (
                    <col
                      key={slot}
                      className={`release-col${name ? "" : " release-col-free"}`}
                    />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="release-th-stack">
                        {/* The table's count head: what every cell counts,
                            in the chart head's words, in the head's free
                            ground (the caption says it to assistive
                            technology). */}
                        <span className="release-th-unit" aria-hidden="true">
                          {HEAD_WORDS}
                        </span>
                        {/* On a phone the table can scroll sideways; these
                            words say so where the cut columns are, in the
                            head's free ground. They keep their place when
                            hidden, so the head never changes height. The
                            region's name says it to assistive technology. */}
                        <span
                          className="release-th-cue"
                          data-shown={sideways || undefined}
                          aria-hidden="true"
                        >
                          {sideways ? cue : "Scroll for 1 more report"}
                        </span>
                        <span className="release-th-label">
                          Capability domain
                        </span>
                        {matrixSizer}
                      </span>
                    </th>
                    {columns.map((name, slot) =>
                      name ? (
                        <th key={name} scope="col">
                          {name}
                          <span
                            className="release-th-marker"
                            style={{ background: seriesInk(slot) }}
                          />
                        </th>
                      ) : (
                        <td
                          key={`free-${slot}`}
                          className="release-cell-free"
                          aria-hidden="true"
                        >
                          <span className="release-th-free">Free slot</span>
                        </td>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket) => (
                    <tr key={bucket.id}>
                      <th scope="row">{bucket.label}</th>
                      {columns.map((name, slot) => {
                        if (!name)
                          return (
                            <td
                              key={`free-${slot}`}
                              className="release-cell-free"
                              aria-hidden="true"
                            />
                          );
                        const capture = captureOf(name);
                        if (capture.state !== "captured")
                          return (
                            <td key={name} className="release-cell-uncounted">
                              {/* As tall as a count button, so the row is
                                  the same height whether or not any
                                  selected report has counts. */}
                              <span
                                className="release-cell-words"
                                aria-hidden="true"
                              >
                                {shortState(capture)}
                              </span>
                              <span className="sr-only">
                                {name}, {bucket.label}: not counted;{" "}
                                {capture.words}.
                              </span>
                            </td>
                          );
                        const count = countOf(name, bucket.id);
                        // The tint starts at a count of 1: a captured zero
                        // is untinted, with the zero tick.
                        const tint = 8 + positionOn(scale, count) * 27;
                        return (
                          <td key={name}>
                            <button
                              onClick={() => onCell(name, bucket.id)}
                              aria-label={barName(name, bucket, count)}
                              aria-describedby={ids.scope}
                              data-zero={count === 0 || undefined}
                              style={
                                count > 0
                                  ? ({
                                      "--tint": `color-mix(in srgb, ${seriesInk(slot)} ${tint.toFixed(1)}%, transparent)`,
                                    } as CSSProperties)
                                  : undefined
                              }
                            >
                              {count === 0 && (
                                <span
                                  className="release-cell-zero"
                                  aria-hidden="true"
                                />
                              )}
                              {count}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {/* A report the chart cannot draw is stated once, in its own words,
              under the rows: the rows above never move when it is chosen. */}
          {uncounted.length > 0 && (
            <div className="release-uncounted-list">
              {uncounted.map((name) => {
                const capture = captureOf(name);
                if (capture.state === "captured") return null;
                return (
                  <p className="release-uncounted" key={name}>
                    <i
                      style={{ background: colorOf(name) }}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>{name}</strong>: {capture.words}.{" "}
                      <span className="release-uncounted-limit">
                        {capture.limitation}
                      </span>
                    </span>
                    {capture.state === "not-in-crosswalk" && (
                      <button
                        className="text-button release-uncounted-open"
                        onClick={() => onOpenScores(capture.sourceId)}
                      >
                        {/* It opens Model scores in place, so a plain
                            arrow: the up-right one marks a new tab. */}
                        Open its {capture.cells} cells in Model scores{" "}
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="data-notice">
        <Info size={13} />
        <p>
          <strong>Coverage is not performance.</strong> Each cell counts
          distinct catalog records linked to a report and assigned to a domain.
          A record may belong to several domains. Zero means no captured mention
          in the current catalog and filters; a report with no crosswalk rows is
          named in words, never counted as zero.
        </p>
      </div>

      {reports.length > 0 && (
        <div className="release-source-cards">
          {reports.map((name) => {
            const release = atlas.releases.find((r) => r.name === name)!;
            const capture = captureOf(name);
            return (
              <article key={name} className="release-source-card">
                <div className="release-source-heading">
                  <i style={{ background: colorOf(name) }} />
                  <h3>{name}</h3>
                  {safeUrl(release.url) && (
                    <a
                      href={release.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${name} source (opens in a new tab)`}
                    >
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
                <p>{release.coverage_scope}</p>
                {capture.state !== "captured" && (
                  <p className="release-source-state">{capture.words}</p>
                )}
                <div className="release-source-note">{release.limitations}</div>
                <span>
                  {release.date ? formatDay(release.date) : "Undated"} ·{" "}
                  {release.record_type}
                </span>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * A legend chip's words: the report's exact name and, for a report the
 * chart cannot draw, its state. One inline run, so a long name wraps with
 * its state words instead of splitting into columns.
 */
function LegendWords({
  name,
  capture,
}: {
  name: string;
  capture: CaptureState;
}) {
  const state = shortState(capture);
  return (
    <span className="release-legend-words">
      {name}
      {state && (
        <em className="release-legend-state">
          {" · "}
          {state.toLowerCase()}
        </em>
      )}
    </span>
  );
}

/**
 * The selector as a release dateline (container ≥700px): ordinal slots in
 * date order, each with a bar of the report's own captured records on one
 * count head, leaders to a true-date ruler with month ticks, and the undated
 * reports in their own bin after a "≈" break. It is aria-hidden: the option
 * list below says all of it, and is the keyboard path. A pointer can choose
 * a report by its bar.
 */
function ReportDateline({
  layout,
  words,
  slotOf,
  full,
  onToggle,
}: {
  layout: SelectorDateline;
  words: string;
  slotOf: (name: string) => number | undefined;
  full: boolean;
  onToggle: (name: string) => void;
}) {
  const G = SELECTOR_DATELINE;
  const dated = layout.slots.filter((slot) => slot.date);
  const undatedPitch = layout.bin
    ? layout.bin.width / Math.max(1, layout.slots.length - dated.length)
    : layout.pitch;
  const leaderTop = layout.numberTop + G.numberHeight + 2;
  const quiet = layout.slots.filter(
    (slot) => slot.capture.state !== "captured",
  );
  return (
    <figure
      className="rc-dateline"
      aria-hidden="true"
      data-dated={dated.length}
      data-undated={layout.slots.length - dated.length}
    >
      <div className="rc-dl-plot" style={{ height: layout.height }}>
        <div
          className="rc-dl-head"
          data-direction="count"
          data-scale-max={layout.scale.max}
        >
          <span className="rc-dl-words">{words}</span>
          {layout.ticks.map((tick) => (
            <span
              key={tick.value}
              className="rc-dl-grid"
              data-zero={tick.value === 0 || undefined}
              style={{ top: tick.y }}
            >
              <span className="rc-dl-gridline" />
              <span className="rc-dl-tick-label">{tick.value}</span>
            </span>
          ))}
        </div>
        <span className="rc-dl-rule" style={{ top: layout.rulerY }} />
        <svg
          className="rc-dl-lines"
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          focusable="false"
        >
          {/* A chosen report's leader takes its series ink and is drawn
              over the others, so its date reads out of the fan where many
              reports share a few weeks. */}
          {[...dated]
            .sort(
              (a, b) =>
                Number(slotOf(a.name) !== undefined) -
                Number(slotOf(b.name) !== undefined),
            )
            .map((slot) => {
              const selected = slotOf(slot.name);
              return (
                <polyline
                  key={slot.name}
                  className="rc-dl-leader"
                  data-selected={selected !== undefined || undefined}
                  style={
                    selected !== undefined
                      ? { stroke: seriesInk(selected) }
                      : undefined
                  }
                  points={`${slot.x},${leaderTop} ${slot.x},${leaderTop + 6} ${slot.rulerX},${layout.rulerY}`}
                />
              );
            })}
          {layout.ruler && (
            <line
              className="rc-dl-ruler"
              x1={layout.ruler.left}
              x2={layout.ruler.right}
              y1={layout.rulerY}
              y2={layout.rulerY}
            />
          )}
          {layout.months.map((month) => (
            <line
              key={month.day}
              className="rc-dl-month"
              x1={month.x}
              x2={month.x}
              y1={layout.rulerY}
              y2={layout.rulerY + G.monthTick}
            />
          ))}
          {layout.bin && (
            <>
              {layout.slots
                .filter((slot) => !slot.date)
                .map((slot) => (
                  <line
                    key={slot.name}
                    className="rc-dl-leader"
                    x1={slot.x}
                    x2={slot.x}
                    y1={leaderTop}
                    y2={layout.rulerY}
                  />
                ))}
              <path
                className="rc-dl-bin"
                d={`M${layout.bin.left + 2},${layout.rulerY - 4} V${layout.rulerY} H${layout.bin.left + layout.bin.width - 2} V${layout.rulerY - 4}`}
              />
            </>
          )}
        </svg>
        {layout.slots.map((slot) => {
          const selected = slotOf(slot.name);
          const pitch = slot.date ? layout.pitch : undatedPitch;
          const hit = Math.max(20, pitch - 2);
          return (
            <span
              key={slot.name}
              className="rc-dl-slot"
              data-report={slot.name}
              data-dated={slot.date ? "" : undefined}
              data-count={slot.count ?? undefined}
              data-selected={selected !== undefined || undefined}
              data-blocked={(selected === undefined && full) || undefined}
              title={`${slot.name} · ${slot.dateLabel}`}
              onClick={() => onToggle(slot.name)}
              style={{
                left: slot.x - hit / 2,
                width: hit,
                top: G.bandTop - 4,
                height: layout.numberTop + G.numberHeight - G.bandTop + 4,
              }}
            >
              {slot.height > 0 && (
                <span
                  className="rc-dl-bar"
                  style={{
                    height: slot.height,
                    background:
                      selected !== undefined ? seriesInk(selected) : undefined,
                  }}
                />
              )}
              <span className="rc-dl-n">[{slot.number}]</span>
            </span>
          );
        })}
        {layout.labels.map((label) => (
          <span
            key={label.text}
            className="rc-dl-label"
            style={{
              left: label.left,
              top: layout.rulerY + G.monthTick + G.labelTop - 6,
              width: label.width,
            }}
          >
            {label.text}
          </span>
        ))}
        {layout.breakX != null && (
          <span
            className="rc-dl-break"
            style={{ left: layout.breakX, top: layout.rulerY }}
          >
            ≈
          </span>
        )}
        {layout.bin && (
          <span
            className="rc-dl-label rc-dl-bin-label"
            style={{
              left: layout.bin.labelLeft,
              top: layout.rulerY + G.monthTick + G.labelTop - 6,
              width: layout.bin.labelWidth,
            }}
          >
            {layout.bin.label}
          </span>
        )}
      </div>
      {quiet.length > 0 && (
        <p className="rc-dl-note">
          {quiet.map((slot: ReportEntry) => (
            <span key={slot.name}>
              <span className="rc-dl-ref">[{slot.number}]</span> {slot.name}:{" "}
              {slot.capture.state === "captured" ? "" : slot.capture.words}
            </span>
          ))}
        </p>
      )}
    </figure>
  );
}
