import type { Direction } from "../../lib/modelCard.types";
import "./evidence.css";

// Units a screen reader would otherwise spell out or misread.
const SPOKEN: Record<string, string> = {
  "%": "percent",
  USD: "US dollars",
  CNY: "Chinese yuan",
  "1 - OMR-NED": "1 minus OMR-NED",
};

/** "percent, higher is better": what the glyph says, in words. */
export const unitWords = (unit: string, direction: Direction) =>
  `${SPOKEN[unit] ?? unit}, ${direction === "higher" ? "higher" : "lower"} is better`;

/**
 * The unit and its direction as real text ("% ↑", "Elo ↑", "USD ↓"), with
 * the direction in words for screen readers. Lower-is-better also prints
 * "lower is better", since it is the exception. With `hang`, the glyph
 * takes the hang lane left of its frame (see evidence.css); on phones,
 * which have no hang lane, it leads the line instead.
 */
export function UnitGlyph({
  unit,
  direction,
  hang = false,
}: {
  unit: string;
  direction: Direction;
  hang?: boolean;
}) {
  const lower = direction === "lower";
  return (
    <span
      className="ev-unit"
      data-hang={hang || undefined}
      data-direction={direction}
    >
      <span className="ev-unit-glyph" aria-hidden="true">
        <span className="ev-unit-name">{unit}</span>{" "}
        <span className="ev-unit-arrow">{lower ? "↓" : "↑"}</span>
        {lower && <span className="ev-unit-note"> lower is better</span>}
      </span>
      <span className="sr-only">{unitWords(unit, direction)}</span>
    </span>
  );
}
