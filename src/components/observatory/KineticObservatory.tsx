import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  Layers3,
  Focus,
  RotateCcw,
  List,
  Minus,
  Orbit,
  Pause,
  Play,
  Plus,
  Search,
  Shapes,
  X,
} from "lucide-react";
import {
  benchmarks,
  byId,
  domainFor,
  downloadFile,
  evidenceLabels,
  exportCsv,
  exportJson,
  leafLabel,
  references,
  safeUrl,
  atlas,
} from "../../lib/catalog";
import {
  emptyCountWord,
  exactCountLabel,
  filterObservatoryRecords,
  nextObservatorySelection,
  observatoryModes,
} from "../../lib/observatory";
import type { ObservatoryMode } from "../../lib/observatory";
import type { Benchmark } from "../../lib/catalog";
import { useReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { dayOf, dayRangeLabel, formatDay } from "../../lib/modelCardLayout";
import ObservatoryCanvas, { observatoryLayout } from "./ObservatoryCanvas";
import type { ProjectedFrame } from "./ObservatoryCanvas";
import "./observatory.css";

interface Props {
  /** Inside the dashboard the shell's page header is the h1. */
  embedded?: boolean;
  onNavigate?: (view: "catalog" | "sources") => void;
  onInspect?: (id: string) => void;
}

const icons = {
  atlas: Orbit,
  helix: Shapes,
  matrix: Grid2X2,
  evidence: Layers3,
};
const initialRecord =
  benchmarks.find((record) => /SWE-bench Verified/i.test(record.name)) ||
  benchmarks[0];
const checkedDates = [
  ...new Set(benchmarks.map((record) => record.checked_on).filter(Boolean)),
].sort();
const checkedRange = (() => {
  const first = dayOf(checkedDates[0]);
  const last = dayOf(checkedDates.at(-1));
  return first == null || last == null ? "Undated" : dayRangeLabel(first, last);
})();
/** "Coding · 91" with the count kept whole, so a label that must wrap in its
    lane breaks before the count, never after the dot. An empty count says
    which absence it is (`empty`: "none", or "none in view"). */
function CountText({
  label,
  count,
  empty,
}: {
  label: string;
  count: number;
  empty?: string;
}) {
  const [name, value] = exactCountLabel(label, count, empty).split(" · ");
  return (
    <>
      {name} <span className="obs-count">· {value}</span>
    </>
  );
}
/** Each evidence category's records in the whole catalog: a plane empty under
    a filter is "none in view", not "none". */
const catalogByEvidence = new Map<string, number>();
for (const record of benchmarks)
  catalogByEvidence.set(
    record.verification_status,
    (catalogByEvidence.get(record.verification_status) ?? 0) + 1,
  );
const planeEmpty = (id: string) =>
  emptyCountWord(catalogByEvidence.get(id) ?? 0);
const plural = (count: number, word: string) =>
  count === 1 ? word : `${word}s`;
/** A domain choice's empty count: every capability the band and the select
    offer has records in the catalog, so a choice that would show none under
    the search has "none in view" (its records are background), as its row
    and its lane say. */
const CHOICE_EMPTY = "none in view";
/** A domain button's name: its count in words ("Coding, 91 records" rather
    than "Coding91"), the visible name first. */
const bandName = (label: string, count: number) =>
  `${label}, ${count > 0 ? `${count.toLocaleString("en")} ${plural(count, "record")}` : CHOICE_EMPTY}`;
function BandText({ label, count }: { label: string; count: number }) {
  return (
    <>
      <span>{label}</span>
      <b>{count > 0 ? count.toLocaleString("en") : CHOICE_EMPTY}</b>
    </>
  );
}
/** An evidence plane's name, with its count on a line of its own: the lane
    is 132px, and "Page retrieved · 375" would break after the name anyway. */
function PlaneText({
  id,
  label,
  count,
}: {
  id: string;
  label: string;
  count: number;
}) {
  return (
    <span className="obs-plane-text">
      <span>{label}</span>
      <span className="obs-count">
        {count > 0
          ? `${count.toLocaleString("en")} ${plural(count, "record")}`
          : planeEmpty(id)}
      </span>
    </span>
  );
}
const evidenceLabel = (status: string) =>
  evidenceLabels[status] || status || "Unknown";

export default function KineticObservatory({
  embedded = false,
  onNavigate,
  onInspect,
}: Props) {
  const [mode, setMode] = useState<ObservatoryMode>("atlas");
  const [query, setQuery] = useState("");
  const [domain, setDomain] = useState("");
  const [selected, setSelected] = useState(initialRecord.id);
  const [hovered, setHovered] = useState("");
  const [paused, setPaused] = useState(false);
  const [zoom, setZoom] = useState(1);
  // The least zoom the layout reads at: the matrix keeps its rows' names
  // apart, so on a short stage its zoom-out stops above 70%.
  const [zoomFloor, setZoomFloor] = useState(0.7);
  useEffect(() => {
    if (zoom < zoomFloor) setZoom(zoomFloor);
  }, [zoom, zoomFloor]);
  const [showLedger, setShowLedger] = useState(false);
  // The canvas holds the turn while the reader points at or works the stage.
  const [held, setHeld] = useState(false);
  const [inspectorExpanded, setInspectorExpanded] = useState(false);
  const [cameraAction, setCameraAction] = useState<{
    id: number;
    type: "reset" | "focus";
  }>({ id: 0, type: "reset" });
  // Either the system preference or the dashboard's Motion switch stops the
  // atlas rotation and layout morphs, live, through the canvas props.
  const reducedMotion = useReducedMotion();
  const layoutTabs = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  // The instrument arrives with a brief zoom (the page's scroll
  // choreography), and the indicator's first placement can be measured
  // inside that scale. Placing it again when the arrival ends keeps the
  // fill exactly on its tab; nothing else waits for this event.
  const [instrumentArrived, setInstrumentArrived] = useState(0);
  useEffect(() => {
    const instrument =
      layoutTabs.current?.closest<HTMLElement>(".obs-instrument");
    if (!instrument) return;
    const settle = (event: AnimationEvent) => {
      if (event.target === instrument)
        setInstrumentArrived((count) => count + 1);
    };
    instrument.addEventListener("animationend", settle);
    return () => instrument.removeEventListener("animationend", settle);
  }, []);
  useSlidingIndicator(
    layoutTabs,
    'button[aria-pressed="true"]',
    `${mode}:${instrumentArrived}`,
  );
  const descriptionId = useId();
  const tableId = useId();
  const tableHeadingId = useId();
  const items = useMemo(
    () => filterObservatoryRecords(benchmarks, query, domain),
    [query, domain],
  );
  const visibleIds = useMemo(
    () => new Set(items.map((record) => record.id)),
    [items],
  );
  // Every count on the stage counts records in view, never the catalog.
  const inView = useMemo(() => {
    const byDomain = new Map<string, number>();
    const byEvidence = new Map<string, number>();
    for (const item of items) {
      const id = item.classification.primaryDomain;
      byDomain.set(id, (byDomain.get(id) ?? 0) + 1);
      byEvidence.set(
        item.verification_status,
        (byEvidence.get(item.verification_status) ?? 0) + 1,
      );
    }
    return { byDomain, byEvidence };
  }, [items]);
  // The domain band and the select are the capability filter: each choice
  // counts the records it would show, that is the records matching the
  // search in that capability. With no capability chosen these are exactly
  // the records in view, so the band agrees with the lanes and the header.
  const byChoice = useMemo(() => {
    const matching = query.trim()
      ? filterObservatoryRecords(benchmarks, query, "")
      : benchmarks;
    const byDomain = new Map<string, number>();
    for (const item of matching) {
      const id = item.classification.primaryDomain;
      byDomain.set(id, (byDomain.get(id) ?? 0) + 1);
    }
    return { all: matching.length, byDomain };
  }, [query]);
  const record = byId.get(selected)!;
  const hoveredRecord = hovered ? byId.get(hovered) : undefined;
  const selectedGroup = observatoryLayout.groups.find(
    (group) => group.id === record.classification.primaryDomain,
  );
  const reportOnly = inView.byEvidence.get("report-only") ?? 0;
  const outside = benchmarks.length - items.length;
  const memberships = atlas.crosswalk.filter(
    (row) => row.catalog_id === selected,
  );
  const isOutsideFilter = !visibleIds.has(selected);
  const selectedPosition = items.findIndex((item) => item.id === selected);

  // Stable, so the memoised ledger rows do not re-render on every hover.
  const focusedRef = useRef(false);
  focusedRef.current = cameraAction.type === "focus";
  const select = useCallback((id: string) => {
    setSelected(id);
    if (focusedRef.current)
      setCameraAction((value) => ({ id: value.id + 1, type: "focus" }));
  }, []);
  const recenter = () => {
    setZoom(1);
    setCameraAction((value) => ({ id: value.id + 1, type: "reset" }));
  };
  const selectNext = (key: string) => {
    const id = nextObservatorySelection(
      items.map((item) => item.id),
      selected,
      key,
    );
    if (id) select(id);
  };
  const revealLedger = () => {
    setShowLedger(true);
    requestAnimationFrame(() =>
      document.getElementById(tableHeadingId)?.focus(),
    );
  };
  // The canvas reports which label set is showing, and under automation
  // where every label went this frame: the stage keeps it as data-centroids
  // (z below 0 means behind the sphere's centre) for the tests.
  const onProjectedCentroids = useCallback((frame: ProjectedFrame) => {
    const stage = stageRef.current;
    if (!stage) return;
    const mode = frame.mode ?? "none";
    if (stage.dataset.labelMode !== mode) stage.dataset.labelMode = mode;
    if (frame.centroids)
      stage.dataset.centroids = JSON.stringify(frame.centroids);
  }, []);

  const domainLabels = observatoryLayout.groups
    .filter((group) => (inView.byDomain.get(group.id) ?? 0) > 0)
    .map((group) => ({
      key: `domain:${group.id}`,
      group,
      count: inView.byDomain.get(group.id) ?? 0,
    }));
  // A row with no records in view says which absence it is: the catalog
  // has none ("none"), or the filter leaves them as background ("none in
  // view").
  const rowLabels = observatoryLayout.groups.map((group) => ({
    key: `row:${group.id}`,
    group,
    count: inView.byDomain.get(group.id) ?? 0,
    empty: emptyCountWord(group.count),
  }));
  const laneLabel = (
    key: string,
    group: (typeof observatoryLayout.groups)[number],
    count: number,
  ) => (
    <span
      key={key}
      className="obs-lane-label"
      data-key={key}
      data-kind="domain"
      data-domain={group.id}
      data-domain-color={group.color}
    >
      <i style={{ background: group.color }} />
      <span>
        <CountText label={group.label} count={count} />
      </span>
    </span>
  );

  return (
    <section
      className={`kinetic-observatory ${showLedger ? "is-ledger-open" : ""}`}
      aria-labelledby="observatory-title"
    >
      {embedded ? (
        <h2 id="observatory-title" className="obs-sr-only">
          Interactive benchmark evidence observatory
        </h2>
      ) : (
        <div className="obs-intro">
          <h1 id="observatory-title">Observatory</h1>
          <p className="obs-deck">
            Every point is a real catalog record, placed by its primary
            capability. Positions are layout, not scores.
          </p>
        </div>
      )}

      <div className="obs-ledger-tools">
        <label className="obs-search">
          <Search size={16} />
          <span className="obs-sr-only">Search observatory records</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            // Whole at 320px (a phone's search sets 15px): a hint cut
            // mid-word would read as a different word.
            placeholder="Find a benchmark, family, source…"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear observatory search"
              onClick={() => setQuery("")}
            >
              <X size={14} />
            </button>
          )}
        </label>
        <label className="obs-domain-select">
          <span className="obs-sr-only">Filter observatory domain</span>
          <select
            aria-label="Filter observatory domain"
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
          >
            <option value="">
              {exactCountLabel("All domains", byChoice.all, CHOICE_EMPTY)}
            </option>
            {observatoryLayout.groups
              .filter((group) => group.count > 0)
              .map((group) => (
                <option key={group.id} value={group.id}>
                  {exactCountLabel(
                    group.label,
                    byChoice.byDomain.get(group.id) ?? 0,
                    CHOICE_EMPTY,
                  )}
                </option>
              ))}
          </select>
          {/* The select draws no arrow of its own (a native arrow sits
              inside its text box and can cut a count): this one sits in
              its padding. */}
          <ChevronDown size={15} aria-hidden="true" />
        </label>
        <div className="obs-ledger-actions">
          <button
            type="button"
            aria-expanded={showLedger}
            aria-controls={tableId}
            onClick={() => (showLedger ? setShowLedger(false) : revealLedger())}
          >
            <List size={16} />
            {showLedger ? "Hide" : "Open"} data ledger{" "}
            <span className="obs-ledger-count">{items.length}</span>
            <ArrowDown
              size={13}
              className={showLedger ? "obs-arrow-open" : ""}
            />
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(
                "unibench-observatory.csv",
                exportCsv(items),
                "text/csv;charset=utf-8",
              )
            }
          >
            <ArrowDownToLine size={15} />
            CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile("unibench-observatory.json", exportJson(items))
            }
          >
            Full JSON
          </button>
        </div>
      </div>

      <div className="obs-instrument">
        <div className="obs-toolbar">
          <div
            className="obs-layout-tabs has-sliding-indicator"
            ref={layoutTabs}
            role="group"
            aria-label="Visualization layout"
          >
            {(Object.keys(observatoryModes) as ObservatoryMode[]).map((key) => {
              const Icon = icons[key];
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={mode === key}
                  onClick={() => {
                    setMode(key);
                    recenter();
                  }}
                >
                  <Icon size={15} />
                  {observatoryModes[key].label}
                </button>
              );
            })}
          </div>
          <div className="obs-toolbar-right">
            <span className="obs-point-key">
              <i /> One point = one record
            </span>
            {/* A command, not a toggle: its name says what it will do. */}
            <button
              type="button"
              className="obs-pause"
              onClick={() => {
                if (cameraAction.type === "focus") {
                  recenter();
                  setPaused(false);
                } else setPaused((value) => !value);
              }}
              disabled={reducedMotion || mode === "matrix"}
              aria-label={
                paused || cameraAction.type === "focus"
                  ? "Resume atlas rotation"
                  : "Pause atlas rotation"
              }
            >
              {paused ||
              cameraAction.type === "focus" ||
              reducedMotion ||
              mode === "matrix" ? (
                <Play size={14} />
              ) : (
                <Pause size={14} />
              )}
              <span>
                {reducedMotion
                  ? "Reduced motion"
                  : mode === "matrix"
                    ? "Static layout"
                    : cameraAction.type === "focus"
                      ? "Focused"
                      : paused
                        ? "Paused"
                        : held
                          ? "Held"
                          : "Motion on"}
              </span>
            </button>
          </div>
        </div>
        {mode === "evidence" && (
          <div
            className="obs-evidence-key"
            role="group"
            aria-label="Evidence category counts"
          >
            {/* Set in sentence case by the sheet (the words are pinned in
                this form by an existing test). */}
            <span className="obs-evidence-note">
              CATEGORIES, NOT CONFIDENCE
            </span>
            {/* From a 700px stage the plane labels carry these names and
                counts and the header the note, so the whole key is kept for
                assistive technology only. */}
            {observatoryLayout.evidenceLayers.map((layer) => {
              const count = inView.byEvidence.get(layer.id) ?? 0;
              return (
                <span key={layer.id} className="obs-key-item">
                  <i
                    className={layer.id === "report-only" ? "obs-hollow" : ""}
                  />
                  {layer.label}
                  {count > 0 ? (
                    <b>{count.toLocaleString("en")}</b>
                  ) : (
                    <span className="obs-key-none">{planeEmpty(layer.id)}</span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        <div className="obs-stage-layout">
          <div className="obs-stage" data-layout={mode} ref={stageRef}>
            <div className="obs-stage-header">
              <span>
                {observatoryModes[mode].label} layout
                {/* From a 700px stage the evidence key's note reads here,
                    in the header, instead of in a band of its own (the key
                    keeps it, and its counts, for assistive technology). */}
                {mode === "evidence" && (
                  <span className="obs-header-note" aria-hidden="true">
                    {" "}
                    · categories, not confidence
                  </span>
                )}
              </span>
              <span>
                {items.length} / {benchmarks.length} records
              </span>
            </div>
            <ObservatoryCanvas
              mode={mode}
              selected={selected}
              visibleIds={visibleIds}
              paused={paused}
              reducedMotion={reducedMotion}
              zoom={zoom}
              onSelect={select}
              onHover={setHovered}
              descriptionId={descriptionId}
              cameraAction={cameraAction}
              labels={labelsRef}
              onProjectedCentroids={onProjectedCentroids}
              onHeldChange={setHeld}
              onZoomFloor={setZoomFloor}
            />
            {/* Labels live outside the point field: in a lane each side from
                700px, joined to their clusters by leaders the canvas paints
                beneath the points; the matrix's rows are named beside their
                first column at every width. The domain band below is the
                list and the control, so the labels are presentation only. */}
            <div className="obs-labels" ref={labelsRef} aria-hidden="true">
              <div className="obs-lane obs-lane-left">
                {domainLabels.map(({ key, group, count }) =>
                  laneLabel(key, group, count),
                )}
                {observatoryLayout.evidenceLayers.map((layer) => (
                  <span
                    key={layer.id}
                    className="obs-lane-label"
                    data-key={`plane:${layer.id}`}
                    data-kind="plane"
                  >
                    <i
                      className={
                        layer.id === "report-only" ? "obs-plane-hollow" : ""
                      }
                    />
                    <PlaneText
                      id={layer.id}
                      label={layer.label}
                      count={inView.byEvidence.get(layer.id) ?? 0}
                    />
                  </span>
                ))}
              </div>
              <div className="obs-lane obs-lane-right">
                {domainLabels.map(({ key, group, count }) =>
                  laneLabel(key, group, count),
                )}
              </div>
              <div className="obs-rows">
                {rowLabels.map(({ key, group, count, empty }) => (
                  <span
                    key={key}
                    className="obs-row-label"
                    data-key={key}
                    data-kind="row"
                    data-domain={group.id}
                    data-domain-color={group.color}
                  >
                    {/* One inline run, so the space either side of the
                        middle dot is the same. */}
                    <span>
                      <CountText
                        label={group.label}
                        count={count}
                        empty={empty}
                      />
                    </span>
                  </span>
                ))}
              </div>
              {/* Below 700px each evidence plane is named in a narrow lane
                  of its own; the key above the stage gives the counts. */}
              <div className="obs-planes">
                {observatoryLayout.evidenceLayers.map((layer) => (
                  <span
                    key={layer.id}
                    className="obs-plane-label"
                    data-key={`plane:${layer.id}`}
                    data-kind="plane"
                  >
                    <i
                      className={
                        layer.id === "report-only" ? "obs-plane-hollow" : ""
                      }
                    />
                    <span>{layer.label}</span>
                  </span>
                ))}
              </div>
              <span
                key={record.id}
                className="obs-selected-label"
                data-id={record.id}
              >
                {record.name}
              </span>
            </div>
            <div className="obs-stage-bottom">
              <span>
                {hoveredRecord ? (
                  hoveredRecord.name
                ) : (
                  <>
                    <span className="obs-axis-label">
                      {mode === "matrix"
                        ? "Capability rows · record order"
                        : "Schematic space · positions are not scores"}
                    </span>
                    <br />
                    {/* "Scroll sideways" only where the matrix scrolls (the
                        canvas marks the stage with data-scrolls). */}
                    {mode === "matrix" ? (
                      <>
                        <span className="obs-hint-scroll">
                          Scroll sideways ·{" "}
                        </span>
                        Select a point
                      </>
                    ) : (
                      "Drag to orbit · Select a point"
                    )}
                  </>
                )}
              </span>
              <div className="obs-camera-controls">
                <button
                  type="button"
                  className="obs-camera-action"
                  onClick={recenter}
                  aria-label="Recenter visualization"
                >
                  <RotateCcw size={15} />
                  <span>Recenter</span>
                </button>
                <button
                  type="button"
                  className="obs-camera-action"
                  disabled={isOutsideFilter || mode === "matrix"}
                  aria-pressed={cameraAction.type === "focus"}
                  onClick={() => {
                    if (cameraAction.type === "focus") recenter();
                    else {
                      setZoom(1.25);
                      setCameraAction((value) => ({
                        id: value.id + 1,
                        type: "focus",
                      }));
                    }
                  }}
                  aria-label="Focus selected domain"
                >
                  <Focus size={15} />
                  <span>Focus</span>
                </button>
                <div
                  className="obs-zoom"
                  role="group"
                  aria-label="Visualization zoom"
                >
                  <button
                    type="button"
                    disabled={zoom <= zoomFloor}
                    aria-label="Zoom out"
                    onClick={() =>
                      setZoom((value) =>
                        Math.max(
                          zoomFloor,
                          Math.round((value - 0.1) * 10) / 10,
                        ),
                      )
                    }
                  >
                    <Minus size={15} />
                  </button>
                  <button
                    type="button"
                    className="obs-zoom-reset"
                    onClick={() => setZoom(1)}
                    aria-label="Reset zoom"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    disabled={zoom >= 1.5}
                    aria-label="Zoom in"
                    onClick={() =>
                      setZoom((value) =>
                        Math.min(1.5, Math.round((value + 0.1) * 10) / 10),
                      )
                    }
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
            </div>
            {!items.length && (
              <div className="obs-empty">
                <Search size={26} />
                <h3>No matching records</h3>
                <p>
                  Try a benchmark name, family, source, or a different domain.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setDomain("");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>

          <aside
            className={`obs-inspector ${inspectorExpanded ? "is-expanded" : ""}`}
            aria-label="Selected benchmark evidence"
          >
            <div className="obs-inspector-top">
              <span>Selected record</span>
              <button
                type="button"
                className="obs-inspector-expand"
                aria-expanded={inspectorExpanded}
                onClick={() => setInspectorExpanded((value) => !value)}
              >
                {inspectorExpanded ? "Less" : "Details"}
                <Plus size={14} />
              </button>
            </div>
            {/* The record's own text is keyed by its id, so a new selection
                crossfades in (unrelated records never morph into each other)
                while the controls around it keep their focus and state. */}
            <div
              key={`domain-${record.id}`}
              className="obs-selected-domain obs-record-swap"
              style={{ color: selectedGroup?.color }}
            >
              <i style={{ background: selectedGroup?.color }} />
              {selectedGroup?.label || "Unresolved"}
              <span className="obs-compact-evidence">
                / {evidenceLabel(record.verification_status)}
              </span>
            </div>
            <h3 key={`name-${record.id}`} className="obs-record-swap">
              {record.name}
            </h3>
            <span
              key={`id-${record.id}`}
              className="obs-record-id obs-record-swap"
            >
              {record.id}
            </span>
            <p className="obs-sr-only" aria-live="polite" aria-atomic="true">
              Selected {record.name}. Evidence:{" "}
              {evidenceLabel(record.verification_status)}.
            </p>
            {isOutsideFilter && (
              <p className="obs-outside" role="status">
                This selection is outside the current filters.{" "}
                <button
                  type="button"
                  onClick={() => {
                    setDomain("");
                    setQuery("");
                  }}
                >
                  Show record
                </button>
              </p>
            )}
            <div className="obs-inspector-rule" />
            <dl
              key={`facts-${record.id}`}
              className="obs-record-facts obs-record-swap"
            >
              <div>
                <dt>Evidence</dt>
                <dd>
                  <i
                    className={
                      record.verification_status === "report-only"
                        ? "obs-hollow"
                        : "obs-filled"
                    }
                  />
                  {evidenceLabel(record.verification_status)}
                </dd>
              </div>
              <div>
                <dt>Record type</dt>
                <dd>{record.kind || "Unknown"}</dd>
              </div>
              <div>
                <dt>Last checked</dt>
                <dd>
                  {record.checked_on ? formatDay(record.checked_on) : "Undated"}
                </dd>
              </div>
              <div>
                <dt>Classification</dt>
                <dd>{record.classification.confidence}</dd>
              </div>
            </dl>
            <p
              key={`note-${record.id}`}
              className="obs-record-note obs-record-swap"
            >
              {record.notes ||
                record.classification.rationale[0] ||
                "Inspect the source links for the original benchmark definition and evaluation conditions."}
            </p>
            <div className="obs-source-links">
              {onInspect && (
                <button
                  type="button"
                  className="obs-open-record"
                  onClick={() => onInspect(record.id)}
                >
                  Open record in catalog <ArrowUpRight size={14} />
                </button>
              )}
              {references(record)
                .slice(0, 3)
                .map(([label, url]) => (
                  <a
                    key={label}
                    href={safeUrl(url)!}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {label === "Reference" ? "Open primary reference" : label}
                    <ArrowUpRight size={14} />
                  </a>
                ))}
              {references(record).length === 0 && (
                <p>No retrievable reference URL in this catalog record.</p>
              )}
            </div>
            <details className="obs-details">
              <summary>
                Complete record & provenance <Plus size={13} />
              </summary>
              <dl>
                {Object.entries(record)
                  .filter(([key]) => key !== "classification")
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt>{key.replaceAll("_", " ")}</dt>
                      <dd>
                        {value === "" || value == null
                          ? "Unknown"
                          : String(value)}
                      </dd>
                    </div>
                  ))}
              </dl>
              <p>
                All capability assignments:{" "}
                {record.classification.leaves.map(leafLabel).join(" · ") ||
                  "Unresolved"}
              </p>
              <p>
                All domains:{" "}
                {record.classification.domains
                  .map((id) => domainFor(id)?.label || id)
                  .join(" · ") || "Unresolved"}
              </p>
              {record.classification.rationale.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
              {Object.entries(record.classification.facets).map(
                ([key, values]) => (
                  <p key={key}>
                    {key}: {values.join(" · ")}
                  </p>
                ),
              )}
              {memberships.length > 0 && (
                <div>
                  <h4>Release appearances</h4>
                  {memberships.map((row, index) => (
                    <p key={`${row.release}-${index}`}>
                      <strong>
                        {row.release} / {row.reported_benchmark}
                      </strong>
                      <br />
                      {row.conditions_or_notes ||
                        "No additional condition supplied."}
                      {safeUrl(row.source_url) && (
                        <a
                          href={safeUrl(row.source_url)!}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Release source <ArrowUpRight size={12} />
                        </a>
                      )}
                    </p>
                  ))}
                </div>
              )}
              {references(record).map(([label, url]) => (
                <a
                  key={label}
                  href={safeUrl(url)!}
                  target="_blank"
                  rel="noreferrer"
                >
                  {label}
                  <ArrowUpRight size={12} />
                </a>
              ))}
            </details>
            <div className="obs-selection-nav">
              <span aria-live="polite">
                {selectedPosition < 0
                  ? "Outside the filter"
                  : `${selectedPosition + 1} / ${items.length}`}
              </span>
              <div>
                <button
                  type="button"
                  aria-label="Previous benchmark"
                  disabled={!items.length}
                  onClick={() => selectNext("ArrowLeft")}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Next benchmark"
                  disabled={!items.length}
                  onClick={() => selectNext("ArrowRight")}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </aside>
        </div>

        <div
          className="obs-domain-band"
          role="group"
          aria-label={
            query.trim()
              ? "Filter by primary domain, counting the records that match the search"
              : "Filter by primary domain"
          }
        >
          <button
            type="button"
            className={!domain ? "is-active" : ""}
            aria-pressed={!domain}
            aria-label={bandName("All domains", byChoice.all)}
            onClick={() => setDomain("")}
          >
            <BandText label="All domains" count={byChoice.all} />
          </button>
          {observatoryLayout.groups
            .filter((group) => group.count > 0)
            .map((group) => (
              <button
                type="button"
                key={group.id}
                className={domain === group.id ? "is-active" : ""}
                aria-pressed={domain === group.id}
                aria-label={bandName(
                  group.label,
                  byChoice.byDomain.get(group.id) ?? 0,
                )}
                onClick={() => setDomain(domain === group.id ? "" : group.id)}
              >
                <i
                  style={{ background: group.color }}
                  data-domain-color={group.color}
                />
                <BandText
                  label={group.label}
                  count={byChoice.byDomain.get(group.id) ?? 0}
                />
              </button>
            ))}
        </div>
        <div className="obs-caption" id={descriptionId}>
          <span>
            <b>Reading the map</b> {observatoryModes[mode].caption}{" "}
            {mode === "atlas" &&
              "Dashed links show the selected record's supplied domain memberships. "}
            Classification is inferred metadata.
            {outside > 0 && (
              <>
                {" "}
                <span className="obs-ghost-note">
                  {outside} {plural(outside, "record")} outside the current
                  filter {outside === 1 ? "is" : "are"} drawn faint as
                  background;{" "}
                  {domain
                    ? "the counts on the stage are the records in view, and each domain button counts the records it would show."
                    : "the counts above are the records in view."}
                </span>
              </>
            )}
          </span>
          <span>
            <i className="obs-hollow" />
            {reportOnly
              ? `${reportOnly} report-only ${plural(reportOnly, "record")} in this view`
              : "No report-only records in this view"}
          </span>
        </div>
      </div>

      <div id={tableId} hidden={!showLedger} className="obs-ledger">
        <div className="obs-ledger-heading">
          <div>
            <span className="obs-eyebrow">The complete view</span>
            <h2 id={tableHeadingId} tabIndex={-1}>
              Every record. Exact evidence.
            </h2>
          </div>
          <span>
            {items.length} of {benchmarks.length} records · No sampling
          </span>
        </div>
        <p>
          Choose a record to inspect every supplied field. CSV contains key
          catalog fields; Full JSON retains complete records, classifications,
          and linked release appearances. Missing values remain unknown.
        </p>
        <div
          className="obs-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="All matching benchmark records, horizontally scrollable"
        >
          <table>
            <caption className="obs-sr-only">
              All {items.length} filtered benchmark records, from the bundled
              catalog, checked {checkedRange}. No numeric performance is encoded
              in this map.
            </caption>
            <thead>
              <tr>
                <th scope="col">Benchmark / record ID</th>
                <th scope="col">Primary domain</th>
                <th scope="col">Kind</th>
                <th scope="col">Evidence</th>
                <th scope="col">Checked</th>
                <th scope="col">Source</th>
                <th scope="col">Reference</th>
              </tr>
            </thead>
            <LedgerRows items={items} selected={selected} onSelect={select} />
          </table>
        </div>
        {!items.length && <p>No records match these filters.</p>}
      </div>
      <div className="obs-footnote">
        <span>
          <span className="obs-footnote-symbol">↳</span> Source: recovered
          UniBench benchmark catalog · checked {checkedRange} · These are
          catalog entries, not model-performance observations.
        </span>
        {onNavigate && (
          <button type="button" onClick={() => onNavigate("sources")}>
            Source registry <ArrowUpRight size={13} />
          </button>
        )}
      </div>
    </section>
  );
}

/** The ledger's rows change only with the filter and the selection, never
    with a hover over the field. */
const LedgerRows = memo(function LedgerRows({
  items,
  selected,
  onSelect,
}: {
  items: Benchmark[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <tbody>
      {items.map((item) => (
        <tr
          key={item.id}
          className={item.id === selected ? "is-current" : undefined}
        >
          <th scope="row">
            <button
              type="button"
              aria-current={item.id === selected ? "true" : undefined}
              onClick={() => onSelect(item.id)}
            >
              {item.name}
              <span>{item.id}</span>
            </button>
          </th>
          <td>
            {domainFor(item.classification.primaryDomain)?.label ||
              "Unresolved"}
          </td>
          <td>{item.kind || "Unknown"}</td>
          <td>{evidenceLabel(item.verification_status)}</td>
          <td>{item.checked_on ? formatDay(item.checked_on) : "Undated"}</td>
          <td>{item.source}</td>
          <td>
            {safeUrl(item.canonical_url || item.evidence_url) ? (
              <a
                href={safeUrl(item.canonical_url || item.evidence_url)!}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open source for ${item.name} (opens in a new tab)`}
              >
                Source <ArrowUpRight size={12} />
              </a>
            ) : (
              "Not supplied"
            )}
          </td>
        </tr>
      ))}
    </tbody>
  );
});
