import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import type { CardSource, ModelCard } from "../../lib/modelCard.types";
import { DATELINE, datelineLayout, formatDay } from "../../lib/modelCardLayout";
import type { DatelineLayout, DatelineSlot } from "../../lib/modelCardLayout";
import { providerColor } from "../../lib/modelScores";
import { EvidenceMark } from "../evidence/EvidenceMark";
import "./mc-diagrams.css";

/**
 * The inline size of an element, in whole pixels, kept current by a
 * ResizeObserver. It starts at 0: the first layout effect measures before
 * the browser paints, so nothing is drawn at a guessed width. It is the
 * laid-out width (offsetWidth), not the client rect's: a scroll reveal may
 * be scaling the element when the observer first reports, and a transform
 * never reports again when it ends.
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

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** "9 July 2026": dates spoken in full for the accessible summary. */
const spokenDay = (date: string) =>
  new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** "[3–4]" for consecutive report numbers, "[3]" for one. */
const refs = (numbers: number[]) =>
  numbers.length === 1
    ? `[${numbers[0]}]`
    : `[${numbers[0]}–${numbers[numbers.length - 1]}]`;

/** Everything a stack draws, in the order it draws it: numbers first. */
type StackState =
  | "numeric"
  | "not-reported"
  | "unlabeled-chart-point"
  | "not-applicable";
function stackMarks(slot: DatelineSlot): StackState[] {
  const { numeric, notReported, unlabeled, notApplicable } = slot.stack;
  return [
    ...Array<StackState>(numeric).fill("numeric"),
    ...Array<StackState>(notReported).fill("not-reported"),
    ...Array<StackState>(unlabeled).fill("unlabeled-chart-point"),
    ...Array<StackState>(notApplicable).fill("not-applicable"),
  ];
}

/** "4 without a number: 4 plotted without a number". */
function withoutWords(source: CardSource) {
  const without = source.notReported + source.unlabeled + source.notApplicable;
  if (!without) return "0";
  const kinds = [
    source.notReported && `${source.notReported} not reported`,
    source.unlabeled && `${source.unlabeled} plotted without a number`,
    source.notApplicable && `${source.notApplicable} not applicable`,
  ].filter(Boolean);
  return `${without}: ${kinds.join(" · ")}`;
}

/** The dateline's one-sentence summary, for its role="img" name. */
function summary(card: ModelCard, layout: DatelineLayout) {
  const dated = layout.slots;
  const parts = [
    `Dateline of the ${plural(card.sources.length, "report")} on this card`,
  ];
  if (dated.length)
    parts.push(
      dated.length === 1
        ? `1 dated, published ${spokenDay(dated[0].date!)}`
        : `${dated.length} dated, from ${spokenDay(dated[0].date!)} to ${spokenDay(
            dated[dated.length - 1].date!,
          )}, in publication order`,
    );
  if (layout.undatedSlots.length)
    parts.push(
      `${layout.undatedSlots.length} undated, kept apart from the dates`,
    );
  // The name describes what is drawn: the release is a mark on the ruler,
  // so with no ruler (no report here is dated) it is named as not placed.
  const release = card.release;
  let said: string | null = null;
  if (release.releasedAt && release.state === "verified")
    said = `release on ${spokenDay(release.releasedAt)}, verified`;
  else if (release.releasedAt && release.state === "recorded-unverified")
    said = `release date recorded as ${spokenDay(release.releasedAt)}, not verified`;
  if (said)
    parts.push(
      layout.release
        ? said
        : `${said}, not placed: no report here is dated, so there is no date ruler`,
    );
  return `${parts.join("; ")}. Each report's cells are listed in the table that follows.`;
}

/**
 * The ruler under the slots: true dates, leaders from each slot's stack to
 * its date, merged date labels, the release diamond, and the Undated bin
 * after its "≈" break. Lines are one SVG; every word is real text.
 */
