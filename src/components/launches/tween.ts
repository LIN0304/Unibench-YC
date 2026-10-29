/*
 * SVG marks move in data space (SPEC §2.4 C-11). Two timeline layouts are
 * pure functions of the data, so when a toggle moves a mark, its offset is
 * the difference of two computed anchors: no DOM read, no FLIP measure.
 * A mark that moved glides back from its old place in steps(6) over at most
 * 340ms (--motion-continuity); a new mark fades in steps(3); a regroup that
 * moves more than 100 marks swaps at once. Reduced motion (either source)
 * swaps at once.
 */

import { prefersReducedMotion } from "../../lib/motion";

export type Anchor = { x: number; y: number };

/** Marks that moved more than this swap at once instead of gliding. */
export const MAX_MOVING = 100;
export const GLIDE_MS = 340;
export const FADE_MS = 200;

/** Which keys glide (with their offsets) and which arrive, from two layouts. */
export function planTween(
  before: ReadonlyMap<string, Anchor>,
  after: ReadonlyMap<string, Anchor>,
): { moving: { key: string; dx: number; dy: number }[]; arriving: string[] } {
  const moving: { key: string; dx: number; dy: number }[] = [];
  const arriving: string[] = [];
  for (const [key, to] of after) {
    const from = before.get(key);
    if (!from) {
      arriving.push(key);
      continue;
    }
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) moving.push({ key, dx, dy });
  }
  return { moving, arriving };
}

/**
 * Plays the change on the marks' bodies (the inner group that carries no
 * position of its own; the outer group is placed by its transform
 * attribute). Returns a function that cancels whatever is still running.
 */
export function playTween(
  before: ReadonlyMap<string, Anchor>,
  after: ReadonlyMap<string, Anchor>,
  bodies: ReadonlyMap<string, Element>,
): () => void {
  if (prefersReducedMotion() || !before.size) return () => undefined;
  const { moving, arriving } = planTween(before, after);
  if (moving.length > MAX_MOVING) return () => undefined;
  const running: Animation[] = [];
  for (const { key, dx, dy } of moving) {
    const body = bodies.get(key);
    if (!body || typeof body.animate !== "function") continue;
    running.push(
      body.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)` },
          { transform: "translate(0px, 0px)" },
        ],
        { duration: GLIDE_MS, easing: "steps(6, end)" },
      ),
    );
  }
  for (const key of arriving) {
    const body = bodies.get(key);
    if (!body || typeof body.animate !== "function") continue;
    running.push(
      body.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: FADE_MS,
        easing: "steps(3, end)",
      }),
    );
  }
  return () => running.forEach((animation) => animation.cancel());
}
