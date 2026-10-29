import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ComponentType, ReactNode } from "react";
import { EmptyPanel } from "../cosmic/EmptyPanel";
import { kickScroll } from "../cosmic/motion/scrollEngine";
import { revealLate } from "../lib/motion";
import "./lazy-view.css";

/*
 * Views that load on first visit only (docs/COSMIC.md, budgets). Their
 * chunk, data and sheets stay out of the entry bundle; LazyView shows a
 * loading line in the view's place until the chunk is in, then renders the
 * view and hands its blocks to the place's choreography (revealLate).
 *
 * No Suspense: React holds a Suspense boundary's content back for at least
 * 300 ms after its fallback showed (FALLBACK_THROTTLE_MS), which put lazy
 * content 100-240 ms behind the eager page in measurement. A plain state
 * update when the chunk resolves is not a Suspense retry and is not held
 * back, and a chunk already loaded (a preload on hover or focus) renders in
 * the same commit as the place, exactly as an eager view does.
 */

/** A view's chunk: load it ahead of a visit, and read it once it is in. */
export type LazyModule<P> = {
  /**
   * Loads the chunk (once; a call while it loads joins that load). Rejects
   * with the load's error; the next call after a failure tries again.
   */
  preload(): Promise<void>;
  /** True once the chunk is in: a visit then renders without a fallback. */
  loaded(): boolean;
  /** The view's component once loaded, else null. */
  module(): ComponentType<P> | null;
};

declare global {
  interface Window {
    /**
     * Test and harness probe (dev and preview): whether a view's chunk is
     * in, so a spec waits on a preload instead of a fixed delay. An eager
     * view is always loaded; an unknown view id is not.
     */
    __unibenchLazy?: { loaded: (view: string) => boolean };
  }
}

