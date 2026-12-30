/*
 * A picture of cells on a page (player.ts): the cells fly from one picture
 * into the next, the names beside them move along as real text, and a cell
 * that is pressed says what it is. The Leaderboard and the Model space show
 * theirs with it.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { CSSProperties, Ref } from "react";
import { CompanyMark } from "../components/CompanyMark";
import { PixelNumber } from "../cosmic/PixelNumber";
import { useReducedMotion } from "../lib/motion";
import { useSeen } from "../lib/useSeen";
import { createPlayer } from "./player";
import type { Hit, How, Player, Scene } from "./player";
import "../cosmic/tag.css";
import "./cell-stage.css";

export interface Label {
  /** The same name in two pictures is one label: it moves. */
  id: string;
  x: number;
  y: number;
  text: string;
  /** A second, quieter part. */
  sub?: string;
  maker?: string;
  align?: "left" | "center" | "right";
  /** Its room; longer words end in an ellipsis. */
  wide?: number;
  look?:
    | "name"
    | "stack"
    | "quiet"
    | "icon"
    | "corner"
    | "figure"
    | "big"
    | "cell"
    | "foot";
  /** A large number in blue alloy, not in orange. */
  cool?: boolean;
  /** The size of its letters, where the picture has room for larger ones. */
  size?: number;
  dim?: boolean;
}
export interface Told {
  title: string;
  maker?: string;
  lines: string[];
}
export interface Picture<T extends Told = Told> extends Omit<Scene, "tell"> {
  labels: Label[];
  tell: (mark: number) => T | null;
}
/** Ground round the picture, for shadows and for a board that turns. */
export const PAD = { x: 16, y: 14 };
/** The line from the frame to the name, in pixels. */
const TAG_LINE = 16;

/** The names beside the cells; one that stands in both pictures moves. */
function Labels({ labels }: { labels: readonly Label[] }) {
  // Always in one order: a name that changes places in the page would lose
  // its move. The pictures' own order is in the words round them.
  const inOrder = [...labels].sort((a, b) => (a.id < b.id ? -1 : 1));
  return inOrder.map(
    ({ id, x, y, text, sub, maker, align = "left", wide, look, ...rest }) => (
      <p
        key={id}
        className="cells-label"
        data-look={look}
        data-align={align}
        data-dim={rest.dim || undefined}
        data-cool={rest.cool || undefined}
        style={
          {
            "--x": `${x + PAD.x}px`,
            "--y": `${y + PAD.y}px`,
            maxWidth: wide,
            fontSize: rest.size,
          } as CSSProperties
        }
      >
        {maker && (
          <CompanyMark
            provider={maker}
            size={look === "cell" ? Math.round((rest.size ?? 13) * 1.7) : 18}
          />
        )}
        {text && (
          <span>
            {look === "big" ? (
              <PixelNumber key={text}>{text}</PixelNumber>
            ) : (
              text
            )}
          </span>
        )}
        {sub && <small>{sub}</small>}
      </p>
    ),
  );
}

export interface CellStageHandle {
  replay: () => void;
  drop: () => void;
  /** Draws once more: the page has set the picture's clock. */
  nudge: () => void;
}
export type Room = { w: number; h: number; wide: boolean };
/** The room a picture has inside its frame. */
export function useCellRoom() {
  const [room, setRoom] = useState<Room>({ w: 0, h: 0, wide: false });
  const measure = useCallback((box: HTMLElement) => {
    const w = box.clientWidth - PAD.x * 2;
    const h = box.clientHeight - PAD.y * 2;
    setRoom((was) =>
      was.w === w && was.h === h ? was : { w, h, wide: w >= 620 },
    );
  }, []);
  return [room, measure] as const;
}

