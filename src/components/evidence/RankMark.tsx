import type { RankEntry } from "../../lib/modelCard.types";
import "./evidence.css";

/**
 * A result's place in its exact cohort (one report, one evaluation):
 * "5 of 9", "=1 of 9" for a tie, or "Only result in this report". Beside it,
 * how many peers printed no number, a "Conditions differ" chip when the
 * report's own footnotes or harness notes qualify the comparison, and
 * "Report by X" when the model's own provider published the report.
 * `ownProvider` is that provider's name, or null. Without a rank (a missing
 * value) only the publisher chip can apply. `compact` drops the peer count.
 */
export function RankMark({
  rank,
  ownProvider = null,
  compact = false,
}: {
  rank: RankEntry | null;
  ownProvider?: string | null;
  compact?: boolean;
}) {
  const publisher = ownProvider ? (
    <span className="ev-chip ev-chip-publisher">Report by {ownProvider}</span>
  ) : null;
  if (!rank)
    return publisher ? (
      <span className="ev-rank" data-compact={compact || undefined}>
        {publisher}
      </span>
    ) : null;
  const without = rank.cohortNonnumeric;
  return (
    <span
      className="ev-rank"
      data-compact={compact || undefined}
      data-tied={rank.tied || undefined}
    >
      {/* "=1 of 9" reads as "equals 1 of 9"; screen readers get the words. */}
      <span className="ev-rank-label" aria-hidden={rank.tied || undefined}>
        {rank.label}
      </span>
      {rank.tied && (
        <span className="sr-only">
          tied, {rank.position} of {rank.cohortSize}
        </span>
      )}
      {!compact && without > 0 && (
        <span className="ev-rank-without">· {without} without a number</span>
      )}
      {rank.conditionsNote && (
        <span
          className="ev-chip ev-chip-conditions"
          title={rank.conditionsNote}
        >
          Conditions differ
          <span className="sr-only">: {rank.conditionsNote}</span>
        </span>
      )}
      {publisher}
    </span>
  );
}
