import { useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowUpRight, BookOpenText, CircleDashed } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { frontierModelById, providerColor } from "../../lib/modelScores";
import {
  defaultEvaluation,
  evaluationsForSource,
  latestSourceId,
  resultLabels,
  resultsFor,
  shortDate,
  sourceSummaries,
  sourceSummaryById,
} from "../../lib/overview";
import { useFlip } from "../../lib/motion";
import { countOf } from "../../lib/plural";

interface Props {
  onOpenSource: (sourceId: string, metricId?: string) => void;
  onOpenDigest: (sourceId: string) => void;
}

const QUICK_EVALUATIONS = 5;
const reports = sourceSummaries.filter((s) => s.numeric > 0);

export function LatestResults({ onOpenSource, onOpenDigest }: Props) {
  const [sourceId, setSourceId] = useState(latestSourceId);
  const [metricId, setMetricId] = useState(
    () => defaultEvaluation(latestSourceId) || "",
  );
  const evaluations = useMemo(() => evaluationsForSource(sourceId), [sourceId]);
  const metric = evaluations.some((e) => e.benchmark.id === metricId)
    ? metricId
    : evaluations[0]?.benchmark.id || "";
  const results = useMemo(
    () => resultsFor(sourceId, metric),
    [sourceId, metric],
  );
  const labels = useMemo(
    () =>
      resultLabels([
        ...results.ranked.map((row) => ({
          name: row.model?.name || row.observation.modelId,
          provider: row.model?.provider || "Unknown",
        })),
        ...results.missing.map((o) => {
          const model = frontierModelById.get(o.modelId);
          return {
            name: model?.name || o.modelId,
            provider: model?.provider || "",
          };
        }),
      ]),
    [results],
  );
  const summary = sourceSummaryById.get(sourceId)!;
  const rowsRef = useRef<HTMLOListElement>(null);
  useFlip(rowsRef, `${sourceId}:${metric}`);

  const quick = evaluations.slice(0, QUICK_EVALUATIONS);
  const inQuick = quick.some((e) => e.benchmark.id === metric);
  const unit = results.benchmark?.unit || "";
  const span = results.max - results.min || 1;
  const position = (value: number) => ((value - results.min) / span) * 100;
  const ticks = results.signed
    ? [results.min, 0, results.max]
    : [results.min, (results.min + results.max) / 2, results.max];
  const tickLabel = (value: number) =>
    `${Number.isInteger(value) ? value : value.toFixed(1)}${unit === "%" ? "%" : ""}`;

  const chooseSource = (id: string) => {
    setSourceId(id);
    setMetricId(defaultEvaluation(id) || "");
  };

  return (
    <section className="ov-card ov-results" aria-labelledby="ov-results-title">
      <header className="ov-card-head">
        <div>
          <h2 id="ov-results-title">Latest results</h2>
          <p className="ov-results-source">
            <span className="ov-marks" aria-hidden="true">
              {summary.providers.slice(0, 4).map((p) => (
                <span key={p} style={{ color: providerColor(p) }}>
                  <CompanyMark provider={p} size={16} />
                </span>
              ))}
            </span>
            <span>
              {summary.source.name}
              <small>
                {shortDate(summary.source.publishedAt, true)} ·{" "}
                {countOf(summary.modelIds.length, "model")} ·{" "}
                {countOf(summary.evaluations, "evaluation")}
              </small>
            </span>
          </p>
        </div>
        <label className="ov-select">
          <span className="sr-only">Report</span>
          <select
            aria-label="Latest results report"
            value={sourceId}
            onChange={(e) => chooseSource(e.target.value)}
          >
            {reports.map((r) => (
              <option key={r.source.id} value={r.source.id}>
                {shortDate(r.source.publishedAt)} · {r.source.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="ov-eval-bar" role="group" aria-label="Evaluation">
        <div className="ov-chips">
          {quick.map((e) => (
            <button
              key={e.benchmark.id}
              className="ov-chip"
              aria-pressed={e.benchmark.id === metric}
              onClick={() => setMetricId(e.benchmark.id)}
            >
              {e.benchmark.name}
            </button>
          ))}
        </div>
        <label
          className={`ov-select ov-select-compact ${inQuick ? "" : "is-active"}`}
        >
          <span className="sr-only">All evaluations</span>
          <select
            aria-label="All evaluations in this report"
            value={inQuick ? "" : metric}
            onChange={(e) => setMetricId(e.target.value)}
          >
            <option value="" disabled hidden>
              All {evaluations.length} evaluations
            </option>
            {evaluations.map((e) => (
              <option key={e.benchmark.id} value={e.benchmark.id}>
                {e.benchmark.name} ({e.numeric}/{e.total})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="ov-scale" aria-hidden="true">
        <span className="ov-scale-label">
          {results.benchmark?.direction === "lower"
            ? "Lower is better"
            : "Higher is better"}
          {unit && unit !== "%" ? ` · ${unit}` : ""}
        </span>
        <span className="ov-scale-ticks">
          {ticks.map((t, i) => (
            <span key={i} style={{ left: `${position(t)}%` }}>
              {tickLabel(t)}
            </span>
          ))}
        </span>
      </div>

      <ol
        className="ov-rows"
        ref={rowsRef}
        aria-label={`${results.benchmark?.name || "Evaluation"} results, ${results.ranked.length} reported values`}
      >
        {results.ranked.map((row, rank) => {
          const provider = row.model?.provider || "Unknown";
          const start = position(Math.min(0, row.value));
          const width = (Math.abs(row.value) / span) * 100;
          return (
            <li
              key={row.observation.modelId}
              data-flip={row.observation.modelId}
              className={`ov-result ${rank === 0 ? "is-top" : ""}`}
              style={{ "--bar": providerColor(provider) } as CSSProperties}
            >
              <span className="ov-rank">{rank + 1}</span>
              <span
                className="ov-result-mark"
                style={{ color: providerColor(provider) }}
              >
                <CompanyMark provider={provider} size={18} />
              </span>
              <span className="ov-result-name">
                <strong>{labels[rank].title}</strong>
                <small>{labels[rank].detail}</small>
              </span>
              <span className="ov-track" aria-hidden="true">
                {results.signed && (
                  <span
                    className="ov-zero"
                    style={{ left: `${position(0)}%` }}
                  />
                )}
                <i
                  style={{
                    left: `${start}%`,
                    width: `${width}%`,
                    animationDelay: `${rank * 45}ms`,
                  }}
                />
              </span>
              <span className="ov-value" key={metric}>
                {row.observation.displayValue}
              </span>
            </li>
          );
        })}
        {results.missing.map((o, index) => {
          const model = frontierModelById.get(o.modelId);
          const label = labels[results.ranked.length + index];
          return (
            <li
              key={o.modelId}
              data-flip={o.modelId}
              className="ov-result is-missing"
            >
              <span className="ov-rank">
                <CircleDashed size={13} aria-label="Not reported" />
              </span>
              <span
                className="ov-result-mark"
                style={{ color: providerColor(model?.provider || "") }}
              >
                <CompanyMark
                  provider={model?.provider || "Unknown"}
                  size={18}
                />
              </span>
              <span className="ov-result-name">
                <strong>{label.title}</strong>
                <small>{label.detail}</small>
              </span>
              <span className="ov-track is-empty" aria-hidden="true" />
              <span className="ov-value">Not reported</span>
            </li>
          );
        })}
      </ol>

      <footer className="ov-card-foot">
        <p>Publisher-reported values. Not independently reproduced.</p>
        <div>
          <button className="ov-link" onClick={() => onOpenDigest(sourceId)}>
            <BookOpenText size={15} /> Read digest
          </button>
          <button
            className="button primary ov-open"
            onClick={() => onOpenSource(sourceId, metric)}
          >
            Open in Model scores <ArrowUpRight size={15} />
          </button>
        </div>
      </footer>
    </section>
  );
}
