import type { CSSProperties } from "react";

/**
 * The fill of a count meter: `value` of `max` as 0..1, or null when it
 * cannot be drawn (unknown, not a count, or no total). A meter shows counts
 * only (T-3), so anything that is not a whole number of 0 or more over a
 * positive whole total is null, and a value above its total is refused
 * rather than drawn full.
 */
export function lcdFill(
  value: number | null | undefined,
  max: number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  if (max === null || max === undefined) return null;
  if (!Number.isInteger(value) || !Number.isInteger(max)) return null;
  if (max <= 0 || value < 0 || value > max) return null;
  return value / max;
}

/** The words that always follow a meter: "36 of 81". */
export const meterWords = (count: number, total: number) =>
  `${count} of ${total}`;

/**
 * The meter alone: a strip of honeycomb, lit as far as `value` of `max` goes
 * and dark after it (comb.css). Decoration only, so whoever draws it prints
 * the count in words beside it. A zero is a tick; a count above zero always
 * shows and one short of its total never fills the strip; an unknown value
 * draws nothing.
 */
export function LcdStrip({
  value,
  max,
}: {
  value: number | null;
  max: number | null;
}) {
  const fill = lcdFill(value, max);
  if (fill === null) return null;
  return (
    <span
      className="cs-lcd"
      aria-hidden="true"
      data-zero={fill === 0 ? "" : undefined}
      data-full={fill === 1 ? "" : undefined}
      style={{ "--fill": fill } as CSSProperties}
    >
      <i />
    </span>
  );
}

/**
 * <LcdMeter> (docs/COSMIC.md §2.6.14): a count as a strip of honeycomb and in
 * words. `words` ("12 of 36 dated") are required and print visibly beside the
 * strip, so the count is read, never inferred from the bar; when the value is
 * unknown they say why. It sits inside [data-count][data-single-series],
 * which is what lets ember paint it. `single={false}` keeps the neutral ink
 * for a meter that stands next to a categorical series.
 */
export function LcdMeter({
  value,
  max,
  words,
  single = true,
  className = "",
}: {
  value: number | null;
  max: number | null;
  words: string;
  single?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`cs-lcd-meter ${className}`.trim()}
      data-count=""
      data-single-series={single ? "" : undefined}
    >
      <LcdStrip value={value} max={max} />
      <span className="cs-lcd-words">{words}</span>
    </span>
  );
}
