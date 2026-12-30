import { useEffect, useRef } from "react";

/** Pictures rest when nobody has touched the page for this long. */
const AWAKE_MS = 30_000;
/** True while it is on the screen, the page in front and the reader there. */
export function useSeen(on: (seen: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const tell = useRef(on);
  tell.current = on;
  useEffect(() => {
    let [inside, here, rest] = [false, true, 0];
    const say = () => tell.current(inside && here && !document.hidden);
    const stir = () => {
      clearTimeout(rest);
      rest = window.setTimeout(() => {
        here = false;
        say();
      }, AWAKE_MS);
      if (here) return;
      here = true;
      say();
    };
    // A press by voice or by a screen reader is a click and nothing else.
    const signs = [
      "scroll",
      "pointermove",
      "pointerdown",
      "keydown",
      "click",
    ] as const;
    for (const sign of signs) addEventListener(sign, stir, { passive: true });
    stir();
    const eye = new IntersectionObserver(([part]) => {
      inside = part.isIntersecting;
      say();
    });
    eye.observe(ref.current!);
    document.addEventListener("visibilitychange", say);
    return () => {
      eye.disconnect();
      clearTimeout(rest);
      for (const sign of signs) removeEventListener(sign, stir);
      document.removeEventListener("visibilitychange", say);
    };
  }, []);
  return ref;
}
