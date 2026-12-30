/*
 * The two living pictures (missionPictures.ts) on their stages. The page
 * holds the clock; a press says where it was, and the page decides what was
 * meant. For the keyboard and for screen readers the same choices stand in
 * the page as buttons: the steps over the map, the agents beside the team.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Ref } from "react";
import type { Hand } from "../../agents/pictures";
import type { Play } from "../../agents/play";
import { useReducedMotion } from "../../lib/motion";
import { useSeen } from "../../lib/useSeen";
import { PAD } from "../../pulse/CellStage";
import type { Room } from "../../pulse/CellStage";
import { createPlayer } from "../../pulse/player";
import type { Player, Scene } from "../../pulse/player";
import { rowAt, rowsAt } from "./missionLayout";
import {
  mapHigh,
  mapPicture,
  teamHigh,
  teamHit,
  teamPicture,
} from "./missionPictures";
import type { Focus } from "./missionPictures";

export interface StageHandle {
  /** Draws once more: the clock was set, or something was chosen. */
  nudge: () => void;
}
/** A picture as wide as its place and as high as it says. */
function LiveStage({
  draw,
  high,
  label,
  onPress,
  onSeen,
  ref,
}: {
  draw: (room: Room) => Scene;
  high: (wide: boolean) => number;
  label: string;
  onPress: (x: number, y: number, room: Room) => void;
  /** Told once, when the reader is there. */
  onSeen?: () => void;
  ref?: Ref<StageHandle>;
}) {
  const reduced = useReducedMotion();
  const player = useRef<Player | null>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  const [near, setNear] = useState(false);
  const frame = useSeen((on) => {
    player.current?.awake(on && !reduced);
    if (!on) return;
    setNear(true);
    seen.current?.();
  });
  const plane = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const wide = w >= 620;
  const h = high(wide);
  useLayoutEffect(() => {
    const box = frame.current!;
    // A hidden page has no width: it keeps the last one it had.
    const measure = () => {
      if (box.clientWidth) setW(box.clientWidth - PAD.x * 2);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [frame]);
  useEffect(() => {
    const made = createPlayer(frame.current!, plane.current!, PAD);
    player.current = made;
    return () => {
      made.stop();
      player.current = null;
    };
  }, [frame]);
  useEffect(() => player.current?.still(reduced), [reduced]);
  const room = useMemo(() => ({ w, h, wide }), [w, h, wide]);
  const scene = useMemo(() => (w > 0 ? draw(room) : null), [draw, room, w]);
  const first = useRef(true);
  useEffect(() => {
    if (!scene || !near) return;
    // It comes once; after that it is the same picture, a moment later.
    player.current?.show(scene, w, first.current ? "fly" : "tint");
    first.current = false;
  }, [scene, near, w]);
  useImperativeHandle(
    ref,
    () => ({ nudge: () => player.current?.nudge() }),
    [],
  );
  return (
    <div
      className="cells-picture mission-stage"
      ref={frame}
      role="img"
      aria-label={label}
      style={{ height: h + PAD.y * 2 }}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const box = event.currentTarget.getBoundingClientRect();
        player.current?.tip(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          ((event.clientY - box.top) / box.height) * 2 - 1,
        );
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") player.current?.tip(0, 0);
      }}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        onPress(
          event.clientX - box.left - PAD.x,
          event.clientY - box.top - PAD.y,
          room,
        );
      }}
    >
      <div className="cells-plane" ref={plane} aria-hidden="true" />
    </div>
  );
}

export function MissionMap({
  play,
  hand,
  chosen,
  label,
  onStep,
  onSeen,
  ref,
}: {
  play: Play;
  hand: Hand;
  chosen: number | null;
  label: string;
  onStep: (step: number) => void;
  onSeen: () => void;
  ref?: Ref<StageHandle>;
}) {
  const inner = useRef<StageHandle>(null);
  useImperativeHandle(ref, () => ({ nudge: () => inner.current?.nudge() }), []);
  const mark = useRef(chosen);
  useLayoutEffect(() => {
    mark.current = chosen;
    inner.current?.nudge();
  }, [chosen]);
  const draw = useCallback(
    (room: Room) => mapPicture(play, room, hand, () => mark.current),
    [play, hand],
  );
  const n = play.steps.length;
  const high = useCallback((wide: boolean) => mapHigh(n, wide), [n]);
  return (
    <LiveStage
      ref={inner}
      {...{ draw, high, label, onSeen }}
      onPress={(_, y, { h }) => {
        const row = rowAt(rowsAt(play, hand.at() * play.total, h), y);
        if (row >= 0) onStep(row);
      }}
    />
  );
}

export function TeamGraph({
  play,
  hand,
  focus,
  label,
  onFocus,
  ref,
}: {
  play: Play;
  hand: Hand;
  focus: Focus | null;
  label: string;
  onFocus: (focus: Focus | null) => void;
  ref?: Ref<StageHandle>;
}) {
  const draw = useCallback(
    (room: Room) => teamPicture(play, room, hand, focus),
    [play, hand, focus],
  );
  return (
    <LiveStage
      {...{ ref, draw, label }}
      high={teamHigh}
      onPress={(x, y, room) => {
        const hit = teamHit(play, room, x, y);
        const same =
          hit && hit.agent === focus?.agent && hit.tool === focus?.tool;
        onFocus(same ? null : hit);
      }}
    />
  );
}
