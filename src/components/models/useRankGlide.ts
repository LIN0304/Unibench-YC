import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { prefersReducedMotion } from "../../lib/motion";

/* Mirrors --motion-continuity / --motion-disclose and --ease-standard in
   polish.css: a row travels at the same pace and curve as the other
   continuity moves on the page, and never overshoots its new rank. */
const GLIDE_MS = 340;
const ENTER_MS = 200;
const STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
/** Above this many rows the new order simply appears (Taste: bounded work). */
const ROW_BUDGET = 40;

const layoutTops = (root: HTMLElement) =>
  new Map(
    [...root.querySelectorAll<HTMLElement>(":scope > [data-flip]")].map(
      (row) => [row.dataset.flip!, row.offsetTop],
    ),
  );

/** How far a row is currently drawn from its layout position. */
const drawnShift = (row: HTMLElement) => {
  const transform = getComputedStyle(row).transform;
  return transform && transform !== "none"
    ? new DOMMatrixReadOnly(transform).m42
    : 0;
};

/**
 * Keeps each score row's identity when the ranking changes. Rows carry
 * `data-flip="<model id>"`; when `key` (the measure plus the ranked order)
 * changes, a row that persists glides from where it was drawn to its new
 * rank, a new row fades in, and a row that left is simply gone. Only the
 * row travels: what its bar and value mean is the caller's business.
 *
 * Latest order wins. A new key cancels the glides in flight and starts
 * each row from where it is drawn at that moment, not from its last
 * resting place, so A→B→C never replays the obsolete B. Reduced motion,
 * a first placement or an oversized list lands in place.
 */
export function useRankGlide(
  container: RefObject<HTMLElement | null>,
  key: string,
) {
  const drawn = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) {
      // Nothing is drawn; the next rows are a first placement.
      drawn.current = new Map();
      return;
    }
    const before = drawn.current;
    const after = layoutTops(root);
    drawn.current = after;
    const glides: Animation[] = [];
    if (
      before.size &&
      after.size <= ROW_BUDGET &&
      !prefersReducedMotion() &&
      typeof root.animate === "function"
    )
      for (const row of root.querySelectorAll<HTMLElement>(
        ":scope > [data-flip]",
      )) {
        const id = row.dataset.flip!;
        const from = before.get(id);
        const to = after.get(id)!;
        if (from === undefined)
          glides.push(
            row.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: ENTER_MS,
              easing: STANDARD,
            }),
          );
        else if (Math.abs(from - to) > 0.5)
          glides.push(
            row.animate(
              [{ transform: `translateY(${from - to}px)` }, { transform: "none" }],
              { duration: GLIDE_MS, easing: STANDARD },
            ),
          );
      }
    // Text can rewrap when the chart is resized; keep the resting places
    // true so the next reorder starts from where rows really are.
    const resize = new ResizeObserver(() => {
      if (glides.every((glide) => glide.playState !== "running"))
        drawn.current = layoutTops(root);
    });
    resize.observe(root);
    return () => {
      resize.disconnect();
      // React has already committed the next order, so each row's layout
      // position is new; its drawn position is the old resting place plus
      // whatever shift its glide still applies.
      for (const glide of glides) {
        const row = (glide.effect as KeyframeEffect | null)?.target;
        if (
          glide.playState === "running" &&
          row instanceof HTMLElement &&
          row.isConnected
        ) {
          const id = row.dataset.flip!;
          const rest = drawn.current.get(id);
          if (rest !== undefined)
            drawn.current.set(id, rest + drawnShift(row));
        }
        glide.cancel();
      }
    };
  }, [container, key]);
}
