import { useEffect, useId, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleDot,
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
  atlas,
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
} from "../../lib/catalog";
import {
  filterObservatoryRecords,
  nextObservatorySelection,
  observatoryModes,
} from "../../lib/observatory";
import type { ObservatoryMode } from "../../lib/observatory";
import ObservatoryCanvas, { observatoryLayout } from "./ObservatoryCanvas";
// Styles: observatory.css, which dashboard.tsx loads in cascade order.

interface Props {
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
  const [showLedger, setShowLedger] = useState(false);
  const [inspectorExpanded, setInspectorExpanded] = useState(false);
  const [cameraAction, setCameraAction] = useState<{
    id: number;
    type: "reset" | "focus";
  }>({ id: 0, type: "reset" });
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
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
  const record = byId.get(selected)!;
  const hoveredRecord = hovered ? byId.get(hovered) : undefined;
  const selectedGroup = observatoryLayout.groups.find(
    (group) => group.id === record.classification.primaryDomain,
  );
  const reportOnly = items.filter(
    (item) => item.verification_status === "report-only",
  ).length;
  const memberships = atlas.crosswalk.filter(
    (row) => row.catalog_id === selected,
  );
  const isOutsideFilter = !visibleIds.has(selected);
  const selectedPosition = items.findIndex((item) => item.id === selected);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const select = (id: string) => {
    setSelected(id);
    if (cameraAction.type === "focus")
      setCameraAction((value) => ({ id: value.id + 1, type: "focus" }));
  };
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

