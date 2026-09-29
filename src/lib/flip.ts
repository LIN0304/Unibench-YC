import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { motionToken, prefersReducedMotion } from "./motion";

/*
 * Keyed FLIP: the one primitive behind every list, grid and table whose
 * items keep their identity through a filter, sort or change of measure.
 * Items are matched by id, never by position. When `key` changes, an item
 * that stays glides from where it is drawn to its new place, one that
 * arrives fades in where it lands, and one that left is simply gone. Only
 * the item moves: the bars and values inside it never travel with it.
 * Reduced motion (either source) and a first placement apply the new
 * layout at once, as does a hidden tab or an undrawn list for a list that
 * can change unseen (`onlyWhenShown`). The pure parts come first, so they
 * can be tested without a browser.
 */

export interface Point {
  x: number;
  y: number;
}

/** Where keyed items were laid out, and how far their container was scrolled. */
export interface Layout {
  items: Map<string, Point>;
  scroll: Point;
}

/** How far an interrupted item is drawn from its layout place, and its opacity. */
export interface Shown extends Point {
  opacity: number;
}

/** One item's motion for a change: arrive, or glide in from an offset. */
export type FlipStep =
  | { id: string; enter: true }
  | { id: string; dx: number; dy: number; opacity?: number };

/** A keyed item: its id, the element measured, and what moves with it. */
export interface FlipItem {
  id: string;
  el: HTMLElement;
  /** Every element that travels with the item (default: `el` alone). */
  moving?: () => Iterable<HTMLElement>;
}

export interface FlipTiming {
  /** Milliseconds, or a duration token such as "--motion-continuity". */
  duration?: number | string;
  /** An easing, or an easing token such as "--ease-standard". */
  easing?: string;
}

export interface FlipOptions {
  /** The keyed items (default: direct children marked `data-flip`). */
  items?: (root: HTMLElement) => FlipItem[];
  /**
   * "offset" (default) reads layout places, which transforms never move;
   * "rect" reads sub-pixel boxes, for table columns whose fractional widths
   * would otherwise leave a half-pixel step.
   */
  measure?: "offset" | "rect";
  /** Which way items travel; a move along the other axis is ignored. */
  axis?: "x" | "y" | "xy";
  /**
   * `transform` (default) replaces the item's own transform while it
   * glides; the individual `translate` composes with hover and entrance
   * transforms instead.
   */
  property?: "transform" | "translate";
  /** Default: --motion-continuity on --ease-standard. */
  glide?: FlipTiming;
  /** Default: a fade over --motion-disclose on --ease-enter; false: none. */
  enter?: (FlipTiming & { keyframes?: Keyframe[] }) | false;
  /**
   * Latest target wins (default): a change cancels the glides in flight,
   * starts each item from where it is drawn, and resizes and scrolling keep
   * the remembered places true. `false` starts from the last laid-out place
   * and lets running motion finish underneath, even once the owner leaves.
   */
  retarget?: boolean;
  /**
   * Keep all the motion a change started until the next change (or the
   * owner leaving) cancels it, settled or not. By default each item's
   * motion is let go as it settles, so nothing holds on to a settled or
   * removed item. Nothing drawn differs; Model scores and the Compare
   * columns keep the lifecycle they have always had.
   */
  holdChange?: boolean;
  /**
   * Stay still while the list cannot be seen: in a hidden tab, or in an
   * undrawn panel (a hidden tab panel), where every place reads zero. For
   * lists that change without the reader, as data arrives; the others only
   * change under the reader's hand, on screen.
   */
  onlyWhenShown?: boolean;
  /** A glide also finishes an interrupted fade from the opacity on screen. */
  carryOpacity?: boolean;
  /** Above this many items the change applies without motion (bounded work). */
  maxItems?: number;
  /**
   * Only items seen moving travel (off screen at both ends they snap), and
   * above this many travelling or arriving items the change applies at once.
   */
  maxMoving?: number;
  /**
   * Remember the layout after every render, not only when `key` changes:
   * other renders (an expanded row, a poll) can move items too.
   */
  everyRender?: boolean;
}

/**
 * What each item does when the layout changes from `before` to `after`, in
 * the order of `after` (with `maxMoving`, the glides first and then the
 * arrivals, each within the budget). Offsets are in the container's
 * visible frame (its scroll taken out) and start from where an interrupted
 * item is drawn (`shown`), not from where its last glide was heading.
 * `seen` tells whether an item is on screen at either end, for `maxMoving`.
 */
