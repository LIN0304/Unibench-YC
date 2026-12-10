import { useEffect } from "react";
import type { RefObject } from "react";
import { prefersReducedMotion } from "../lib/motion";
import { hashIndex01, hashString01 } from "./hash01";
import { decodeFrame, scrambleFrame } from "./scramble";

/** 640ms at a 48ms tick: at most 14 frames (docs/COSMIC.md, --cs-decode). */
export const DECODE_MS = 640;
export const DECODE_TICK_MS = 48;
const SEEN_KEY = "unibench-decoded";

function seen(): Set<string> {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SEEN_KEY) || "[]");
    return new Set(
      Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : [],
    );
  } catch {
    return new Set();
  }
}
function remember(key: string) {
  const set = seen();
  set.add(key);
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...set]));
  } catch {
    /* Without storage the title simply decodes again next visit. */
  }
}

/** True while a document view transition is animating (its pseudo-elements). */
function viewTransitionRunning(): boolean {
  return document
    .getAnimations()
    .some((a) =>
      (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
        "::view-transition",
      ),
    );
}

/**
 * The heading decode (D-24): the title resolves out of glyph noise, left to
 * right, in 640ms. The heading's text node never changes: while the decode
 * plays, the element carries data-decode-frame (an attribute, so React's
 * className never fights it); its own glyphs are then painted transparent
 * and an ::after overlay shows the frame as pseudo-content with empty
 * alternative text. textContent, innerText and
 * the accessible name (the caller keeps aria-label equal to the title)
 * stay the title at every instant.
 *
 * `key` names the arrival: with `once: "session"` (data views) a key
 * decodes on its first arrival per browser session and never again; with
 * `once: "always"` (story heroes) every arrival decodes. Nothing runs under
 * reduced motion, and the frames are a pure function of the title and the
 * tick (no Math.random), so a replay is identical.
 */
export function useDecode(
  ref: RefObject<HTMLElement | null>,
  title: string,
  key: string,
  { once = "session" }: { once?: "session" | "always" } = {},
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !title || prefersReducedMotion()) return;
    if (once === "session") {
      if (seen().has(key)) return;
      remember(key);
    }
    const seed = Math.floor(hashString01(title) * 1e6);
    let draw = 0;
    const rng = () => hashIndex01(seed + draw++);
    // Time, not ticks, drives the frames: on a busy main thread (a view
    // mounting) ticks arrive late, and the decode still ends on time.
    let start = 0;
    let timer = 0;
    let wait = 0;
    const clear = () => el.removeAttribute("data-decode-frame");
    const frame = () => {
      const t = (performance.now() - start) / DECODE_MS;
      if (t >= 1) {
        window.clearInterval(timer);
        clear();
        return;
      }
      el.setAttribute("data-decode-frame", decodeFrame(title, t, rng));
    };
    // The title arrives as glyph noise and starts resolving once the page's
    // view transition has ended. The title is a named part of that
    // transition, and its live snapshot is redrawn on every change, so
    // ticking during the flight cost a 50ms task on each arrival.
    el.setAttribute("data-decode-frame", decodeFrame(title, 0, rng));
    const begin = () => {
      if (viewTransitionRunning()) {
        wait = requestAnimationFrame(begin);
        return;
      }
      start = performance.now();
      timer = window.setInterval(frame, DECODE_TICK_MS);
    };
    begin();
    return () => {
      cancelAnimationFrame(wait);
      window.clearInterval(timer);
      clear();
    };
  }, [ref, title, key, once]);
}

/** 360ms at a 36ms tick (--cs-scramble). */
export const SCRAMBLE_MS = 360;
export const SCRAMBLE_TICK_MS = 36;

/**
 * Hover and focus scramble for chrome labels marked [data-scramble] inside
 * `root` (rail and palette group heads only, §2.4.3). Like the decode it
 * never touches the label's text: the frames play through
 * data-scramble-frame and an ::after overlay, and the label's own glyphs
 * are transparent meanwhile. Never on values or names in data.
 */
export function useScramble(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const running = new Map<Element, number>();
    const play = (event: Event) => {
      if (prefersReducedMotion()) return;
      const el = (event.target as Element | null)?.closest?.("[data-scramble]");
      if (!el || !host.contains(el) || running.has(el)) return;
      const text = el.textContent ?? "";
      if (!text.trim()) return;
      const seed = Math.floor(hashString01(text) * 1e6);
      let draw = 0;
      const rng = () => hashIndex01(seed + draw++);
      const start = performance.now();
      el.setAttribute("data-scramble-frame", scrambleFrame(text, 0, rng));
      const timer = window.setInterval(() => {
        const t = (performance.now() - start) / SCRAMBLE_MS;
        if (t >= 1) {
          window.clearInterval(timer);
          running.delete(el);
          el.removeAttribute("data-scramble-frame");
          return;
        }
        el.setAttribute("data-scramble-frame", scrambleFrame(text, t, rng));
      }, SCRAMBLE_TICK_MS);
      running.set(el, timer);
    };
    // pointerover bubbles (pointerenter does not), so one listener serves
    // every label; a label already playing is left to finish.
    host.addEventListener("pointerover", play);
    host.addEventListener("focusin", play);
    return () => {
      host.removeEventListener("pointerover", play);
      host.removeEventListener("focusin", play);
      for (const [el, timer] of running) {
        window.clearInterval(timer);
        el.removeAttribute("data-scramble-frame");
      }
      running.clear();
    };
  }, [root]);
}
