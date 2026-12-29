const TURN = Math.PI * 2;

export interface Seat {
  /** Distance from the middle, 0 to 1, and the angle there. */
  far: number;
  turn: number;
  /** Which of the groups it belongs to. */
  band: number;
}

/**
 * Seats on a disc: lanes of evenly spaced tiles, filled from the inside, with
 * a gap where one group ends and the next begins. No two tiles touch as long
 * as they are smaller than `pitch`, which is as wide as lets everyone in.
 */
export function packDisc(groups: readonly number[], inner = 0.34) {
  const fill = (pitch: number) => {
    const seats: Seat[] = [];
    let far = inner;
    groups.forEach((size, band) => {
      for (let i = 0; i < size; ) {
        const fit = Math.max(1, Math.floor((TURN * far) / pitch));
        const here = Math.min(fit, size - i);
        // A group's last lane spreads out rather than leaving a hole.
        for (let c = 0; c < here; c += 1)
          seats.push({ far, turn: ((c + band * 0.37) / here) * TURN, band });
        i += here;
        far += pitch;
      }
      far += pitch * 0.5;
    });
    return { seats, far };
  };
  let [low, high] = [0.0005, 0.4];
  for (let i = 0; i < 24; i += 1) {
    const middle = (low + high) / 2;
    if (fill(middle).far > 1) high = middle;
    else low = middle;
  }
  return { seats: fill(low).seats, pitch: low };
}
