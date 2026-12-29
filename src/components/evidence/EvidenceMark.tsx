import type { CSSProperties } from "react";
import type { CellState } from "../../lib/modelCard.types";
import { hexPath } from "../../space/comb";
import "./evidence.css";

// Stroke and dash per size: at 8px a dash or dot must still read as one.
const STROKE = { 8: 1.25, 12: 1.5, 48: 2 } as const;
const DASH = { 8: "2.4 1.6", 12: "3 2", 48: "7 4.5" } as const;
const DOT = { 8: "0.01 2.4", 12: "0.01 3", 48: "0.01 6" } as const;

/**
 * One cell of evidence, drawn by its state so the kinds of missing never
 * merge and none of them looks like zero:
 * filled = numeric · hollow = not reported · dashed = plotted without a
 * number · slashed = not applicable · dotted = absent from a recorded
 * table grid (coverage map only).
 * The mark is aria-hidden: the words beside it, or the surface's sr-only
 * count, carry the meaning. `title` adds a pointer tooltip. `ink` is the
 * provider or domain colour; without it the mark is neutral.
 */
export function EvidenceMark({
  state,
  ink,
  size = 12,
  title,
}: {
  state: CellState | "absent";
  ink?: string;
  size?: 8 | 12 | 48;
  title?: string;
}) {
  const stroke = STROKE[size];
  // As wide as its box, so a little lower than it is wide.
  const half = ((size - stroke) / 2) * (Math.sqrt(3) / 2);
  const middle = size / 2;
  // The slash runs from corner to corner.
  const run = half / Math.sqrt(3);
  return (
    <svg
      className="ev-mark ev-ink"
      data-state={state}
      data-size={size}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ "--ev-ink": ink ?? "var(--muted)" } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      {title && <title>{title}</title>}
      <path
        d={hexPath(middle, middle, half)}
        strokeLinejoin="round"
        strokeWidth={state === "absent" ? stroke + 0.25 : stroke}
        strokeDasharray={
          state === "unlabeled-chart-point"
            ? DASH[size]
            : state === "absent"
              ? DOT[size]
              : undefined
        }
        strokeLinecap={state === "absent" ? "round" : undefined}
      />
      {state === "not-applicable" && (
        <line
          x1={middle - run}
          y1={middle + half}
          x2={middle + run}
          y2={middle - half}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
