/*
 * Per-frame subscription to the cosmic clock, for canvas and DOM layers that
 * must write through refs, never through setState per frame.
 *
 * U0 contract stub. U1 implements it (adapted from LIN0304/ray-blog
 * app/cosmic-scale/motion/useMotionFrame.ts @42a3fb2, same owner) and must
 * keep this signature: `cb` receives the frame time in milliseconds and is
 * called only while `active` is true (a layer passes false when it is off
 * screen, hidden or settled, and under reduced motion).
 */
export function useMotionFrame(cb: (t: number) => void, active: boolean): void {
  void cb;
  void active;
}
