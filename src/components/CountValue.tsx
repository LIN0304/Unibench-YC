import { useState } from "react";
import { useCountUp } from "../lib/motion";

/**
 * A number that counts up once when it first scrolls into view, and travels
 * to a new value when it changes. The moving figure is presentation only:
 * assistive technology reads the exact value, never an intermediate count.
 *
 * `changes="swap"` is for scope counts (records in view, reports in scope):
 * the first arrival still counts up, but a later change is a different
 * scope, not the same count growing, so the new number replaces the old in
 * place with a short fade (.count-swap) instead of travelling to it. A swap
 * also ends a count that is still running.
 */
export function CountValue({
  value,
  className,
  as: Tag = "div",
  from = 0,
  changes = "count",
}: {
  value: string | number;
  className?: string;
  as?: "div" | "strong" | "span";
  /** Where the count starts; a display numeral starts at 10, never at "0". */
  from?: number;
  /** "count" travels to a new value; "swap" replaces it after the first arrival. */
  changes?: "count" | "swap";
}) {
  const target =
    typeof value === "number" ? value : Number(value.replace(/,/g, ""));
  const numeric = Number.isFinite(target);
  // The value it arrived with; once the value differs, a swap count stays
  // swapped (a derived state update during render, React's own pattern).
  const [arrival, setArrival] = useState({ value: target, changed: false });
  const swapped =
    changes === "swap" && (arrival.changed || target !== arrival.value);
  if (swapped && !arrival.changed) setArrival({ ...arrival, changed: true });
  // A swapped count keeps the counter on its arrival value, so it never
  // travels; the element shows the new value directly.
  const [ref, shown] = useCountUp(
    numeric ? (swapped ? arrival.value : target) : 0,
    900,
    from,
  );
  const label = typeof value === "number" ? value.toLocaleString("en") : value;
  const settled = !numeric || swapped || shown === target;
  return (
    <Tag
      className={className}
      data-count={settled ? "settled" : "counting"}
      ref={(node: HTMLElement | null) => {
        ref.current = node;
      }}
    >
      {numeric ? (
        <>
          {swapped ? (
            <span className="count-swap" key={target} aria-hidden="true">
              {target.toLocaleString("en")}
            </span>
          ) : (
            <span aria-hidden="true">{shown.toLocaleString("en")}</span>
          )}
          <span className="sr-only">{label}</span>
        </>
      ) : (
        label
      )}
    </Tag>
  );
}