export function CellStage<T extends Told>({
  picture,
  w,
  label,
  fits = false,
  ready = true,
  how,
  onRoom,
  onPick,
  ref,
}: {
  picture: Picture<T> | null;
  /** The width the picture was laid out for. */
  w: number;
  /** What it shows, for those who cannot see it. */
  label: string;
  /** The page gives it its height; otherwise it is as high as its picture. */
  fits?: boolean;
  /** Held back until the reader is there to see it come. */
  ready?: boolean;
  /** How the next picture comes; it flies unless the page says otherwise. */
  how?: How;
  onRoom: (box: HTMLElement) => void;
  onPick?: (told: T | null) => void;
  ref?: Ref<CellStageHandle>;
}) {
  const reduced = useReducedMotion();
  const player = useRef<Player | null>(null);
  const frame = useSeen((seen) => player.current?.awake(seen && !reduced));
  const plane = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<(Hit & { told: T }) | null>(null);
  const tell = useRef(onPick);
  tell.current = onPick;
  const comes = useRef(how);
  comes.current = how;

  useLayoutEffect(() => {
    const box = frame.current!;
    onRoom(box);
    const watch = new ResizeObserver(() => onRoom(box));
    watch.observe(box);
    return () => watch.disconnect();
  }, [frame, onRoom]);
  useEffect(() => {
    const made = createPlayer(frame.current!, plane.current!, PAD);
    player.current = made;
    return () => {
      made.stop();
      player.current = null;
    };
  }, [frame]);
  useEffect(() => player.current?.still(reduced), [reduced]);
  // A pressed cell stays when the mouse goes on to what the page says of it.
  const pressed = useRef(false);
  const drop = useCallback(() => {
    pressed.current = false;
    setPicked(null);
    tell.current?.(null);
    player.current?.hold(null);
  }, []);
  useEffect(() => {
    if (comes.current !== "tint") {
      pressed.current = false;
      setPicked(null);
      tell.current?.(null);
    }
    if (picture && ready) player.current?.show(picture, w, comes.current);
  }, [picture, ready, w]);
  useImperativeHandle(
    ref,
    () => ({
      drop,
      nudge: () => player.current?.nudge(),
      replay() {
        drop();
        player.current?.replay();
      },
    }),
    [drop],
  );

  const pick = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect();
    const hit = player.current?.find(
      event.clientX - box.left,
      event.clientY - box.top,
    );
    const told = hit && picture?.tell(hit.mark);
    if (!hit || !told) return drop();
    player.current?.hold(hit.mark);
    if (picked?.mark === hit.mark) return;
    setPicked({ ...hit, told });
    tell.current?.(told);
  };
  useEffect(() => {
    if (!picked) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        drop();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [picked, drop]);

  /* ---- The name at the chosen cell --------------------------------------- */
  const tag = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = tag.current;
    if (!box || !picked) return;
    const half = box.offsetWidth / 2;
    const full = frame.current!.clientWidth;
    const x = Math.max(half + 6, Math.min(full - half - 6, picked.x));
    const reach = 22 + TAG_LINE;
    const above = picked.y - reach - box.offsetHeight >= 4;
    box.dataset.side = above ? "above" : "below";
    box.style.left = `${x}px`;
    box.style.top = `${above ? picked.y - reach - box.offsetHeight : picked.y + reach}px`;
    box.style.setProperty("--at", `${picked.x - x + half}px`);
  }, [picked, frame]);

  return (
    <div
      className="cells-picture"
      ref={frame}
      role="img"
      aria-label={label}
      style={{ height: fits || !picture ? undefined : picture.h + PAD.y * 2 }}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const box = event.currentTarget.getBoundingClientRect();
        player.current?.tip(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          ((event.clientY - box.top) / box.height) * 2 - 1,
        );
        if (!pressed.current) pick(event);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        player.current?.tip(0, 0);
        if (!pressed.current) drop();
      }}
      onClick={(event) => {
        pressed.current = true;
        pick(event);
      }}
    >
      <div className="cells-plane" ref={plane} aria-hidden="true">
        {picture && ready && <Labels labels={picture.labels} />}
      </div>
      {picked && (
        <div
          key={picked.mark}
          className="lock-tag cells-tag"
          ref={tag}
          aria-hidden="true"
        >
          {picked.told.maker && (
            <CompanyMark provider={picked.told.maker} size={22} />
          )}
          <b>{picked.told.title}</b>
          <span>
            {picked.told.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}
