import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  CalendarRange,
  Database,
  Library,
  Scan,
  Share2,
  Workflow,
} from "lucide-react";
import { FrameLine, LcdMeter, PixelNumeral, SectionRail } from "../../cosmic";
import { JournalCover } from "../journal/JournalCover";
import {
  collectionShares,
  collectionTotals,
  frameDay,
  shortDate,
  snapshotThrough,
} from "../../lib/overview";
import {
  categoryColors,
  categoryLabels,
  digestSlug,
  journalPosts,
  postBySlug,
  postDate,
} from "../../lib/journal";
import { prefersReducedMotion } from "../../lib/motion";
import { Hero, fixturePage } from "./Hero";
import { LatestResults } from "./LatestResults";
import { ResumeStrip } from "./ResumeStrip";
import { ReportFeed } from "./ReportFeed";
import { NewestModels } from "./NewestModels";
import { CoverageChart, ModelDepthChart, PublicationVolume } from "./Charts";
import "./overview.css";

export type OverviewTarget =
  | "observatory"
  | "models"
  | "monitor"
  | "explore"
  | "sources"
  | "journal"
  | "lineage"
  | "launches";

interface Props {
  onNavigate: (view: OverviewTarget) => void;
  onOpenSource: (sourceId: string, metricId?: string) => void;
  onOpenModel: (modelId: string) => void;
  onDomain: (domainId: string) => void;
  onOpenPost: (slug: string) => void;
}

const retrieved = collectionTotals.scoresRetrieved;
const retrievedRange =
  retrieved.length > 1
    ? `${shortDate(retrieved[0])} – ${shortDate(retrieved.at(-1), true)}`
    : shortDate(retrieved[0], true);
const en = (n: number) => n.toLocaleString("en");

/**
 * The six places the section rail moves between (SPEC §2.6.17). Each is
 * a real section of this page; a cell's name is the section's heading.
 */
const SECTIONS = [
  { id: "ov-hero", label: "Operator terminal" },
  { id: "ov-totals", label: "Collection totals" },
  { id: "ov-lead", label: "Latest results" },
  { id: "ov-charts", label: "Capability coverage" },
  { id: "ov-reading", label: "Most-reported models" },
  { id: "ov-explore", label: "Explore further" },
];

/**
 * A collection module: a pixel numeral (aria-hidden, with an exact sr twin),
 * its label, a detail line and an LCD meter of one real share, a count of a
 * count with its words beside it (T-3). Each module opens its workspace.
 */
function Kpi({
  label,
  value,
  detail,
  share,
  onOpen,
}: {
  label: string;
  value: number;
  detail: string;
  share: { value: number; max: number; words: string };
  onOpen: () => void;
}) {
  return (
    <button className="ov-kpi cs-bracketed cs-ops cs-dither" onClick={onOpen}>
      <span className="ov-kpi-label">
        {label} <ArrowUpRight size={14} aria-hidden="true" />
      </span>
      <PixelNumeral value={value} className="ov-kpi-numeral" />
      <span className="ov-kpi-detail">{detail}</span>
      <LcdMeter
        className="ov-kpi-meter"
        value={share.value}
        max={share.max}
        words={share.words}
      />
    </button>
  );
}

