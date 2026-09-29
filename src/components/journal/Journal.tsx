import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Link2,
  Quote,
  Search,
  X,
} from "lucide-react";
import {
  articlePosts,
  categoryColors,
  categoryCounts,
  categoryLabels,
  citation,
  journalFront,
  journalPosts,
  journalSeries,
  postBySlug,
  postDate,
  postSearchText,
  relatedPosts,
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
import { shortDate } from "../../lib/overview";
import { inApp } from "./FigureChip";
import type { OpenDestination } from "./FigureChip";
import { JournalCover } from "./JournalCover";
import { Markdown, renderInline } from "./Markdown";
import { ReleaseRoundup } from "./ReleaseRoundup";
import { ReportDigest } from "./ReportDigest";
import { useFlip } from "../../lib/flip";
import type { FlipOptions } from "../../lib/flip";
import "./journal.css";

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

/** Cards cascade in for the first few, then arrive together. */
const STAGGER_CARDS = 8;
const cardLag = (i: number) => ({
  animationDelay: `${Math.min(i, STAGGER_CARDS) * 35}ms`,
});
/*
 * A filtered grid keeps each post's identity: a card that stays glides
 * from where it is drawn to its new place with the individual `translate`,
 * so its hover lift and entrance still compose; cards keep their own
 * entrance, so none fades in here. Cards off screen at both ends snap, and
 * above 80 travelling cards the change applies at once.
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

function PostMeta({ post, read }: { post: JournalPost; read?: boolean }) {
  return (
    <span className="jr-meta">
      <time dateTime={post.date || undefined}>{postDate(post)}</time>
      <span aria-hidden="true">·</span>
      <span>
        <Clock3 size={13} aria-hidden="true" /> {post.minutes} min read
      </span>
      {read && (
        <span className="jr-read-badge">
          <Check size={13} aria-hidden="true" /> Read
        </span>
      )}
    </span>
  );
}

/** A post link that stays a real link for new tabs and copying. */
function PostLink({
  post,
  className,
  onOpenPost,
  children,
}: {
  post: JournalPost;
  className: string;
  onOpenPost: (slug: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      data-post={post.slug}
      href={`?view=journal&post=${post.slug}`}
      onClick={(e) => {
        if (!inApp(e)) return;
        e.preventDefault();
        onOpenPost(post.slug);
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
  onOpenPost: (slug: string) => void;
}) {
  return (
    <PostLink post={post} className="jr-card" onOpenPost={onOpenPost}>
      <div className="jr-card-art">
        <JournalCover post={post} />
      </div>
      <div className="jr-card-body">
        <CategoryPill post={post} />
        <h3>{post.title}</h3>
        <p>{post.dek}</p>
        <PostMeta post={post} read={read} />
      </div>
    </PostLink>
  );
}

function JournalIndex({ titleRef, onOpenPost }: Props) {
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
  // by slug), new ones rise in, and a big change simply snaps.
  const filtersRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  useSlidingIndicator(filtersRef, 'button[aria-pressed="true"]', category);
  useFlip(gridRef, `${category}|${deferred}`, GRID_CARDS);

  return (
    <div className="jr jr-index">
      <header className="jr-masthead">
        <span className="jr-kicker">UniBench Journal</span>
        <h1 ref={titleRef} tabIndex={-1} className="page-title">
          Notes from the evidence desk
        </h1>
        <p>
          Essays on reading benchmark evidence, a roundup of frontier releases
          and a digest for every imported report — written from the same
          snapshot you explore in the dashboard.
        </p>
        <dl className="jr-issue">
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
                {postDate(latest)}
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
        <JournalFront read={read} onOpenPost={onOpenPost} />
      ) : filtered.length ? (
        <ul
          className="jr-grid"
          ref={gridRef}
          aria-label={`${filtered.length} posts`}
        >
          {filtered.map((p, i) => (
            <li key={p.slug} data-flip={p.slug} style={cardLag(i)}>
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
}: {
  read: Set<string>;
  onOpenPost: (slug: string) => void;
}) {
  const { lead, briefs, path, pulse, essays, desk } = useMemo(journalFront, []);
  return (
    <>
      <section className="jr-front" aria-label="Lead stories">
        <PostLink post={lead} className="jr-featured" onOpenPost={onOpenPost}>
          <div className="jr-featured-art">
            <JournalCover post={lead} />
            <span className="jr-featured-tag">Lead story</span>
          </div>
          <div className="jr-featured-body">
            <CategoryPill post={lead} />
            <h2>{lead.title}</h2>
            <p>{lead.dek}</p>
            <PostMeta post={lead} read={read.has(lead.slug)} />
            <span className="jr-read">
              Read the roundup <ArrowRight size={16} aria-hidden="true" />
            </span>
          </div>
        </PostLink>
        <div className="jr-briefs">
          {briefs.map((post) => (
            <PostLink
              key={post.slug}
              post={post}
              className="jr-brief"
              onOpenPost={onOpenPost}
            >
              <span className="jr-brief-art">
                <JournalCover
                  post={post}
                  variant="thumb"
                  fit={post.kind === "digest" ? "meet" : "slice"}
                />
              </span>
              <span className="jr-brief-kicker">
                {post.kind === "digest" ? "Latest report" : "Changelog"}
              </span>
              <h3>{post.title}</h3>
              <p>{post.dek}</p>
              <PostMeta post={post} read={read.has(post.slug)} />
            </PostLink>
          ))}
        </div>
      </section>

      <SeriesPath
        id="start-here"
        posts={path}
        read={read}
        onOpenPost={onOpenPost}
      />

      <section className="jr-essays" aria-labelledby="jr-essays-title">
        <div className="jr-section-head">
          <div>
            <h2 id="jr-essays-title">Essays and field notes</h2>
            <p>
              Methodology, data provenance and design — the reasoning behind
              every screen.
            </p>
          </div>
        </div>
        <ul className="jr-grid" aria-label={`${essays.length} essays`}>
          {essays.map((p, i) => (
            <li key={p.slug} style={cardLag(i)}>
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
        posts={pulse}
        read={read}
        onOpenPost={onOpenPost}
      />

      <section className="jr-desk" aria-labelledby="jr-desk-title">
        <div className="jr-section-head">
          <div>
            <h2 id="jr-desk-title">Report desk</h2>
            <p>
              A generated digest for every other imported report, newest first.
              Each cover is its report: one square per score cell.
            </p>
          </div>
        </div>
        <ol className="jr-desk-list">
          {desk.map((post) => (
            <li key={post.slug}>
              <PostLink post={post} className="jr-row" onOpenPost={onOpenPost}>
                <span className="jr-row-art">
                  <JournalCover post={post} variant="thumb" />
                </span>
                <span className="jr-row-main">
                  <strong>{post.title}</strong>
                  <small>{post.dek}</small>
                </span>
                <span className="jr-row-date">
                  {post.date ? shortDate(post.date, true) : "Undated"}
                  {read.has(post.slug) && (
                    <span className="jr-row-read">
                      <Check size={14} aria-hidden="true" />
                      <span className="sr-only">Read</span>
                    </span>
                  )}
                </span>
                <ArrowRight
                  size={16}
                  className="jr-row-go"
                  aria-hidden="true"
                />
              </PostLink>
            </li>
          ))}
        </ol>
      </section>
    </>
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
          <div className="jr-head-tags">
            <CategoryPill post={post} />
            {series && (
              <span className="jr-series-tag">
                {series.title} · Part {series.part} of {series.parts.length}
              </span>
            )}
          </div>
          <h1 id="jr-title" ref={titleRef} tabIndex={-1} className="page-title">
            {post.title}
          </h1>
          <p className="jr-dek">{post.dek}</p>
          <div className="jr-byline">
            <PostMeta post={post} />
            {post.updated && (
              <span className="jr-updated">
                Updated{" "}
                <time dateTime={post.updated}>
                  {shortDate(post.updated, true)}
                </time>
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
                className="jr-copy"
                onClick={() => copy("link")}
                aria-live="polite"
              >
                <Link2 size={14} aria-hidden="true" />
                {copied === "link" ? "Link copied" : "Copy link"}
              </button>
              <button
                className="jr-copy"
                onClick={() => copy("citation")}
                aria-live="polite"
              >
                <Quote size={14} aria-hidden="true" />
                {copied === "citation" ? "Citation copied" : "Cite"}
              </button>
            </span>
          </div>
        </header>

        <div
          className={`jr-banner ${post.kind === "article" ? "is-pattern" : ""}`}
        >
          <JournalCover post={post} variant="banner" />
          {post.kind === "digest" && post.summary.cells > 0 && (
            <span className="jr-banner-note">
              Every square is one score cell: rows are models, columns are
              evaluations; hollow squares are missing values.
            </span>
          )}
          {post.kind === "roundup" && (
            <span className="jr-banner-note is-top">
              One column per tracked release, oldest to newest. Columns grow
              with imported numeric results; a hollow square marks a release
              with none yet.
            </span>
          )}
        </div>

        <div className="jr-layout">
          <div className="jr-prose">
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
          )}
        </div>
      </article>

      {related.length > 0 && (
        <section className="jr-more" aria-labelledby="jr-more-title">
          <h2 id="jr-more-title">Keep reading</h2>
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
          <button onClick={() => onOpenPost(newer.slug)}>
            <small>
              <ArrowLeft size={14} aria-hidden="true" /> Newer
            </small>
            <strong>{newer.title}</strong>
          </button>
        ) : (
          <span />
        )}
        {older && (
          <button className="is-next" onClick={() => onOpenPost(older.slug)}>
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

/** A numbered series with read progress; the next unread part is marked. */
function SeriesPath({
  id,
  posts,
  read,
  onOpenPost,
}: {
  id: SeriesId;
  posts: ArticlePost[];
  read: Set<string>;
  onOpenPost: (slug: string) => void;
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
      className={`jr-path jr-path-${id}`}
      aria-labelledby={`jr-path-${id}`}
    >
      <div className="jr-section-head">
        <div>
          <span className="jr-kicker">
            {article} {parts}-part series
          </span>
          <h2 id={`jr-path-${id}`}>{series.title}</h2>
          <p>{series.dek}</p>
        </div>
        <span className="jr-path-progress" aria-live="polite">
          <span
            className="jr-path-meter"
            aria-hidden="true"
            style={{ "--done": done / posts.length } as CSSProperties}
          />
          {done === posts.length
            ? "Series complete"
            : `${done} of ${posts.length} read`}
        </span>
      </div>
      <ol className="jr-steps">
        {posts.map((post, i) => (
          <li key={post.slug}>
            <PostLink
              post={post}
              className={`jr-step ${read.has(post.slug) ? "is-read" : ""} ${post === next ? "is-next" : ""}`}
              onOpenPost={onOpenPost}
            >
              <span className="jr-step-n" aria-hidden="true">
                {read.has(post.slug) ? (
                  <Check size={16} />
                ) : (
                  String(i + 1).padStart(2, "0")
                )}
              </span>
              <span className="jr-step-body">
                <h3>{post.title}</h3>
                <p>{post.dek}</p>
                <PostMeta post={post} read={read.has(post.slug)} />
              </span>
            </PostLink>
          </li>
        ))}
      </ol>
    </section>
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
  onOpenPost: (slug: string) => void;
}) {
  return (
    <nav className="jr-series" aria-labelledby="jr-series-title">
      <div className="jr-series-head">
        <span className="jr-kicker">Series</span>
        <h2 id="jr-series-title">{series.title}</h2>
        <p>{series.dek}</p>
      </div>
      <ol>
        {series.parts.map((part) => (
          <li key={part.slug}>
            {part === current ? (
              <span className="jr-series-part is-current" aria-current="page">
                <b>{String(part.series!.part).padStart(2, "0")}</b>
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
                    String(part.series!.part).padStart(2, "0")
                  )}
                </b>
                {part.title}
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