  return (
    <section
      className={`kinetic-observatory ${showLedger ? "is-ledger-open" : ""}`}
      aria-labelledby="observatory-title"
    >
      {embedded && (
        <h2 id="observatory-title" className="obs-sr-only">
          Interactive benchmark evidence observatory
        </h2>
      )}
      {!embedded && (
        <>
          <div className="obs-intro">
            <div>
              <p className="obs-eyebrow">
                <span /> THE EVIDENCE OBSERVATORY{" "}
                <span className="obs-edition">/ 01</span>
              </p>
              <h1 id="observatory-title">
                Intelligence, <em>in perspective.</em>
              </h1>
              <p className="obs-deck">
                Explore the shape of AI evaluation. Every point is a real
                benchmark.
                <br className="obs-desktop-break" /> Follow a signal from its
                domain to its original evidence.
              </p>
            </div>
            <div className="obs-intro-actions">
              <button
                type="button"
                className="obs-primary-button"
                onClick={() =>
                  onNavigate ? onNavigate("catalog") : revealLedger()
                }
              >
                Explore the catalog <ArrowUpRight size={17} />
              </button>
              <span className="obs-snapshot">
                Catalog checked {checkedDates.at(-1) || "unknown"}
              </span>
            </div>
          </div>

          <div className="obs-stat-strip" aria-label="Catalog coverage">
            <div>
              <strong>{benchmarks.length}</strong>
              <span>BENCHMARK RECORDS</span>
              <small>Every record plotted</small>
            </div>
            <div>
              <strong>
                {
                  observatoryLayout.groups.filter(
                    (group) => group.count && group.id !== "unresolved",
                  ).length
                }
                <i>
                  {" "}
                  +{" "}
                  {observatoryLayout.groups.find(
                    (group) => group.id === "unresolved",
                  )?.count || 0}
                </i>
              </strong>
              <span>DOMAINS + UNRESOLVED RECORDS</span>
              <small>Primary taxonomy assignments</small>
            </div>
            <div>
              <strong>{atlas.releases.length}</strong>
              <span>RELEASE REFERENCES</span>
              <small>Linked catalog appearances</small>
            </div>
            <div className="obs-stat-note">
              <span className="obs-mini-cross">+</span>
              <p>
                Move through the evidence.
                <br />
                <em>Keep the context intact.</em>
              </p>
            </div>
          </div>
        </>
      )}

      <div className="obs-ledger-tools">
        <label className="obs-search">
          <Search size={16} />
          <span className="obs-sr-only">Search observatory records</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a benchmark, family, or source…"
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
            <option value="">All domains</option>
            {observatoryLayout.groups
              .filter((group) => group.count > 0)
              .map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label} · {group.count}
                </option>
              ))}
          </select>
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
            <span>{items.length}</span>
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
            className="obs-layout-tabs"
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
                reducedMotion
                  ? "Reduced motion: atlas rotation off"
                  : mode === "matrix"
                    ? "Static layout: atlas rotation off"
                    : paused || cameraAction.type === "focus"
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
                    : paused || cameraAction.type === "focus"
                      ? "Resume"
                      : "Pause"}
              </span>
            </button>
          </div>
        </div>
        {mode === "evidence" && (
          <div
            className="obs-evidence-key"
            aria-label="Evidence category counts"
          >
            <span>CATEGORIES, NOT CONFIDENCE</span>
            {observatoryLayout.evidenceLayers.map((layer) => (
              <span key={layer.id}>
                <i className={layer.id === "report-only" ? "obs-hollow" : ""} />
                {layer.label}
                <b>
                  {
                    items.filter(
                      (item) => item.verification_status === layer.id,
                    ).length
                  }
                </b>
              </span>
            ))}
          </div>
        )}

        <div className="obs-stage-layout">
          <div className="obs-stage" data-layout={mode}>
            <div className="obs-stage-header">
              <span>
                Fig. 1 · {mode[0].toUpperCase() + mode.slice(1)} projection
              </span>
              <span>
                {items.length} of {benchmarks.length} records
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
            />
            <div className="obs-stage-bottom">
              <span>
                <span className="obs-axis-label">
                  {mode === "matrix"
                    ? "TAXONOMY / RECORD ORDER"
                    : "X · Y · Z / SCHEMATIC SPACE"}
                </span>
                <br />
                {hoveredRecord
                  ? hoveredRecord.name
                  : mode === "matrix"
                    ? "Scroll to explore · Select a point"
                    : "Drag to orbit · Select a point"}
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
                    disabled={zoom <= 0.7}
                    aria-label="Zoom out"
                    onClick={() =>
                      setZoom((value) =>
                        Math.max(0.7, Math.round((value - 0.1) * 10) / 10),
                      )
                    }
                  >
                    <Minus size={15} />
                  </button>
                </div>
                <button
                  type="button"
                  className="obs-zoom-reset"
                  onClick={() => setZoom(1)}
                  aria-label={`Reset zoom, ${Math.round(zoom * 100)}%`}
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
              <span>SELECTED RECORD</span>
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
            <div
              className="obs-selected-domain"
              style={{ color: selectedGroup?.color }}
            >
              <CircleDot size={14} />
              {selectedGroup?.label || "Unresolved"}
              <span className="obs-compact-evidence">
                /{" "}
                {evidenceLabels[record.verification_status] ||
                  record.verification_status ||
                  "Unknown"}
              </span>
            </div>
            <h2>{record.name}</h2>
            <span className="obs-record-id">{record.id}</span>
            <p className="obs-sr-only" aria-live="polite" aria-atomic="true">
              Selected {record.name}. Evidence:{" "}
              {evidenceLabels[record.verification_status] ||
                record.verification_status ||
                "Unknown"}
              .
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
            <dl className="obs-record-facts">
              <div>
                <dt>Evidence</dt>
                <dd>
                  <i
                    className={
                      record.verification_status === "report-only"
                        ? "obs-hollow"
                        : ""
                    }
                  />
                  {evidenceLabels[record.verification_status] ||
                    record.verification_status ||
                    "Unknown"}
                </dd>
              </div>
              <div>
                <dt>Record type</dt>
                <dd>{record.kind || "Unknown"}</dd>
              </div>
              <div>
                <dt>Last checked</dt>
                <dd>{record.checked_on || "Unknown"}</dd>
              </div>
              <div>
                <dt>Classification</dt>
                <dd>{record.classification.confidence}</dd>
              </div>
            </dl>
            <p className="obs-record-note">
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
                  <h3>Release appearances</h3>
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
                  ? "OUTSIDE FILTER"
                  : `${String(selectedPosition + 1).padStart(3, "0")} / ${items.length}`}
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

        <div className="obs-domain-band" aria-label="Filter by primary domain">
          <button
            type="button"
            className={!domain ? "is-active" : ""}
            aria-pressed={!domain}
            onClick={() => setDomain("")}
          >
            <span>All domains</span>
            <b>{benchmarks.length}</b>
          </button>
          {observatoryLayout.groups
            .filter((group) => group.count > 0)
            .map((group) => (
              <button
                type="button"
                key={group.id}
                className={domain === group.id ? "is-active" : ""}
                aria-pressed={domain === group.id}
                onClick={() => setDomain(domain === group.id ? "" : group.id)}
              >
                <i style={{ background: group.color }} />
                <span>{group.label}</span>
                <b>{group.count}</b>
              </button>
            ))}
        </div>
        <div className="obs-caption" id={descriptionId}>
          <span>
            <b>READING THE MAP</b> {observatoryModes[mode].caption} Dashed links
            show the selected record's supplied domain memberships.
            Classification is inferred metadata.
          </span>
          <span>
            <i className="obs-hollow" />
            {reportOnly} report-only records in this view
          </span>
        </div>
      </div>

      <div id={tableId} hidden={!showLedger} className="obs-ledger">
        <div className="obs-ledger-heading">
          <div>
            <span className="obs-eyebrow">THE COMPLETE VIEW</span>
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
              catalog, checked {checkedDates.at(-1)}. No numeric performance is
              encoded in this map.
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
            <tbody>
              {items.map((item) => (
                <tr key={item.id} aria-selected={item.id === selected}>
                  <th scope="row">
                    <button type="button" onClick={() => select(item.id)}>
                      {item.name}
                      <span>{item.id}</span>
                    </button>
                  </th>
                  <td>
                    {domainFor(item.classification.primaryDomain)?.label ||
                      "Unresolved"}
                  </td>
                  <td>{item.kind || "Unknown"}</td>
                  <td>
                    {evidenceLabels[item.verification_status] ||
                      item.verification_status ||
                      "Unknown"}
                  </td>
                  <td>{item.checked_on || "Unknown"}</td>
                  <td>{item.source}</td>
                  <td>
                    {safeUrl(item.canonical_url || item.evidence_url) ? (
                      <a
                        href={safeUrl(item.canonical_url || item.evidence_url)!}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open source for ${item.name}`}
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
          </table>
        </div>
        {!items.length && <p>No records match these filters.</p>}
      </div>
      <div className="obs-footnote">
        <span>
          <span className="obs-footnote-symbol">↳</span> Source: recovered
          UniBench benchmark catalog ·{" "}
          {checkedDates.length > 1
            ? `${checkedDates[0]} to ${checkedDates.at(-1)}`
            : checkedDates[0]}{" "}
          · These are catalog entries, not model-performance observations.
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
