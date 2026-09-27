import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent } from "react";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  MousePointerClick,
  X,
} from "lucide-react";
import { CountValue } from "../CountValue";
import { categoryColors, categoryLabels, postBySlug } from "../../lib/journal";
import { resolveFigure } from "../../lib/journalFigures";
import type { FigureDestination } from "../../lib/journalFigures";
import { pulseChapters } from "../../lib/pulse";
import { chapterGuides, workspaceFor } from "../../lib/pulseGuide";
import type { PulseAction } from "../../lib/pulseGuide";
import { hrefFor, inApp } from "../journal/FigureChip";

const pad = (n: number) => String(n).padStart(2, "0");
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Pulse studio's chapter guide: beside the story, it follows the chapter being
 * read — what it shows, how to read it, the live figures behind it, things to
 * try in the story, and where to read and work further.
 */
export function PulseGuide({
  act,
  report,
  cell,
  onClose,
  onGo,
  onAction,
  onOpenPost,
  onOpen,
}: {
  act: number;
  report: string | null;
  cell: string | null;
  onClose: () => void;
  onGo: (act: number) => void;
  onAction: (act: number, action: PulseAction) => void;
  onOpenPost: (slug: string) => void;
  onOpen: (to: FigureDestination) => void;
}) {
  const guide = chapterGuides[act] ?? chapterGuides[0];
  const chapter = pulseChapters[guide.act];
  // Content enters from the side the reader is moving towards.
  const [shown, setShown] = useState({ act: guide.act, dir: "next" });
  if (shown.act !== guide.act)
    setShown({ act: guide.act, dir: guide.act > shown.act ? "next" : "prev" });
  const [sent, setSent] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setSent(null);
  }, [guide.act]);
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), 1600);
    return () => window.clearTimeout(timer);
  }, [sent]);

  const figures = guide.figures.flatMap((key) => {
    const figure = resolveFigure("fig", key);
    return figure ? [figure] : [];
  });
  const posts = guide.articles.flatMap((slug) => {
    const post = postBySlug.get(slug);
    return post ? [post] : [];
  });
  const workspace = workspaceFor(guide, { report, cell });
  const previous = pulseChapters[guide.act - 1];
  const next = pulseChapters[guide.act + 1];
  let i = 0;
  const step = () => ({ "--i": i++ }) as CSSProperties;

  return (
    <aside className="pulse-guide" aria-labelledby="pg-title" tabIndex={-1}>
      <header className="pg-head">
        <span className="pg-live">
          <i aria-hidden="true" />
          Chapter guide
        </span>
        <button
          type="button"
          className="pg-close"
          aria-label="Close the chapter guide"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <nav className="pg-rail" aria-label="Story chapters">
        {pulseChapters.map((c) => (
          <button
            key={c.id}
            type="button"
            className={c.act < guide.act ? "is-past" : undefined}
            aria-label={`Chapter ${pad(c.act)}: ${c.name}`}
            aria-current={c.act === guide.act ? "step" : undefined}
            onClick={() => onGo(c.act)}
          >
            <i />
          </button>
        ))}
      </nav>
      <div className="pg-scroll" ref={scroller}>
        <div className="pg-body" key={guide.act} data-dir={shown.dir}>
          <p className="pg-kicker" style={step()}>
            <span>{pad(guide.act)}</span> {chapter.name}
          </p>
          <h2 id="pg-title" style={step()}>
            {chapter.title}
          </h2>
          <p className="pg-summary" style={step()}>
            {guide.summary}
          </p>

          <section className="pg-section" style={step()}>
            <h3>How to read it</h3>
            <ol className="pg-notes">
              {guide.read.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ol>
          </section>

          {figures.length > 0 && (
            <section className="pg-section" style={step()}>
              <h3>In the snapshot</h3>
              <ul className="pg-figures">
                {figures.map((figure) => (
                  <li key={figure.key}>
                    <CountValue
                      className="pg-figure-value"
                      value={figure.text}
                      as="strong"
                    />
                    <span>{sentence(figure.label)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="pg-section" style={step()}>
            <h3>Try it in the story</h3>
            <div className="pg-try">
              {guide.tryThis.map(({ label, action }) => {
                const done = sent === label;
                const Icon = done
                  ? Check
                  : action.tool
                    ? AppWindow
                    : MousePointerClick;
                return (
                  <button
                    key={label}
                    type="button"
                    className={done ? "is-done" : undefined}
                    onClick={() => {
                      onAction(guide.act, action);
                      setSent(label);
                    }}
                  >
                    <span className="pg-try-icon" aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    <span className="pg-try-label">{label}</span>
                    <span className="pg-try-hint">
                      {action.tool ? "Opens a panel" : "In the story"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="pg-status" role="status">
              {sent ? `${sent}: done in the story.` : ""}
            </p>
          </section>

          {posts.length > 0 && (
            <section className="pg-section" style={step()}>
              <h3>Read more in the Journal</h3>
              <ul className="pg-reads">
                {posts.map((post) => (
                  <li key={post.slug}>
                    <a
                      className="pg-read"
                      href={`/dashboard?view=journal&post=${post.slug}`}
                      data-post={post.slug}
                      style={
                        {
                          "--pill": categoryColors[post.category],
                        } as CSSProperties
                      }
                      onClick={(event: MouseEvent) => {
                        if (!inApp(event)) return;
                        event.preventDefault();
                        onOpenPost(post.slug);
                      }}
                    >
                      <span className="pg-read-kicker">
                        {post.kind === "article" &&
                        post.series?.id === "inside-pulse"
                          ? `Inside Frontier Pulse · Part ${post.series.part}`
                          : categoryLabels[post.category]}
                      </span>
                      <b>{post.title}</b>
                      <span className="pg-read-meta">
                        <Clock3 size={12} aria-hidden="true" /> {post.minutes}{" "}
                        min read
                      </span>
                      <ArrowUpRight
                        className="pg-read-go"
                        size={15}
                        aria-hidden="true"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <a
            className="pg-workspace"
            style={step()}
            href={hrefFor(workspace)}
            onClick={(event: MouseEvent) => {
              if (!inApp(event)) return;
              event.preventDefault();
              onOpen(workspace);
            }}
          >
            <span>
              <small>Continue in the dashboard</small>
              {guide.workspace.label}
            </span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
      <footer className="pg-foot">
        <button
          type="button"
          disabled={!previous}
          aria-label={
            previous
              ? `Previous chapter: ${previous.name}`
              : "No previous chapter"
          }
          onClick={() => previous && onGo(previous.act)}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span>
            <small>Previous</small>
            {previous ? previous.name : "Start"}
          </span>
        </button>
        <button
          type="button"
          disabled={!next}
          aria-label={next ? `Next chapter: ${next.name}` : "No next chapter"}
          onClick={() => next && onGo(next.act)}
        >
          <span>
            <small>Next</small>
            {next ? next.name : "End"}
          </span>
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </footer>
    </aside>
  );
}
