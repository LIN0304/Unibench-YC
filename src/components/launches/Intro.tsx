import { memo } from "react";
import { CosmicBackdrop } from "../../cosmic/CosmicBackdrop";
import { BEACONS_DRAWN, type IntroFacts } from "./ledgerModel";

/**
 * The story band (SPEC §3.3, 1): the field backdrop with one beacon per model
 * placed in the last 30 days of the survey window (real items; the canvas
 * draws no words, the copy says the same), settling to a still frame 8s
 * after input and once under reduced motion. The copy is [data-fx-exclude],
 * so the matter gives way to it. The band lets its canvas go when it leaves
 * the view. The words are in the view's first commit; the field (its own
 * chunk and canvas) starts once `live`, after the view's first frames.
 */
export const Intro = memo(function Intro({
  facts,
  words,
  live,
}: {
  facts: IntroFacts;
  words: string[];
  live: boolean;
}) {
  return (
    <section
      id="rl-intro"
      className="rl-intro"
      aria-labelledby="rl-intro-title"
    >
      {live && (
        <CosmicBackdrop
          variant="field"
          beacons={facts.marks
            .slice(0, BEACONS_DRAWN)
            .map((mark) => ({ id: mark.key }))}
          release
        />
      )}
      <div className="rl-intro-copy" data-fx-exclude="">
        <p className="cs-kicker" id="rl-intro-title">
          Newest placements
        </p>
        {words.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
    </section>
  );
});
