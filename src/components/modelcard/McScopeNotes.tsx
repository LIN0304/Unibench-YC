import { ArrowUpRight } from "lucide-react";
import type { ModelCard, ReviewRef } from "../../lib/modelCard.types";
import { formatDay } from "../../lib/modelCardLayout";
import "./mc-diagrams.css";

const VERDICT: Record<ReviewRef["verdict"], string> = {
  verified: "Verified",
  flawed: "Flawed",
  "not-enough-information": "Not enough information",
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** "Terminal-Bench 4.0.0", or the name with its version when it differs. */
const benchmarkTitle = (review: ReviewRef) =>
  review.benchmarkVersion &&
  !review.benchmarkName.includes(review.benchmarkVersion)
    ? `${review.benchmarkName} (${review.benchmarkVersion})`
    : review.benchmarkName;

/**
 * Scope notes: Epoch's reviews of the benchmarks behind this card's
 * results. A verdict is about the benchmark's scope, not the model, so the
 * notes are neutral (an outline and warning-coloured words, never red) and
 * say so. Each applicable note selects the first result it applies to, in
 * the card's own order; reviews that only cover a different version of a
 * benchmark on this card are listed apart, smaller.
 */
export function McScopeNotes({
  card,
  onSelect,
}: {
  card: ModelCard;
  onSelect: (observationId: string, el: HTMLElement) => void;
}) {
  if (!card.reviews.length) return null;
  const order = card.chapters.flatMap((chapter) =>
    chapter.results.map((result) => result.observationId),
  );
  const rank = new Map(order.map((id, i) => [id, i]));
  const firstOf = (ids: string[]) =>
    [...ids]
      .filter((id) => rank.has(id))
      .sort((a, b) => rank.get(a)! - rank.get(b)!)[0] ?? null;
  const applicable = card.reviews.filter((r) => r.applies === "applicable");
  // A review already printed as a note is not listed again as related;
  // its note counts the results here it is only related to (another
  // version, variant or family member of its benchmark).
  const noted = new Set(applicable.map((r) => r.review.id));
  const relatedTo = new Map<string, number>();
  for (const r of card.reviews)
    if (r.applies === "related")
      relatedTo.set(
        r.review.id,
        (relatedTo.get(r.review.id) ?? 0) + r.observationIds.length,
      );
  const related = card.reviews.filter(
    (r) => r.applies === "related" && !noted.has(r.review.id),
  );
  const name = card.identity.name;

  return (
    <section className="mc-section mc-scope" aria-labelledby="mc-h-scope">
      <h2 className="mc-section-head" id="mc-h-scope">
        Scope notes
      </h2>
      {applicable.length > 0 ? (
        <ol className="mc-sn-notes">
          {applicable.map(({ review, observationIds }) => {
            const first = firstOf(observationIds);
            const count = observationIds.length;
            const relatedOnly = relatedTo.get(review.id) ?? 0;
            return (
              <li key={review.id} className="mc-sn-note">
                <p className="mc-sn-kicker">
                  <span className="mc-sn-verdict" data-verdict={review.verdict}>
                    {VERDICT[review.verdict]}
                  </span>
                  <span className="mc-sn-by">
                    Epoch · reviewed {formatDay(review.reviewedAt)}
                  </span>
                </p>
                <h3 className="mc-sn-title">{benchmarkTitle(review)}</h3>
                <p className="mc-sn-summary">{review.summary}</p>
                {review.caveats.length > 0 && (
                  <ul className="mc-sn-caveats">
                    {review.caveats.map((caveat) => (
                      <li key={caveat}>{caveat}</li>
                    ))}
                  </ul>
                )}
                <p className="mc-sn-copy">
                  This verdict describes the benchmark's scope, not {name}'s
                  result.
                </p>
                {relatedOnly > 0 && (
                  <p className="mc-sn-also">
                    Related to, but not covering,{" "}
                    {plural(relatedOnly, "other result")} on this card.
                  </p>
                )}
                <p className="mc-sn-actions">
                  {first && (
                    <button
                      type="button"
                      className="mc-sn-apply"
                      aria-label={`Applies to ${plural(count, "result")} on this card: select the first, ${review.benchmarkName}`}
                      onClick={(event) => onSelect(first, event.currentTarget)}
                    >
                      Applies to {plural(count, "result")} on this card
                    </button>
                  )}
                  <a
                    className="mc-sn-link"
                    href={review.reviewUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Epoch review
                    <span className="sr-only">
                      {" "}
                      of {review.benchmarkName} (opens in a new tab)
                    </span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </a>
                </p>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mc-sn-empty">
          No review covers the exact benchmark versions on this card.
        </p>
      )}
      {related.length > 0 && (
        <div className="mc-sn-related">
          <h3 className="mc-sn-related-head">
            Related reviews (different version)
          </h3>
          <ul>
            {related.map(({ review, observationIds }) => (
              <li key={review.id}>
                <a href={review.reviewUrl} target="_blank" rel="noreferrer">
                  {benchmarkTitle(review)}
                  <span className="sr-only"> (opens in a new tab)</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>{" "}
                <span className="mc-sn-verdict" data-verdict={review.verdict}>
                  {VERDICT[review.verdict]}
                </span>{" "}
                <span className="mc-sn-by">
                  reviewed {formatDay(review.reviewedAt)} · a different version
                  from the{" "}
                  {observationIds.length === 1
                    ? "result"
                    : `${observationIds.length} results`}{" "}
                  on this card
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
