/*
 * The clock of one job. It stands in a ref, because the pictures read it for
 * every frame; the page hears of it only when a step begins, when it waits
 * for the reader and when it is over. A real run keeps it at its end: now.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "../lib/motion";
import { stepAt } from "./play";
import type { Play, Run } from "./play";

/** A real run is shown again in about the time of a rehearsal, in ms. */
const AGAIN = 22_000;

export function useRunClock({
  play,
  run,
  subject,
  near,
  pace,
  onTime,
}: {
  play: Play;
  run: Run | null;
  /** Another one starts from its beginning. */
  subject: string;
  /** The reader is there to see it start. */
  near: boolean;
  /** One thing done takes this long in a rehearsal, in ms. */
  pace: number;
  /** Told for every frame, in the job's own time, and when it was `set`. */
  onTime?: (now: number, set: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const live = run?.status === "running" || run?.status === "waiting";
  const time = useRef(0);
  const [going, setGoing] = useState(false);
  const passed = useRef(false);
  const [shown, setShown] = useState({ step: 0, gate: false, end: false });
  const slider = useRef<HTMLInputElement>(null);
  /** What the frames read: always the latest. */
  const latest = useRef({ play, going, live, pace, onTime });
  latest.current = { play, going, live, pace, onTime };
  /** It stops where it asks the reader. */
  const stopAt = play.steps.find(({ asks }) => asks)?.asks ?? Infinity;

  const tell = useCallback((waits: boolean, set: boolean) => {
    const { play: job, onTime: say } = latest.current;
    const now = time.current * job.total;
    if (slider.current) {
      slider.current.value = String(Math.round(time.current * 1000));
      slider.current.style.setProperty("--at", String(time.current));
    }
    const next = {
      step: stepAt(job, now),
      gate: waits,
      end: time.current >= 1,
    };
    setShown((was) =>
      was.step === next.step && was.gate === next.gate && was.end === next.end
        ? was
        : next,
    );
    say?.(now, set);
    return next.end;
  }, []);
  const set = useCallback(
    (to: number) => {
      time.current = Math.min(1, Math.max(0, to));
      tell(false, true);
    },
    [tell],
  );
  useEffect(() => {
    if (!going) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const { play: job, pace: each } = latest.current;
      const gap = Math.min(80, now - last);
      last = now;
      const whole = job.unit === "act" ? job.total * each : AGAIN;
      const before = time.current * job.total;
      let after = before + (gap / whole) * job.total;
      const waits = !passed.current && before <= stopAt && after >= stopAt;
      if (waits) after = stopAt;
      time.current = Math.min(1, after / job.total);
      if (tell(waits, false)) return setGoing(false);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [going, stopAt, tell]);

  // Another job starts from its beginning; without motion it stands done.
  const running = run?.id;
  useLayoutEffect(() => {
    passed.current = false;
    set(reduced || running ? 1 : 0);
    setGoing(false);
  }, [reduced, running, set, subject]);
  useEffect(() => {
    if (near && !reduced && !running) setGoing(true);
  }, [near, reduced, running, subject]);
  // The same job, longer or shorter than it was: the moment stays the same.
  const was = useRef({ play, subject, running, live });
  useLayoutEffect(() => {
    const old = was.current;
    was.current = { play, subject, running, live };
    // The last that is heard of a real run is its end.
    if (live || (old.live && old.running === running)) set(1);
    else if (
      old.play !== play &&
      old.subject === subject &&
      old.running === running
    )
      set(
        // What stands done without motion stays done.
        reduced && time.current >= 1
          ? 1
          : (time.current * old.play.total) / play.total,
      );
  }, [live, play, reduced, running, set, subject]);

  const waits = run ? run.status === "waiting" : shown.gate && going;
  const stands = useRef(waits);
  stands.current = waits;
  const hand = useMemo(
    () => ({
      at: () => time.current,
      going: () => latest.current.going || latest.current.live,
      waits: () => stands.current,
    }),
    [],
  );
  return {
    ...{ shown, going, waits, live, slider, hand },
    /** Play or stop; from its end it starts over. */
    toggle() {
      if (shown.end) {
        passed.current = false;
        set(0);
      }
      setGoing(!going || shown.end);
    },
    /** To a moment of the job, 0 to 1; it stands there. */
    go(to: number) {
      setGoing(false);
      passed.current = to * play.total > stopAt;
      set(to);
    },
    /** Once more from a moment on; without motion it stands done. */
    again(from: number) {
      if (reduced) return;
      passed.current = from * play.total > stopAt;
      set(from);
      setGoing(true);
    },
    /** The reader has said yes: a rehearsal goes on from there. */
    pass() {
      passed.current = true;
      set(Math.max(time.current, (stopAt + 0.01) / play.total));
      setGoing(true);
    },
  };
}
