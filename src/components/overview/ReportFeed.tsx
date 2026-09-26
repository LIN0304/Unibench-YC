import { useState } from "react";
import { BookOpenText, ChevronDown } from "lucide-react";
import { CompanyMark } from "../CompanyMark";
import { providerColor } from "../../lib/modelScores";
import { shortDate, sourceSummaries } from "../../lib/overview";

interface Props {
  onOpenSource: (sourceId: string) => void;
  onOpenDigest: (sourceId: string) => void;
}

const COLLAPSED_COUNT = 6;

export function ReportFeed({ onOpenSource, onOpenDigest }: Props) {
  const [expanded, setExpanded] = useState(false);
  const dated = sourceSummaries.filter((s) => s.source.publishedAt).length;
  return (
    <section className="ov-card ov-feed" aria-labelledby="ov-feed-title">
      <header className="ov-card-head">
        <div>
          <h2 id="ov-feed-title">Report feed</h2>
          <p>
            {sourceSummaries.length} reports · {dated} dated, newest first
          </p>
        </div>
      </header>
      <div className={`ov-feed-body ${expanded ? "is-expanded" : ""}`}>
        <ol className="ov-feed-list">
          {sourceSummaries.map((s, index) => {
            const share = s.cells ? (s.numeric / s.cells) * 100 : 0;
            return (
              <li
                key={s.source.id}
                className={index >= COLLAPSED_COUNT ? "is-extra" : ""}
                style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}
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
                    <small>
                      {s.cells
                        ? `${s.numeric.toLocaleString("en")} of ${s.cells.toLocaleString("en")} cells numeric · ${s.modelIds.length} models`
                        : "Retrieved · no score table"}
                    </small>
                    <span className="ov-feed-meter" aria-hidden="true">
                      <i style={{ width: `${share}%` }} />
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
          })}
        </ol>
      </div>
      <button
        className="ov-link ov-feed-toggle"
        aria-expanded={expanded}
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
