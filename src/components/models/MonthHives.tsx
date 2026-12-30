/*
 * The months as small hives, one cell for each model that came out. Press a
 * month to see that month alone, press a second one for everything between
 * the two; pressing the only one again goes back to the recent models.
 * Nothing is dragged.
 */
import { useMemo, useState } from "react";
import { EARLIEST, RECENT, releaseWords } from "../../lib/modelRange";
import type { ModelRange } from "../../lib/modelRange";
import { dateString } from "../../lib/modelScores";
import { spiral } from "../../lib/spiral";

export interface Release {
  id: string;
  day: number;
  scored: boolean;
}
interface Month {
  /** "2026-08" */
  id: string;
  from: number;
  to: number;
  releases: Release[];
}
const DAY = 86_400_000;
/** From the middle of a cell to its corner, and the air around it. */
const CELL = 4.4;
const AIR = 0.72;

const monthsOf = (releases: readonly Release[], last: number): Month[] => {
  const months: Month[] = [];
  const cursor = new Date(EARLIEST * DAY);
  while (cursor.getTime() / DAY <= last) {
    const from = cursor.getTime() / DAY;
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    const to = Math.min(last, cursor.getTime() / DAY - 1);
    months.push({
      ...{ id: dateString(from).slice(0, 7), from, to },
      releases: releases.filter((r) => r.day >= from && r.day <= to),
    });
  }
  return months;
};
const corners = Array.from({ length: 6 }, (_, k) => {
  const a = (Math.PI / 3) * k;
  return [Math.cos(a) * (CELL - AIR), Math.sin(a) * (CELL - AIR)];
});
const cellAt = (x: number, y: number) =>
  corners
    .map(([a, b]) => `${(x + a).toFixed(1)},${(y + b).toFixed(1)}`)
    .join(" ");

export function MonthHives({
  releases,
  range,
  last,
  onChange,
}: {
  releases: readonly Release[];
  range: ModelRange;
  last: number;
  onChange: (range: ModelRange) => void;
}) {
  const months = useMemo(() => monthsOf(releases, last), [releases, last]);
  /** The month pressed last, waiting for a second one. */
  const [first, setFirst] = useState<string | null>(null);
  const most = Math.max(1, ...months.map((m) => m.releases.length));
  const places = useMemo(() => spiral(most), [most]);
  const half = Math.ceil(
    Math.max(...places.flat().map((n) => Math.abs(n))) * CELL + CELL,
  );
  const alone = (month: Month) =>
    range.from === month.from && range.to === month.to;
  const waiting = months.find((m) => m.id === first && alone(m));

  const press = (month: Month) => {
    if (alone(month)) {
      setFirst(null);
      return onChange(RECENT);
    }
    if (waiting) {
      setFirst(null);
      return onChange({
        from: Math.min(waiting.from, month.from),
        to: Math.max(waiting.to, month.to),
      });
    }
    setFirst(month.id);
    onChange({ from: month.from, to: month.to });
  };

  return (
    <div className="mr-months" role="group" aria-label="Release months">
      {months.map((month, i) => {
        const lit = month.to >= range.from && month.from <= range.to;
        const words = releaseWords(month.id);
        const scored = month.releases.filter((r) => r.scored).length;
        const isFirstOfYear = i === 0 || month.id.endsWith("-01");
        return (
          <button
            key={month.id}
            type="button"
            aria-pressed={lit}
            aria-label={`${words}: ${month.releases.length} released, ${scored} with scores here`}
            onClick={() => press(month)}
          >
            <svg
              viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}
              aria-hidden="true"
            >
              {month.releases.map((r, at) => (
                <polygon
                  key={r.id}
                  points={cellAt(places[at][0] * CELL, places[at][1] * CELL)}
                  data-scored={r.scored || undefined}
                  data-in={
                    (r.day >= range.from && r.day <= range.to) || undefined
                  }
                />
              ))}
            </svg>
            <span>
              {words.slice(0, 3)}
              {isFirstOfYear && <small>{month.id.slice(0, 4)}</small>}
            </span>
            <strong>{month.releases.length}</strong>
          </button>
        );
      })}
      <p aria-live="polite">
        {waiting
          ? `Only ${releaseWords(waiting.id)}. Press another month for everything between.`
          : "Press a month to see it alone."}
      </p>
    </div>
  );
}
