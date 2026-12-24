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

/** How a block arrives; each has its keyframes in motion.css. */
export type Reveal =
  | "rise"
  | "lift"
  | "wipe"
  | "left"
  | "right"
  | "zoom"
  | "cascade"
  | "fade";

/**
 * Scroll choreography, first match wins: figures lift, headings wipe up,
 * paired columns slide in from their own side, covers and diagrams settle,
 * collections cascade and everything else rises. Blocks holding a slider
 * only fade. Frontier lab runs its own section reveals and is left to them.
 */
export const CHOREOGRAPHY: [selector: string, reveal: Reveal][] = [
  [
    ".ov-kpis > *, .stats-strip > *, .fl-evidence-totals > *, .live-metrics > *, .evidence-metrics > *, .rv-inventory > *, .comparison-summary > *, .jr-points, .jr-note, .jr-callout",
    "lift",
  ],
  [
    ".live-section-heading, .jr-section-head, .model-directory-heading, .strata-header, .comparison-heading, .release-chart-panel > .panel-header, .ov-card-head, .jr-masthead, .jr-prose > h2, .jr-roundup h2, .jr-more > h2",
    "wipe",
  ],
  [
    ".ov-row > :first-child, .evidence-two-col > :first-child, .strata-workspace > :first-child, .rv-layout > :first-child, .observatory-layout > :first-child, .jr-pull",
    "left",
  ],
  [
    ".ov-row > :last-child, .evidence-two-col > :last-child, .strata-workspace > :last-child, .rv-layout > :last-child, .observatory-layout > :last-child",
    "right",
  ],
  [
    ".jr-featured-art, .jr-banner, .jr-table, .obs-instrument, .protocol-flow, .ontology-diagram, .comparison-empty, .live-connection",
    "zoom",
  ],
  [
    ".jr-grid > li, .jr-steps > li, .jr-desk-list > li, .jr-releases > li, .ov-journal-grid > li, .ov-shortcuts > *, .model-directory-grid > *, .ontology-domain-grid > *, .facet-grid > *, .sources-grid > *, .release-selector > *, .release-bars > *, .release-source-cards > *, .live-price-list > *, .prose-panel > details, .rv-records > *",
    "cascade",
  ],
  [
    ".panel, .evidence-strata, .timeline-v2, .live-intro, .live-control-room, .rv-intro, .rv-legend, .rv-featured, .mission-command, .mission-flight, .data-notice, .view-intro, .jr-front, .jr-path, .jr-essays, .jr-desk, .jr-featured, .jr-toolbar, .jr-article-head, .jr-prose > :is(ul, ol), .jr-series, .jr-related, .jr-pager",
    "rise",
  ],
];

const SKIP = ".frontier-lab, .continuum-host";
/** A block holding a slider only fades in, so a handle never moves under the pointer. */
const STILL = 'input[type="range"], [role="slider"]';

/**
 * Plays the choreography for a view. Blocks already on screen play their
 * motion once as the page arrives (top-level sections keep .view-enter);
 * the rest wait, hidden, and play it as they scroll in, cascading when
 * several arrive together. Elements are only hidden once JS has marked them
 * pending, so content never disappears if this fails, and reduced motion
 * skips all of it.
 */
export function useScrollReveal(root: HTMLElement | null, key: string) {
  useLayoutEffect(() => {
    if (
      !root ||
      prefersReducedMotion() ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const seen = new Set<Element>();
    const targets: HTMLElement[] = [];
    for (const [selector, reveal] of CHOREOGRAPHY)
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        if (seen.has(el) || el.closest(SKIP)) continue;
        seen.add(el);
        el.dataset.reveal =
          el.matches(STILL) || el.querySelector(STILL) ? "fade" : reveal;
        targets.push(el);
      }
    targets.sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    const play = (el: HTMLElement, delay: number) => {
      el.style.setProperty("--reveal-delay", `${delay}ms`);
      el.classList.remove("reveal-pending");
      el.classList.add("reveal-in");
    };
    const fold = window.innerHeight * 0.92;
    // Measure every block before marking any. Each class written below
    // invalidates style, so a read after it would force a fresh layout,
    // once per block; blocks are also judged by where they sit, not by an
    // ancestor's entrance offset.
    const boxes = targets.map((el) => el.getBoundingClientRect());
    const pending: HTMLElement[] = [];
    let arriving = 0;
    targets.forEach((el, index) => {
      const box = boxes[index];
      if (!box.width && !box.height) return;
      if (box.top > fold) {
        el.classList.add("reveal-pending");
        pending.push(el);
      } else if (el.parentElement !== root) {
        play(el, 90 + Math.min(arriving++, 10) * 55);
      }
    });
    const observer = new IntersectionObserver(
      (entries) => {
        let batch = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          play(entry.target as HTMLElement, Math.min(batch++, 8) * 70);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    pending.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      for (const el of targets) {
        el.classList.remove("reveal-pending", "reveal-in");
        el.style.removeProperty("--reveal-delay");
        delete el.dataset.reveal;
      }
    };
  }, [root, key]);
}

/**
 * Scroll-linked page motion: `--scroll-progress` (0–1) on the progress line
 * and `--header-scroll` (px scrolled, capped) on the page header, which
 * recedes as the reader moves into the content. Both only move with the
 * scroll itself; motion.css ignores the header value under reduced motion.
 */
export function useScrollProgress(
  line: HTMLElement | null,
  header: HTMLElement | null,
  key: string,
) {
  useEffect(() => {
    if (!line) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      const progress = room > 8 ? Math.min(1, window.scrollY / room) : 0;
      line.style.setProperty("--scroll-progress", progress.toFixed(4));
      line.classList.toggle("is-scrollable", room > 8);
      header?.style.setProperty(
        "--header-scroll",
        String(Math.min(240, Math.max(0, window.scrollY))),
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resize.disconnect();
    };
  }, [line, header, key]);
}

const EDGE_SELECTOR =
  ".strata-scroll, .provider-filter-rail, .view-tabs, .table-scroll";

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
