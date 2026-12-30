/*
 * A 3D room on the page (world.ts): the words beside or over it, the ways of
 * turning it, and one model's card. Drag it, press the two arrows, or use the
 * arrow keys: it goes all the way round and stays where it is left.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode, RefObject } from "react";
import { Rotate3d, RotateCcw, RotateCw } from "lucide-react";
import { toggleMyModel } from "../lib/publicModels";
import { useSeen } from "../lib/useSeen";
import type { RoomLook } from "./acts";
import { Card } from "./Card";
import { RECENT, keyOf, models, within } from "./data";
import type { Added } from "./data";
import type { Axes } from "./layout";
import { NOBODY, createWorld } from "./world";
import type { Follow, Setting, World } from "./world";

/** Below this the words stand over the picture, not beside it (space.css). */
const STACKED =
  "(max-width: 559.9px), (max-width: 899.9px) and (orientation: portrait)";

export function Room({
  id,
  look,
  axes,
  added,
  follow,
  onFollow,
  onOpenModel,
  onTurn,
  world,
  words,
  bar,
}: {
  id: string;
  look: RoomLook;
  axes: Axes;
  added: Added;
  follow: Follow;
  onFollow: (follow: Follow) => void;
  onOpenModel: (id: string) => void;
  onTurn?: () => void;
  world: RefObject<World | null>;
  words: ReactNode;
  bar: ReactNode;
}) {
  const picture = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const hall = useSeen((seen) => world.current?.awake(seen));
  const [failed, setFailed] = useState(false);
  const [turned, setTurned] = useState(false);
  /** Built when the reader is near, not before. */
  const [near, setNear] = useState(false);
  const [place, setPlace] = useState<Pick<
    Setting,
    "size" | "area" | "stacked"
  > | null>(null);
  const picked = follow.model >= 0 ? models[follow.model] : undefined;

  /* The room the words leave for the picture. */
  const measure = useCallback(() => {
    const box = hall.current?.getBoundingClientRect();
    if (!box) return;
    const part = (selector: string) =>
      hall.current!.querySelector(selector)?.getBoundingClientRect();
    const size = { w: Math.round(box.width), h: Math.round(box.height) };
    const stacked = window.matchMedia(STACKED).matches;
    const foot = part(".space-turns") ?? part(".space-bar")!;
    const bottom = foot.top - box.top - 6;
    const text = part(".space-words")!;
    // On a small screen an open card stands where the words were.
    const under = ((stacked && part(".space-card")) || text).bottom - box.top;
    // The city is wide and lies under its words; a room stands beside them.
    const low = stacked || look.shape === "city";
    const x = low ? 0 : text.right - box.left;
    const y = stacked ? under + 4 : low ? Math.max(8, under - 24) : 8;
    const area = {
      ...{ x, y, w: size.w - x - (stacked ? 0 : 24) },
      h: Math.max(200, bottom - y),
    };
    setPlace((was) =>
      JSON.stringify(was) === JSON.stringify({ size, stacked, area })
        ? was
        : { size, stacked, area },
    );
  }, [hall, look]);
  useLayoutEffect(() => {
    measure();
    const watch = new ResizeObserver(measure);
    for (const el of [
      hall.current!,
      ...hall.current!.querySelectorAll(".space-words, .space-bar"),
    ])
      watch.observe(el);
    return () => watch.disconnect();
  }, [hall, measure]);
  useLayoutEffect(measure, [measure, follow.model]);

  useEffect(() => {
    const eye = new IntersectionObserver(
      ([part]) => part.isIntersecting && setNear(true),
      { rootMargin: "70% 0px" },
    );
    eye.observe(hall.current!);
    return () => eye.disconnect();
  }, [hall]);
  const tell = useRef({ onFollow, onTurn, follow });
  tell.current = { onFollow, onTurn, follow };
  useEffect(() => {
    if (!near) return;
    const made = createWorld(picture.current!, names.current!, look, {
      onPick: (model) => {
        const { onFollow, follow } = tell.current;
        onFollow(
          model < 0 || model === follow.model
            ? { ...follow, model: -1 }
            : { model, maker: "", camp: follow.camp },
        );
      },
      onTurn: () => {
        setTurned(true);
        tell.current.onTurn?.();
      },
    });
    world.current = made;
    if (!made) {
      setFailed(true);
      return;
    }
    const onMotion = () => made.wake();
    window.addEventListener("unibench:motion", onMotion);
    return () => {
      window.removeEventListener("unibench:motion", onMotion);
      made.stop();
      world.current = null;
    };
  }, [near, look, world]);
  useEffect(() => {
    if (place)
      world.current?.set({ ...place, range: RECENT, added, follow, axes });
  }, [near, place, added, follow, axes, world]);

  const open = !!picked;
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("[role=dialog], dialog[open]")
      )
        tell.current.onFollow({ ...tell.current.follow, model: -1 });
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const by = (yaw: number, pitch = 0) => {
    const pose = world.current?.pose();
    if (!pose) return;
    world.current!.aim(
      pose.yaw + yaw,
      Math.min(90, Math.max(4, pose.pitch + pitch)),
    );
    setTurned(true);
    onTurn?.();
  };
  const home = () => {
    world.current?.home();
    setTurned(false);
  };

  return (
    <section
      className="space-hall"
      ref={hall}
      data-room={id}
      data-picked={picked ? "" : undefined}
      data-failed={failed || undefined}
    >
      <div
        className="space-picture"
        ref={picture}
        role="group"
        aria-label="The room. Drag it, or press the arrow keys, to turn it."
        tabIndex={failed ? undefined : 0}
        onKeyDown={(event) => {
          const way = {
            ArrowLeft: [-15, 0],
            ArrowRight: [15, 0],
            ArrowUp: [0, 10],
            ArrowDown: [0, -10],
          }[event.key];
          if (!way || event.target !== event.currentTarget) return;
          event.preventDefault();
          by(way[0], way[1]);
        }}
      >
        <div className="space-names" ref={names} aria-hidden="true" />
      </div>
      {failed && (
        <p className="space-failed" role="status">
          This browser cannot draw the 3D room. Every number in it is in the
          list at the end of this page.
        </p>
      )}
      <div className="space-words">{words}</div>
      {!failed && (
        <div className="space-turns" role="group" aria-label="Turn the room">
          <button aria-label="Turn it to the left" onClick={() => by(45)}>
            <RotateCcw size={17} aria-hidden="true" />
          </button>
          <button
            className="space-home"
            onClick={home}
            data-turned={turned || undefined}
          >
            {turned ? (
              "Reset"
            ) : (
              <>
                <Rotate3d size={17} aria-hidden="true" /> Drag to turn
              </>
            )}
          </button>
          <button aria-label="Turn it to the right" onClick={() => by(-45)}>
            <RotateCw size={17} aria-hidden="true" />
          </button>
        </div>
      )}
      {picked && (
        <Card
          model={picked}
          added={added.has(picked.index)}
          onAdd={
            within(picked, RECENT)
              ? undefined
              : () => toggleMyModel(keyOf(picked))
          }
          onClose={() => onFollow({ ...NOBODY, camp: follow.camp })}
          onOpen={onOpenModel}
        />
      )}
      <div className="space-bar">{bar}</div>
    </section>
  );
}
