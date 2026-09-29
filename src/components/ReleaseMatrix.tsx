import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Download,
  Info,
  Table2,
} from "lucide-react";
import type { Benchmark, Filters } from "../lib/catalog";
import { atlas, downloadFile, releaseCoverage, safeUrl } from "../lib/catalog";
import { domains } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import { useSlidingIndicator } from "../lib/motion";
import "./release-matrix.css";

/*
 * Report coverage: how many distinct catalog records each selected report
 * mentions, per capability domain. It was split out of ComparisonView so the
 * two workspaces keep separate files and stylesheets; the snapshot line and
 * the CSV cell guard below are shared by value with the Comparison lab.
 */
const reportColors = ["#536f8c", "#b96844", "#758955", "#94709f"];
const snapshot = "Source catalog · 06 Sep 2026";
const csvCell = (value: unknown) =>
  `"${String(value ?? "")
    .replace(/^\s*[=+@-]/, "'$&")
    .replace(/"/g, '""')}"`;
const chartCsv = (rows: unknown[][]) =>
  rows.map((row) => row.map(csvCell).join(",")).join("\r\n");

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
      <div className="release-heading">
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
                className="release-matrix-scroll"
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
