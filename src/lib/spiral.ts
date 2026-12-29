/** Places for the cells of a hive, one step apart: the middle is 0, 0. */
const SQ3 = Math.sqrt(3);

export type Point = readonly [x: number, y: number];

// One step along each side of a ring, starting at its top corner.
const SIDES = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];
/** The places of one ring, clockwise from the top; ring 0 is the middle. */
export function ringAt(ring: number): Point[] {
  if (!ring) return [[0, 0]];
  const places: Point[] = [];
  let [q, r] = [0, -ring];
  for (const [dq, dr] of SIDES)
    for (let i = 0; i < ring; i += 1) {
      places.push([1.5 * q, SQ3 * (r + q / 2)]);
      q += dq;
      r += dr;
    }
  return places;
}
/** Places from the middle out, ring by ring. */
export function spiral(count: number): Point[] {
  const places: Point[] = [];
  for (let ring = 0; places.length < count; ring += 1)
    places.push(...ringAt(ring));
  return places.slice(0, count);
}
