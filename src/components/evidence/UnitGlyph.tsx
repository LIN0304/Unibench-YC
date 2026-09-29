import { useLayoutEffect, useRef } from "react";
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
 *
 * The unit's name never breaks: "OMR-" over "NED" reads as two tokens. The
 * only break left is between the name and its arrow, so a hanging glyph
 * whose name is wider than its lane ("1 - OMR-NED", or "F1 score" in the
 * narrower lane below 1000px) cannot hang without running into the label.
 * It leads the line instead (data-lead), as on phones. The lane's width is
 * read from an empty probe drawn at that width, so switching modes never
 * changes what is measured.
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
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!hang || !root) return;
    const name = root.querySelector<HTMLElement>(".ev-unit-name");
    const lane = root.querySelector<HTMLElement>(".ev-unit-lane");
    if (!name || !lane) return;
    const fit = () => {
      const need = name.getBoundingClientRect().width;
      const room = lane.getBoundingClientRect().width;
      root.toggleAttribute("data-lead", need > room + 0.5);
    };
    fit();
    // The lane changes with the breakpoints and the name once web fonts
    // load; neither changes when the glyph switches mode, so this settles.
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(lane);
    observer?.observe(name);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => {
      observer?.disconnect();
      root.removeAttribute("data-lead");
    };
  }, [hang, unit]);
  return (
    <span
      ref={ref}
      className="ev-unit"
      data-hang={hang || undefined}
      data-direction={direction}
    >
      {hang && <span className="ev-unit-lane" aria-hidden="true" />}
      <span className="ev-unit-glyph" aria-hidden="true">
        <span className="ev-unit-name">{unit}</span>{" "}
        <span className="ev-unit-arrow">{lower ? "↓" : "↑"}</span>
        {lower && <span className="ev-unit-note"> lower is better</span>}
      </span>
      <span className="sr-only">{unitWords(unit, direction)}</span>
    </span>
  );
}
