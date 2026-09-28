import { ArrowDownToLine, ArrowUpRight, ShieldCheck } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { downloadFile, safeUrl } from "../../lib/catalog";
import { competitionRank } from "../../lib/cohort";
import { identityName } from "../../lib/modelCardData";
import {
  frontierModelById,
  providerColor,
  scoreCsv,
  scoreObservations,
} from "../../lib/modelScores";
import {
  evaluationsForSource,
  resultsFor,
  shortDate,
} from "../../lib/overview";
import type { SourceSummary } from "../../lib/overview";

interface Props {
  summary: SourceSummary;
  onOpenSource: (sourceId: string, metricId?: string) => void;
}

export function ReportDigest({ summary, onOpenSource }: Props) {
  const { source } = summary;
  const rows = scoreObservations.filter((o) => o.sourceId === source.id);
  const evaluations = evaluationsForSource(source.id);
  const models = summary.modelIds
    .map((id) => ({
      model: frontierModelById.get(id),
      id,
      numeric: rows.filter((o) => o.modelId === id && o.value !== null).length,
    }))
    .sort(
      (a, b) =>
        b.numeric - a.numeric ||
        (a.model?.name || "").localeCompare(b.model?.name || ""),
    );
  const url = safeUrl(source.url);
  const nameOf = (id: string) => identityName(id) ?? id;

  return (
    <div className="jr-digest">
      <p className="jr-lead">{source.notes}</p>

      <dl className="jr-facts">
        <div>
          <dt>Published</dt>
          <dd>{shortDate(source.publishedAt, true)}</dd>
        </div>
        <div>
          <dt>Retrieved</dt>
          <dd>{shortDate(source.retrievedAt, true)}</dd>
        </div>
        <div>
          <dt>Score cells</dt>
          <dd>{summary.cells.toLocaleString("en")}</dd>
        </div>
        <div>
          <dt>Numeric</dt>
          <dd>{summary.numeric.toLocaleString("en")}</dd>
        </div>
        <div>
          <dt>Missing</dt>
          <dd>{summary.missing.toLocaleString("en")}</dd>
        </div>
        <div>
          <dt>Evidence kind</dt>
          <dd>{source.kind.replace(/-/g, " ")}</dd>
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

          <h2 id="best-reported-results" tabIndex={-1}>
            Best reported result per evaluation
          </h2>
          <p>
            The highest value — or lowest, where lower is better — that this
            report publishes for each evaluation. Values keep their original
            units; nothing is averaged across evaluations.
          </p>
          <div
            className="jr-table"
            tabIndex={0}
            role="region"
            aria-label="Best reported result per evaluation"
          >
            <table>
              <thead>
                <tr>
                  <th>Evaluation</th>
                  <th>Best reported</th>
                  <th style={{ textAlign: "right" }}>Value</th>
                  <th style={{ textAlign: "right" }}>Models</th>
                </tr>
              </thead>
              <tbody>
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
                  return (
                    <tr key={benchmark.id}>
                      <td>
                        <button
                          className="jr-table-link"
                          onClick={() => onOpenSource(source.id, benchmark.id)}
                        >
                          {benchmark.name}
                        </button>
                        <small>
                          {benchmark.unit} ·{" "}
                          {benchmark.direction === "lower"
                            ? "lower is better"
                            : "higher is better"}
                        </small>
                      </td>
                      <td>
                        {best ? (
                          <span className="jr-best">
                            <span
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
                        ) : (
                          <span className="jr-muted">No numeric value</span>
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
                      <td className="jr-num">
                        {best?.observation.displayValue ?? "—"}
                      </td>
                      <td className="jr-num">
                        {numeric}/{total}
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
          This report was retrieved on {shortDate(source.retrievedAt, true)},
          but its page contains no score table. It stays in the collection so
          the absence is visible; no values are inferred.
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
