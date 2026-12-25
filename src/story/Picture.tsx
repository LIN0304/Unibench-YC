/*
 * The pinned picture itself, shared by the simple pages (Stage.tsx) and the
 * Journal's essays (Essay.tsx): one canvas of marks that stays put while its
 * steps pass (player.ts), the names around it, and the note beside a mark.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, ReactNode, RefObject } from "react";
import { prefersReducedMotion, useReducedMotion } from "../lib/motion";
import type { Area, Figure, Label } from "./figures";
import { early, play } from "./player";
import type { Film } from "./player";
import type { Cell, StoryGo, StoryStep } from "./types";

function Words({ label }: { label: Label }) {
  return (
    <>
      {label.text && <span>{label.text}</span>}
      {label.text && label.value && " "}
      {label.value && <strong>{label.value}</strong>}
      {label.more && <small>{label.more}</small>}
    </>
  );
}

/**
 * A figure is laid out for a window of this size. A larger one shows the same
 * picture larger, names and all, instead of more black around it.
 */
const ROOM = { w: 1000, h: 690 };
const zoomOf = ({ W, H, phone }: Area) =>
  phone ? 1 : Math.min(1.8, Math.max(1, Math.min(W / ROOM.w, H / ROOM.h)));
const smaller = (area: Area, zoom: number): Area => ({
  x: area.x / zoom,
  y: area.y / zoom,
  w: area.w / zoom,
  h: area.h / zoom,
  W: area.W / zoom,
  H: area.H / zoom,
  phone: area.phone,
});

/** Follows the scroll of `root`, whose `.story-step`s take turns. */
export function usePicture(
  { cells, steps }: { cells: Cell[]; steps: StoryStep[] },
  /** The room a step's picture has, inside its own frame. */
  room: (frame: HTMLElement) => Area,
) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const glass = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [{ figures, quiet, zoom }, setDrawn] = useState<
    Pick<Film, "figures" | "quiet" | "zoom">
  >({ figures: [], quiet: [], zoom: 1 });
  const [current, setCurrent] = useState(0);
  const film = useRef<Film>({
    figures,
    quiet,
    zoom,
    steps,
    cells,
    lit: null,
    onStep: setCurrent,
  });
  Object.assign(film.current, { figures, quiet, zoom, steps, cells });
  const player = useRef<ReturnType<typeof play>>(null);

  // Each step's picture gets the room its words leave.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const frames = el.querySelectorAll<HTMLElement>(".story-frame");
      const full = steps.map((_, i) => room(frames[i]));
      const zoom = zoomOf(full[0]);
      const rooms = full.map((area) => smaller(area, zoom));
      setDrawn({
        zoom,
        quiet: rooms,
        figures: steps.map((step, i) => step.draw(rooms[i], cells.length)),
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const words of el.querySelectorAll("[data-words]"))
      watch.observe(words);
    return () => watch.disconnect();
  }, [steps, cells, room]);

  useEffect(() => {
    if (!root.current || !canvas.current || !glass.current) return;
    const running = play(root.current, canvas.current, glass.current, film);
    player.current = running;
    return () => running.stop();
  }, []);

  useEffect(() => player.current?.wake(), [figures, zoom, cells, reduced]);

  const light = (members?: readonly number[]) => {
    film.current.lit = members?.length ? new Set(members) : null;
    player.current?.wake();
  };

  const toStep = (index: number) => {
    const step =
      root.current?.querySelectorAll<HTMLElement>(".story-step")[index];
    if (!step) return;
    const frame = step.querySelector<HTMLElement>(".story-frame")!;
    window.scrollTo({
      top:
        window.scrollY +
        step.getBoundingClientRect().top +
        early(index) * frame.offsetHeight -
        parseFloat(getComputedStyle(frame).top || "0"),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  };

  return {
    root,
    canvas,
    glass,
    player,
    cells,
    hit: figures[current]?.hit,
    figures,
    zoom,
    current,
    light,
    toStep,
  };
}

/** The canvas and the note beside the mark under the pointer. */
export function Picture({
  canvas,
  glass,
  zoom,
  player,
  cells,
  hit,
  open,
  children,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  glass: RefObject<HTMLCanvasElement | null>;
  zoom: number;
  player: RefObject<ReturnType<typeof play> | null>;
  cells: Cell[];
  hit?: Figure["hit"];
  open: (go: StoryGo) => void;
  children?: ReactNode;
}) {
  const tip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(-1);
  /** The mark a finger had already read when it came down again. */
  const again = useRef(-1);

  const inside = (event: PointerEvent): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [
      (event.clientX - box.left) / zoom,
      (event.clientY - box.top) / zoom,
    ];
  };
  /** The mark nearest the pointer, with room for a finger. */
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
    if (best < 0) best = hit?.(px, py) ?? -1;
    const note = tip.current;
    if (best >= 0 && note) {
      const [x, y] = [px * zoom, py * zoom];
      const flip = x > box.width * 0.6;
      note.style.transform = `translate(${Math.round(x + (flip ? -14 : 14))}px, ${Math.round(Math.min(y + 14, box.height - 96))}px) translateX(${flip ? "-100%" : "0"})`;
    }
    return best;
  };
  const cell = over >= 0 ? cells[over] : undefined;

  return (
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
          // A finger reads a mark first and opens it with a second tap.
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
        <canvas ref={glass} data-glass="" aria-hidden="true" />
        <div className="story-tip" ref={tip} hidden={!cell} aria-hidden="true">
          {cell && (
            <>
              <strong>{cell.name}</strong>
              <span>{cell.note}</span>
            </>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

/** The names around one step's picture. */
export function Labels({
  figure,
  zoom,
  light,
  open,
}: {
  figure: Figure | undefined;
  zoom: number;
  light: (members?: readonly number[]) => void;
  open: (go: StoryGo) => void;
}) {
  return (
    <ul
      className="story-labels"
      style={(zoom === 1 ? {} : { "--zoom": zoom }) as CSSProperties}
    >
      {figure?.labels.map((label, l) => {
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
  );
}
