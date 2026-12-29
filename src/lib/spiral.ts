/** Places for the cells of a hive, one step apart: the middle is 0, 0. */
const SQ3 = Math.sqrt(3);

export type Point = readonly [x: number, y: number];

/** Places from the middle out, ring by ring, clockwise from the top. */
export function spiral(count: number): Point[] {
  const places: Point[] = count > 0 ? [[0, 0]] : [];
  // One step along each side of a ring, starting at its top corner.
  const sides = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
  ];
  for (let ring = 1; places.length < count; ring += 1) {
    let [q, r] = [0, -ring];
    for (const [dq, dr] of sides)
      for (let i = 0; i < ring && places.length < count; i += 1) {
        places.push([1.5 * q, SQ3 * (r + q / 2)]);
        q += dq;
        r += dr;
      }
  }
  return places;
}
