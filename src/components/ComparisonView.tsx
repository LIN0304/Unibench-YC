import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, Columns3, Download, Info, X } from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import { atlas, downloadFile, evidenceLabels, leafLabel } from "../lib/catalog";
import { domains } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import { prefersReducedMotion } from "../lib/motion";
import { SETTLING_ROWS, useFlip } from "../lib/flip";
import type { FlipItem, FlipOptions } from "../lib/flip";
import "./comparison.css";

// --ease-exit (polish.css), for a Web Animation that cannot read it.
const EASE_EXIT = "cubic-bezier(0.3, 0, 0.8, 0.15)";

/**
 * Compared records are the table's columns. When one is added or removed,
 * every cell of each remaining column moves together to the column's new
 * place, matched by record id (`data-column`), so a column never seems to
 * turn into another record; new columns fade in. An interrupted move
 * retargets from where the column is drawn. Columns have fractional widths,
 * so their headers are measured to the sub-pixel ("rect"). At most six
 * columns move, so the work stays small.
 */
const tableColumns = (table: HTMLElement): FlipItem[] =>
  [...table.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
    (th) => {
      const id = th.dataset.column!;
      return {
        id,
        el: th,
        moving: () =>
          table.querySelectorAll<HTMLElement>(
            `[data-column="${CSS.escape(id)}"]`,
          ),
      };
    },
  );
const COLUMNS: FlipOptions = {
  items: tableColumns,
  measure: "rect",
  axis: "x",
  holdChange: true,
};

/**
 * A removed column leaves at once for assistive technology and for layout:
 * only its footprint, an unlabelled, aria-hidden tint, folds away where it
 * stood while its neighbours close the gap. The footprint is removed when
 * its animation ends or, failing that, by a timer; nothing depends on it.
 */
function foldColumnAway(layer: HTMLElement | null, column: string) {
  const table = layer?.parentElement?.querySelector("table");
  if (!layer || !table || prefersReducedMotion()) return;
  const cells = [
    ...table.querySelectorAll<HTMLElement>(
      `[data-column="${CSS.escape(column)}"]`,
    ),
  ];
  if (!cells.length || typeof layer.animate !== "function") return;
  const frame = layer.getBoundingClientRect();
  const first = cells[0].getBoundingClientRect();
  const last = cells[cells.length - 1].getBoundingClientRect();
  const footprint = document.createElement("div");
  footprint.className = "comparison-column-exit";
  footprint.style.left = `${first.left - frame.left}px`;
  footprint.style.top = `${first.top - frame.top}px`;
  footprint.style.width = `${first.width}px`;
  footprint.style.height = `${last.bottom - first.top}px`;
  layer.append(footprint);
  let timer = 0;
  const done = () => {
    window.clearTimeout(timer);
    footprint.remove();
  };
  timer = window.setTimeout(done, 480);
  footprint
    .animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "scaleX(0.6)" },
      ],
      { duration: 180, easing: EASE_EXIT, fill: "forwards" },
    )
    .finished.then(done, done);
}
const snapshot = "Source catalog · 06 Sep 2026";
const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;
const chartCsv = (rows: unknown[][]) =>
  rows.map((row) => row.map(csvCell).join(",")).join("\r\n");

type ComparisonProps = {
  items: Benchmark[];
  onRemove: (id: string) => void;
  onInspect: (id: string) => void;
};

