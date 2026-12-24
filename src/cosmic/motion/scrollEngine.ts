// Adapted from LIN0304/ray-blog app/cosmic-scale/motion/scrollEngine.ts
// @42a3fb2 (same owner). The reference engine drives a pinned chapter story;
// UniBench's data views keep normal scrolling (no sticky chapters), so this
// keeps its contract, clock and write discipline and drops the story parts
// (pan, pages, chapter hand-off, focus reveal).
//
// The cosmic scroll engine (docs/COSMIC.md §2.4.1): one requestAnimationFrame
// loop turns the scroll position into CSS custom properties, so headings,
// the page fuse and the strain band move continuously with the reader and
// scrub backwards when the reader does. It never writes a layout property:
// only custom properties and one data attribute, each written only when its
// quantised value changes, so a resting page writes nothing.
//
//   [data-cs-scene], [data-cs-heading]
//     --enter 0..1  the element's top travelling from the viewport bottom
//                   to the viewport top
//     --p     0..1  the element's own read: its top at the viewport bottom
//                   is 0, its bottom at 40% of the viewport height is 1
//                   (a heading's progress underline)
//     --exit  0..1  its bottom travelling from mid-viewport to the top
//     --vel  -1..1  smoothed scroll velocity, 2 decimals, held at 0 inside
//                   a ±0.02 dead zone so the tail after a stop ends
//     --speed 0..1  |--vel|
//   [data-scroll-reveal]   --travel 0..1, the block's whole time on screen,
//                          in 1/128 steps
//   [data-cs-fuse]         --scroll 0..1, page progress
//   [data-cs-speed]        --vel and --speed (the strain band)
//
// --speed is written on the elements that read it, not on :root as the
// spec's table says: a custom property changed on the root restyles every
// element of the page on every frame, which on the catalog (527 rows plus
// the map) cost a full style recalc per scroll frame. Nothing outside these
// elements reads it.
//
// Off-screen targets (wholly outside -0.25..1.25 viewports) carry data-idle
// and are skipped; the flag is written only when it flips. With no scroll
// for 200ms the engine stops scheduling frames and settles velocity to 0.
// Under reduced motion (system or the dashboard switch) every motion value
// is pinned at its settled frame (--enter 1, --p 1, --exit 0, --vel 0,
// --speed 0); the page fuse and progress still follow the scroll, because
// they are readouts of where the reader is, not motion.
//
// One clock: the frame subscribers of useMotionFrame (the backdrop, the
// trail) run in this same loop, after the engine's writes, so canvas and
// DOM move on one tick.

import { useEffect } from "react";
import { reducedMotionQuery } from "../../lib/motion";

/** One scroll sample: position, velocity, normalised speed, page progress. */
export type ScrollSample = {
  y: number;
  vel: number;
  speed: number;
  progress: number;
};

const TARGETS =
  "[data-cs-scene], [data-cs-heading], [data-scroll-reveal], [data-cs-fuse], [data-cs-speed]";
const IDLE_ABOVE = -0.25;
const IDLE_BELOW = 1.25;
const STOP_AFTER_MS = 200;
const VEL_SMOOTH = 0.16;
const VEL_DEAD_ZONE = 0.02;
/** Scroll speed (px per ms) that reads as full velocity. */
const VEL_FULL = 4;
const TRAVEL_STEPS = 128;

type Target = {
  el: HTMLElement;
  kind: "scene" | "reveal" | "fuse" | "speed";
  /** Document offset of the top and the height, cached on refresh. */
  top: number;
  height: number;
  idle: boolean;
  /** Last written strings, so a write happens only on change. */
  written: Record<string, string>;
};

const sample: ScrollSample = { y: 0, vel: 0, speed: 0, progress: 0 };
const scrollSubscribers = new Set<(s: ScrollSample) => void>();
const frameSubscribers = new Set<(t: number) => void>();
let targets: Target[] = [];
let frame = 0;
let lastScrollAt = 0;
let lastY = 0;
let lastT = 0;
let viewHeight = 0;
let maxScroll = 0;
let stale = true;
let mounted = 0;
let reduced = false;
let query: ReturnType<typeof reducedMotionQuery> | null = null;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function write(target: Target, name: string, value: string) {
  if (target.written[name] === value) return;
  target.written[name] = value;
  target.el.style.setProperty(name, value);
}

/** Re-reads the targets and their geometry: on wake, resize and view change. */
function refresh() {
  stale = false;
  viewHeight = window.innerHeight || 1;
  maxScroll = Math.max(
    0,
    document.documentElement.scrollHeight - viewHeight,
  );
  const y = window.scrollY;
  const previous = new Map(targets.map((t) => [t.el, t]));
  targets = [...document.querySelectorAll<HTMLElement>(TARGETS)].map((el) => {
    const box = el.getBoundingClientRect();
    const kind: Target["kind"] = el.hasAttribute("data-cs-fuse")
      ? "fuse"
      : el.hasAttribute("data-cs-speed")
        ? "speed"
        : el.hasAttribute("data-scroll-reveal")
          ? "reveal"
          : "scene";
    const old = previous.get(el);
    // A fixed element (the fuse, the strain band) has no document offset.
    return {
      el,
      kind,
      top: box.top + y,
      height: box.height,
      idle: old?.idle ?? false,
      written: old?.written ?? {},
    };
  });
}

