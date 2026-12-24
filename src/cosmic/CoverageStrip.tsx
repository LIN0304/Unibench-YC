import { asciiMeter, meterWords } from "./asciiMeter";

/**
 * A partial state (docs/COSMIC.md §2.6.16): what share of a universe the
 * view can actually show, said with an ASCII meter and always in words.
 *
 *   DATED [##########--------] 36 of 81 identities have a confirmed release date
 *   Surveyed Jan 2023 → Oct 2026 · Not surveyed: Mistral AI, MiniMax · 12 unverified
 *
 * Every number is a real count passed in by the page (T-3); the meter is
 * pseudo-content with empty alternative text, so only the words are read.
 * A ratio that is not a count ratio draws no meter, and the words remain.
 */
export function CoverageStrip({
  label,
  count,
  total,
  words,
  window: surveyWindow,
  notSurveyed = [],
  unverified,
  className = "",
}: {
  /** Meter caption, e.g. "Dated". */
  label: string;
  count: number;
  total: number;
  /** What the count is, completing "<count> of <total> …". */
  words: string;
  /** The surveyed window in words, e.g. "Surveyed Jan 2023 → Oct 2026". */
  window?: string;
  notSurveyed?: string[];
  /** Records shown hollow because their date is not independently checked. */
  unverified?: number;
  className?: string;
}) {
  const meter = asciiMeter(count, total);
  return (
    <div
      className={`cs-coverage ${className}`.trim()}
      data-count=""
      data-single-series=""
    >
      <p className="cs-coverage-head">
        <span className="cs-label cs-kicker">{label}</span>{" "}
        {meter && (
          <span className="cs-meter" data-meter={meter} aria-hidden="true" />
        )}{" "}
        <span>
          {meterWords(count, total)} {words}
        </span>
      </p>
      {(surveyWindow || notSurveyed.length > 0 || unverified !== undefined) && (
        <p className="cs-coverage-meta">
          {[
            surveyWindow,
            notSurveyed.length
              ? `Not surveyed: ${notSurveyed.join(", ")}`
              : undefined,
            unverified !== undefined ? `${unverified} unverified` : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}
