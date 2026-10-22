/*
 * The cosmic scroll engine (docs/COSMIC.md §2.4.1): one requestAnimationFrame
 * loop that writes --enter, --p, --exit, --vel, --travel, --scroll and
 * --speed for the views, never a layout property, and stops scheduling
 * frames after 200ms without scroll.
 *
 * U0 contract stub. U1 implements it (adapted from LIN0304/ray-blog
 * app/cosmic-scale/motion/scrollEngine.ts @42a3fb2, same owner) and must
 * keep these two signatures, which U2's backdrop compiles against in the
 * same wave. Until then nothing is subscribed and nothing moves, which is
 * exactly the settled frame reduced motion shows.
 */

/** One scroll sample: position, velocity, normalised speed, page progress. */
export type ScrollSample = {
  y: number;
  vel: number;
  speed: number;
  progress: number;
};

/** Calls `cb` on each engine frame; returns the unsubscribe function. */
export function subscribeScroll(cb: (s: ScrollSample) => void): () => void {
  void cb;
  return () => undefined;
}

/** Mounts the engine for the current view (once, in the shell). */
export function useScrollEngine(): void {}
