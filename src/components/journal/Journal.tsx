import {
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarRange,
  Check,
  Clock3,
  Link2,
  Quote,
  Search,
  X,
} from "lucide-react";
import {
  FrameLine,
  LcdMeter,
  SectionRail,
  TitleCursor,
  useDecode,
  useLongWordGuard,
} from "../../cosmic";
import { CosmicBackdrop } from "../../cosmic/CosmicBackdrop";
import {
  articlePosts,
  categoryColors,
  categoryCounts,
  categoryLabels,
  citation,
  journalFront,
  journalPosts,
  journalRainTokens,
  journalSeries,
  postBySlug,
  journalDate,
  postDay,
  postSearchText,
  relatedPosts,
  reportAspect,
  roundupSections,
  seriesParts,
} from "../../lib/journal";
import type {
  ArticlePost,
  SeriesId,
  JournalCategory,
  JournalLink,
  JournalPost,
} from "../../lib/journal";
import { prefersReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { inApp } from "./FigureChip";
import type { OpenDestination } from "./FigureChip";
import { JournalCover } from "./JournalCover";
import { Markdown, renderInline } from "./Markdown";
import { ReleaseDateline } from "./ReleaseDateline";
import { ReleaseRoundup } from "./ReleaseRoundup";
import { ReportDigest } from "./ReportDigest";
import { ReportMatrix } from "./ReportMatrix";
import { useFlip } from "../../lib/flip";
import type { FlipOptions } from "../../lib/flip";
import "./journal.css";

const FRONT_TITLE = "Notes from the evidence desk";

/**
 * A Journal page's h1 (D-24). The heading itself stays App's focus and
 * view-transition target (titleRef); its words sit in one display-ink span,
 * and that span is what decodes and what the long-word guard sizes. App
 * decodes and guards the shell's own title ("Journal") on the h1, which
 * carries no display ink here, so only the span's frames are ever painted.
 * The text node never changes and the name is the title throughout. The
 * front page is a story hero and decodes on every arrival; an article is a
 * data page and decodes on its first visit in a session.
 */
function JournalTitle({
  title,
  titleRef,
  arrival,
  story = false,
  id,
}: {
  title: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** Names the arrival: a new key replays the decode and the cursor. */
  arrival: string;
  story?: boolean;
  id?: string;
}) {
  const ink = useRef<HTMLSpanElement>(null);
  useDecode(ink, title, arrival, { once: story ? "always" : "session" });
  useLongWordGuard(ink, title);
  return (
    <h1
      id={id}
      ref={titleRef}
      tabIndex={-1}
      className={`page-title jr-title${story ? " is-story" : ""}`}
      aria-label={title}
    >
      <span ref={ink} className="jr-title-ink cs-display">
        {title}
        <TitleCursor key={arrival} />
      </span>
    </h1>
  );
}

interface Props {
  slug: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** `shared`: the clicked title, which flies into the article's heading. */
  onOpenPost: (slug: string, shared?: HTMLElement | null) => void;
  onNavigate: (view: JournalLink["view"]) => void;
  onOpenSource: (sourceId: string, metricId?: string) => void;
  onOpenModel: (modelId: string) => void;
  onOpen: OpenDestination;
}

const filterLabels: Record<JournalCategory, string> = {
  guide: "Guides",
  methodology: "Methodology",
  data: "Data",
  design: "Design",
  news: "News",
  digest: "Report digests",
};

/** A filtered grid fades in at most this many new cards; the rest appear. */
const ENTER_CAP = 8;
/*
 * A filtered grid keeps each post's identity: a card that stays glides
 * from where it is drawn to its new place with the individual `translate`.
 * New cards fade in on their own (JournalIndex), so none fades here. Cards
 * off screen at both ends snap, and above 80 travelling cards the change
 * applies at once.
 */
const GRID_CARDS: FlipOptions = {
  property: "translate",
  maxMoving: 80,
  enter: false,
};

/* Posts a reader has finished, remembered in this browser only. */
const READ_KEY = "unibench-journal-read";
function readPosts() {
  try {
    const stored = JSON.parse(localStorage.getItem(READ_KEY) || "[]");
    return new Set<string>(
      Array.isArray(stored)
        ? stored.filter(
            (slug): slug is string =>
              typeof slug === "string" && postBySlug.has(slug),
          )
        : [],
    );
  } catch {
    return new Set<string>();
  }
}
function markRead(slug: string) {
  try {
    const read = readPosts();
    if (read.has(slug)) return;
    read.add(slug);
    localStorage.setItem(READ_KEY, JSON.stringify([...read]));
  } catch {
    /* Reading still works without storage. */
  }
}

export function Journal(props: Props) {
  const post = postBySlug.get(props.slug);
  return post ? (
    <JournalArticle {...props} post={post} />
  ) : (
    <JournalIndex {...props} />
  );
}

function CategoryPill({ post }: { post: JournalPost }) {
  return (
    <span
      className="jr-pill"
      style={{ "--pill": categoryColors[post.category] } as CSSProperties}
    >
      {categoryLabels[post.category]}
    </span>
  );
}

function PostMeta({
  post,
  read,
  readId,
}: {
  post: JournalPost;
  read?: boolean;
  /** Lets a card's link describe itself as read. */
  readId?: string;
}) {
  return (
    <span className="jr-meta">
      <time dateTime={post.date || undefined}>{journalDate(post)}</time>
      <span aria-hidden="true">·</span>
      <span>
        <Clock3 size={13} aria-hidden="true" /> {post.minutes} min read
      </span>
      {read && (
        <span className="jr-read-badge" id={readId}>
          <Check size={13} aria-hidden="true" /> Read
        </span>
      )}
    </span>
  );
}

type OpenPost = (slug: string, shared?: HTMLElement | null) => void;

/**
 * A post link that stays a real link for new tabs and copying. It is named
 * by its title and described by its dek (not the whole card read aloud),
 * and the clicked title flies into the article's heading: it is the same
 * words, now the page's h1 (App's view transition, `page-title`).
 */
function PostLink({
  post,
  className,
  onOpenPost,
  labelledBy,
  describedBy,
  children,
}: {
  post: JournalPost;
  className: string;
  onOpenPost: OpenPost;
  labelledBy?: string;
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      data-post={post.slug}
      href={`?view=journal&post=${post.slug}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={(e) => {
        if (!inApp(e)) return;
        e.preventDefault();
        onOpenPost(
          post.slug,
          e.currentTarget.querySelector<HTMLElement>("[data-post-title]"),
        );
      }}
    >
      {children}
    </a>
  );
}

function PostCard({
  post,
  read,
  onOpenPost,
}: {
  post: JournalPost;
  read: boolean;
  onOpenPost: OpenPost;
}) {
  const id = useId();
  return (
    <PostLink
      post={post}
      className="jr-card cs-bracketed"
      onOpenPost={onOpenPost}
      labelledBy={`${id}-t`}
      describedBy={`${id}-d${read ? ` ${id}-r` : ""}`}
    >
      <div className="jr-card-art">
        <JournalCover post={post} />
      </div>
      <div className="jr-card-body">
        {/* An article's cover already names its category. */}
        {post.kind !== "article" && <CategoryPill post={post} />}
        <h3 id={`${id}-t`} data-post-title="">
          {post.title}
        </h3>
        <p id={`${id}-d`}>{post.dek}</p>
        <PostMeta post={post} read={read} readId={`${id}-r`} />
      </div>
    </PostLink>
  );
}

function JournalIndex({ titleRef, onOpenPost, onNavigate }: Props) {
  const [category, setCategory] = useState<JournalCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [read] = useState(readPosts);
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const filtered = useMemo(
    () =>
      journalPosts.filter(
        (p) =>
          (category === "all" || p.category === category) &&
          (!deferred || postSearchText(p).includes(deferred)),
      ),
    [category, deferred],
  );
  const front = category === "all" && !deferred;
  const latest = journalPosts[0];
  // One indicator travels between categories, and a filtered grid keeps
  // each post's identity: cards that stay glide to their new place (matched
  // by slug), new ones fade in (below), and a big change simply snaps.
  const filtersRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  useSlidingIndicator(filtersRef, 'button[aria-pressed="true"]', category);
  useFlip(gridRef, `${category}|${deferred}`, GRID_CARDS);

  // Cards new to the grid fade in (opacity only, --motion-disclose) while
  // the ones that stay glide; only the first few on screen, so a big
  // change never becomes a slow parade, and a card off screen just appears.
  const shown = useRef<{ grid: HTMLUListElement | null; slugs: Set<string> }>({
    grid: null,
    slugs: new Set(),
  });
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const before = shown.current.grid === grid ? shown.current.slugs : null;
    shown.current = {
      grid,
      slugs: new Set(grid ? filtered.map((p) => p.slug) : []),
    };
    if (!grid || prefersReducedMotion()) return;
    let entering = 0;
    for (const card of grid.querySelectorAll<HTMLElement>(
      ":scope > li[data-flip]",
    )) {
      if (before?.has(card.dataset.flip!)) continue;
      const box = card.getBoundingClientRect();
      if (box.bottom < 0 || box.top > window.innerHeight) continue;
      if (entering++ >= ENTER_CAP) break;
      card.classList.add("jr-enter");
    }
  }, [filtered]);

  return (
    <div className="jr jr-index">
      {/* The masthead is the Journal's story band: the cipher rain spells
          only the category names below (journalRainTokens), the frame line
          counts the posts the issue strip counts in words, and every block
          of copy is a rect the rain gives way to. */}
      <header className="jr-masthead" data-cs-scene="">
        {/* The 2D field's cipher rain (U2): its chunk loads only here and
            on the other story bands, and it settles 8 s after the last
            input; under reduced motion it draws one still frame. */}
        <CosmicBackdrop
          variant="field"
          rainTokens={journalRainTokens}
          release
          className="jr-backdrop"
        />
        <FrameLine
          className="jr-masthead-frame"
          label={`UNIBENCH JOURNAL :: ${journalPosts.length} POSTS`}
          typeOn
        />
        <span className="jr-kicker" data-fx-exclude="">
          UniBench Journal
        </span>
        <div className="jr-masthead-title" data-fx-exclude="">
          <JournalTitle
            title={FRONT_TITLE}
            titleRef={titleRef}
            arrival="journal"
            story
          />
        </div>
        <p data-fx-exclude="">
          Essays on reading benchmark evidence, a roundup of frontier releases
          and a digest for every imported report — written from the same
          snapshot you explore in the dashboard.
        </p>
        <dl className="jr-issue" data-fx-exclude="">
          <div>
            <dt>Posts</dt>
            <dd>{journalPosts.length}</dd>
          </div>
          <div>
            <dt>Essays & guides</dt>
            <dd>{articlePosts.length}</dd>
          </div>
          <div>
            <dt>Report digests</dt>
            <dd>{journalPosts.filter((p) => p.kind === "digest").length}</dd>
          </div>
          <div>
            <dt>Latest post</dt>
            <dd>
              <time dateTime={latest.date || undefined}>
                {journalDate(latest)}
              </time>
            </dd>
          </div>
        </dl>
      </header>

      <div className="jr-toolbar">
        <div
          className="jr-filters has-sliding-indicator"
          ref={filtersRef}
          role="group"
          aria-label="Filter posts by category"
        >
          <button
            aria-pressed={category === "all"}
            onClick={() => setCategory("all")}
          >
            All <small>{journalPosts.length}</small>
          </button>
          {categoryCounts.map(({ category: c, count }) => (
            <button
              key={c}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              style={{ "--pill": categoryColors[c] } as CSSProperties}
            >
              <i aria-hidden="true" />
              {filterLabels[c]} <small>{count}</small>
            </button>
          ))}
        </div>
        <label className="jr-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search the journal"
            placeholder="Search posts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              aria-label="Clear journal search"
              onClick={() => setQuery("")}
            >
              <X size={14} />
            </button>
          )}
        </label>
      </div>

      {front ? (
        <JournalFront
          read={read}
          onOpenPost={onOpenPost}
          onNavigate={onNavigate}
        />
      ) : filtered.length ? (
        <ul
          className="jr-grid"
          ref={gridRef}
          aria-label={`${filtered.length} posts`}
        >
          {filtered.map((p) => (
            <li key={p.slug} data-flip={p.slug}>
              <PostCard
                post={p}
                read={read.has(p.slug)}
                onOpenPost={onOpenPost}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="jr-empty">
          <h2>No posts match “{query}”</h2>
          <button
            className="button"
            onClick={() => {
              setQuery("");
              setCategory("all");
            }}
          >
            Show all posts
          </button>
        </div>
      )}
    </div>
  );
}

function JournalFront({
  read,
  onOpenPost,
  onNavigate,
}: {
  read: Set<string>;
  onOpenPost: OpenPost;
  onNavigate: Props["onNavigate"];
}) {
  const { lead, briefs, path, pulse, essays, desk } = useMemo(journalFront, []);
  return (
    <>
      <section className="jr-front" aria-label="Lead stories">
        <div className="jr-lead">
          <LeadStory
            post={lead}
            read={read.has(lead.slug)}
            onOpenPost={onOpenPost}
          />
          {/* The roundup is drawn from the release registry; every sourced
              release, dated or not, lives on Model releases. A sibling of
              the story's link, never inside it. */}
          {lead.kind === "roundup" && (
            <a
              className="jr-lead-releases button"
              href="/dashboard?view=launches"
              onClick={(e) => {
                if (!inApp(e)) return;
                e.preventDefault();
                onNavigate("launches");
              }}
            >
              <CalendarRange size={16} aria-hidden="true" />
              Model releases
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          )}
        </div>
        <div className="jr-briefs">
          {briefs.map((post) => (
            <Brief
              key={post.slug}
              post={post}
              read={read.has(post.slug)}
              onOpenPost={onOpenPost}
            />
          ))}
        </div>
      </section>

      <SeriesPath
        id="start-here"
        chapter="01"
        posts={path}
        read={read}
        onOpenPost={onOpenPost}
      />

      <section
        className="jr-essays cs-dither"
        aria-labelledby="jr-essays-title"
      >
        <div className="jr-section-head">
          <div>
            <FrameLine
              className="jr-section-frame"
              label="02 :: ESSAYS AND FIELD NOTES"
            />
            <h2
              id="jr-essays-title"
              className="cs-display cs-h2"
              data-cs-heading=""
            >
              Essays and field notes
            </h2>
            <p>
              Methodology, data provenance and design — the reasoning behind
              every screen.
            </p>
          </div>
        </div>
        <ul className="jr-grid" aria-label={`${essays.length} essays`}>
          {essays.map((p) => (
            <li key={p.slug}>
              <PostCard
                post={p}
                read={read.has(p.slug)}
                onOpenPost={onOpenPost}
              />
            </li>
          ))}
        </ul>
      </section>

      <SeriesPath
        id="inside-pulse"
        chapter="03"
        posts={pulse}
        read={read}
        onOpenPost={onOpenPost}
      />

      <section className="jr-desk cs-dither" aria-labelledby="jr-desk-title">
        <div className="jr-section-head">
          <div>
            <FrameLine className="jr-section-frame" label="04 :: REPORT DESK" />
            <h2
              id="jr-desk-title"
              className="cs-display cs-h2"
              data-cs-heading=""
            >
              Report desk
            </h2>
            <p>
              A generated digest for every other imported report, newest first.
              Each cover is its report: one square per score cell, drawn by what
              the report printed.
            </p>
          </div>
        </div>
        {/* The desk reads as a table: a head band names the columns, and
            each row is one digest's link. The band repeats words the rows
            already carry, so it is hidden from assistive technology. */}
        <div className="jr-desk-head" aria-hidden="true">
          <span>Report</span>
          <span>Published</span>
        </div>
        <ol className="jr-desk-list">
          {desk.map((post) => (
            <DeskRow
              key={post.slug}
              post={post}
              read={read.has(post.slug)}
              onOpenPost={onOpenPost}
            />
          ))}
        </ol>
      </section>
    </>
  );
}

/**
 * The lead story: the release roundup under its own dateline. The figure
 * sits on a plate; the headline, set as a kicker-size poster, crosses the
 * plate's bottom seam into the story, over a band the plate keeps empty
 * for it, so the headline only ever overlaps ground.
 */
function LeadStory({
  post,
  read,
  onOpenPost,
}: {
  post: JournalPost;
  read: boolean;
  onOpenPost: OpenPost;
}) {
  const id = useId();
  return (
    <PostLink
      post={post}
      className="jr-featured cs-bracketed"
      onOpenPost={onOpenPost}
      labelledBy={`${id}-t`}
      describedBy={`${id}-d${read ? ` ${id}-r` : ""}`}
    >
      <div className="jr-featured-art">
        <span className="jr-featured-kicker">
          <span className="jr-kicker">Lead story</span>
          <CategoryPill post={post} />
        </span>
        {post.kind === "roundup" ? (
          <ReleaseDateline releases={post.releases} variant="lead" />
        ) : (
          <JournalCover post={post} />
        )}
      </div>
      <div className="jr-featured-body">
        <h2 id={`${id}-t`} data-post-title="" className="cs-display cs-h2">
          <KeepRanges text={post.title} />
        </h2>
        <p id={`${id}-d`}>{post.dek}</p>
        <PostMeta post={post} read={read} readId={`${id}-r`} />
        <span className="jr-read">
          Read the roundup <ArrowRight size={16} aria-hidden="true" />
        </span>
      </div>
    </PostLink>
  );
}

/**
 * A title whose date ranges break as a whole ("June–September" never
 * splits after its dash). The range is wrapped in a no-wrap span rather
 * than joined with invisible characters, so the accessible name and any
 * copied text stay exactly the title.
 */
function KeepRanges({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\S+–\S+)/).map((part, i) =>
        i % 2 ? (
          <span key={i} className="jr-nowrap">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

function Brief({
  post,
  read,
  onOpenPost,
}: {
  post: JournalPost;
  read: boolean;
  onOpenPost: OpenPost;
}) {
  const id = useId();
  // A report's brief takes the report's own shape, between 2:1 and the
  // usual 16:5, so its cells are drawn as large as the frame allows.
  const aspect =
    post.kind === "digest" && post.summary.cells > 0
      ? reportAspect(post.summary.source.id, 2, 16 / 5)
      : null;
  return (
    <PostLink
      post={post}
      className="jr-brief cs-bracketed"
      onOpenPost={onOpenPost}
      labelledBy={`${id}-t`}
      describedBy={`${id}-d${read ? ` ${id}-r` : ""}`}
    >
      <span
        className="jr-brief-art"
        style={aspect ? { aspectRatio: String(aspect) } : undefined}
      >
        <JournalCover post={post} variant="thumb" />
      </span>
      <span className="jr-brief-kicker">
        {/* Why the brief sits beside the lead: the newest report, the
            newest changes. The cover already names it a changelog. */}
        {post.kind === "digest" ? "Latest report" : "Latest changes"}
      </span>
      <h3 id={`${id}-t`} data-post-title="">
        {post.title}
      </h3>
      <p id={`${id}-d`}>{post.dek}</p>
      <PostMeta post={post} read={read} readId={`${id}-r`} />
    </PostLink>
  );
}

function DeskRow({
  post,
  read,
  onOpenPost,
}: {
  post: JournalPost;
  read: boolean;
  onOpenPost: OpenPost;
}) {
  const id = useId();
  return (
    <li>
      <PostLink
        post={post}
        className="jr-row"
        onOpenPost={onOpenPost}
        labelledBy={`${id}-t`}
        describedBy={`${id}-d${read ? ` ${id}-r` : ""}`}
      >
        <span className="jr-row-art">
          <JournalCover post={post} variant="thumb" />
        </span>
        <span className="jr-row-main">
          <strong id={`${id}-t`} data-post-title="">
            {post.title}
          </strong>
          <small id={`${id}-d`}>{post.dek}</small>
        </span>
        <span className="jr-row-date">
          {post.date ? postDay(post.date) : "Undated"}
          {read && (
            <span className="jr-row-read">
              <Check size={14} aria-hidden="true" />
              <span className="sr-only" id={`${id}-r`}>
                Read
              </span>
            </span>
          )}
        </span>
        <ArrowRight size={16} className="jr-row-go" aria-hidden="true" />
      </PostLink>
    </li>
  );
}

function JournalArticle({
  post,
  titleRef,
  onOpenPost,
  onNavigate,
  onOpenSource,
  onOpenModel,
  onOpen,
}: Props & { post: JournalPost }) {
  const articleRef = useRef<HTMLElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const tocRef = useRef<HTMLOListElement>(null);
  const [activeHeading, setActiveHeading] = useState("");
  const [copied, setCopied] = useState<"" | "link" | "citation">("");
  const [read] = useState(readPosts);
  const headings = useMemo(
    () =>
      post.kind === "article"
        ? post.document.blocks.flatMap((b) =>
            b.type === "heading" && b.level === 2
              ? [{ id: b.id, text: b.text }]
              : [],
          )
        : post.kind === "roundup"
          ? roundupSections(post).map((s) => ({ id: s.id, text: s.title }))
          : post.summary.cells
            ? [
                { id: "models-in-this-report", text: "Models in this report" },
                {
                  id: "best-reported-results",
                  text: "Best reported result per evaluation",
                },
              ]
            : [],
    [post],
  );
  const railSections = useMemo(
    () => headings.map((h) => ({ id: h.id, label: h.text })),
    [headings],
  );
  const index = journalPosts.indexOf(post);
  const newer = journalPosts[index - 1];
  const older = journalPosts[index + 1];
  const related = useMemo(() => relatedPosts(post), [post]);
  const series =
    post.kind === "article" && post.series
      ? {
          ...journalSeries[post.series.id],
          part: post.series.part,
          parts: seriesParts(post.series.id),
        }
      : null;
  const nextInSeries = series?.parts.find(
    (p) => p.series!.part === series.part + 1,
  );

  // Reading progress follows the scroll directly, once per frame at most.
  // It is written to the bar itself rather than through React state, so
  // scrolling never re-renders the article; only a change of section does.
  useEffect(() => {
    let finished = false;
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = articleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      const value = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      const bar = progressRef.current;
      if (bar) {
        bar.style.setProperty("--read", value.toFixed(4));
        bar.setAttribute("aria-valuenow", String(Math.round(value * 100)));
      }
      if (value > 0.92 && !finished) {
        finished = true;
        markRead(post.slug);
      }
      let current = "";
      for (const h of headings) {
        const node = document.getElementById(h.id);
        if (node && node.getBoundingClientRect().top < 140) current = h.id;
      }
      setActiveHeading(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [headings, post]);

  // One marker travels down the contents as the reader moves between
  // sections, instead of each entry lighting up on its own.
  useSlidingIndicator(tocRef, 'a[aria-current="location"]', activeHeading);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const jump = (id: string) => {
    const node = document.getElementById(id);
    if (!node) return;
    node.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    node.focus({ preventScroll: true });
  };

  const copy = async (what: "link" | "citation") => {
    try {
      await navigator.clipboard.writeText(
        what === "link"
          ? window.location.href
          : citation(post, window.location.href),
      );
      setCopied(what);
    } catch {
      setCopied("");
    }
  };

  const nav = { onOpenPost, onOpen };

  return (
    <div className="jr jr-reader">
      <div
        className="jr-progress"
        ref={progressRef}
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
      >
        <i />
      </div>

      <nav className="jr-crumbs" aria-label="Journal">
        <button className="jr-back" onClick={() => onOpenPost("")}>
          <ArrowLeft size={16} aria-hidden="true" /> Journal
        </button>
        <span aria-hidden="true">/</span>
        <span>{categoryLabels[post.category]}</span>
      </nav>

      <article
        className="jr-article"
        ref={articleRef}
        aria-labelledby="jr-title"
      >
        <header className="jr-article-head">
          <FrameLine
            className="jr-article-frame"
            label={`UNIBENCH JOURNAL :: ${categoryLabels[post.category]} :: ${post.date ? postDay(post.date) : "UNDATED"}`}
            typeOn
          />
          <div className="jr-head-tags">
            <CategoryPill post={post} />
            {series && (
              <span className="jr-series-tag">
                {series.title} · Part {series.part} of {series.parts.length}
              </span>
            )}
          </div>
          <JournalTitle
            id="jr-title"
            title={post.title}
            titleRef={titleRef}
            arrival={`journal:${post.slug}`}
          />
          <p className="jr-dek">{post.dek}</p>
          <div className="jr-byline">
            <PostMeta post={post} />
            {post.updated && (
              <span className="jr-updated">
                Updated{" "}
                <time dateTime={post.updated}>{postDay(post.updated)}</time>
              </span>
            )}
            <span
              className={`jr-byline-source ${post.kind === "article" && post.origin === "docs" ? "" : "is-desk"}`}
            >
              {post.kind === "article"
                ? post.origin === "essay"
                  ? "UniBench Journal"
                  : post.file
                : post.kind === "roundup"
                  ? "Generated from the release registry"
                  : "Generated from the acquired snapshot"}
            </span>
            <span className="jr-actions">
              <button
                className="jr-copy cs-bracketed"
                onClick={() => copy("link")}
                aria-live="polite"
              >
                <Link2 size={14} aria-hidden="true" />
                {copied === "link" ? "Link copied" : "Copy link"}
              </button>
              <button
                className="jr-copy cs-bracketed"
                onClick={() => copy("citation")}
                aria-live="polite"
              >
                <Quote size={14} aria-hidden="true" />
                {copied === "citation" ? "Citation copied" : "Cite"}
              </button>
            </span>
          </div>
          {headings.length > 1 && (
            <CompactContents headings={headings} onJump={jump} />
          )}
          {/* One fuel cell per section, filled as the reader passes it: a
              row of cells under the byline while the contents are folded
              away; beside the contents (below) once they stand open. One
              of the two is shown at any width. */}
          {headings.length > 1 && (
            <SectionRail
              className="jr-section-rail jr-head-rail"
              sections={railSections}
            />
          )}
        </header>

        {/* The post's evidence, labelled, at its real size: the roundup's
            release dateline, or the digest's report matrix. Articles have
            no cells of their own and draw none. */}
        {post.kind === "roundup" && (
          <ReleaseDateline releases={post.releases} variant="banner" />
        )}
        {post.kind === "digest" && post.summary.cells > 0 && (
          <ReportMatrix summary={post.summary} />
        )}

        <div className="jr-layout">
          {/* An article's body is running prose, set in Inter (.cs-prose,
              D-3); a digest or the roundup is generated data and stays in
              the instrument's mono. */}
          <div
            className={`jr-prose${post.kind === "article" ? " cs-prose" : ""}`}
          >
            {post.kind === "article" && post.points.length > 0 && (
              <aside className="jr-points" aria-labelledby="jr-points-title">
                <span id="jr-points-title">Key points</span>
                <ul>
                  {post.points.map((point, i) => (
                    <li key={i}>{renderInline(point, nav)}</li>
                  ))}
                </ul>
              </aside>
            )}

            {post.kind === "article" ? (
              <Markdown blocks={post.document.blocks} {...nav} />
            ) : post.kind === "roundup" ? (
              <ReleaseRoundup
                post={post}
                onOpen={onOpen}
                onOpenModel={onOpenModel}
              />
            ) : (
              <ReportDigest
                summary={post.summary}
                onOpenSource={onOpenSource}
              />
            )}

            {series && (
              <SeriesBox
                series={series}
                current={post as ArticlePost}
                next={nextInSeries}
                read={read}
                onOpenPost={onOpenPost}
              />
            )}

            {post.related.length > 0 && (
              <div className="jr-related">
                <span>Continue in UniBench</span>
                <div>
                  {post.related.map((link) => (
                    <button
                      key={link.label}
                      className="button"
                      onClick={() =>
                        post.kind === "digest" && link.view === "models"
                          ? onOpenSource(post.summary.source.id)
                          : link.hash
                            ? onOpen({
                                view: link.view,
                                label: link.label,
                                hash: link.hash,
                              })
                            : onNavigate(link.view)
                      }
                    >
                      {link.label} <ArrowUpRight size={15} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {headings.length > 1 && (
            <div className="jr-toc-col">
              <aside className="jr-toc" aria-label="On this page">
                <span>On this page</span>
                <ol className="has-sliding-indicator" ref={tocRef}>
                  {headings.map((h) => (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        aria-current={
                          activeHeading === h.id ? "location" : undefined
                        }
                        onClick={(e) => {
                          e.preventDefault();
                          jump(h.id);
                        }}
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </aside>
              {/* The section rail stands beside the contents, outside their
                region, so the contents keep exactly their own links. */}
              <SectionRail
                className="jr-section-rail jr-toc-rail"
                sections={railSections}
              />
            </div>
          )}
        </div>
      </article>

      {related.length > 0 && (
        <section className="jr-more" aria-labelledby="jr-more-title">
          <h2
            id="jr-more-title"
            className="cs-display cs-h2"
            data-cs-heading=""
          >
            Keep reading
          </h2>
          <ul className="jr-grid">
            {related.map((p) => (
              <li key={p.slug}>
                <PostCard
                  post={p}
                  read={read.has(p.slug)}
                  onOpenPost={onOpenPost}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav className="jr-pager" aria-label="More posts">
        {newer ? (
          <button
            onClick={(e) =>
              onOpenPost(newer.slug, e.currentTarget.querySelector("strong"))
            }
          >
            <small>
              <ArrowLeft size={14} aria-hidden="true" /> Newer
            </small>
            <strong>{newer.title}</strong>
          </button>
        ) : (
          <span />
        )}
        {older && (
          <button
            className="is-next"
            onClick={(e) =>
              onOpenPost(older.slug, e.currentTarget.querySelector("strong"))
            }
          >
            <small>
              Older <ArrowRight size={14} aria-hidden="true" />
            </small>
            <strong>{older.title}</strong>
          </button>
        )}
      </nav>
    </div>
  );
}

/**
 * The article's contents below 1,040px, where the sticky "On this page"
 * rail has no room: a disclosure under the byline. An entry moves focus to
 * its section heading, as the rail's do, and closes the disclosure behind
 * it. It is not a landmark; the rail stays the one complementary region.
 */
function CompactContents({
  headings,
  onJump,
}: {
  headings: { id: string; text: string }[];
  onJump: (id: string) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details className="jr-toc-compact" ref={ref}>
      <summary>On this page · {headings.length} sections</summary>
      <ol>
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              onClick={(e) => {
                e.preventDefault();
                if (ref.current) ref.current.open = false;
                onJump(h.id);
              }}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** A numbered series with read progress; the next unread part is marked. */
function SeriesPath({
  id,
  chapter,
  posts,
  read,
  onOpenPost,
}: {
  id: SeriesId;
  /** The section's number on the front page, for its frame line. */
  chapter: string;
  posts: ArticlePost[];
  read: Set<string>;
  onOpenPost: OpenPost;
}) {
  const series = journalSeries[id];
  const done = posts.filter((p) => read.has(p.slug)).length;
  const next = posts.find((p) => !read.has(p.slug));
  const parts =
    ["two", "three", "four", "five", "six", "seven", "eight", "nine"][
      posts.length - 2
    ] ?? posts.length;
  // "An eight-part series", "a six-part series".
  const article = /^(eight|eleven|8|11|18)\b/.test(String(parts)) ? "An" : "A";
  return (
    <section
      className={`jr-path jr-path-${id} cs-dither`}
      aria-labelledby={`jr-path-${id}`}
    >
      <div className="jr-section-head">
        <div>
          <FrameLine
            className="jr-section-frame"
            label={`${chapter} :: ${series.title}`}
          />
          <span className="jr-kicker">
            {article} {parts}-part series
          </span>
          <h2
            id={`jr-path-${id}`}
            className="cs-display cs-h2"
            data-cs-heading=""
          >
            {series.title}
          </h2>
          <p>{series.dek}</p>
        </div>
        {/* Read parts as a fuel cell: a count of this browser's reading,
            always with its words, never a share. */}
        <span className="jr-path-progress" aria-live="polite">
          <LcdMeter
            className="jr-path-meter"
            value={done}
            max={posts.length}
            words={
              done === posts.length
                ? "Series complete"
                : `${done} of ${posts.length} read`
            }
          />
        </span>
      </div>
      <ol className="jr-steps">
        {posts.map((post, i) => (
          <SeriesStep
            key={post.slug}
            post={post}
            number={i + 1}
            read={read.has(post.slug)}
            next={post === next}
            onOpenPost={onOpenPost}
          />
        ))}
      </ol>
    </section>
  );
}

function SeriesStep({
  post,
  number,
  read,
  next,
  onOpenPost,
}: {
  post: ArticlePost;
  number: number;
  read: boolean;
  next: boolean;
  onOpenPost: OpenPost;
}) {
  const id = useId();
  return (
    <li>
      <PostLink
        post={post}
        className={`jr-step cs-bracketed ${read ? "is-read" : ""} ${next ? "is-next" : ""}`}
        onOpenPost={onOpenPost}
        labelledBy={`${id}-t`}
        describedBy={`${id}-n ${id}-d`}
      >
        <span className="jr-step-top">
          <span className="jr-step-n" aria-hidden="true">
            {read ? <Check size={16} /> : number}
          </span>
          {/* The next unread part says so in words, not in a colour. */}
          <span className="jr-step-state" id={`${id}-n`}>
            {read ? "Read" : next ? "Next" : ""}
          </span>
        </span>
        <span className="jr-step-body">
          <h3 id={`${id}-t`} data-post-title="">
            {post.title}
          </h3>
          <p id={`${id}-d`}>{post.dek}</p>
          <PostMeta post={post} />
        </span>
      </PostLink>
    </li>
  );
}

function SeriesBox({
  series,
  current,
  next,
  read,
  onOpenPost,
}: {
  series: { title: string; dek: string; parts: ArticlePost[] };
  current: ArticlePost;
  next: ArticlePost | undefined;
  read: Set<string>;
  onOpenPost: OpenPost;
}) {
  return (
    <nav className="jr-series" aria-labelledby="jr-series-title">
      <div className="jr-series-head">
        <span className="jr-kicker">Series</span>
        <h2 id="jr-series-title" className="cs-display cs-h2">
          {series.title}
        </h2>
        <p>{series.dek}</p>
      </div>
      <ol>
        {series.parts.map((part) => (
          <li key={part.slug}>
            {part === current ? (
              <span className="jr-series-part is-current" aria-current="page">
                <b>{part.series!.part}</b>
                {part.title}
              </span>
            ) : (
              <PostLink
                post={part}
                className="jr-series-part"
                onOpenPost={onOpenPost}
              >
                <b>
                  {read.has(part.slug) ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      <span className="sr-only">Read:</span>
                    </>
                  ) : (
                    part.series!.part
                  )}
                </b>
                <span data-post-title="">{part.title}</span>
              </PostLink>
            )}
          </li>
        ))}
      </ol>
      {next && (
        <button
          className="button primary"
          onClick={() => onOpenPost(next.slug)}
        >
          Next: {next.title} <ArrowRight size={15} aria-hidden="true" />
        </button>
      )}
    </nav>
  );
}
