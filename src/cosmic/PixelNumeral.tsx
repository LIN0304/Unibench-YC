import type { CSSProperties } from "react";
import { bayerAt } from "./pixelGrammar";
import { numeralCells } from "./pixelGrammar";

/** Widest number drawn in pixel digits; anything longer prints as text. */
const MAX_DIGITS = 5;

/**
 * <PixelNumeral> (docs/COSMIC.md §2.6.15): a count written in the 5 x 7
 * HD44780 digits on 4px-multiple cells, two digits plus a blank column per
 * 11 x 7 grid. Lit cells are dim ember with a lit top-left bevel, the
 * middle row is the hot scan row, and a padded leading zero is ghosted. It
 * assembles once on arrival, cell by cell in Bayer order, and is settled
 * under reduced motion. The grid is aria-hidden; a visually hidden twin
 * carries the exact value. Counts only (T-4): a value that is not a whole
 * number of 0 or more, or wider than five digits, prints as text.
 */
export function PixelNumeral({
  value,
  minDigits = 2,
  className = "",
}: {
  value: number;
  minDigits?: number;
  className?: string;
}) {
  const cells =
    String(value).length <= MAX_DIGITS ? numeralCells(value, minDigits) : null;
  const label = Number.isFinite(value) ? value.toLocaleString("en") : "—";
  if (!cells)
    return (
      <span className={`cs-pixel-numeral-text ${className}`.trim()}>
        {label}
      </span>
    );
  const text = String(value).padStart(minDigits, "0");
  const padded = text.length - String(value).length;
  const cols = cells[0].length;
  return (
    <span className={`cs-pixel-numeral-wrap ${className}`.trim()}>
      <span
        className="cs-pixel-numeral"
        aria-hidden="true"
        style={{ "--cols": cols } as CSSProperties}
      >
        {cells.flatMap((row, y) =>
          row.map((lit, x) => {
            const ghost = Math.floor(x / 6) < padded;
            return (
              <i
                key={`${x}:${y}`}
                data-off={lit ? undefined : ""}
                data-ghost={lit && ghost ? "" : undefined}
                data-scan={lit && !ghost && y === 3 ? "" : undefined}
                style={
                  lit
                    ? ({
                        "--d": `${Math.round(bayerAt(x, y) * 16) * 24}ms`,
                      } as CSSProperties)
                    : undefined
                }
              />
            );
          }),
        )}
      </span>
      <span className="cs-sr">{label}</span>
    </span>
  );
}
