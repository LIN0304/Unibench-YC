/*
 * One pinned picture, a few steps of words. The squares are one canvas that
 * stays put while the reader scrolls (player.ts); every step says where they
 * stand, and the travel between two steps is the scroll itself, so it runs
 * backwards when the reader does. The words and the labels are plain HTML, one frame
 * per step, in reading order.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { prefersReducedMotion, useReducedMotion } from "../lib/motion";
import type { Area, Figure, Label } from "./figures";
import { COME, early, LEAVE, play } from "./player";
import type { Film } from "./player";
import type { Story, StoryGo } from "./types";

const PHONE = 700;

function Words({ label }: { label: Label }) {
  return (
    <>
      {label.text && <span>{label.text}</span>}
      {label.text && label.value && " "}
      {label.value && <strong>{label.value}</strong>}
    </>
  );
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
  const { cells, steps } = story;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [figures, setFigures] = useState<Figure[]>([]);
  const [current, setCurrent] = useState(0);
  const [over, setOver] = useState(-1);
  const film = useRef<Film>({
    figures,
    steps,
    cells,
    lit: null,
    onStep: setCurrent,
  });
  Object.assign(film.current, { figures, steps, cells });
  const player = useRef<ReturnType<typeof play>>(null);
  /** The square a finger had already read when it came down again. */
  const again = useRef(-1);

  // Each step's picture gets the room its words leave.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const frames = el.querySelectorAll<HTMLElement>(".story-frame");
      setFigures(
        steps.map((step, i) => {
          const frame = frames[i];
          const box = frame.getBoundingClientRect();
          const words = frame
            .querySelector(".story-words")!
            .getBoundingClientRect();
          const [W, H] = [box.width, box.height];
          const phone = W < PHONE;
          const pad = phone ? 18 : Math.max(36, W * 0.045);
          // A low, wide window puts the words beside the picture.
          const beside = H < 520 && W > H * 1.3;
          const x = beside ? words.right - box.left + 24 : pad;
          const y = beside
            ? 20
            : words.bottom - box.top + (phone ? 20 : Math.max(24, H * 0.04));
          const area: Area = {
            x,
            y,
            w: W - x - pad - (phone ? 0 : 18),
            h: Math.max(120, H - y - (phone ? 26 : 38)),
            W,
            H,
            phone,
          };
          return step.draw(area, cells.length);
        }),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const words of el.querySelectorAll(".story-words"))
      watch.observe(words);
    return () => watch.disconnect();
  }, [steps, cells]);

  useEffect(() => {
    if (!root.current || !canvas.current) return;
    const running = play(root.current, canvas.current, film);
    player.current = running;
    return () => running.stop();
  }, []);

  useEffect(() => player.current?.wake(), [figures, cells, reduced]);

  const light = (members?: readonly number[]) => {
    film.current.lit = members?.length ? new Set(members) : null;
    player.current?.wake();
  };

  const inside = (event: PointerEvent): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  /** The square nearest the pointer, with room for a finger. */
  const nearest = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    const [px, py] = inside(event);
    const all = player.current?.spots() ?? [];
    const slack = event.pointerType === "mouse" ? 4 : 14;
    let best = -1;
    let closest = Infinity;
    for (let i = 0; i < all.length; i += 4) {
      if (all[i + 3] < 0.3 || all[i + 2] < 1) continue;
      const far = Math.max(Math.abs(all[i] - px), Math.abs(all[i + 1] - py));
      const reach = all[i + 2] / 2 + slack;
      if (far < reach && far < closest) [closest, best] = [far, i / 4];
    }
    const note = tip.current;
    if (best >= 0 && note) {
      const flip = px > box.width * 0.6;
      note.style.transform = `translate(${Math.round(px + (flip ? -14 : 14))}px, ${Math.round(Math.min(py + 14, box.height - 96))}px) translateX(${flip ? "-100%" : "0"})`;
    }
    return best;
  };
  const cell = over >= 0 ? cells[over] : undefined;

  const toStep = (index: number) => {
    const el = root.current;
    const step = el?.querySelectorAll<HTMLElement>(".story-step")[index];
    if (!el || !step) return;
    const frame = step.firstElementChild as HTMLElement;
    window.scrollTo({
      top:
        window.scrollY +
        step.getBoundingClientRect().top +
        early(index) * frame.offsetHeight -
        parseFloat(getComputedStyle(frame).top || "0"),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  return (
    <div className="story">
      <div
        className="story-scroll"
        ref={root}
        style={{ "--come": COME, "--leave": LEAVE } as CSSProperties}
      >
        <div className="story-pin">
          <div
            className="story-stage"
            data-over={cell?.go ? "" : undefined}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse") return;
              player.current?.point(...inside(event), true);
              setOver(nearest(event));
            }}
            // A lifted finger leaves too, but its note stays to be read.
            onPointerLeave={(event) => {
              if (event.pointerType !== "mouse") return;
              player.current?.point(0, 0, false);
              setOver(-1);
            }}
            onPointerCancel={() => setOver(-1)}
            onPointerDown={(event) => {
              // A finger reads a square first and opens it with a second tap.
              const hit = nearest(event);
              player.current?.touch(...inside(event));
              again.current =
                event.pointerType === "mouse" || hit === over ? hit : -1;
              setOver(hit);
            }}
            onClick={() => {
              const go = cells[again.current]?.go;
              if (go) open(go);
            }}
          >
            <canvas ref={canvas} aria-hidden="true" />
            <div
              className="story-tip"
              ref={tip}
              hidden={!cell}
              aria-hidden="true"
            >
              {cell && (
                <>
                  <strong>{cell.name}</strong>
                  <span>{cell.note}</span>
                </>
              )}
            </div>
          </div>
        </div>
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
                <div className="story-words">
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
                <ul className="story-labels">
                  {figures[i]?.labels.map((label, l) => {
                    const style = {
                      left: label.x,
                      top: label.y,
                      maxWidth: label.max,
                      "--l": l,
                    } as CSSProperties;
                    const shared = {
                      "data-align": label.align,
                      "data-tone": label.tone,
                      "data-at": label.at,
                      style,
                      onPointerEnter: () => light(label.members),
                      onPointerLeave: () => light(),
                    };
                    return (
                      <li key={l} {...shared}>
                        {label.go ? (
                          <button
                            title={label.text}
                            onClick={() => open(label.go!)}
                            onFocus={() => light(label.members)}
                            onBlur={() => light()}
                          >
                            <Words label={label} />
                          </button>
                        ) : (
                          <Words label={label} />
                        )}
                      </li>
                    );
                  })}
                </ul>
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
