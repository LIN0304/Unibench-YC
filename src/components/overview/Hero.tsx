import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Search } from "lucide-react";
import { CosmicBackdrop } from "../../cosmic/CosmicBackdrop";
import { benchmarks } from "../../lib/catalog";
import { scoreObservations, scoreSources } from "../../lib/modelScores";
import {
  scoreDatasetFiles,
  shortDate,
  snapshotThrough,
} from "../../lib/overview";

/** The ledger index's two counts, or why they are not shown (yet). */
type LedgerLine =
  | { state: "loading" }
  | { state: "ready"; confirmed: number; unverified: number }
  | { state: "failed" };

const en = (n: number) => n.toLocaleString("en");

/**
 * The dev-only fixture pages that mount on the Overview (U2's backdrop
 * harness, `?csHarness=…`, and U1's kit, `?csKit=1`; U19 removes both)
 * test their own backdrop and section rail there: one canvas and one rail
 * per page, so the Overview leaves both to them.
 */
const devParams =
  import.meta.env.DEV && typeof location !== "undefined"
    ? new URLSearchParams(location.search)
    : null;
export const fixturePage = Boolean(
  devParams && (devParams.has("csHarness") || devParams.get("csKit") === "1"),
);

/**
 * The top of the Overview: what is in here, in four plain lines, the way
 * into Search everything, and the forge (or its 2D field) behind them.
 * Every number is a real count: the catalog's records, the score
 * observations and reports, the release ledger index's confirmed and
 * unverified releases, and the newest retrieval day. The release index
 * loads here alone, by dynamic import; the full ledger is never requested
 * on the Overview.
 */
export function Hero() {
  const [ledger, setLedger] = useState<LedgerLine>({ state: "loading" });
  useEffect(() => {
    let live = true;
    import("../../lib/releases")
      .then((m) => m.loadLedgerIndex())
      .then((index) => {
        if (live)
          setLedger({
            state: "ready",
            confirmed: index.counts.confirmed,
            unverified: index.counts.unverified,
          });
      })
      .catch(() => live && setLedger({ state: "failed" }));
    return () => {
      live = false;
    };
  }, []);

  const lines: string[] = [
    `${en(benchmarks.length)} AI tests on record`,
    `${en(scoreObservations.length)} scores from ${en(scoreSources.length)} reports`,
    ledger.state === "ready"
      ? `${en(ledger.confirmed)} model releases confirmed, ${en(ledger.unverified)} not yet`
      : ledger.state === "failed"
        ? "Model releases could not be read"
        : "Counting model releases",
    `Newest data: ${shortDate(snapshotThrough, true)}`,
  ];

  return (
    <section
      className="ov-hero"
      id="ov-hero"
      aria-label="At a glance"
      data-testid="ov-hero"
    >
      {!fixturePage && (
        <CosmicBackdrop
          variant="forge"
          atom={{ rings: scoreDatasetFiles, electrons: scoreSources.length }}
          className="ov-hero-backdrop"
        />
      )}
      <div className="ov-hero-copy" data-fx-exclude="">
        <ol className="ov-facts" aria-label="What is in here">
          {lines.map((line, i) => (
            <li
              key={i}
              className="ov-fact"
              data-ambient=""
              data-line={i === 2 ? ledger.state : undefined}
              style={
                {
                  "--i": i,
                  "--glyphs": line.length,
                } as CSSProperties
              }
            >
              {line}
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="ov-prompt"
          onClick={() =>
            window.dispatchEvent(new CustomEvent("unibench:open-palette"))
          }
        >
          <Search size={18} aria-hidden="true" />
          Search everything
          <kbd aria-hidden="true">⌘ K</kbd>
        </button>
        <p className="ov-hint">
          {`In the atom, each ring is a file of scores (${scoreDatasetFiles}) and each dot is a report (${scoreSources.length}).`}
        </p>
      </div>
    </section>
  );
}