export function ComparisonView({
  items,
  onRemove,
  onInspect,
}: ComparisonProps) {
  const [showAll, setShowAll] = useState(false);
  const selected = items.slice(0, 6);
  const columnKey = selected.map((b) => b.id).join(" ");
  const table = useRef<HTMLTableElement>(null);
  const exitLayer = useRef<HTMLDivElement>(null);
  const mentionChart = useRef<HTMLDivElement>(null);
  const focusAfterRemoval = useRef("");
  useFlip(table, columnKey, COLUMNS);
  useFlip(mentionChart, columnKey, SETTLING_ROWS);
  // Removing a column removes the focused button with it; keyboard users
  // land on the neighbour that took its place instead of the page body.
  useLayoutEffect(() => {
    const id = focusAfterRemoval.current;
    focusAfterRemoval.current = "";
    if (!id) return;
    table.current
      ?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }, [columnKey]);
  const remove = (id: string) => {
    const index = selected.findIndex((b) => b.id === id);
    focusAfterRemoval.current =
      selected[index + 1]?.id || selected[index - 1]?.id || "";
    foldColumnAway(exitLayer.current, id);
    onRemove(id);
  };
  const rows = useMemo(
    () =>
      selected.map((b) => {
        const appearances = atlas.crosswalk.filter(
          (row) => row.catalog_id === b.id,
        );
        return {
          benchmark: b,
          mentions: appearances.length,
          reports: new Set(appearances.map((row) => row.release)).size,
        };
      }),
    [items],
  );
  const activeDomains = domains.filter(
    (domain) =>
      showAll ||
      selected.some((b) => b.classification.domains.includes(domain.id)),
  );
  const max = Math.max(
    2,
    Math.ceil(
      Math.max(0, ...rows.flatMap((row) => [row.mentions, row.reports])) / 2,
    ) * 2,
  );
  // Once the shared axis has changed, later re-draws use the short restage
  // instead of the arrival sweep.
  const firstMax = useRef(max);
  const restaged = useRef(false);
  if (max !== firstMax.current) restaged.current = true;
  const shared = domains.filter(
    (domain) =>
      selected.length > 1 &&
      selected.every((b) => b.classification.domains.includes(domain.id)),
  );

  if (!selected.length)
    return (
      <section
        className="panel comparison-empty"
        aria-label="Benchmark comparison"
      >
        <div className="empty-state">
          <div className="comparison-empty-mark">
            <Columns3 size={31} strokeWidth={1.1} />
          </div>
          <span className="eyebrow">BENCHMARK COMPARISON</span>
          <h2>See how the evaluations differ.</h2>
          <p>
            Add up to six records from the catalog to compare their
            capabilities, source evidence, and appearances in frontier model
            reports.
          </p>
          <div className="comparison-empty-demo" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="comparison-empty-footnote">
            Membership and evidence · No model scores in this source
          </span>
        </div>
      </section>
    );

  const exportComparison = () =>
    downloadFile(
      "unibench-benchmark-comparison.csv",
      chartCsv([
        [
          "benchmark_id",
          "benchmark_name",
          "domain",
          "inferred_membership",
          "report_mentions",
          "distinct_reports",
          "snapshot",
        ],
        ...rows.flatMap((row) =>
          domains.map((domain) => [
            row.benchmark.id,
            row.benchmark.name,
            domain.label,
            row.benchmark.classification.domains.includes(domain.id),
            row.mentions,
            row.reports,
            "2026-09-06",
          ]),
        ),
      ]),
      "text/csv;charset=utf-8",
    );

  return (
    <section className="comparison-view" aria-label="Benchmark comparison">
      <div className="comparison-heading">
        <div>
          <span className="panel-kicker">02 / BENCHMARK COMPARISON</span>
          <h2 className="panel-title">
            Different evaluations. One clear view.
          </h2>
          <p>Compare what is measured and what the source catalog captures.</p>
        </div>
        <button className="button small" onClick={exportComparison}>
          <Download size={12} /> Export comparison
        </button>
      </div>
      <div className="data-notice">
        <Info size={13} />
        <p>
          <strong>These are benchmark characteristics.</strong> Ontology
          membership is inferred navigation metadata. Numeric model scores were
          not included in the source catalog, so this view does not rank model
          performance.
        </p>
      </div>
      <div className="comparison-summary">
        <span>
          <strong>{selected.length}</strong> selected records
        </span>
        <span>
          <strong>
            {new Set(selected.flatMap((b) => b.classification.domains)).size}
          </strong>{" "}
          represented domains
        </span>
        <span>
          <strong>{shared.length}</strong> shared domains{" "}
          {selected.length === 1 && <small>(select another record)</small>}
        </span>
      </div>
      <div className="panel comparison-membership">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Capability membership</h3>
            <p className="panel-kicker">
              FILLED = ASSIGNED · DASH = NOT ASSIGNED · INFERRED CLASSIFICATION
            </p>
          </div>
          <label className="comparison-toggle">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(event) => setShowAll(event.target.checked)}
            />{" "}
            All domains
          </label>
        </div>
        <div
          className="comparison-matrix-scroll"
          tabIndex={0}
          aria-label="Scrollable capability comparison table"
        >
          <div
            className="comparison-exit-layer"
            ref={exitLayer}
            aria-hidden="true"
          />
          <table className="comparison-membership-table" ref={table}>
            <caption className="sr-only">
              Inferred domain membership for the selected benchmarks. A dash
              means not assigned in this catalog classification, not an absence
              of capability.
            </caption>
            <thead>
              <tr>
                <th scope="col">Evaluation domain</th>
                {selected.map((b) => (
                  <th key={b.id} scope="col" data-column={b.id}>
                    <div className="comparison-column-heading">
                      <button
                        onClick={() => onInspect(b.id)}
                        title={`Inspect ${b.name}`}
                      >
                        {b.name}
                        <ArrowUpRight size={11} />
                      </button>
                      <button
                        className="icon-button"
                        data-remove={b.id}
                        onClick={() => remove(b.id)}
                        aria-label={`Remove ${b.name} from comparison`}
                      >
                        <X size={12} />
                      </button>
                    </div>
                    <span className="comparison-column-kind">{b.kind}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeDomains.map((domain) => (
                <tr key={domain.id}>
                  <th scope="row">
                    <span
                      className="comparison-domain-marker"
                      style={{ background: domainColor(domain.id) }}
                    />
                    {domain.label}
                  </th>
                  {selected.map((b) => {
                    const present = b.classification.domains.includes(
                      domain.id,
                    );
                    return (
                      <td key={b.id} data-column={b.id}>
                        <span
                          className={`membership-indicator ${present ? "present" : ""}`}
                          style={
                            present
                              ? {
                                  background: `${domainColor(domain.id)}18`,
                                  borderColor: domainColor(domain.id),
                                  color: "var(--text)",
                                }
                              : undefined
                          }
                          aria-label={
                            present
                              ? "Assigned, inferred classification"
                              : "Not assigned"
                          }
                        >
                          {present ? <Check size={13} /> : "—"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="comparison-metadata-row">
                <th scope="row">Classification status</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    {b.classification.confidence}
                  </td>
                ))}
              </tr>
              <tr className="comparison-metadata-row">
                <th scope="row">Evidence state</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    {evidenceLabels[b.verification_status] ||
                      b.verification_status}
                  </td>
                ))}
              </tr>
              <tr className="comparison-metadata-row">
                <th scope="row">Benchmark family</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    {b.family || "Not specified"}
                  </td>
                ))}
              </tr>
              <tr className="comparison-metadata-row">
                <th scope="row">Version / track</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    {b.version_or_track || "Not specified"}
                  </td>
                ))}
              </tr>
              <tr className="comparison-metadata-row">
                <th scope="row">Source collection</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    {b.source}
                  </td>
                ))}
              </tr>
              <tr className="comparison-metadata-row">
                <th scope="row">Specific capabilities</th>
                {selected.map((b) => (
                  <td key={b.id} data-column={b.id}>
                    <div className="comparison-leaves">
                      {b.classification.leaves.length
                        ? b.classification.leaves.map((id) => (
                            <span key={id}>{leafLabel(id)}</span>
                          ))
                        : "Unresolved"}
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="map-footer">
          <span>{snapshot}</span>
          <span>Unassigned is not a capability score.</span>
        </div>
      </div>
      <div className="panel comparison-mentions">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Presence in frontier reports</h3>
            <p className="panel-kicker">
              CAPTURED MENTIONS AND DISTINCT REPORTS · COUNT · COMMON ZERO
              BASELINE
            </p>
          </div>
        </div>
        <div className="mention-legend">
          <span>
            <i className="mention-swatch" /> Report mentions
          </span>
          <span>
            <i className="report-swatch" /> Distinct reports
          </span>
        </div>
        <div
          className="mention-chart"
          ref={mentionChart}
          data-restaged={restaged.current || undefined}
          role="img"
          aria-label={`Report presence. ${rows.map((row) => `${row.benchmark.name}: ${row.mentions} mentions in ${row.reports} distinct reports`).join("; ")}.`}
        >
          {/* The axis is part of the claim: when its maximum changes the
              labels are redrawn and every bar re-grows from zero on the new
              scale, rather than gliding from a length on the old one. */}
          <div className="mention-axis" key={`axis-${max}`}>
            <span>0</span>
            <span>{Math.ceil(max / 2)}</span>
            <span>{max}</span>
          </div>
          {rows.map((row) => (
            <div
              className="mention-chart-row"
              key={row.benchmark.id}
              data-flip={row.benchmark.id}
            >
              <span className="mention-row-name">{row.benchmark.name}</span>
              <div className="mention-pair">
                <div className="mention-track">
                  <span
                    key={`mentions-${max}`}
                    className="mention-bar"
                    style={{ width: `${(row.mentions / max) * 100}%` }}
                  />
                  <b>{row.mentions}</b>
                </div>
                <div className="mention-track">
                  <span
                    key={`reports-${max}`}
                    className="mention-bar distinct"
                    style={{ width: `${(row.reports / max) * 100}%` }}
                  />
                  <b>{row.reports}</b>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="map-footer">
          <span>{snapshot} · release-to-benchmark crosswalk</span>
          <span>0 means no captured mention.</span>
        </div>
      </div>
    </section>
  );
}
