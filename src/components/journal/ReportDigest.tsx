import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { ArrowDownToLine, ArrowUpRight, ShieldCheck } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { keepFocusClear } from "./ReportMatrix";
import { downloadFile, safeUrl } from "../../lib/catalog";
import { competitionRank } from "../../lib/cohort";
import { MISSING_KINDS, kindWords, reportModels } from "../../lib/journal";
import { identityName } from "../../lib/modelCardData";
import {
  providerColor,
  scoreCsv,
  scoreObservations,
} from "../../lib/modelScores";
import { evidenceDay } from "../../lib/journalFigures";
import {
  evaluationsForSource,
  heldWords,
  resultsFor,
} from "../../lib/overview";
import type { SourceSummary } from "../../lib/overview";

interface Props {
  summary: SourceSummary;
  onOpenSource: (sourceId: string, metricId?: string) => void;
}

/**
 * A value as the report printed it, with its unit only when the printed
 * value does not already carry it ("57.9%", "65.7 score").
 */
function unitAfter(displayValue: string, unit: string) {
  return unit && !displayValue.includes(unit) ? unit : "";
}

/**
 * Whether a frame is narrower than what it holds, kept current as either
 * resizes. A table is a keyboard stop (a named region) only while it
 * actually scrolls; stacked on a phone it does not, and a stop there would
 * have nothing to operate.
 */
function useScrollsSideways(
  ref: RefObject<HTMLElement | null>,
  /** What the frame shows: a new report may bring a new frame. */
  key: string,
) {
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const measure = () => setScrolls(frame.scrollWidth > frame.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    if (frame.firstElementChild) observer.observe(frame.firstElementChild);
    return () => observer.disconnect();
  }, [ref, key]);
  return scrolls;
}

