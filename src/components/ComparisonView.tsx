import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Columns3,
  Download,
  Info,
  Table2,
  X,
} from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import {
  atlas,
  downloadFile,
  evidenceLabels,
  leafLabel,
  releaseCoverage,
  safeUrl,
} from "../lib/catalog";
import { domains } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import {
  prefersReducedMotion,
  useFlip,
  useSlidingIndicator,
} from "../lib/motion";
import "./comparison.css";

const reportColors = ["#536f8c", "#b96844", "#758955", "#94709f"];
// The motion tokens from polish.css, for Web Animations that cannot read them.
const EASE_STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
const EASE_ENTER = "cubic-bezier(0.05, 0.7, 0.1, 1)";
const EASE_EXIT = "cubic-bezier(0.3, 0, 0.8, 0.15)";

/**
 * Compared records are the table's columns. When one is added or removed,
 * every cell of each remaining column moves together to the column's new
 * place, matched by record id (`data-column`), so a column never seems to
 * turn into another record; new columns fade in. An interrupted move
 * retargets from where the column is drawn, not from where it was laid out.
 * At most six columns move, so the work stays small.
 */
function useColumnFlip(table: RefObject<HTMLTableElement | null>, key: string) {
  const lefts = useRef(new Map<string, number>());
  const running = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const root = table.current;
    const previous = lefts.current;
    const headers = root
      ? [...root.querySelectorAll<HTMLElement>("thead th[data-column]")]
      : [];
    const origin = () => root?.getBoundingClientRect().left ?? 0;
    // Where each column is drawn now, including any move still under way.
    const drawnAt = origin();
    const drawn = new Map(
      headers.map((th) => [
        th.dataset.column!,
        th.getBoundingClientRect().left - drawnAt,
      ]),
    );
    running.current.forEach((animation) => animation.cancel());
    running.current = [];
    const laidAt = origin();
    const laid = new Map(
      headers.map((th) => [
        th.dataset.column!,
        th.getBoundingClientRect().left - laidAt,
      ]),
    );
    lefts.current = laid;
    if (
      !root ||
      !previous.size ||
      prefersReducedMotion() ||
      typeof root.animate !== "function"
    )
      return;
    for (const [id, left] of laid) {
      const cells = root.querySelectorAll<HTMLElement>(
        `[data-column="${CSS.escape(id)}"]`,
      );
      const before = previous.get(id);
      if (before === undefined) {
        cells.forEach((cell) =>
          running.current.push(
            cell.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: 200,
              easing: EASE_ENTER,
            }),
          ),
        );
        continue;
      }
      // Previous layout plus whatever offset the column was still showing.
      const offset = before + (drawn.get(id)! - left) - left;
      if (Math.abs(offset) < 0.5) continue;
      cells.forEach((cell) =>
        running.current.push(
          cell.animate(
            [{ transform: `translateX(${offset}px)` }, { transform: "none" }],
            { duration: 340, easing: EASE_STANDARD },
          ),
        ),
      );
    }
  }, [table, key]);
  // A resize moves columns without a change of key; keep the remembered
  // layout current so the next add or remove starts from where columns are
  // drawn, not from where they were before the resize. A table mid-glide is
  // not laid out where it is drawn, so it is left alone until it settles.
  useEffect(() => {
    const root = table.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (
        running.current.some((animation) => animation.playState === "running")
      )
        return;
      const at = root.getBoundingClientRect().left;
      lefts.current = new Map(
        [...root.querySelectorAll<HTMLElement>("thead th[data-column]")].map(
          (th) => [th.dataset.column!, th.getBoundingClientRect().left - at],
        ),
      );
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [table]);
  useEffect(
    () => () => running.current.forEach((animation) => animation.cancel()),
    [],
  );
}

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
  useColumnFlip(table, columnKey);
  useFlip(mentionChart, columnKey);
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

/**
 * Each selected report keeps its colour for as long as it stays selected.
 * Colours used to follow list position, so deselecting one report recoloured
 * the others and a bar appeared to change owner; now a new report takes the
 * first free colour and the rest keep theirs. The first selection still reads
 * in list order.
 */
