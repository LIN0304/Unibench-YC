import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

/* ---- Motion preference ------------------------------------------------ */
/*
 * Two sources ask for reduced motion: the operating system's
 * `prefers-reduced-motion` and the dashboard's own Motion switch, which is
 * stored in this browser and mirrored on <html data-motion="reduced"> (set
 * before first paint by index.html). Either one is enough. The switch can
 * only reduce motion; it never overrides a system request for less.
 *
 * The switch is also mirrored as the class `motion-reduced` on <html>, for
 * the catch-all rules that must reach every element (readability.css,
 * motion.css). Browsers invalidate style by attribute name alone, whatever
 * element a rule anchors on, and components publish their own state as
 * data-motion too (the strata replay, the observatory canvas): keyed on
 * [data-motion], each play or pause of the strata replay restyled all of
 * its ~13,000 voxel nodes. Only the root ever carries the class.
 */
const MOTION_KEY = "unibench-motion";
const MOTION_EVENT = "unibench:motion";
const MOTION_CLASS = "motion-reduced";
const SYSTEM_QUERY = "(prefers-reduced-motion: reduce)";

export type MotionSetting = "system" | "reduced";

const systemQuery = () =>
  typeof window === "undefined"
    ? null
    : (window.matchMedia?.(SYSTEM_QUERY) ?? null);

/** True when the operating system asks for reduced motion. */
export const systemReducesMotion = () => Boolean(systemQuery()?.matches);

/** The dashboard's own Motion switch: "reduced", or follow the system. */
export function readMotionSetting(): MotionSetting {
  if (typeof document === "undefined") return "system";
  return document.documentElement.dataset.motion === "reduced"
    ? "reduced"
    : "system";
}

function applyMotionSetting(setting: MotionSetting) {
  const root = document.documentElement;
  if (setting === "reduced") root.dataset.motion = "reduced";
  else delete root.dataset.motion;
  root.classList.toggle(MOTION_CLASS, setting === "reduced");
}

// index.html sets only the attribute before first paint; the class follows
// here, before anything renders.
if (typeof document !== "undefined")
  document.documentElement.classList.toggle(
    MOTION_CLASS,
    readMotionSetting() === "reduced",
  );

export function setMotionSetting(setting: MotionSetting) {
  applyMotionSetting(setting);
  try {
    localStorage.setItem(MOTION_KEY, setting);
  } catch {
    /* The setting still applies for this page. */
  }
  window.dispatchEvent(new Event(MOTION_EVENT));
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  (systemReducesMotion() || readMotionSetting() === "reduced");

/** Calls `listener` whenever either source of the preference changes. */
function subscribeMotion(listener: () => void) {
  const media = systemQuery();
  media?.addEventListener("change", listener);
  window.addEventListener(MOTION_EVENT, listener);
  // Another tab changing the switch.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== MOTION_KEY) return;
    const next = event.newValue === "reduced" ? "reduced" : "system";
    if (next === readMotionSetting()) return;
    applyMotionSetting(next);
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    media?.removeEventListener("change", listener);
    window.removeEventListener(MOTION_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * A stand-in for `matchMedia("(prefers-reduced-motion: reduce)")` that also
 * follows the dashboard's Motion switch. It has the parts components use:
 * `matches` and change listeners.
 */
export function reducedMotionQuery() {
  const listeners = new Map<() => void, () => void>();
  return {
    get matches() {
      return prefersReducedMotion();
    },
    addEventListener(_type: "change", listener: () => void) {
      if (!listeners.has(listener))
        listeners.set(listener, subscribeMotion(listener));
    },
    removeEventListener(_type: "change", listener: () => void) {
      listeners.get(listener)?.();
      listeners.delete(listener);
    },
  };
}

/** Live reduced-motion state from either source, for rendering. */
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    prefersReducedMotion,
    () => false,
  );
}

/** The Motion switch and whether the system already reduces motion. */
export function useMotionSetting() {
  const setting = useSyncExternalStore(
    subscribeMotion,
    readMotionSetting,
    () => "system" as MotionSetting,
  );
  const system = useSyncExternalStore(
    subscribeMotion,
    systemReducesMotion,
    () => false,
  );
  return { setting, system, reduced: system || setting === "reduced" };
}

/* ---- View transitions ------------------------------------------------- */
type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => {
    finished: Promise<void>;
  };
};