function Ruler({
  layout,
  releaseState,
}: {
  layout: DatelineLayout;
  releaseState: "verified" | "recorded-unverified" | null;
}) {
  const { ruler, slots, undatedSlots, bin, rulerY, stackTop } = layout;
  const stemFrom = (slot: DatelineSlot) =>
    stackTop +
    Math.max(1, Math.ceil(slot.stack.cells / layout.stackColumns)) *
      DATELINE.markPitch -
    (DATELINE.markPitch - DATELINE.markSize) +
    3;
  const leaderTop = stackTop + layout.stackHeight + DATELINE.stackGap;
  const labelTop = rulerY + DATELINE.labelTop;
  const release = layout.release;
  return (
    <>
      <svg
        className="mc-dl-lines"
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        aria-hidden="true"
        focusable="false"
      >
        {/* Each slot drops a stem from its stack, then leans to its date. */}
        {slots.map((slot) => (
          <polyline
            key={slot.number}
            className="mc-dl-leader"
            points={`${slot.x},${stemFrom(slot)} ${slot.x},${leaderTop} ${slot.rulerX},${rulerY}`}
          />
        ))}
        {ruler && (
          <>
            <line
              className="mc-dl-ruler"
              x1={ruler.left}
              x2={ruler.right}
              y1={rulerY}
              y2={rulerY}
            />
            {ruler.ticks.map((tick) => (
              <line
                key={tick.day}
                className="mc-dl-tick"
                x1={tick.x}
                x2={tick.x}
                y1={rulerY}
                y2={rulerY + DATELINE.tickLength}
              />
            ))}
            {layout.labels.map((label) => {
              // A merged label brackets the ticks it names; a second-row
              // label hangs on its own leader, clear of the first row.
              const y = rulerY + DATELINE.tickLength;
              const bracket =
                label.tickRight - label.tickLeft > 0.5
                  ? `M${label.tickLeft},${y} H${label.tickRight} M${label.anchor},${y} `
                  : `M${label.anchor},${y} `;
              const end = labelTop + label.row * DATELINE.labelRowHeight - 1;
              return (
                <path
                  key={label.numbers.join("-")}
                  className="mc-dl-label-leader"
                  d={`${bracket}V${end}`}
                />
              );
            })}
          </>
        )}
        {bin && (
          <>
            {undatedSlots.map((slot) => (
              <line
                key={slot.number}
                className="mc-dl-leader"
                x1={slot.x}
                x2={slot.x}
                y1={stemFrom(slot)}
                y2={rulerY}
              />
            ))}
            <path
              className="mc-dl-bin"
              d={`M${bin.left + 2},${rulerY - 4} V${rulerY} H${bin.left + bin.width - 2} V${rulerY - 4}`}
            />
          </>
        )}
        {release && releaseState && (
          <path
            className="mc-dl-release"
            data-state={releaseState}
            d={`M${release.x},${rulerY - 6} l6,6 l-6,6 l-6,-6 z`}
          />
        )}
      </svg>
      {layout.labels.map((label) => (
        <span
          key={label.numbers.join("-")}
          className="mc-dl-label"
          data-row={label.row}
          style={{
            left: label.left,
            top: labelTop + label.row * DATELINE.labelRowHeight,
            width: label.width,
          }}
        >
          {label.text}
        </span>
      ))}
      {layout.breakX != null && (
        <span
          className="mc-dl-break"
          style={{ left: layout.breakX, top: rulerY }}
          aria-hidden="true"
        >
          ≈
        </span>
      )}
      {bin && (
        <span
          className="mc-dl-label mc-dl-bin-label"
          style={{ left: bin.labelLeft, top: labelTop, width: bin.labelWidth }}
        >
          {bin.label}
        </span>
      )}
    </>
  );
}

/** One report's column of cells, hanging from the top axis. */
function Stack({
  slot,
  columns,
  top,
  ink,
}: {
  slot: DatelineSlot;
  columns: number;
  top: number;
  ink: string;
}) {
  const marks = stackMarks(slot);
  // A stack with fewer cells than the layout's columns is only as wide as
  // its marks, so it stays centred on its [n] and its leader's stem.
  const own = Math.max(1, Math.min(columns, marks.length));
  const width =
    own * DATELINE.markPitch - (DATELINE.markPitch - DATELINE.markSize);
  return (
    <span
      className="mc-dl-stack"
      style={
        {
          left: slot.x - width / 2,
          top,
          width,
          "--mc-dl-cols": own,
        } as CSSProperties
      }
    >
      {marks.map((state, i) => (
        <EvidenceMark key={i} state={state} size={8} ink={ink} />
      ))}
    </span>
  );
}

