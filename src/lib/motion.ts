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

/**
 * Reads a motion token (--motion-continuity, --ease-standard, …) from
 * :root, so motion made in script follows the CSS grammar in polish.css:
 * Web Animations cannot read custom properties themselves.
 */
export function motionToken(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

/**
 * A duration token in milliseconds, for timers that end an exit (a sheet
 * closing, a mark retiring, a tray leaving). Under reduced motion the kill
 * rules remove every animation and transition, so their end events never
 * fire; the exit must finish on a timer instead, and that timer is 0.
 */
export function motionMs(token: string, fallback: number): number {
  if (prefersReducedMotion()) return 0;
  return parseFloat(motionToken(token, fallback + "ms"));
}

/** One replay tick for every replay: strata and the timeline step one report per 700ms. */
export const REPLAY_STEP_MS = 700;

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
  | "fade"
  | "dither";

/**
 * Scroll choreography, first match wins: figures lift, headings wipe up,
 * paired columns slide in from their own side, a few covers settle, figures
 * fade, collections cascade and everything else rises. Blocks holding a
 * slider only fade. Frontier lab runs its own section reveals and is left to
 * them. A figure inside a block that is itself registered arrives with that
 * block, never on its own (see useScrollReveal).
 */
export const CHOREOGRAPHY: [selector: string, reveal: Reveal][] = [
  // The cosmic arrival (docs/COSMIC.md): a block that opts in with
  // .cs-dither comes in through the 16 ordered-dither levels
  // (cosmic/motion.css). First, so an opted-in panel never also rises.
  [".cs-dither", "dither"],
  [
    ".ov-kpis > *, .stats-strip > *, .fl-evidence-totals > *, .live-metrics > *, .evidence-metrics > *, .rv-inventory > *, .comparison-summary > *, .jr-points, .jr-note, .jr-callout, .mc-figures > *",
    "lift",
  ],
  [
    ".live-section-heading, .jr-section-head, .model-directory-heading, .strata-header, .comparison-heading, .release-heading, .release-chart-panel > .panel-header, .ov-card-head, .jr-masthead, .jr-prose > h2, .jr-roundup h2, .jr-more > h2, .mc-kicker, .mc-section-head",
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
  [".obs-instrument, .comparison-empty, .mc-coverage, .mc-family", "zoom"],
  // Figures arrive whole, in one fade; their bars grow while it plays.
  [
    ".ev-status-field, .ref-ruler, .rate-ladder, .source-health, .jr-matrix, .release-dateline:not(.jr-featured *)",
    "fade",
  ],
  [
    ".jr-grid > li, .jr-steps > li, .jr-desk-list > li, .jr-releases > li, .ov-journal-grid > li, .ov-shortcuts > *, .model-directory-grid > *, .ontology-domain-grid > *, .facet-grid > *, .sources-grid > *, .release-source-cards > *, .live-price-list > *, .prose-panel > details, .rv-records > *",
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

/*
 * Views App keeps mounted while hidden (<div hidden> around the Agent
 * monitor and Frontier lab) come back as the same elements. The reader saw
 * everything in them on the first visit (arriving, or at once under reduced
 * motion); a revisit shows the view as the reader left it, and nothing in
 * it arrives again. A view is recorded here by its own root element (just
 * inside the hidden wrapper) once the reader has been on it and left, so a
 * view that is actually remounted brings new elements and its blocks still
 * arrive. The value is true while the view is hidden: showing it again is a
 * revisit. A view that unmounts is dropped on the next run.
 */
const keptViews = new Map<Element, boolean>();

/**
 * The root of the hidden view holding `el`, or null while it is shown. The
 * outermost hidden ancestor is App's wrapper; a component's own hidden tab
 * panel inside the view is not the view.
 */
function hiddenViewOf(el: Element, root: Element) {
  let view: Element | null = null;
  for (
    let child = el, a = el.parentElement;
    a && a !== root;
    child = a, a = a.parentElement
  )
    if (a.hasAttribute("hidden")) view = child;
  return view;
}

/** True when `el` belongs to a view the reader has already been on and left. */
function inKeptView(el: Element, root: Element) {
  for (let a: Element | null = el; a && a !== root; a = a.parentElement)
    if (keptViews.has(a)) return true;
  return false;
}

/*
 * One place's choreography, live from useScrollReveal's layout effect until
 * its cleanup. useScrollReveal queries the place once, when it commits; a
 * block that mounts later (a lazy view whose chunk arrives after its loading
 * line, a section drawn when its data lands) is handed to the same session by
 * revealLate, so it arrives exactly as it would have on the commit, is
 * stripped or kept by the same cleanup, and records its view for revisits.
 */
type RevealSession = {
  root: HTMLElement;
  key: string;
  /** Every element a choreography pass on this place has taken. */
  seen: Set<Element>;
  /** Blocks given data-reveal; the cleanup strips them or keeps them arrived. */
  targets: HTMLElement[];
  /** What the reader has on this place, for recording kept views on leaving. */
  onPlace: Element[];
  /** Plays pending blocks as they scroll in; null under reduced motion. */
  observer: IntersectionObserver | null;
  /** The pending blocks the observer is watching. */
  observing: Set<Element>;
  play: ((el: HTMLElement, delay: number) => void) | null;
  /** Reduced motion when the place committed: the session only records. */
  reduced: boolean;
};

const sessions = new Set<RevealSession>();

declare global {
  interface Window {
    /** Dev-only probe of the live choreography sessions (tests). */
    __unibenchReveal?: {
      /** Live sessions: 1 on any settled place. */
      sessions: () => number;
      /** Blocks given data-reveal across live sessions. */
      registered: () => number;
      /** Pending blocks observed across live sessions. */
      observing: () => number;
    };
  }
}

if (import.meta.env.DEV && typeof window !== "undefined")
  window.__unibenchReveal = {
    sessions: () => sessions.size,
    registered: () =>
      [...sessions].reduce((sum, session) => sum + session.targets.length, 0),
    observing: () =>
      [...sessions].reduce((sum, session) => sum + session.observing.size, 0),
  };

/**
 * True when an ancestor of `el` (below the root) is a block of this place
 * whose arrival is over: it played and its figures grew (data-grown, set
 * 1,200 ms after it plays) or focus released it. A block that mounts inside
 * one later is new content of an arrived block and rests (docs/COSMIC.md:
 * content that mounts after its block has revealed appears at rest, never
 * with a second arrival). Inside a block still waiting or still playing, it
 * arrives as it would have with the commit.
 */
function insideArrived(el: Element, session: RevealSession) {
  for (let a = el.parentElement; a && a !== session.root; a = a.parentElement)
    if (session.seen.has(a) && a.dataset.grown !== undefined) return true;
  return false;
}

/** True when an ancestor of `el` (below the root) has been taken already. */
function insideTaken(el: Element, session: RevealSession) {
  for (let a = el.parentElement; a && a !== session.root; a = a.parentElement)
    if (session.seen.has(a)) return true;
  return false;
}

/**
 * Choreographs blocks that mounted inside `within` after the place they are
 * on committed, exactly as useScrollReveal would have on the commit: the
 * same CHOREOGRAPHY rows, nested-fade and slider rules, fold, stagger
 * (90 + min(n,10) × 55 ms from a fresh count) and observer. Blocks already
 * taken, blocks of a view the reader has left, of a view mounting hidden
 * (its own place takes them when it is shown) and of views that run their
 * own reveals are left alone; a block inside one that has already arrived
 * rests. Under reduced motion it only records them.
 *
 * Synchronous, for a layout effect (no frame paints a block before it is
 * marked); idempotent (StrictMode's double effects take nothing twice); a
 * no-op when no live session holds `within`, as in the commit that changes
 * the place, where the old session is already gone and the new one, created
 * after its children's layout effects, takes every block itself.
 */
export function revealLate(within: Element): void {
  const session = [...sessions].find(
    (live) => live.root.isConnected && live.root.contains(within),
  );
  if (!session) return;
  const { root, seen, onPlace } = session;
  // What is new here, first CHOREOGRAPHY row wins, `within` included.
  const fresh: [HTMLElement, Reveal][] = [];
  const taken = new Set<Element>();
  for (const [selector, reveal] of CHOREOGRAPHY) {
    const matches = [...within.querySelectorAll<HTMLElement>(selector)];
    if (within instanceof HTMLElement && within.matches(selector))
      matches.unshift(within);
    for (const el of matches) {
      if (seen.has(el) || taken.has(el)) continue;
      // A view mounting hidden is its own place's to choreograph when
      // shown; nothing here records it.
      if (hiddenViewOf(el, root)) continue;
      if (el.closest(SKIP) || inKeptView(el, root)) continue;
      taken.add(el);
      fresh.push([el, reveal]);
    }
  }
  // Hosts of views with their own reveals are recorded, never marked, so
  // a self-revealing view first shown late is still kept on leaving.
  const hosts = [...within.querySelectorAll(SKIP)];
  if (within.matches(SKIP)) hosts.unshift(within);
  for (const host of hosts)
    if (!hiddenViewOf(host, root) && !onPlace.includes(host))
      onPlace.push(host);
  if (!fresh.length) return;
  // Containment is judged against what this place had before this call.
  const arrived = fresh.map(([el]) => insideArrived(el, session));
  for (const [el] of fresh) {
    seen.add(el);
    onPlace.push(el);
  }
  const { observer, play } = session;
  // The Motion switch may have turned on since the place committed: then
  // nothing is hidden or played, and nothing waits.
  if (session.reduced || !observer || !play || prefersReducedMotion()) return;
  // Reads first: kinds, containment and every box, before any write. A
  // write between two reads forces the browser to lay the page out again.
  const blocks = fresh
    .filter(
      ([el, reveal], index) =>
        !arrived[index] && (reveal !== "fade" || !insideTaken(el, session)),
    )
    .map(([el, reveal]) => ({
      el,
      kind: (el.matches(STILL) || el.querySelector(STILL)
        ? "fade"
        : reveal) as Reveal,
    }));
  blocks.sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1,
  );
  const fold = window.innerHeight * 0.92;
  const boxes = blocks.map(({ el }) => el.getBoundingClientRect());
  let arriving = 0;
  blocks.forEach(({ el, kind }, index) => {
    el.dataset.reveal = kind;
    session.targets.push(el);
    const box = boxes[index];
    if (!box.width && !box.height) return;
    if (box.top > fold) {
      el.classList.add("reveal-pending");
      observer.observe(el);
      session.observing.add(el);
    } else if (el.parentElement !== root) {
      play(el, 90 + Math.min(arriving++, 10) * 55);
    }
  });
}

/**
 * revealLate for a block a component draws late: once `ready` is true (its
 * data has landed and the block is in the DOM), the block at `ref` and every
 * block inside it arrive as if they had mounted with the place. A layout
 * effect, so they are marked before the frame that would first paint them.
 */
export function useRevealLate(
  ref: RefObject<Element | null>,
  ready: boolean,
): void {
  useLayoutEffect(() => {
    if (ready && ref.current) revealLate(ref.current);
  }, [ref, ready]);
}

/**
 * Plays the choreography for a view. Blocks already on screen play their
 * motion once as the page arrives (top-level sections arrive with the view
 * transition instead); the rest wait, hidden, and play it as they scroll in,
 * cascading when several arrive together. Elements are only hidden once JS
 * has marked them pending, so content never disappears if this fails, and
 * reduced motion skips all of it. An arrival plays once: a view kept
 * mounted while hidden returns at rest (see keptViews). Blocks that mount
 * after the place commits are handed to this place's session by
 * revealLate (a lazy view's LazyView, a component's useRevealLate).
 */
export function useScrollReveal(root: HTMLElement | null, key: string) {
  useLayoutEffect(() => {
    if (!root) return;
    // What is on the place the reader is on now: kept views shown again,
    // then the blocks and the hosts of views with their own reveals. A
    // revisit is a kept view shown again after the reader left it.
    const onPlace: Element[] = [];
    const revisited: Element[] = [];
    for (const [view, away] of keptViews)
      if (!view.isConnected) keptViews.delete(view);
      else if (!hiddenViewOf(view, root)) {
        onPlace.push(view);
        if (away) {
          keptViews.set(view, false);
          revisited.push(view);
        }
      }
    const seen = new Set<Element>();
    const found: [HTMLElement, Reveal][] = [];
    for (const [selector, reveal] of CHOREOGRAPHY)
      for (const el of root.querySelectorAll<HTMLElement>(selector)) {
        // A view the reader has left is never choreographed again, whether
        // it is hidden now or shown again: everything in it rests.
        if (seen.has(el) || el.closest(SKIP) || inKeptView(el, root)) continue;
        seen.add(el);
        found.push([el, reveal]);
      }
    for (const el of [
      ...found.map(([el]) => el),
      ...root.querySelectorAll(SKIP),
    ])
      if (!hiddenViewOf(el, root)) onPlace.push(el);
    // Cleanup runs once the next place is committed, so a view App keeps
    // mounted is already hidden then if the reader has just left it. This
    // is kept whatever the motion setting: a view first seen under reduced
    // motion returns at rest as well once motion is back on.
    const leave = () => {
      for (const el of onPlace) {
        const view = el.isConnected ? hiddenViewOf(el, root) : null;
        if (view)
          for (const part of view.parentElement!.children)
            keptViews.set(part, true);
      }
    };
    // The place's session, for blocks that mount after this commit
    // (revealLate). Under reduced motion it only records what is on the
    // place, so a kept view first shown late still rests on its revisit.
    const session: RevealSession = {
      root,
      key,
      seen,
      targets: [],
      onPlace,
      observer: null,
      observing: new Set(),
      play: null,
      reduced:
        prefersReducedMotion() || typeof IntersectionObserver === "undefined",
    };
    sessions.add(session);
    if (session.reduced)
      return () => {
        sessions.delete(session);
        leave();
      };
    // A figure (the "fade" row) inside a block that is registered itself
    // arrives once, with that block: registering both would fade it twice.
    // Its bars grow on the block's own arrival (motion.css keys them on the
    // nearest revealed ancestor).
    const targets = found
      .filter(
        ([el, reveal]) =>
          reveal !== "fade" ||
          !found.some(([other]) => other !== el && other.contains(el)),
      )
      .map(([el, reveal]) => {
        el.dataset.reveal =
          el.matches(STILL) || el.querySelector(STILL) ? "fade" : reveal;
        return el;
      });
    targets.sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    // Late blocks join this list, so the cleanup below treats them alike.
    session.targets = targets;
    const timers = new Set<number>();
    const play = (el: HTMLElement, delay: number) => {
      el.style.setProperty("--reveal-delay", `${delay}ms`);
      el.classList.remove("reveal-pending");
      el.classList.add("reveal-in");
      // Its figures grow once, with this arrival. Once it has played, a
      // figure remounted inside the block (Bars → Matrix → Bars, the aside
      // after the inspector closes) draws at rest: grow rules key on
      // .reveal-in:not([data-grown]).
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        el.dataset.grown = "";
      }, delay + 1200);
      timers.add(timer);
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
          session.observing.delete(entry.target);
          play(entry.target as HTMLElement, Math.min(batch++, 8) * 70);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    pending.forEach((el) => {
      observer.observe(el);
      session.observing.add(el);
    });
    session.observer = observer;
    session.play = play;
    // Focus never lands inside hidden or half-faded content. When it moves
    // into a block still waiting (Tab from above, a skip link, a script), the
    // block shows its final state this frame instead of fading in around
    // the ring, and any arrival still running on the way up ends now.
    //
    // Only entrances end early: CSS animations, never CSS transitions or
    // Web Animations. Entrances are what fade the ring: every block's
    // arrival here, and a component's own (feed rows fading up in order, a
    // newly focused model's identity). The rest is motion the reader
    // started or is watching, and it plays on: a FLIP glide (a compared
    // column gliding into the gap its removed neighbour left, whose header
    // cell would otherwise jump while its body cells glide; a row settling
    // after a click) and a transition (a control's 110ms acknowledgement, a
    // panel's focus-within border). Loops (a progress indicator while a
    // fetch runs) have no end to jump to and keep running.
    const isEntrance = (animation: Animation) =>
      "animationName" in animation &&
      animation.effect?.getComputedTiming().endTime !== Infinity;
    // On the way up, only an entrance that fades ends: one that only moves
    // or recolours (a ring settling outward on a finished command) leaves
    // the ring visible and plays on.
    const fades = (animation: Animation) => {
      const effect = animation.effect as KeyframeEffect | null;
      return (
        typeof effect?.getKeyframes === "function" &&
        effect.getKeyframes().some((frame) => "opacity" in frame)
      );
    };
    const finish = (animations: Animation[]) => {
      for (const animation of animations)
        try {
          animation.finish();
        } catch {
          /* A stopped animation (playback rate 0) has nothing to end. */
        }
    };
    // Showing a hidden subtree again restarts its CSS animations, so on a
    // revisit every entrance the reader already watched in the view would
    // play again from its first frame: a section's own reveal, a step's
    // check settling, an acknowledgement on a row. They end here, before
    // that frame is painted, and the view shows as it was left. Whatever
    // starts after this (a new plan drawing, a row the feed adds) plays as
    // usual, and loops have no end and keep running.
    for (const view of revisited)
      finish(view.getAnimations({ subtree: true }).filter(isEntrance));
    // A press focuses its control on pointerdown. Ending a rise then would
    // move the control before the pointer lifts, and the click would land
    // on whatever slid under it; so focus from a press is released once the
    // press is over, right after its click.
    let pressed = false;
    let deferred: Element | null = null;
    const press = () => {
      pressed = true;
    };
    const lift = () => {
      if (!pressed) return;
      pressed = false;
      const target = deferred;
      deferred = null;
      if (!target) return;
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        if (document.activeElement === target) release(target);
      }, 0);
      timers.add(timer);
    };
    const onFocus = (event: FocusEvent) => {
      const target = event.target as Element | null;
      if (pressed) deferred = target;
      else release(target);
    };
    const release = (target: Element | null) => {
      // An open dialog is a surface with its own entrance: a sheet rising
      // from its edge, a modal fading up 8px. Opening one moves focus into
      // it, so ending every arrival on the way up would end that entrance
      // on its first frame. The release stays inside the dialog instead.
      // Nothing above it can fade the ring anyway: a modal dialog is painted
      // in the top layer, apart from the blocks it sits in.
      const surface = target?.closest("dialog");
      const boundary = surface?.open ? surface : null;
      // 1. Every pending ancestor shows its final state: no reveal-in, no
      //    fade, and its figures never grow later.
      for (
        let el = target?.closest<HTMLElement>(".reveal-pending") ?? null;
        el && (!boundary || boundary.contains(el));
        el = el.parentElement?.closest<HTMLElement>(".reveal-pending") ?? null
      ) {
        observer.unobserve(el);
        session.observing.delete(el);
        el.classList.remove("reveal-pending");
        el.dataset.revealed = "focus";
        el.dataset.grown = "";
        // Its charts were paused on their first frame (.reveal-pending *
        // pauses CSS animations only); they end at rest.
        finish(el.getAnimations({ subtree: true }).filter(isEntrance));
      }
      // 2. Every fading entrance still running on the path to the root (or
      //    up to the open dialog, never including its entrance) ends now,
      //    starting with the focused element's own (a cascade item the
      //    observer played a moment ago), so the ring is never on or inside
      //    a half-transparent block.
      for (
        let a: Element | null = target;
        a && a !== root.parentElement && a !== boundary;
        a = a.parentElement
      )
        finish(
          a
            .getAnimations()
            .filter((animation) => isEntrance(animation) && fades(animation)),
        );
    };
    root.addEventListener("focusin", onFocus);
    root.addEventListener("pointerdown", press, true);
    // Keys end a press whose release was never seen (a drag out of the window).
    window.addEventListener("pointerup", lift, true);
    window.addEventListener("pointercancel", lift, true);
    window.addEventListener("keydown", lift, true);
    return () => {
      sessions.delete(session);
      observer.disconnect();
      session.observing.clear();
      root.removeEventListener("focusin", onFocus);
      root.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", lift, true);
      window.removeEventListener("pointercancel", lift, true);
      window.removeEventListener("keydown", lift, true);
      for (const timer of timers) window.clearTimeout(timer);
      leave();
      for (const el of targets) {
        // In a view the reader has just left, a block that arrived (or that
        // focus showed) keeps that state: .reveal-in and its delay, so a
        // rule or component inside that keys on them still finds its block
        // arrived. Its figures have grown, even if the reader left before
        // the grow timer ran, and its own rise is switched off for good:
        // showing the view again would restart it, and so would motion
        // coming back on (either source) while the reader is there. A block
        // still waiting to scroll in is released below like any other and
        // rests as well.
        if (
          (el.classList.contains("reveal-in") || el.dataset.revealed) &&
          inKeptView(el, root)
        ) {
          el.dataset.grown = "";
          el.style.setProperty("animation-name", "none");
          continue;
        }
        el.classList.remove("reveal-pending", "reveal-in");
        el.style.removeProperty("--reveal-delay");
        delete el.dataset.reveal;
        delete el.dataset.revealed;
        delete el.dataset.grown;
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

const EDGE_SELECTOR =
  ".strata-scroll, .provider-filter-rail, .view-tabs, .table-scroll, .edge-fade-x";

/**
 * Keeps horizontal scrollers' edge fades honest: `is-scrolled-start` once
 * the reader has scrolled past the start, `is-scrolled-end` once there is
 * nothing more to see. An element that does not scroll is at its end and
 * not past its start, so it never fades. Scrollers that appear later (a
 * mode switch, a table page) are picked up when they are inserted, and each
 * is re-measured when its own size changes, not only when the page's does.
 */
export function useScrollEdgeFades(root: HTMLElement | null, key: string) {
  useEffect(() => {
    if (!root) return;
    const update = (el: Element) => {
      el.classList.toggle("is-scrolled-start", el.scrollLeft > 4);
      el.classList.toggle(
        "is-scrolled-end",
        el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
      );
    };
    const watched = new Set<Element>();
    const own = new ResizeObserver((entries) => {
      for (const entry of entries) update(entry.target);
    });
    const watch = (el: Element) => {
      update(el);
      if (watched.has(el)) return;
      watched.add(el);
      own.observe(el);
    };
    const all = () => root.querySelectorAll(EDGE_SELECTOR).forEach(watch);
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.matches(EDGE_SELECTOR))
        update(target);
    };
    all();
    const resize = new ResizeObserver(all);
    resize.observe(root);
    // Only insertions that bring a scroller along cost a query.
    const inserted = new MutationObserver((records) => {
      for (const el of watched)
        if (!el.isConnected) {
          own.unobserve(el);
          watched.delete(el);
        }
      for (const record of records)
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(EDGE_SELECTOR)) watch(node);
          node.querySelectorAll(EDGE_SELECTOR).forEach(watch);
        }
    });
    inserted.observe(root, { childList: true, subtree: true });
    root.addEventListener("scroll", onScroll, true);
    return () => {
      resize.disconnect();
      own.disconnect();
      inserted.disconnect();
      root.removeEventListener("scroll", onScroll, true);
    };
  }, [root, key]);
}

/* Keyed FLIP (lists, grids and table columns that keep identity through a
   change) is one primitive of its own: useFlip in ./flip.ts. */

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
