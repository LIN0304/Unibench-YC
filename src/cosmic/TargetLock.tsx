import type { CSSProperties } from "react";

/**
 * The target-lock reticle (docs/COSMIC.md §2.4.3), adapted from LIN0304/
 * ray-blog app/cosmic-scale/interactions/TargetLock.tsx @42a3fb2 (same
 * owner). The reference rides the pointer over the whole page; UniBench
 * keeps it to interactive marks in charts and the graph: a page unit
 * renders it inside the positioned chart frame with the hovered or focused
 * mark's box, and four cream arms close onto it in 140ms. It is the
 * cursor ([data-cursor], a STATE for the audits), aria-hidden, never takes
 * the pointer, and shows nothing when `box` is null. Under reduced motion
 * it jumps instead of closing.
 */
export function TargetLock({
  box,
  pad = 4,
  className = "",
}: {
  box: { x: number; y: number; width: number; height: number } | null;
  pad?: number;
  className?: string;
}) {
  if (!box) return null;
  return (
    <span
      className={`cs-target-lock ${className}`.trim()}
      data-cursor=""
      aria-hidden="true"
      style={
        {
          "--lock-x": `${Math.round(box.x - pad)}px`,
          "--lock-y": `${Math.round(box.y - pad)}px`,
          "--lock-w": `${Math.round(box.width + pad * 2)}px`,
          "--lock-h": `${Math.round(box.height + pad * 2)}px`,
        } as CSSProperties
      }
    />
  );
}