function step(t: number) {
  frame = 0;
  // Frame subscribers may run before the shell mounts the engine (a test
  // harness); they get the clock, and the engine's own writes wait.
  if (!mounted) {
    for (const cb of frameSubscribers) cb(t);
    if (frameSubscribers.size) schedule();
    return;
  }
  if (stale) refresh();
  const y = window.scrollY;
  const dt = lastT ? Math.max(1, t - lastT) : 16;
  lastT = t;
  // Velocity: px per ms against a full-scale speed, smoothed and held at 0
  // inside the dead zone. Pinned to 0 under reduced motion.
  const raw = reduced ? 0 : Math.max(-1, Math.min(1, (y - lastY) / dt / VEL_FULL));
  lastY = y;
  const settling = t - lastScrollAt > STOP_AFTER_MS;
  // 200ms without scroll is a stop: velocity settles to 0 at once.
  const vel =
    reduced || settling ? 0 : sample.vel + (raw - sample.vel) * VEL_SMOOTH;
  sample.y = y;
  sample.vel = vel;
  sample.speed = Math.abs(vel);
  sample.progress = maxScroll > 8 ? clamp01(y / maxScroll) : 0;
  const shownVel = Math.abs(vel) < VEL_DEAD_ZONE ? "0" : vel.toFixed(2);
  const shownSpeed = Math.abs(vel) < VEL_DEAD_ZONE ? "0" : sample.speed.toFixed(2);

  for (const target of targets) {
    if (target.kind === "fuse") {
      write(target, "--scroll", sample.progress.toFixed(4));
      continue;
    }
    if (target.kind === "speed") {
      write(target, "--vel", shownVel);
      write(target, "--speed", shownSpeed);
      continue;
    }
    const top = target.top - y;
    const bottom = top + target.height;
    const idle =
      bottom < IDLE_ABOVE * viewHeight || top > IDLE_BELOW * viewHeight;
    if (idle !== target.idle) {
      target.idle = idle;
      target.el.toggleAttribute("data-idle", idle);
    }
    if (idle) continue;
    if (target.kind === "reveal") {
      const travel = reduced
        ? 1
        : Math.round(
            clamp01((viewHeight - top) / (viewHeight + target.height)) *
              TRAVEL_STEPS,
          ) / TRAVEL_STEPS;
      write(target, "--travel", String(travel));
      continue;
    }
    if (reduced) {
      write(target, "--enter", "1");
      write(target, "--p", "1");
      write(target, "--exit", "0");
      write(target, "--vel", "0");
      write(target, "--speed", "0");
      continue;
    }
    const enter = clamp01((viewHeight - top) / viewHeight);
    const read = clamp01(
      (viewHeight - top) / (target.height + viewHeight * 0.6),
    );
    const exit = clamp01((viewHeight * 0.5 - bottom) / (viewHeight * 0.5));
    write(target, "--enter", enter.toFixed(3));
    write(target, "--p", read.toFixed(3));
    write(target, "--exit", exit.toFixed(3));
    write(target, "--vel", shownVel);
    write(target, "--speed", shownSpeed);
  }

  for (const cb of scrollSubscribers) cb(sample);
  for (const cb of frameSubscribers) cb(t);

  // Keep ticking while the reader scrolls or a frame subscriber is active;
  // otherwise stop (the settling frame above already wrote velocity 0).
  if (!settling || frameSubscribers.size) schedule();
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(step);
}

const onScroll = () => {
  lastScrollAt = performance.now();
  schedule();
};
const onResize = () => {
  stale = true;
  lastScrollAt = performance.now();
  schedule();
};
const onMotionChange = () => {
  reduced = Boolean(query?.matches);
  // Every target rewrites its settled or live values on the next frame.
  for (const target of targets) target.written = {};
  onResize();
};

let resize: ResizeObserver | null = null;

function start() {
  query = reducedMotionQuery();
  reduced = query.matches;
  query.addEventListener("change", onMotionChange);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  // The page's height changes when a view swaps or data arrives: re-read
  // the targets and their offsets then, not on every frame.
  resize = new ResizeObserver(onResize);
  resize.observe(document.body);
  onResize();
}

function stop() {
  query?.removeEventListener("change", onMotionChange);
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", onResize);
  resize?.disconnect();
  resize = null;
  cancelAnimationFrame(frame);
  frame = 0;
  targets = [];
}

/**
 * Re-reads the engine's targets on the next frame. A view that mounts new
 * headings without changing the page's height calls this once.
 */
export function kickScroll(): void {
  onResize();
}

/** The latest sample, without subscribing (a readout's first paint). */
export function readScroll(): Readonly<ScrollSample> {
  return sample;
}

/** Calls `cb` on each engine frame; returns the unsubscribe function. */
export function subscribeScroll(cb: (s: ScrollSample) => void): () => void {
  scrollSubscribers.add(cb);
  cb(sample);
  return () => {
    scrollSubscribers.delete(cb);
  };
}

/** Frame clock shared with useMotionFrame: one loop for DOM and canvas. */
export function subscribeFrame(cb: (t: number) => void): () => void {
  frameSubscribers.add(cb);
  schedule();
  return () => {
    frameSubscribers.delete(cb);
  };
}

/** Mounts the engine for the current view (once, in the shell). */
export function useScrollEngine(): void {
  useEngineEffect();
}

function useEngineEffect() {
  useEffect(() => {
    mounted += 1;
    if (mounted === 1) start();
    return () => {
      mounted -= 1;
      if (mounted === 0) stop();
    };
  }, []);
}
