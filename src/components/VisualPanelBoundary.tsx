import { Component, type ReactNode } from "react";
// Styles: visual-panel-boundary.css, which dashboard.tsx loads in cascade
// order.

type Props = { children: ReactNode; fallbackLabel: string; onFallback: () => void };

export class VisualPanelBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="visual-panel-recovery" role="alert">
        <span className="visual-recovery-mark" aria-hidden="true">↗</span>
        <h3>This view couldn’t load.</h3>
        <p>Your evidence is still available. Open the alternate view, or reload to get the latest site files.</p>
        <div>
          <button onClick={this.props.onFallback}>{this.props.fallbackLabel}</button>
          <button onClick={() => window.location.reload()}>Reload page</button>
        </div>
      </section>
    );
  }
}
