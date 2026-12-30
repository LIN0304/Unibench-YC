/* Lines with round corners, and points on them. */
import { clamp } from "../pulse/sheet";

export type Point = readonly [number, number];
/** The corners become round, each as far as its sides allow. */
export function rounded(corners: readonly Point[], radius: number): Point[] {
  const out: Point[] = [corners[0]];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
    const [la, lc] = [
      Math.hypot(a[0] - b[0], a[1] - b[1]),
      Math.hypot(c[0] - b[0], c[1] - b[1]),
    ];
    const r = Math.min(radius, la / 2, lc / 2);
    if (r < 1) {
      out.push(b);
      continue;
    }
    const p = [
      b[0] + ((a[0] - b[0]) / la) * r,
      b[1] + ((a[1] - b[1]) / la) * r,
    ];
    const q = [
      b[0] + ((c[0] - b[0]) / lc) * r,
      b[1] + ((c[1] - b[1]) / lc) * r,
    ];
    for (let k = 0; k <= 5; k += 1) {
      const t = k / 5;
      const at = (j: 0 | 1) =>
        (1 - t) ** 2 * p[j] + 2 * t * (1 - t) * b[j] + t * t * q[j];
      out.push([at(0), at(1)]);
    }
  }
  out.push(corners.at(-1)!);
  return out;
}
/** A point on a line, so far along it. */
export function along(points: readonly Point[], share: number): Point {
  const steps = points
    .slice(1)
    .map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  let left = clamp(share) * steps.reduce((sum, step) => sum + step, 0);
  for (const [i, step] of steps.entries()) {
    if (left <= step || i === steps.length - 1) {
      const t = step ? Math.min(1, left / step) : 1;
      const [[ax, ay], [bx, by]] = [points[i], points[i + 1]];
      return [ax + (bx - ax) * t, ay + (by - ay) * t];
    }
    left -= step;
  }
  return points[0];
}
