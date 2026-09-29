import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import type { CardSource, ModelCard } from "../../lib/modelCard.types";
import { cardDate } from "../../lib/modelCard";
import type { CardSourceInput } from "../../lib/modelCard";
import { McDateline } from "./McDateline";
import { ModelCardLink } from "./ModelCardLink";
import { plural } from "./McInspector";

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** "20 cells: 20 numeric · 0 not reported · …", each kind kept apart. */
function cellWords(source: CardSource) {
  if (!source.cells)
    return source.status === "retrieved-no-scores"
      ? "No cells: the report was retrieved and publishes no scores."
      : "No cells for this model.";
  const kinds = [
    `${source.numeric} numeric`,
    `${source.notReported} not reported`,
    `${source.unlabeled} plotted without a number`,
    `${source.notApplicable} not applicable`,
  ];
  // Absences are counted only where the report's table grid is recorded.
  if (source.gridScope === "table" && source.absentPairs !== null)
    kinds.push(`${source.absentPairs} absent from its recorded table`);
  return `${plural(source.cells, "cell")}: ${kinds.join(" · ")}`;
}

const STATUS: Record<string, string> = {
  retrieved: "Retrieved and read",
  "retrieved-no-scores": "Retrieved; publishes no scores",
};

function Source({
  source,
  card,
  slot,
  onOpenSource,
}: {
  source: CardSource;
  card: ModelCard;
  /** Its index among the dated reports; undated entries sit in the bin. */
  slot: number | null;
  onOpenSource: (sourceId: string) => void;
}) {
  const sha = (source.source as CardSourceInput).sha256?.slice(0, 12);
  const published = source.source.publishedAt;
  return (
    <li
      id={`mc-source-${source.number}`}
      className="mc-source"
      data-dated={source.dated || undefined}
      data-source-number={source.number}
      tabIndex={-1}
      // The staircase (C1): the dateline's sources variant draws each
      // entry's tick at its slot on the cover's x-scale from this index, so
      // reading down the list the ticks step right in publication order.
      style={
        slot === null ? undefined : ({ "--mc-slot": slot } as CSSProperties)
      }
    >
      <span className="mc-source-n" aria-hidden="true">
        [{source.number}]
      </span>
      <div className="mc-source-body">
        <p className="mc-source-title">
          {source.cells > 0 ? (
            <button
              type="button"
              className="mc-source-open"
              onClick={() => onOpenSource(source.source.id)}
            >
              <span className="sr-only">Report {source.number}: </span>
              {source.source.name}
              <span className="sr-only">
                . Open report {source.number} in Model scores
              </span>
            </button>
          ) : (
            <span>
              <span className="sr-only">Report {source.number}: </span>
              {source.source.name}
            </span>
          )}
          {source.ownProvider && (
            <span className="ev-chip ev-chip-publisher">
              Report by {source.publisher}
            </span>
          )}
        </p>
        <p className="mc-source-meta">
          {source.source.url && (
            <a href={source.source.url} target="_blank" rel="noreferrer">
              {hostOf(source.source.url)}
              <span className="sr-only">
                , report {source.number} (opens in a new tab)
              </span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          )}
          <span>{source.publisher ?? "Publisher not recorded"}</span>
          <span>{source.source.kind.replace(/-/g, " ")}</span>
          <span
            className="mc-source-date"
            data-dated={source.dated || undefined}
          >
            {published ? `Published ${cardDate(published)}` : "Undated"}
          </span>
          <span>Retrieved {cardDate(source.source.retrievedAt)}</span>
          {sha && (
            <span>
              sha256 <span className="mc-code">{sha}</span>
            </span>
          )}
        </p>
        <p className="mc-source-cells">{cellWords(source)}</p>
        {(source.reportedAs.length > 0 || source.status) && (
          <p className="mc-source-reported">
            {source.reportedAs.length > 0 && (
              <span>
                Reported {card.identity.name} as{" "}
                {source.reportedAs.map((label, i) => (
                  <span key={label}>
                    {i > 0 ? ", " : ""}“{label}”
                  </span>
                ))}
              </span>
            )}
            {source.status && (
              <span>
                {STATUS[source.status] ?? source.status.replace(/-/g, " ")}
              </span>
            )}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * The card's endmatter: the caveat rule, the numbered sources (the same [n]
 * as everywhere on the card) under the dateline's staircase, and the pager
 * to the neighbouring identities in provider order.
 */
export function McEndmatter({
  card,
  onOpenSource,
}: {
  card: ModelCard;
  onOpenSource: (sourceId: string) => void;
}) {
  const reports = card.sources.filter((s) => s.cells > 0).length;
  // A report retrieved for this model names it but prints no score: the
  // caveat then says no report publishes results for it, not that none
  // includes it (the Sources list below shows that one).
  const retrievedOnly = card.sources.some(
    (s) => s.status === "retrieved-no-scores",
  );
  const dated = card.sources.filter((s) => s.dated);
  const { previous, next, scope } = card.pager;

  return (
    <footer className="mc-endmatter">
      <div className="mc-caveat" role="note">
        <p>
          <strong>Not a ranking.</strong>{" "}
          {reports > 0
            ? `These results come from ${plural(reports, "report")} whose ${
                reports === 1 ? "publisher chose" : "publishers chose"
              } the comparators. Units differ between rows and are never combined. A missing value means no number was printed — not zero.`
            : `No report in this snapshot ${
                retrievedOnly ? "publishes results for" : "includes"
              } ${card.identity.name}, so this card shows no result. Scores and prices are never carried over from related identities.`}
        </p>
      </div>

      {card.sources.length > 0 && (
        <section
          className="mc-section mc-sources-section"
          id="mc-sec-sources"
          aria-labelledby="mc-h-sources"
        >
          <h2 className="mc-section-head" id="mc-h-sources">
            Sources
          </h2>
          <p className="mc-sources-deck">
            Numbered by publication date, undated last. Every [n] on this card
            points here.
          </p>
          <div className="mc-sources-dateline">
            <McDateline card={card} variant="sources" />
          </div>
          <ol
            className="mc-sources"
            style={{ "--mc-slots": dated.length } as CSSProperties}
          >
            {card.sources.map((source) => (
              <Source
                key={source.number}
                source={source}
                card={card}
                slot={source.dated ? dated.indexOf(source) : null}
                onOpenSource={onOpenSource}
              />
            ))}
          </ol>
        </section>
      )}

      {(previous || next) && (
        <nav
          className="mc-pager"
          aria-label={`Other ${scope} model cards, in provider order`}
        >
          {previous && (
            <p className="mc-pager-item" data-dir="previous">
              <span className="mc-pager-dir">
                <span aria-hidden="true">← </span>Previous in {scope}
              </span>
              <ModelCardLink
                modelId={previous.id}
                className="mc-pager-link"
                shared
              />
            </p>
          )}
          {next && (
            <p className="mc-pager-item" data-dir="next">
              <span className="mc-pager-dir">
                Next in {scope}
                <span aria-hidden="true"> →</span>
              </span>
              <ModelCardLink
                modelId={next.id}
                className="mc-pager-link"
                shared
              />
            </p>
          )}
        </nav>
      )}
    </footer>
  );
}
