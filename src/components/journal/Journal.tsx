import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Link2,
  Search,
  X,
} from "lucide-react";
import {
  categoryColors,
  categoryCounts,
  categoryLabels,
  journalPosts,
  postBySlug,
  postDate,
} from "../../lib/journal";
import type {
  JournalCategory,
  JournalLink,
  JournalPost,
} from "../../lib/journal";
import { prefersReducedMotion } from "../../lib/motion";
import { JournalCover } from "./JournalCover";
import { Markdown } from "./Markdown";
import { ReportDigest } from "./ReportDigest";
import "./journal.css";

interface Props {
  slug: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenPost: (slug: string) => void;
  onNavigate: (view: JournalLink["view"]) => void;
  onOpenSource: (sourceId: string, metricId?: string) => void;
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

function PostMeta({ post }: { post: JournalPost }) {
  return (
    <span className="jr-meta">
      <time dateTime={post.date || undefined}>{postDate(post)}</time>
      <span aria-hidden="true">·</span>
      <span>
        <Clock3 size={13} aria-hidden="true" /> {post.minutes} min read
      </span>
    </span>
  );
}

function JournalIndex({ titleRef, onOpenPost }: Props) {
  const [category, setCategory] = useState<JournalCategory | "all">("all");
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query.trim().toLowerCase());
  const featured = journalPosts.find(
    (p) => p.kind === "digest" && p.summary.cells > 0 && p.date,
  )!;
  const filtered = useMemo(
    () =>
      journalPosts.filter(
        (p) =>
          (category === "all" || p.category === category) &&
          (!deferred ||
            `${p.title} ${p.dek} ${categoryLabels[p.category]}`
              .toLowerCase()
              .includes(deferred)),
      ),
    [category, deferred],
  );
  const showFeatured = category === "all" && !deferred;
  const grid = showFeatured ? filtered.filter((p) => p !== featured) : filtered;

  return (
    <div className="jr jr-index">
      <header className="jr-masthead">
        <span className="jr-kicker">UniBench Journal</span>
        <h1 ref={titleRef} tabIndex={-1} className="page-title">
          Notes from the evidence desk
        </h1>
        <p>
          Methodology, data provenance and a digest for every imported report —
          written from the same local snapshot you explore in the app.
        </p>
      </header>

      <div className="jr-toolbar">
        <div
          className="jr-filters"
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
              {categoryLabels[c]}
              {c === "digest" ? "s" : ""} <small>{count}</small>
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

      {showFeatured && (
        <a
          className="jr-featured"
          href={`?view=journal&post=${featured.slug}`}
          onClick={(e) => {
            e.preventDefault();
            onOpenPost(featured.slug);
          }}
        >
          <div className="jr-featured-art">
            <JournalCover post={featured} />
            <span className="jr-featured-tag">Latest report</span>
          </div>
          <div className="jr-featured-body">
            <CategoryPill post={featured} />
            <h2>{featured.title}</h2>
            <p>{featured.dek}</p>
            <PostMeta post={featured} />
            <span className="jr-read">
              Read the digest <ArrowRight size={16} aria-hidden="true" />
            </span>
          </div>
        </a>
      )}

      {grid.length ? (
        <ul className="jr-grid" aria-label={`${grid.length} posts`}>
          {grid.map((p, i) => (
            <li
              key={p.slug}
              style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
            >
              <a
                className="jr-card"
                href={`?view=journal&post=${p.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPost(p.slug);
                }}
              >
                <div className="jr-card-art">
                  <JournalCover post={p} />
                </div>
                <div className="jr-card-body">
                  <CategoryPill post={p} />
                  <h3>{p.title}</h3>
                  <p>{p.dek}</p>
                  <PostMeta post={p} />
                </div>
              </a>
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

function JournalArticle({
  post,
  titleRef,
  onOpenPost,
  onNavigate,
  onOpenSource,
}: Props & { post: JournalPost }) {
  const articleRef = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  const [activeHeading, setActiveHeading] = useState("");
  const [copied, setCopied] = useState(false);
  const headings = useMemo(
    () =>
      post.kind === "article"
        ? post.document.blocks.flatMap((b) =>
            b.type === "heading" && b.level === 2
              ? [{ id: b.id, text: b.text }]
              : [],
          )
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

  useEffect(() => {
    const update = () => {
      const el = articleRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      setProgress(total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1);
      let current = "";
      for (const h of headings) {
        const node = document.getElementById(h.id);
        if (node && node.getBoundingClientRect().top < 140) current = h.id;
      }
      setActiveHeading(current);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [headings, post]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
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

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="jr jr-reader">
      <div
        className="jr-progress"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
      >
        <i style={{ transform: `scaleX(${progress})` }} />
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
          <CategoryPill post={post} />
          <h1 id="jr-title" ref={titleRef} tabIndex={-1} className="page-title">
            {post.title}
          </h1>
          <p className="jr-dek">{post.dek}</p>
          <div className="jr-byline">
            <PostMeta post={post} />
            <span className="jr-byline-source">
              {post.kind === "article"
                ? post.file
                : "Generated from the acquired snapshot"}
            </span>
            <button className="jr-copy" onClick={copyLink} aria-live="polite">
              <Link2 size={14} aria-hidden="true" />
              {copied ? "Link copied" : "Copy link"}
            </button>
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
        </div>

        <div className="jr-layout">
          <div className="jr-prose">
            {post.kind === "article" ? (
              <Markdown blocks={post.document.blocks} onOpenPost={onOpenPost} />
            ) : (
              <ReportDigest
                summary={post.summary}
                onOpenSource={onOpenSource}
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
              <ol>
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
