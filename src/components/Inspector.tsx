import { useEffect, useLayoutEffect, useRef } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  GitCompareArrows,
  Link2,
  X,
} from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import {
  atlas,
  domainFor,
  evidenceLabels,
  leafLabel,
  references,
  safeUrl,
} from "../lib/catalog";
import { ontologyFacets } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import { reviewsForBenchmark, reviewVerdictLabels } from "../lib/benchmarkReviews";
import "./inspector.css";

type Props = {
  item: Benchmark;
  outsideCohort: boolean;
  onShow: () => void;
  compared: boolean;
  saved: boolean;
  onCompare: () => void;
  onSave: () => void;
  onClose: () => void;
  onLeaf: (id: string) => void;
  onRelease: (name: string) => void;
  /** Opens one report's cohort for this record in Model scores. */
  onOpenScores?: (sourceId: string, benchmarkId: string) => void;
};
export function Inspector({
  item: b,
  outsideCohort,
  onShow,
  compared,
  saved,
  onCompare,
  onSave,
  onClose,
  onLeaf,
  onRelease,
}: Props) {
  const mentions = atlas.crosswalk.filter((c) => c.catalog_id === b.id);
  const reviewScope = reviewsForBenchmark(b.id);
  const linkedReview = reviewScope.applicable[0];
  const researchId = linkedReview?.researchRecordIds[0];
  const panel = useRef<HTMLElement>(null);
  // The record the inspector opened with discloses from the panel's seam;
  // every later record crossfades in its place (see inspector.css). Once
  // another record has been shown, the rest are all swaps.
  const openedWith = useRef(b.id);
  const swapped = useRef(false);
  if (b.id !== openedWith.current) swapped.current = true;
  // A different record starts at its own name, not partway down the last
  // record's sections.
  const shownId = useRef(b.id);
  useLayoutEffect(() => {
    if (shownId.current === b.id) return;
    shownId.current = b.id;
    if (panel.current) panel.current.scrollTop = 0;
  }, [b.id]);
  // Compare and Save acknowledge a change of their own state on this
  // record, not the arrival of a record that happens to be saved.
  const committed = useRef({ id: b.id, compared, saved });
  const sameRecord = committed.current.id === b.id;
  const comparedAck = sameRecord && committed.current.compared !== compared;
  const savedAck = sameRecord && committed.current.saved !== saved;
  useEffect(() => {
    committed.current = { id: b.id, compared, saved };
  });
  return (
    <aside
      className="inspector panel"
      aria-label="Benchmark inspector"
      tabIndex={-1}
      ref={panel}
    >
      <div className="inspector-heading">
        <span className="inspector-kicker">
          <span className="status-dot" /> ENTITY INSPECTOR
        </span>
        <button
          className="icon-button"
          aria-label="Close inspector"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {/* Everything below the heading belongs to one record and is keyed by
          its id: another record replaces it with a crossfade (unrelated
          records never morph into each other), while the heading and its
          close button stay still under the pointer. */}
      <div
        className="inspector-record"
        key={b.id}
        data-arrival={swapped.current ? "swap" : "open"}
      >
        {outsideCohort && (
          <div className="inspector-scope-note" role="status">
            <span>This record is outside the current filters.</span>
            <button className="text-button" onClick={onShow}>
              Show in catalog <ArrowUpRight size={11} />
            </button>
          </div>
        )}
        <div className="inspector-identity">
          <div
            className="entity-glyph"
            style={{ color: domainColor(b.classification.primaryDomain) }}
          >
            <svg width="38" height="38" viewBox="0 0 40 40">
              <path
                d="M20 3 35 12v17l-15 8L5 29V12zM5 12l15 9 15-9M20 21v16M20 3v18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>
          </div>
          <span className="entity-id">
            {b.id} <span>/</span> {b.kind.toUpperCase()}
          </span>
          <h2 className="inspector-title">{b.name}</h2>
          <p className="inspector-subtitle">{b.source}</p>
          <div className="inspector-actions">
            <button
              className={`button small ${compared ? "is-selected" : ""}`}
              onClick={onCompare}
            >
              {/* Keyed so the new icon acknowledges the change as it lands. */}
              <span
                className="inspector-ack"
                key={String(compared)}
                data-ack={comparedAck || undefined}
              >
                {compared ? <Check size={13} /> : <GitCompareArrows size={13} />}
              </span>{" "}
              {compared ? "In comparison" : "Compare"}
            </button>
            <button
              className="icon-button"
              onClick={onSave}
              aria-label={saved ? "Remove from watchlist" : "Save to watchlist"}
              aria-pressed={saved}
            >
              <span
                className="inspector-ack"
                key={String(saved)}
                data-ack={savedAck || undefined}
              >
                <Bookmark size={14} fill={saved ? "currentColor" : "none"} />
              </span>
            </button>
          </div>
        </div>
        <section className="inspector-section">
          <div className="section-label">
            ONTOLOGY PATH{" "}
            <span className="tiny-tag">{b.classification.confidence}</span>
          </div>
          <div className="taxonomy-path">
            <span>Capabilities</span>
            <ChevronRight size={11} />
            <strong>
              {domainFor(b.classification.primaryDomain)?.shortLabel ||
                "Unresolved"}
            </strong>
          </div>
          <div className="capability-tags">
            {b.classification.leaves.map((id) => (
              <button
                key={id}
                className="tag leaf-tag"
                onClick={() => onLeaf(id)}
              >
                <span
                  className="legend-dot"
                  style={{ background: domainColor(id.split(".")[0]) }}
                />
                {leafLabel(id)}
                <ArrowUpRight size={10} />
              </button>
            ))}
          </div>
          <details className="classification-rationale">
            <summary>Why this classification?</summary>
            <ul>
              {b.classification.rationale.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <p className="small-note">
              Specific benchmark identity rules take precedence over broad
              source-category labels.
            </p>
          </details>
        </section>
        <section className="inspector-section">
          <div className="section-label">EVIDENCE & IDENTITY</div>
          <dl className="detail-grid">
            {[
              ["Family", b.family],
              ["Version / track", b.version_or_track || "Not specified"],
              ["Source category", b.category],
              [
                "Evidence",
                evidenceLabels[b.verification_status] || b.verification_status,
              ],
              ["Source checked", b.checked_on],
              ["Numeric scores", "Not in source catalog"],
            ].map(([label, value]) => (
              <div className="detail-pair" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="inspector-section">
          <div className="section-label">BENCHMARK REVIEW</div>
          {reviewScope.applicable.length ? reviewScope.applicable.map((review) => (
            <p key={review.id} className="small-note">
              <strong>{review.reviewer} · {reviewVerdictLabels[review.verdict]}</strong><br />
              {review.benchmarkName} · reviewed {review.reviewedAt}<br />
              {review.summary}
            </p>
          )) : <p className="small-note">
            {reviewScope.related.length ? "A related review exists, but its verdict does not apply to this record's exact version or implementation." : "No applicable external review is recorded. Source verification and a benchmark audit are separate."}
          </p>}
          <a className="button small" href={`/dashboard?view=reviews&catalog=${encodeURIComponent(b.id)}${researchId ? `&review=${encodeURIComponent(researchId)}` : ""}`}>
            Inspect review scope <ArrowUpRight size={13} />
          </a>
        </section>
        {Object.keys(b.classification.facets).length > 0 && (
          <section className="inspector-section">
            <div className="section-label">EVALUATION FACETS</div>
            <div className="facet-list">
              {Object.entries(b.classification.facets).map(([key, values]) => {
                const f = ontologyFacets.find((f) => f.id === key);
                return (
                  <div key={key}>
                    <span>{f?.label || key}</span>
                    <strong>
                      {values
                        .map((v) => f?.values.find((x) => x.id === v)?.label || v)
                        .join(", ")}
                    </strong>
                  </div>
                );
              })}
            </div>
            <p className="small-note">
              Inferred navigation metadata. Verify task and protocol details at
              the source.
            </p>
          </section>
        )}
        <section className="inspector-section">
          <div className="section-label">
            <Link2 size={12} /> SOURCE REFERENCES
          </div>
          {references(b).map(([label, url]) => (
            <a
              className="source-link"
              key={label}
              href={safeUrl(url)!}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                <strong>{label}</strong>
                <small>{new URL(url).hostname.replace("www.", "")}</small>
              </span>
              <ArrowUpRight size={14} />
            </a>
          ))}
        </section>
        {b.notes && (
          <section className="inspector-section">
            <div className="section-label">SOURCE QUALIFICATIONS</div>
            <p className="inspector-note">{b.notes}</p>
          </section>
        )}
        <section className="inspector-section">
          <div className="section-label">
            REPORT MENTIONS <span className="tiny-tag">{mentions.length}</span>
          </div>
          {mentions.length ? (
            mentions.map((c, i) => (
              <details className="mention-detail" key={`${c.release}-${i}`}>
                <summary>
                  {c.release}
                  <ChevronRight size={12} />
                </summary>
                <p>{c.reported_benchmark}</p>
                <p className="small-note">{c.link_relation}</p>
                <p className="small-note">{c.conditions_or_notes}</p>
                <button
                  className="text-button"
                  onClick={() => onRelease(c.release)}
                >
                  Explore report <ArrowUpRight size={11} />
                </button>
              </details>
            ))
          ) : (
            <p className="small-note">
              Discovered through a source collection. No mention captured in the
              selected release reports.
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
