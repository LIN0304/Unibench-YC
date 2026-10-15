import { Hash, Library, Quote } from "lucide-react";
import { chainSubsets, countWords, snapshotDay } from "../../lib/referenceData";
import "./reference.css";

const n = (value: number) => value.toLocaleString("en");
const sentence = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);
const lower = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/**
 * The three objects a benchmark claim passes through, in one chain shared
 * by Ontology and Evidence: a catalog record, a report's mention of it, and
 * a score observation. Each step prints how much of it reaches the next as
 * a subset with its remainder, never a total, because most observations do
 * not descend from a catalog record at all. Reports with no crosswalk rows
 * are named, each in its own record's words (releaseCaptureState). The
 * chain arrives with its panel: no step sequence, no drawn connectors.
 */
export function EvidenceChain({
  id = "ev-chain",
  level = 3,
}: {
  id?: string;
  /** The node names' heading level under the panel that holds the chain. */
  level?: 3 | 4;
}) {
  const Name = level === 4 ? "h4" : "h3";
  const chain = chainSubsets();
  const unmentioned = chain.records - chain.mentionedRecords;
  const withoutRows = chain.reportsTotal - chain.reportsWithRows;
  const otherObservations =
    chain.scoreObservations - chain.observationsOnLinkedBenchmarks;
  const otherEvaluations = chain.benchmarksTotal - chain.benchmarksLinked;
  return (
    <figure className="ev-chain-figure" aria-labelledby={`${id}-caption`}>
      <ol className="ev-chain" id={id}>
        <li className="ev-chain-node" data-node="record">
          <span className="ev-chain-mark" aria-hidden="true">
            <Library size={16} />
          </span>
          <Name className="ev-chain-name">Catalog record</Name>
          <p className="ev-chain-lead">
            <strong data-total="records">{n(chain.records)}</strong> catalog
            records
          </p>
          <p className="ev-chain-note">
            The snapshot of {snapshotDay()}: versions, tracks, implementations
            and report-only evaluations, not independent benchmark families.
          </p>
        </li>
        <li className="ev-chain-node" data-node="mention">
          <span className="ev-chain-mark" aria-hidden="true">
            <Quote size={16} />
          </span>
          <Name className="ev-chain-name">Report mention</Name>
          <p className="ev-chain-lead">
            <strong>{n(chain.mentions)}</strong> mentions of{" "}
            <strong
              data-pair="records"
              data-subset={chain.mentionedRecords}
              data-of={chain.records}
            >
              {n(chain.mentionedRecords)}
            </strong>{" "}
            records, from{" "}
            <strong
              data-pair="reports"
              data-subset={chain.reportsWithRows}
              data-of={chain.reportsTotal}
            >
              {n(chain.reportsWithRows)}
            </strong>{" "}
            of {n(chain.reportsTotal)} reports
          </p>
          <p className="ev-chain-note">
            The other{" "}
            <span data-pair="records" data-remainder={unmentioned}>
              {n(unmentioned)}
            </span>{" "}
            catalog records are named by no report.
          </p>
          {withoutRows > 0 && (
            <div className="ev-chain-note">
              <p>
                <span data-pair="reports" data-remainder={withoutRows}>
                  {sentence(countWords(withoutRows))}
                </span>{" "}
                {withoutRows === 1 ? "report has" : "reports have"} no crosswalk
                rows:
              </p>
              <ul className="ev-chain-reports">
                {chain.uncountedReports.map((report) => (
                  <li key={report.name} data-report={report.name}>
                    <span className="ev-chain-report">{report.name}</span>:{" "}
                    {lower(report.words)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
        <li className="ev-chain-node" data-node="observation">
          <span className="ev-chain-mark" aria-hidden="true">
            <Hash size={16} />
          </span>
          <Name className="ev-chain-name">Score observation</Name>
          <p className="ev-chain-lead">
            <strong
              data-pair="observations"
              data-subset={chain.observationsOnLinkedBenchmarks}
              data-of={chain.scoreObservations}
            >
              {n(chain.observationsOnLinkedBenchmarks)}
            </strong>{" "}
            of {n(chain.scoreObservations)} observations sit on one of the{" "}
            <strong
              data-pair="evaluations"
              data-subset={chain.benchmarksLinked}
              data-of={chain.benchmarksTotal}
            >
              {n(chain.benchmarksLinked)}
            </strong>{" "}
            of {n(chain.benchmarksTotal)} evaluations the catalog mapping links
          </p>
          <p className="ev-chain-note">
            The other{" "}
            <span data-pair="observations" data-remainder={otherObservations}>
              {n(otherObservations)}
            </span>{" "}
            observations, on the other{" "}
            <span data-pair="evaluations" data-remainder={otherEvaluations}>
              {n(otherEvaluations)}
            </span>{" "}
            evaluations, are linked to no catalog record.
          </p>
        </li>
      </ol>
      <figcaption className="ev-chain-caption" id={`${id}-caption`}>
        Each step is a separate object; a mention is not a score and a catalog
        record is not a result.
      </figcaption>
    </figure>
  );
}
