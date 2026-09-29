import { useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { ScaleSpec } from "../../lib/modelCard.types";
import { strideLabels } from "./labelStride";
import "./evidence.css";

/** Where a tick sits on the scale, as a percentage of the head (0–100). */
const at = (scale: ScaleSpec, value: number) => {
  const span = scale.max - scale.min;
  if (!(span > 0)) return 0;
  return Math.min(100, Math.max(0, ((value - scale.min) / span) * 100));
};

// Ticks are nice values; the format still caps them at two decimals and
// groups thousands ("1,500"). A hyphen-minus, not "−", so a negative tick
// reads the same as the report's own "-9.0".
const tickFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});
const tickLabel = (tick: number) => tickFormat.format(tick === 0 ? 0 : tick);

/** "% · higher is better", "Elo · this report's range, not from zero · …". */
function scaleWords(scale: ScaleSpec) {
  const qualifier =
    scale.kind === "range"
      ? scale.caption || "this report's range, not from zero"
      : scale.kind === "signed"
        ? scale.caption || "signed · zero line"
        : "";
  return [
    scale.unit,
    qualifier,
    scale.direction === "higher" ? "higher is better" : "lower is better",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Minimum clear space between two printed tick labels, in ems of their
 * type: about 9px at 12px, so "3,250" and "3,300" never read as one run.
 */
const LABEL_GAP_EM = 0.75;

/**
 * The scale printed outside the frame, like a dimension line on a drawing:
 * the unit and direction in words, nice ticks, and extension lines that
 * cross the frame rule and continue as the rows' spine. Place it in the
 * same lane as the ScaleTracks it measures; it uses the same positions.
 * `placement` says which side of the frame it sits on; `compact` is the
 * inline head printed above a row whose scale breaks from the row above.
 * It repeats what every row already says in its name, so it is aria-hidden.
 * `words` replaces the unit-and-direction line for a count head: a count of
 * records has no better direction, so it says what it counts instead
 * ("distinct catalog records · a count, not a ranking"). `data-scale-max`
 * exposes the scale's last tick, so a test can check it contains its data.
 */
export function DimensionHead({
  scale,
  placement = "above",
  compact = false,
  className,
  words,
}: {
  scale: ScaleSpec;
  placement?: "above" | "below";
  compact?: boolean;
  className?: string;
  words?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tickKey = scale.ticks.join(",");

  // At narrow widths some labels would collide. Print every k-th label at
  // an even stride (labelStride.ts), counted from the first tick or a signed
  // scale's zero; the thinned ticks keep their extension lines.
  const anchor =
    scale.kind === "signed" ? Math.max(0, scale.ticks.indexOf(0)) : 0;
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const labels = [...root.querySelectorAll<HTMLElement>(".ev-head-label")];
    if (labels.length < 2) return;
    const fit = () => {
      for (const label of labels) {
        label.removeAttribute("data-thin");
        label.removeAttribute("data-clamp");
      }
      // A centred label near an end would leave the plot lane: anchor it
      // inward instead, so it never runs into the next lane's text.
      const frame = root.getBoundingClientRect();
      for (const label of labels) {
        const box = label.getBoundingClientRect();
        if (box.left < frame.left - 0.5) label.dataset.clamp = "start";
        else if (box.right > frame.right + 0.5) label.dataset.clamp = "end";
      }
      const boxes = labels.map((label) => label.getBoundingClientRect());
      if (!boxes.some((box) => box.width > 0)) return;
      const size = parseFloat(getComputedStyle(labels[0]).fontSize) || 12;
      const keep = new Set(strideLabels(boxes, size * LABEL_GAP_EM, anchor));
      labels.forEach((label, i) => {
        if (!keep.has(i)) label.setAttribute("data-thin", "");
      });
    };
    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(root);
    // Web fonts change label widths once they load.
    document.fonts?.ready.then(fit).catch(() => undefined);
    return () => observer?.disconnect();
  }, [tickKey, scale.min, scale.max, compact, placement, anchor]);

  if (scale.kind === "none") return null;
  return (
    <div
      ref={ref}
      className={["ev-head", className].filter(Boolean).join(" ")}
      data-placement={placement}
      data-kind={scale.kind}
      data-direction={words !== undefined ? "count" : scale.direction}
      data-compact={compact || undefined}
      data-scale-max={scale.max}
      aria-hidden="true"
    >
      <span className="ev-head-words">{words ?? scaleWords(scale)}</span>
      <span className="ev-head-scale">
        {scale.ticks.map((tick) => {
          const x = at(scale, tick);
          return (
            <span
              key={tick}
              className="ev-head-tick"
              style={{ "--at": `${x}%` } as CSSProperties}
              // A label on the scale's own end anchors inward.
              data-edge={x <= 0.5 ? "start" : x >= 99.5 ? "end" : undefined}
              data-zero={(scale.kind === "signed" && tick === 0) || undefined}
            >
              <span className="ev-head-label">{tickLabel(tick)}</span>
            </span>
          );
        })}
      </span>
    </div>
  );
}
