import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { cellState } from "../../lib/cohort";
import {
  categoryColors,
  categoryLabels,
  datelineOrder,
  journalSeries,
  releaseMarks,
  releaseState,
} from "../../lib/journal";
import type { JournalPost, RoundupRelease } from "../../lib/journal";
import type { CellState } from "../../lib/modelCard.types";
import {
  frontierModelById,
  providerColor,
  scoreObservations,
} from "../../lib/modelScores";
import { evidenceDay } from "../../lib/journalFigures";
import "./journal.css";

interface Cell {
  x: number;
  y: number;
  size: number;
  ink: string;
  state: CellState;
}

/** A report's cells, with the order of its models and evaluations. */
function reportGrid(sourceId: string) {
  const rows = scoreObservations.filter((o) => o.sourceId === sourceId);
  return {
    rows,
    models: [...new Set(rows.map((o) => o.modelId))],
    evaluations: [...new Set(rows.map((o) => o.benchmarkId))],
  };
}

/**
 * A digest's cover is its report: one square per score cell, models ×
 * evaluations, laid out at the frame's real size in whole pixels, so a
 * thumbnail spends its whole frame on cells and draws them crisp instead of
 * shrinking a large drawing. Always shown whole, centred on the cover's
 * ground; a pair the report has no cell for stays blank.
 */
function reportCells(
  grid: ReturnType<typeof reportGrid>,
  width: number,
  height: number,
): Cell[] {
  const { rows, models, evaluations } = grid;
  if (!rows.length || width <= 0 || height <= 0) return [];
  const pad = Math.round(
    Math.max(4, Math.min(26, Math.min(width, height) * 0.1)),
  );
  const fit = Math.min(
    (width - pad * 2) / evaluations.length,
    (height - pad * 2) / models.length,
    22,
  );
  // Whole-pixel pitches from 4px up keep every edge on the pixel grid;
  // below that the report is a texture and only its shape reads.
  const pitch = fit >= 4 ? Math.floor(fit) : Math.max(0.5, fit);
  const size = pitch >= 4 ? Math.round(pitch * 0.72) : pitch * 0.72;
  const left = Math.round((width - pitch * evaluations.length) / 2);
  const top = Math.round((height - pitch * models.length) / 2);
  return rows.map((o) => ({
    x: left + evaluations.indexOf(o.benchmarkId) * pitch,
    y: top + models.indexOf(o.modelId) * pitch,
    size,
    ink: providerColor(frontierModelById.get(o.modelId)?.provider || ""),
    state: cellState(o),
  }));
}

/**
 * One cell by what the report printed, as the evidence marks draw it:
 * filled for a number, hollow for not reported, dashed for a point plotted
 * without a number, slashed for not applicable. A 1px stroke from 5px cells
 * up (1.5px from 12px) sits on the pixel grid, so the kinds stay apart.
 */
function CoverCell({ cell }: { cell: Cell }) {
  const { x, y, size, state } = cell;
  const stroke = size >= 12 ? 1.5 : size >= 5 ? 1 : Math.max(0.6, size * 0.2);
  const inset = stroke / 2;
  const radius = Math.min(3, size / 4);
  if (state === "numeric")
    return (
      <rect
        x={x}
        y={y}
        width={size}
        height={size}
        rx={radius}
        className="jr-cover-cell"
      />
    );
  return (
    <>
      <rect
        x={x + inset}
        y={y + inset}
        width={size - stroke}
        height={size - stroke}
        rx={radius}
        className="jr-cover-cell"
        data-state={state}
        strokeWidth={stroke}
        strokeDasharray={
          state === "unlabeled-chart-point"
            ? `${Math.max(1, size * 0.25)} ${Math.max(1, size * 0.17)}`
            : undefined
        }
      />
      {state === "not-applicable" && (
        <line
          x1={x + inset}
          y1={y + size - inset}
          x2={x + size - inset}
          y2={y + inset}
          className="jr-cover-cell"
          data-state={state}
          strokeWidth={stroke}
        />
      )}
    </>
  );
}

/**
 * The laid-out size of a cover's frame, kept current as it resizes. The
 * drawing inside is absolutely placed (journal.css), so it never feeds back
 * into the size it is drawn at.
 */
