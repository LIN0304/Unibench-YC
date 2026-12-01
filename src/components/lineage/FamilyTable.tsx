import { memo, startTransition, useEffect, useMemo, useState } from "react";
import { FrameLine } from "../../cosmic";
import type {
  FamilySummary,
  FamilyView,
  LineageGraph,
  SummaryRow,
} from "../../lib/benchmarkGraph";
import { KIND_WORDS, frames, namedWords, tableCaption } from "./words";

/*
 * Chapter 05, every family (rebuilt SPEC §3.2 item 5): the table #lg-every,
 * one row per family, the Universe's table equivalent at 700 px and wider.
 * Its words come from families.json alone, so its first rows are in the
 * view's first paint; the score columns (cohorts, reports, first and last
 * named in a report) fill once the graph is derived, their cells reserved
 * until then and never drawn as 0. The rest of the rows arrive in chunks.
 * Below 700 px the outline list in chapter 01 is the list of every family,
 * and this table is not in the DOM (never both trees at one width).
 */

type SortKey =
  | "domain"
  | "family"
  | "kind"
  | "versions"
  | "release"
  | "records"
  | "cohorts"
  | "reports"
  | "first"
  | "last";
const COLUMNS: { key: SortKey | null; label: string; num?: boolean }[] = [
  { key: "domain", label: "Domain" },
  { key: "family", label: "Family" },
  { key: "kind", label: "Kind" },
  { key: "versions", label: "Versions" },
  { key: "release", label: "Release date" },
  { key: null, label: "Tracks" },
  { key: null, label: "Implementations" },
  { key: "records", label: "Records", num: true },
  { key: "cohorts", label: "Score cohorts", num: true },
  { key: "reports", label: "Reports", num: true },
  { key: "first", label: "First named in a report" },
  { key: "last", label: "Last named in a report" },
];

/**
 * One family's row. Memoised, so a sort only moves rows: none re-renders
 * unless its own family's words changed (the score columns fill once).
 */
const FamilyRowView = memo(function FamilyRowView({
  row,
  family,
  onOpenFamily,
}: {
  row: SummaryRow;
  family: FamilyView | undefined;
  onOpenFamily: (familyId: string) => void;
}) {
  const [first, last] = family
    ? namedWords(
        family.dates.firstReported,
        family.dates.lastReported,
        family.namedOnlyUndated,
      )
    : ["", ""];
  const named = (text: string) =>
    text === "Not named" ? <span className="cs-missing">{text}</span> : text;
  return (
    <tr data-family={row.id}>
      <td>{row.domainLabel}</td>
      <td>
        <button
          type="button"
          className="lg-family-link"
          onClick={() => onOpenFamily(row.id)}
        >
          {row.family}
        </button>
      </td>
      <td>{KIND_WORDS[row.kind]}</td>
      <td>{row.versions || <span className="lg-none">none</span>}</td>
      <td
        className={
          row.release.kind === "undated" ? "cs-missing lg-missing" : undefined
        }
      >
        {row.release.words}
      </td>
      <td>{row.tracks || <span className="lg-none">none</span>}</td>
      <td>{row.implementations || <span className="lg-none">none</span>}</td>
      <td data-num="">{row.records}</td>
      <td data-num="" aria-busy={!family || undefined}>
        {family ? family.counts.cohorts : ""}
      </td>
      <td data-num="" aria-busy={!family || undefined}>
        {family ? family.counts.reports : ""}
      </td>
      <td aria-busy={!family || undefined}>{named(first)}</td>
      <td aria-busy={!family || undefined}>{named(last)}</td>
    </tr>
  );
});

