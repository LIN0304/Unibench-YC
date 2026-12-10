import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import {
  RELEASE_DATELINE,
  releaseDatelineLayout,
  releaseKindsWords,
  releaseMarks,
  releaseStateCounts,
} from "../../lib/journal";
import type {
  ReleaseDatelineLayout,
  ReleaseSlot,
  RoundupRelease,
} from "../../lib/journal";
import { identityName } from "../../lib/modelCardData";
import { dayRangeLabel, formatDay } from "../../lib/modelCardLayout";
import { providerColor } from "../../lib/modelScores";
import { prefersReducedMotion } from "../../lib/motion";
import { EvidenceMark } from "../evidence/EvidenceMark";

/**
 * The laid-out width of an element in whole pixels, kept current by a
 * ResizeObserver. It starts at 0 and is measured before the first paint, so
 * nothing is ever drawn at a guessed width. offsetWidth, not the client
 * rect: an arriving block may be scaled when the observer first reports.
 */
export function useInlineSize(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.offsetWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * Both laid-out sizes of an element in whole pixels, kept current the same
 * way: the lead's plot also reads its height, which the story's row gives
 * it beside the briefs.
 */
function useBoxSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    setSize((was) =>
      was.width === element.offsetWidth && was.height === element.offsetHeight
        ? was
        : { width: element.offsetWidth, height: element.offsetHeight },
    );
  }, [ref]);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, measure]);
  return [size, measure] as const;
}

/**
 * How far the banner's ruler runs on to the left: from the figure's edge to
 * the page gutter (the main column's content edge), so the ruler, which is
 * ground, crosses the empty margin the centred article leaves. Measured, as
 * the margin depends on the viewport, not on the figure.
 */
