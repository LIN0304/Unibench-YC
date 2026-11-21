import { memo } from "react";
import type { CSSProperties } from "react";
import { providerColor } from "../../lib/modelScores";
import type { CadenceRow } from "./ledgerModel";

/** Columns of the strip: each a few days wide, so dots never overlap at 320px. */
const BINS = 48;
/** One dot and its gap, in px: a column of n dots is n x 5px tall. */
const PITCH = 5;
const TICKS = [1, 7, 30, 90, 180, 365, 730];

/**
 * Chapter 04: per provider, the days between consecutive confirmed,
 * day-precision placements (releases.ts `cadence()`), one dot per gap.
 * Releases on the same day are counted in their own column; the rest sit
 * on a square-root scale of days, so short gaps get room, and stack where
 * they are close (every dot is drawn). A gap whose span crosses one of the
 * provider's survey gaps is hollow: a release may be missing inside it. No
 * average is drawn, and the note says so (SPEC §3.3, 5). Each provider's
 * gaps are listed in words with its strip.
 */
export const Cadence = memo(function Cadence({ rows }: { rows: CadenceRow[] }) {
  const max = Math.max(
    2,
    ...rows.flatMap((row) => row.marks.map((m) => m.days)),
  );
  const x = (days: number) => Math.sqrt(days / max);
  const total = rows.reduce((n, row) => n + row.marks.length, 0);
  return (
    <figure className="rl-figure">
      <figcaption className="cs-label">
        Days between consecutive confirmed releases, one dot per gap
      </figcaption>
      <div className="rl-cad-row rl-cad-head" aria-hidden="true">
        <span>Provider</span>
        <span>Same day</span>
        <span>Days apart</span>
        <span>Gaps</span>
      </div>
      <ol className="rl-cad">
        {rows.map((row) => {
          const bins = new Map<number, boolean[]>();
          let sameDay = 0;
          for (const mark of [...row.marks].sort(
            (a, b) => Number(a.spansGap) - Number(b.spansGap),
          )) {
            if (mark.days === 0) {
              sameDay += 1;
              continue;
            }
            const bin = Math.min(BINS - 1, Math.floor(x(mark.days) * BINS));
            bins.set(bin, [...(bins.get(bin) ?? []), mark.spansGap]);
          }
          const tallest = Math.max(
            0,
            ...[...bins.values()].map((d) => d.length),
          );
          const across = row.marks.filter((m) => m.spansGap).length;
          return (
            <li
              key={row.provider}
              className="rl-cad-row"
              style={{ "--ink": providerColor(row.provider) } as CSSProperties}
            >
              <span className="rl-cad-name">
                <i
                  className="rl-ink"
                  data-series={row.provider}
                  aria-hidden="true"
                />
                {row.provider}
              </span>
              <span className="rl-cad-same">
                {row.marks.length ? (
                  <>
                    <span className="cs-sr">Releases on the same day: </span>
                    {sameDay}
                  </>
                ) : (
                  <span className="cs-missing rl-none">
                    <span aria-hidden="true">—</span>
                    <span className="cs-sr">No gap to measure</span>
                  </span>
                )}
              </span>
              <span
                className="rl-cad-strip"
                aria-hidden="true"
                style={{ height: Math.max(16, tallest * PITCH + 4) }}
              >
                {[...bins.entries()].map(([bin, dots]) => (
                  <span
                    key={bin}
                    className="rl-cad-bin"
                    style={{ "--x": (bin + 0.5) / BINS } as CSSProperties}
                  >
                    {dots.map((hollow, level) => (
                      <i
                        key={level}
                        className={
                          hollow ? "rl-cad-dot is-hollow" : "rl-cad-dot"
                        }
                        data-series={row.provider}
                      />
                    ))}
                  </span>
                ))}
              </span>
              <span className="rl-cad-count">
                {row.note ??
                  `${row.marks.length} ${row.marks.length === 1 ? "gap" : "gaps"}${across ? `, ${across} across a survey gap` : ""}`}
              </span>
              {row.marks.length > 0 && (
                <ul className="cs-sr">
                  {row.marks.map((mark) => (
                    <li key={`${mark.from.id}-${mark.to.id}`}>{mark.words}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <div className="rl-cad-row" aria-hidden="true">
        <span />
        <span />
        <span className="rl-cad-axis">
          {TICKS.filter((t) => t <= max).map((t) => (
            <span
              key={t}
              className={x(t) > 0.9 ? "is-end" : undefined}
              style={{ "--x": x(t) } as CSSProperties}
            >
              {t}
            </span>
          ))}
        </span>
        <span />
      </div>
      <p className="rl-note">
        {total} gaps in all. A dot is one gap; releases on the same day are
        counted, not drawn. The axis is a square-root scale of days, so short
        gaps get room. Hollow dots span a survey gap. No average is drawn.
      </p>
    </figure>
  );
});