export const FamilyTable = memo(function FamilyTable({
  summary,
  graph,
  count,
  narrow,
  onOpenFamily,
  onSettled,
}: {
  summary: FamilySummary;
  graph: LineageGraph | null;
  /** Rows rendered so far (the rest arrive in chunks). */
  count: number;
  narrow: boolean | null;
  onOpenFamily: (familyId: string) => void;
  onSettled: () => void;
}) {
  const [sort, setSort] = useState<{
    key: SortKey;
    dir: "ascending" | "descending";
  } | null>(null);
  const view = useMemo(
    () => new Map((graph?.families ?? []).map((f) => [f.id, f])),
    [graph],
  );
  const domainRank = useMemo(
    () => new Map(summary.domains.map((d, i) => [d.id, i])),
    [summary],
  );
  const rows = useMemo(() => {
    if (!sort) return summary.rows;
    const value = (
      row: SummaryRow,
      family: FamilyView | undefined,
    ): number | string | null => {
      switch (sort.key) {
        case "domain":
          return domainRank.get(row.domain) ?? 99;
        case "family":
          return row.family.toLowerCase();
        case "kind":
          return row.kind;
        case "versions":
          return row.versionCount;
        case "release":
          return (
            row.release.date || row.release.earliest.split(" · ")[1] || null
          );
        case "records":
          return row.records;
        case "cohorts":
          return family?.counts.cohorts ?? null;
        case "reports":
          return family?.counts.reports ?? null;
        case "first":
          return family?.dates.firstReported ?? null;
        case "last":
          return family?.dates.lastReported ?? null;
      }
    };
    const sign = sort.dir === "ascending" ? 1 : -1;
    return [...summary.rows].sort((a, b) => {
      const va = value(a, view.get(a.id)),
        vb = value(b, view.get(b.id));
      // Missing values sort last either way: never read as a zero.
      if (va === null && vb === null) return a.family < b.family ? -1 : 1;
      if (va === null) return 1;
      if (vb === null) return -1;
      if (va < vb) return -sign;
      if (va > vb) return sign;
      return a.family < b.family ? -1 : 1;
    });
  }, [sort, summary, view, domainRank]);
  const complete = narrow === false && count >= summary.rows.length && !!graph;
  useEffect(() => {
    if (complete || narrow === true) onSettled();
  }, [complete, narrow, onSettled]);
  return (
    <section
      className="lg-chapter cs-dither"
      id="lg-ch-every"
      aria-labelledby="lg-every-title"
    >
      <header className="lg-chapter-head">
        <FrameLine
          className="lg-frame-long"
          label={frames.every(summary.families, summary.records)}
        />
        <FrameLine
          className="lg-frame-short"
          label={frames.everyShort(summary.families)}
        />
        <h2 id="lg-every-title" className="cs-display cs-h2" data-cs-heading="">
          Every family
        </h2>
        {narrow === true && (
          <p className="lg-deck">
            At this width every family is listed under its domain in chapter 01,
            with the same words; the table returns on a wider screen, and Export
            families (CSV) carries every column.
          </p>
        )}
      </header>
      {narrow === false && (
        <div
          className="table-scroll lg-table-frame lg-table-tall"
          role="region"
          aria-labelledby="lg-every-caption"
          tabIndex={0}
        >
          <table id="lg-every" className="cs-table">
            <caption id="lg-every-caption">
              {tableCaption(summary.families, summary.records)}
            </caption>
            <thead>
              <tr>
                {COLUMNS.map((column) => {
                  const active = column.key && sort?.key === column.key;
                  const waits =
                    !graph &&
                    (column.key === "cohorts" ||
                      column.key === "reports" ||
                      column.key === "first" ||
                      column.key === "last");
                  return (
                    <th
                      key={column.label}
                      scope="col"
                      aria-sort={
                        active ? sort!.dir : column.key ? "none" : undefined
                      }
                    >
                      {column.key ? (
                        <button
                          type="button"
                          className="lg-sort"
                          aria-disabled={waits || undefined}
                          onClick={() => {
                            if (waits) return;
                            // 363 rows move: the render yields, the click does not wait on it.
                            startTransition(() =>
                              setSort((current) =>
                                current?.key === column.key
                                  ? {
                                      key: column.key!,
                                      dir:
                                        current.dir === "ascending"
                                          ? "descending"
                                          : "ascending",
                                    }
                                  : { key: column.key!, dir: "ascending" },
                              ),
                            );
                          }}
                        >
                          {column.label}
                          <span aria-hidden="true">
                            {active
                              ? sort!.dir === "ascending"
                                ? " ▲"
                                : " ▼"
                              : ""}
                          </span>
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, count).map((row) => (
                <FamilyRowView
                  key={row.id}
                  row={row}
                  family={view.get(row.id)}
                  onOpenFamily={onOpenFamily}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
});
