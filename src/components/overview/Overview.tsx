import type { CSSProperties } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  Database,
  Library,
  Scan,
  Workflow,
} from "lucide-react";
import { CountValue } from "../CountValue";
import { CompanyMark } from "../CompanyMark";
import { JournalCover } from "../journal/JournalCover";
import { providerColor } from "../../lib/modelScores";
import {
  catalogCoverage,
  collectionTotals,
  newestSourceId,
  shortDate,
  sourceSummaries,
} from "../../lib/overview";
import {
  categoryColors,
  categoryLabels,
  digestSlug,
  journalPosts,
  postBySlug,
  postDate,
} from "../../lib/journal";
import { LatestResults } from "./LatestResults";
import { ResumeStrip } from "./ResumeStrip";
import { ReportFeed } from "./ReportFeed";
import { CoverageChart, ModelDepthChart, PublicationVolume } from "./Charts";
import "./overview.css";

export type OverviewTarget =
  | "observatory"
  | "models"
  | "monitor"
  | "explore"
  | "sources"
  | "journal";

interface Props {
  onNavigate: (view: OverviewTarget) => void;
  onOpenSource: (sourceId: string, metricId?: string) => void;
  onOpenModel: (modelId: string) => void;
  onDomain: (domainId: string) => void;
  onOpenPost: (slug: string) => void;
}

const numericShare = collectionTotals.numeric / collectionTotals.cells;
const numericCells = Math.round(numericShare * 40);
/** A drawn sequence spreads over at most this long, however many marks. */
const SEQUENCE_MS = 300;
const retrieved = collectionTotals.scoresRetrieved;
const retrievedRange =
  retrieved.length > 1
    ? `${shortDate(retrieved[0])} – ${shortDate(retrieved.at(-1), true)}`
    : shortDate(retrieved[0], true);

