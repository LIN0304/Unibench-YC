import {
  Component,
  Suspense,
  createElement,
  lazy,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { viewLoader, type ViewLoader } from "../lib/viewLoader";
import { VisualPanelLoading } from "./VisualPanelBoundary";
import "./visual-panel-boundary.css";

/**
 * A workspace view whose code loads on first use instead of with the
 * entry bundle (docs/COSMIC.md, budgets).
 *
 * Once its chunk has arrived the view renders synchronously, exactly as a
 * static import would: navigation applies inside flushSync and a View
 * Transition (lib/motion.ts), so a view that is already loaded keeps its
 * entrance and shared page title. Before then it waits in Suspense with the
 * honest, delayed wait the visual panels use, and a failed load offers a
 * retry instead of a blank page.
 */
export type LazyViewComponent<P> = ComponentType<P> & {
  loader: ViewLoader<ComponentType<P>>;
};

export function lazyView<P extends object>(
  label: string,
  request: () => Promise<ComponentType<P>>,
): LazyViewComponent<P> {
  const loader = viewLoader(request);
  function View(props: P) {
    // Decided once per mount: switching from the lazy element to the
    // loaded component on a later render would remount the view and lose
    // its state.
    const [Loaded] = useState(() => loader.current());
    const [attempt, setAttempt] = useState(0);
    const Waiting = useMemo(
      () => lazy(() => loader.load().then((loaded) => ({ default: loaded }))),
      // A new lazy wrapper per attempt: React keeps a rejected one rejected.
      [attempt],
    );
    if (Loaded) return createElement(Loaded, props);
    return (
      <LoadFailure key={attempt} onRetry={() => setAttempt((n) => n + 1)}>
        <Suspense fallback={<VisualPanelLoading label={`Opening ${label}`} />}>
          {createElement(Waiting, props)}
        </Suspense>
      </LoadFailure>
    );
  }
  View.displayName = `LazyView(${label})`;
  return Object.assign(View, { loader });
}

class LoadFailure extends Component<
  { children: ReactNode; onRetry: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    // Still and actionable, like the visual panels' recovery.
    return (
      <section className="visual-panel-recovery" role="alert">
        <span className="visual-recovery-mark" aria-hidden="true">
          ↗
        </span>
        <h3>This view couldn’t load.</h3>
        <p>
          Check your connection and try again, or reload to get the latest
          site files.
        </p>
        <div>
          <button type="button" onClick={this.props.onRetry}>
            Try again
          </button>
          <button type="button" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </section>
    );
  }
}