/**
 * Which way a page change travels. "forward" moves deeper or further down
 * the navigation (the new page rises from below), "back" returns (it
 * settles from above), "none" crossfades unrelated content in place.
 */
export type TransitionDirection = "forward" | "back" | "none";

let transitionGeneration = 0;

/**
 * Runs a synchronous React state update inside a View Transition when
 * supported. The direction is exposed as <html data-vt="…"> for the
 * duration of the transition only, so polish.css can move the old and new
 * pages the way the reader is travelling. The state update itself never
 * waits for the animation: without the API, under reduced motion or in a
 * hidden tab it simply applies.
 */
export function withViewTransition(
  update: () => void,
  direction: TransitionDirection = "none",
  options?: { shared?: HTMLElement | null },
) {
  const doc = document as TransitionDocument;
  if (!doc.startViewTransition || prefersReducedMotion() || doc.hidden) {
    update();
    return;
  }
  const root = document.documentElement;
  const generation = ++transitionGeneration;
  root.dataset.vt = direction;
  // A shared element (a clicked model name) is the same entity as the page
  // title it opens, so it takes over the title's transition name for this
  // transition and flies into place; the old title steps aside meanwhile.
  const shared = options?.shared ?? null;
  const renamed: [HTMLElement, string][] = [];
  if (shared?.isConnected) {
    for (const title of document.querySelectorAll<HTMLElement>(".page-title")) {
      renamed.push([title, title.style.viewTransitionName]);
      title.style.viewTransitionName = "none";
    }
    renamed.push([shared, shared.style.viewTransitionName]);
    shared.style.viewTransitionName = "page-title";
  }
  const transition = doc.startViewTransition(() => {
    // The new page's title must carry the name again before it is captured.
    for (const [element, name] of renamed)
      if (element !== shared) element.style.viewTransitionName = name;
    if (shared) shared.style.viewTransitionName = "";
    flushSync(update);
  });
  // A newer transition owns the attribute; only the latest one clears it.
  transition.finished
    .catch(() => undefined)
    .then(() => {
      for (const [element, name] of renamed)
        element.style.viewTransitionName = name;
      if (generation === transitionGeneration) delete root.dataset.vt;
    });
}

/* ---- Count-up ---------------------------------------------------------- */
const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);

/**
 * Counts from zero to `value` the first time the element is visible. When
 * `value` later changes, the figure travels from what is currently shown to
 * the new value (latest target wins) instead of jumping or restarting from
 * zero. The count is presentation only: callers must expose the exact value
 * to assistive technology (see CountValue).
 */