function Kpis({ onNavigate }: Pick<Props, "onNavigate">) {
  const dated = sourceSummaries.filter((s) => s.source.publishedAt).reverse();
  const first = dated[0]?.source.publishedAt;
  const last = dated.at(-1)?.source.publishedAt;
  const dayOf = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const range = first && last ? dayOf(last) - dayOf(first) || 1 : 1;
  // Publication ticks rise in date order, the whole run bounded in time.
  const tickStep = Math.min(24, SEQUENCE_MS / Math.max(1, dated.length - 1));
  return (
    <div className="ov-kpis" aria-label="Collection totals">
      <button className="ov-kpi" onClick={() => onNavigate("explore")}>
        <span className="ov-kpi-label">
          Benchmark records <ArrowUpRight size={14} aria-hidden="true" />
        </span>
        <CountValue as="strong" value={collectionTotals.records} />
        <span className="ov-kpi-detail">
          {collectionTotals.domains} domains · {collectionTotals.capabilities}{" "}
          capabilities
        </span>
        <span className="ov-kpi-viz ov-kpi-composition" aria-hidden="true">
          {catalogCoverage.map((d) => (
            <i key={d.id} style={{ flexGrow: d.count, background: d.color }} />
          ))}
        </span>
      </button>

      <button className="ov-kpi" onClick={() => onNavigate("models")}>
        <span className="ov-kpi-label">
          Model configurations <ArrowUpRight size={14} aria-hidden="true" />
        </span>
        <CountValue as="strong" value={collectionTotals.models} />
        <span className="ov-kpi-detail">
          from {collectionTotals.providers.length} providers
        </span>
        <span className="ov-kpi-viz ov-kpi-marks" aria-hidden="true">
          {collectionTotals.providers.slice(0, 5).map(({ provider }) => (
            <span key={provider} style={{ color: providerColor(provider) }}>
              <CompanyMark provider={provider} size={16} />
            </span>
          ))}
          {collectionTotals.providers.length > 5 && (
            <small>+{collectionTotals.providers.length - 5}</small>
          )}
        </span>
      </button>

      <button className="ov-kpi" onClick={() => onNavigate("models")}>
        <span className="ov-kpi-label">
          Numeric results <ArrowUpRight size={14} aria-hidden="true" />
        </span>
        <CountValue as="strong" value={collectionTotals.numeric} />
        <span className="ov-kpi-detail">
          of {collectionTotals.cells.toLocaleString("en")} score cells ·{" "}
          {collectionTotals.missing} missing kept explicit
        </span>
        <span className="ov-kpi-viz ov-kpi-cells" aria-hidden="true">
          {/* A unit chart: numeric cells fill in reading order, like the
              count above them, then stop. */}
          {Array.from({ length: 40 }, (_, i) => (
            <i
              key={i}
              className={i < numericCells ? "is-on" : ""}
              style={
                i < numericCells
                  ? ({
                      "--lag": `${Math.round((i / Math.max(1, numericCells - 1)) * SEQUENCE_MS)}ms`,
                    } as CSSProperties)
                  : undefined
              }
            />
          ))}
        </span>
      </button>

      <button className="ov-kpi" onClick={() => onNavigate("sources")}>
        <span className="ov-kpi-label">
          Source reports <ArrowUpRight size={14} aria-hidden="true" />
        </span>
        <CountValue as="strong" value={collectionTotals.sources} />
        <span className="ov-kpi-detail">
          Latest {shortDate(collectionTotals.latestDate, true)} ·{" "}
          {collectionTotals.sources - collectionTotals.datedSources} undated
        </span>
        <span className="ov-kpi-viz ov-kpi-ticks" aria-hidden="true">
          {/* Neutral ticks; amber marks only the newest report. */}
          {dated.map((s, i) => (
            <i
              key={s.source.id}
              className={
                s.source.id === newestSourceId ? "is-newest" : undefined
              }
              style={
                {
                  left: `${((dayOf(s.source.publishedAt!) - dayOf(first!)) / range) * 100}%`,
                  height: `${30 + Math.min(70, (s.cells / 369) * 70)}%`,
                  "--lag": `${Math.round(i * tickStep)}ms`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      </button>
    </div>
  );
}

function JournalTeasers({
  onOpenPost,
  onNavigate,
}: Pick<Props, "onOpenPost" | "onNavigate">) {
  // Where to start, what was released, and the newest report.
  const picks = [
    postBySlug.get("start-here")!,
    postBySlug.get("frontier-release-roundup")!,
    journalPosts.find((p) => p.kind === "digest" && p.summary.cells > 0)!,
  ];
  const more = journalPosts
    .filter((p) => !picks.includes(p) && p.kind === "article")
    .slice(0, 4);
  return (
    <section className="ov-card ov-journal" aria-labelledby="ov-journal-title">
      <header className="ov-card-head">
        <div>
          <h2 id="ov-journal-title">From the Journal</h2>
          <p>Guides, the release roundup and a digest for every report</p>
        </div>
        <button className="ov-link" onClick={() => onNavigate("journal")}>
          All posts <ArrowRight size={15} aria-hidden="true" />
        </button>
      </header>
      <ul className="ov-journal-grid">
        {picks.map((post) => (
          <li key={post.slug}>
            <a
              className="ov-post"
              href={`?view=journal&post=${post.slug}`}
              onClick={(e) => {
                e.preventDefault();
                onOpenPost(post.slug);
              }}
            >
              <span className="ov-post-art">
                <JournalCover post={post} />
              </span>
              {/* An article's typographic cover already prints its category
                  (hidden from assistive technology), so the pill would say it
                  twice; screen readers still hear it once. */}
              {post.kind === "article" ? (
                <span className="sr-only">{categoryLabels[post.category]}</span>
              ) : (
                <span
                  className="ov-post-cat"
                  style={
                    { "--pill": categoryColors[post.category] } as CSSProperties
                  }
                >
                  {categoryLabels[post.category]}
                </span>
              )}
              <strong>{post.title}</strong>
              <small>
                {postDate(post)} · {post.minutes} min read
              </small>
            </a>
          </li>
        ))}
      </ul>
      <ul className="ov-journal-more" aria-label="More from the Journal">
        {more.map((post) => (
          <li key={post.slug}>
            <a
              className="ov-more"
              href={`?view=journal&post=${post.slug}`}
              onClick={(e) => {
                e.preventDefault();
                onOpenPost(post.slug);
              }}
              style={
                { "--pill": categoryColors[post.category] } as CSSProperties
              }
            >
              <i aria-hidden="true" />
              <span>{post.title}</span>
              <small>{post.date ? shortDate(post.date) : "Undated"}</small>
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const shortcuts = [
  {
    view: "observatory" as const,
    icon: Scan,
    title: "Observatory",
    detail: "All 527 records in motion, plus publication strata",
  },
  {
    view: "explore" as const,
    icon: Library,
    title: "Benchmark catalog",
    detail: "Search, filter and compare catalog records",
  },
  {
    view: "monitor" as const,
    icon: Workflow,
    title: "Agent monitor",
    detail: "Plan a task and rehearse every dependency",
  },
];

export function Overview({
  onNavigate,
  onOpenSource,
  onOpenModel,
  onDomain,
  onOpenPost,
}: Props) {
  const openDigest = (sourceId: string) => onOpenPost(digestSlug(sourceId));
  return (
    <div className="ov">
      <ResumeStrip
        onOpenSource={(id) => onOpenSource(id)}
        onOpenModel={onOpenModel}
        onOpenPost={onOpenPost}
      />
      <Kpis onNavigate={onNavigate} />
      <div className="ov-row ov-row-lead">
        <LatestResults onOpenSource={onOpenSource} onOpenDigest={openDigest} />
        <ReportFeed
          onOpenSource={(id) => onOpenSource(id)}
          onOpenDigest={openDigest}
        />
      </div>
      <div className="ov-row ov-row-charts">
        <CoverageChart onDomain={onDomain} />
        <PublicationVolume onOpenSource={(id) => onOpenSource(id)} />
      </div>
      <div className="ov-row ov-row-reading">
        <ModelDepthChart onOpenModel={onOpenModel} />
        <JournalTeasers onOpenPost={onOpenPost} onNavigate={onNavigate} />
      </div>
      <nav className="ov-shortcuts" aria-label="Explore further">
        {shortcuts.map(({ view, icon: Icon, title, detail }) => (
          <button
            key={view}
            className="ov-shortcut"
            onClick={() => onNavigate(view)}
          >
            <span className="ov-shortcut-icon" aria-hidden="true">
              <Icon size={19} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
            <ArrowRight
              size={17}
              aria-hidden="true"
              className="ov-shortcut-go"
            />
          </button>
        ))}
      </nav>
      <p className="ov-footnote">
        <Database size={14} aria-hidden="true" />
        Catalog snapshot {shortDate(collectionTotals.catalogSnapshot, true)} ·
        score reports retrieved {retrievedRange}. Not a live feed: every chart
        links to its exact records, and scores keep their original units.
        <button
          className="ov-link"
          onClick={() => onOpenPost("where-the-scores-come-from")}
        >
          <BookOpenText size={14} aria-hidden="true" /> How we source data
        </button>
      </p>
    </div>
  );
}
