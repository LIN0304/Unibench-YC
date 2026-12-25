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
    </>
  );
}

/** Follows the scroll of `root`, whose `.story-step`s take turns. */
export function usePicture(
  { cells, steps }: { cells: Cell[]; steps: StoryStep[] },
  /** The room a step's picture has, inside its own frame. */
  room: (frame: HTMLElement) => Area,
) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [figures, setFigures] = useState<Figure[]>([]);
  const [current, setCurrent] = useState(0);
  const film = useRef<Film>({
    figures,
    steps,
    cells,
    lit: null,
    onStep: setCurrent,
  });
  Object.assign(film.current, { figures, steps, cells });
  const player = useRef<ReturnType<typeof play>>(null);

  // Each step's picture gets the room its words leave.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const frames = el.querySelectorAll<HTMLElement>(".story-frame");
      setFigures(
        steps.map((step, i) => step.draw(room(frames[i]), cells.length)),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const words of el.querySelectorAll("[data-words]"))
      watch.observe(words);
    return () => watch.disconnect();
  }, [steps, cells, room]);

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

  return { root, canvas, player, cells, figures, current, light, toStep };
}

/** The canvas and the note beside the mark under the pointer. */
export function Picture({
  canvas,
  player,
  cells,
  open,
  children,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  player: RefObject<ReturnType<typeof play> | null>;
  cells: Cell[];
  open: (go: StoryGo) => void;
  children?: ReactNode;
}) {
  const tip = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(-1);
  /** The mark a finger had already read when it came down again. */
  const again = useRef(-1);

  const inside = (event: PointerEvent): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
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
    const note = tip.current;
    if (best >= 0 && note) {
      const flip = px > box.width * 0.6;
      note.style.transform = `translate(${Math.round(px + (flip ? -14 : 14))}px, ${Math.round(Math.min(py + 14, box.height - 96))}px) translateX(${flip ? "-100%" : "0"})`;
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
  light,
  open,
}: {
  figure: Figure | undefined;
  light: (members?: readonly number[]) => void;
  open: (go: StoryGo) => void;
}) {
  return (
    <ul className="story-labels">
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
