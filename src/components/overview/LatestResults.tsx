import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowUpRight, BookOpenText, ChevronDown } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { FrameLine } from "../../cosmic";
import { DimensionHead } from "../evidence/DimensionHead";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { cellState, cellStateLabel, positionOn } from "../../lib/cohort";
import { splitIdentityName } from "../../lib/identityName";
import type { RankEntry, ScaleSpec } from "../../lib/modelCard.types";
import { frontierModelById, providerColor } from "../../lib/modelScores";
import {
  defaultEvaluation,
  evaluationsForSource,
  latestSourceId,
  rankLabels,
  rankNumeral,
  resultScale,
  resultsFor,
  shortDate,
  sourceSummaries,
  sourceSummaryById,
} from "../../lib/overview";
import { prefersReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { useFlip } from "../../lib/flip";
import type { FlipOptions } from "../../lib/flip";

interface Props {
  onOpenSource: (sourceId: string, metricId?: string) => void;
  onOpenDigest: (sourceId: string) => void;
}

const QUICK_EVALUATIONS = 5;
/** Bars stagger by rank for the first few rows only, then grow together. */
const STAGGER_ROWS = 8;
/*
 * Result rows keep their model configuration's identity across measures:
 * they travel with the individual `translate`, so their own transforms
 * compose with it; rows new to the measure fade in; rows off screen at
 * both ends snap, and above 80 travelling rows the change applies at once.
 */
const RESULT_ROWS: FlipOptions = {
  property: "translate",
  maxMoving: 80,
  enter: { easing: "ease-out" },
};
const reports = sourceSummaries.filter((s) => s.numeric > 0);

const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** What a hanging numeral says, in words: "tied 2nd of 9". */
const rankWords = (rank: RankEntry | undefined) =>
  !rank
    ? ""
    : rank.rankable
      ? `${rank.tied ? "tied " : ""}${ordinal(rank.position)} of ${rank.cohortSize}`
      : "only result in this report";

/**
 * The scale in words, in the order and spelling every dimension-line head
 * prints them (DimensionHead): unit, then what kind of scale it is, then
 * the direction: "% · higher is better", "Elo · this report's range, not
 * from zero · higher is better". The head's own words are hidden here only
 * because this card sets them in the words column beside the rank note, so
 * the sentence must read exactly as it does on the Card and in Compare.
 * The direction is set whole on one line, so a wrapped caption never
 * leaves "better" alone on the second line.
 */
function ScaleWords({ scale }: { scale: ScaleSpec }) {
  const qualifier =
    scale.kind === "range"
      ? scale.caption || "this report's range, not from zero"
      : scale.kind === "signed"
        ? scale.caption || "signed · zero line"
        : "";
  const lead = [scale.unit, qualifier].filter(Boolean).join(" · ");
  return (
    <span className="ov-scale-label">
      {lead && `${lead} · `}
      <span className="ov-scale-direction">
        {scale.direction === "lower" ? "lower is better" : "higher is better"}
      </span>
    </span>
  );
}

/**
 * A model's name on two lines, base then configuration, never truncated, as
 * a link to its Model Card. The configuration keeps its separator in the
 * link's text so the accessible name is the exact identity name; " · " is
 * only hidden visually, since the second line already separates it.
 */
function ResultName({ modelId }: { modelId: string }) {
  const model = frontierModelById.get(modelId);
  const { base, separator, config } = splitIdentityName(model?.name || modelId);
  return (
    <span className="ov-result-name">
      <ModelCardLink modelId={modelId} className="ov-name-link" shared>
        <span className="ov-name-base">{base}</span>
        {config !== null && (
          <span className="ov-name-config">
            {separator === " · " ? (
              <span className="ov-name-sep">{separator}</span>
            ) : (
              separator
            )}
            {config}
          </span>
        )}
      </ModelCardLink>
      {config === null && model?.provider && <small>{model.provider}</small>}
    </span>
  );
}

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
  // Places come from the exact cohort (competition ranks, "=" for a tie),
  // and the scale is the shared cohort scale with nice ticks.
  const ranks = useMemo(() => rankLabels(results), [results]);
  const scale = useMemo(() => resultScale(results), [results]);
  const summary = sourceSummaryById.get(sourceId)!;
  // One measure is one report's evaluation. Changing it is a change of what
  // the bars mean, so rows keep their identity (they glide, matched by model
  // configuration) while each bar grows again from zero for the new measure
  // instead of stretching from the previous measure's length.
  const measure = `${sourceId}:${metric}`;
  const rowsRef = useRef<HTMLOListElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  useFlip(rowsRef, measure, RESULT_ROWS);
  useSlidingIndicator(chipsRef, '.ov-chip[aria-pressed="true"]', measure);

  // The chip row scrolls sideways; keep the chosen evaluation (and the pill
  // travelling to it) in view, e.g. after a new report resets the choice.
  // A chip is capped to the row's clear width (it wraps instead), but if one
  // still cannot show whole, the row never scrolls past the chip's own start:
  // its label's beginning stays in view and only its far cap meets the fade.
  useEffect(() => {
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>(
      '.ov-chip[aria-pressed="true"]',
    );
    if (!row || !chip) return;
    const fade = 28; // the row's right-edge mask
    const start = chip.offsetLeft - 2;
    // offsetWidth rounds; one spare pixel keeps a sub-pixel cap off the fade.
    const end =
      chip.offsetLeft + chip.offsetWidth + fade + 1 - row.clientWidth;
    const left =
      start < row.scrollLeft
        ? start
        : end > row.scrollLeft
          ? Math.min(end, start)
          : null;
    if (left !== null)
      row.scrollTo({
        left,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
  }, [measure]);

  const quick = evaluations.slice(0, QUICK_EVALUATIONS);
  const inQuick = quick.some((e) => e.benchmark.id === metric);
  const at = (value: number) => positionOn(scale, value) * 100;
  // Bars start at zero, or at the scale's own edge when zero lies outside it.
  const base = at(Math.min(scale.max, Math.max(scale.min, 0)));
  const direction =
    scale.direction === "lower" ? "lower is better" : "higher is better";
  const tied = [...ranks.values()].some((r) => r.tied);
  // The scale's ticks continue through every row as hairlines (the spine),
  // so each bar reads against the same lines the axis below prints.
  const spine = scale.ticks
    .map(
      (tick) =>
        `linear-gradient(var(--ev-spine), var(--ev-spine)) ${at(tick)}% 0 / 1px 100% no-repeat`,
    )
    .join(", ");

  const chooseSource = (id: string) => {
    setSourceId(id);
    setMetricId(defaultEvaluation(id) || "");
  };

  return (
    <section
      className="ov-card ov-results cs-bracketed cs-dither"
      aria-labelledby="ov-results-title"
    >
      <header className="ov-card-head ov-results-head">
        <div className="ov-results-title">
          <FrameLine
            className="ov-card-frame"
            label={`03 :: LATEST RESULTS :: ${reports.length} REPORTS WITH NUMBERS`}
          />
          <h2
            id="ov-results-title"
            className="cs-display cs-h2"
            data-cs-heading=""
          >
            Latest results
          </h2>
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
                {summary.modelIds.length} models · {summary.evaluations}{" "}
                evaluations
              </small>
            </span>
          </p>
        </div>
        {/* The evaluation's name is set into the card's top frame line, like
            a legend: the line stops for it and it crosses the edge by half a
            line. It changes with the measure, so it arrives with the bars.
            The inner span carries the ground line by line, so the frame is
            erased only under the words, never across an empty stretch. */}
        {results.benchmark && (
          <p className="ov-kicker" key={measure}>
            <span className="ov-kicker-text">{results.benchmark.name}</span>
          </p>
        )}
        {/* The report chip hangs on the top-right border at every width. On
            narrow cards it shows only the report's date (the source line
            under the title names it in full), and the native select lies
            transparent over that face, so the picker, its name and its
            keyboard stay the browser's own. */}
        <label className="ov-select ov-report-chip">
          <span className="sr-only">Report</span>
          <span className="ov-report-face" aria-hidden="true">
            {shortDate(summary.source.publishedAt)}
            <ChevronDown size={14} strokeWidth={1.8} />
          </span>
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
        <div className="ov-chips has-sliding-indicator" ref={chipsRef}>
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

      <ol
        className="ov-rows"
        ref={rowsRef}
        data-kind={scale.kind}
        style={{ "--ov-spine": spine || "none" } as CSSProperties}
        aria-label={`${results.benchmark?.name || "Evaluation"} results, ${results.ranked.length} reported values, ${direction}`}
      >
        {results.ranked.map((row, index) => {
          const provider = row.model?.provider || "Unknown";
          const rank = ranks.get(row.observation.id);
          const end = at(row.value);
          const lag = `${Math.min(index, STAGGER_ROWS) * 30}ms`;
          return (
            <li
              key={row.observation.modelId}
              data-flip={row.observation.modelId}
              className="ov-result"
              style={{ "--bar": providerColor(provider) } as CSSProperties}
            >
              {/* The place hangs outside the frame, in the card's own left
                  padding: "=2" when the value is tied. */}
              <span className="ov-rank">
                <span aria-hidden="true">{rankNumeral(rank)}</span>
                <span className="sr-only">{rankWords(rank)}: </span>
              </span>
              <span
                className="ov-result-mark"
                style={{ color: providerColor(provider) }}
              >
                <CompanyMark provider={provider} size={18} />
              </span>
              <ResultName modelId={row.observation.modelId} />
              <span className="ov-track" aria-hidden="true">
                {scale.kind === "signed" && (
                  <span className="ov-zero" style={{ left: `${base}%` }} />
                )}
                {/* Keyed by measure: a new measure's mark is a new mark. A
                    bar grows from the zero line, whichever side it lies on;
                    Elo and ratings have no true zero, so they get a dot; a
                    printed 0 is a tick, never an empty track. */}
                {scale.kind === "range" ? (
                  <b
                    key={measure}
                    className="ov-dot"
                    data-series={provider}
                    style={{ left: `${end}%` }}
                  />
                ) : scale.kind === "none" ? null : row.value === 0 ? (
                  <b
                    key={measure}
                    className="ov-zero-tick"
                    style={{ left: `${base}%` }}
                  />
                ) : (
                  <i
                    key={measure}
                    data-series={provider}
                    className={row.value < 0 ? "is-negative" : undefined}
                    style={
                      {
                        left: `${Math.min(base, end)}%`,
                        width: `${Math.abs(end - base)}%`,
                        "--lag": lag,
                      } as CSSProperties
                    }
                  />
                )}
              </span>
              <span className="ov-value" key={measure}>
                {row.observation.displayValue}
              </span>
            </li>
          );
        })}
        {/* The axis is printed below the frame, outside it, and its
            extension lines cross the frame's last rule into the spine. It is
            part of the claim: a new measure brings new ticks with its bars.
            It travels with the rows, since it marks where the numbers end. */}
        {results.ranked.length > 0 && (
          <li className="ov-axis" data-flip="scale" aria-hidden="true">
            <span className="ov-axis-words" key={`words:${measure}`}>
              <ScaleWords scale={scale} />
              <span className="ov-rank-note">
                {ranks.size > 1
                  ? `Place among ${results.ranked.length} models in this report${tied ? " · = marks a tie" : ""}`
                  : "Only result in this report"}
              </span>
            </span>
            <DimensionHead
              key={`head:${measure}`}
              scale={scale}
              placement="below"
              className="ov-dim"
            />
          </li>
        )}
        {results.missing.map((o) => {
          const model = frontierModelById.get(o.modelId);
          const state = cellState(o);
          return (
            <li
              key={o.modelId}
              data-flip={o.modelId}
              className="ov-result is-missing"
              data-state={state}
            >
              <span
                className="ov-result-mark"
                style={{ color: providerColor(model?.provider || "") }}
              >
                <CompanyMark
                  provider={model?.provider || "Unknown"}
                  size={18}
                />
              </span>
              <ResultName modelId={o.modelId} />
              {/* No number, so no place on the scale: the kind of missing
                  in words beside its mark, never a bar at zero. */}
              <span className="ov-missing">
                <EvidenceMark state={state} size={12} />
                <span>{cellStateLabel(state, o.displayValue)}</span>
              </span>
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
            className="button ov-open"
            onClick={() => onOpenSource(sourceId, metric)}
          >
            Open in Model scores <ArrowUpRight size={15} />
          </button>
        </div>
      </footer>
    </section>
  );
}
