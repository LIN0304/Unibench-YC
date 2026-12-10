import type { CSSProperties } from "react";
import {
  availabilityWords,
  daysUntil,
  type AvailabilityRow,
  type StaleInfo,
} from "../../lib/availability";
import "./availability.css";

export interface AvailabilityTagProps {
  row: AvailabilityRow | null | undefined;
  /** The day countdowns count from (see countdownToday() in lib/availability). */
  today: string;
  asOf?: string | null;
  stale?: StaleInfo | null;
  /**
   * Dense tables show nothing for a plain available model (SPEC §6.2), so
   * the rows that need attention stand out.
   */
  dense?: boolean;
  /**
   * The qualifiers (Legacy, a countdown, Last supported, routing) and the
   * overlay words, printed after the status. The pill prints them on its own
   * lines instead, so it turns them off here and nothing is read twice.
   */
  extras?: boolean;
  className?: string;
}

/** Cells in the fuel strip: one per three days of the last thirty. */
const FUEL_CELLS = 10;

/**
 * A 12px state tag: glyph plus words, never colour alone (SPEC §6.3, D-10).
 * `[data-state]` carries the status so audits and pages can select it; the
 * glyph is decoration, the words are the accessible text. Every fact the
 * pill would say about the row is said here too, in words, so a ledger row or
 * a palette suffix never shows less than the Model Card.
 */
export function AvailabilityTag({
  row,
  today,
  asOf = null,
  stale = null,
  dense = false,
  extras = true,
  className,
}: AvailabilityTagProps) {
  const words = availabilityWords(row, today, { asOf, stale });
  if (
    dense &&
    words.status === "available" &&
    words.qualifiers.length === 0 &&
    words.overlays.length === 0
  )
    return null;
  const marked = words.overlays.length > 0;
  // Under 30 days to an exact retirement, a strip of 4px cells shows the days
  // left in threes (the countdown words say the same, so it is aria-hidden).
  // A whole-day count, like the words: it never ticks.
  const days =
    words.soon && row?.retirementDate
      ? daysUntil(row.retirementDate, today)
      : null;
  const fuel =
    days === null
      ? null
      : Math.max(0, Math.min(FUEL_CELLS, Math.ceil(days / 3)));
  return (
    <span
      className={["cs-availability", className].filter(Boolean).join(" ")}
      data-state={words.status}
      data-overlay={marked ? "true" : undefined}
      data-soon={words.soon ? "true" : undefined}
    >
      <span className="cs-availability__glyph" aria-hidden="true">
        {words.glyph}
      </span>
      <span className="cs-availability__words">
        {words.label}
        {extras && words.qualifiers.length ? (
          <span className="cs-availability__aside">
            {" "}
            · {words.qualifiers.join(" · ")}
          </span>
        ) : null}
        {extras && marked ? (
          <span className="cs-availability__overlay">
            {" "}
            <span aria-hidden="true">▲ </span>
            {words.overlays.join(" · ")}
          </span>
        ) : null}
      </span>
      {fuel !== null ? (
        <span
          className="cs-availability__fuel"
          aria-hidden="true"
          style={
            { "--fuel": fuel, "--fuel-cells": FUEL_CELLS } as CSSProperties
          }
        />
      ) : null}
    </span>
  );
}
