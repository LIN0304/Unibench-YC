import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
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
import { useReducedMotion } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import "./strata.css";

const orderedSources = [...scoreSources].sort(
  (a, b) =>
    (a.publishedAt || "9999").localeCompare(b.publishedAt || "9999") ||
    a.id.localeCompare(b.id),
);
const columns = orderedSources.map((source) => ({
  source,
  rows: scoreObservations.filter((o) => o.sourceId === source.id),
}));
const total = columns.length;
const columnSpacing = 64;
const chartWidth = Math.max(1150, total * columnSpacing + 62);

export function EvidenceStrata({
  onSource,
}: {
  onSource: (source: string) => void;
}) {
  const [through, setThrough] = useState(total);
  const [selectedId, setSelectedId] = useState(
    columns
      .filter(({ source, rows }) => source.publishedAt && rows.length > 0)
      .at(-1)?.source.id ||
      orderedSources[0]?.id ||
      "",
  );
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // The system preference or the dashboard's Motion switch: either stops the
  // replay and makes column scrolling immediate, live.
  const reduced = useReducedMotion();
  const section = useRef<HTMLElement>(null);
  const chartScroller = useRef<HTMLDivElement>(null);
  const [revealRequest, setRevealRequest] = useState(0);
  const [visible, setVisible] = useState(false);
  const selected =
    columns.find((c) => c.source.id === selectedId) || columns[0];
  const selectedIndex = Math.max(
    0,
    columns.findIndex((column) => column.source.id === selectedId),
  );
  const visibleRows = useMemo(
    () => columns.slice(0, through).flatMap((c) => c.rows),
    [through],
  );
  const numeric = selected.rows.filter((r) => r.value !== null).length;
  const providers = [
    ...new Set(
      selected.rows.map(
        (r) => frontierModelById.get(r.modelId)?.provider || "Unknown",
      ),
    ),
  ];
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    if (section.current) observer.observe(section.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible || reduced) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      setThrough((current) => {
        const next = Math.min(total, current + 1);
        setSelectedId(orderedSources[Math.max(0, next - 1)].id);
        if (next === total) setPlaying(false);
        return next;
      });
    }, 850);
    return () => clearInterval(timer);
  }, [playing, visible, reduced]);
  useEffect(() => {
    const scroller = chartScroller.current;
    if (!scroller) return;
    const revealSelected = (animate: boolean) => {
      const column = [
        ...scroller.querySelectorAll<SVGGElement>(".strata-column"),
      ].find((element) => element.dataset.sourceId === selectedId);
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
    revealSelected(true);
    let width = scroller.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === scroller.clientWidth) return;
      width = scroller.clientWidth;
      revealSelected(false);
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selectedId, reduced, revealRequest]);
  const pick = (index: number) => {
    if (index < 0 || index >= total) return;
    setSelectedId(orderedSources[index].id);
    setRevealRequest((request) => request + 1);
    setThrough((n) => Math.max(n, index + 1));
    setPlaying(false);
  };
  return (
    <section
      className={`evidence-strata ${expanded ? "is-expanded" : ""}`}
      ref={section}
      aria-label="Evidence publication strata"
      data-motion={playing && visible && !reduced ? "playing" : "paused"}
    >
      <header className="strata-header">
        <div>
          <span className="instrument-kicker">02 / EVIDENCE OVER TIME</span>
          <h2>Every observation leaves a trace.</h2>
          <p>
            One voxel, one acquired score cell. Build the collection in
            publication order.
          </p>
        </div>
        <button
          className="button"
          onClick={() => setExpanded(!expanded)}
          aria-pressed={expanded}
        >
          <Layers3 size={16} />
          {expanded ? "Stack layers" : "Expand layers"}
        </button>
      </header>
      <div className="strata-workspace">
        <div className="strata-main">
          <div className="strata-readout">
            <span>
              {String(through).padStart(2, "0")} / {total} REPORTS
            </span>
            <span>
              <strong>{visibleRows.length.toLocaleString("en")}</strong> SCORE
              CELLS
            </span>
            <span>ISOMETRIC / COUNT</span>
          </div>
          <div
            className="strata-scroll"
            ref={chartScroller}
            tabIndex={0}
            role="region"
            aria-label="Publication voxel chart, scroll horizontally for all reports"
          >
            <svg
              className="strata-svg"
              viewBox={`0 0 ${chartWidth} 320`}
              style={{ minWidth: chartWidth }}
              aria-label={`${visibleRows.length} acquired score cells across ${through} reports; height indicates record count, not model performance.`}
              role="group"
            >
              <defs>
                <pattern
                  id="strata-grid"
                  width="28"
                  height="28"
                  patternUnits="userSpaceOnUse"
                >
                  <circle
                    cx="1"
                    cy="1"
                    r="0.6"
                    fill="currentColor"
                    opacity="0.22"
                  />
                </pattern>
              </defs>
              <rect width={chartWidth} height="320" fill="url(#strata-grid)" />
              <path
                d={`M30 261 L${chartWidth - 30} 261`}
                stroke="currentColor"
                opacity=".22"
              />
              {columns.map(({ source, rows }, ci) => (
                <g
                  key={source.id}
                  data-source-id={source.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect publication ${ci + 1}: ${source.name}, ${rows.length} acquired score cells`}
                  aria-pressed={source.id === selectedId}
                  onClick={() => pick(ci)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      pick(ci);
                    }
                  }}
                  className={`strata-column ${ci < through ? "is-revealed" : ""} ${source.id === selectedId ? "is-selected" : ""}`}
                  style={
                    {
                      "--strata-color": providerColor(
                        frontierModelById.get(rows[0]?.modelId)?.provider || "",
                      ),
                    } as CSSProperties
                  }
                >
                  <title>
                    {source.name} · {rows.length} acquired cells ·{" "}
                    {source.publishedAt || "Undated"}
                  </title>
                  <rect
                    x={24 + ci * columnSpacing}
                    y="20"
                    width="60"
                    height="296"
                    fill="transparent"
                  />
                  <g
                    className="strata-voxels"
                    transform={`translate(${52 + ci * columnSpacing},${232 - (ci % 2) * 8})`}
                  >
                    {rows.map((row, ri) => {
                      const x = ri % 4,
                        z = Math.floor(ri / 4) % 4,
                        layer = Math.floor(ri / 16);
                      return (
                        <g
                          key={row.id}
                          className={`strata-voxel ${row.value === null ? "is-missing" : ""}`}
                          transform={`translate(${(x - z) * 5},${(x + z) * 2.5 - layer * (expanded ? 7.2 : 5.2)})`}
                          data-observation-id={row.id}
                          data-missing={row.value === null}
                        >
                          <path
                            d="M0 0l5 -2.5 5 2.5 -5 2.5Z"
                            className="voxel-top"
                          />
                          <path d="M0 0v5l5 2.5V2.5Z" className="voxel-left" />
                          <path
                            d="M5 2.5v5l5 -2.5V0Z"
                            className="voxel-right"
                          />
                        </g>
                      );
                    })}
                  </g>
                  <line
                    x1={52 + ci * columnSpacing}
                    x2={52 + ci * columnSpacing}
                    y1="252"
                    y2="266"
                    stroke="currentColor"
                    opacity=".4"
                  />
                  <text x={52 + ci * columnSpacing} y="287" textAnchor="middle">
                    {source.publishedAt?.slice(5) || "UNDATED"}
                  </text>
                  <text
                    x={52 + ci * columnSpacing}
                    y="310"
                    textAnchor="middle"
                    className="strata-count"
                  >
                    {rows.length}
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <div className="strata-controls">
            <button
              className="icon-button"
              aria-label={
                playing ? "Pause publication replay" : "Replay publications"
              }
              disabled={reduced}
              onClick={() => {
                if (!playing && through === total) setThrough(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              className="icon-button"
              aria-label="Show all publications"
              onClick={() => {
                setPlaying(false);
                setThrough(total);
              }}
            >
              <RotateCcw size={15} />
            </button>
            <label className="strata-scrubber">
              <span className="sr-only">Publication replay position</span>
              <input
                type="range"
                min="0"
                max={total}
                step="1"
                value={through}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setPlaying(false);
                  setThrough(n);
                  if (n) setSelectedId(orderedSources[n - 1].id);
                }}
              />
            </label>
            <span>
              {reduced ? "MANUAL / REDUCED MOTION" : "PUBLICATION ORDER"}
            </span>
          </div>
          <div
            className="strata-report-list"
            aria-label="Select a source report"
          >
            {columns.map(({ source, rows }, index) => (
              <button
                key={source.id}
                aria-pressed={source.id === selectedId}
                onClick={() => pick(index)}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <span>{source.name}</span>
                <small>{rows.length}</small>
              </button>
            ))}
          </div>
        </div>
        <aside
          className="strata-inspector"
          aria-label="Selected publication details"
        >
          <span className="instrument-kicker">SELECTED PUBLICATION</span>
          <div
            className="strata-publication-nav"
            role="group"
            aria-label="Browse publications"
          >
            <button
              type="button"
              aria-label="Previous publication"
              disabled={selectedIndex === 0}
              onClick={() => pick(selectedIndex - 1)}
            >
              <ChevronLeft size={15} />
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
              onClick={() => pick(selectedIndex + 1)}
            >
              <span>Next</span>
              <ChevronRight size={15} />
            </button>
          </div>
          {/* The publication's own text is keyed by its id and crossfades
              in; the browse and export controls keep their place and focus. */}
          <div
            className="strata-provider-marks strata-swap"
            key={`marks-${selected.source.id}`}
          >
            {providers.map((provider) => (
              <span
                key={provider}
                title={provider}
                style={{ color: providerColor(provider) }}
              >
                <CompanyMark provider={provider} size={26} />
              </span>
            ))}
          </div>
          <h3 className="strata-swap" key={`name-${selected.source.id}`}>
            {selected.source.name}
          </h3>
          <span
            className="strata-date strata-swap"
            key={`date-${selected.source.id}`}
          >
            {selected.source.publishedAt || "Publication date unknown"}
          </span>
          <div
            className="strata-count-pair strata-swap"
            key={`counts-${selected.source.id}`}
          >
            <div>
              <strong>{numeric}</strong>
              <span>numeric values</span>
            </div>
            <div>
              <strong>{selected.rows.length - numeric}</strong>
              <span>missing cells</span>
            </div>
          </div>
          {selected.rows.length === 0 && (
            <p className="strata-no-cells">
              No score cells acquired. This source record remains in the
              collection.
            </p>
          )}
          <p className="strata-swap" key={`notes-${selected.source.id}`}>
            {selected.source.notes}
          </p>
          <dl className="strata-swap" key={`facts-${selected.source.id}`}>
            <div>
              <dt>Captured</dt>
              <dd>{selected.source.retrievedAt.slice(0, 10)}</dd>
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
            <ArrowUpRight size={15} />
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
            <ArrowDownToLine size={15} />
            Export report cells
          </button>
          <a href={selected.source.url} target="_blank" rel="noreferrer">
            Original source <ArrowUpRight size={14} />
          </a>
        </aside>
      </div>
      <div className="strata-caption">
        <span>
          <i className="solid-voxel" /> Numeric cell{" "}
          <i className="hollow-voxel" /> Missing cell
        </span>
        <p>
          Volume = acquired cells. Report spacing is ordinal; model release
          dates are separate. Unknown publication dates follow dated reports.
        </p>
      </div>
    </section>
  );
}
