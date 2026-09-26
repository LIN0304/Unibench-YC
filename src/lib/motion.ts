import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

/** Runs a synchronous React state update inside a View Transition when supported. */
export function withViewTransition(update: () => void) {
  const doc = document as TransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion() || doc.hidden) {
    update();
    return;
  }
  doc.startViewTransition(() => flushSync(update));
}

/** Counts from zero to `value` once, the first time the element is visible. */
export function useCountUp(value: number, duration = 900) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(() =>
    prefersReducedMotion() ? value : 0,
  );
  const started = useRef(false);

  useEffect(() => {
    const node = ref.current;
    if (
      prefersReducedMotion() ||
      !node ||
      typeof IntersectionObserver === "undefined"
    ) {
      setShown(value);
      return;
    }
    if (started.current) {
      setShown(value);
      return;
    }
    let frame = 0;
    const run = () => {
      started.current = true;
      const start = performance.now();
      const tick = (now: number) => {
        // rAF timestamps can precede the performance.now() taken when scheduling.
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        setShown(Math.round(value * (1 - Math.pow(1 - t, 4))));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      run();
    });
    observer.observe(node);
    // Hidden documents never paint; show the final value rather than zero.
    const fallback = window.setTimeout(() => {
      if (!started.current) setShown(value);
    }, 1600);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, [value, duration]);

  return [ref, shown] as const;
}

const REVEAL_SELECTOR = [
  ".panel",
  ".evidence-strata",
  ".kinetic-observatory",
  ".stats-strip",
  ".ov-row",
  ".ov-shortcuts",
  ".jr-featured",
  ".jr-grid > li",
].join(",");

/**
 * Staggers sections into view as they scroll in. Elements are only hidden once
 * JS has marked them pending, so content never disappears if this fails.
 */
export function useScrollReveal(root: HTMLElement | null, key: string) {
  useEffect(() => {
    if (
      !root ||
      prefersReducedMotion() ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const targets = [
      ...root.querySelectorAll<HTMLElement>(REVEAL_SELECTOR),
    ].filter((el) => !el.parentElement?.closest(REVEAL_SELECTOR));
    const viewport = window.innerHeight;
    const pending = targets.filter(
      (el) => el.getBoundingClientRect().top > viewport * 0.92,
    );
    pending.forEach((el) => el.classList.add("reveal-pending"));
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("reveal-in");
          entry.target.classList.remove("reveal-pending");
          observer.unobserve(entry.target);
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    pending.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      pending.forEach((el) => el.classList.remove("reveal-pending"));
    };
  }, [root, key]);
}

const EDGE_SELECTOR = ".strata-scroll, .provider-filter-rail, .view-tabs";

/** Removes the right-edge fade on horizontal scrollers once there is nothing more to see. */
export function useScrollEdgeFades(root: HTMLElement | null, key: string) {
  useEffect(() => {
    if (!root) return;
    const update = (el: Element) =>
      el.classList.toggle(
        "is-scrolled-end",
        el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
      );
    const all = () => root.querySelectorAll(EDGE_SELECTOR).forEach(update);
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.matches(EDGE_SELECTOR))
        update(target);
    };
    all();
    const resize = new ResizeObserver(all);
    resize.observe(root);
    root.addEventListener("scroll", onScroll, true);
    return () => {
      resize.disconnect();
      root.removeEventListener("scroll", onScroll, true);
    };
  }, [root, key]);
}

/**
 * FLIP-animates children marked with `data-flip="<stable key>"` whenever `key`
 * changes: rows that move glide to their new place, new rows fade in.
 * The container must be the rows' offset parent (position: relative).
 */
export function useFlip(container: RefObject<HTMLElement | null>, key: string) {
  const positions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const rows = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    const next = new Map(rows.map((row) => [row.dataset.flip!, row.offsetTop]));
    const animate = !prefersReducedMotion() && positions.current.size > 0;
    if (animate && typeof rows[0]?.animate === "function")
      for (const row of rows) {
        const before = positions.current.get(row.dataset.flip!);
        const after = next.get(row.dataset.flip!)!;
        if (before === undefined)
          row.animate(
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
        else if (Math.abs(before - after) > 0.5)
          row.animate(
            [
              { transform: `translateY(${before - after}px)` },
              { transform: "none" },
            ],
            { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
      }
    positions.current = next;
  }, [container, key]);
}
