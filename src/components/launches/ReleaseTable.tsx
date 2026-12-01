import { memo, useRef } from "react";
import type { RefObject } from "react";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { providerColor } from "../../lib/modelScores";
import { keyedChildren, useFlip, type FlipOptions } from "../../lib/flip";
import type { ReleaseRow, Unit } from "../../lib/releases";
import { ApiStatus } from "./ApiStatus";
import { useScrollFocus } from "./hooks";
import {
  originalCitationStatus,
  rowWord,
  typeWords,
  type TableRow,
  type Toggles,
} from "./ledgerModel";

export type SortKey = "default" | "provider" | "model" | "date";
export interface Sort {
  key: SortKey;
  dir: "asc" | "desc";
}
export const DEFAULT_SORT: Sort = { key: "default", dir: "desc" };

const UNIT_WORDS: Record<Unit, string> = {
  model: "Model",
  preview: "Preview",
  snapshot: "Snapshot",
  variant: "Variant",
};

/**
 * Rows in the reader's order. The default is the ledger's (confirmed newest
 * first, then unverified, sources disagree, no release date, no date);
 * sorting by date keeps rows without a release date last either way.
 */
export function sortRows<R extends ReleaseRow>(
  rows: readonly R[],
  sort: Sort,
): R[] {
  if (sort.key === "default") return [...rows];
  const dir = sort.dir === "asc" ? 1 : -1;
  const by = (row: R) =>
    sort.key === "provider"
      ? row.provider
      : sort.key === "model"
        ? row.name
        : (row.date ?? "");
  return [...rows].sort((a, b) => {
    if (sort.key === "date" && !!a.date !== !!b.date) return a.date ? -1 : 1;
    return dir * by(a).localeCompare(by(b)) || a.name.localeCompare(b.name);
  });
}

/** Rows that glide when a toggle, filter or sort changes; at most 40 move, the rest swap. */
const TABLE_FLIP: FlipOptions = {
  items: keyedChildren("data-flip"),
  measure: "rect",
  axis: "y",
  maxItems: 600,
  maxMoving: 40,
};
/** What the FLIP measures until the table has arrived: nothing. */
const NO_ROWS: RefObject<HTMLTableSectionElement | null> = { current: null };

/**
 * Chapter 05: every entry of the current units in one table, the timeline's
 * equivalent (R-15). All rows of the current filter are in the DOM; they
 * arrive in chunks after the view's first paint (C-12.5), each filled in
 * (`enrich`) as it is first rendered.
 */
