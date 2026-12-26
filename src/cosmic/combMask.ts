// The honeycomb as a stencil, for everything the page draws with CSS: bars,
// meters, columns, legend marks and the way a block arrives. One shape at one
// proportion, the wall's (src/space/comb.ts): a cell that lies on a side.
//
// The sheets carry these as plain data URIs, so nothing here runs in the
// browser: tests/comb-mask.test.ts holds tokens.css and motion.css to them.

/** A strip is one cell tall; a cell is this much wider than it is tall. */
const TALL = 12;
const A = TALL / Math.sqrt(3);
/** What a cell leaves free round itself, of its own size. */
const GAP = 0.1;

const n = (value: number) => String(Math.round(value * 100) / 100);

/** A cell of half width `a` round (x, y), as a path. */
export function cellPath(x: number, y: number, a: number): string {
  const h = (a * Math.sqrt(3)) / 2;
  return `M${n(x - a)} ${n(y)}l${n(a / 2)} ${n(-h)}h${n(a)}l${n(a / 2)} ${n(h)}l${n(-a / 2)} ${n(h)}h${n(-a)}z`;
}

function svg(width: number, height: number, path: string, look = ""): string {
  const markup = `<svg xmlns='http://www.w3.org/2000/svg' width='${n(width)}' height='${n(height)}' viewBox='0 0 ${n(width)} ${n(height)}'><path d='${path}'${look}/></svg>`;
  return `url("data:image/svg+xml,${markup.replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}
const outline = (width: number, dash = "") =>
  ` fill='none' stroke='%23000' stroke-width='${width}'${dash && ` stroke-dasharray='${dash}'`}`;

/** One tile of the honeycomb: a whole cell and the halves beside it. */
const tile = (a: number) =>
  [
    [A, TALL / 2],
    [A * 2.5, 0],
    [A * 2.5, TALL],
    [-A / 2, 0],
    [-A / 2, TALL],
  ]
    .map(([x, y]) => cellPath(x, y, a))
    .join("");

/** The same turned to stand up: a whole cell in the middle, halves both sides. */
const standing = (a: number) =>
  [
    [A * 1.5, TALL / 2],
    [0, 0],
    [0, TALL],
    [A * 3, 0],
    [A * 3, TALL],
  ]
    .map(([x, y]) => cellPath(x, y, a))
    .join("");

/** What the sheets call them, and what each is for. */
export const MASKS = {
  /** A strip cut from the honeycomb: bars and meters. */
  "--comb": svg(A * 3, TALL, tile(A * (1 - GAP))),
  /** A column, and the same with hollow cells: the part without a number. */
  "--comb-up": svg(A * 3, TALL, standing(A * (1 - GAP))),
  "--comb-line": svg(A * 3, TALL, standing(A * (1 - GAP) - 0.5), outline(1)),
  /** One cell: a mark, or repeated downwards a narrow stem. */
  "--cell-full": svg(A * 2, TALL, cellPath(A, TALL / 2, A * (1 - GAP / 2))),
  /** One hollow cell, and one drawn in dashes. */
  "--cell-line": svg(A * 2, TALL, cellPath(A, TALL / 2, A - 1), outline(1.6)),
  "--cell-dash": svg(A * 2, TALL, cellPath(A, TALL / 2, A - 1), outline(1.6, "2.6 1.6")),
} as const;

/** Steps a block arrives in; after the last it carries no mask at all. */
export const OPEN_STEPS = 8;
/** The block, open by `step` of OPEN_STEPS: cells that grow until they meet. */
export const openMask = (step: number): string =>
  svg(A * 3, TALL, tile((A * step) / OPEN_STEPS));
