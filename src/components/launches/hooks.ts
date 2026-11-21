import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

/** Runs `work` when the main thread is idle, at the latest after `timeout` ms. */
export function whenIdle(work: () => void, timeout: number): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(work, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(work, 16);
  return () => window.clearTimeout(id);
}

/**
 * The view arrives in slices (SPEC §2.4 C-12): the first commit holds the
 * headings, words and controls; each later step (the timeline, the charts,
 * the gaps) renders in its own task under startTransition, so no step holds
 * the main thread for long. A step waits for an idle period, at the latest
 * a frame, so a busy page that is never idle still completes soon. Returns how
 * many steps have run; `steps` is how many there are; nothing runs while
 * `active` is false.
 */
export function useStages(steps: number, active = true): number {
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (!active || done >= steps) return;
    return whenIdle(() => startTransition(() => setDone((n) => n + 1)), 16);
  }, [active, done, steps]);
  return done;
}

/**
 * False for the first `ms` after the caller mounts, then true for good. The
 * view's deferred slices wait for it, so the frames right after the view
 * appears stay free: its chapters' arrivals play smoothly, and a first
 * click or key lands at once instead of behind a slice.
 */
export function useQuietAfterMount(ms: number): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setQuiet(true), ms);
    return () => window.clearTimeout(id);
  }, [ms]);
  return quiet;
}

/**
 * False until `ready` has been true through one idle period, then true for
 * good: work that measures the page (the table's FLIP) starts once the
 * arrival is over and its last frame has been laid out, so it never forces
 * a layout of a half-built page.
 */
export function useIdleAfter(ready: boolean, timeout = 500): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!ready || idle) return;
    return whenIdle(() => setIdle(true), timeout);
  }, [ready, idle, timeout]);
  return idle;
}

/**
 * False in the commit that mounts the caller and until a frame has been
 * painted with it, then true: a live region filled only then is announced
 * (C-12.6). The second frame is the one after the paint that showed it
 * empty; a fill in the mounting task would reach the accessibility tree
 * together with the region and go unheard.
 */
export function useAfterPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  return painted;
}

/**
 * A frame's content width. The first width is read in a layout effect, so
 * what is sized from it (the timeline's reserved height) is right in the
 * first paint; a ResizeObserver follows it after that (never read during
 * render).
 */
export function useWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.floor(el.getBoundingClientRect().width));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry.contentRect.width);
      setWidth((old) => (old === next ? old : next));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * A frame that scrolls sideways is a Tab stop, so a keyboard can scroll it
 * (role=region, named); one that fits is not, so it adds no stop.
 */
export function useScrollFocus(
  ref: RefObject<HTMLElement | null>,
  label = "Scrolls sideways",
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const name = el.getAttribute("aria-label") ?? label;
    el.removeAttribute("aria-label");
    const update = () => {
      if (el.scrollWidth > el.clientWidth + 1) {
        el.tabIndex = 0;
        el.setAttribute("role", "region");
        el.setAttribute("aria-label", name);
      } else {
        el.removeAttribute("tabindex");
        el.removeAttribute("role");
        el.removeAttribute("aria-label");
      }
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [ref, label]);
}

/** Whether a media query matches, kept current. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
