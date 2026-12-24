import { useState } from "react";
import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { FrameLine } from "../../cosmic";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import { evidenceLabels } from "../../lib/catalog";
import { providerColor } from "../../lib/modelScores";
import {
  catalogCoverage,
  collectionTotals,
  modelDepth,
  newestSourceId,
  shortDate,
  sourceSummaries,
} from "../../lib/overview";
import type { SourceSummary } from "../../lib/overview";

/** Lists stagger for their first rows only, then arrive together. */
const STAGGER_ROWS = 8;
const rowLag = (i: number) => `${Math.min(i, STAGGER_ROWS) * 30}ms`;
/** A drawn sequence spreads over at most this long, however many marks. */
const SEQUENCE_MS = 320;

const evidenceOrder = [
  "page-retrieved",
  "search-indexed-primary",
  "source-linked",
  "report-only",
];

export function CoverageChart({
  onDomain,
}: {
  onDomain: (id: string) => void;
}) {
  const max = Math.max(...catalogCoverage.map((d) => d.count));
  return (
    <section
      className="ov-card ov-coverage cs-bracketed cs-dither"
      aria-labelledby="ov-coverage-title"
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={`04 :: CAPABILITY COVERAGE :: ${catalogCoverage.length} GROUPS`}
          />
          <h2
            id="ov-coverage-title"
            className="cs-display cs-h2"
            data-cs-heading=""
          >
            Capability coverage
          </h2>
          <p>Catalog records by primary capability</p>
        </div>
        <span className="ov-head-figure">
          {collectionTotals.records}
          <small>records · a count, not a ranking</small>
        </span>
      </header>
      <ul className="ov-hbars">
        {catalogCoverage.map((d, i) => {
          const breakdown = evidenceOrder
            .filter((e) => d.evidence[e])
            .map((e) => `${evidenceLabels[e]} ${d.evidence[e]}`)
            .join(" · ");
          return (
            <li key={d.id}>
              <button
                className="ov-hbar"
                onClick={() => onDomain(d.id)}
                aria-label={`${d.label}: ${d.count} records (${breakdown}). Open in catalog`}
                data-tip={breakdown}
                style={
                  {
                    "--bar": d.color,
                    "--share": d.count / max,
                    "--lag": rowLag(i),
                  } as CSSProperties
                }
              >
                <span className="ov-hbar-label">
                  <i aria-hidden="true" />
                  {d.label}
                </span>
                <span className="ov-hbar-track" aria-hidden="true">
                  <i data-series={d.id} />
                </span>
                <span className="ov-hbar-value">{d.count}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Evidence over time: one column per report, in publication order, its
 * height the report's score cells. A single series of counts, so it is
 * drawn in ember LCD ([data-single-series][data-count]); the missing part of
 * a column is a dashed outline, never a lit cell, so a gap is never read as
 * a number. A dashed probe line marks the level of the column in focus or
 * under the pointer (the newest report at rest) and its readout names that
 * report's count in words.
 */
export function PublicationVolume({
  onOpenSource,
}: {
  onOpenSource: (sourceId: string) => void;
}) {
  const ordered = [
    ...sourceSummaries.filter((s) => s.source.publishedAt).reverse(),
    ...sourceSummaries.filter((s) => !s.source.publishedAt),
  ];
  const max = Math.max(...ordered.map((s) => s.cells), 1);
  // Columns rise in publication order; the whole run stays bounded in time.
  const step = Math.min(40, SEQUENCE_MS / Math.max(1, ordered.length - 1));
  // The newest report is the one place the chart points at rest: its
  // column's head cell is white-hot (the same report as the feed's first
  // row), and the probe rests on it.
  const isNewest = (s: SourceSummary) => s.source.id === newestSourceId;
  const [probeId, setProbeId] = useState<string | undefined>(undefined);
  const probed =
    ordered.find((s) => s.source.id === probeId) ??
    ordered.find(isNewest) ??
    ordered[0];
  const level = probed ? (probed.cells / max) * 100 : 0;
  return (
    <section
      className="ov-card ov-volume cs-bracketed cs-dither"
      aria-labelledby="ov-volume-title"
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={`EVIDENCE :: ${ordered.length} REPORTS :: ${collectionTotals.cells} CELLS`}
          />
          <h2 id="ov-volume-title" className="cs-display cs-h2">
            Evidence over time
          </h2>
          <p>Score cells per report, in publication order</p>
        </div>
        <span className="ov-legend" aria-hidden="true">
          <span>
            <i className="is-numeric" /> Numeric
          </span>
          <span>
            <i className="is-numeric is-newest" /> Newest
          </span>
          <span>
            <i className="is-missing" /> Missing
          </span>
        </span>
      </header>
      {probed && (
        <p className="ov-probe-readout" aria-hidden="true">
          {shortDate(probed.source.publishedAt, true)} ::{" "}
          {probed.cells.toLocaleString("en")} cells ·{" "}
          {probed.numeric.toLocaleString("en")} numeric
        </p>
      )}
      <div
        className="ov-columns"
        role="list"
        data-single-series=""
        data-count=""
        onPointerLeave={() => setProbeId(undefined)}
        onBlur={() => setProbeId(undefined)}
      >
        <span
          className="ov-probe"
          aria-hidden="true"
          style={{ "--level": level / 100 } as CSSProperties}
        />
        {ordered.map((s, i) => {
          const previous = ordered[i - 1];
          const date = s.source.publishedAt;
          const month = date?.slice(0, 7);
          const undatedStart =
            !date && (!previous || previous.source.publishedAt);
          // Label month changes only, so neighbouring dates never collide;
          // exact dates live in each column's tooltip and accessible name.
          const label = date
            ? month !== previous?.source.publishedAt?.slice(0, 7)
              ? shortDate(date).split(" ")[0]
              : ""
            : undatedStart
              ? "Undated"
              : "";
          const newest = isNewest(s);
          return (
            <div
              role="listitem"
              key={s.source.id}
              className={`ov-column-slot ${undatedStart ? "is-undated-start" : ""} ${newest ? "is-newest" : ""}`}
            >
              <button
                className="ov-column"
                data-tip-align={
                  i < 3 ? "start" : i > ordered.length - 4 ? "end" : undefined
                }
                onClick={() => onOpenSource(s.source.id)}
                onPointerEnter={() => setProbeId(s.source.id)}
                onFocus={() => setProbeId(s.source.id)}
                aria-label={`${newest ? "Newest report: " : ""}${s.source.name}, ${shortDate(date, true)}: ${s.numeric} numeric and ${s.missing} missing cells. Open in Model scores`}
                data-tip={`${newest ? "Newest report\n" : ""}${s.source.name}\n${shortDate(date, true)} · ${s.numeric} numeric · ${s.missing} missing`}
                style={
                  { "--lag": `${Math.round(i * step)}ms` } as CSSProperties
                }
              >
                <span
                  className="ov-column-stack"
                  style={{ height: `${Math.max(2, (s.cells / max) * 100)}%` }}
                >
                  <i className="is-missing" style={{ flexGrow: s.missing }} />
                  <i className="is-numeric" style={{ flexGrow: s.numeric }} />
                </span>
              </button>
              <span className="ov-column-label" aria-hidden="true">
                {label}
              </span>
            </div>
          );
        })}
      </div>
      <p className="ov-card-note">
        {collectionTotals.cells.toLocaleString("en")} cells ·{" "}
        {collectionTotals.numeric.toLocaleString("en")} numeric ·{" "}
        {collectionTotals.missing} kept explicitly missing. Spacing is ordinal,
        not to scale.
      </p>
    </section>
  );
}

export function ModelDepthChart({
  onOpenModel,
}: {
  onOpenModel: (modelId: string) => void;
}) {
  const top = modelDepth.slice(0, 8);
  const max = top[0]?.numeric || 1;
  return (
    <section
      className="ov-card ov-depth cs-bracketed cs-dither"
      aria-labelledby="ov-depth-title"
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={`05 :: MOST-REPORTED MODELS :: ${top.length} OF ${modelDepth.length}`}
          />
          <h2
            id="ov-depth-title"
            className="cs-display cs-h2"
            data-cs-heading=""
          >
            Most-reported models
          </h2>
          <p className="ov-depth-caption">Reporting depth — not a ranking</p>
        </div>
      </header>
      {/* Each row keeps its button into Model scores; the card link beside
          it is a sibling, never nested, so both stay one control each. */}
      <ol className="ov-depth-list">
        {top.map((d, i) => (
          <li
            key={d.model.id}
            style={{ "--lag": rowLag(i) } as CSSProperties}
          >
            <button
              className="ov-depth-item"
              onClick={() => onOpenModel(d.model.id)}
              aria-label={`${d.model.name}: ${d.numeric} numeric results across ${d.reports} reports. Open in Model scores`}
              style={
                {
                  "--bar": providerColor(d.model.provider),
                  "--share": d.numeric / max,
                } as CSSProperties
              }
            >
              <span
                className="ov-depth-mark"
                style={{ color: providerColor(d.model.provider) }}
              >
                <CompanyMark provider={d.model.provider} size={18} />
              </span>
              <span className="ov-depth-name">
                <strong>{d.model.name}</strong>
                <small>
                  {d.reports} {d.reports === 1 ? "report" : "reports"}
                </small>
              </span>
              <span className="ov-depth-track" aria-hidden="true">
                <i data-series={d.model.provider} />
              </span>
              <span className="ov-depth-value">{d.numeric}</span>
              <ArrowUpRight
                size={14}
                className="ov-depth-go"
                aria-hidden="true"
              />
            </button>
            <ModelCardLink
              modelId={d.model.id}
              variant="icon"
              className="ov-depth-cardlink"
            />
          </li>
        ))}
      </ol>
      <p className="ov-card-note">
        Counts of numbers publishers printed for each model, across every
        report and unit. More results means more evidence, not a better
        model.
      </p>
    </section>
  );
}