/** The module URL a failed dynamic import names, if the engine says it. */
function failedUrl(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.match(/https?:\/\/[^\s'"]+/)?.[0] ?? null;
}

/**
 * Wraps a view's dynamic import. A default export needs only the import:
 *   lazyView(() => import("./components/lineage/BenchmarkGraphView"))
 * A named export passes `pick`, so a retry can find it again in a module
 * reloaded under a new URL (see below):
 *   lazyView(() => import("./components/live/LiveSources"), (m) => m.LiveSources)
 */
export function lazyView<P>(
  load: () => Promise<{ default: ComponentType<P> }>,
): LazyModule<P>;
export function lazyView<M, P>(
  load: () => Promise<M>,
  pick: (module: M) => ComponentType<P>,
): LazyModule<P>;
export function lazyView<M, P>(
  load: () => Promise<M>,
  pick: (module: M) => ComponentType<P> = (module) =>
    (module as { default: ComponentType<P> }).default,
): LazyModule<P> {
  let component: ComponentType<P> | null = null;
  let loading: Promise<void> | null = null;
  let failures = 0;
  const settle = (module: M) => {
    const found = pick(module);
    if (!found) throw new Error("The view's module has no such export.");
    component = found;
  };
  const attempt = async () => {
    if (!failures) return settle(await load());
    // A retry. Chromium answers a repeated import of a URL whose fetch
    // failed with the cached failure (measured on 153), so when the same
    // import fails again it is reloaded once under a cache-busting query
    // on the URL the error names. Its own imports resolve to the same URLs,
    // so it shares every module already loaded.
    try {
      return settle(await load());
    } catch (error) {
      const url = failedUrl(error);
      if (!url) throw error;
      const busted = new URL(url);
      busted.searchParams.set("lazy-retry", String(failures));
      return settle((await import(/* @vite-ignore */ busted.href)) as M);
    }
  };
  return {
    preload() {
      if (component) return Promise.resolve();
      loading ??= attempt().then(
        () => {
          loading = null;
        },
        (error: unknown) => {
          loading = null;
          failures += 1;
          throw error;
        },
      );
      return loading;
    },
    loaded: () => component !== null,
    module: () => component,
  };
}

/**
 * The loaded view's first commit. Its layout effect runs before paint and
 * after the view's own layout effects (a parent's run after its
 * children's): it marks `view:<id>:mounted` for the performance harness
 * (R-18 counts long tasks after it), and while the view is the one on
 * screen it hands the view's blocks to the place's choreography and tells
 * the scroll engine to find its headings. Either way it tells App the view
 * is ready; App, not this, writes data-view-ready (a child's write would be
 * erased by App's own layout effect in the same commit).
 */
function Ready<V extends string>({
  view,
  active,
  onReady,
  children,
}: {
  view: V;
  active: boolean;
  onReady: (view: V) => void;
  children: ReactNode;
}) {
  // The latest callback, so a new function each App render does not re-run
  // the effect (and the choreography query) on every render.
  const ready = useRef(onReady);
  ready.current = onReady;
  const marked = useRef(false);
  useLayoutEffect(() => {
    if (!marked.current) {
      marked.current = true;
      // One entry per view: a remount (a revisit) replaces the old one.
      const name = `view:${view}:mounted`;
      performance.clearMarks?.(name);
      performance.mark?.(name);
    }
    if (active) {
      // In the commit that changes the place this finds no live session
      // (the old place's cleanup has run, the new one's starts after this),
      // and the new place's own pass takes the blocks.
      const main = document.getElementById("main-content");
      if (main) revealLate(main);
      kickScroll();
    }
    ready.current(view);
  }, [view, active]);
  return children;
}

/**
 * Renders a lazy view in App's main. No wrapper element of its own, so the
 * loaded view's DOM is the eager view's. Until the chunk is in it shows the
 * loading line (no role: the status region below says it once), and the
 * page's footer waits with it (lazy-view.css) so the footer does not jump.
 * If the import fails it shows an alert with "Try again".
 *
 *   view     the view id; `onReady(view)` once the view has committed
 *   label    the view's rail label ("Loading <label>", the error words)
 *   active   true while the view is the one on screen (a kept view mounts
 *            hidden and is choreographed by its own place when shown)
 *   loader   the view's lazyView(...)
 *   props    the view component's props
 */
export function LazyView<V extends string, P extends object>({
  view,
  label,
  active,
  loader,
  props,
  onReady,
}: {
  view: V;
  label: string;
  active: boolean;
  loader: LazyModule<P>;
  props: P;
  onReady: (view: V) => void;
}) {
  const [Component, setComponent] = useState<ComponentType<P> | null>(() =>
    loader.module(),
  );
  const [failed, setFailed] = useState(false);
  // The status region is empty when it mounts and gets its words after,
  // so they are announced.
  const [announce, setAnnounce] = useState(false);
  const refocus = useRef(false);
  useEffect(() => {
    if (Component || failed) return;
    let live = true;
    setAnnounce(true);
    loader.preload().then(
      () => {
        if (live) setComponent(() => loader.module());
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [Component, failed, loader]);
  // "Try again" leaves with its panel; focus goes to the page title (the
  // place's own focus target), which stays while the view loads and renders.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.isConnected) return;
    document
      .getElementById("main-content")
      ?.querySelector<HTMLElement>("h1[tabindex]")
      ?.focus({ preventScroll: true });
  });
  if (Component)
    return (
      <Ready view={view} active={active} onReady={onReady}>
        {createElement(Component, props)}
      </Ready>
    );
  // Removed (not only emptied) once the view is in, so the loaded view's
  // DOM matches the eager one; neither an emptied nor a removed region is
  // announced.
  const status = (
    <span className="cs-sr" role="status">
      {announce && !failed ? `Loading ${label}` : ""}
    </span>
  );
  if (failed)
    return (
      <>
        <EmptyPanel
          role="alert"
          frame={`${label} :: NOT LOADED`}
          reason={`${label} could not be loaded.`}
          action={{
            label: "Try again",
            onClick: () => {
              refocus.current = true;
              setFailed(false);
            },
          }}
        />
        {status}
      </>
    );
  return (
    <>
      <p className="cs-loading">
        <span className="cs-spinner" aria-hidden="true" /> Loading {label}
      </p>
      {status}
    </>
  );
}
