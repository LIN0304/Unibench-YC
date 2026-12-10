// Adapted from LIN0304/ray-blog app/cosmic-scale/motion/useMotionFrame.ts
// @42a3fb2 (same owner).
//
// Per-frame subscription to the cosmic clock, for canvas and DOM layers that
// must write through refs, never through setState per frame. `cb` receives
// the frame time in milliseconds and is called only while `active` is true:
// a layer passes false when it is off screen, hidden or settled, and under
// reduced motion, and the shared loop stops once nothing is active and the
// page is not scrolling. The callback runs in the scroll engine's loop,
// after the engine's own writes, so canvas and DOM share one tick.
import { useEffect, useRef } from "react";
import { subscribeFrame } from "./scrollEngine";

export function useMotionFrame(cb: (t: number) => void, active: boolean): void {
  const latest = useRef(cb);
  useEffect(() => {
    latest.current = cb;
  });
  useEffect(() => {
    if (!active) return;
    return subscribeFrame((t) => latest.current(t));
  }, [active]);
}