export const ReleaseTable = memo(function ReleaseTable({
  rows,
  enrich,
  total,
  limit,
  toggles,
  provider,
  query,
  sort,
  selected,
  today,
  asOf,
  flipKey,
  flipArmed,
  onProvider,
  onQuery,
  onSort,
}: {
  rows: ReleaseRow[];
  /** A row with everything its cells print (cached: the same object for the same row). */
  enrich: (row: ReleaseRow) => TableRow;
  /** Rows of the current units before the provider filter and search. */
  total: number;
  limit: number;
  toggles: Toggles;
  provider: string | null;
  query: string;
  sort: Sort;
  selected: string | null;
  today: string;
  asOf: string | null;
  flipKey: string;
  /**
   * The rows glide only once the arrival is over: the FLIP measures every
   * row when it starts, and a measurement in the commit that mounts the
   * table would force a layout of the half-built page (C-12.3).
   */
  flipArmed: boolean;
  onProvider: (provider: string | null) => void;
  onQuery: (query: string) => void;
  onSort: (sort: Sort) => void;
}) {
  const body = useRef<HTMLTableSectionElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useFlip(flipArmed ? body : NO_ROWS, flipArmed ? flipKey : "", TABLE_FLIP);
  useScrollFocus(frame);
  const word = rowWord(toggles, total);
  const filters = [
    provider ? `${provider} only` : null,
    query.trim() ? `matching “${query.trim()}”` : null,
  ].filter(Boolean);
  const caption = filters.length
    ? `${rows.length} of ${total} ${word} · ${filters.join(" · ")}`
    : `${total} ${word}`;
  const head = (key: Exclude<SortKey, "default">, label: string) => {
    const on = sort.key === key;
    return (
      <th
        scope="col"
        aria-sort={
          on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined
        }
      >
        <button
          type="button"
          className="rl-sort"
          onClick={() =>
            // A new column starts newest (dates) or A to Z; a second press turns it.
            onSort({
              key,
              dir: on
                ? sort.dir === "asc"
                  ? "desc"
                  : "asc"
                : key === "date"
                  ? "desc"
                  : "asc",
            })
          }
        >
          {label}
          <span aria-hidden="true">
            {on ? (sort.dir === "asc" ? " ▲" : " ▼") : " ◇"}
          </span>
        </button>
      </th>
    );
  };
  return (
    <>
      <div className="rl-table-tools">
        <label className="rl-pick rl-search">
          <span className="cs-label">Search</span>
          <input
            type="search"
            className="cs-input"
            value={query}
            placeholder="Model name or API id"
            onChange={(event) => onQuery(event.target.value)}
          />
        </label>
        {provider && (
          <p className="rl-filter">
            Showing {provider} only.{" "}
            <button
              type="button"
              className="cs-button"
              onClick={() => onProvider(null)}
            >
              Show all providers
            </button>
          </p>
        )}
        {sort.key !== "default" && (
          <button
            type="button"
            className="cs-button"
            onClick={() => onSort({ key: "default", dir: "desc" })}
          >
            Ledger order
          </button>
        )}
      </div>
      <div
        className="table-scroll rl-table-scroll"
        ref={frame}
        aria-label="Every entry, scrolls sideways"
      >
        <table id="rl-every" className="cs-table rl-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              {head("provider", "Provider")}
              {head("model", "Model")}
              <th scope="col">Unit</th>
              {head("date", "Release date")}
              <th scope="col">Date kind</th>
              <th scope="col">Check</th>
              <th scope="col">API status (sourced history)</th>
              <th scope="col">Sources</th>
              <th scope="col">Model card</th>
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.slice(0, limit).map((row) => (
              <Row
                key={row.id}
                row={enrich(row)}
                selected={row.id === selected}
                today={today}
                asOf={asOf}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
});

const Row = memo(function Row({
  row,
  selected,
  today,
  asOf,
}: {
  row: TableRow;
  selected: boolean;
  today: string;
  asOf: string | null;
}) {
  return (
    <tr
      data-release={row.id}
      data-flip={row.id}
      data-check={row.check}
      tabIndex={-1}
      className={selected ? "selected-row" : undefined}
    >
      <td>
        <span className="rl-prov">
          <i
            className="rl-ink"
            data-series={row.provider}
            aria-hidden="true"
            style={{ backgroundColor: providerColor(row.provider) }}
          />
          {row.provider}
        </span>
      </td>
      <td className="cs-model-name">{row.name}</td>
      <td>{UNIT_WORDS[row.unit]}</td>
      <td>
        {row.dateText ?? (
          <span className="cs-missing rl-none">
            <span aria-hidden="true">—</span>
            <span className="cs-sr">No release date</span>
          </span>
        )}
      </td>
      <td>
        {row.kindText ?? (
          <span className="cs-missing rl-none">
            <span aria-hidden="true">—</span>
            <span className="cs-sr">No date kind</span>
          </span>
        )}
      </td>
      <td>{row.checkText}</td>
      <td>
        <ApiStatus join={row.api} today={today} asOf={asOf} />
      </td>
      <td>
        {row.links.length ? (
          <ul className="rl-sources">
            {row.links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noreferrer">
                  {link.host}
                </a>{" "}
                <span className="rl-src-type">
                  {typeWords(link.type)}
                  {row.citation?.originalUrl === link.url &&
                    ` · ${originalCitationStatus(row.citation)}`}
                </span>
              </li>
            ))}
            {row.citation?.links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noreferrer">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <span className="cs-missing rl-none">
            <span aria-hidden="true">—</span>
            <span className="cs-sr">No source link</span>
          </span>
        )}
      </td>
      <td>
        {row.modelCard ? (
          <ModelCardLink modelId={row.modelCard}>{row.name}</ModelCardLink>
        ) : (
          <span className="cs-missing rl-none">
            <span aria-hidden="true">—</span>
            <span className="cs-sr">No model card</span>
          </span>
        )}
      </td>
    </tr>
  );
});
