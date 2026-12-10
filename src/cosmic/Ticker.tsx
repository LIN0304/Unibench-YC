import { useLayoutEffect, useRef } from "react";
import { subscribeScroll } from "./motion/scrollEngine";
import { frameDate } from "./FrameLine";

/** How long the ticker stays up after the view arrives: its sheen's 4.2 s
    pass plus a beat to read it. */
export const TICKER_ARRIVAL_MS = 4600;
/** How long it stays up after the reader's last scroll. */
export const TICKER_LINGER_MS = 1600;

/**
 * The mission ticker (docs/COSMIC.md §2.6.4, D-26): a glass pill at the
 * bottom right that repeats what the top bar already says and where the
 * reader is: "■ SNAPSHOT · THROUGH 12 SEP 2026 · [⌘K] SEARCH · OVERVIEW ·
 * P 042%". Everything in it is real: the status words are the status
 * pill's, the place is the page's label, and P is the page's scroll
 * progress from the scroll engine. It is aria-hidden pseudo-content (the
 * status pill and the page title carry the same words for everyone), never
 * says LIVE, and its lamp never blinks. CSS hides it below 1,100px, while
 * a dialog or a notice is open, and the shell hides it while CompareTray
 * holds an item. One sheen pass plays on arrival (remount it with the
 * page's key).
 *
 * It is up while there is something to report: on arrival and while the
 * reader scrolls (P is moving). Once the page rests it steps down, so at
 * rest it never sits over the page's words (SPEC §9.2 overlaps); a fixed
 * pill over a scrolling page would otherwise always cover some line.
 */
export function Ticker({
  status,
  place,
  hidden = false,
}: {
  status: string;
  place: string;
  hidden?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // A layout effect, so the arrival frame already shows it: it arrives
  // with the view rather than rising after it (only later wakes and its
  // stepping down move, so the arrival adds no running transition).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let shown = "";
    let lastY = window.scrollY;
    let timer = 0;
    let until = 0;
    // A wake only ever extends the time up (a scroll right after arrival
    // does not cut the arrival short).
    const wake = (ms: number) => {
      el.dataset.awake = "";
      const end = performance.now() + ms;
      if (end <= until) return;
      until = end;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => delete el.dataset.awake, ms);
    };
    el.dataset.instant = "";
    wake(TICKER_ARRIVAL_MS);
    const settle = requestAnimationFrame(() =>
      requestAnimationFrame(() => delete el.dataset.instant),
    );
    const unsubscribe = subscribeScroll((sample) => {
      const p = String(Math.round(sample.progress * 100)).padStart(3, "0");
      if (p !== shown) {
        shown = p;
        el.dataset.p = p;
      }
      // Only the reader's own travel wakes it: the engine also samples on
      // resizes and view changes, which move nothing.
      if (Math.abs(sample.y - lastY) >= 1) {
        lastY = sample.y;
        wake(TICKER_LINGER_MS);
      }
    });
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(settle);
      unsubscribe();
    };
  }, []);
  return (
    <div
      ref={ref}
      className="cs-ticker"
      aria-hidden="true"
      hidden={hidden}
      data-status={frameDate(status)}
      data-place={place}
      data-p="000"
    >
      <i className="cs-ticker-sheen" data-ambient="" />
    </div>
  );
}
