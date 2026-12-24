import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import type {
  CardSource,
  DomainRef,
  ModelCard,
} from "../../lib/modelCard.types";
import { formatDay } from "../../lib/modelCardLayout";
import { EvidenceMark } from "../evidence/EvidenceMark";
import "./mc-diagrams.css";

type Cell = ModelCard["coverageMatrix"]["rows"][number]["cells"][string];
type MarkState =
  | "numeric"
  | "not-reported"
  | "unlabeled-chart-point"
  | "not-applicable"
  | "absent";

/** A cell draws at most this many marks; the rest are counted beside them. */
const MARK_BUDGET = 12;

/**
 * Whether the card shows its coverage map (docs/MODEL_CARDS.md, "Density").
 * A card with fewer than two reports is its own single row, so compact and
 * specimen cards skip it; cards without cells have nothing to map.
 */
export function showsCoverage(card: ModelCard) {
  const rows = card.coverageMatrix.rows.length;
  if (!rows) return false;
  if (card.density === "instrument") return true;
  if (card.density === "compact" || card.density === "specimen")
    return rows >= 2;
  return false;
}

/**
 * The marks one cell draws, missing kinds first so they sit on the row's
 * rule and interrupt it, then the numbers. Every kind present keeps at
 * least one mark: a busy cell never hides that something is missing.
 * Numbers beyond the budget are counted as "+n" beside them.
 */
function cellMarks(cell: Cell) {
  const kinds: [MarkState, number][] = [
    ["absent", cell.absent ?? 0],
    ["not-reported", cell.notReported],
    ["unlabeled-chart-point", cell.unlabeled],
    ["not-applicable", cell.notApplicable],
    ["numeric", cell.numeric],
  ];
  const present = kinds.filter(([, n]) => n > 0);
  let budget = MARK_BUDGET - present.length;
  const shown = present.map(([state, n]) => {
    const extra = Math.min(n - 1, Math.max(0, budget));
    budget -= extra;
    return { state, drawn: 1 + extra, more: n - 1 - extra };
  });
  return shown;
}

/** "3 numeric, 1 not reported": the cell in words, every kind named. */
function cellWords(cell: Cell) {
  const words = [
    cell.numeric && `${cell.numeric} numeric`,
    cell.notReported && `${cell.notReported} not reported`,
    cell.unlabeled && `${cell.unlabeled} plotted without a number`,
    cell.notApplicable && `${cell.notApplicable} not applicable`,
    cell.absent && `${cell.absent} absent from its recorded table`,
  ].filter(Boolean);
  return words.length ? words.join(", ") : "No cells";
}

/** Absences count only for a report whose table grid is recorded. */
const recorded = (cell: Cell | undefined, source: CardSource) =>
  cell && {
    ...cell,
    absent: source.gridScope === "table" ? cell.absent : null,
  };

const cellTotal = (cell: Cell | undefined) =>
  cell
    ? cell.numeric +
      cell.notReported +
      cell.unlabeled +
      cell.notApplicable +
      (cell.absent ?? 0)
    : 0;

function Marks({ cell, ink }: { cell: Cell; ink: string }) {
  return (
    <span className="mc-cov-marks" aria-hidden="true">
      {cellMarks(cell).map(({ state, drawn, more }) => (
        <span key={state} className="mc-cov-kind" data-state={state}>
          {Array.from({ length: drawn }, (_, i) => (
            <EvidenceMark key={i} state={state} size={8} ink={ink} />
          ))}
          {more > 0 && <span className="mc-cov-more">+{more}</span>}
        </span>
      ))}
    </span>
  );
}

/** The row's note on absences: counted only where the grid is recorded. */
function gridNote(source: CardSource) {
  if (source.gridScope === "table" && source.absentPairs !== null)
    return `Grid recorded: ${source.absentPairs} absent from its table.`;
  return "Grid not recorded; absences are not inferred.";
}

/** "Report 1, <name>: 39 of 39 numeric. Show only this report". */
function ReportButton({
  source,
  active,
  onReportFilter,
}: {
  source: CardSource;
  active: boolean;
  onReportFilter: (n: number | null) => void;
}) {
  // One exact name; sr-only fragments would be joined with stray spaces.
  const name = `Report ${source.number}, ${source.source.name}: ${source.numeric} of ${source.cells} numeric. Show only this report`;
  return (
    <button
      type="button"
      className="mc-cov-report"
      aria-pressed={active}
      aria-label={name}
      onClick={() => onReportFilter(active ? null : source.number)}
    >
      <span className="mc-cov-n">[{source.number}]</span>
      <span className="mc-cov-name">{source.source.name}</span>
      <span className="mc-cov-count">
        {source.numeric} of {source.cells} numeric
      </span>
    </button>
  );
}

