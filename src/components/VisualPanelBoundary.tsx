import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { prefersReducedMotion } from "../lib/motion";
import "./visual-panel-boundary.css";

/** What a visual panel says while its code loads. */
export type VisualPanelWait = {
  /** A plain sentence naming the work, e.g. "Opening the score stage". */
  label: string;
  /** Optional context, e.g. how many records the view will show. */
  detail?: string;
  /** Sizing/colour hook for the host panel (e.g. its old loading class). */
  className?: string;
};

type Props = {
  children: ReactNode;
  fallbackLabel: string;
  onFallback: () => void;
  /**
   * When given, the boundary also owns the loading state: an honest
   * indeterminate wait while the panel's code arrives, then a short fade
   * into the loaded panel. Without it, children render as-is
   * (callers may keep their own Suspense).
   */
  loading?: VisualPanelWait;
};

/** How long (ms) a wait lasts before the alternate view is offered too. */
const SLOW_AFTER_MS = 6000;

/**
 * The Taste grammar "wait": an indeterminate sweep with a truthful text
 * status and no invented percentage. The sweep exists only while this
 * fallback is mounted, i.e. while the panel's code is really loading, and
 * stops when it unmounts. A fast load never shows it: it fades in after a
 * short delay. If loading drags on, the alternate view is offered, so the
 * reader is never left watching a loop.
 */
export function VisualPanelLoading({
  label,
  detail,
  className = "",
  fallbackLabel,
  onFallback,
}: VisualPanelWait & { fallbackLabel?: string; onFallback?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className={`visual-panel-loading ${className}`.trim()}
      role="status"
      aria-live="polite"
    >
      <span className="visual-panel-sweep" aria-hidden="true">
        <i />
      </span>
      <strong>{label}…</strong>
      {detail && <span className="visual-panel-detail">{detail}</span>}
      {slow && fallbackLabel && onFallback && (
        <span className="visual-panel-slow">
          Still loading.{" "}
          <button type="button" onClick={onFallback}>
            {fallbackLabel}
          </button>
        </span>
      )}
    </div>
  );
}

/**
 * The loaded panel fades in over the place the wait held (grammar
 * "complete"). The wrapper is display: contents, so the panel keeps its own
 * layout; the fade is added with the Web Animations API so it never replaces
 * an entrance the panel's own CSS may run. Opacity only: the panel lands in
 * its final place and size, and under reduced motion it simply appears.
 */
function Settle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || prefersReducedMotion() || typeof node.animate !== "function")
      return;
    const fades = [...node.children].map((child) =>
      child.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 340, // --motion-continuity
        easing: "cubic-bezier(0.2, 0, 0, 1)", // --ease-standard
      }),
    );
    return () => fades.forEach((fade) => fade.cancel());
  }, []);
  return (
    <div ref={ref} className="visual-panel-settle">
      {children}
    </div>
  );
}

export class VisualPanelBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, loading, fallbackLabel, onFallback } = this.props;
    // The error state is still and actionable: no motion, two ways forward.
    if (this.state.failed)
      return (
        <section className="visual-panel-recovery" role="alert">
          <span className="visual-recovery-mark" aria-hidden="true">
            ↗
          </span>
          <h3>This view couldn’t load.</h3>
          <p>
            Your evidence is still available. Open the alternate view, or reload
            to get the latest site files.
          </p>
          <div>
            <button onClick={onFallback}>{fallbackLabel}</button>
            <button onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
        </section>
      );
    if (!loading) return children;
    return (
      <Suspense
        fallback={
          <VisualPanelLoading
            {...loading}
            fallbackLabel={fallbackLabel}
            onFallback={onFallback}
          />
        }
      >
        {/* Mounted only once the panel's code has arrived, so its fade-in
            is the settle from the wait into the loaded view. */}
        <Settle>{children}</Settle>
      </Suspense>
    );
  }
}
