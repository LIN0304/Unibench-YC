/*
 * A simple page: one pinned picture, a few steps of words. The marks are one
 * canvas that stays put while the reader scrolls (Picture.tsx, player.ts);
 * every step says where they stand, and the travel between two steps is the
 * scroll itself, so it runs backwards when the reader does. The words and the
 * labels are plain HTML, one frame per step, in reading order.
 */
import { Fragment } from "react";
import type { CSSProperties, RefObject } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import type { Area } from "./figures";
import { Labels, Picture, usePicture } from "./Picture";
import { COME, LEAVE } from "./player";
import type { Story, StoryGo } from "./types";

const PHONE = 700;

/** What a step's words leave of its frame. */
function room(frame: HTMLElement): Area {
  const box = frame.getBoundingClientRect();
  const words = frame.querySelector(".story-words")!.getBoundingClientRect();
  const [W, H] = [box.width, box.height];
  const phone = W < PHONE;
  const pad = phone ? 18 : Math.max(36, W * 0.045);
  // A low, wide window puts the words beside the picture.
  const beside = H < 520 && W > H * 1.3;
  const x = beside ? words.right - box.left + 24 : pad;
  const y = beside
    ? 20
    : words.bottom - box.top + (phone ? 20 : Math.max(24, H * 0.04));
  return {
    x,
    y,
    w: W - x - pad - (phone ? 0 : 18),
    h: Math.max(120, H - y - (phone ? 26 : 38)),
    W,
    H,
    phone,
  };
}

export function Stage({
  story,
  titleRef,
  open,
}: {
  story: Story;
  titleRef: RefObject<HTMLHeadingElement | null>;
  open: (go: StoryGo) => void;
}) {
  const { steps } = story;
  const { root, figures, current, light, toStep, ...picture } = usePicture(
    story,
    room,
  );

  return (
    <div className="story">
      <div
        className="story-scroll"
        ref={root}
        style={{ "--come": COME, "--leave": LEAVE } as CSSProperties}
      >
        <Picture {...picture} open={open} />
        {steps.map((step, i) => {
          const Title = i ? "h2" : "h1";
          return (
            <section
              className="story-step"
              key={i}
              aria-labelledby={`story-${i}`}
              onFocus={(event) => {
                // Tabbing on brings its step into place, picture and all.
                if (
                  event.target.matches(":focus-visible") &&
                  !event.currentTarget.hasAttribute("data-on")
                )
                  toStep(i);
              }}
            >
              <div className="story-frame">
                <div className="story-words" data-words="">
                  <Title
                    id={`story-${i}`}
                    ref={i ? undefined : titleRef}
                    tabIndex={i ? undefined : -1}
                  >
                    {step.title.split(" ").map((word, w) => (
                      <Fragment key={w}>
                        {w > 0 && " "}
                        <span className="story-word">
                          <span style={{ "--w": w } as CSSProperties}>
                            {word}
                          </span>
                        </span>
                      </Fragment>
                    ))}
                  </Title>
                  <p>{step.line}</p>
                  {(step.control || step.link || (!i && steps[1])) && (
                    <div className="story-tools">
                      {step.control}
                      {step.link && (
                        <button
                          className={
                            step.link.primary
                              ? "story-link primary"
                              : "story-link"
                          }
                          onClick={() => open(step.link!.go)}
                        >
                          {step.link.label}
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      )}
                      {!i && steps[1] && (
                        <button
                          className="story-link story-cue"
                          onClick={() => toStep(1)}
                        >
                          {steps[1].title.replace(/\.$/, "")}
                          <ArrowDown size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <Labels
                  figure={figures[i]}
                  zoom={picture.zoom}
                  light={light}
                  open={open}
                />
              </div>
            </section>
          );
        })}
        <nav className="story-dots" aria-label="Steps on this page">
          {steps.map((step, i) => (
            <button
              key={i}
              aria-label={step.title}
              aria-current={current === i ? "step" : undefined}
              onClick={() => toStep(i)}
            />
          ))}
        </nav>
      </div>
      <section className="story-end" aria-label="Where to go next">
        <button
          className="story-all"
          onClick={() => open({ to: "everything" })}
        >
          <strong>See everything</strong>
          <span>{story.everything}</span>
          <ArrowUpRight size={28} aria-hidden="true" />
        </button>
        <div className="story-doors">
          {story.next.map((door) => (
            <button key={door.label} onClick={() => open(door.go)}>
              <strong>{door.label}</strong>
              <span>{door.line}</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
        <p>{story.asOf}</p>
      </section>
    </div>
  );
}
