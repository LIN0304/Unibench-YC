import type { CSSProperties } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import {
  domains,
  ontologyFacets,
  capabilityCount,
  ontologyVersion,
} from "../data/ontology";
import {
  atlas,
  benchmarks,
  domainCounts,
  downloadFile,
  safeUrl,
} from "../lib/catalog";
import type { Benchmark } from "../lib/catalog";
import { countScale, positionOn } from "../lib/cohort";
import { formatDay } from "../lib/modelCardLayout";
import {
  AUTHOR_SOURCE,
  countWords,
  discoveryPartition,
  facetCoverage,
  hubRecordCounts,
  leafCounts,
  plural,
  recordsWithoutLeaf,
  scoreRetrievalRange,
  snapshotDay,
  unresolvedRecords,
} from "../lib/referenceData";
import { domainColor } from "./CapabilityMap";
import {
  CapabilityCardHead,
  CapabilityRuler,
} from "./reference/CapabilityRuler";
import {
  DiscoveryLabels,
  DiscoveryLegend,
  DiscoveryPartition,
} from "./reference/DiscoveryPartition";
import { EvidenceChain } from "./reference/EvidenceChain";
import {
  EvidenceStatusField,
  EvidenceStatusNotes,
} from "./reference/EvidenceStatusField";
import "./reference/reference.css";

/** An id fragment from an ontology id ("coding.frontend" → "coding-frontend"). */
const idOf = (value: string) => value.replace(/[^a-z0-9]+/gi, "-");

