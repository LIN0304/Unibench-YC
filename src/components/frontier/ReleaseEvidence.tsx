import { memo, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { ArrowRight, IdCard } from "lucide-react";
import {
  kindCounts,
  missingKinds,
  plural,
  releaseIdentities,
} from "../../lib/frontierLab";
import type { ReleaseRegistryEntry } from "../../lib/frontierLab";
import { getModelCard, identityName } from "../../lib/modelCardData";
import { formatDay } from "../../lib/modelCardLayout";
import { motionMs, motionToken, prefersReducedMotion } from "../../lib/motion";
import type { ScoreObservation } from "../../lib/modelScores";
import { CompanyMark } from "../CompanyMark";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { McDateline } from "../modelcard/McDateline";
import { ModelCardLink } from "../modelcard/ModelCardLink";

/**
 * The swap verb (another record in the same slot): when `key` changes after
 * the first render, every element in `root` matching `selector` fades in,
 * opacity only, over --motion-disclose. The first render never animates,
 * so the lab's arrival is the view transition's alone, and reduced motion
 * shows the new record at once. Keyed elements are new elements, so there
 * is nothing to cancel: the latest record wins.
 */
export function useSwapIn(
  root: RefObject<HTMLElement | null>,
  key: string,
  selector = "[data-swap]",
) {
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return;
    last.current = key;
    const scope = root.current;
    if (!scope || prefersReducedMotion()) return;
    const targets = scope.matches(selector)
      ? [scope]
      : [...scope.querySelectorAll<HTMLElement>(selector)];
    const timing = {
      duration: motionMs("--motion-disclose", 200),
      easing: motionToken("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)"),
    };
    for (const el of targets)
      el.animate?.([{ opacity: 0 }, { opacity: 1 }], timing);
  }, [root, key, selector]);
}

/**
 * The selected release as the hero: where its numbers come from, over time.
 *
 * A hairline plate whose top seam the release name crosses (break A9), the
 * provider's registration plate hanging in the lane beside it (A2), the
 * count of the release's own primary identity, and that identity's
 * dateline from the Model Card, drawn by the card's own component so the
 * slots, stacks and dates are the card's exactly. A release that groups
 * several identities says how many more results sit in its other
 * configurations; it never adds them into the primary's count.
 *
 * A release with no imported report plots nothing: it says so in words,
 * and points to the newest release whose own identity has numbers. A
 * report retrieved without a score table is named, in Report coverage's
 * words for that state, with no cell mark: it is a report, not a cell.
 * Nothing here moves on its own; a different release crossfades in.
 */
