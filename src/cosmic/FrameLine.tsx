import type { CSSProperties } from "react";

/**
 * Frame lines and the ticker print dates as "06 SEP 2026" (SPEC §2.2): a
 * day of one digit gains its zero, so every date in the chrome has the same
 * width. Visible copy elsewhere keeps "6 Sep 2026". Only "D Mon YYYY" runs
 * are touched; the case comes from CSS.
 */
export function frameDate(text: string): string {
  return text.replace(
    /(^|[^\d])(\d) ([A-Z][a-z]{2}) (\d{4})(?!\d)/g,
    (_, lead: string, day: string, month: string, year: string) =>
      `${lead}0${day} ${month} ${year}`,
  );
}

/**
 * An ASCII frame line, "+--[ LABEL ]---------+" (docs/COSMIC.md, D-25).
 *
 * The line is CSS pseudo-content with empty alternative text, so it never
 * reaches textContent, getByText or an accessible name; this helper only
 * sets data-frame. The label must be built from real data (T-1) and must
 * also exist as real text nearby (a heading or a caption), because nobody
 * hears the frame. It never wraps: a long label clips at the container's
 * edge under the closing "+".
 *
 * `typeOn` types the line on once, in whole glyphs (--cs-type-on), when it
 * mounts; reduced motion shows it whole.
 */
export function FrameLine({
  label,
  className = "",
  typeOn = false,
  style,
}: {
  label: string;
  className?: string;
  typeOn?: boolean;
  style?: CSSProperties;
}) {
  const framed = frameDate(label);
  return (
    <span
      className={`cs-frame ${typeOn ? "cs-type-on" : ""} ${className}`.trim()}
      data-frame={framed}
      aria-hidden="true"
      style={
        typeOn
          ? ({ "--glyphs": framed.length + 8, ...style } as CSSProperties)
          : style
      }
    />
  );
}

/**
 * A trace row, "VIEW[09]::CATALOG  SOURCE::DATA/RAW/ATLAS.JSON": pseudo
 * content like the frame line, from real values only.
 */
export function TraceRow({
  parts,
  className = "",
}: {
  parts: [string, string][];
  className?: string;
}) {
  const trace = parts.map(([key, value]) => `${key}::${value}`).join("  ");
  return (
    <span
      className={`cs-trace ${className}`.trim()}
      data-trace={trace}
      aria-hidden="true"
    />
  );
}
