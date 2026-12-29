/*
 * Where the cells of a model board stand. Along the foot runs the number; a
 * cell stands in the honeycomb column nearest to its own, on top of whoever
 * is there already. Pure, so a test can check it.
 */
export interface Swarm {
  /** A cell's width and height. */
  cell: number;
  high: number;
  /** From the top of the picture down to the axis. */
  foot: number;
  /** By item, in the order given: its top left corner, null without a number. */
  spots: ({ x: number; y: number } | null)[];
  /** The middle of the axis at a share of it. */
  along: (share: number) => number;
}

/** The air between two cells. */
const GAP = 4;
const LARGEST = [46, 60];
const LEAST = 28;

export function swarmOf(
  shares: readonly (number | null)[],
  wide: number,
  room: number,
): Swarm {
  for (let high = LARGEST[wide < 560 ? 0 : 1]; ; high -= 1) {
    const cell = high / 0.866;
    const step = cell * 0.75 + GAP;
    const last = Math.max(1, Math.floor((wide - cell) / step));
    const left = (wide - cell - last * step) / 2;
    const stacks = new Array<number>(last + 1).fill(0);
    const places = shares.map((share) => {
      if (share === null) return null;
      const column = Math.round(Math.min(1, Math.max(0, share)) * last);
      return { column, level: stacks[column]++ };
    });
    const down = high + GAP;
    const tall = Math.max(1, ...stacks) * down + down / 2;
    if (tall > room && high > LEAST) continue;
    return {
      cell,
      high,
      foot: tall,
      spots: places.map(
        (place) =>
          place && {
            x: left + place.column * step,
            y:
              tall - (place.level + 1) * down - (place.column % 2) * (down / 2),
          },
      ),
      along: (share) => left + cell / 2 + share * last * step,
    };
  }
}

/** The stretch of a scale its numbers need, out to the next mark each way. */
export function stretch(shares: readonly number[], marks: readonly number[]) {
  const [low, high] = shares.length
    ? [Math.min(...shares), Math.max(...shares)]
    : [0, 1];
  const before = marks.filter((mark) => mark <= low + 1e-9);
  const after = marks.filter((mark) => mark >= high - 1e-9);
  let from = before.length ? Math.max(...before) : low;
  let to = after.length ? Math.min(...after) : high;
  if (to - from < 1e-6) [from, to] = [from - 0.05, to + 0.05];
  return { from, to, of: (share: number) => (share - from) / (to - from) };
}
