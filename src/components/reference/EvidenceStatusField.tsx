import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Benchmark } from "../../lib/catalog";
import { benchmarks } from "../../lib/catalog";
import {
  countWords,
  evidenceStatusPartition,
  statusFieldLayout,
} from "../../lib/referenceData";
import { CountValue } from "../CountValue";
import "./reference.css";

/** Before the frame is measured: a desktop frame, laid out side by side. */
const FIRST_WIDTH = 1110;

/**
 * The evidence-status field: one 8px cell per catalog record, in four
 * groups by evidence status, so the reader sees the whole catalog and how
 * much of it rests on each kind of reference. Filled cells had a public
 * reference established; report-only records are hatched (never hollow:
 * hollow means a report left a value missing). The count of all records is
 * a numeral whose baseline sits under the frame's top rule (A8), and the
 * frame's baseline is the cover's bottom border (B5): the cells stand on
 * it. Cells are aria-hidden; the heads and the table say the same in words.
 */
export function EvidenceStatusField({
  items = benchmarks,
  titleId = "ev-status-title",
}: {
  items?: readonly Benchmark[];
  titleId?: string;
}) {
  const groups = evidenceStatusPartition(items);
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FIRST_WIDTH);

  // The layout follows the frame's own width, measured before paint, so the
  // groups never reflow on screen.
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => {
      const next = Math.floor(node.clientWidth);
      if (next > 0) setWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, []);

  const layout = statusFieldLayout(
    groups.map((group) => group.count),
    width,
  );

  return (
    <figure
      className="ev-status-field"
      data-layout={layout.mode}
      aria-labelledby={titleId}
    >
      <figcaption className="ev-status-kicker" id={titleId}>
        <CountValue
          as="span"
          className="ev-status-total"
          value={total}
          from={10}
        />
        <span className="ev-status-words">
          catalog records by evidence status · a record is counted once
        </span>
      </figcaption>
      <div className="ev-status-frame" ref={frame}>
        {groups.map((group, index) => {
          const shape = layout.groups[index];
          return (
            <div
              className="ev-status-group"
              key={group.status}
              data-status={group.status}
              data-count={group.count}
              data-report-only={group.reportOnly || undefined}
              style={
                {
                  "--cols": shape.columns,
                  "--rows": shape.rows,
                } as CSSProperties
              }
            >
              <p className="ev-status-head">
                <span className="ev-status-label">{group.label}</span>
                {group.count >= 10 ? (
                  <CountValue
                    as="span"
                    className="ev-status-count"
                    value={group.count}
                    from={10}
                  />
                ) : (
                  <span className="ev-status-count" data-words="">
                    {countWords(group.count)}
                  </span>
                )}
              </p>
              <div className="ev-status-cells" aria-hidden="true">
                {Array.from({ length: group.count }, (_, cell) => (
                  <i
                    key={cell}
                    // The short row sits on top: the first full row starts
                    // on a new line after it.
                    style={
                      shape.lead && cell === shape.lead
                        ? { gridColumnStart: 1 }
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </figure>
  );
}

/**
 * What the field says, as a table and a legend: printed below the cover,
 * under the baseline the cells stand on.
 */
export function EvidenceStatusNotes({
  items = benchmarks,
}: {
  items?: readonly Benchmark[];
}) {
  const groups = evidenceStatusPartition(items);
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  return (
    <div className="ev-status-notes">
      <p className="ev-status-legend">
        <span>
          <i className="ev-status-swatch" aria-hidden="true" /> One cell per
          catalog record; filled where a public reference was established
        </span>
        <span>
          <i
            className="ev-status-swatch"
            data-report-only=""
            aria-hidden="true"
          />{" "}
          Hatched: report only, named by a report with no public reference
          established
        </span>
      </p>
      <details className="ref-disclosure ev-status-table">
        <summary>Show as table</summary>
        <div className="ref-disclosure-body">
          <table>
            <caption className="sr-only">
              Catalog records by evidence status
            </caption>
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">Records</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.status}>
                  <th scope="row">{group.label}</th>
                  <td>{group.count.toLocaleString("en")}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">All catalog records</th>
                <td>{total.toLocaleString("en")}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </details>
    </div>
  );
}
