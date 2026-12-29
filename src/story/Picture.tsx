/*
 * One pinned picture and the words that pass it, shared by the simple pages
 * (Stage.tsx) and the Journal's essays (Essay.tsx). The picture stays where
 * it is while the reader scrolls. On a wide screen the words run beside it,
 * on a phone they pass over it as cards; as each comes up, the marks go to
 * the places it speaks of (player.ts). Names and controls are plain HTML and
 * belong to the picture, so they stay put as well.
 */
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import { ArrowDown, ArrowRight, ChevronDown } from "lucide-react";
import { prefersReducedMotion, useReducedMotion } from "../lib/motion";
import type { Area, Figure, Label } from "./figures";
import { PixelNumber } from "../cosmic/PixelNumber";
import { play } from "./player";
import type { Film } from "./player";
import type { Cell, StoryGo, StoryStep } from "./types";

const two = (n: number) => String(n).padStart(2, "0");
const short = (title: string) => title.replace(/\.$/, "");

/**
 * A figure is laid out for a plot of this size. A larger one shows the same
 * picture larger, names and all, instead of more black around it.
 */
const ROOM = { w: 860, h: 640 };
const zoomOf = (w: number, h: number) =>
  Math.min(1.7, Math.max(1, Math.min(w / ROOM.w, h / ROOM.h)));

/** What a step's own controls leave of the plot. */
function room(frame: HTMLElement, zoom: number): Area {
  const [W, H] = [frame.offsetWidth / zoom, frame.offsetHeight / zoom];
  const phone = W < 560;
  const tools = frame.querySelector<HTMLElement>(".story-control");
  const y =
    (tools ? (tools.offsetTop + tools.offsetHeight) / zoom : 0) +
    (phone ? 22 : 30);
  const pad = phone ? 18 : 28;
  return { x: pad, y, w: W - pad * 2, h: Math.max(120, H - y - 10), W, H, phone };
}

/** A card has its say once its top is this far up the picture. */
const TURN = 0.72;

