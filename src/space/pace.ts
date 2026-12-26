/*
 * A picture keeps up with the reader first and stays sharp second. While its
 * frames come too slowly it is drawn with fewer pixels. A step down that does
 * not make it faster is taken back, and tried only once more: the phone may
 * be saving its battery at 30 frames a second, or the wait is not for pixels.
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

export function pacer() {
  let last = 0;
  let sum = 0;
  let seen = 0;
  let share = 1;
  let before = 0;
  let tries = 2;
  let floor = 1;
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
      const slower = before > 0 && mean > before * 0.9;
      before = 0;
      if (slower) {
        share /= STEP;
        tries -= 1;
        return true;
      }
      if (mean <= LATE_MS || share * STEP < LEAST) return false;
      before = mean;
      share *= STEP;
      return true;
    },
  };
}
