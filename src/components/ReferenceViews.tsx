import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Fingerprint,
  Network,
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
import { domainColor } from "./CapabilityMap";
import { CountValue } from "./CountValue";

export function OntologyView({
  items,
  onLeaf,
}: {
  items: Benchmark[];
  onLeaf: (leaf: string) => void;
}) {
  return (
    <div className="ontology-workspace">
      <section className="ontology-intro panel">
        <div>
          <span className="panel-kicker">THE CLASSIFICATION SYSTEM</span>
          <h2>One benchmark. Multiple dimensions.</h2>
          <p>
            Capabilities describe what a task tests. Facets describe how it
            tests it. A source record, an evaluation protocol, and a result
            remain separate objects.
          </p>
        </div>
        <div className="ontology-diagram">
          <span>
            <Network size={18} /> Capability
          </span>
          <ChevronRight size={16} />
          <span>
            <Fingerprint size={18} /> Protocol
          </span>
          <ChevronRight size={16} />
          <span>
            <ShieldCheck size={18} /> Observation
          </span>
        </div>
        <button
          className="button small"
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
          <ArrowDownToLine size={13} /> Export ontology
        </button>
      </section>
      <div className="section-heading">
        <h2>14 capability domains</h2>
        <span>
          {capabilityCount} detailed capabilities · assignments may overlap
        </span>
      </div>
      <div className="ontology-domain-grid">
        {domainCounts(items).map((d) => (
          <section className="panel ontology-domain" key={d.id}>
            <header>
              <span
                className="domain-symbol"
                style={{ background: domainColor(d.id) }}
              />
              <h3>{d.label}</h3>
              <span className="mono">{d.count}</span>
            </header>
            <p>{d.description}</p>
            <div className="ontology-children">
              {d.children.map((c) => {
                const count = items.filter((b) =>
                  b.classification.leaves.includes(c.id),
                ).length;
                return (
                  <button
                    key={c.id}
                    onClick={() => onLeaf(c.id)}
                    title={c.description}
                  >
                    <span>{c.label}</span>
                    <small>{count}</small>
                    <ArrowUpRight size={11} />
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <div className="section-heading">
        <h2>Independent evaluation facets</h2>
        <span>Unknown stays unknown</span>
      </div>
      <div className="facet-grid">
        {ontologyFacets.map((f) => (
          <section key={f.id} className="panel facet-card">
            <div className="panel-kicker">{f.id}</div>
            <h3>{f.label}</h3>
            <p>{f.description}</p>
            <div className="capability-tags">
              {f.values.map((v) => (
                <span className="tag" key={v.id} title={v.description}>
                  {v.label}
                </span>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function SourcesView({
  onSource,
}: {
  onSource: (name: string) => void;
}) {
  return (
    <div className="source-workspace">
      <div className="view-intro">
        <h2>The sources behind the benchmarks.</h2>
        <p>
          27 research hubs, aggregators, author projects, and evaluation
          frameworks. Collection coverage is preserved from the September 6
          research snapshot.
        </p>
      </div>
      <div className="sources-grid">
        {atlas.platforms.map((p, i) => {
          const records = benchmarks.filter(
            (b) => b.discovery_platform === p.name,
          );
          return (
            <article className="panel source-card" key={p.name}>
              <div className="source-card-top">
                <span className="panel-kicker">
                  SOURCE / {String(i + 1).padStart(2, "0")}
                </span>
                <ArrowUpRight size={16} />
              </div>
              <a
                href={safeUrl(p.url) || undefined}
                target="_blank"
                rel="noreferrer"
              >
                <h3>{p.name}</h3>
                <span className="source-host">{new URL(p.url).hostname}</span>
              </a>
              <p>{p.scope}</p>
              <p className="small-note">{p.notes}</p>
              <footer>
                <span className="mono">CHECKED {p.checked_on}</span>
                {records.length > 0 ? (
                  <button
                    className="text-button"
                    onClick={() => onSource(p.name)}
                  >
                    {records.length} records <ArrowRight size={12} />
                  </button>
                ) : (
                  <span className="tiny-tag">Reference hub</span>
                )}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function EvidenceView() {
  const states = Object.entries(
    atlas.stats.verification_status as Record<string, number>,
  );
  return (
    <div className="evidence-workspace">
      <section className="panel evidence-hero">
        <ShieldCheck size={32} />
        <span className="panel-kicker">
          RESEARCH SNAPSHOT / 06 SEPTEMBER 2026
        </span>
        <h2>
          Every record has a trail.
          <br />
          Every claim has a boundary.
        </h2>
        <p>
          The complete original catalog is preserved. Ontology classifications
          are a separate inferred layer. Source retrieval is evidence of
          discovery; it is not independent benchmark reproduction.
        </p>
      </section>
      <div className="evidence-metrics">
        {states.map(([status, count]) => (
          <div className="panel" key={status}>
            <CountValue as="strong" value={count} />
            <span>{status.replaceAll("-", " ")}</span>
          </div>
        ))}
      </div>
      <div className="evidence-two-col">
        <section className="panel prose-panel">
          <h3>How to read this atlas</h3>
          <dl>
            <dt>527 typed records</dt>
            <dd>
              Includes versions, tracks, implementation ports, indices, and
              provider-reported tests. This is not a count of independent
              benchmark families.
            </dd>
            <dt>66 report-only evaluations</dt>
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
          <h3>Before comparing numerical results</h3>
          <p>
            A comparison needs a precise benchmark version, track, split,
            metric, evaluator, model snapshot, harness revision, tools, budget,
            and run date. Family links alone establish none of these.
          </p>
          <div className="protocol-flow">
            <div>
              BENCHMARK IDENTITY<span>Family → version → track → split</span>
            </div>
            <ChevronRight size={18} />
            <div>
              EVALUATION PROTOCOL<span>Model + harness + tools + budget</span>
            </div>
            <ChevronRight size={18} />
            <div>
              RESULT OBSERVATION
              <span>Metric + value + uncertainty + source</span>
            </div>
          </div>
          <p className="small-note">
            For example, HLE with tools and without tools, OSWorld partial and
            strict scoring, and Intelligence Index v4.1.1 and v4.2 must stay
            distinct.
          </p>
        </section>
      </div>
      <section className="panel prose-panel">
        <h3>Original research limitations</h3>
        <p className="small-note">
          These notes are preserved from the September 6 catalog. The model
          score layer has a separate September 7 source collection, with its
          current extraction scope available in each score’s evidence.
        </p>
        {atlas.limitations.map((line, i) => (
          <details className="limitation" key={line}>
            <summary>
              <span className="mono">{String(i + 1).padStart(2, "0")}</span>
              {line.split(/\.(?:\s|$)/)[0]}
              <ChevronRight size={14} />
            </summary>
            <p>{line}</p>
          </details>
        ))}
      </section>
    </div>
  );
}
