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
 * A chapter's notes arrive in reading order, at most this many steps apart
 * (continuum.css spaces the steps), so the last note is readable as soon
 * as the first few.
 */
const STAGGER_CAP = 5;
/**
 * A full arrival takes about this long (the capped stagger plus one note's
 * entrance). A chapter change within it — scrolling or stepping through
 * several chapters — lands as one quick step instead of replaying the
 * cascade for chapters the reader is passing through.
 */
const ARRIVAL_MS = 560;

type Arrival = {
  act: number;
  /** The chapter the guide showed before this one. */
  from: number;
  dir: "next" | "prev";
  pace: "full" | "quick";
  at: number;
};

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
  // Content enters from the side the reader is moving towards. The latest
  // chapter always wins: a change mid-arrival replaces the notes at once
  // and arrives quickly, rather than queueing behind the one before.
  const [arrival, setArrival] = useState<Arrival>(() => ({
    act: guide.act,
    from: guide.act,
    dir: "next",
    pace: "full",
    at: -Infinity,
  }));
  if (arrival.act !== guide.act) {
    const at = performance.now();
    setArrival({
      act: guide.act,
      from: arrival.act,
      dir: guide.act > arrival.act ? "next" : "prev",
      pace: at - arrival.at < ARRIVAL_MS ? "quick" : "full",
      at,
    });
  }
  // Each press is acknowledged, a repeated one too; only the latest shows.
  const [sent, setSent] = useState<{ label: string; press: number } | null>(
    null,
  );
  const presses = useRef(0);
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
  // A figure the previous chapter also showed is the same number: it stays
  // put instead of counting up again as if it were new. A quick arrival
  // shows every figure as it is.
  const unchanged = new Set(
    arrival.pace === "quick"
      ? guide.figures
      : arrival.from !== guide.act
        ? (chapterGuides[arrival.from]?.figures ?? [])
        : [],
  );
  const posts = guide.articles.flatMap((slug) => {
    const post = postBySlug.get(slug);
    return post ? [post] : [];
  });
  const workspace = workspaceFor(guide, { report, cell });
  const previous = pulseChapters[guide.act - 1];
  const next = pulseChapters[guide.act + 1];
  let i = 0;
  const step = () => ({ "--i": Math.min(i++, STAGGER_CAP) }) as CSSProperties;

  return (
    <aside className="pulse-guide" aria-labelledby="pg-title" tabIndex={-1}>
      <header className="pg-head">
        <span className="pg-live">
          {/* Pings once each time the guide follows the story to a chapter. */}
          <i aria-hidden="true" key={guide.act} />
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
        <div
          className="pg-body"
          key={guide.act}
          data-dir={arrival.dir}
          data-pace={arrival.pace}
        >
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
                {figures.map((figure) => {
                  const still = unchanged.has(figure.key);
                  return (
                    <li key={figure.key} data-still={still ? "" : undefined}>
                      {still ? (
                        <strong
                          className="pg-figure-value"
                          data-count="settled"
                        >
                          {figure.text}
                        </strong>
                      ) : (
                        <CountValue
                          className="pg-figure-value"
                          value={figure.text}
                          as="strong"
                        />
                      )}
                      <span>{sentence(figure.label)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="pg-section" style={step()}>
            <h3>Try it in the story</h3>
            <div className="pg-try">
              {guide.tryThis.map(({ label, action }) => {
                const done = sent?.label === label;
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
                      setSent({ label, press: ++presses.current });
                    }}
                  >
                    {/* Keyed by press, so a repeated press acknowledges again. */}
                    <span
                      className="pg-try-icon"
                      aria-hidden="true"
                      key={done ? sent.press : "idle"}
                    >
                      <Icon size={15} />
                    </span>
                    {done && (
                      <span
                        className="pg-try-ring"
                        aria-hidden="true"
                        key={`ring-${sent.press}`}
                      />
                    )}
                    <span className="pg-try-label">{label}</span>
                    <span className="pg-try-hint">
                      {action.tool ? "Opens a panel" : "In the story"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="pg-status" role="status">
              {sent ? `${sent.label}: done in the story.` : ""}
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