export function ReportDigest({ summary, onOpenSource }: Props) {
  const { source } = summary;
  const rows = scoreObservations.filter((o) => o.sourceId === source.id);
  const evaluations = evaluationsForSource(source.id);
  const models = reportModels(summary);
  const url = safeUrl(source.url);
  const nameOf = (id: string) => identityName(id) ?? id;
  const kinds = MISSING_KINDS.filter((k) => summary.kinds[k] > 0);
  const bestRef = useRef<HTMLDivElement>(null);
  const bestScrolls = useScrollsSideways(bestRef, source.id);

  return (
    <div className="jr-digest">
      <p className="jr-lead">{source.notes}</p>

      <dl className="jr-facts">
        <div>
          <dt>Published</dt>
          <dd>{evidenceDay(source.publishedAt)}</dd>
        </div>
        <div>
          <dt>Retrieved</dt>
          <dd>{evidenceDay(source.retrievedAt)}</dd>
        </div>
        <div>
          <dt>Score cells</dt>
          <dd>
            {summary.cells
              ? summary.cells.toLocaleString("en")
              : "No score table"}
          </dd>
        </div>
        {summary.cells > 0 && (
          <div>
            <dt>Numeric</dt>
            <dd>
              <EvidenceMark state="numeric" size={12} />
              {summary.numeric.toLocaleString("en")}
            </dd>
          </div>
        )}
        {/* Each kind of cell without a number keeps its own name and mark:
            a plotted point or an N/A is not a value the report left out. */}
        {kinds.length > 0 && (
          <div className="jr-facts-kinds">
            <dt>Without a number</dt>
            {kinds.map((k) => (
              <dd key={k} data-kind={k}>
                <EvidenceMark state={k} size={12} />
                <span className="jr-facts-n">
                  {summary.kinds[k].toLocaleString("en")}
                </span>{" "}
                <span className="jr-facts-kind">{kindWords[k]}</span>
              </dd>
            ))}
          </div>
        )}
        <div>
          <dt>Evidence kind</dt>
          <dd className="jr-facts-words">{source.kind.replace(/-/g, " ")}</dd>
        </div>
      </dl>

      {summary.cells > 0 ? (
        <>
          <h2 id="models-in-this-report" tabIndex={-1}>
            Models in this report
          </h2>
          {/* Each chip opens its model's card. The name is the link, and
              its hit area covers the whole chip (journal.css), so the
              provider and count stay plain text beside it. */}
          <ul className="jr-model-chips">
            {models.map(({ model, id, numeric }) => (
              <li key={id}>
                <span style={{ color: providerColor(model?.provider || "") }}>
                  <CompanyMark
                    provider={model?.provider || "Unknown"}
                    size={18}
                  />
                </span>
                <span>
                  <strong>
                    <ModelCardLink modelId={id} className="jr-chip-link" shared>
                      {model?.name || id}
                    </ModelCardLink>
                  </strong>
                  <small>
                    {model?.provider} · {numeric} numeric
                  </small>
                </span>
              </li>
            ))}
          </ul>

          {models.length < summary.modelIds.length && (
            <p className="jr-held">
              {heldWords(summary.modelIds.length - models.length)}
            </p>
          )}

          <h2 id="best-reported-results" tabIndex={-1}>
            Best reported result per evaluation
          </h2>
          <p>
            The highest value — or lowest, where lower is better — that this
            report publishes for each evaluation. Values keep their original
            units; nothing is averaged across evaluations.
          </p>
          {/* Value second, so a phone reads the number beside its
              evaluation; below a 560px frame each row stacks (journal.css).
              The roles keep the table a table whatever its display; the
              frame is a named, focusable region only while it scrolls. */}
          <div
            ref={bestRef}
            className="jr-table jr-best-table"
            tabIndex={bestScrolls ? 0 : undefined}
            role={bestScrolls ? "region" : undefined}
            onFocus={bestScrolls ? keepFocusClear : undefined}
            aria-label={
              bestScrolls ? "Best reported result per evaluation" : undefined
            }
          >
            <table role="table">
              {/* Visually hidden only when the rows stack (journal.css); the
                  header names every cell for a screen reader either way. */}
              <thead role="rowgroup" className="visually-hidden">
                <tr role="row">
                  <th role="columnheader" scope="col">
                    Evaluation
                  </th>
                  <th role="columnheader" scope="col" className="jr-num">
                    Value
                  </th>
                  <th role="columnheader" scope="col">
                    Best reported
                  </th>
                  <th role="columnheader" scope="col" className="jr-num">
                    Models
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {evaluations.map(({ benchmark, numeric, total }) => {
                  const best = resultsFor(source.id, benchmark.id).ranked[0];
                  // A shared best value is a tie, not a winner: every cell
                  // at the top of this exact cohort is named.
                  const tiedAtTop = best
                    ? (competitionRank(
                        best.observation,
                        rows.filter((o) => o.benchmarkId === benchmark.id),
                        benchmark,
                        nameOf,
                      )?.cohort.filter(
                        (cell) =>
                          cell.value === best.value &&
                          cell.observationId !== best.observation.id,
                      ) ?? [])
                    : [];
                  const unit = best
                    ? unitAfter(best.observation.displayValue, benchmark.unit)
                    : "";
                  return (
                    <tr key={benchmark.id} role="row">
                      <td role="cell" className="jr-best-eval">
                        <button
                          className="jr-table-link"
                          onClick={() => onOpenSource(source.id, benchmark.id)}
                        >
                          <span data-verbatim="">{benchmark.name}</span>
                        </button>
                        <small>
                          {benchmark.unit} ·{" "}
                          {benchmark.direction === "lower"
                            ? "lower is better"
                            : "higher is better"}
                        </small>
                      </td>
                      <td role="cell" className="jr-num jr-best-value">
                        {best ? (
                          <>
                            {best.observation.displayValue}
                            {unit && <small> {unit}</small>}
                          </>
                        ) : (
                          <span className="jr-muted">No numeric value</span>
                        )}
                      </td>
                      <td role="cell" className="jr-best-who">
                        {best && (
                          <span className="jr-best">
                            {/* Shown only when a row stacks: "57.9% ·
                                GPT-6 Astra". */}
                            <span className="jr-best-sep" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className="jr-best-mark"
                              style={{
                                color: providerColor(
                                  best.model?.provider || "",
                                ),
                              }}
                            >
                              <CompanyMark
                                provider={best.model?.provider || "Unknown"}
                                size={16}
                              />
                            </span>
                            {/* Opens the card with this very result in
                                its inspector. */}
                            <ModelCardLink
                              modelId={best.observation.modelId}
                              observationId={best.observation.id}
                              className="jr-best-link"
                              shared
                            >
                              {best.model?.name || best.observation.modelId}
                            </ModelCardLink>
                          </span>
                        )}
                        {tiedAtTop.length > 0 && (
                          <small className="jr-best-tie">
                            = tied with{" "}
                            {tiedAtTop.map((cell, index) => (
                              <span key={cell.observationId}>
                                {index > 0 && ", "}
                                <ModelCardLink
                                  modelId={cell.modelId}
                                  observationId={cell.observationId}
                                  className="jr-best-link"
                                />
                              </span>
                            ))}
                          </small>
                        )}
                      </td>
                      <td role="cell" className="jr-num jr-best-count">
                        {numeric}/{total}
                        <span className="jr-best-count-words">
                          {" "}
                          with a number
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="jr-callout">
          This report was retrieved on {evidenceDay(source.retrievedAt)}, but
          its page contains no score table. It stays in the collection so the
          absence is visible; no values are inferred.
        </p>
      )}

      <aside className="jr-callout">
        <ShieldCheck size={18} aria-hidden="true" />
        <p>
          Publisher-reported results, not independent reproductions. Compare
          values only within the same evaluation and conditions, and inspect
          each cell's conditions in Model scores before drawing conclusions.
        </p>
      </aside>

      <div className="jr-digest-actions">
        {summary.numeric > 0 && (
          <button
            className="button primary"
            onClick={() => onOpenSource(source.id)}
          >
            Open in Model scores <ArrowUpRight size={15} />
          </button>
        )}
        {summary.cells > 0 && (
          <button
            className="button"
            onClick={() =>
              downloadFile(
                `unibench-${source.id}.csv`,
                scoreCsv(rows),
                "text/csv;charset=utf-8",
              )
            }
          >
            <ArrowDownToLine size={15} /> Download cells (CSV)
          </button>
        )}
        {url && (
          <a className="button" href={url} target="_blank" rel="noreferrer">
            Original report <ArrowUpRight size={15} />
          </a>
        )}
      </div>
    </div>
  );
}
