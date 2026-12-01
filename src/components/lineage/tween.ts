/*
 * SVG marks move in data space (SPEC C-11): the old and the new layout are
 * pure functions, so a mark that changes place tweens its transform in user
 * units from the layout delta, with no DOM read. Added marks fade in, removed
 * marks fade out; a regroup that moves more than `limit` marks swaps at once
 * (a reader cannot follow a hundred marks at a time). The CSS that plays a
 * plan (steps(6) over at most 340 ms) lives in lineage-view.css and is off
 * under reduced motion.
 */

export interface Placed {
  x: number;
  y: number;
}

export interface TweenPlan {
  /** True when too many marks move to follow: the new places show at once. */
  swap: boolean;
  /** Per mark that moved: where it starts, relative to its new place (user units). */
  moved: Map<string, { dx: number; dy: number }>;
  added: Set<string>;
  removed: Set<string>;
}

/** Marks that move less than this (user units) are treated as still. */
const STILL = 0.5;

export function planTween(
  before: Map<string, Placed>,
  after: Map<string, Placed>,
  limit = 100,
): TweenPlan {
  const moved = new Map<string, { dx: number; dy: number }>();
  const added = new Set<string>();
  const removed = new Set<string>();
  for (const [id, to] of after) {
    const from = before.get(id);
    if (!from) {
      added.add(id);
      continue;
    }
    const dx = from.x - to.x,
      dy = from.y - to.y;
    if (Math.abs(dx) > STILL || Math.abs(dy) > STILL) moved.set(id, { dx, dy });
  }
  for (const id of before.keys()) if (!after.has(id)) removed.add(id);
  return { swap: moved.size > limit, moved, added, removed };
}

/** The inline style that starts a moved mark at its old place (the CSS plays it to zero). */
export function tweenStyle(
  plan: TweenPlan | null,
  id: string,
): Record<string, string> | undefined {
  if (!plan || plan.swap) return undefined;
  const delta = plan.moved.get(id);
  if (!delta) return undefined;
  return { "--tx": `${delta.dx}px`, "--ty": `${delta.dy}px` };
}