function useBoxSize() {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setSize((current) =>
        current.width === element.offsetWidth &&
        current.height === element.offsetHeight
          ? current
          : { width: element.offsetWidth, height: element.offsetHeight },
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * The roundup's thumbnail: its release dateline reduced to the bars, drawn
 * at the frame's real size (never scaled or cropped). Each release is a
 * slot in date order, undated ones last after a gap; a bar is its imported
 * numeric results on one count scale. A release without a number keeps a
 * mark on the baseline: dashed for cells plotted without a number (HY4
 * Preview), a plain outline for one with nothing imported yet. The
 * article's banner labels all of it.
 */
function ReleaseThumb({ releases }: { releases: RoundupRelease[] }) {
  const [ref, { width, height }] = useBoxSize();
  const { dated, undated } = useMemo(() => datelineOrder(releases), [releases]);
  const all = [...dated, ...undated];
  const max = Math.max(1, ...releases.map((r) => r.numeric));
  const padX = Math.max(10, width * 0.06);
  const padY = Math.max(10, height * 0.16);
  const gap = undated.length && dated.length ? 10 : 0;
  const pitch = all.length ? (width - 2 * padX - gap) / all.length : 0;
  const bar = Math.max(1.5, Math.min(10, pitch - 3));
  const mark = Math.max(3, Math.min(8, pitch - 2));
  const base = height - padY;
  const band = Math.max(0, base - padY);
  return (
    <span
      ref={ref}
      className="jr-cover jr-cover-thumb jr-cover-drawn"
      aria-hidden="true"
    >
      {width > 0 && height > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          focusable="false"
        >
          <line
            className="jr-cover-base"
            x1={padX}
            x2={width - padX}
            y1={base + 0.5}
            y2={base + 0.5}
          />
          {all.map((r, i) => {
            const x = padX + (i + 0.5) * pitch + (i >= dated.length ? gap : 0);
            const style = {
              "--ev-ink": providerColor(r.provider),
            } as CSSProperties;
            const state = releaseState(r);
            if (state === "numeric") {
              const h = Math.max(1, (r.numeric / max) * band);
              return (
                <rect
                  key={r.id}
                  className="jr-cover-bar ev-ink"
                  style={style}
                  x={x - bar / 2}
                  y={base - h}
                  width={bar}
                  height={h}
                  rx={Math.min(1.5, bar / 3)}
                />
              );
            }
            const kind = releaseMarks(r)[0];
            return (
              <rect
                key={r.id}
                className="jr-cover-hollow ev-ink"
                data-state={state === "none" ? "none-yet" : kind}
                style={style}
                strokeDasharray={
                  kind === "unlabeled-chart-point" ? "2 1.5" : undefined
                }
                x={x - mark / 2 + 0.6}
                y={base - mark + 0.6 - 2}
                width={mark - 1.2}
                height={mark - 1.2}
                rx={1}
              />
            );
          })}
        </svg>
      )}
    </span>
  );
}

/** The words a typographic cover can print, largest first (journal.css). */
const TYPE_FITS = ["full", "tight", "word", "wrap", "bare"] as const;

/**
 * Print a typographic cover's words only where they fit whole. From the
 * largest setting down, each step drops or shrinks something until no word
 * runs past the cover's edge; a frame too small for even one 12px word
 * keeps only its tint and rule, and the post's row or card names it in full.
 * The step is an attribute React never renders, so a re-render keeps it.
 */
function useTypeFit(
  ref: RefObject<HTMLSpanElement | null>,
  /** The words printed: new words are fitted afresh. */
  words: string,
) {
  useLayoutEffect(() => {
    const cover = ref.current;
    if (!cover) return;
    const inner = cover.querySelector<HTMLElement>(".jr-cover-inner");
    if (!inner) return;
    // A word box clips sideways, so a word too wide for it shows as its own
    // spill (a line breaks anywhere, so it never does); 1px allows for the
    // rounding of a fractional width. Down the cover, every line must sit
    // inside the inner box's padding: layout offsets, which no arrival or
    // glide transform changes. The rules beside the word reach the cover's
    // edges by design and are ground, so the cover itself is not compared.
    const wide = (el: Element) => el.scrollWidth > el.clientWidth + 1;
    const fits = () => {
      const pad = getComputedStyle(inner);
      const top = parseFloat(pad.paddingTop);
      const bottom = inner.clientHeight - parseFloat(pad.paddingBottom);
      for (const el of inner.children as HTMLCollectionOf<HTMLElement>) {
        if (getComputedStyle(el).display === "none") continue;
        // Offsets are whole pixels: 1.5px covers their rounding and still
        // keeps every line well inside the cover (its padding is 6px or more).
        if (el.offsetTop < top - 1.5) return false;
        if (el.offsetTop + el.offsetHeight > bottom + 1.5) return false;
        const word = el.querySelector(".jr-cover-word") ?? el;
        if (wide(word)) return false;
      }
      return true;
    };
    // Fitted once per size: the observer's first report repeats the size
    // just measured, and a glide that does not resize the cover changes
    // nothing.
    let fitted = "";
    const measure = (force = false) => {
      const size = `${cover.clientWidth}×${cover.clientHeight}`;
      if (!force && size === fitted) return;
      fitted = size;
      for (const step of TYPE_FITS) {
        cover.dataset.fit = step;
        if (step === "bare" || fits()) break;
      }
    };
    measure(true);
    let live = true;
    // The display face may land after the first layout and widen a word.
    if (document.fonts && document.fonts.status !== "loaded")
      void document.fonts.ready.then(() => live && measure(true));
    if (typeof ResizeObserver === "undefined")
      return () => {
        live = false;
      };
    const observer = new ResizeObserver(() => measure());
    observer.observe(cover);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [ref, words]);
}

/**
 * A typographic cover: the post's category set as the cover's headline
 * with the category's colour as a 2px rule running through it, a line
 * saying what the post is, and a faint tint. Articles have no cells of
 * their own, so their covers draw none: evidence cells stand only for real
 * records. Its words fit whole or are left out (useTypeFit), never cut.
 */
function TypeCover({
  post,
  kicker,
  line,
  className,
}: {
  post: JournalPost;
  kicker: string;
  line: string;
  className: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useTypeFit(ref, `${kicker}|${line}`);
  return (
    <span
      ref={ref}
      className={`jr-cover jr-cover-type ${className}`}
      data-category={post.category}
      style={{ "--cat": categoryColors[post.category] } as CSSProperties}
      aria-hidden="true"
    >
      <span className="jr-cover-inner">
        <span className="jr-cover-line">{line}</span>
        <span className="jr-cover-kicker">
          <span className="jr-cover-word">{kicker}</span>
        </span>
      </span>
    </span>
  );
}

/** A digest's report, every cell drawn at the frame's real size. */
function ReportCover({
  sourceId,
  variant,
  className,
}: {
  sourceId: string;
  variant: string;
  className: string;
}) {
  const [ref, { width, height }] = useBoxSize();
  const grid = useMemo(() => reportGrid(sourceId), [sourceId]);
  const cells = useMemo(
    () => reportCells(grid, width, height),
    [grid, width, height],
  );
  // Grouped by ink, so the light theme's darker provider mix applies once
  // per group.
  const inks = [...new Set(cells.map((cell) => cell.ink))];
  return (
    <span
      ref={ref}
      className={`jr-cover jr-cover-report jr-cover-drawn ${className}`}
      data-variant={variant}
      data-cells={grid.rows.length}
      aria-hidden="true"
    >
      {width > 0 && height > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          focusable="false"
        >
          {inks.map((ink) => (
            <g
              key={ink}
              className="ev-ink"
              style={{ "--ev-ink": ink } as CSSProperties}
            >
              {cells
                .filter((cell) => cell.ink === ink)
                .map((cell, i) => (
                  <CoverCell key={i} cell={cell} />
                ))}
            </g>
          ))}
        </svg>
      )}
    </span>
  );
}

export function JournalCover({
  post,
  variant = "card",
  className = "",
}: {
  post: JournalPost;
  /** Cards and banners are large; thumbs are list art. */
  variant?: "card" | "banner" | "thumb";
  className?: string;
}) {
  if (post.kind === "article")
    return (
      <TypeCover
        post={post}
        className={className}
        kicker={categoryLabels[post.category]}
        line={
          post.series
            ? `${journalSeries[post.series.id].title} · Part ${post.series.part}`
            : post.origin === "docs"
              ? post.file
              : post.category === "news"
                ? // News is the Journal's dated log of what shipped.
                  "Changelog"
                : "Essay"
        }
      />
    );
  if (post.kind === "roundup") return <ReleaseThumb releases={post.releases} />;
  // A report with no score table is words, in its own state: no cell is
  // drawn for a table that is not there. Its line says when the page was
  // retrieved (the card beside it already names the category).
  if (!post.summary.cells)
    return (
      <TypeCover
        post={post}
        className={className}
        kicker="No score table"
        line={`Retrieved ${evidenceDay(post.summary.source.retrievedAt)}`}
      />
    );
  return (
    <ReportCover
      sourceId={post.summary.source.id}
      variant={variant}
      className={className}
    />
  );
}
