import type { ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Moon, Sun } from "lucide-react";
import "./home.css";

export function BlogHome({
  children,
  theme,
  onToggleTheme,
}: {
  children: ReactNode;
  theme?: "dark" | "light";
  onToggleTheme?: () => void;
}) {
  return (
    <div className="blog-home" data-testid="blog-home" data-theme={theme}>
      <a className="bh-skip" href="#main-content">
        Skip to the story
      </a>
      <header className="bh-header">
        <a className="bh-brand" href="/" aria-label="UniBench home">
          <span className="bh-brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <strong>UniBench</strong>
          <span className="bh-brand-edition">FIELD NOTES</span>
        </a>
        <nav className="bh-nav" aria-label="Site navigation">
          <a href="#frontier-releases">Releases</a>
          <a href="#frontier-protocol">The evidence</a>
          <a href="#frontier-archive">Archive</a>
        </nav>
        <div className="bh-header-actions">
          {onToggleTheme && (
            <button
              className="bh-theme"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          )}
          <a className="bh-dashboard-link" href="/dashboard?view=dashboard">
            Open dashboard <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </header>

      <main id="main-content" className="bh-main" tabIndex={-1}>
        <article aria-labelledby="frontier-title">{children}</article>
      </main>

      <footer className="bh-footer">
        <div className="bh-footer-invitation">
          <span className="bh-label">FROM THE STORY TO THE WORKSPACE</span>
          <h2>Follow the evidence.</h2>
          <p>
            Explore the benchmark catalog, compare exact model configurations,
            and fetch updates from their registered sources.
          </p>
          <a className="bh-dashboard-link" href="/dashboard?view=dashboard">
            Enter the dashboard <ArrowRight size={17} aria-hidden="true" />
          </a>
        </div>
        <div className="bh-footer-links">
          <span className="bh-label">THE PRODUCT</span>
          <a href="/dashboard?view=explore">
            Benchmark catalog <ArrowUpRight size={15} aria-hidden="true" />
          </a>
          <a href="/dashboard?view=models">
            Model evidence <ArrowUpRight size={15} aria-hidden="true" />
          </a>
          <a href="/dashboard?view=live">
            Fetch &amp; API pricing{" "}
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="bh-colophon">
          <a href="/">UniBench / Field notes</a>
          <span>Not a score. A system.</span>
          <a href="#main-content">Back to the beginning ↑</a>
        </div>
      </footer>
    </div>
  );
}
