import { useLayoutEffect } from "react";
import type { RefObject } from "react";

/** Glyphs in the longest word of `text` (at least 1). */
export function longestWord(text: string): number {
  return Math.max(1, ...text.split(/\s+/).map((word) => word.length));
}

/**
 * The long-word guard (docs/COSMIC.md §2.2): a display heading never
 * overflows its column because one word is wider than the column. It sets
 * --title-glyphs to the longest word's length, which the heading's CSS uses
 * as font-size: min(var(--title-size), 100cqi / (var(--title-glyphs) * 0.6))
 * inside a size container; the mono advance is about 0.6em.
 */
export function useLongWordGuard(
  ref: RefObject<HTMLElement | null>,
  text: string,
): void {
  useLayoutEffect(() => {
    ref.current?.style.setProperty("--title-glyphs", String(longestWord(text)));
  }, [ref, text]);
}