export function useCountUp(value: number, duration = 900, from = 0) {
  const ref = useRef<HTMLElement | null>(null);
  // A count may start above zero, so a display numeral never shows a lone
  // "0" or a single digit on its way up.
  const origin = Math.min(from, value);
  const [shown, setShown] = useState(() =>
    prefersReducedMotion() ? value : origin,
  );
  const started = useRef(false);
  const displayed = useRef(shown);
  displayed.current = shown;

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
    let frame = 0;
    const animate = (from: number, length: number) => {
      const start = performance.now();
      const tick = (now: number) => {
        // rAF timestamps can precede the performance.now() taken when scheduling.
        const t = Math.min(1, Math.max(0, (now - start) / length));
        setShown(Math.round(from + (value - from) * easeOutQuart(t)));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    if (started.current) {
      // Retarget from the figure on screen; hidden tabs never paint.
      if (document.hidden || displayed.current === value) setShown(value);
      else animate(displayed.current, Math.min(duration, 520));
      return () => cancelAnimationFrame(frame);
    }
    const run = () => {
      started.current = true;
      animate(origin, duration);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      run();
    });
    observer.observe(node);
    // Hidden documents never paint; show the final value rather than zero.
    // When the figure is already on screen (the observer is only late, as on
    // a busy machine) that is its first run, so a late intersection cannot
    // restart the count after the reader saw the final value.
    const fallback = window.setTimeout(() => {
      if (started.current) return;
      const box = node.getBoundingClientRect();
      const onScreen =
        box.bottom > 0 &&
        box.top < window.innerHeight &&
        box.right > 0 &&
        box.left < window.innerWidth;
      if (document.hidden || onScreen) {
        started.current = true;
        observer.disconnect();
      }
      setShown(value);
    }, 1600);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, [value, duration, origin]);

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
    ".ov-kpis > *, .stats-strip > *, .fl-evidence-totals > *, .live-metrics > *, .evidence-metrics > *, .rv-inventory > *, .comparison-summary > *, .jr-points, .jr-note, .jr-callout, .mc-figures > *",
    "lift",
  ],
  [
    ".live-section-heading, .jr-section-head, .model-directory-heading, .strata-header, .comparison-heading, .release-chart-panel > .panel-header, .ov-card-head, .jr-masthead, .jr-prose > h2, .jr-roundup h2, .jr-more > h2, .mc-kicker, .mc-section-head",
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
    ".jr-featured-art, .jr-banner, .jr-table, .obs-instrument, .protocol-flow, .ontology-diagram, .comparison-empty, .live-connection, .mc-coverage, .mc-family",
    "zoom",
  ],
  [
    ".jr-grid > li, .jr-steps > li, .jr-desk-list > li, .jr-releases > li, .ov-journal-grid > li, .ov-shortcuts > *, .model-directory-grid > *, .ontology-domain-grid > *, .facet-grid > *, .sources-grid > *, .release-selector > *, .release-bars > *, .release-source-cards > *, .live-price-list > *, .prose-panel > details, .rv-records > *",
    "cascade",
  ],
  [
    ".panel, .evidence-strata, .timeline-v2, .live-intro, .live-control-room, .rv-intro, .rv-legend, .rv-featured, .mission-command, .mission-flight, .data-notice, .view-intro, .jr-front, .jr-path, .jr-essays, .jr-desk, .jr-featured, .jr-toolbar, .jr-article-head, .jr-prose > :is(ul, ol), .jr-series, .jr-related, .jr-pager, .mc-band, .mc-rate, .mc-scope, .mc-sources, .mc-dateline",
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
    // Read every box before changing any class. Reading after a write
    // forces the browser to lay the page out again, and on a Model Card's
    // ~50 targets that alternation cost a full layout per block.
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
      // The receding header is motion; under reduced motion it stays put.
      header?.style.setProperty(
        "--header-scroll",
        prefersReducedMotion()
          ? "0"
          : String(Math.min(240, Math.max(0, window.scrollY))),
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

/**
 * One indicator that slides to the selected item, instead of each item
 * drawing its own (Taste motion grammar: "select — move one indicator").
 * The container gets `--indicator-x/-y/-w/-h` (px, in its own scrolled
 * coordinates) and `data-indicator`: "placed" for the first, unanimated
 * placement, "ready" once later moves may glide, "none" when nothing is
 * selected or the selection is not laid out. motion.css draws it for
 * `.has-sliding-indicator`; until JS runs, items keep their own selected
 * style, so nothing depends on this for meaning.
 */
export function useSlidingIndicator(
  container: RefObject<HTMLElement | null>,
  selector: string,
  key: unknown,
) {
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const active = root.querySelector<HTMLElement>(selector);
      const box = active?.getBoundingClientRect();
      if (!active || !box || (!box.width && !box.height)) {
        root.dataset.indicator = "none";
        return;
      }
      const frameBox = root.getBoundingClientRect();
      // Client rects include ancestor transforms, such as a zoom or lift
      // reveal still playing; divide them out so the indicator is sized in
      // the container's own untransformed pixels.
      const sx = root.offsetWidth ? frameBox.width / root.offsetWidth : 1;
      const sy = root.offsetHeight ? frameBox.height / root.offsetHeight : 1;
      const scaleX = sx > 0 ? sx : 1;
      const scaleY = sy > 0 ? sy : 1;
      const x =
        (box.left - frameBox.left) / scaleX - root.clientLeft + root.scrollLeft;
      const y =
        (box.top - frameBox.top) / scaleY - root.clientTop + root.scrollTop;
      root.style.setProperty("--indicator-x", `${x.toFixed(1)}px`);
      root.style.setProperty("--indicator-y", `${y.toFixed(1)}px`);
      root.style.setProperty(
        "--indicator-w",
        `${(box.width / scaleX).toFixed(1)}px`,
      );
      root.style.setProperty(
        "--indicator-h",
        `${(box.height / scaleY).toFixed(1)}px`,
      );
      if (root.dataset.indicator === "ready") return;
      // First placement lands without travel; later ones glide.
      root.dataset.indicator = "placed";
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (root.dataset.indicator === "placed")
            root.dataset.indicator = "ready";
        });
      });
    };
    place();
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    for (const child of root.children) resize.observe(child);
    void document.fonts?.ready.then(schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [container, selector, key]);
}
