import { memo, useState, type ReactNode } from "react";
import { formatDay } from "../../lib/modelCardLayout";
import {
  benchmarkReviews,
  reviewVerdictLabels,
  type BenchmarkReview,
  type ReviewVerdict,
} from "../../lib/benchmarkReviews";

/**
 * A verdict is always a glyph beside its word, in text ink: never a colour
 * alone and never amber, because an amber "Verified" would read as
 * UniBench's own endorsement.
 */
export const verdictGlyph: Record<ReviewVerdict, string> = {
  verified: "✓",
  flawed: "!",
  "not-enough-information": "?",
};

const verdictOrder: ReviewVerdict[] = [
  "verified",
  "flawed",
  "not-enough-information",
];

/** The ledger's three groups, in verdict order; the reviews never change. */
const ledgerGroups = verdictOrder.map((verdict) => ({
  verdict,
  group: benchmarkReviews.filter((review) => review.verdict === verdict),
}));

const smallCounts = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
];
/** Counts under ten are words, so a lone digit is never a headline. */
export const countWords = (count: number) =>
  count < 10 ? smallCounts[count] : count.toLocaleString("en");

/** "Four verified", "Nine flawed", "Two with not enough information". */
function groupCount(verdict: ReviewVerdict, count: number) {
  const words = countWords(count);
  const phrase =
    verdict === "not-enough-information"
      ? `${words} with not enough information`
      : `${words} ${verdict}`;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/** The reviews a record's ledger squares press, as one stable key. */
export const pressedReviews = (researchRecordId: string) =>
  benchmarkReviews
    .filter((review) => review.researchRecordIds.includes(researchRecordId))
    .map((review) => review.id)
    .join(" ");

/** The accessible name of a review everywhere it is a control. */
export const reviewName = (review: BenchmarkReview) =>
  `Epoch review: ${reviewVerdictLabels[review.verdict]}, ${review.benchmarkName}, reviewed ${formatDay(review.reviewedAt)}`;

/** ✓ Verified, ! Flawed, ? Not enough information, with an optional lead such as "Epoch: ". */
export function VerdictMark({
  verdict,
  lead = "",
  className = "",
}: {
  verdict: ReviewVerdict;
  lead?: string;
  className?: string;
}) {
  return (
    <span
      className={`rv-verdict-mark ${className}`.trim()}
      data-verdict={verdict}
    >
      <span className="rv-glyph" aria-hidden="true">
        {verdictGlyph[verdict]}
      </span>
      {lead}
      {reviewVerdictLabels[verdict]}
    </span>
  );
}

/** A recorded day as the dashboard writes it ("3 Sep 2026"), never broken across lines. */
export function Day({ value }: { value: string }) {
  return <span className="rv-day">{formatDay(value)}</span>;
}

/**
 * A verbatim recorded value with each ISO date in it kept whole: a date's
 * hyphens are line-break points, and "2026-09-" / "03" would read as two
 * values. The text itself is unchanged.
 */
/**
 * A native disclosure that draws its contents the first time it opens and
 * keeps them after. Closed, it shows nothing anyway, so a selection never
 * builds proofs and notes nobody has asked to read, and the page stays as
 * light to redraw as what it shows.
 */
export function Disclosure({
  className,
  summary,
  children,
}: {
  className?: string;
  summary: ReactNode;
  children: () => ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className={className}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>{summary}</summary>
      {opened && children()}
    </details>
  );
}

export function KeepDates({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\d{4}-\d{2}-\d{2})/).map((part, index) =>
        index % 2 ? (
          <span key={index} className="rv-day">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * The verdict ledger: one square per scoped review, grouped Verified |
 * Flawed | Not enough information, on one plate that rides the cover's
 * bottom seam (B5). The seam runs through the plate's middle at any width:
 * on one row it crosses every group, and where the groups wrap the plate
 * still crosses as one object. Each square is a button that opens the
 * record its review applies to; the reviews of the selected record are
 * pressed. A readout above the plate names the square under the pointer or
 * focus, so the squares never need a tooltip; assistive technology hears
 * the same words as the button's name.
 */
export const VerdictLedger = memo(function VerdictLedger({
  pressed,
  onSelect,
}: {
  /** The ids of the reviews that apply to the selected record, as given by
      pressedReviews(): the ledger redraws only when this set changes, so
      choosing one unreviewed record after another leaves it alone. */
  pressed: string;
  onSelect: (researchRecordId: string) => void;
}) {
  const [readout, setReadout] = useState<BenchmarkReview | null>(null);
  const pressedIds = pressed.split(" ");
  return (
    <div
      className="rv-ledger"
      role="group"
      aria-labelledby="rv-ledger-title"
      data-testid="verdict-ledger"
    >
      <p className="rv-ledger-caption">
        <span id="rv-ledger-title">Epoch reviews</span>
        <span className="rv-ledger-readout" aria-hidden="true">
          {readout ? (
            <>
              {/* Glyph and word, benchmark, review day: the ladder's and
                  the proof byline's order, short enough for two lines on
                  a 320px phone. */}
              <VerdictMark verdict={readout.verdict} /> ·{" "}
              {readout.benchmarkName} · <Day value={readout.reviewedAt} />
            </>
          ) : (
            // On phones the two clauses take the two lines a long readout
            // needs, so the reserved space is never an empty band.
            <>
              <span>One square per scoped review</span>
              <span className="rv-ledger-hint-sep"> · </span>
              <span className="rv-ledger-hint-next">
                choose one to open its record
              </span>
            </>
          )}
        </span>
      </p>
      {/* The seam row: two equal halves, the plate spanning both, so the
          cover's edge always meets the plate's middle. */}
      <div className="rv-ledger-seam">
        <div className="rv-ledger-strip">
          {ledgerGroups.map(({ verdict, group }) => {
            return (
              <div
                key={verdict}
                className="rv-ledger-group"
                role="group"
                aria-labelledby={`rv-ledger-${verdict}`}
                data-verdict={verdict}
                data-count={group.length}
              >
                <span className="rv-ledger-head" id={`rv-ledger-${verdict}`}>
                  <span className="rv-glyph" aria-hidden="true">
                    {verdictGlyph[verdict]}
                  </span>
                  {groupCount(verdict, group.length)}
                </span>
                <span className="rv-ledger-cells">
                  {group.map((review) => {
                    const recordId = review.researchRecordIds[0];
                    return (
                      <button
                        key={review.id}
                        type="button"
                        className="rv-ledger-cell"
                        data-review-id={review.id}
                        data-research-id={recordId}
                        aria-label={reviewName(review)}
                        aria-pressed={pressedIds.includes(review.id)}
                        disabled={!recordId}
                        onClick={() => recordId && onSelect(recordId)}
                        onPointerEnter={() => setReadout(review)}
                        onPointerLeave={() =>
                          setReadout((current) =>
                            current === review ? null : current,
                          )
                        }
                        onFocus={() => setReadout(review)}
                        onBlur={() =>
                          setReadout((current) =>
                            current === review ? null : current,
                          )
                        }
                      >
                        {/* The glyph alone: the button's name says it in words. */}
                        {verdictGlyph[verdict]}
                      </button>
                    );
                  })}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