/**
 * Column heads stagger on as many rows as their labels need, so no label
 * touches another and no extension line crosses a label below it. Measured
 * from the rendered labels, since capability names differ in length.
 */
function useStagger(
  table: RefObject<HTMLTableElement | null>,
  columns: number,
) {
  const [rows, setRows] = useState(1);
  useLayoutEffect(() => {
    const root = table.current;
    if (!root || !columns) return;
    const fit = () => {
      const heads = [...root.querySelectorAll<HTMLElement>(".mc-cov-col")];
      const labels = heads.map(
        (head) => head.querySelector<HTMLElement>(".mc-cov-col-label")!,
      );
      if (!heads.length || !labels.every(Boolean)) return;
      // The table is a scroll-reveal target, scaled while it waits; label
      // widths are layout px, so column boxes are divided back to them.
      const scale =
        root.offsetWidth > 0
          ? root.getBoundingClientRect().width / root.offsetWidth || 1
          : 1;
      const cols = heads.map((head) => {
        const box = head.getBoundingClientRect();
        return {
          left: box.left / scale,
          right: box.right / scale,
          width: box.width / scale,
        };
      });
      const widths = labels.map((label) => label.scrollWidth);
      if (!widths.some((w) => w > 0)) return;
      // Where each label prints: centred on its column, except the last,
      // which ends at the table's edge rather than running past it.
      const spans = cols.map((col, i) => {
        const centre = col.left + col.width / 2;
        const w = widths[i];
        const last = i === cols.length - 1 && w > col.width;
        return {
          centre,
          left: last ? col.right - w : centre - w / 2,
          right: last ? col.right : centre + w / 2,
        };
      });
      const gap = 8;
      const clear = 4;
      for (let r = 1; r <= 5; r++) {
        let ok = true;
        for (let i = 0; i < spans.length && ok; i++)
          for (let j = 0; j < spans.length && ok; j++) {
            if (i === j) continue;
            const a = spans[i];
            const b = spans[j];
            if (i < j && i % r === j % r && b.left < a.right + gap) ok = false;
            // A higher label's extension line passes every lower row.
            if (
              i % r > j % r &&
              a.centre > b.left - clear &&
              a.centre < b.right + clear
            )
              ok = false;
          }
        if (ok) {
          setRows(r);
          return;
        }
      }
      setRows(5);
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(root);
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, [table, columns]);
  return rows;
}

/**
 * Where the evidence comes from: a real table of reports × capabilities.
 * Each cell draws its cells as evidence marks in the capability's colour
 * (colour names the capability, never a value), with the missing kinds on
 * the row rule so hollow marks interrupt it; the grid stays intact. The
 * column heads form a dimension line above the table rule, their
 * extension lines piercing it. Absences are drawn only for reports whose
 * table grid is recorded. Each row header filters the card to its report.
 * On phones the same facts are a list of reports with capability chips.
 */
export function McCoverage({
  card,
  reportFilter,
  onReportFilter,
}: {
  card: ModelCard;
  reportFilter: number | null;
  onReportFilter: (n: number | null) => void;
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  const { domains, rows } = card.coverageMatrix;
  const stagger = useStagger(tableRef, domains.length);
  if (!showsCoverage(card)) return null;

  const sourceOf = new Map(card.sources.map((s) => [s.number, s]));
  const dated = rows.filter((row) => sourceOf.get(row.sourceNumber)?.dated);
  const undated = rows.filter((row) => !sourceOf.get(row.sourceNumber)?.dated);
  const hasAbsent = rows.some((row) =>
    Object.values(row.cells).some((cell) => (cell.absent ?? 0) > 0),
  );
  const recordedGrids = rows.filter(
    (row) => sourceOf.get(row.sourceNumber)?.gridScope === "table",
  ).length;

  const rowFor = (row: (typeof rows)[number]) => {
    const source = sourceOf.get(row.sourceNumber)!;
    const active = reportFilter === source.number;
    return (
      <tr
        key={row.sourceNumber}
        className="mc-cov-row"
        data-active={active || undefined}
        data-grid={source.gridScope}
      >
        <th scope="row" className="mc-cov-rowhead">
          <ReportButton
            source={source}
            active={active}
            onReportFilter={onReportFilter}
          />
          <span className="mc-cov-meta">
            {source.source.publishedAt
              ? formatDay(source.source.publishedAt)
              : "Undated"}
            {" · "}
            {gridNote(source)}
          </span>
        </th>
        {domains.map((domain) => {
          const cell = recorded(row.cells[domain.id], source);
          const total = cellTotal(cell);
          return (
            <td
              key={domain.id}
              className="mc-cov-cell"
              data-empty={total === 0 || undefined}
              style={{ "--mc-domain": domain.color } as CSSProperties}
            >
              {cell && total > 0 && <Marks cell={cell} ink={domain.color} />}
              <span className="sr-only">
                {domain.label}: {cell ? cellWords(cell) : "No cells"}
              </span>
            </td>
          );
        })}
      </tr>
    );
  };

  const chips = (
    row: (typeof rows)[number],
    source: CardSource,
    domainList: DomainRef[],
  ) =>
    domainList
      .filter((domain) => cellTotal(recorded(row.cells[domain.id], source)) > 0)
      .map((domain) => {
        const cell = recorded(row.cells[domain.id], source)!;
        return (
          <li
            key={domain.id}
            className="mc-cov-chip"
            style={{ "--mc-domain": domain.color } as CSSProperties}
          >
            <span className="mc-cov-chip-name">{domain.shortLabel}</span>{" "}
            <span className="mc-cov-chip-count">{cellWords(cell)}</span>
          </li>
        );
      });

  const listItem = (row: (typeof rows)[number]) => {
    const source = sourceOf.get(row.sourceNumber)!;
    const active = reportFilter === source.number;
    return (
      <li
        key={row.sourceNumber}
        className="mc-cov-item"
        data-active={active || undefined}
      >
        <ReportButton
          source={source}
          active={active}
          onReportFilter={onReportFilter}
        />
        <p className="mc-cov-meta">
          {source.source.publishedAt
            ? formatDay(source.source.publishedAt)
            : "Undated"}
          {" · "}
          {gridNote(source)}
        </p>
        <ul className="mc-cov-chips">{chips(row, source, domains)}</ul>
      </li>
    );
  };

  return (
    <section
      className="mc-section mc-coverage-section"
      aria-labelledby="mc-h-coverage"
    >
      <h2 className="mc-section-head" id="mc-h-coverage">
        Where the evidence comes from
      </h2>
      <figure className="mc-coverage-figure">
        <div className="mc-coverage-frame">
          <table
            ref={tableRef}
            className="mc-coverage"
            style={{ "--mc-cov-stagger": stagger } as CSSProperties}
          >
            <caption className="sr-only">
              {card.identity.name}: cells by report and capability. Select a
              report to show only its results on this card.
            </caption>
            <colgroup>
              <col className="mc-cov-col-report" />
              {domains.map((domain) => (
                <col key={domain.id} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="mc-cov-corner">
                  <span className="mc-cov-corner-label">Report</span>
                </th>
                {domains.map((domain, i) => (
                  <th
                    key={domain.id}
                    scope="col"
                    className="mc-cov-col"
                    data-edge={
                      i === 0
                        ? "start"
                        : i === domains.length - 1
                          ? "end"
                          : undefined
                    }
                    style={
                      {
                        "--mc-domain": domain.color,
                        "--mc-cov-row": i % stagger,
                      } as CSSProperties
                    }
                  >
                    <span className="mc-cov-col-label">
                      <span aria-hidden="true">{domain.shortLabel}</span>
                      <span className="sr-only">{domain.label}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{dated.map(rowFor)}</tbody>
            {undated.length > 0 && (
              <tbody className="mc-cov-undated">
                <tr className="mc-cov-sep">
                  <th scope="colgroup" colSpan={domains.length + 1}>
                    Undated
                  </th>
                </tr>
                {undated.map(rowFor)}
              </tbody>
            )}
          </table>
        </div>
        <ol className="mc-cov-list" aria-label="Reports and their capabilities">
          {dated.map(listItem)}
          {undated.length > 0 && (
            <li className="mc-cov-list-sep" aria-hidden="true">
              Undated
            </li>
          )}
          {undated.map(listItem)}
        </ol>
        <figcaption className="mc-cov-caption">
          <span className="mc-cov-legend">
            <span>
              <EvidenceMark state="numeric" size={8} /> numeric
            </span>
            <span>
              <EvidenceMark state="not-reported" size={8} /> not reported
            </span>
            <span>
              <EvidenceMark state="unlabeled-chart-point" size={8} /> plotted
              without a number
            </span>
            <span>
              <EvidenceMark state="not-applicable" size={8} /> not applicable
            </span>
            <span>
              <EvidenceMark state="absent" size={8} /> absent from a recorded
              table grid
            </span>
          </span>
          <span className="mc-cov-note">
            Colour = capability, never value. Each mark is one cell; a busy cell
            counts the rest as “+n”. Absences are drawn only where a report
            records its table grid
            {recordedGrids === 0
              ? "; no report here does."
              : hasAbsent
                ? "."
                : `; nothing is absent from ${recordedGrids === 1 ? "the recorded grid" : "the recorded grids"} here.`}
          </span>
        </figcaption>
      </figure>
    </section>
  );
}
