import { AvailabilityTag } from "../availability/AvailabilityTag";
import type { ApiJoin } from "./ledgerModel";

/**
 * One entry's API status cell (SPEC §3.3 chapter 05). Its words come from
 * src/lib/availability.ts, which reads sourced history, not a docs check.
 *  - one row, or several that say the same: one tag, never `dense` (dense
 *    prints nothing for a plain available row, which would read as missing);
 *  - rows that disagree: one tag per API id, the id in `code`;
 *  - no row: "No availability entry", this view's own words, with the "?"
 *    glyph. It is never "Available", and the cell is never empty.
 */
export function ApiStatus({
  join,
  today,
  asOf = null,
}: {
  join: ApiJoin;
  today: string;
  asOf?: string | null;
}) {
  if (join.kind === "none")
    return (
      <span className="cs-availability rl-no-entry" data-state="unknown">
        <span className="cs-availability__glyph" aria-hidden="true">
          ?
        </span>
        <span className="cs-availability__words">No availability entry</span>
      </span>
    );
  if (join.agree)
    return <AvailabilityTag row={join.rows[0]} today={today} asOf={asOf} />;
  return (
    <ul className="rl-api-split">
      {join.rows.map((row) => (
        <li key={row.key}>
          <code>{row.apiIds[0] ?? row.key}</code>{" "}
          <AvailabilityTag row={row} today={today} asOf={asOf} />
        </li>
      ))}
    </ul>
  );
}