/** "Five", "12": the start of a sentence about a count. */
const sentenceCount = (n: number) => {
  const words = countWords(n);
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/* ==========================================================================
   Ontology
   ========================================================================== */

export function OntologyView({
  items,
  onLeaf,
}: {
  items: Benchmark[];
  onLeaf: (leaf: string) => void;
}) {
  const leaves = leafCounts(items);
  const leafCount = new Map(leaves.map((leaf) => [leaf.id, leaf.count]));
  // One scale for every capability: its last tick contains the largest.
  const scale = countScale(Math.max(0, ...leaves.map((leaf) => leaf.count)));
  const unresolved = unresolvedRecords(items);
  const withoutLeaf = recordsWithoutLeaf(items);
  const domainOnly = withoutLeaf.length - unresolved.length;
  return (
    <div className="ontology-workspace ref-workspace">
      <section className="ontology-intro panel ref-intro">
        <div className="ref-intro-text">
          <p className="ref-kicker">The classification system</p>
          <h2 id="ontology-intro-title" className="ref-section-title">
            One benchmark. Multiple dimensions.
          </h2>
          <p className="ref-deck">
            Capabilities describe what a task tests. Facets describe how it
            tests it. A catalog record, a report’s mention of it and a scored
            result remain separate objects.
          </p>
        </div>
        <button
          className="button small ref-export"
          onClick={() =>
            downloadFile(
              "unibench-ontology-v1.json",
              JSON.stringify(
                { version: ontologyVersion, domains, facets: ontologyFacets },
                null,
                2,
              ),
            )
          }
        >
          <ArrowDownToLine size={14} aria-hidden="true" /> Export ontology
        </button>
        <EvidenceChain id="ontology-chain" />
      </section>

      <div className="ref-section-head">
        <h2 className="ref-section-title">
          {domains.length} capability domains
        </h2>
        <p>
          {capabilityCount} detailed capabilities · a record may carry several,
          so domain counts overlap
        </p>
      </div>
      <CapabilityRuler scale={scale} />
      <div className="ontology-domain-grid ref-domain-grid">
        {domainCounts(items).map((domain) => (
          <article
            className="panel ontology-domain ev-ink"
            key={domain.id}
            aria-labelledby={`domain-${domain.id}`}
            style={{ "--ev-ink": domainColor(domain.id) } as CSSProperties}
          >
            <header className="ref-domain-head">
              <span className="domain-symbol" aria-hidden="true" />
              <h3 id={`domain-${domain.id}`}>{domain.label}</h3>
              <span className="ref-domain-count">
                {domain.count
                  ? plural(domain.count, "catalog record")
                  : "No catalog records yet"}
              </span>
            </header>
            <p className="ref-domain-desc">{domain.description}</p>
            <CapabilityCardHead scale={scale} />
            <ul className="ontology-children" role="list">
              {domain.children.map((leaf) => {
                const count = leafCount.get(leaf.id) ?? 0;
                return (
                  <li key={leaf.id}>
                    <button
                      className="ref-leaf"
                      data-count={count}
                      aria-label={
                        count
                          ? `${leaf.label}: ${plural(count, "catalog record")}. Open in the benchmark catalog.`
                          : `${leaf.label}: no catalog records yet. Opens an empty catalog view.`
                      }
                      aria-describedby={`leaf-${idOf(leaf.id)}`}
                      onClick={() => onLeaf(leaf.id)}
                    >
                      <span className="ref-leaf-name">{leaf.label}</span>
                      <span className="ref-leaf-lane" aria-hidden="true">
                        {count > 0 ? (
                          <span
                            className="ref-leaf-bar"
                            data-single-series=""
                            style={
                              {
                                "--share": positionOn(scale, count),
                              } as CSSProperties
                            }
                          />
                        ) : (
                          <span className="ref-leaf-none">none yet</span>
                        )}
                      </span>
                      <span className="ref-leaf-count" aria-hidden="true">
                        {count || ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <details className="ref-disclosure ref-domain-notes">
              <summary>What these capabilities cover</summary>
              <dl className="ref-disclosure-body">
                {domain.children.map((leaf) => (
                  <div key={leaf.id}>
                    <dt>{leaf.label}</dt>
                    <dd>{leaf.description}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {/* Each leaf button's description. A closed disclosure's content
                is left out of the accessibility tree, so the descriptions a
                button points to live here, hidden; the disclosure above
                shows the same words to everyone. */}
            <div hidden>
              {domain.children.map((leaf) => (
                <p key={leaf.id} id={`leaf-${idOf(leaf.id)}`}>
                  {leaf.description}
                </p>
              ))}
            </div>
          </article>
        ))}
      </div>

      <section className="ontology-unresolved">
        <div className="ref-unresolved-block">
          <h3 id="ontology-unresolved-title">
            Unresolved classification · {plural(unresolved.length, "record")}
          </h3>
          <p>
            Their primary domain is not resolved, so no domain above counts
            them.
          </p>
          <RecordList
            records={unresolved}
            summary={`Show the ${plural(unresolved.length, "record")}`}
          />
        </div>
        <div className="ref-unresolved-block">
          <h3>No leaf assigned · {plural(withoutLeaf.length, "record")}</h3>
          <p>
            {sentenceCount(unresolved.length)} unresolved and{" "}
            {countWords(domainOnly)} with a domain but no detailed capability,
            so no capability above counts them.
          </p>
          <RecordList
            records={withoutLeaf}
            summary={`Show the ${plural(withoutLeaf.length, "record")}`}
          />
        </div>
      </section>

      <div className="ref-section-head">
        <h2 className="ref-section-title">Independent evaluation facets</h2>
        <p>
          Unknown stays unknown: each facet says how many of the{" "}
          {items.length.toLocaleString("en")} records it describes, and the rest
          are Unspecified
        </p>
      </div>
      <div className="facet-grid ref-facet-grid">
        {ontologyFacets.map((facet) => {
          const coverage = facetCoverage(facet.id, items);
          return (
            <article
              key={facet.id}
              className="panel facet-card"
              aria-labelledby={`facet-${idOf(facet.id)}`}
            >
              <h3 id={`facet-${idOf(facet.id)}`}>{facet.label}</h3>
              <p className="ref-facet-desc">{facet.description}</p>
              <p className="ref-facet-coverage">
                <span>
                  Specified for{" "}
                  <strong>{coverage.specified.toLocaleString("en")}</strong> of{" "}
                  {coverage.total.toLocaleString("en")} records
                </span>
                <span
                  className="ref-facet-unspecified"
                  data-count={coverage.unspecified}
                >
                  Unspecified ·{" "}
                  <strong>{coverage.unspecified.toLocaleString("en")}</strong>
                </span>
              </p>
              {coverage.values.some((value) => value.count > 0) && (
                <ul className="ref-facet-values">
                  {coverage.values
                    .filter((value) => value.count > 0)
                    .map((value) => (
                      <li key={value.value} data-count={value.count}>
                        <span>{value.label}</span>
                        <span className="ref-facet-count">
                          {value.count.toLocaleString("en")}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
              {coverage.values.some((value) => value.count === 0) && (
                <p className="ref-facet-zero">
                  No records yet:{" "}
                  {coverage.values
                    .filter((value) => value.count === 0)
                    .map((value) => value.label)
                    .join(", ")}
                </p>
              )}
              <details className="ref-disclosure ref-facet-notes">
                <summary>What these values mean</summary>
                <dl className="ref-disclosure-body">
                  {facet.values.map((value) => (
                    <div key={value.id}>
                      <dt>{value.label}</dt>
                      <dd>{value.description}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/** A disclosed in-page list of records by name and id; no navigation. */
function RecordList({
  records,
  summary,
}: {
  records: Benchmark[];
  summary: string;
}) {
  return (
    <details className="ref-disclosure ref-record-list">
      <summary>{summary}</summary>
      <ul className="ref-disclosure-body">
        {records.map((record) => (
          <li key={record.id}>
            <span>{record.name}</span>{" "}
            <span className="ref-record-id">{record.id}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/* ==========================================================================
   Sources
   ========================================================================== */

export function SourcesView({
  onSource,
}: {
  onSource: (name: string) => void;
}) {
  const hubs = hubRecordCounts()
    .slice()
    // The ledger follows the partition: most records first, then by name.
    .sort(
      (a, b) =>
        b.count - a.count || a.platform.name.localeCompare(b.platform.name),
    );
  const withRecords = hubs.filter((hub) => hub.count > 0).length;
  const author = discoveryPartition().find((segment) => !segment.hub);
  const checked = [...new Set(atlas.platforms.map((p) => p.checked_on))];
  const oneDate = checked.length === 1 ? formatDay(checked[0]) : null;
  return (
    <div className="source-workspace ref-workspace">
      <section className="panel ref-sources-head">
        <p className="ref-kicker">
          Source hubs · research snapshot {snapshotDay()}
        </p>
        <h2 id="sources-intro-title" className="ref-section-title">
          The sources behind the benchmarks.
        </h2>
        <p className="ref-deck">
          {atlas.platforms.length} research hubs, aggregators, author projects
          and evaluation frameworks. Every catalog record was found through
          exactly one of them, or through its own author or primary source.
        </p>
        <DiscoveryPartition />
        <DiscoveryLabels />
        <DiscoveryLegend />
      </section>

      {author && (
        <div className="source-author-row">
          <p>
            <strong>{author.name}</strong> ·{" "}
            {plural(author.count, "catalog record")} found through the
            benchmark’s own authors or primary publication, not through a hub.
          </p>
          <button
            className="text-button ref-records"
            aria-label={`${plural(author.count, "catalog record")} from ${AUTHOR_SOURCE}. Open in the benchmark catalog.`}
            onClick={() => onSource(AUTHOR_SOURCE)}
          >
            {plural(author.count, "catalog record")}{" "}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="ref-section-head">
        <h2 className="ref-section-title">Hub ledger</h2>
        <p>
          {oneDate
            ? `All hubs checked ${oneDate}`
            : "Each hub shows the day it was checked"}{" "}
          · {withRecords} with catalog records · {hubs.length - withRecords}{" "}
          without
        </p>
      </div>
      <div className="sources-grid ref-sources-grid">
        {hubs.map(({ platform, count }) => {
          const href = safeUrl(platform.url);
          const titleId = `hub-${idOf(platform.name)}`;
          return (
            <article
              className="panel source-card"
              key={platform.name}
              aria-labelledby={titleId}
              data-name={platform.name}
              data-records={count}
            >
              {/* The card is named by the hub's name alone; the new-tab
                  warning belongs to the link. */}
              <h3 className="ref-source-name">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${platform.name} (opens in a new tab)`}
                  >
                    <span id={titleId}>{platform.name}</span>
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </a>
                ) : (
                  <span id={titleId}>{platform.name}</span>
                )}
              </h3>
              <p className="source-host">
                {href ? new URL(href).hostname : "No public address"}
              </p>
              <p className="ref-source-scope">{platform.scope}</p>
              <p className="small-note">{platform.notes}</p>
              <footer>
                {!oneDate && (
                  <span className="ref-source-checked">
                    Checked {formatDay(platform.checked_on)}
                  </span>
                )}
                {count > 0 ? (
                  <button
                    className="text-button ref-records"
                    aria-label={`${plural(count, "catalog record")} from ${platform.name}. Open in the benchmark catalog.`}
                    onClick={() => onSource(platform.name)}
                  >
                    {plural(count, "catalog record")}{" "}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="ref-source-none">
                    No catalog records discovered here
                  </span>
                )}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/* ==========================================================================
   Evidence
   ========================================================================== */

export function EvidenceView() {
  const reportOnly = Number(atlas.stats.report_only_records ?? 0);
  return (
    <div className="evidence-workspace ref-workspace">
      <section className="panel ref-cover">
        <p className="ref-kicker">
          <ShieldCheck size={16} aria-hidden="true" /> Research snapshot ·{" "}
          {snapshotDay()}
        </p>
        <h2 id="evidence-cover-title" className="ref-section-title">
          Every record has a trail. Every claim has a boundary.
        </h2>
        <p className="ref-deck">
          The complete original catalog is preserved. Ontology classifications
          are a separate inferred layer. Source retrieval is evidence of
          discovery; it is not independent benchmark reproduction.
        </p>
        <EvidenceStatusField />
      </section>
      <EvidenceStatusNotes />

      <div className="ref-two-col">
        <section className="panel prose-panel">
          <h3 id="evidence-read-title">How to read this atlas</h3>
          <dl>
            <dt>{benchmarks.length.toLocaleString("en")} typed records</dt>
            <dd>
              Includes versions, tracks, implementation ports, indices, and
              provider-reported tests. This is not a count of independent
              benchmark families.
            </dd>
            <dt>{reportOnly.toLocaleString("en")} report-only evaluations</dt>
            <dd>
              The report names an evaluation, but an independent public
              benchmark reference was not established. Its reference remains
              empty.
            </dd>
            <dt>Ontology assignments</dt>
            <dd>
              Deterministic, versioned rules map names and recorded categories
              to capabilities. Each assignment exposes its rationale. Inference
              remains distinct from publisher evidence.
            </dd>
            <dt>Coverage comparisons</dt>
            <dd>
              Charts count distinct catalog records mentioned by a report.
              Missing mentions do not indicate poor model performance, and
              record counts do not measure model capability.
            </dd>
            <dt>Model performance</dt>
            <dd>
              The original catalog contained no numeric model scores. The Model
              scores workspace adds a separate collection of primary publisher
              reports, with exact values, units, publication dates and
              conditions. These results have not been independently reproduced.
              Missing values remain missing, and no universal ranking is
              calculated.
            </dd>
          </dl>
        </section>
        <section className="panel prose-panel">
          <h3 id="evidence-compare-title">
            Before comparing numerical results
          </h3>
          <p>
            A comparison needs a precise benchmark version, track, split,
            metric, evaluator, model snapshot, harness revision, tools, budget,
            and run date. Family links alone establish none of these.
          </p>
          <EvidenceChain id="evidence-chain" level={4} />
          <p className="small-note">
            For example, HLE with tools and without tools, OSWorld partial and
            strict scoring, and Intelligence Index v4.1.1 and v4.2 must stay
            distinct.
          </p>
        </section>
      </div>
      <section className="panel prose-panel ref-limitations">
        <h3 id="evidence-limits-title">Original research limitations</h3>
        <p className="small-note">
          These notes are preserved from the {snapshotDay()} catalog. The model
          score layer has a separate collection of primary publisher reports,
          retrieved {scoreRetrievalRange()}, with its current extraction scope
          available in each score’s evidence.
        </p>
        {atlas.limitations.map((line, i) => {
          const number = String(i + 1).padStart(2, "0");
          return (
            <details
              className="limitation"
              key={line}
              id={`limitation-${number}`}
            >
              <summary>
                <span className="ref-limit-number">{i + 1}</span>
                <span className="ref-limit-text">
                  {line.split(/\.(?:\s|$)/)[0]}
                </span>
                <ChevronRight size={14} aria-hidden="true" />
              </summary>
              <p>{line}</p>
            </details>
          );
        })}
      </section>
    </div>
  );
}