function useGutterBleed(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [bleed, setBleed] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    const main = element?.closest("main");
    if (!enabled || !element || !main) return;
    const measure = () => {
      const gutter =
        main.getBoundingClientRect().left +
        main.clientLeft +
        parseFloat(getComputedStyle(main).paddingLeft || "0");
      setBleed(
        Math.max(0, Math.round(element.getBoundingClientRect().left - gutter)),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return bleed;
}

/** Bar band height: the lead is a cover, the banner the roundup's figure. */
const bandFor = (variant: "lead" | "banner", layoutWidth: number) =>
  layoutWidth < RELEASE_DATELINE.compactBelow
    ? 64
    : variant === "lead"
      ? 80
      : 104;

/**
 * The release dateline (C2): every tracked release in one figure, laid out
 * at its real width so nothing is ever cropped. Releases take ordinal slots
 * in date order; each slot's leader leans to its true date on the ruler, and
 * undated releases wait in their own bin after a "≈" break. A slot stands a
 * count bar of the release's imported numeric results on one count head,
 * which always contains the largest count. A release with no numeric result
 * keeps a mark on the baseline instead: a plain outline ("none yet", its own
 * state) when nothing is imported yet, or the kind of the cells it did
 * import (HY4 Preview's are points plotted without a number, so dashed), and
 * the caption names each apart. The
 * figure is aria-hidden: the roundup's release list says the same, release
 * by release.
 *
 * variant="lead" is the Journal's lead-story cover (inside its link, so it
 * has no controls); variant="banner" heads the roundup, where its ruler
 * bleeds to the page gutter and a pointer on a slot finds its entry.
 */
export function ReleaseDateline({
  releases,
  variant,
}: {
  releases: RoundupRelease[];
  variant: "lead" | "banner";
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [{ width, height: room }, remeasure] = useBoxSize(plotRef);
  const bleed = useGutterBleed(plotRef, variant === "banner");
  const band = bandFor(variant, width);
  const resting = useMemo(
    () => releaseDatelineLayout(releases, { width, band }),
    [releases, width, band],
  );
  // The lead shares its row with the briefs. When their column is the
  // taller, the plate's spare height goes to the bars, a taller band that
  // draws every count finer, up to three times the resting band; anything
  // beyond stays as plate above the head. Never below the resting band.
  // Once the resting drawing has set the plot's floor, its height is read
  // again before the frame is painted, so the first frame already shows
  // the bars at their full band (no frame at the resting band).
  useLayoutEffect(() => {
    if (variant === "lead" && width > 0) remeasure();
  }, [variant, width, resting.height, remeasure]);
  const grow =
    variant === "lead" && width > 0
      ? Math.max(0, Math.min(room - resting.height, band * 2))
      : 0;
  const layout = useMemo(
    () =>
      grow > 0
        ? releaseDatelineLayout(releases, { width, band: band + grow })
        : resting,
    [releases, width, band, grow, resting],
  );
  const counts = releaseStateCounts(releases);
  const cellsOnly = layout.slots.filter((slot) => slot.state === "cells-only");
  const range = layout.ruler
    ? dayRangeLabel(layout.ruler.ticks[0].day, layout.ruler.ticks.at(-1)!.day)
    : "";

  // In the roundup a slot finds its release in the list below.
  const findEntry = (id: string) => {
    const entry = document.querySelector<HTMLElement>(
      `.jr-release[data-release="${CSS.escape(id)}"]`,
    );
    entry?.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  return (
    <figure
      className="release-dateline"
      data-variant={variant}
      data-compact={layout.compact || undefined}
      data-releases={layout.slots.length}
      data-undated={layout.bin ? layout.slots.filter((s) => !s.day).length : 0}
      aria-hidden="true"
    >
      <div
        ref={plotRef}
        className="jr-dl-plot"
        style={
          width === 0
            ? undefined
            : variant === "lead"
              ? { minHeight: resting.height }
              : { height: layout.height }
        }
      >
        {width > 0 && (
          // The drawing stands on the plot's floor: the lead's plot may be
          // taller than the drawing, and its spare height stays above it.
          <div className="jr-dl-canvas" style={{ height: layout.height }}>
            <Head layout={layout} />
            <Lines layout={layout} />
            {/* The ruler runs on leftwards to the page gutter (the banner)
                or the plate's edge (the lead). It stops where the dated
                slots end: the undated releases are never on a timeline. */}
            {layout.ruler && (
              <span
                className="jr-dl-bleed"
                style={
                  {
                    top: layout.rulerY,
                    "--jr-dl-ruler-left": `${layout.ruler.left}px`,
                    ...(variant === "banner"
                      ? { "--jr-dl-bleed": `${bleed}px` }
                      : null),
                  } as CSSProperties
                }
              />
            )}
            {layout.slots.map((slot) => (
              <Slot
                key={slot.release.id}
                slot={slot}
                layout={layout}
                onFind={variant === "banner" ? findEntry : undefined}
              />
            ))}
            {layout.labels.map((label) => (
              <span
                key={label.numbers.join("-")}
                className="jr-dl-label"
                style={{
                  left: label.left,
                  top: layout.labelY,
                  width: label.width,
                }}
              >
                {label.text}
              </span>
            ))}
            {/* The ruler's months on a row of their own, each name
                under the tick of its first day (phones, and wherever one
                label gathers over a fortnight of releases). */}
            {layout.months
              .filter((month) => month.text)
              .map((month) => (
                <span
                  key={month.text}
                  className="jr-dl-label jr-dl-month"
                  style={{
                    left: month.left,
                    top: layout.monthY,
                    width: month.width,
                  }}
                >
                  {month.text}
                </span>
              ))}
            {layout.breakX != null && (
              <span
                className="jr-dl-break"
                style={{ left: layout.breakX, top: layout.rulerY }}
              >
                ≈
              </span>
            )}
            {layout.bin && (
              <span
                className="jr-dl-label jr-dl-bin-label"
                style={{
                  left: layout.bin.labelLeft,
                  top: layout.labelY,
                  width: layout.bin.labelWidth,
                }}
              >
                {layout.bin.label}
              </span>
            )}
          </div>
        )}
      </div>
      {layout.compact && layout.dateList.length > 0 && (
        <ol className="jr-dl-dates">
          {layout.dateList.map((entry) => (
            <li key={entry.numbers.join("-")}>
              <span className="jr-dl-ref">
                [
                {entry.numbers.length === 1
                  ? entry.numbers[0]
                  : `${entry.numbers[0]}–${entry.numbers[entry.numbers.length - 1]}`}
                ]
              </span>{" "}
              {entry.text}
            </li>
          ))}
        </ol>
      )}
      <figcaption className="jr-dl-caption">
        <span className="jr-dl-legend">
          <span>
            <i className="jr-dl-key-bar" /> numeric results imported
            {variant === "banner" ? ` · ${counts.numeric} releases` : ""}
          </span>
          <span data-key="none">
            <NoneYetMark size={8} /> none yet · {counts.none}{" "}
            {counts.none === 1 ? "release" : "releases"}
          </span>
          {cellsOnly.map((slot) => (
            <span key={slot.release.id} data-key="cells-only">
              {releaseMarks(slot.release).map((state) => (
                <EvidenceMark key={state} state={state} size={8} />
              ))}{" "}
              {slot.release.name}: {releaseKindsWords(slot.release)}
            </span>
          ))}
        </span>
        {variant === "banner" && (
          <span className="jr-dl-note">
            One slot per tracked release in release order; the list below holds
            the same releases in words, each numbered as its slot, and is the
            way to each one. The ruler under the slots is to true dates
            {range ? `, ${range}` : ""}. A bar counts the numeric results
            imported for a release, across its configurations; a release that
            groups several lists each configuration&rsquo;s own count in its
            entry. Undated releases wait apart and are never placed on the
            ruler.
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * The count head: its words over the plot, whole-number ticks in the lane,
 * and gridlines across the plot as ground. data-scale-max is its last tick,
 * which always contains the largest count.
 */
function Head({ layout }: { layout: ReleaseDatelineLayout }) {
  return (
    <div
      className="jr-dl-head"
      data-direction="count"
      data-scale-max={layout.scale.max}
    >
      <span className="jr-dl-words">
        {layout.words.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </span>
      {/* Gridlines are ground; their labels sit in the lane beside them,
          apart from the lines, so nothing is drawn under the numbers. */}
      {layout.ticks.map((tick) => (
        <span
          key={`g${tick.value}`}
          className="jr-dl-grid"
          data-zero={tick.value === 0 || undefined}
          style={{ top: tick.y, left: layout.lane }}
        />
      ))}
      {layout.ticks.map((tick) => (
        <span
          key={`t${tick.value}`}
          className="jr-dl-tick"
          style={{ top: tick.y - 8, width: layout.lane - 6 }}
        >
          {tick.value}
        </span>
      ))}
    </div>
  );
}

/** Leaders from the slots to their dates, the ruler, its ticks, label brackets and the Undated bin. */
function Lines({ layout }: { layout: ReleaseDatelineLayout }) {
  const G = RELEASE_DATELINE;
  const top = layout.baseline + G.leaderTop;
  const turn = top + G.leaderDrop;
  const tickEnd = layout.rulerY + G.tickLength;
  return (
    <svg
      className="jr-dl-lines"
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      focusable="false"
    >
      {/* One leader per ruler label: a lone release leans straight to its
          date; releases that share a label (their dates too close to name
          apart) drop to one comb, and a single leader runs from the comb's
          middle to the middle of their span on the ruler, instead of a fan
          of lines nobody can follow. The ruler's ticks keep every day. */}
      {layout.labels.map((label) => {
        const group = layout.slots.filter(
          (slot) =>
            slot.day != null &&
            slot.rulerX != null &&
            slot.day >= label.firstDay &&
            slot.day <= label.lastDay,
        );
        if (!group.length) return null;
        const first = group[0];
        const last = group[group.length - 1];
        const d =
          group.length === 1
            ? `M${first.x},${top} V${turn} L${first.rulerX},${layout.rulerY}`
            : [
                ...group.map((slot) => `M${slot.x},${top} V${turn}`),
                `M${first.x},${turn} H${last.x}`,
                `M${(first.x + last.x) / 2},${turn} L${
                  (first.rulerX! + last.rulerX!) / 2
                },${layout.rulerY}`,
              ].join(" ");
        return (
          <path
            key={label.numbers.join("-")}
            className="jr-dl-leader"
            data-releases={group.length}
            d={d}
          />
        );
      })}
      {layout.slots
        .filter((slot) => slot.day == null)
        .map((slot) => (
          <line
            key={slot.release.id}
            className="jr-dl-leader"
            x1={slot.x}
            x2={slot.x}
            y1={top}
            y2={layout.rulerY - 4}
          />
        ))}
      {layout.ruler && (
        <>
          <line
            className="jr-dl-ruler"
            x1={layout.ruler.left}
            x2={layout.ruler.right}
            y1={layout.rulerY}
            y2={layout.rulerY}
          />
          {layout.ruler.ticks.map((tick) => (
            <line
              key={tick.day}
              className="jr-dl-rtick"
              x1={tick.x}
              x2={tick.x}
              y1={layout.rulerY}
              y2={tickEnd}
            />
          ))}
          {layout.labels.map((label) => (
            <path
              key={label.numbers.join("-")}
              className="jr-dl-bracket"
              d={
                label.tickRight - label.tickLeft > 0.5
                  ? `M${label.tickLeft},${tickEnd} H${label.tickRight} M${label.anchor},${tickEnd} V${layout.labelY - 1}`
                  : `M${label.anchor},${tickEnd} V${layout.labelY - 1}`
              }
            />
          ))}
        </>
      )}
      {layout.months.map((month) =>
        month.x == null ? null : (
          <line
            key={month.x}
            className="jr-dl-mtick"
            x1={month.x}
            x2={month.x}
            y1={layout.monthY - 6}
            y2={layout.monthY - 1}
          />
        ),
      )}
      {layout.bin && (
        <path
          className="jr-dl-bin"
          d={`M${layout.bin.left + 2},${layout.rulerY - 4} V${layout.rulerY} H${
            layout.bin.left + layout.bin.width - 2
          } V${layout.rulerY - 4}`}
        />
      )}
    </svg>
  );
}

/** One release: a count bar in its provider's ink, or its mark on the baseline. */
function Slot({
  slot,
  layout,
  onFind,
}: {
  slot: ReleaseSlot;
  layout: ReleaseDatelineLayout;
  onFind?: (id: string) => void;
}) {
  const hit = Math.max(layout.barWidth, Math.min(layout.pitch - 2, 24));
  const ink = providerColor(slot.release.provider);
  return (
    <span
      className="jr-dl-slot"
      data-release={slot.release.id}
      data-state={slot.state}
      data-count={slot.release.numeric}
      data-dated={slot.day != null || undefined}
      title={slotTitle(slot)}
      onClick={onFind ? () => onFind(slot.release.id) : undefined}
      style={
        {
          left: slot.x - hit / 2,
          width: hit,
          top: layout.bandTop,
          height: layout.band,
          "--ev-ink": ink,
        } as CSSProperties
      }
    >
      {slot.height > 0 ? (
        <span
          className="jr-dl-bar ev-ink"
          style={{ height: slot.height, width: layout.barWidth }}
        />
      ) : (
        <span className="jr-dl-marks">
          {slot.state === "none" ? (
            <NoneYetMark size={layout.markSize} ink={ink} />
          ) : (
            releaseMarks(slot.release).map((state) => (
              <EvidenceMark
                key={state}
                state={state}
                size={layout.markSize}
                ink={ink}
              />
            ))
          )}
        </span>
      )}
    </span>
  );
}

/**
 * A release with nothing imported yet: the plain outline the dateline keeps
 * on its baseline, drawn like an evidence mark but with its own state
 * ("none-yet"), so nothing that tallies marks by kind counts it as a cell
 * the report left out. Its words, "none yet", stand in the legend and the
 * release list.
 */
function NoneYetMark({ size, ink }: { size: 8 | 12; ink?: string }) {
  const stroke = size === 12 ? 1.5 : 1.25;
  return (
    <svg
      className="ev-mark ev-ink jr-dl-none"
      data-state="none-yet"
      data-size={size}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ "--ev-ink": ink ?? "var(--muted)" } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x={stroke / 2}
        y={stroke / 2}
        width={size - stroke}
        height={size - stroke}
        rx={1}
        strokeWidth={stroke}
      />
    </svg>
  );
}

function slotTitle(slot: ReleaseSlot) {
  const r = slot.release;
  const when = r.releasedAt ? formatDay(r.releasedAt) : "Undated";
  // A grouped release names its own identity's count beside the total, as
  // its list entry does: the total is never one configuration's.
  const own =
    r.configurations.length > 1
      ? r.configurations.find((c) => c.modelId === r.scoredModelId)
      : undefined;
  const what =
    slot.state === "numeric"
      ? `${r.numeric} numeric ${r.numeric === 1 ? "result" : "results"}${
          own
            ? ` across ${r.configurations.length} configurations, ${own.numeric} for ${identityName(own.modelId) ?? r.name}`
            : ""
        }`
      : slot.state === "cells-only"
        ? `no numeric results · ${releaseKindsWords(r)}`
        : "none imported yet";
  return `${r.name} · ${when} · ${what}`;
}