export function planFlip(
  before: Layout,
  after: Layout,
  shown: ReadonlyMap<string, Shown> = new Map(),
  {
    axis = "xy",
    carryOpacity = false,
    maxItems = Infinity,
    maxMoving = Infinity,
    seen,
  }: FlipOptions & {
    seen?: (id: string, from: number, to: number) => boolean;
  } = {},
): FlipStep[] {
  if (!before.items.size || after.items.size > maxItems) return [];
  const steps: FlipStep[] = [];
  let moving = 0;
  let entering = 0;
  for (const [id, to] of after.items) {
    const from = before.items.get(id);
    if (!from) {
      steps.push({ id, enter: true });
      entering++;
      continue;
    }
    const drawn = shown.get(id);
    const top = from.y - before.scroll.y + (drawn?.y ?? 0);
    const toTop = to.y - after.scroll.y;
    const dx =
      axis === "y"
        ? 0
        : from.x - before.scroll.x + (drawn?.x ?? 0) - (to.x - after.scroll.x);
    const dy = axis === "x" ? 0 : top - toTop;
    const fading = carryOpacity && drawn !== undefined && drawn.opacity < 0.99;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !fading) continue;
    if (seen && !seen(id, top, toTop)) continue;
    steps.push(
      carryOpacity
        ? { id, dx, dy, opacity: fading ? drawn.opacity : 1 }
        : { id, dx, dy },
    );
    moving++;
  }
  if (moving > maxMoving) return [];
  if (maxMoving === Infinity) return steps;
  // A budgeted list settles its travellers first, then fits the arrivals.
  const glides = steps.filter((step) => !("enter" in step));
  return entering > maxMoving
    ? glides
    : [...glides, ...steps.filter((step) => "enter" in step)];
}

/** The keyframes of a glide, in the form of the property and axis it uses. */
export function glideKeyframes(
  { dx, dy, opacity }: { dx: number; dy: number; opacity?: number },
  property: FlipOptions["property"] = "transform",
  axis: FlipOptions["axis"] = "xy",
): Keyframe[] {
  const [from, to]: Keyframe[] =
    property === "translate"
      ? [{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }]
      : [
          {
            transform:
              axis === "x"
                ? `translateX(${dx}px)`
                : axis === "y"
                  ? `translateY(${dy}px)`
                  : `translate(${dx}px, ${dy}px)`,
          },
          { transform: "none" },
        ];
  if (opacity !== undefined) {
    from.opacity = opacity;
    to.opacity = 1;
  }
  return [from, to];
}

/** The offset a computed `transform` (always "none" or a matrix) applies. */
export function transformShift(value: string): Point {
  const matrix = /^matrix(3d)?\((.*)\)$/.exec(value);
  if (!matrix) return { x: 0, y: 0 };
  const v = matrix[2].split(",").map(Number.parseFloat);
  return matrix[1] ? { x: v[12], y: v[13] } : { x: v[4], y: v[5] };
}

/** The offset a computed `translate` ("none" or "x [y [z]]") applies. */
export function translateShift(value: string): Point {
  const [x = "0", y = "0"] = value.split(" ");
  return { x: Number.parseFloat(x) || 0, y: Number.parseFloat(y) || 0 };
}

// The motion tokens in polish.css, for the moment before styles load.
const TOKENS: Record<string, string> = {
  "--motion-disclose": "200ms",
  "--motion-continuity": "340ms",
  "--ease-standard": "cubic-bezier(0.2, 0, 0, 1)",
  "--ease-enter": "cubic-bezier(0.05, 0.7, 0.1, 1)",
  "--ease-out": "cubic-bezier(0.22, 1, 0.36, 1)",
};

/** Resolves tokens through `read`; plain values pass through. */
export function resolveTiming(
  { duration = "--motion-continuity", easing = "--ease-standard" }: FlipTiming,
  read = (_token: string, fallback: string) => fallback,
) {
  const value = (v: string | number) =>
    typeof v === "string" && v.startsWith("--") ? read(v, TOKENS[v] ?? "") : v;
  return {
    duration: Number.parseFloat(String(value(duration))),
    easing: String(value(easing)),
  };
}

/* ---- The hook ---------------------------------------------------------- */

