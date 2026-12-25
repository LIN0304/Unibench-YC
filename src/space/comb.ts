/*
 * Honeycomb geometry, shared by the home page, the Model space, the simple
 * pages and the film. A cell is given by its half width `a`: two of its sides
 * face along u, two of its corners point along v. Drawn flat on the page u
 * runs down and v across, so a cell lies on a side, not on a corner.
 */
const ROW = Math.sqrt(3);

export interface Cell {
  u: number;
  v: number;
}

/** The middle of the cell a point falls in. */
export function cellOf(u: number, v: number, a: number): Cell {
  const row = Math.round(v / (ROW * a));
  let best: Cell = { u: 0, v: 0 };
  let least = Infinity;
  // Rows overlap by half a corner, so a point can belong to a row beside it.
  for (let r = row - 1; r <= row + 1; r += 1) {
    const shift = r & 1 ? a : 0;
    const at = {
      u: Math.round((u - shift) / (2 * a)) * 2 * a + shift,
      v: r * ROW * a,
    };
    const far = (at.u - u) ** 2 + (at.v - v) ** 2;
    if (far < least - 1e-9) [best, least] = [at, far];
  }
  return best;
}
export const cellKey = ({ u, v }: Cell, a: number) =>
  `${Math.round(u / a)},${Math.round(v / (ROW * a))}`;

/** Every cell whose middle lies in a room w by d, round its middle. */
export function comb(w: number, d: number, a: number): Cell[] {
  const cells: Cell[] = [];
  const rows = Math.floor(d / 2 / (ROW * a));
  for (let r = -rows; r <= rows; r += 1) {
    const shift = r & 1 ? a : 0;
    const most = Math.floor((w / 2 - shift) / (2 * a));
    const least = -Math.floor((w / 2 + shift) / (2 * a));
    for (let c = least; c <= most; c += 1)
      cells.push({ u: c * 2 * a + shift, v: r * ROW * a });
  }
  return cells;
}

/**
 * `n` cells round a middle, the nearest first: a hive. They touch, share no
 * place and leave no hole.
 */
export function hive(n: number, a: number): Cell[] {
  if (n < 1) return [];
  // Enough rings: a hive of k rings holds 1 + 3k(k + 1) cells.
  const rings = Math.ceil((Math.sqrt(12 * n - 3) - 3) / 6) + 1;
  const reach = (rings + 1) * 2 * a;
  return comb(reach * 2, reach * 2, a)
    .map((cell) => ({
      ...cell,
      far: Math.hypot(cell.u, cell.v),
      turn: Math.atan2(cell.v, cell.u),
    }))
    .sort((p, q) =>
      Math.abs(p.far - q.far) > a * 1e-3 ? p.far - q.far : p.turn - q.turn,
    )
    .slice(0, n)
    .map(({ u, v }) => ({ u, v }));
}

/** The six corners of a cell of half width 1, from the one along v. */
const CORNERS = Array.from({ length: 6 }, (_, i) => {
  const turn = (i * Math.PI) / 3;
  const long = 2 / ROW;
  return { u: Math.sin(turn) * long, v: Math.cos(turn) * long };
});
const short = (n: number) => String(Math.round(n * 100) / 100);

/** An SVG path of one cell on the page, `half` as high as it is. */
export const hexPath = (x: number, y: number, half: number) =>
  `M${CORNERS.map(({ u, v }) => `${short(x + v * half)} ${short(y + u * half)}`).join("L")}Z`;

/** Adds one cell to a canvas path, so many can be drawn in one go. */
export function traceHex(
  ink: Pick<Path2D, "moveTo" | "lineTo" | "closePath">,
  x: number,
  y: number,
  half: number,
) {
  CORNERS.forEach(({ u, v }, i) => {
    if (i) ink.lineTo(x + v * half, y + u * half);
    else ink.moveTo(x + v * half, y + u * half);
  });
  ink.closePath();
}
