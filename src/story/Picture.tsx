/*
 * One pinned picture and the words that pass it, shared by the simple pages
 * (Stage.tsx) and the Journal's essays (Essay.tsx). The picture stays where
 * it is while the reader scrolls. On a wide screen the words run beside it,
 * on a phone they pass over it as cards; as each comes up, the cells fly to
 * the places it speaks of (pulse/player.ts). Names and controls are plain HTML
 * and belong to the picture, so they stay put as well.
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
import { CompanyMark } from "../components/CompanyMark";
import { PixelNumber } from "../cosmic/PixelNumber";
import { prefersReducedMotion, useReducedMotion } from "../lib/motion";
import { useSeen } from "../lib/useSeen";
import { createPlayer } from "../pulse/player";
import type { Player } from "../pulse/player";
import type { Area, Figure, Label } from "./figures";
import { orderOf } from "./cells";
import { sceneOf } from "./sheets";
import type { Told } from "./sheets";
import type { Cell, Key, StoryGo, StoryStep } from "./types";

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
  return {
    x: pad,
    y,
    w: W - pad * 2,
    h: Math.max(120, H - y - 10),
    W,
    H,
    phone,
  };
}

/** A card has its say once its top is this far up the picture. */
const TURN = 0.72;

interface Drawn {
  figures: Figure[];
  /** How much larger than its own px a figure is drawn. */
  zoom: number;
  /** The plot, in a figure's own px. */
  w: number;
  h: number;
  /** The steps they were drawn for, and the room each had. */
  of: StoryStep[] | null;
  rooms: string;
}