/**
 * The dateline (C1): where every number on the card comes from, over time.
 * Dated reports take ordinal slots in publication order, each with a stack
 * of its cells by kind; leaders run from the slots to a ruler at their true
 * dates, whose labels merge rather than overprint. Undated reports sit in
 * their own bin after a "≈" break and never touch the ruler. The release
 * is a diamond on the ruler: filled when verified, dashed when only
 * recorded.
 *
 * variant="cover" sits on the numeral's caption rule: its top axis is that
 * rule, running on to the bleed edge. variant="sources" returns at the head
 * of the Sources list with the same slot x-scale; each source entry carries
 * a tick at its slot x (mc-diagrams.css), so date order reads as a
 * staircase. Both are static.
 */
export function McDateline({
  card,
  variant,
}: {
  card: ModelCard;
  variant: "cover" | "sources";
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const width = useInlineSize(plotRef);
  const layout = useMemo(() => datelineLayout(card, { width }), [card, width]);
  if (card.sources.length === 0) return null;

  const ink = providerColor(card.identity.provider);
  const releaseState =
    card.release.state === "not-established" ? null : card.release.state;
  const bySlot = new Map(card.sources.map((s) => [s.number, s]));
  const allSlots = [...layout.slots, ...layout.undatedSlots];

  if (variant === "sources") {
    // The same slot scale, without stacks or dates: the entries below carry
    // their own dates, and their ticks step right in publication order.
    const headTop = 22;
    const height = headTop + 16 + 10;
    const caption = "In publication order";
    const captionFits =
      layout.slots.length > 0 &&
      caption.length * DATELINE.charWidth + 8 <= layout.datedWidth;
    return (
      <figure
        className="mc-dateline"
        data-variant="sources"
        data-dated={layout.slots.length}
        data-undated={layout.undatedSlots.length}
      >
        <figcaption className="mc-dl-caption">
          The cover’s report slots return here: each source below is marked at
          its slot, so publication order reads as a staircase
          {layout.undatedSlots.length ? "; undated reports sit apart" : ""}.
        </figcaption>
        <div
          ref={plotRef}
          className="mc-dl-plot"
          role="img"
          aria-label={`Report numbers on the same slot scale as the cover dateline: ${
            layout.slots.length
              ? `reports ${refs(layout.slots.map((s) => s.number))} in publication order`
              : "no dated reports"
          }${
            layout.undatedSlots.length
              ? `, then ${plural(layout.undatedSlots.length, "undated report")}`
              : ""
          }.`}
          style={{ height }}
        >
          {width > 0 && (
            <>
              <span className="mc-dl-rule" style={{ top: headTop + 16 }} />
              {captionFits && (
                <span
                  className="mc-dl-label mc-dl-order"
                  style={{ left: 0, top: 0 }}
                >
                  {caption}
                </span>
              )}
              {layout.bin && (
                <span
                  className="mc-dl-label mc-dl-bin-label"
                  style={{
                    left: layout.bin.labelLeft,
                    top: 0,
                    width: layout.bin.labelWidth,
                  }}
                >
                  {layout.bin.label}
                </span>
              )}
              {layout.breakX != null && (
                <span
                  className="mc-dl-break"
                  style={{ left: layout.breakX, top: headTop + 16 }}
                  aria-hidden="true"
                >
                  ≈
                </span>
              )}
              {allSlots.map((slot) => (
                <span
                  key={slot.number}
                  className="mc-dl-n"
                  data-dated={slot.date ? "" : undefined}
                  style={{ left: slot.x, top: headTop }}
                >
                  [{slot.number}]
                </span>
              ))}
              {allSlots.map((slot) => (
                <span
                  key={slot.number}
                  className="mc-dl-drop"
                  style={{ left: slot.x, top: headTop + 16 }}
                />
              ))}
            </>
          )}
        </div>
      </figure>
    );
  }

  return (
    <figure
      className="mc-dateline"
      data-variant="cover"
      data-compact={layout.compact || undefined}
      data-dated={layout.slots.length}
      data-undated={layout.undatedSlots.length}
    >
      <div
        ref={plotRef}
        className="mc-dl-plot"
        role="img"
        aria-label={summary(card, layout)}
        style={{ height: width > 0 ? layout.height : undefined }}
      >
        {/* The top axis: the numeral's caption rule, on to the bleed edge. */}
        <span className="mc-dl-axis" />
        {width > 0 && (
          <>
            {allSlots.map((slot) => (
              <span
                key={slot.number}
                className="mc-dl-n"
                data-dated={slot.date ? "" : undefined}
                style={{ left: slot.x, top: DATELINE.headTop }}
              >
                [{slot.number}]
              </span>
            ))}
            <span className="mc-dl-stacks">
              {allSlots.map((slot) => (
                <Stack
                  key={slot.number}
                  slot={slot}
                  columns={layout.stackColumns}
                  top={layout.stackTop}
                  ink={ink}
                />
              ))}
            </span>
            <Ruler layout={layout} releaseState={releaseState} />
          </>
        )}
      </div>
      {layout.compact && layout.dateList.length > 0 && (
        <ol className="mc-dl-dates" aria-label="Publication dates">
          {layout.dateList.map((entry) => (
            <li key={entry.numbers.join("-")}>
              <span className="mc-dl-ref">{refs(entry.numbers)}</span>{" "}
              {entry.text}
            </li>
          ))}
        </ol>
      )}
      <figcaption className="mc-dl-caption">
        <span className="mc-dl-title">
          Where every number comes from, over time
        </span>
        <span className="mc-dl-legend">
          <span>
            <EvidenceMark state="numeric" size={8} ink={ink} /> numeric
          </span>
          <span>
            <EvidenceMark state="not-reported" size={8} ink={ink} /> not
            reported
          </span>
          <span>
            <EvidenceMark state="unlabeled-chart-point" size={8} ink={ink} />{" "}
            plotted without a number
          </span>
          <span>
            <EvidenceMark state="not-applicable" size={8} ink={ink} /> not
            applicable
          </span>
          {releaseState && layout.release && (
            <span>
              <svg
                className="mc-dl-release-key"
                data-state={releaseState}
                width="12"
                height="12"
                viewBox="-6 -6 12 12"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M0,-5 l5,5 l-5,5 l-5,-5 z" />
              </svg>{" "}
              {releaseState === "verified"
                ? `release, ${formatDay(card.release.releasedAt)}, verified`
                : `release date recorded as ${formatDay(card.release.releasedAt)}, not verified`}
            </span>
          )}
        </span>
        <span className="mc-dl-note">
          {layout.slots.length > 0
            ? "Slots follow publication order; the ruler below them is to true dates."
            : "No report here is dated, so there is no date ruler."}
          {layout.undatedSlots.length > 0 &&
            layout.slots.length > 0 &&
            " Undated reports stay in their own bin and are never placed on the ruler."}
        </span>
      </figcaption>
      <details className="mc-dl-table">
        <summary>Show as table</summary>
        <table>
          <caption className="sr-only">
            Reports on this card, in publication order, with their cells
          </caption>
          <thead>
            <tr>
              <th scope="col">Report</th>
              <th scope="col">Published</th>
              <th scope="col">Numeric</th>
              <th scope="col">Without a number</th>
            </tr>
          </thead>
          <tbody>
            {allSlots.map((slot) => {
              const source = bySlot.get(slot.number)!;
              return (
                <tr key={slot.number}>
                  <th scope="row">
                    <span className="mc-dl-ref">[{slot.number}]</span>{" "}
                    {slot.name}
                  </th>
                  <td>{slot.date ? formatDay(slot.date) : "Undated"}</td>
                  <td>{source.numeric}</td>
                  <td>{withoutWords(source)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