/** Direct children of the container keyed by `attribute`. */
export const keyedChildren =
  (attribute: string) =>
  (root: HTMLElement): FlipItem[] =>
    [...root.querySelectorAll<HTMLElement>(`:scope > [${attribute}]`)].map(
      (el) => ({ id: el.getAttribute(attribute)!, el }),
    );

const flipChildren = keyedChildren("data-flip");
const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];
const NOWHERE: Layout = { items: new Map(), scroll: { x: 0, y: 0 } };

interface FlipState {
  /** The key the layout belongs to (undefined before the first). */
  key?: string;
  /** The container the layout was measured in. */
  root: HTMLElement | null;
  layout: Layout;
  /** The glides and fades of the last change still held, by item. */
  running: Map<string, { el: HTMLElement; animations: Animation[] }>;
  options: FlipOptions;
}

/** Where `el` sits in the container's content (its scroll added back). */
function place(el: HTMLElement, root: HTMLElement, frame: DOMRect | null) {
  if (!frame) return { x: el.offsetLeft, y: el.offsetTop };
  const box = el.getBoundingClientRect();
  return {
    x: box.left - frame.left + root.scrollLeft,
    y: box.top - frame.top + root.scrollTop,
  };
}

function measure(root: HTMLElement, options: FlipOptions) {
  const items = (options.items ?? flipChildren)(root);
  const frame =
    options.measure === "rect" ? root.getBoundingClientRect() : null;
  const layout: Layout = {
    items: new Map(items.map((item) => [item.id, place(item.el, root, frame)])),
    scroll: { x: root.scrollLeft, y: root.scrollTop },
  };
  return { items, layout };
}

const running = (animations: Animation[]) =>
  animations.some((animation) => animation.playState === "running");

/**
 * Where each interrupted item is drawn now, read before anything is
 * cancelled so every write follows every read. With "rect" this is the
 * drawn place itself; the offset is taken once the new layout is known.
 */
function readShown(state: FlipState, root: HTMLElement | null) {
  const { measure: kind, property, carryOpacity } = state.options;
  const shown = new Map<string, Shown>();
  const frame = kind === "rect" && root ? root.getBoundingClientRect() : null;
  for (const [id, { el, animations }] of state.running) {
    if (!el.isConnected || !running(animations)) continue;
    if (kind === "rect") {
      if (root) shown.set(id, { ...place(el, root, frame), opacity: 1 });
      continue;
    }
    const style = getComputedStyle(el);
    shown.set(id, {
      ...(property === "translate"
        ? translateShift(style.translate)
        : transformShift(style.transform)),
      opacity: carryOpacity ? Number.parseFloat(style.opacity) || 0 : 1,
    });
  }
  return shown;
}

function stop(state: FlipState) {
  for (const { animations } of state.running.values())
    for (const animation of animations) animation.cancel();
  state.running.clear();
}

function commit(
  state: FlipState,
  root: HTMLElement | null,
  key: string,
  options: FlipOptions,
) {
  state.options = options;
  const changed = key !== state.key;
  if (!changed && !options.everyRender) return;
  const retarget = options.retarget !== false;
  // A layout belongs to the container it was measured in: a new one (a
  // grid that replaced the front page, a tab come back) is a first placement.
  const before = state.root === root ? state.layout : NOWHERE;
  let shown = new Map<string, Shown>();
  if (changed && retarget) {
    shown = readShown(state, root);
    // Stale glides never finish on top of the new layout.
    stop(state);
  }
  const current = root ? measure(root, options) : null;
  state.root = root;
  state.key = key;
  state.layout = current?.layout ?? NOWHERE;
  if (
    !changed ||
    !root ||
    !current ||
    prefersReducedMotion() ||
    // A hidden tab or an undrawn list (a hidden tab panel) shows nothing.
    (options.onlyWhenShown &&
      (document.hidden || !root.getClientRects().length)) ||
    typeof root.animate !== "function"
  )
    return;
  if (options.measure === "rect")
    for (const [id, drawn] of shown) {
      const laid = current.layout.items.get(id);
      if (laid)
        shown.set(id, { x: drawn.x - laid.x, y: drawn.y - laid.y, opacity: 1 });
    }
  const byId = new Map(current.items.map((item) => [item.id, item]));
  const frame =
    options.maxMoving === undefined ? null : root.getBoundingClientRect();
  const steps = planFlip(before, current.layout, shown, {
    ...options,
    seen: (id, from, to) => {
      if (!frame) return true;
      const height = byId.get(id)!.el.offsetHeight;
      const onScreen = (top: number) =>
        frame.top + top + height > 0 && frame.top + top < window.innerHeight;
      return onScreen(from) || onScreen(to);
    },
  });
  if (!steps.length) return;
  const glide = resolveTiming(options.glide ?? {}, motionToken);
  const enter =
    options.enter === false
      ? null
      : {
          keyframes: options.enter?.keyframes ?? FADE,
          timing: resolveTiming(
            {
              duration: "--motion-disclose",
              easing: "--ease-enter",
              ...options.enter,
            },
            motionToken,
          ),
        };
  for (const step of steps) {
    const item = byId.get(step.id)!;
    const motion =
      "enter" in step
        ? enter
        : {
            keyframes: glideKeyframes(step, options.property, options.axis),
            timing: glide,
          };
    if (!motion) continue;
    for (const el of item.moving?.() ?? [item.el]) {
      const animation = el.animate(motion.keyframes, motion.timing);
      // Only a list that retargets needs its motion back at the next change.
      if (!retarget) continue;
      const entry = state.running.get(item.id) ?? {
        el: item.el,
        animations: [],
      };
      entry.animations.push(animation);
      state.running.set(item.id, entry);
      if (!options.holdChange)
        animation.onfinish = () => {
          if (
            state.running.get(item.id) === entry &&
            !running(entry.animations)
          )
            state.running.delete(item.id);
        };
    }
  }
}

