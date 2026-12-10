import { useEffect } from "react";
import type { RefObject } from "react";
import { prefersReducedMotion } from "../lib/motion";

/**
 * A block that arrives through the 16 ordered-dither levels once, the first
 * time it scrolls into view (docs/COSMIC.md §2.4.3, 480ms of steps). It is
 * never hidden while it waits: the mask only plays once the block is on
 * screen, from level 1 up, and focus inside it drops the mask at once.
 * Nothing plays under reduced motion. For blocks the scroll choreography
 * (CHOREOGRAPHY in lib/motion.ts) does not already reveal; keep it to a
 * dozen masked blocks per viewport.
 */
export function useDitherArrive(
  ref: RefObject<HTMLElement | null>,
  key: unknown = null,
): void {
  useEffect(() => {
    const el = ref.current;
    if (
      !el ||
      prefersReducedMotion() ||
      typeof IntersectionObserver !== "function"
    )
      return;
    el.classList.remove("cs-dither-arrive");
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        el.classList.add("cs-dither-arrive");
      },
      { threshold: 0.12 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, key]);
}
