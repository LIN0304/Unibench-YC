import type { CSSProperties } from "react";

/**
 * The fill of an LCD count meter: `value` of `max` as 0..1, or null when it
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

/** Lit width in px for a track `width` px wide: whole 4px cells, rounded down. */
export function lcdCells(width: number, fill: number, cell = 4): number {
  if (!(width > 0) || !(fill > 0)) return 0;
  const track = Math.floor(width / cell) * cell;
  return Math.floor((track * Math.min(1, fill)) / cell) * cell;
}

/**
 * <LcdMeter> (docs/COSMIC.md §2.6.14): a single-series count drawn as 3px
 * lit cells on 1px ink gutters, ember to a hot head, its width snapped to
 * whole 4px cells. The meter itself is aria-hidden; `words` ("12 of 36
 * dated") are required and print visibly beside it, so the count is read,
 * never inferred from the bar. A zero draws the 3px zero tick; an unknown
 * value draws nothing and the words say why. It sits inside
 * [data-count][data-single-series], which is what lets ember paint it.
 * `single={false}` keeps the neutral ink for a meter that stands next to
 * a categorical series.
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
  const fill = lcdFill(value, max);
  return (
    <span
      className={`cs-lcd-meter ${className}`.trim()}
      data-count=""
      data-single-series={single ? "" : undefined}
    >
      {fill !== null && (
        <span
          className="cs-lcd"
          aria-hidden="true"
          data-zero={value === 0 ? "" : undefined}
          style={{ "--fill": fill } as CSSProperties}
        >
          <i />
        </span>
      )}
      <span className="cs-lcd-words">{words}</span>
    </span>
  );
}
