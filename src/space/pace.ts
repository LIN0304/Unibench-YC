/*
 * A picture keeps up with the reader first and stays sharp second. While its
 * frames come too slowly it is drawn with fewer pixels. A step down that does
 * not make it faster is taken back, and tried only once more: the phone may
 * be saving its battery at 30 frames a second, or the wait is not for pixels.
 * A page that is still loading is slow for a moment, so lost pixels are tried
 * again once the pace has been even for a while.
 */
const LATE_MS = 24;
/** A gap this long is a picture that was at rest, not a slow one. */
const REST_MS = 400;
/** One look at the pace: this many frames, or this long with fewer. */
const FRAMES = 30;
const LOOK_MS = 700;
const STEP = 0.7;
const LEAST = 0.45;
/** Slower than this it is not a picture but a crawl. */
const CRAWL_MS = 60;
/** So many looks without a change, and it is tried sharper again. */
const EVEN = 3;

export function pacer() {
  let last = 0;
  let sum = 0;
  let seen = 0;
  let share = 1;
  let before = 0;
  let tries = 2;
  let floor = 1;
  let even = 0;
  let climbs = 2;
  let held = 0;
  const sharper = (mean: number) => {
    [even, held] = [0, mean];
    share = Math.min(1, share / STEP + 1e-6);
    return true;
  };
  return {
    /** Pixels per CSS px for the painter's canvas, now. */
    ratio: () => {
      const full = Math.min(2, window.devicePixelRatio || 1);
      return Math.max(Math.min(floor, full), full * share);
    },
    /** Whether there is time to smooth every edge as well. */
    fine: () => share === 1,
    /** Told the time of every frame; true when the ratio has changed. */
    frame(time: number) {
      const gap = time - last;
      last = time;
      if (!tries || gap <= 0 || gap > REST_MS) return false;
      sum += gap;
      seen += 1;
      if (seen < FRAMES && (sum < LOOK_MS || seen < 6)) return false;
      const mean = sum / seen;
      sum = seen = 0;
      if (mean > CRAWL_MS && floor === 1) {
        // Far too slow for one step at a time.
        [floor, share, before] = [0.5, share * STEP * STEP, 0];
        return true;
      }
      if (held && mean > LATE_MS) {
        if (mean > held * 1.15) {
          // Too much for it after all.
          [held, share] = [0, share * STEP];
          return true;
        }
        // As slow as before: it is not the pixels it waits for.
        if (share < 1) return sharper(mean);
        tries = 0;
        return false;
      }
      held = 0;
      const slower = before > 0 && mean > before * 0.9;
      before = 0;
      if (slower) {
        share /= STEP;
        tries -= 1;
        return true;
      }
      if (mean <= LATE_MS || share * STEP < LEAST) {
        if (share === 1 || !climbs || ++even < EVEN) return false;
        climbs -= 1;
        return sharper(mean);
      }
      even = 0;
      before = mean;
      share *= STEP;
      return true;
    },
  };
}