function usePicture({ cells, steps }: { cells: Cell[]; steps: StoryStep[] }) {
  const root = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [drawn, setDrawn] = useState<Drawn>({
    ...{ figures: [], zoom: 1, w: 0, h: 0, of: null, rooms: "" },
  });
  const { figures, zoom } = drawn;
  const [current, setCurrent] = useState(0);
  /** The marks a pointed-at name speaks for; the others step back. */
  const [lit, setLit] = useState<readonly number[] | null>(null);
  const player = useRef<Player>(null);
  const scene = useRef<Told>(null);
  const plot = useSeen((seen) => player.current?.awake(seen && !reduced));

  // Each step's picture gets the room its controls leave.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const order = orderOf(cells);
    const measure = () => {
      const frames = [...el.querySelectorAll<HTMLElement>(".story-frame")];
      const [wide, high] = [frames[0].offsetWidth, frames[0].offsetHeight];
      const zoom = zoomOf(wide, high);
      const areas = frames.map((frame) => room(frame, zoom));
      const rooms = JSON.stringify([zoom, areas]);
      // The same room again would only stop the cells on their way.
      setDrawn((last) =>
        last.of === steps && last.rooms === rooms
          ? last
          : {
              ...{ zoom, w: wide / zoom, h: high / zoom, of: steps, rooms },
              figures: steps.map((step, i) =>
                step.draw(areas[i], cells.length, order),
              ),
            },
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el.querySelector(".story-plot")!);
    for (const tools of el.querySelectorAll(".story-control"))
      watch.observe(tools);
    return () => watch.disconnect();
  }, [steps, cells]);

  /** What the player was last given. */
  const shown = useRef<{ at: number; drawn: Drawn; lit: typeof lit }>(null);
  useEffect(() => {
    const running = createPlayer(plot.current!, plane.current!);
    player.current = running;
    return () => {
      running.stop();
      shown.current = null;
    };
  }, [plot]);
  useEffect(() => player.current?.still(reduced), [reduced]);

  useEffect(() => {
    const at = Math.min(current, drawn.figures.length - 1);
    const figure = drawn.figures[at];
    if (!figure || !drawn.w || drawn.of !== steps) return;
    const was = shown.current;
    shown.current = { at, drawn, lit };
    // New room for the same picture is no reason to move.
    const same = was && was.at === at && was.drawn.of === drawn.of;
    const how = !same ? "fly" : was.drawn === drawn ? "tint" : "stand";
    scene.current = sceneOf(figure, cells, {
      ...{ h: drawn.h, first: !was, lit: lit && new Set(lit) },
    });
    player.current?.show(scene.current, drawn.w, how, drawn.zoom);
  }, [drawn, current, cells, steps, lit]);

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

  /** The record at a place of the picture, within so many px. */
  const find = (x: number, y: number, reach: number) => {
    const mark = player.current?.find(x, y, reach)?.mark;
    return mark === undefined ? undefined : scene.current?.whose(mark);
  };

  return {
    ...{ root, plot, plane, player, find },
    ...{ figures, zoom, current, setLit, toStep },
  };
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
  keys,
  open,
  titleRef,
  essay = false,
}: {
  cells: Cell[];
  steps: StoryStep[];
  /** What one mark stands for: "result". */
  unit: string;
  keys?: readonly Key[];
  open: (go: StoryGo) => void;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  /** Its page has a title of its own. */
  essay?: boolean;
}) {
  const id = useId();
  const { root, plot, plane, player, find, ...picture } = usePicture({
    ...{ cells, steps },
  });
  const { figures, zoom, current, setLit, toStep } = picture;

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
            {...{ plot, plane, zoom, player, find, cells, open }}
            hit={figures[current]?.hit}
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
                  light={(members) => setLit(members?.length ? members : null)}
                  open={open}
                />
              </div>
            ))}
          </Plot>
          {/* All of them lie here, so that no step changes the room above. */}
          <div className="story-units">
            {steps.map((step, i) => {
              const { square, inks } = figures[i] ?? {};
              return (
                <div
                  className="story-unit"
                  key={i}
                  data-on={current === i || undefined}
                >
                  <span>
                    {step.unit ??
                      `One ${square ? "pixel" : "cell"} is one ${unit}`}
                  </span>
                  {/* What the colours say, where the names do not. */}
                  {keys && !inks && (
                    <ul>
                      {keys.map(({ name, ink }) => (
                        <li
                          key={name}
                          style={{ "--ink": ink } as CSSProperties}
                        >
                          {name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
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

/** The picture, and the note beside the mark under the pointer. */
function Plot({
  plot,
  plane,
  zoom,
  player,
  find,
  cells,
  hit,
  open,
  children,
}: {
  plot: RefObject<HTMLDivElement | null>;
  plane: RefObject<HTMLDivElement | null>;
  zoom: number;
  player: RefObject<Player | null>;
  find: (x: number, y: number, reach: number) => number | undefined;
  cells: Cell[];
  hit?: Figure["hit"];
  open: (go: StoryGo) => void;
  children: React.ReactNode;
}) {
  const tip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(-1);
  /** The mark a finger had already read when it came down again. */
  const again = useRef(-1);
  const point = (index: number) => {
    setOver(index);
    player.current?.hold(index < 0 ? null : index);
  };
  const own = (event: { target: EventTarget }) =>
    !(event.target as Element).closest("button, select, a");

  /** The mark nearest the pointer, with room for a finger. */
  const nearest = (event: PointerEvent) => {
    const box = plot.current!.getBoundingClientRect();
    const px = (event.clientX - box.left) / zoom;
    const py = (event.clientY - box.top) / zoom;
    const slack = event.pointerType === "mouse" ? 4 : 14;
    const best = find(px, py, slack) ?? hit?.(px, py) ?? -1;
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
      ref={plot}
      data-over={cell?.go ? "" : undefined}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const box = event.currentTarget.getBoundingClientRect();
        player.current?.tip(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          ((event.clientY - box.top) / box.height) * 2 - 1,
        );
        point(own(event) ? nearest(event) : -1);
      }}
      // A lifted finger leaves too, but its note stays to be read.
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        player.current?.tip(0, 0);
        point(-1);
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
      <div className="story-plane" ref={plane}>
        {children}
      </div>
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
      {label.maker && (
        <span className="story-maker" aria-hidden="true">
          <CompanyMark provider={label.maker} size={16} />
        </span>
      )}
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
            // A large number is never wider than its room.
            "--room":
              label.max && `${label.max / (label.value?.length || 1)}px`,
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
