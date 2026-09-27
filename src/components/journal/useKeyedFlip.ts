import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { prefersReducedMotion } from "../../lib/motion";

interface Place {
  x: number;
  y: number;
}

interface Options {
  /** Above this many travelling items the change applies without travel. */
  budget?: number;
  /** Fade in items that were not there before (off when they own an entrance). */
  enter?: boolean;
}

// The --ease-standard and --motion-continuity tokens (polish.css). Web
// Animations cannot read custom properties, so they are repeated here.
const EASE_STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
const CONTINUITY = 340;
const DISCLOSE = 200;

/** The individual `translate` an element is displayed with right now. */
function displayedOffset(el: Element): Place {
  const [x = "0", y = "0"] = getComputedStyle(el).translate.split(" ");
  return { x: parseFloat(x) || 0, y: parseFloat(y) || 0 };
}

/**
 * Keyed FLIP in two dimensions, for direct children of `container` marked
 * `data-flip="<stable id>"` (the container must be their offset parent).
 * When `key` changes, every item that persists glides from where it was on
 * screen to its new place, so a card or row keeps its identity through a
 * filter, sort or change of measure. Items are matched by id, never by
 * position; new items fade in (or keep their own entrance), removed ones
 * leave at once because they are no longer part of the result.
 *
 * A change that arrives mid-glide starts from the displayed position, not
 * from where the previous glide was heading (latest target wins). Travel
 * uses the individual `translate` property, so hover and entrance
 * transforms still compose with it. Above `budget` travelling items, or
 * under reduced motion, the new layout simply applies; items that are off
 * screen at both ends snap too, since nobody can watch them move.
 */
export function useKeyedFlip(
  container: RefObject<HTMLElement | null>,
  key: string,
  { budget = 80, enter = false }: Options = {},
) {
  const layout = useRef(new Map<string, Place>());
  const owner = useRef<HTMLElement | null>(null);
  const running = useRef(new Map<string, Animation>());

  useLayoutEffect(() => {
    const root = container.current;
    const items = root
      ? [...root.querySelectorAll<HTMLElement>(":scope > [data-flip]")]
      : [];
    // Read everything on screen first, then cancel: one style pass, and no
    // glide is measured after another has already been dropped.
    const offsets = new Map<string, Place>();
    for (const [id, animation] of running.current) {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target?.isConnected) offsets.set(id, displayedOffset(target));
    }
    for (const animation of running.current.values()) animation.cancel();
    running.current.clear();
    const before = owner.current === root ? layout.current : new Map();
    const after = new Map(
      items.map((el) => [
        el.dataset.flip!,
        { x: el.offsetLeft, y: el.offsetTop },
      ]),
    );
    owner.current = root;
    layout.current = after;
    if (
      !root ||
      !before.size ||
      prefersReducedMotion() ||
      typeof root.animate !== "function"
    )
      return;

    const frame = root.getBoundingClientRect();
    const onScreen = (top: number, height: number) =>
      frame.top + top + height > 0 && frame.top + top < window.innerHeight;
    const travel: [HTMLElement, number, number][] = [];
    const entering: HTMLElement[] = [];
    for (const el of items) {
      const id = el.dataset.flip!;
      const from = before.get(id);
      const to = after.get(id)!;
      if (!from) {
        entering.push(el);
        continue;
      }
      const shown = offsets.get(id) ?? { x: 0, y: 0 };
      const dx = from.x + shown.x - to.x;
      const dy = from.y + shown.y - to.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      if (
        !onScreen(from.y + shown.y, el.offsetHeight) &&
        !onScreen(to.y, el.offsetHeight)
      )
        continue;
      travel.push([el, dx, dy]);
    }
    if (travel.length > budget) return;
    const track = (id: string, animation: Animation) => {
      running.current.set(id, animation);
      animation.onfinish = () => {
        if (running.current.get(id) === animation) running.current.delete(id);
      };
    };
    for (const [el, dx, dy] of travel)
      track(
        el.dataset.flip!,
        el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], {
          duration: CONTINUITY,
          easing: EASE_STANDARD,
        }),
      );
    if (enter && entering.length <= budget)
      for (const el of entering)
        track(
          el.dataset.flip!,
          el.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: DISCLOSE,
            easing: "ease-out",
          }),
        );
  }, [container, key, budget, enter]);

  // Layout can also change without a new key (a resize, fonts arriving);
  // keep the remembered places current so the next glide starts true.
  useEffect(() => {
    const root = container.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (owner.current !== root) return;
      for (const el of root.querySelectorAll<HTMLElement>(
        ":scope > [data-flip]",
      ))
        layout.current.set(el.dataset.flip!, {
          x: el.offsetLeft,
          y: el.offsetTop,
        });
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [container, key]);

  // Nothing keeps moving after the owner leaves.
  useEffect(() => {
    const animations = running.current;
    return () => {
      for (const animation of animations.values()) animation.cancel();
      animations.clear();
    };
  }, []);
}
