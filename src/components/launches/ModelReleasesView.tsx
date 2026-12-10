import {
  memo,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import rawLedger from "../../../data/releases/ledger.json";
import rawGaps from "../../../data/releases/survey-gaps.json";
import { CoverageStrip } from "../../cosmic/CoverageStrip";
import { FrameLine } from "../../cosmic/FrameLine";
import { countdownToday, freshness } from "../../lib/availability";
import { downloadFile } from "../../lib/catalog";
import { prefersReducedMotion } from "../../lib/motion";
import {
  decodeLedger,
  modelById,
  releaseRows,
  releasesCsv,
  type Ledger,
  type ReleaseRow,
} from "../../lib/releases";
import { Cadence } from "./Cadence";
import { Controls } from "./Controls";
import { Intro } from "./Intro";
import { QuarterGrid } from "./QuarterGrid";
import { Rail } from "./Rail";
import {
  DEFAULT_SORT,
  ReleaseTable,
  sortRows,
  type Sort,
} from "./ReleaseTable";
import {
  CompareControls,
  Dumbbells,
  PeriodColumns,
  compareFrame,
  comparedKeys,
} from "./SamePeriod";
import { HEAD_H, NAMES_W, TALLY_W, Timeline } from "./Timeline";
import {
  useAfterPaint,
  useIdleAfter,
  useMedia,
  useQuietAfterMount,
  useScrollFocus,
  useStages,
  useWidth,
} from "./hooks";
import { inWindow, layoutTimeline } from "./layout";
import * as M from "./ledgerModel";
import "../../cosmic/pages/launches.css";
import "./launches.css";

/*
 * Model releases (view=launches; SPEC §3.3). Every model in the release
 * ledger on a timeline by release date, same-period counts compared only
 * where the survey covers both periods, each provider's survey state per
 * period, API status as the sourced history gives it, a table equivalent
 * and a CSV export.
 *
 * The ledger is a static import of this view (its own `release-ledger`
 * chunk loads beside the view's), so the first commit already holds the
 * headings, the counts and the words; the timeline, the rest of the table
 * and the charts follow in idle slices (C-12), and the root carries
 * data-stage="complete" once every slice has run.
 */

const LEDGER = decodeLedger(rawLedger as unknown as Ledger);
const GAPS = rawGaps as unknown as M.SurveyGaps;
/** The default placements: the lane order, the intro and the first commit share them. */
const DEFAULT_MARKS = M.placedMarks(LEDGER, M.DEFAULT_TOGGLES);
const LANES = M.laneOrder(LEDGER, DEFAULT_MARKS);
const START = M.dataStartOf(LEDGER);
const END = M.dataEndOf(LEDGER);
const YEARS = Array.from(
  { length: Number(END.slice(0, 4)) - Number(START.slice(0, 4)) + 1 },
  (_, i) => Number(START.slice(0, 4)) + i,
);
/** What the data-end date is: the history import date when it is one. */
const END_LABEL = `data ends ${M.dayWords(END)}${
  LEDGER.historyImportedAt === END ? " (import date)" : ""
}`;
/**
 * Rows per slice of the table (C-12.5). A row is some twenty elements, so
 * the table is not in the view's first commit, which is all that stands
 * between the view's chunk and its first heading on screen: it arrives with
 * its first slice once the first frames have been painted, the rest a slice
 * per task.
 */
const ROWS_CHUNK = 50;
/**
 * The frames after the view appears are left free for this long: its
 * first screen (the intro and the ledger's chapter) is complete in the
 * first commit, the chapters' arrivals play, and a first click lands at
 * once; the slices below the fold follow back to back.
 */
const QUIET_MS = 250;
const isDefault = (toggles: M.Toggles) =>
  toggles.unit === M.DEFAULT_TOGGLES.unit &&
  toggles.previews === M.DEFAULT_TOGGLES.previews &&
  toggles.snapshots === M.DEFAULT_TOGGLES.snapshots &&
  toggles.unverified === M.DEFAULT_TOGGLES.unverified;
/** Below this, the plot scrolls inside its frame. */
const MIN_PLOT = 560;
/** No compared period (the grid outside the quarter view): one array, so memo holds. */
const NONE: (string | null)[] = [];

const SECTIONS = [
  { id: "rl-intro", label: "Newest placements" },
  { id: "rl-ch-01", label: "The release ledger" },
  { id: "rl-ch-02", label: "Timeline" },
  { id: "rl-ch-03", label: "Same period, compared" },
  { id: "rl-ch-04", label: "Gaps between releases" },
  { id: "rl-ch-05", label: "Every entry" },
];

const MODELS = new Map(LEDGER.models.map((model) => [model.id, model]));
/** Previews and snapshots change the table's rows; nothing else does. */
const unitsKey = (toggles: M.Toggles) =>
  `${toggles.previews}|${toggles.snapshots}`;
/** The table's rows per unit set (releases.ts order), before their cells are filled in. */
const rowsCache = new Map<string, ReleaseRow[]>();
function rowsFor(toggles: M.Toggles) {
  const key = unitsKey(toggles);
  let rows = rowsCache.get(key);
  if (!rows) {
    rows = releaseRows(LEDGER, M.countOptions(toggles));
    rowsCache.set(key, rows);
  }
  return rows;
}
/**
 * Fills in a row's cells (check words, source hosts, API status) the first
 * time the table renders it, and hands back the same object after that, so
 * a row's memo holds across slices and filters.
 */
const enrichCache = new Map<string, (row: ReleaseRow) => M.TableRow>();
function enrichFor(toggles: M.Toggles) {
  const key = unitsKey(toggles);
  let enrich = enrichCache.get(key);
  if (!enrich) {
    const options = M.countOptions(toggles);
    const filled = new WeakMap<ReleaseRow, M.TableRow>();
    enrich = (row) => {
      let full = filled.get(row);
      if (!full) {
        full = M.enrichRow(MODELS.get(row.id)!, row, options);
        filled.set(row, full);
      }
      return full;
    };
    enrichCache.set(key, enrich);
  }
  return enrich;
}

/** `?rlRelease=<ledger id>`: the entry a link (U13's Unavailable list) opens. */
function deepLink() {
  const id = new URLSearchParams(window.location.search).get("rlRelease");
  return id ? { id, model: modelById(LEDGER, id) } : null;
}

/**
 * The view uses none of its props (App's `onNavigate` is a new closure on
 * every App render), so App's own re-renders never reach it: the first of
 * them comes right after the view mounts, when App enables the export
 * action, and would otherwise render the whole view again on the way.
 */
export default memo(ModelReleasesView, () => true);

function ModelReleasesView(_props: {
  onNavigate: (view: "live" | "frontier") => void;
}) {
  const target = useMemo(deepLink, []);
  // A deep link switches on the units its entry needs and clears filters.
  const [toggles, setToggles] = useState<M.Toggles>(() => ({
    ...M.DEFAULT_TOGGLES,
    previews: target?.model?.unit === "preview",
    snapshots:
      target?.model?.unit === "snapshot" || target?.model?.unit === "variant",
  }));
  const [provider, setProvider] = useState<string | null>(null);
  const [span, setSpan] = useState<[number, number]>([
    YEARS[0],
    YEARS[YEARS.length - 1],
  ]);
  const [choice, setChoice] = useState<M.CompareChoice>(M.DEFAULT_COMPARE);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showTimeline, setShowTimeline] = useState(false);
  const pendingRow = useRef<string | null>(target?.model ? target.id : null);
  const [, setNudge] = useState(0);
  // The controls answer at once; the timeline, the charts and the table
  // follow these deferred copies in a background render that yields, so a
  // toggle or a filter never holds the main thread for long (C-12.3).
  const shownToggles = useDeferredValue(toggles);
  const shownProvider = useDeferredValue(provider);
  const shownSpan = useDeferredValue(span);
  const shownChoice = useDeferredValue(choice);
  const shownQuery = useDeferredValue(query);
  const shownSort = useDeferredValue(sort);
  const pending =
    shownToggles !== toggles ||
    shownProvider !== provider ||
    shownSpan !== span ||
    shownChoice !== choice ||
    shownQuery !== query ||
    shownSort !== sort;

  const narrow = useMedia("(max-width: 599px)");
  const timelineShown = !narrow || showTimeline;
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const scroller = useRef<HTMLDivElement>(null);
  useScrollFocus(scroller, "Timeline, scrolls sideways");

  const marks = useMemo(
    () =>
      isDefault(shownToggles)
        ? DEFAULT_MARKS
        : M.placedMarks(LEDGER, shownToggles),
    [shownToggles],
  );
  const range = useMemo(
    () => ({
      start: `${shownSpan[0]}-01-01` < START ? START : `${shownSpan[0]}-01-01`,
      end: `${shownSpan[1]}-12-31` > END ? END : `${shownSpan[1]}-12-31`,
    }),
    [shownSpan],
  );
  const placedInRange = useMemo(
    () => marks.filter((mark) => inWindow(mark, range.start, range.end)).length,
    [marks, range],
  );
  // The layout is cheap (a few ms) and runs as soon as the frame has a
  // width, so the placeholder reserves the timeline's exact height; the
  // marks themselves render in the timeline's own step.
  const layout = useMemo(
    () =>
      timelineShown && width
        ? layoutTimeline(marks, LANES, GAPS, {
            ...range,
            dataEnd: END,
            endLabel: END_LABEL,
            width: Math.max(MIN_PLOT, width - NAMES_W - TALLY_W),
          })
        : null,
    [marks, range, width, timelineShown],
  );
  const quarters = useMemo(
    () => M.periodTable(marks, LANES, GAPS, "quarter", START, END),
    [marks],
  );
  const periods = useMemo(
    () =>
      shownChoice.period === "quarter"
        ? quarters
        : M.periodTable(marks, LANES, GAPS, shownChoice.period, START, END),
    [marks, shownChoice.period, quarters],
  );
  const comparison = useMemo(
    () => M.compare(marks, LANES, GAPS, shownChoice, START, END, shownToggles),
    [marks, shownChoice, shownToggles],
  );
  // Only the units change which gaps there are (cadence counts confirmed
  // models with a day date, whatever the unit and unverified toggles say).
  // The frame line's count is in the first commit; the gaps themselves are
  // built when their chapter's step runs.
  const cadenceToggles = useMemo(
    () => ({
      ...M.DEFAULT_TOGGLES,
      previews: shownToggles.previews,
      snapshots: shownToggles.snapshots,
    }),
    [shownToggles.previews, shownToggles.snapshots],
  );
  const gapCount = useMemo(
    () => M.gapCount(LEDGER, cadenceToggles),
    [cadenceToggles],
  );
  const allRows = rowsFor(shownToggles);
  const rows = useMemo(() => {
    const q = shownQuery.trim().toLowerCase();
    return sortRows(
      allRows.filter(
        (row) =>
          (!shownProvider || row.provider === shownProvider) &&
          (!q ||
            row.name.toLowerCase().includes(q) ||
            row.provider.toLowerCase().includes(q) ||
            row.apiIds.some((id) => id.toLowerCase().includes(q))),
      ),
      shownSort,
    );
  }, [allRows, shownProvider, shownQuery, shownSort]);
  const rowsNow = useRef(rows);
  rowsNow.current = rows;

  // The table's rows arrive in slices small enough that each slice's styles
  // and layout stay well under a long task (C-12.5), on arrival and again
  // after any change that brings rows in: a filter or a search keeps the
  // rows already shown and adds a slice; other units make every row a new
  // one, so the table starts again from its first slice. A sort of the
  // whole table keeps every row: they are the same rows, each keeps its
  // memo, and React only moves them, in one commit (starting again from
  // the first slice rebuilt the same rows with long tasks of 250-520 ms on
  // production builds under load; moving them took none over 50 ms). A
  // sort while rows are still arriving starts again. The rest follow a
  // slice per task.
  const [limit, setLimit] = useState(ROWS_CHUNK);
  const [seen, setSeen] = useState({ rows, all: allRows, sort: shownSort });
  if (seen.rows !== rows) {
    setSeen({ rows, all: allRows, sort: shownSort });
    const reordered =
      seen.all === allRows &&
      seen.sort !== shownSort &&
      rows.length === seen.rows.length &&
      limit >= seen.rows.length;
    setLimit(
      reordered
        ? limit
        : seen.all !== allRows || seen.sort !== shownSort
          ? ROWS_CHUNK
          : Math.min(limit, seen.rows.length) + ROWS_CHUNK,
    );
  }
  const grown = limit >= rows.length;
  const quiet = useQuietAfterMount(QUIET_MS);
  useEffect(() => {
    if (grown || !quiet) return;
    // A slice per task, back to back: each yields to input and paint, and
    // none waits for an idle period a busy page may not have.
    const id = window.setTimeout(() =>
      startTransition(() => setLimit((n) => n + ROWS_CHUNK)),
    );
    return () => window.clearTimeout(id);
    // `rows` too: a slice that lands in the same render as new rows is
    // undone by their reset, so the limit can commit at the value it had
    // and only the new rows say that the next slice is still to come.
  }, [grown, limit, quiet, rows]);

  // The arrival plan: the timeline, the charts and the gaps, a slice each.
  // A deep link waits for its row first.
  const plan = ["timeline", "charts", "cadence"];
  const targetIndex = useMemo(
    () => (target?.model ? rows.findIndex((row) => row.id === target.id) : -1),
    // Where the linked row stands when the view mounts.
    [],
  );
  const done = useStages(plan.length, quiet && limit > targetIndex);
  const steps = plan.slice(0, done);
  const timelineStep = steps.includes("timeline");
  // What has no place on the axis, per lane: drawn with the timeline.
  const tallies = useMemo(
    () => (timelineStep ? M.tallies(LEDGER, shownToggles, LANES) : null),
    [timelineStep, shownToggles],
  );
  const cadenceStep = steps.includes("cadence");
  const cadence = useMemo(
    () =>
      cadenceStep ? M.cadenceRows(LEDGER, GAPS, cadenceToggles, LANES) : null,
    [cadenceStep, cadenceToggles],
  );
  const complete = done >= plan.length && grown && !pending;
  // Once the arrival is over and the page has been idle: the table's rows
  // glide on later changes from here on.
  const arrived = useIdleAfter(complete);

  // Chapter 01 and the intro speak in the default units, whatever the toggles.
  const intro = useMemo(() => {
    const facts = M.introFacts(LEDGER, GAPS, DEFAULT_MARKS, LANES);
    return { facts, words: M.introWords(facts, LEDGER) };
  }, []);
  const deckFacts = useMemo(() => M.deckFacts(LEDGER, GAPS), []);
  const deck = useMemo(() => M.deckWords(deckFacts, LEDGER), [deckFacts]);
  const scopes = useMemo(() => M.scopeLines(GAPS), []);
  const { today, asOf } = useMemo(() => countdownToday(), []);
  const fresh = useMemo(() => freshness(), []);

  // Export: the header's "Export ledger (CSV)" asks with unibench:export;
  // App enables the action once this listener is in (export-ready).
  const exportState = useRef({ toggles, provider });
  exportState.current = { toggles, provider };
  useEffect(() => {
    const onExport = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== "launches") return;
      const { toggles: t, provider: p } = exportState.current;
      const exported = releaseRows(
        LEDGER,
        M.countOptions(t, p ? [p] : undefined),
      );
      downloadFile(
        "unibench-model-releases.csv",
        releasesCsv(exported.map(M.releaseExportRow)),
        "text/csv",
      );
      setNotice(
        `${M.exportWords(exported.length, t)}${p ? ` · ${p} only` : ""}`,
      );
    };
    window.addEventListener("unibench:export", onExport);
    window.dispatchEvent(
      new CustomEvent("unibench:export-ready", { detail: "launches" }),
    );
    return () => {
      window.removeEventListener("unibench:export", onExport);
      window.dispatchEvent(
        new CustomEvent("unibench:export-gone", { detail: "launches" }),
      );
    };
  }, []);

  // A row asked for (a deep link, Enter on a mark) is focused in the commit
  // that has it in the DOM, with the cursor's left edge. It is scrolled to
  // once every chapter above it has its final height (a deep link's row
  // arrives before the timeline and the charts), unless focus has moved on.
  const scrollTo = useRef<string | null>(null);
  useLayoutEffect(() => {
    const find = (id: string) =>
      document.querySelector<HTMLTableRowElement>(
        `#rl-every tr[data-release="${CSS.escape(id)}"]`,
      );
    const id = pendingRow.current;
    const row = id ? find(id) : null;
    if (id && row) {
      pendingRow.current = null;
      setSelected(id);
      row.focus({ preventScroll: true });
      scrollTo.current = id;
    }
    if (!complete || !scrollTo.current) return;
    const target = find(scrollTo.current);
    scrollTo.current = null;
    if (target && document.activeElement === target)
      target.scrollIntoView({
        block: "center",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
  });
  // Stable, so the memoised timeline and charts skip renders that do not
  // concern them.
  const openRow = useCallback((ids: string[]) => {
    const id = ids[0];
    if (!id) return;
    pendingRow.current = id;
    if (!rowsNow.current.some((row) => row.id === id)) {
      setProvider(null);
      setQuery("");
    }
    setNudge((n) => n + 1);
  }, []);
  const showProvider = useCallback((next: string) => {
    setProvider(next);
    setQuery("");
    const heading = document.getElementById("rl-h-05");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, []);

  const unit = M.unitWord(shownToggles, placedInRange);
  const rangeWords =
    range.start === START && range.end === END
      ? ""
      : ` :: ${shownSpan[0] === shownSpan[1] ? shownSpan[0] : `${shownSpan[0]}-${shownSpan[1]}`}`;
  const compared = useMemo(() => comparedKeys(comparison), [comparison]);

  return (
    <div className="launches" data-stage={complete ? "complete" : "staging"}>
      <div className="rl-top">
        <p className="rl-status">{M.statusLine(LEDGER)}</p>
        {target && !target.model && (
          <p className="rl-status cs-missing">
            No entry in the ledger has the id “{target.id}”.
          </p>
        )}
        <p className="rl-export" role="status">
          {notice}
        </p>
        <Rail
          sections={SECTIONS}
          label="Model releases chapters"
          className="rl-rail"
        />
      </div>
      <Intro facts={intro.facts} words={intro.words} live={quiet} />

      <section
        id="rl-ch-01"
        className="rl-chapter cs-dither"
        aria-labelledby="rl-h-01"
      >
        <FrameLine
          label={`01 :: RELEASE LEDGER :: ${deckFacts.total} MODELS :: ${deckFacts.entries} ENTRIES`}
        />
        <h2 id="rl-h-01" className="cs-display cs-h2" data-cs-heading="">
          The release ledger
        </h2>
        <CoverageStrip
          label="Dated"
          count={deckFacts.confirmed}
          total={deckFacts.total}
          words="models have a confirmed release date"
        />
        <p className="rl-deck">{deck.slice(0, -1).join(" ")}</p>
        <p className="rl-deck">{deck[deck.length - 1]}</p>
        {scopes.length > 0 && (
          <ul className="rl-scopes">
            {scopes.map((scope) => (
              <li key={scope.quote}>
                <span className="cs-label">
                  {M.listWords(scope.providers)}
                  {scope.providers.length > 1 ? " (one batch)" : ""}, out of
                  scope:
                </span>{" "}
                <q>{scope.quote}</q>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        id="rl-ch-02"
        className="rl-chapter cs-dither"
        aria-labelledby="rl-h-02"
      >
        <FrameLine
          label={`02 :: TIMELINE :: ${placedInRange} ${unit.toUpperCase()} PLACED${rangeWords}`}
        />
        <h2 id="rl-h-02" className="cs-display cs-h2" data-cs-heading="">
          Timeline
        </h2>
        {/* The frame line's count, in words a reader hears. */}
        <p className="rl-deck">
          {placedInRange} {unit} placed
          {rangeWords ? ` in ${rangeWords.slice(4)}` : ""}, one lane per
          provider, ordered by its first confirmed release, over the survey
          window {M.dayWords(START)} to {M.dayWords(END)}. Each mark is one{" "}
          {M.unitWord(shownToggles, 1)} at its release date.
        </p>
        <Controls
          toggles={toggles}
          onToggles={setToggles}
          provider={provider}
          providers={LANES}
          onProvider={setProvider}
          years={YEARS}
          span={span}
          onYears={setSpan}
        />
        <Key />
        {narrow && (
          <button
            type="button"
            className="cs-button rl-disclose"
            aria-expanded={showTimeline}
            aria-controls="rl-tl"
            onClick={() => setShowTimeline((shown) => !shown)}
          >
            {showTimeline
              ? "Hide the timeline"
              : "Show the timeline (scrolls sideways)"}
          </button>
        )}
        <div id="rl-tl" className="rl-tl" ref={frame} hidden={!timelineShown}>
          <div className="rl-tl-scroll" ref={scroller}>
            {layout && tallies ? (
              <Timeline
                layout={layout}
                toggles={shownToggles}
                dim={shownProvider}
                tallies={tallies}
                label={`Release timeline: ${layout.count} ${M.unitWord(shownToggles, layout.count)} placed by provider and release date, ${M.dayRangeWords(range.start, range.end, "to")}`}
                onOpen={openRow}
              />
            ) : (
              <Preparing
                style={
                  layout
                    ? { height: HEAD_H + layout.height, minHeight: 0 }
                    : undefined
                }
              >
                Preparing the timeline of {placedInRange} {unit}
              </Preparing>
            )}
          </div>
        </div>
      </section>

      <section
        id="rl-ch-03"
        className="rl-chapter cs-dither"
        aria-labelledby="rl-h-03"
      >
        <FrameLine label={`03 :: SAME PERIOD :: ${compareFrame(comparison)}`} />
        <h2 id="rl-h-03" className="cs-display cs-h2" data-cs-heading="">
          Same period, compared
        </h2>
        <p className="rl-deck">
          Counts are confirmed release dates only. A provider is compared only
          in periods its survey covers in full; the others are named with the
          reason. {M.fullySurveyedWords(quarters)}
        </p>
        <CompareControls
          choice={choice}
          comparison={comparison}
          onChoice={setChoice}
        />
        <p className="rl-total">{comparison.totalWords}</p>
        {comparison.partialWords && (
          <p className="rl-note">{comparison.partialWords}</p>
        )}
        {steps.includes("charts") ? (
          <>
            <PeriodColumns
              table={periods}
              toggles={shownToggles}
              compared={compared}
            />
            {comparison.ok && (
              <Dumbbells
                comparison={comparison}
                toggles={shownToggles}
                onProvider={showProvider}
              />
            )}
            <QuarterGrid
              table={quarters}
              toggles={shownToggles}
              compared={shownChoice.period === "quarter" ? compared : NONE}
              onProvider={showProvider}
            />
          </>
        ) : (
          <Preparing className="rl-preparing-charts">
            Preparing the charts
          </Preparing>
        )}
      </section>

      <section
        id="rl-ch-04"
        className="rl-chapter cs-dither"
        aria-labelledby="rl-h-04"
      >
        <FrameLine label={`04 :: GAPS BETWEEN RELEASES :: ${gapCount} GAPS`} />
        <h2 id="rl-h-04" className="cs-display cs-h2" data-cs-heading="">
          Gaps between releases
        </h2>
        <p className="rl-deck">
          Per provider, the days between one confirmed release with a day date
          and the next. A gap that crosses a survey gap is hollow: a release may
          be missing inside it.
        </p>
        {cadence ? (
          <Cadence rows={cadence} />
        ) : (
          <Preparing className="rl-preparing-cadence">
            Preparing the gaps
          </Preparing>
        )}
      </section>

      <section
        id="rl-ch-05"
        className="rl-chapter cs-dither"
        aria-labelledby="rl-h-05"
      >
        <FrameLine
          label={`05 :: EVERY ENTRY :: ${allRows.length} ${M.rowWord(shownToggles, allRows.length).toUpperCase()}`}
        />
        <h2
          id="rl-h-05"
          className="cs-display cs-h2"
          data-cs-heading=""
          tabIndex={-1}
        >
          Every entry
        </h2>
        <p className="rl-deck">{M.cardCaption(rows, shownToggles)}</p>
        <p className="rl-deck">
          API status comes from sourced history, not from a docs check.{" "}
          {fresh.words}
        </p>
        {quiet ? (
          <ReleaseTable
            rows={rows}
            enrich={enrichFor(shownToggles)}
            total={allRows.length}
            limit={limit}
            toggles={shownToggles}
            provider={shownProvider}
            query={query}
            sort={sort}
            selected={selected}
            today={today}
            asOf={asOf}
            flipKey={`${shownToggles.previews}|${shownToggles.snapshots}|${shownProvider}|${shownQuery}|${shownSort.key}|${shownSort.dir}`}
            flipArmed={arrived}
            onProvider={setProvider}
            onQuery={setQuery}
            onSort={setSort}
          />
        ) : (
          <Preparing className="rl-preparing-table">
            Preparing the table of {allRows.length}{" "}
            {M.rowWord(shownToggles, allRows.length)}
          </Preparing>
        )}
      </section>
    </div>
  );
}

/**
 * A chapter's place while its step is pending (C-12.1): the final height,
 * and words that say what is being prepared. A live region is empty when
 * it mounts and filled once a frame has shown it, so the words are
 * announced (C-12.6); only the placeholder re-renders for that.
 */
function Preparing({
  className = "",
  style,
  children,
}: {
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const words = useAfterPaint();
  return (
    <p
      className={`rl-preparing ${className}`.trim()}
      role="status"
      style={style}
    >
      {words ? children : null}
    </p>
  );
}

/** The timeline's key: every mark it draws, in words (marks point here with aria-describedby). */
function Key() {
  return (
    <ul id="rl-key" className="rl-key">
      <li>
        <svg width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="4" className="rl-key-dot" />
        </svg>
        Confirmed release date
      </li>
      <li>
        <svg width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="4" className="rl-key-dot is-hollow" />
        </svg>
        Unverified (one source), only when included
      </li>
      <li>
        <svg width="22" height="16" aria-hidden="true">
          <rect x="2" y="5" width="18" height="6" className="rl-key-dot" />
        </svg>
        Month only: a bar across the month
      </li>
      <li>
        <svg width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.75" className="rl-key-halo" />
          <circle cx="8" cy="8" r="4" className="rl-key-dot" />
        </svg>
        Confirmed from secondary sources only
      </li>
      <li>
        <span className="rl-key-plate" aria-hidden="true">
          +n
        </span>
        More releases close together
      </li>
      <li>
        <svg width="22" height="16" aria-hidden="true">
          <rect x="1" y="2" width="20" height="12" fill="url(#rl-key-hatch)" />
          <defs>
            <pattern
              id="rl-key-hatch"
              width="4"
              height="4"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect className="rl-hatch-ink" width="1.5" height="4" />
            </pattern>
          </defs>
        </svg>
        Not surveyed
      </li>
      <li>
        <svg width="22" height="16" aria-hidden="true">
          <line x1="1" x2="21" y1="12" y2="12" className="rl-key-ps" />
        </svg>
        Partly surveyed
      </li>
    </ul>
  );
}
