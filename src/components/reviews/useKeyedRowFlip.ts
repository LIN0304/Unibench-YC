import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { prefersReducedMotion } from "../../lib/motion";

/**
 * Above this many rows a change snaps into place instead of gliding
 * (Taste motion-recipes MOTION-CHART-02: a bounded mark budget). The list
 * is always complete; only the motion is skipped.
 */
const ROW_BUDGET = 80;

type Point = { x: number; y: number };

/** Reads a motion token from :root so JS motion matches the CSS grammar. */
export function motionToken(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

/** Where each keyed row sits in the container's layout (transforms ignored). */
function measure(root: HTMLElement) {
  const rows = [...root.querySelectorAll<HTMLElement>("[data-row-key]")];
  const layout = new Map<string, Point>(
    rows.map((row) => [
      row.dataset.rowKey!,
      { x: row.offsetLeft, y: row.offsetTop },
    ]),
  );
  return { rows, layout, scroll: { x: root.scrollLeft, y: root.scrollTop } };
}

/**
 * Keyed FLIP for list rows marked `data-row-key="<stable id>"`. When `key`
 * changes (a filter, a page or a new result set), rows that stay keep their
 * identity and glide from where they are shown now to their new place;
 * rows that arrive fade in where they land. Matching is by the row's own
 * id, never its position, so a filter cannot hand one record's motion to
 * another.
 *
 * Compared with the shared useFlip, this tracks both axes (directories wrap
 * into two columns on tablets), accounts for the container's own scroll,
 * and retargets from the displayed position when a new change interrupts a
 * glide (latest target wins), so rapid filtering never jumps back to a
 * stale layout. Reduced motion, a hidden tab or more than ROW_BUDGET rows
 * apply the new layout with no animation. The container must be the rows'
 * offset parent (position: relative).
 */
export function useKeyedRowFlip(
  container: RefObject<HTMLElement | null>,
  key: string,
) {
  const layout = useRef(new Map<string, Point>());
  const scroll = useRef<Point>({ x: 0, y: 0 });
  const lastKey = useRef<string | null>(null);
  const running = useRef(new Map<string, Animation>());

  // Runs after every commit: other renders (an expanded row, a poll) can
  // move rows too, so the remembered layout is always the latest one.
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const current = measure(root);
    const previous = layout.current;
    const previousScroll = scroll.current;
    layout.current = current.layout;
    scroll.current = current.scroll;
    const changed = lastKey.current !== null && lastKey.current !== key;
    lastKey.current = key;
    if (!changed) return;

    const { rows } = current;
    const animations = running.current;
    // A list in a hidden tab panel has no layout to travel through.
    const animate =
      previous.size > 0 &&
      rows.length <= ROW_BUDGET &&
      !prefersReducedMotion() &&
      !document.hidden &&
      root.getClientRects().length > 0 &&
      typeof rows[0]?.animate === "function";

    // Read where interrupted rows are displayed right now, before any
    // animation is cancelled, so every write below follows every read.
    const shown = new Map<string, Point & { opacity: number }>();
    if (animate)
      for (const row of rows) {
        const id = row.dataset.rowKey!;
        if (!animations.has(id)) continue;
        const style = getComputedStyle(row);
        const matrix = new DOMMatrixReadOnly(
          style.transform === "none" ? undefined : style.transform,
        );
        shown.set(id, {
          x: matrix.m41,
          y: matrix.m42,
          opacity: Number.parseFloat(style.opacity) || 0,
        });
      }

    // Stale glides never finish on top of the new layout.
    for (const [id, animation] of animations)
      if (!animate || !current.layout.has(id) || shown.has(id)) {
        animation.cancel();
        animations.delete(id);
      }
    if (!animate) return;

    const glide = Number.parseFloat(
      motionToken("--motion-continuity", "340ms"),
    );
    const arrive = Number.parseFloat(motionToken("--motion-disclose", "200ms"));
    const standard = motionToken(
      "--ease-standard",
      "cubic-bezier(0.2, 0, 0, 1)",
    );
    const enter = motionToken(
      "--ease-enter",
      "cubic-bezier(0.05, 0.7, 0.1, 1)",
    );
    for (const row of rows) {
      const id = row.dataset.rowKey!;
      const to = current.layout.get(id)!;
      const from = previous.get(id);
      const displayed = shown.get(id);
      let animation: Animation | null = null;
      if (!from) {
        // A row that was not in the previous set arrives where it lands.
        animation = row.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: arrive,
          easing: enter,
        });
      } else {
        const dx =
          from.x -
          previousScroll.x +
          (displayed?.x ?? 0) -
          (to.x - current.scroll.x);
        const dy =
          from.y -
          previousScroll.y +
          (displayed?.y ?? 0) -
          (to.y - current.scroll.y);
        const fading = displayed !== undefined && displayed.opacity < 0.99;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || fading)
          animation = row.animate(
            [
              {
                transform: `translate(${dx}px, ${dy}px)`,
                opacity: fading ? displayed.opacity : 1,
              },
              { transform: "none", opacity: 1 },
            ],
            { duration: glide, easing: standard },
          );
      }
      if (!animation) continue;
      const settled = animation;
      animations.set(id, settled);
      settled.onfinish = () => {
        if (animations.get(id) === settled) animations.delete(id);
      };
    }
  });

  // Scrolling the list or resizing it moves rows without a render; keep
  // the remembered geometry current so the next change starts from where
  // rows really are.
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const onScroll = () => {
      scroll.current = { x: root.scrollLeft, y: root.scrollTop };
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            const current = measure(root);
            layout.current = current.layout;
            scroll.current = current.scroll;
          });
    observer?.observe(root);
    return () => {
      root.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [container]);

  useEffect(() => {
    const animations = running.current;
    return () => {
      for (const animation of animations.values()) animation.cancel();
      animations.clear();
    };
  }, []);
}