function usePicture({ cells, steps }: { cells: Cell[]; steps: StoryStep[] }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [{ figures, zoom }, setDrawn] = useState<
    Pick<Film, "figures" | "zoom">
  >({ figures: [], zoom: 1 });
  const [current, setCurrent] = useState(0);
  const film = useRef<Film>({
    figures,
    zoom,
    cells,
    at: 0,
    told: steps,
    lit: null,
    over: -1,
  });
  Object.assign(film.current, { figures, zoom, cells, at: current });
  const player = useRef<ReturnType<typeof play>>(null);

  // Each step's picture gets the room its controls leave.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const frames = [...el.querySelectorAll<HTMLElement>(".story-frame")];
      const zoom = zoomOf(frames[0].offsetWidth, frames[0].offsetHeight);
      film.current.told = steps;
      setDrawn({
        zoom,
        figures: steps.map((step, i) =>
          step.draw(room(frames[i], zoom), cells.length),
        ),
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el.querySelector(".story-plot")!);
    for (const tools of el.querySelectorAll(".story-control"))
      watch.observe(tools);
    return () => watch.disconnect();
  }, [steps, cells]);

  useEffect(() => {
    if (!canvas.current) return;
    const running = play(canvas.current, film);
    player.current = running;
    return () => running.stop();
  }, []);

  // The last card that has come up far enough is the one being read.
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = root.current;
      if (!el) return;
      const stage = el.querySelector(".story-stage")!.getBoundingClientRect();
      const line = stage.top + stage.height * TURN;
      let at = 0;
      el.querySelectorAll(".story-card").forEach((card, i) => {
        if (i && card.getBoundingClientRect().top <= line) at = i;
      });
      setCurrent(at);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [steps.length]);

  useEffect(() => player.current?.wake(), [figures, zoom, cells, current, reduced]);

  const set = (change: Partial<Film>) => {
    Object.assign(film.current, change);
    player.current?.wake();
  };
  const toStep = (index: number) => {
    const el = root.current;
    const card = el?.querySelectorAll<HTMLElement>(".story-card")[index];
    if (!el || !card) return;
    const stage = el.querySelector(".story-stage")!;
    const pin = parseFloat(getComputedStyle(stage).top || "0");
    const box = card.getBoundingClientRect();
    const high = stage.clientHeight;
    const beside = stage.getBoundingClientRect().left > box.right;
    // Beside the picture a card stands in the middle; over it, at the foot.
    const rest = beside
      ? Math.min((high - box.height) / 2, high * (TURN - 0.05))
      : Math.min(high - box.height - 24, high * (TURN - 0.05));
    const top = index
      ? window.scrollY + box.top - pin - Math.max(0, rest)
      : window.scrollY + el.getBoundingClientRect().top - pin;
    window.scrollTo({
      top,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  return { root, canvas, player, figures, zoom, current, set, toStep };
}

/** Where the reader is, and the way to every other step. */
function Chapters({
  steps,
  current,
  toStep,
}: {
  steps: StoryStep[];
  current: number;
  toStep: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const own = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (!own.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <nav
      className="story-chapters"
      aria-label="Steps on this page"
      ref={own}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        own.current?.querySelector("button")?.focus();
      }}
    >
      <button
        className="story-chapter"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <i>{two(current + 1)}</i>
        <strong>{short(steps[current]?.title ?? "")}</strong>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <ol id={id} hidden={!open}>
        {steps.map((step, i) => (
          <li key={i}>
            <button
              aria-current={current === i ? "step" : undefined}
              onClick={() => {
                setOpen(false);
                toStep(i);
              }}
            >
              <i>{two(i + 1)}</i>
              {short(step.title)}
            </button>
          </li>
        ))}
      </ol>
      <span className="story-fuse" aria-hidden="true">
        {steps.map((_, i) => (
          <i key={i} data-on={i <= current || undefined} />
        ))}
      </span>
    </nav>
  );
}

export function Scrolly({
  cells,
  steps,
  unit,
  open,
  titleRef,
  essay = false,
}: {
  cells: Cell[];
  steps: StoryStep[];
  /** What one mark stands for: "result". */
  unit: string;
  open: (go: StoryGo) => void;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  /** Its page has a title of its own. */
  essay?: boolean;
}) {
  const id = useId();
  const { root, canvas, player, figures, zoom, current, set, toStep } =
    usePicture({ cells, steps });
  const now = figures[current];
  const said =
    steps[current]?.unit ??
    (now && `One ${now.alloy?.marks ? "pixel" : now.cells ? "cell" : "dot"} is one ${unit}`);

  const card = (step: StoryStep, i: number) => {
    const Title = i || essay ? "h2" : "h1";
    return (
      <section
        className="story-card"
        key={i}
        aria-labelledby={`${id}-${i}`}
        data-on={current === i || undefined}
        onFocus={(event) => {
          // Tabbing on brings its step into place, picture and all.
          if (event.target.matches(":focus-visible") && current !== i)
            toStep(i);
        }}
      >
        <div className="story-words">
          {(i > 0 || essay) && <i className="story-n">{two(i + 1)}</i>}
          <Title
            id={`${id}-${i}`}
            ref={i ? undefined : titleRef}
            tabIndex={i || essay ? undefined : -1}
          >
            {step.title}
          </Title>
          <p>{step.line}</p>
          {(step.link || (!i && !essay && steps[1])) && (
            <div className="story-tools">
              {step.link && (
                <button
                  className={
                    step.link.primary ? "story-link primary" : "story-link"
                  }
                  onClick={() => open(step.link!.go)}
                >
                  {step.link.label}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
              {!i && !essay && steps[1] && (
                <button
                  className="story-link story-cue"
                  onClick={() => toStep(1)}
                >
                  {short(steps[1].title)}
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="story-scroll" ref={root}>
      {steps.slice(0, 1).map(card)}
      <div className="story-pin">
        <div className="story-stage">
          {steps.length > 1 && (
            <Chapters steps={steps} current={current} toStep={toStep} />
          )}
          <Plot
            canvas={canvas}
            zoom={zoom}
            player={player}
            cells={cells}
            hit={now?.hit}
            open={open}
            onOver={(over) => set({ over })}
          >
            {steps.map((step, i) => (
              <div
                className="story-frame"
                key={i}
                data-on={current === i || undefined}
                onFocus={(event) => {
                  if (event.target.matches(":focus-visible") && current !== i)
                    toStep(i);
                }}
              >
                {step.control && (
                  <div className="story-control">{step.control}</div>
                )}
                <Labels
                  title={step.title}
                  figure={figures[i]}
                  zoom={zoom}
                  light={(members) =>
                    set({ lit: members?.length ? new Set(members) : null })
                  }
                  open={open}
                />
              </div>
            ))}
          </Plot>
          <p className="story-unit">{said}</p>
        </div>
      </div>
      {steps.length > 1 && (
        <div className="story-cards">
          {steps.slice(1).map((step, i) => card(step, i + 1))}
        </div>
      )}
    </div>
  );
}

/** The canvas, and the note beside the mark under the pointer. */
function Plot({
  canvas,
  zoom,
  player,
  cells,
  hit,
  open,
  onOver,
  children,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  zoom: number;
  player: RefObject<ReturnType<typeof play> | null>;
  cells: Cell[];
  hit?: Figure["hit"];
  open: (go: StoryGo) => void;
  onOver: (index: number) => void;
  children: React.ReactNode;
}) {
  const tip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(-1);
  /** The mark a finger had already read when it came down again. */
  const again = useRef(-1);
  const point = (index: number) => {
    setOver(index);
    onOver(index);
  };
  const own = (event: { target: EventTarget }) =>
    !(event.target as Element).closest("button, select, a");

  /** The mark nearest the pointer, with room for a finger. */
  const nearest = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    const px = (event.clientX - box.left) / zoom;
    const py = (event.clientY - box.top) / zoom;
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
    if (best < 0) best = hit?.(px, py) ?? -1;
    const note = tip.current;
    if (best >= 0 && note) {
      const [x, y] = [px * zoom, py * zoom];
      const flip = x > box.width * 0.55;
      note.style.transform = `translate(${Math.round(x + (flip ? -14 : 14))}px, ${Math.round(Math.min(y + 14, box.height - 96))}px) translateX(${flip ? "-100%" : "0"})`;
    }
    return best;
  };
  const cell = over >= 0 ? cells[over] : undefined;

  return (
    <div
      className="story-plot"
      data-over={cell?.go ? "" : undefined}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse")
          point(own(event) ? nearest(event) : -1);
      }}
      // A lifted finger leaves too, but its note stays to be read.
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") point(-1);
      }}
      onPointerCancel={() => point(-1)}
      onPointerDown={(event) => {
        // A finger reads a mark first and opens it with a second tap.
        const found = own(event) ? nearest(event) : -1;
        again.current =
          event.pointerType === "mouse" || found === over ? found : -1;
        point(found);
      }}
      onClick={(event) => {
        const go = own(event) && cells[again.current]?.go;
        if (go) open(go);
      }}
    >
      <canvas ref={canvas} aria-hidden="true" />
      {children}
      <div className="story-tip" ref={tip} hidden={!cell} aria-hidden="true">
        {cell && (
          <>
            <strong>{cell.name}</strong>
            <span>{cell.note}</span>
          </>
        )}
      </div>
    </div>
  );
}

function Words({ label }: { label: Label }) {
  return (
    <>
      {label.rank && <i>{label.rank}</i>}
      {label.text && <span>{label.text}</span>}
      {label.text && label.value && " "}
      {label.value && (
        <strong>
          {label.tone === "score" ? (
            <PixelNumber>{label.value}</PixelNumber>
          ) : (
            label.value
          )}
        </strong>
      )}
      {label.more && <small>{label.more}</small>}
    </>
  );
}

/** The names around one step's picture. */
function Labels({
  title,
  figure,
  zoom,
  light,
  open,
}: {
  title: string;
  figure: Figure | undefined;
  zoom: number;
  light: (members?: readonly number[]) => void;
  open: (go: StoryGo) => void;
}) {
  return (
    <ul
      className="story-labels"
      aria-label={short(title)}
      style={
        {
          ...(zoom !== 1 && { "--zoom": zoom }),
          "--seconds": figure?.seconds ?? 0,
        } as CSSProperties
      }
    >
      {figure?.labels.map((label, l) => {
        const leads =
          !label.quiet &&
          label.members?.length &&
          label.members.length < figure.spots.length / 4 &&
          label.members.every((index) => figure.lead?.has(index));
        const shared = {
          "data-align": label.align,
          "data-tone": label.tone,
          "data-lead": leads || undefined,
          style: {
            left: label.x,
            top: label.y,
            maxWidth: label.max,
            "--l": Math.min(l, 24),
            ...(label.at !== undefined && { "--at": label.at }),
          } as CSSProperties,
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
              <Fragment>
                <Words label={label} />
              </Fragment>
            )}
          </li>
        );
      })}
    </ul>
  );
}
