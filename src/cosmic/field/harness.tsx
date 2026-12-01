// DEV-ONLY backdrop harness (SPEC §8 U2; U19 deletes this file).
//
// /dashboard?view=dashboard&csHarness=forge|field|rain, then, in the page,
//   await import("/src/cosmic/field/harness.tsx").then((m) => m.mountHarness())
// mounts one story band at the top of the content column: copy marked
// [data-fx-exclude] over a CosmicBackdrop. Nothing imports this module, so
// it is never in a build; it runs only through the Vite dev server, which
// is what tests/e2e/cosmic-backdrop.spec.ts drives. (App.tsx belongs to
// another unit in this wave, so the harness mounts itself instead of being
// read from the route.)
//
// Every count it shows is real: the atom has one ring per score dataset
// file that holds observations and one electron per source report; the
// beacons are the newest dated source reports; the rain spells the
// Journal's category names. The copy says so in words.

import type { CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { categoryLabels } from "../../lib/journal";
import { scoreSources } from "../../lib/modelScores";
import type { ScoreDataset } from "../../lib/modelScores";
import { CosmicBackdrop } from "../CosmicBackdrop";
import type { BackdropVariant } from "../CosmicBackdrop";

const datasets = import.meta.glob("../../../data/scores/*.json", {
  eager: true,
  import: "default",
}) as Record<string, ScoreDataset>;

/** Score dataset files that hold at least one observation. */
export const datasetFiles = Object.values(datasets).filter(
  (d) => Array.isArray(d.observations) && d.observations.length > 0,
).length;
/** Source reports across every dataset. */
export const sourceReports = scoreSources.length;
/** The 12 newest dated reports, as beacons. */
export const beaconReports = scoreSources
  .filter((s) => s.publishedAt)
  .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
  .slice(0, 12);
export const rainWords = Object.values(categoryLabels);

type Mode = BackdropVariant | "rain";
let root: Root | null = null;
let host: HTMLElement | null = null;
let mounted: Mode = "field";
let releasing = false;

/**
 * Mounts the band. With `backdrop: false` only the band and its copy go in
 * (the page relays out around them), and showBackdrop() adds the backdrop
 * later, so a spec can time the backdrop's own work apart from the page's.
 * With `release: true` the backdrop gives up its canvas off screen (the
 * Model releases intro's rule, SPEC §2.5).
 */
export function mountHarness(
  requested?: Mode,
  options: { backdrop?: boolean; release?: boolean } = {},
): Mode {
  const param = new URLSearchParams(location.search).get("csHarness");
  const mode: Mode =
    requested ?? (param === "forge" || param === "rain" ? param : "field");
  unmountHarness();
  host = document.createElement("section");
  host.dataset.testid = "cs-harness";
  host.dataset.harness = mode;
  host.setAttribute("aria-label", "Backdrop harness");
  Object.assign(host.style, {
    position: "relative",
    height: "min(640px, 72vh)",
    background: "var(--bg)",
    overflow: "hidden",
    isolation: "isolate",
  });
  const main = document.querySelector("main") ?? document.body;
  main.insertBefore(host, main.firstChild);
  root = createRoot(host);
  mounted = mode;
  releasing = Boolean(options.release);
  root.render(
    <Harness
      mode={mode}
      backdrop={options.backdrop ?? true}
      release={releasing}
    />,
  );
  return mode;
}

/** Adds the backdrop to a band mounted with `backdrop: false`. */
export function showBackdrop(): void {
  root?.render(<Harness mode={mounted} backdrop release={releasing} />);
}

export function unmountHarness(): void {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}

function Harness({
  mode,
  backdrop,
  release,
}: {
  mode: Mode;
  backdrop: boolean;
  release: boolean;
}) {
  const copy: CSSProperties = {
    position: "relative",
    zIndex: 1,
    maxWidth: "min(560px, 100%)",
    padding: "40px clamp(16px, 4vw, 56px) 0",
    fontFamily: "var(--font-mono)",
  };
  const words =
    mode === "rain"
      ? `The rain spells the ${rainWords.length} Journal category names.`
      : mode === "field"
        ? `${beaconReports.length} beacons mark the newest dated source reports.`
        : `The atom has ${datasetFiles} rings, one per score dataset file, and ${sourceReports} electrons, one per source report.`;
  return (
    <>
      {backdrop ? (
        <CosmicBackdrop
          variant={mode === "forge" ? "forge" : "field"}
          atom={
            mode === "forge"
              ? { rings: datasetFiles, electrons: sourceReports }
              : undefined
          }
          beacons={
            mode === "field"
              ? beaconReports.map((s) => ({ id: s.id }))
              : undefined
          }
          rainTokens={mode === "rain" ? rainWords : undefined}
          release={release}
        />
      ) : null}
      <div style={copy}>
        <p
          data-fx-exclude=""
          data-testid="harness-kicker"
          style={{
            margin: 0,
            color: "var(--ember-text)",
            font: "var(--type-label) var(--font-mono)",
            textTransform: "uppercase",
            letterSpacing: ".06em",
          }}
        >
          Dev harness :: {mode}
        </p>
        <h2
          data-fx-exclude=""
          data-testid="harness-title"
          style={{
            margin: "16px 0",
            font: "700 clamp(34px, 5vw, 64px)/0.94 var(--font-mono)",
            color: "var(--text-strong)",
          }}
        >
          Cosmic backdrop
        </h2>
        <p
          data-fx-exclude=""
          data-testid="harness-deck"
          style={{
            margin: 0,
            color: "var(--text)",
            font: "400 15px/1.6 var(--font-mono)",
            maxWidth: "46ch",
          }}
        >
          {words} It settles 8 seconds after the last scroll or pointer input.
        </p>
      </div>
    </>
  );
}