/**
 * Keeps the remembered layout true between changes: a resize can rewrap
 * items and scrolling the container moves them, both without a render.
 * With "rect" a container mid-glide is not laid out where it is drawn, so
 * it is left alone until it settles.
 */
function follow(state: FlipState) {
  const root = state.root;
  if (!root || state.options.retarget === false) return;
  const onScroll = () => {
    if (state.root === root)
      state.layout = {
        items: state.layout.items,
        scroll: { x: root.scrollLeft, y: root.scrollTop },
      };
  };
  root.addEventListener("scroll", onScroll, { passive: true });
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (state.root !== root) return;
          if (
            state.options.measure === "rect" &&
            [...state.running.values()].some((item) => running(item.animations))
          )
            return;
          state.layout = measure(root, state.options).layout;
        });
  observer?.observe(root);
  return () => {
    root.removeEventListener("scroll", onScroll);
    observer?.disconnect();
  };
}

/**
 * FLIP-animates the keyed items of `container` whenever `key` changes (see
 * the top of this file). The container must be the items' offset parent
 * (position: relative) unless `measure` is "rect".
 */
export function useFlip(
  container: RefObject<HTMLElement | null>,
  key: string,
  options: FlipOptions = {},
) {
  const ref = useRef<FlipState | null>(null);
  const state = (ref.current ??= {
    root: null,
    layout: NOWHERE,
    running: new Map(),
    options,
  });
  useLayoutEffect(() => commit(state, container.current, key, options));
  useEffect(() => follow(state), [state, key]);
  // Motion still under way stops with its owner. A list that does not
  // retarget never holds its motion, so its last glides finish on the rows
  // it leaves behind.
  useEffect(() => () => stop(state), [state]);
}

/**
 * Rows of a small chart that glide from their last resting place, slower
 * and on --ease-out, and rise in when they arrive; a change made mid-glide
 * lets the running motion finish underneath, and so does the chart leaving
 * (Capability coverage, the Compare mention chart).
 */
export const SETTLING_ROWS: FlipOptions = {
  axis: "y",
  retarget: false,
  glide: { duration: 460, easing: "--ease-out" },
  enter: {
    duration: 320,
    easing: "--ease-out",
    keyframes: [
      { opacity: 0, transform: "translateY(8px)" },
      { opacity: 1, transform: "none" },
    ],
  },
};

/**
 * Directory rows keyed by `data-row-key` (research records, Live prices and
 * sources). They may wrap into two columns and scroll in their own box; an
 * interrupted arrival keeps fading as it glides; at most 80 rows move. Data
 * can arrive while the list is out of sight, so it stays still there.
 */
export const DIRECTORY_ROWS: FlipOptions = {
  items: keyedChildren("data-row-key"),
  carryOpacity: true,
  everyRender: true,
  maxItems: 80,
  onlyWhenShown: true,
};
