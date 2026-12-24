import { useId, useState } from "react";
import type { CSSProperties } from "react";
import { BookOpenText, ChevronDown } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { FrameLine } from "../../cosmic";
import { providerColor } from "../../lib/modelScores";
import { shortDate, sourceSummaries } from "../../lib/overview";
import type { SourceSummary } from "../../lib/overview";

interface Props {
  onOpenSource: (sourceId: string) => void;
  onOpenDigest: (sourceId: string) => void;
}

const COLLAPSED_COUNT = 6;
/** Rows arrive in feed order for the first few, then together. */
const STAGGER_ROWS = 8;
const lead = sourceSummaries.slice(0, COLLAPSED_COUNT);
const rest = sourceSummaries.slice(COLLAPSED_COUNT);

export function ReportFeed({ onOpenSource, onOpenDigest }: Props) {
  const [expanded, setExpanded] = useState(false);
  const moreId = useId();
  const dated = sourceSummaries.filter((s) => s.source.publishedAt).length;
  const item = (s: SourceSummary, index: number) => {
    const share = s.cells ? (s.numeric / s.cells) * 100 : 0;
    return (
      <li
        key={s.source.id}
        style={
          {
            "--lag": `${Math.min(index, STAGGER_ROWS) * 30}ms`,
          } as CSSProperties
        }
      >
        <button
          className="ov-feed-item"
          onClick={() => onOpenSource(s.source.id)}
          aria-label={`Open ${s.source.name} in Model scores: ${s.numeric} numeric of ${s.cells} cells, ${shortDate(s.source.publishedAt, true)}`}
        >
          <span className="ov-feed-marks" aria-hidden="true">
            {s.providers.length ? (
              s.providers.slice(0, 3).map((p) => (
                <span key={p} style={{ color: providerColor(p) }}>
                  <CompanyMark provider={p} size={14} />
                </span>
              ))
            ) : (
              <span className="ov-feed-empty-mark" />
            )}
          </span>
          <span className="ov-feed-text">
            <strong>{s.source.name}</strong>
            {/* Each count keeps its words together, so when the line wraps
                it breaks between counts, never inside one. */}
            <small>
              {s.cells ? (
                <>
                  <span>
                    {s.numeric.toLocaleString("en")} of{" "}
                    {s.cells.toLocaleString("en")}
                  </span>{" "}
                  <span>cells numeric ·</span>{" "}
                  <span>{s.modelIds.length} models</span>
                </>
              ) : (
                "Retrieved · no score table"
              )}
            </small>
            {/* One report's numeric cells of its cells: a single-series
                count meter in ember LCD; the words above say the count. */}
            <span
              className="ov-feed-meter"
              aria-hidden="true"
              data-count=""
              data-single-series=""
            >
              <i style={{ "--share": share / 100 } as CSSProperties} />
            </span>
          </span>
          <time
            className={s.source.publishedAt ? "" : "is-undated"}
            dateTime={s.source.publishedAt || undefined}
          >
            {shortDate(s.source.publishedAt)}
          </time>
        </button>
        <button
          className="ov-feed-digest"
          aria-label={`Read the ${s.source.name} digest`}
          title="Read digest"
          onClick={() => onOpenDigest(s.source.id)}
        >
          <BookOpenText size={15} />
        </button>
      </li>
    );
  };
  return (
    <section
      className="ov-card ov-feed cs-bracketed cs-dither"
      aria-labelledby="ov-feed-title"
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={`FEED :: ${sourceSummaries.length} REPORTS :: ${dated} DATED`}
          />
          <h2 id="ov-feed-title" className="cs-display cs-h2">
            Report feed
          </h2>
          <p>
            {sourceSummaries.length} reports · {dated} dated, newest first
          </p>
        </div>
      </header>
      {/* On narrow screens the rest of the feed opens from the seam below the
          sixth report and closes back into it; a second press mid-way
          reverses from where it is. Beside the results card every report
          is always listed, in one scrolling column. */}
      <div className="ov-feed-body">
        <div className="ov-feed-scroll">
          <ol className="ov-feed-list">{lead.map((s, i) => item(s, i))}</ol>
          <div
            id={moreId}
            className={`ov-feed-more ${expanded ? "is-open" : ""}`}
          >
            <ol className="ov-feed-list" start={COLLAPSED_COUNT + 1}>
              {rest.map((s, i) => item(s, COLLAPSED_COUNT + i))}
            </ol>
          </div>
        </div>
      </div>
      <button
        className="ov-link ov-feed-toggle"
        aria-expanded={expanded}
        aria-controls={moreId}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded
          ? "Show fewer reports"
          : `Show all ${sourceSummaries.length} reports`}
        <ChevronDown size={15} aria-hidden="true" />
      </button>
    </section>
  );
}
