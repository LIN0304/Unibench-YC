/*
 * One pinned picture, a few steps of words. The squares are one canvas that
 * stays put while the reader scrolls; every step says where they stand, and
 * the travel between two steps is the scroll itself, so it runs backwards
 * when the reader does. The words and the labels are plain HTML, one frame
 * per step, in reading order.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { GROUND, LINE_MARK, LOCK, MISSING } from "../lib/inks";
import { prefersReducedMotion, useReducedMotion } from "../lib/motion";
import { mark } from "./figures";
import type { Area, Figure, Label } from "./figures";
import type { Story, StoryGo } from "./types";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (t: number) => t * t * (3 - 2 * t);
/** Where in the travel between two steps the squares move. */
const travel = (p: number) => clamp((p - 0.1) / 0.8);
/** Each square's own delay, the same every time. */
const late = (i: number) => ((i * 0.618034) % 1) * 0.34;
/**
 * Between two steps the reader scrolls one stage height. The words leave
 * within the first part of it and come in the last, each standing still while
 * it fades: a step's frame is pinned this much before and after its turn.
 */
const LEAVE = 0.3;
const COME = 0.34;
const early = (i: number) => (i ? COME : 0);
const PHONE = 700;
const ARRIVE_MS = 1300;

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
  // What the drawing loop reads: always the newest, without restarting it.
  const scene = useRef({ figures, cells, lit: null as Set<number> | null });
  scene.current.figures = figures;
  scene.current.cells = cells;
  const spots = useRef(new Float32Array(0));
  const wake = useRef(() => {});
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
    const el = root.current;
    const paper = canvas.current;
    const ink = paper?.getContext("2d");
    if (!el || !paper || !ink) return;
    let frame = 0;
    let shown = -1;
    let at = 0;
    let seen = true;
    let drawnFor: Figure[] | null = null;
    const born = performance.now();
    const a = { buffer: new Float32Array(0) };
    const b = { buffer: new Float32Array(0) };
    /** A figure's squares now, moved on when it is a moving one. */
    const pose = (figure: Figure, seconds: number, into: typeof a) => {
      if (!figure.live || prefersReducedMotion()) return figure.spots;
      if (into.buffer.length !== figure.spots.length)
        into.buffer = new Float32Array(figure.spots.length);
      figure.live(seconds, into.buffer);
      return into.buffer;
    };
    const tick = (now: number) => {
      frame = 0;
      const { figures: all, cells: marks, lit } = scene.current;
      if (!all.length || !seen) return;
      const still = prefersReducedMotion();
      const sections = [...el.querySelectorAll<HTMLElement>(".story-step")];
      const box = paper.getBoundingClientRect();
      const H = box.height || 1;
      // How far each step has come up: 0 below the stage, 1 in place.
      const come = sections.map((s, i) =>
        clamp(1 - early(i) - (s.getBoundingClientRect().top - box.top) / H),
      );
      let target = 0;
      come.forEach((c, i) => {
        if (i) target += c;
        const left = come[i + 1] ?? 0;
        const seenNow = i
          ? clamp((c - 1 + COME) / (COME - 0.06)) * (1 - clamp(left / LEAVE))
          : 1 - clamp(left / LEAVE);
        const value = seenNow.toFixed(2);
        const part = sections[i];
        if (part.dataset.seen !== value) {
          part.dataset.seen = value;
          part.style.setProperty("--seen", value);
          part.toggleAttribute("data-on", seenNow > 0.5);
        }
      });
      setCurrent(Math.round(target));
      at =
        still || shown < 0
          ? target
          : Math.abs(target - at) < 0.001
            ? target
            : at + (target - at) * 0.2;
      if (still) at = Math.round(at);
      const from = Math.min(all.length - 1, Math.floor(at));
      const to = Math.min(all.length - 1, from + 1);
      const p = to === from ? 0 : travel(at - from);
      const seconds = (now - born) / 1000;
      const arrive = still ? 1 : clamp((now - born) / ARRIVE_MS);
      const alive =
        !still && Boolean(all[from].live || (p > 0 && all[to].live));
      const moving = at !== target || arrive < 1 || alive;
      if (moving || shown !== at || drawnFor !== all || lit !== drawn) {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const wide = Math.round(box.width * ratio);
        const high = Math.round(H * ratio);
        if (paper.width !== wide || paper.height !== high) {
          paper.width = wide;
          paper.height = high;
        }
        ink.setTransform(ratio, 0, 0, ratio, 0, 0);
        ink.clearRect(0, 0, box.width, H);
        const rule = (figure: Figure, alpha: number) => {
          if (alpha <= 0 || !figure.lines.length) return;
          ink.globalAlpha = alpha * 0.62;
          ink.strokeStyle = LINE_MARK;
          ink.lineWidth = 1;
          ink.beginPath();
          for (const [x1, y1, x2, y2] of figure.lines) {
            ink.moveTo(Math.round(x1) + 0.5, Math.round(y1) + 0.5);
            ink.lineTo(Math.round(x2) + 0.5, Math.round(y2) + 0.5);
          }
          ink.stroke();
        };
        rule(all[from], (1 - clamp(p / 0.3)) * arrive);
        if (to !== from) rule(all[to], clamp((p - 0.7) / 0.3));
        const start = pose(all[from], seconds, a);
        const end = to === from ? start : pose(all[to], seconds, b);
        const n = marks.length;
        if (spots.current.length !== n * 4)
          spots.current = new Float32Array(n * 4);
        const out = spots.current;
        const middle = {
          x: 0,
          y: 0,
          w: box.width,
          h: H,
          W: box.width,
          H,
          phone: false,
        };
        for (let i = 0; i < n; i += 1) {
          const k = i * 4;
          const t = p <= 0 ? 0 : ease(clamp((p - late(i)) / 0.66));
          let x = start[k] + (end[k] - start[k]) * t;
          let y = start[k + 1] + (end[k + 1] - start[k + 1]) * t;
          let side = start[k + 2] + (end[k + 2] - start[k + 2]) * t;
          let alpha = start[k + 3] + (end[k + 3] - start[k + 3]) * t;
          if (t > 0 && t < 1) {
            // A square leans into its way across instead of sliding straight.
            const bow = Math.sin(Math.PI * t) * 0.16 * (i % 2 ? 1 : -1);
            x += (end[k + 1] - start[k + 1]) * bow;
            y -= (end[k] - start[k]) * bow;
          }
          if (arrive < 1) {
            const s = 1 - (1 - clamp((arrive - late(i)) / 0.66)) ** 3;
            const [mx, my] = mark(middle, i);
            x = mx + (x - mx) * s;
            y = my + (y - my) * s;
            side = Math.max(side, 5 * (1 - s));
            alpha = Math.max(alpha, 1 - s);
          }
          out[k] = x;
          out[k + 1] = y;
          out[k + 2] = side;
          out[k + 3] = alpha;
          if (alpha < 0.02 || side < 0.4) continue;
          const cell = marks[i];
          ink.globalAlpha = lit && !lit.has(i) ? alpha * 0.2 : alpha;
          if (cell.hollow) {
            ink.strokeStyle = cell.color || MISSING;
            ink.lineWidth = Math.max(0.8, side * 0.12);
            const inner = side - ink.lineWidth;
            // Hollow, not see-through: no line shows inside a large one.
            if (side > 14) {
              ink.fillStyle = GROUND;
              ink.fillRect(x - side / 2, y - side / 2, side, side);
            }
            ink.strokeRect(x - inner / 2, y - inner / 2, inner, inner);
          } else {
            ink.fillStyle = cell.color;
            ink.fillRect(x - side / 2, y - side / 2, side, side);
          }
        }
        const near = p > 0.5 ? to : from;
        const chosen = all[near].mark;
        if (chosen !== undefined && Math.abs(at - near) < 0.25) {
          const k = chosen * 4;
          const side = out[k + 2] + 9;
          ink.globalAlpha = 1 - Math.abs(at - near) * 4;
          ink.strokeStyle = LOCK;
          ink.lineWidth = 2;
          ink.strokeRect(out[k] - side / 2, out[k + 1] - side / 2, side, side);
        }
        ink.globalAlpha = 1;
        shown = at;
        drawn = lit;
        drawnFor = all;
      }
      if (moving) frame = requestAnimationFrame(tick);
    };
    let drawn: Set<number> | null = null;
    const start = () => {
      if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
    };
    wake.current = start;
    const eye = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) start();
    });
    eye.observe(paper);
    window.addEventListener("scroll", start, { passive: true });
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      cancelAnimationFrame(frame);
      eye.disconnect();
      window.removeEventListener("scroll", start);
      document.removeEventListener("visibilitychange", start);
    };
  }, []);

  useEffect(() => wake.current(), [figures, cells, reduced]);

  const light = (members?: readonly number[]) => {
    scene.current.lit = members?.length ? new Set(members) : null;
    wake.current();
  };

  /** The square nearest the pointer, with room for a finger. */
  const nearest = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    const all = spots.current;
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
            onPointerMove={(event) =>
              event.pointerType === "mouse" && setOver(nearest(event))
            }
            // A lifted finger leaves too, but its note stays to be read.
            onPointerLeave={(event) =>
              event.pointerType === "mouse" && setOver(-1)
            }
            onPointerCancel={() => setOver(-1)}
            onPointerDown={(event) => {
              // A finger reads a square first and opens it with a second tap.
              const hit = nearest(event);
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
                    {step.title}
                  </Title>
                  <p>{step.line}</p>
                  {(step.control || step.link) && (
                    <div className="story-tools">
                      {step.control}
                      {step.link && (
                        <button
                          className="story-link"
                          onClick={() => open(step.link!.go)}
                        >
                          {step.link.label}
                          <ArrowRight size={16} aria-hidden="true" />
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
                    } as CSSProperties;
                    const shared = {
                      "data-align": label.align,
                      "data-tone": label.tone,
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
