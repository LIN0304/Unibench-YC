/*
 * The publication strata where the page is too narrow for eighteen columns
 * side by side: each report is a small hive, one cell for each score cell
 * acquired, and a button that opens it. Nothing scrolls sideways. A hive's
 * size counts cells; it never measures a model.
 */
import { memo } from "react";
import { spiral } from "../../lib/spiral";

export interface HiveReport {
  index: number;
  id: string;
  name: string;
  date: string;
  /** What each cell holds, in the report's order. */
  kinds: string[];
  /** The whole row in one sentence. */
  label: string;
}
const CELL = 10;
const corners = Array.from({ length: 6 }, (_, k) => {
  const a = (Math.PI / 3) * k;
  return [Math.cos(a), Math.sin(a)] as const;
});
const outline = (x: number, y: number, r: number) =>
  `M${corners.map(([a, b]) => `${(x + a * r).toFixed(1)} ${(y + b * r).toFixed(1)}`).join("L")}Z`;

/** One path for each kind of cell, numbers from the middle out. */
function drawingOf(kinds: readonly string[]) {
  const places = spiral(kinds.length);
  const paths = new Map<string, string>();
  [...kinds]
    .sort((a, b) => Number(b === "numeric") - Number(a === "numeric"))
    .forEach((kind, i) => {
      const [x, y] = places[i];
      const cell = outline(
        x * CELL,
        y * CELL,
        kind === "numeric" ? CELL * 0.86 : CELL * 0.72,
      );
      paths.set(kind, (paths.get(kind) ?? "") + cell);
    });
  const reach = Math.max(CELL, ...places.flat().map((n) => Math.abs(n) * CELL));
  return { paths: [...paths], reach: reach + CELL };
}

export const ReportHives = memo(function ReportHives({
  reports,
  through,
  selectedId,
  onPick,
}: {
  reports: readonly HiveReport[];
  /** How many of them the replay has reached. */
  through: number;
  selectedId: string;
  onPick: (index: number) => void;
}) {
  const drawings = reports.map(({ kinds }) => drawingOf(kinds));
  const reach = Math.max(...drawings.map((d) => d.reach));
  return (
    <ul
      className="strata-hives"
      aria-label="Source reports in publication order"
    >
      {reports.map((report, i) => (
        <li key={report.id}>
          <button
            type="button"
            aria-label={report.label}
            aria-pressed={report.id === selectedId}
            data-source-id={report.id}
            data-cells={report.kinds.length}
            data-revealed={i < through || undefined}
            onClick={() => onPick(report.index)}
          >
            <svg
              viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`}
              aria-hidden="true"
            >
              {drawings[i].paths.map(([kind, d]) => (
                <path key={kind} d={d} data-state={kind} />
              ))}
            </svg>
            <span>{report.name}</span>
            <small>{report.date}</small>
            <strong>{report.kinds.length}</strong>
          </button>
        </li>
      ))}
    </ul>
  );
});