function Kpis({ onNavigate }: Pick<Props, "onNavigate">) {
  const t = collectionTotals;
  return (
    <section
      className="ov-totals"
      id="ov-totals"
      aria-labelledby="ov-totals-title"
    >
      <header className="ov-section-head">
        <FrameLine
          label={`02 :: COLLECTION TOTALS :: ${t.records} RECORDS :: ${t.sources} REPORTS`}
        />
        <h2
          id="ov-totals-title"
          className="cs-display cs-h2"
          data-cs-heading=""
        >
          Collection totals
        </h2>
      </header>
      <div className="ov-kpis">
        <Kpi
          label="Benchmark records"
          value={t.records}
          detail={`${t.domains} domains · ${t.capabilities} capabilities`}
          share={{
            value: collectionShares.recordsRetrieved,
            max: t.records,
            words: `${en(collectionShares.recordsRetrieved)} of ${en(t.records)} source pages retrieved`,
          }}
          onOpen={() => onNavigate("explore")}
        />
        <Kpi
          label="Model configurations"
          value={t.models}
          detail={`from ${t.providers.length} providers`}
          share={{
            value: collectionShares.modelsWithNumeric,
            max: t.models,
            words: `${collectionShares.modelsWithNumeric} of ${t.models} with a numeric result`,
          }}
          onOpen={() => onNavigate("models")}
        />
        <Kpi
          label="Numeric results"
          value={t.numeric}
          detail={`of ${en(t.cells)} score cells · ${t.missing} missing kept explicit`}
          share={{
            value: t.numeric,
            max: t.cells,
            words: `${en(t.numeric)} of ${en(t.cells)} cells numeric`,
          }}
          onOpen={() => onNavigate("models")}
        />
        <Kpi
          label="Source reports"
          value={t.sources}
          detail={`Latest ${shortDate(t.latestDate, true)} · ${t.sources - t.datedSources} undated`}
          share={{
            value: t.datedSources,
            max: t.sources,
            words: `${t.datedSources} of ${t.sources} reports dated`,
          }}
          onOpen={() => onNavigate("sources")}
        />
      </div>
    </section>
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
    <section
      className="ov-card ov-journal cs-bracketed cs-dither"
      aria-labelledby="ov-journal-title"
    >
      <header className="ov-card-head">
        <div>
          <FrameLine
            className="ov-card-frame"
            label={`JOURNAL :: ${journalPosts.length} POSTS`}
          />
          <h2 id="ov-journal-title" className="cs-display cs-h2">
            From the Journal
          </h2>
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
              className="ov-post cs-bracketed"
              href={`?view=journal&post=${post.slug}`}
              style={
                { "--pill": categoryColors[post.category] } as CSSProperties
              }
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
                <span className="ov-post-cat">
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
    view: "lineage" as const,
    icon: Share2,
    title: "Benchmark graph",
    detail: "Every family under its capability, with versions linked in order",
  },
  {
    view: "launches" as const,
    icon: CalendarRange,
    title: "Model releases",
    detail: "Every model on an API now, newest first, with its price",
  },
  {
    view: "observatory" as const,
    icon: Scan,
    title: "Observatory",
    detail: `All ${collectionTotals.records} records in motion, plus publication strata`,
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

/** Tilt (≤ 7°) and magnetic pull (≤ 6px) for a fine pointer (SPEC §2.4.3). */
const TILT_DEG = 7;
const MAGNET_PX = 6;
const finePointer = () =>
  typeof matchMedia === "function" &&
  matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * The Explore further modules lean toward the pointer and are pulled a few
 * pixels after it, with a spot of light under it: a fine pointer and motion
 * on only, and only while the pointer is over the card. The values are set
 * on the card's own style, so the page never re-renders for them.
 */
function tiltTo(event: ReactPointerEvent<HTMLElement>) {
  const card = event.currentTarget;
  if (event.pointerType !== "mouse" || !finePointer() || prefersReducedMotion())
    return;
  const box = card.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width - 0.5;
  const y = (event.clientY - box.top) / box.height - 0.5;
  card.style.setProperty("--tilt-x", `${(-y * 2 * TILT_DEG).toFixed(2)}deg`);
  card.style.setProperty("--tilt-y", `${(x * 2 * TILT_DEG).toFixed(2)}deg`);
  card.style.setProperty("--pull-x", `${(x * 2 * MAGNET_PX).toFixed(1)}px`);
  card.style.setProperty("--pull-y", `${(y * 2 * MAGNET_PX).toFixed(1)}px`);
  card.style.setProperty("--spot-x", `${Math.round((x + 0.5) * 100)}%`);
  card.style.setProperty("--spot-y", `${Math.round((y + 0.5) * 100)}%`);
  card.style.setProperty("--spot-a", "1");
}
function untilt(event: ReactPointerEvent<HTMLElement>) {
  const card = event.currentTarget;
  for (const name of ["--tilt-x", "--tilt-y", "--pull-x", "--pull-y", "--spot-a"])
    card.style.removeProperty(name);
}

function Shortcuts({ onNavigate }: Pick<Props, "onNavigate">) {
  return (
    <section
      className="ov-explore"
      id="ov-explore"
      aria-labelledby="ov-explore-title"
    >
      <header className="ov-section-head">
        <FrameLine label={`06 :: EXPLORE FURTHER :: ${shortcuts.length} WORKSPACES`} />
        <h2
          id="ov-explore-title"
          className="cs-display cs-h2"
          data-cs-heading=""
        >
          Explore further
        </h2>
      </header>
      <nav className="ov-shortcuts" aria-label="Explore further">
        {shortcuts.map(({ view, icon: Icon, title, detail }) => (
          <button
            key={view}
            className="ov-shortcut cs-bracketed cs-ops"
            data-view={view}
            onClick={() => onNavigate(view)}
            onPointerMove={tiltTo}
            onPointerLeave={untilt}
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
    </section>
  );
}

/**
 * The closing panel: where every figure above comes from, in words, and
 * the two ways on: back to the top of the page, or Search everything.
 */
function Finale({ onOpenPost }: Pick<Props, "onOpenPost">) {
  const toTop = () => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    document
      .querySelector<HTMLElement>(".page-header .page-title")
      ?.focus({ preventScroll: true });
  };
  return (
    <section
      className="ov-finale cs-bracketed"
      aria-labelledby="ov-finale-title"
    >
      <FrameLine
        label={`EOF :: SNAPSHOT ${frameDay(snapshotThrough)} :: ${collectionTotals.records} RECORDS`}
      />
      <h2 id="ov-finale-title" className="cs-display cs-h2">
        Every number has a source
      </h2>
      <p className="ov-footnote">
        <Database size={14} aria-hidden="true" />
        Catalog snapshot {shortDate(collectionTotals.catalogSnapshot, true)} ·
        score reports retrieved {retrievedRange}. Scores are not a live feed:
        every chart links to its exact records and keeps the original units.
        Only the newest models above are live.
      </p>
      <div className="ov-finale-actions">
        <button className="button ov-finale-top" onClick={toTop}>
          Back to top
        </button>
        <button
          className="button ov-finale-search"
          onClick={() =>
            window.dispatchEvent(new CustomEvent("unibench:open-palette"))
          }
        >
          Search everything
        </button>
        <button
          className="ov-link"
          onClick={() => onOpenPost("where-the-scores-come-from")}
        >
          <BookOpenText size={14} aria-hidden="true" /> How we source data
        </button>
      </div>
      <FrameLine label={`END OF OVERVIEW :: ${SECTIONS.length} SECTIONS`} />
    </section>
  );
}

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
      {!fixturePage && (
        <SectionRail sections={SECTIONS} className="ov-rail" />
      )}
      <Hero />
      <ResumeStrip
        onOpenSource={(id) => onOpenSource(id)}
        onOpenModel={onOpenModel}
        onOpenPost={onOpenPost}
      />
      <NewestModels onOpenAll={() => onNavigate("launches")} />
      <Kpis onNavigate={onNavigate} />
      <div className="ov-row ov-row-lead" id="ov-lead">
        <LatestResults onOpenSource={onOpenSource} onOpenDigest={openDigest} />
        <ReportFeed
          onOpenSource={(id) => onOpenSource(id)}
          onOpenDigest={openDigest}
        />
      </div>
      <div className="ov-row ov-row-charts" id="ov-charts">
        <CoverageChart onDomain={onDomain} />
        <PublicationVolume onOpenSource={(id) => onOpenSource(id)} />
      </div>
      <div className="ov-row ov-row-reading" id="ov-reading">
        <ModelDepthChart onOpenModel={onOpenModel} />
        <JournalTeasers onOpenPost={onOpenPost} onNavigate={onNavigate} />
      </div>
      <Shortcuts onNavigate={onNavigate} />
      <Finale onOpenPost={onOpenPost} />
    </div>
  );
}