export const ReleaseEvidence = memo(function ReleaseEvidence({
  release,
  observations,
  capture,
  retrievedReport,
  evidenceRelease,
  onShowRelease,
}: {
  release: ReleaseRegistryEntry;
  observations: ScoreObservation[];
  /** Report coverage's words for a retrieved report with no score table. */
  capture: string | null;
  retrievedReport: string | null;
  /** The newest release whose own identity has numeric results. */
  evidenceRelease: ReleaseRegistryEntry | null;
  onShowRelease: (id: string) => void;
}) {
  const split = releaseIdentities(release, observations);
  const scored = split.identities.some((identity) => identity.cells > 0);
  // The release's own identity comes first in its registry entry; a release
  // with no imported scores has a registry-only card of its own.
  const cardId = release.scoreModelIds[0] || release.id;
  const card = getModelCard(cardId).card;
  const cardName = identityName(cardId);
  const primary = split.primary;
  const primaryRows = primary
    ? observations.filter((row) => row.modelId === primary.id)
    : [];
  const kinds = missingKinds(kindCounts(primaryRows));
  const released = release.releasedAt
    ? `Released ${formatDay(release.releasedAt)}`
    : "Release day not established";

  return (
    <section
      className="fl-dateline-plate-region"
      key={release.id}
      data-swap="release"
      aria-label="Selected release evidence state"
      data-scored={scored}
      tabIndex={-1}
    >
      <div className="fl-plate-regplate" aria-hidden="true">
        <CompanyMark provider={release.provider} size={26} />
      </div>
      <p className="fl-plate-kicker">
        <CompanyMark
          provider={release.provider}
          size={20}
          className="fl-plate-mark-inline"
        />
        <span className="fl-plate-provider">{release.provider}</span>
        <span>{released}</span>
        <span>Official source verified {formatDay(release.verifiedAt)}</span>
      </p>
      <div className="fl-dateline-plate">
        <p className="fl-plate-title" id="frontier-hero-name">
          {release.name}
        </p>
        {scored && card ? (
          <div className="fl-plate-body">
            <div className="fl-plate-count">
              {primary && primary.numeric >= 10 ? (
                <p className="fl-plate-count-line">
                  <strong className="fl-plate-numeral">
                    {primary.numeric.toLocaleString("en")}
                  </strong>{" "}
                  <span className="fl-plate-count-words">
                    numeric results in {plural(primary.reports, "report")}
                  </span>
                </p>
              ) : (
                // Below 10 the count is not a figure: the same facts in words.
                <p className="fl-plate-count-line" data-words="">
                  {primary && primary.numeric > 0
                    ? `${plural(primary.numeric, "numeric result")} in ${plural(primary.reports, "report")}`
                    : "No numeric results"}
                </p>
              )}
              {kinds.length > 0 && (
                <ul
                  className="fl-plate-kinds"
                  aria-label="Cells without a number"
                >
                  {kinds.map((kind) => (
                    <li key={kind.state}>
                      <EvidenceMark state={kind.state} />
                      {kind.words}
                    </li>
                  ))}
                </ul>
              )}
              {split.others.configurations > 0 && (
                <p className="fl-plate-more">
                  {split.others.numeric.toLocaleString("en")} more across{" "}
                  {split.others.harness
                    ? plural(
                        split.others.configurations,
                        "harness configuration",
                      )
                    : plural(split.others.configurations, "configuration")}
                  , each counted on its own
                </p>
              )}
              {cardName && (
                <ModelCardLink
                  modelId={cardId}
                  variant="button"
                  shared
                  className="fl-button fl-card-link"
                >
                  <IdCard size={15} aria-hidden="true" />
                  {/* Seen as "Model card", heard as "<Model> model card". */}
                  <span className="sr-only">{cardName}</span>
                  <span aria-hidden="true">Model card</span>
                </ModelCardLink>
              )}
            </div>
            <div className="mc fl-plate-dateline">
              <McDateline card={card} variant="cover" />
            </div>
          </div>
        ) : (
          <div className="fl-plate-body" data-empty="">
            <div className="fl-plate-count">
              {capture && retrievedReport ? (
                <>
                  {/* A report, not a cell: words only, no cell mark. */}
                  <p className="fl-plate-state">
                    <span>Awaiting benchmark evidence</span>
                  </p>
                  <p className="fl-plate-capture">{capture}</p>
                  <p className="fl-plate-note">
                    Its report, “{retrievedReport}”, was retrieved for this
                    release. Nothing is plotted.
                  </p>
                </>
              ) : (
                <>
                  <p className="fl-plate-state">
                    <EvidenceMark state="not-reported" />
                    <span>Awaiting benchmark evidence</span>
                  </p>
                  <p className="fl-plate-note">
                    No report has been imported for this release. Nothing is
                    plotted.
                  </p>
                </>
              )}
              {cardName && (
                <ModelCardLink
                  modelId={cardId}
                  variant="button"
                  shared
                  className="fl-button fl-card-link"
                >
                  <IdCard size={15} aria-hidden="true" />
                  <span className="sr-only">{cardName}</span>
                  <span aria-hidden="true">Model card</span>
                </ModelCardLink>
              )}
            </div>
            {evidenceRelease && (
              <EvidencePointer
                release={evidenceRelease}
                observations={observations}
                onShowRelease={onShowRelease}
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
});

/**
 * Where the evidence is, from a plate that has none: the newest release
 * whose own identity has numeric results, with that identity's own count
 * and day. Choosing it shows its plate here.
 */
function EvidencePointer({
  release,
  observations,
  onShowRelease,
}: {
  release: ReleaseRegistryEntry;
  observations: ScoreObservation[];
  onShowRelease: (id: string) => void;
}) {
  const primary = releaseIdentities(release, observations).primary;
  if (!primary) return null;
  return (
    <div className="fl-plate-pointer">
      <p className="fl-plate-pointer-kicker">
        Newest release with benchmark evidence
      </p>
      <p className="fl-plate-pointer-facts">
        {plural(primary.numeric, "numeric result")} in{" "}
        {plural(primary.reports, "report")} ·{" "}
        {release.releasedAt ? formatDay(release.releasedAt) : "Undated"}
      </p>
      <button
        className="fl-button fl-plate-pointer-button"
        onClick={() => onShowRelease(release.id)}
      >
        {/* The name says the release; the mark is its picture only. */}
        <span className="fl-plate-pointer-mark" aria-hidden="true">
          <CompanyMark provider={release.provider} size={18} />
        </span>
        Show {release.name}
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
