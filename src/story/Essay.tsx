/*
 * The picture a Journal essay opens with. It fills the screen and stays
 * there while the reader scrolls: the steps are listed once, the current one
 * is lit and opens its sentence, and a thin line on top fills up step by
 * step. The essay itself follows below; nothing is said only here.
 */
import { useMemo } from "react";
import type { CSSProperties } from "react";
import type { Area } from "./figures";
import { essays } from "./essays";
import { Labels, Picture, usePicture } from "./Picture";
import { COME, LEAVE } from "./player";
import type { StoryGo } from "./types";
import "./story.css";
import "./essay.css";

/** The steps stand beside the picture from here up, above it below. */
const BESIDE = 860;

function room(frame: HTMLElement): Area {
  const box = frame.getBoundingClientRect();
  const words = frame
    .closest(".story-scroll")!
    .querySelector(".essay-steps")!
    .getBoundingClientRect();
  const stage = frame
    .closest(".story-scroll")!
    .querySelector(".story-stage")!
    .getBoundingClientRect();
  const [W, H] = [box.width, box.height];
  const beside = W >= BESIDE;
  const phone = W < 700;
  const pad = phone ? 18 : 36;
  const x = beside ? words.right - stage.left + 56 : pad;
  const y = beside ? 56 : words.bottom - stage.top + (phone ? 18 : 28);
  return {
    x,
    y,
    w: W - x - pad,
    h: Math.max(120, H - y - (beside ? 64 : 56)),
    W,
    H,
    phone,
  };
}

export default function Essay({
  slug,
  open,
}: {
  slug: string;
  open: (go: StoryGo) => void;
}) {
  const story = useMemo(() => essays[slug](), [slug]);
  const { steps, note } = story;
  const { root, figures, current, light, toStep, ...picture } = usePicture(
    story,
    room,
  );
  return (
    <section className="essay" aria-label="This essay in pictures">
      <div
        className="story-scroll"
        ref={root}
        style={{ "--come": COME, "--leave": LEAVE } as CSSProperties}
      >
        <Picture {...picture} open={open}>
          <div className="essay-fuse" aria-hidden="true">
            {steps.map((_, i) => (
              <i key={i} data-on={i <= current || undefined} />
            ))}
          </div>
          <ol className="essay-steps" data-words="">
            {steps.map((step, i) => (
              <li key={i} data-now={i === current || undefined}>
                <button
                  aria-current={i === current ? "step" : undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    toStep(i);
                  }}
                >
                  <span className="essay-count" aria-hidden="true">
                    {i + 1}
                    <span>/{steps.length}</span>
                  </span>
                  {step.title}
                </button>
                <p>
                  <span>{step.line}</span>
                </p>
              </li>
            ))}
          </ol>
          <p className="essay-note">{note}</p>
        </Picture>
        {steps.map((_, i) => (
          <div className="story-step" key={i}>
            <div className="story-frame">
              <Labels
                figure={figures[i]}
                zoom={picture.zoom}
                light={light}
                open={open}
              />
            </div>
          </div>
        ))}
        {/* story.css ends the last step before one more element. */}
        <span className="essay-end" aria-hidden="true" />
      </div>
    </section>
  );
}
