import { memo, useEffect, useMemo } from "react";
import type { CSSProperties } from "react";
import { FrameLine } from "../../cosmic";
import { reportFirsts, type LineageGraph } from "../../lib/benchmarkGraph";
import {
  dayWords,
  frames,
  monthRecordsWords,
  reportNote,
  reportTally,
} from "./words";

/*
 * Chapter 04, first named in a report (rebuilt SPEC §3.2 item 4): when an
 * imported report first names each catalog record, by month, as a single
 * series of counts (ember LCD inside [data-single-series]); the last month
 * is drawn dashed and labelled "through" the last dated report. Beside it,
 * the records named only where no date is recorded and those never named,
 * so the three parts add up to every record. A count, not a ranking, and
 * not a release date.
 */

export const ReportFirsts = memo(function ReportFirsts({
  graph,
  onSettled,
}: {
  graph: LineageGraph | null;
  onSettled: () => void;
}) {
  const firsts = useMemo(() => (graph ? reportFirsts(graph) : null), [graph]);
  useEffect(() => {
    if (firsts) onSettled();
  }, [firsts, onSettled]);
  const tallest = Math.max(1, ...(firsts?.months.map((m) => m.records) ?? [1]));
  const last = firsts?.last ?? null;
  // The last month is partial unless the last report fell on its last day.
  const through = (month: string) => {
    if (!last || last.slice(0, 7) !== month) return null;
    const [y, m, d] = last.split("-").map(Number);
    const end = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d < end ? dayWords(last).replace(/ \d{4}$/, "") : null;
  };
  return (
    <section
      className="lg-chapter cs-dither"
      id="lg-ch-reports"
      aria-labelledby="lg-reports-title"
    >
      <header className="lg-chapter-head">
        <FrameLine
          className="lg-frame-long"
          label={frames.reports(firsts ? firsts.named : null)}
        />
        <FrameLine
          className="lg-frame-short"
          label={frames.reportsShort(firsts ? firsts.named : null)}
        />
        <h2
          id="lg-reports-title"
          className="cs-display cs-h2"
          data-cs-heading=""
        >
          First named in a report
        </h2>
      </header>
      {firsts && (
        <figure className="lg-months" aria-labelledby="lg-months-title">
          <figcaption id="lg-months-title" className="lg-figure-title">
            Catalog records first named in a model report, by month
          </figcaption>
          <div
            className="lg-cols lg-month-cols"
            data-single-series=""
            data-count=""
            role="group"
            aria-label="Catalog records first named in a model report, by month"
          >
            {firsts.months.map((m) => {
              const partial = through(m.month);
              return (
                <div
                  key={m.month}
                  className={`lg-col${partial ? " is-partial" : ""}`}
                  role="img"
                  aria-label={monthRecordsWords(m.records, m.month, partial)}
                  style={
                    { "--h": m.records / tallest, "--c": 1 } as CSSProperties
                  }
                >
                  <span className="lg-col-stack" aria-hidden="true">
                    {m.records === 0 ? (
                      <i className="lg-col-zero" />
                    ) : (
                      <i className="lg-col-lit" />
                    )}
                  </span>
                  <span className="lg-col-label" aria-hidden="true">
                    {dayWords(m.month)}
                  </span>
                  {partial && (
                    <span className="lg-col-note" aria-hidden="true">
                      through {partial}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="lg-tally">{reportTally(firsts)}</p>
          <p className="lg-chart-note">
            A count, not a ranking. {reportNote(firsts)}
          </p>
          <ol className="lg-month-list">
            {firsts.months.map((m) => (
              <li key={m.month}>
                {monthRecordsWords(m.records, m.month, through(m.month))}
              </li>
            ))}
          </ol>
        </figure>
      )}
    </section>
  );
});
