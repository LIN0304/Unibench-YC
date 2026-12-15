import { viewModules } from "./routes";
import type { View, ViewModule } from "./routes";

/**
 * Workspace code, loaded on demand. The dashboard bundle holds the shell, the
 * catalog (explore) and the data they share; every other workspace arrives as
 * its own chunk. A view's code is loaded before the view switches (App's
 * navigate and dashboard.tsx wait for it), so each view still renders whole
 * in one commit. Styles are not split: dashboard.tsx loads every dashboard
 * stylesheet up front, in cascade order.
 */
const loaders = {
  "components/overview/Overview.tsx": () =>
    import("../components/overview/Overview"),
  "components/home/PulseGuide.tsx": () =>
    import("../components/home/PulseGuide"),
  "components/reviews/ReviewWorkspace.tsx": () =>
    import("../components/reviews/ReviewWorkspace"),
  "components/frontier/FrontierLab.tsx": () =>
    import("../components/frontier/FrontierLab"),
  "components/live/LiveSources.tsx": () =>
    import("../components/live/LiveSources"),
  "components/observatory/KineticObservatory.tsx": () =>
    import("../components/observatory/KineticObservatory"),
  "components/observatory/EvidenceStrata.tsx": () =>
    import("../components/observatory/EvidenceStrata"),
  "components/models/ModelWorkspace.tsx": () =>
    import("../components/models/ModelWorkspace"),
  "components/monitor/AgentMonitor.tsx": () =>
    import("../components/monitor/AgentMonitor"),
  "components/ReferenceViews.tsx": () => import("../components/ReferenceViews"),
  "components/ComparisonView.tsx": () => import("../components/ComparisonView"),
  "components/journal/Journal.tsx": () =>
    import("../components/journal/Journal"),
} satisfies Record<ViewModule, () => Promise<unknown>>;

type Loaders = typeof loaders;
type WorkspaceModules = {
  [K in ViewModule]?: Awaited<ReturnType<Loaders[K]>>;
};

const loaded: WorkspaceModules = {};
const pending = new Map<ViewModule, Promise<void>>();

function load(path: ViewModule): Promise<void> {
  let request = pending.get(path);
  if (!request) {
    request = loaders[path]().then(
      (module) => {
        (loaded as Record<ViewModule, unknown>)[path] = module;
      },
      (error: unknown) => {
        // Forget the failure, so the next navigation asks again.
        pending.delete(path);
        throw error;
      },
    );
    pending.set(path, request);
  }
  return request;
}

/** The workspace modules loaded so far, by path under src/. */
export const workspaces: Readonly<WorkspaceModules> = loaded;

/**
 * Loads the code `view` renders. Returns undefined when it is already here,
 * so the caller can switch views in the same task.
 */
export function loadWorkspace(view: View): Promise<void> | undefined {
  const paths: readonly ViewModule[] = viewModules[view];
  const missing = paths.filter((path) => !loaded[path]);
  if (!missing.length) return undefined;
  return Promise.all(missing.map(load)).then(() => undefined);
}

/**
 * Loads every remaining workspace once the page has finished loading and the
 * browser is idle, so the first view never shares the network or the main
 * thread with them, and later navigation never waits on the network. Skipped
 * when the reader asked to save data. Returns a function that stops it.
 */
export function prefetchWorkspaces(): () => void {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  if (connection?.saveData) return () => {};
  // A failure is forgotten (see load), so navigation asks again.
  const run = () => {
    for (const path of Object.keys(loaders) as ViewModule[])
      if (!loaded[path]) load(path).catch(() => undefined);
  };
  let handle = 0;
  const idle = () => {
    handle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(run, { timeout: 4000 })
        : window.setTimeout(run, 300);
  };
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
  return () => {
    window.removeEventListener("load", idle);
    if (typeof window.cancelIdleCallback === "function")
      window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
  };
}
