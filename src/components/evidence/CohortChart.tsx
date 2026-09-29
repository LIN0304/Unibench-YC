import type { ReactNode } from "react";
import type { RankEntry, ScaleSpec } from "../../lib/modelCard.types";
import { CompanyMark } from "../CompanyMark";
import { DimensionHead } from "./DimensionHead";
import { EvidenceMark } from "./EvidenceMark";
import { ScaleTrack } from "./ScaleTrack";
import "./evidence.css";

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
const ordinal = (n: number) =>
  ORDINALS[n - 1] ??
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** "94.6%" stays as printed; a bare "90.6" gains its unit ("90.6 score"). */
const withUnit = (displayValue: string, unit: string) =>
  displayValue.toLowerCase().includes(unit.toLowerCase())
    ? displayValue
    : `${displayValue} ${unit}`;

// Peers are drawn in neutral ink and the current identity in the strong
// text colour, so the current bar is the strongest in the chart and the
// amber outline stays its one accent. A surface can set either on an
// ancestor (for example the card's provider colour). In the light theme
// evidence.css eases the peers toward the ground and darkens the current
// bar, so a pastel provider ink never recedes behind its grey peers.
const PEER_INK = "var(--ev-cohort-peer-ink, var(--muted))";
const CURRENT_INK = "var(--ev-cohort-current-ink, var(--text-strong))";

/**
 * One comparison in full: every model in the result's exact cohort (one
 * report, one evaluation), in the order given (best → worst), on the scale
 * the result's own row used, so promotion never rescales. Each row carries
 * its competition place ("=1"), name (through `renderName`, usually a card
 * link), bar and verbatim value. The current identity has the amber
 * outline. Peers that printed no number follow as hollow rows with their
 * words: no place, no bar. `summaryId` names the sr-only sentence that
 * states the comparison, for the control that promoted it.
 */
export function CohortChart({
  rank,
  scale,
  currentModelId,
  providerOf,
  nameOf,
  renderName,
  summaryId,
}: {
  rank: RankEntry;
  scale: ScaleSpec;
  currentModelId: string;
  providerOf: (modelId: string) => string;
  nameOf: (modelId: string) => string;
  renderName?: (modelId: string, name: string) => ReactNode;
  summaryId?: string;
}) {
  const better = (a: number, b: number) =>
    rank.direction === "higher" ? a > b : a < b;
  // Competition places within this cohort only: 1 + strictly better cells.
  const places = rank.cohort.map((cell) => ({
    place: 1 + rank.cohort.filter((o) => better(o.value, cell.value)).length,
    tied: rank.cohort.filter((o) => o.value === cell.value).length > 1,
  }));
  const direction =
    rank.direction === "higher" ? "higher is better" : "lower is better";
  const name = (modelId: string) => {
    const text = nameOf(modelId);
    return renderName ? renderName(modelId, text) : text;
  };

  const summary = (() => {
    const size = rank.cohort.length;
    const index = rank.cohort.findIndex((c) => c.modelId === currentModelId);
    const peer = rank.nonnumericPeers.find((p) => p.modelId === currentModelId);
    const others = rank.nonnumericPeers.length - (peer ? 1 : 0);
    const lead =
      size === 0
        ? "No model has a number in this report"
        : size === 1
          ? "Only result in this report"
          : `${size} models with a number in this report, ${direction}`;
    let text = lead;
    if (index >= 0) {
      const { place, tied } = places[index];
      const cell = rank.cohort[index];
      text += `: ${nameOf(currentModelId)} ${withUnit(cell.displayValue, rank.unit)}`;
      text += size > 1 ? `, ${tied ? "tied " : ""}${ordinal(place)}.` : ".";
    } else if (peer) {
      text += `. ${nameOf(currentModelId)}: ${peer.label}, not zero.`;
    } else text += ".";
    if (others > 0)
      text += ` ${others} ${peer ? "other " : ""}${others === 1 ? "model" : "models"} without a number.`;
    return text;
  })();

  return (
    <div className="ev-cohort" data-kind={scale.kind}>
      {scale.kind !== "none" && (
        <div className="ev-cohort-head">
          <DimensionHead scale={scale} placement="above" compact />
        </div>
      )}
      <ol
        className="ev-cohort-rows"
        aria-label={`Every model in this report and evaluation, best first, ${direction}`}
      >
        {rank.cohort.map((cell, i) => {
          const current = cell.modelId === currentModelId;
          const { place, tied } = places[i];
          return (
            <li
              key={cell.observationId}
              className="ev-cohort-row"
              data-current={current || undefined}
              data-model={cell.modelId}
            >
              {/* A lone result has nothing to be placed against: no "1". */}
              <span className="ev-cohort-pos">
                {rank.rankable ? (
                  <>
                    <span aria-hidden="true">
                      {tied ? "=" : ""}
                      {place}
                    </span>
                    <span className="sr-only">
                      {tied ? `tied ${ordinal(place)}` : ordinal(place)},{" "}
                    </span>
                  </>
                ) : (
                  <span className="sr-only">only result in this report, </span>
                )}
              </span>
              <span className="ev-cohort-name">
                <span className="ev-cohort-logo" aria-hidden="true">
                  <CompanyMark provider={providerOf(cell.modelId)} size={20} />
                </span>
                <span>
                  {name(cell.modelId)}
                  {current && <span className="sr-only"> (this model)</span>}
                </span>
              </span>
              <span className="ev-cohort-plot">
                <ScaleTrack
                  scale={scale}
                  value={cell.value}
                  ink={current ? CURRENT_INK : PEER_INK}
                  joinTop={i === 0 ? "break" : "continuous"}
                  trueZero={cell.value === 0}
                />
              </span>
              <span className="ev-cohort-value">{cell.displayValue}</span>
            </li>
          );
        })}
        {rank.nonnumericPeers.map((peer) => {
          const current = peer.modelId === currentModelId;
          return (
            <li
              key={peer.observationId}
              className="ev-cohort-row"
              data-state={peer.state}
              data-current={current || undefined}
              data-model={peer.modelId}
            >
              <span className="ev-cohort-pos" />
              <span className="ev-cohort-name">
                <span className="ev-cohort-logo" aria-hidden="true">
                  <CompanyMark provider={providerOf(peer.modelId)} size={20} />
                </span>
                <span>
                  {name(peer.modelId)}
                  {current && <span className="sr-only"> (this model)</span>}
                </span>
              </span>
              <span className="ev-cohort-plot ev-cohort-missing">
                <EvidenceMark state={peer.state} size={12} />
                <span>{peer.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" id={summaryId}>
        {summary}
      </p>
    </div>
  );
}
