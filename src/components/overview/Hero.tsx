import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { CosmicBackdrop } from "../../cosmic/CosmicBackdrop";
import { FrameLine } from "../../cosmic";
import { benchmarks } from "../../lib/catalog";
import { scoreObservations, scoreSources } from "../../lib/modelScores";
import {
  frameDay,
  scoreDatasetFiles,
  snapshotThrough,
} from "../../lib/overview";

/**
 * The banner over the operator terminal: "UNIBENCH" set in ramp glyphs only
 * (`_ | / \` and spaces, never letters or digits), so it is glyph art
 * (SPEC §2.2): aria-hidden, and the product name is said in words by the
 * rail's brand and the page title.
 */
const FIGLET = [
  " _   _   _   _   ___   ____    _____   _   _    ____   _   _",
  "| | | | | \\ | | |_ _| | __ \\  | ____| | \\ | |  / ___| | | | |",
  "| | | | |  \\| |  | |  |  __ / |  _|   |  \\| | | |     | |_| |",
  "| |_| | | |\\  |  | |  |  __ \\ | |___  | |\\  | | |___  |  _  |",
  " \\___/  |_| \\_| |___| |_____/ |_____| |_| \\_|  \\____| |_| |_|",
].join("\n");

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
 * The Overview's story hero band (SPEC B1): the operator terminal under its
 * banner, the prompt that opens Search everything, and the forge (or its 2D
 * field) behind them. Every line the terminal types is a real count read
 * from the files it names (T-1): the catalog's records, the score
 * observations and reports, the release ledger index's confirmed and
 * unverified releases, and the snapshot's newest retrieval day. The
 * release index loads here alone, by dynamic import; the full ledger is
 * never requested on the Overview.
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
    `mount data/raw/atlas.json :: ${en(benchmarks.length)} records`,
    `load data/scores :: ${en(scoreObservations.length)} observations / ${en(scoreSources.length)} reports`,
    ledger.state === "ready"
      ? `ledger :: ${en(ledger.confirmed)} confirmed releases · ${en(ledger.unverified)} unverified`
      : ledger.state === "failed"
        ? "ledger :: release index not readable"
        : "ledger :: reading data/releases/ledger-index.json",
    `snapshot :: ${frameDay(snapshotThrough)}`,
  ];

  return (
    <section
      className="ov-hero"
      id="ov-hero"
      aria-label="Operator terminal"
      data-testid="ov-hero"
    >
      {!fixturePage && (
        <CosmicBackdrop
          variant="forge"
          atom={{ rings: scoreDatasetFiles, electrons: scoreSources.length }}
          className="ov-hero-backdrop"
        />
      )}
      <div className="ov-hero-copy">
        <pre
          className="ov-figlet"
          data-glyph-art=""
          aria-hidden="true"
          data-fx-exclude=""
        >
          {FIGLET}
        </pre>
        <div className="ov-terminal" data-fx-exclude="">
          <FrameLine
            className="ov-terminal-frame"
            label="UNIBENCH :: OPERATOR TERMINAL"
            typeOn
          />
          <ol className="ov-terminal-lines" aria-label="Snapshot readout">
            {lines.map((line, i) => (
              <li
                key={i}
                className="ov-terminal-line"
                data-ambient=""
                data-line={i === 2 ? ledger.state : undefined}
                style={
                  {
                    "--i": i,
                    "--glyphs": line.length + 2,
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
            Search everything
            <span
              className="ov-prompt-cursor"
              aria-hidden="true"
              data-ambient=""
            />
          </button>
          <p className="ov-terminal-hint">
            {`The atom beside this terminal has one ring per score dataset file (${scoreDatasetFiles}) and one electron per source report (${scoreSources.length}).`}
          </p>
        </div>
      </div>
    </section>
  );
}