function useReportColors(names: string[]) {
  const slots = useRef(new Map<string, number>());
  // `key` stands for the names; the array itself is new on every render.
  const key = names.join("\n");
  const assigned = useMemo(() => {
    const next = new Map<string, number>();
    for (const name of names) {
      const kept = slots.current.get(name);
      if (kept !== undefined) next.set(name, kept);
    }
    const taken = new Set(next.values());
    for (const name of names) {
      if (next.has(name)) continue;
      let slot = 0;
      while (taken.has(slot)) slot += 1;
      taken.add(slot);
      next.set(name, slot);
    }
    return next;
  }, [key]);
  useEffect(() => {
    slots.current = assigned;
  }, [assigned]);
  return (name: string) =>
    reportColors[(assigned.get(name) ?? 0) % reportColors.length];
}

type ReleaseProps = {
  items: Benchmark[];
  selectedReleases: string[];
  onToggleRelease: (name: string) => void;
  onCell: (release: string, domain: string) => void;
};

export function ReleaseMatrix({
  items,
  selectedReleases,
  onToggleRelease,
  onCell,
}: ReleaseProps) {
  const [mode, setMode] = useState<"bars" | "matrix">("bars");
  const encoding = useRef<HTMLDivElement>(null);
  useSlidingIndicator(encoding, 'button[aria-pressed="true"]', mode);
  const selected = atlas.releases
    .filter((release) => selectedReleases.includes(release.name))
    .slice(0, 4);
  const colorOf = useReportColors(selected.map((release) => release.name));
  const chart = useMemo(() => {
    const buckets = items.some(
      (item) => item.classification.primaryDomain === "unresolved",
    )
      ? [
          ...domains,
          {
            id: "unresolved",
            label: "Unresolved classification",
            shortLabel: "Unresolved",
          },
        ]
      : domains;
    return buckets.map((domain) => ({
      domain,
      counts: selected.map((release) =>
        releaseCoverage(items, release.name, domain.id),
      ),
    }));
  }, [items, selectedReleases]);
  const max = Math.max(
    2,
    Math.ceil(Math.max(0, ...chart.flatMap((row) => row.counts)) / 2) * 2,
  );
  const firstMax = useRef(max);
  const restaged = useRef(false);
  if (max !== firstMax.current) restaged.current = true;
  const exportCoverage = () =>
    downloadFile(
      "unibench-report-coverage.csv",
      chartCsv([
        [
          "domain",
          "report",
          "unique_catalog_records",
          "snapshot",
          "interpretation",
        ],
        ...chart.flatMap((row) =>
          selected.map((release, index) => [
            row.domain.label,
            release.name,
            row.counts[index],
            "2026-09-06",
            "Captured benchmark mentions, not model performance",
          ]),
        ),
      ]),
      "text/csv;charset=utf-8",
    );
  return (
    <section className="release-view" aria-label="Frontier report coverage">
      <div className="comparison-heading">
        <div>
          <span className="panel-kicker">03 / FRONTIER REPORT COVERAGE</span>
          <h2 className="panel-title">
            What do frontier models get tested on?
          </h2>
          <p>
            Select up to four reports to compare their captured evaluation
            coverage.
          </p>
        </div>
        <button
          className="button small"
          disabled={!selected.length}
          onClick={exportCoverage}
        >
          <Download size={12} /> Export chart data
        </button>
      </div>
      <div className="release-selector" aria-label="Select reports to compare">
        {atlas.releases.map((release) => {
          const pressed = selected.some((item) => item.name === release.name);
          return (
            <button
              key={release.name}
              className={`release-option ${pressed ? "selected" : ""}`}
              aria-pressed={pressed}
              disabled={!pressed && selected.length >= 4}
              onClick={() => onToggleRelease(release.name)}
            >
              <span
                className="release-option-check"
                style={
                  pressed
                    ? {
                        background: colorOf(release.name),
                        borderColor: colorOf(release.name),
                      }
                    : undefined
                }
              >
                {pressed && <Check size={10} />}
              </span>
              <span>{release.name}</span>
            </button>
          );
        })}
      </div>
      <div className="data-notice">
        <Info size={13} />
        <p>
          <strong>Coverage is not performance.</strong> Each cell counts
          distinct catalog records linked to a report and assigned to a domain.
          A record may belong to several domains. Zero means no captured mention
          in the current catalog and filters.
        </p>
      </div>
      <section className="panel release-chart-panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Evaluation coverage by capability</h3>
            <p className="panel-kicker">
              {items.length} FILTERED RECORDS · {selected.length} REPORTS
              SELECTED · DISTINCT RECORD COUNT
            </p>
          </div>
          <div
            className="segmented-control has-sliding-indicator"
            ref={encoding}
            aria-label="Report coverage visualization"
          >
            <button
              aria-pressed={mode === "bars"}
              onClick={() => setMode("bars")}
            >
              <BarChart3 size={12} /> Grouped bars
            </button>
            <button
              aria-pressed={mode === "matrix"}
              onClick={() => setMode("matrix")}
            >
              <Table2 size={12} /> Matrix
            </button>
          </div>
        </div>
        {selected.length ? (
          <>
            <div className="release-chart-legend">
              {selected.map((release) => (
                <span key={release.name}>
                  <i style={{ background: colorOf(release.name) }} />
                  {release.name}
                </span>
              ))}
            </div>
            {mode === "bars" ? (
              <div
                className="release-bars"
                data-restaged={restaged.current || undefined}
                aria-label="Report coverage grouped bar chart"
              >
                {/* A new maximum redraws the axis and re-grows every bar
                    from zero on the new scale (keys include it) instead of
                    gliding from a length on the old one. */}
                <div className="release-bar-axis" key={`axis-${max}`}>
                  <span>0</span>
                  <span>{Math.ceil(max / 2)}</span>
                  <span>{max} records</span>
                </div>
                {chart.map((row) => (
                  <div className="release-bar-row" key={row.domain.id}>
                    <span className="release-domain-label">
                      <i style={{ background: domainColor(row.domain.id) }} />
                      {row.domain.shortLabel}
                    </span>
                    <div className="release-bar-group">
                      {selected.map((release, index) => (
                        <button
                          className="release-bar-track"
                          key={release.name}
                          onClick={() => onCell(release.name, row.domain.id)}
                          aria-label={`${release.name}, ${row.domain.label}: ${row.counts[index]} captured records. Explore these records.`}
                        >
                          <span
                            key={`fill-${max}`}
                            className="release-bar-fill"
                            style={{
                              width: `${(row.counts[index] / max) * 100}%`,
                              background: colorOf(release.name),
                            }}
                          />
                          <strong>{row.counts[index]}</strong>
                          <span className="sr-only">{release.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="comparison-matrix-scroll"
                tabIndex={0}
                aria-label="Scrollable report coverage table"
              >
                <table className="release-matrix">
                  <caption className="sr-only">
                    Distinct catalog records per capability domain and selected
                    frontier report. A zero indicates no captured mention, not
                    zero model capability.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Capability domain</th>
                      {selected.map((release) => (
                        <th key={release.name} scope="col">
                          <span
                            className="release-th-marker"
                            style={{ background: colorOf(release.name) }}
                          />
                          {release.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {chart.map((row) => (
                      <tr key={row.domain.id}>
                        <th scope="row">{row.domain.label}</th>
                        {selected.map((release, index) => (
                          <td key={release.name}>
                            <button
                              onClick={() =>
                                onCell(release.name, row.domain.id)
                              }
                              aria-label={`${release.name}, ${row.domain.label}: ${row.counts[index]} captured records. Explore these records.`}
                              style={{
                                background: `color-mix(in srgb, ${colorOf(release.name)} ${5 + (row.counts[index] / max) * 27}%, var(--surface))`,
                              }}
                            >
                              {row.counts[index]}
                            </button>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="map-footer">
              <span>
                {snapshot} · Select any bar or cell to open matching records.
              </span>
              <span>Domains overlap; column totals are not additive.</span>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <BarChart3 size={28} />
            <strong>Select a report to begin.</strong>
            <p>
              Choose up to four reports above. Their coverage will share a
              common count scale.
            </p>
          </div>
        )}
      </section>
      {selected.length > 0 && (
        <div className="release-source-cards">
          {selected.map((release) => (
            <article key={release.name} className="release-source-card">
              <div className="release-source-heading">
                <i style={{ background: colorOf(release.name) }} />
                <h3>{release.name}</h3>
                {safeUrl(release.url) && (
                  <a
                    href={release.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open source for ${release.name}`}
                  >
                    <ArrowUpRight size={14} />
                  </a>
                )}
              </div>
              <p>{release.coverage_scope}</p>
              <div className="release-source-note">{release.limitations}</div>
              <span>
                {release.date || "Date not specified"} · {release.record_type}
              </span>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
