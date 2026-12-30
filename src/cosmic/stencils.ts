// The stencils for everything the page draws with CSS: bars, meters, columns
// and legend marks. A bar is a row of fine upright ticks, so its length can be
// counted as well as seen; a mark is a dot, a ring or a broken ring.
//
// The sheets carry these as plain data URIs, so nothing here runs in the
// browser: tests/stencils.test.ts holds tokens.css to them.

/** Every stencil is this tall. */
const TALL = 12;
/** From one tick to the next, and how much of that is tick. */
const PITCH = 4;
const TICK = 2.6;

const n = (value: number) => String(Math.round(value * 100) / 100);

function svg(width: number, height: number, path: string, look = ""): string {
  const markup = `<svg xmlns='http://www.w3.org/2000/svg' width='${n(width)}' height='${n(height)}' viewBox='0 0 ${n(width)} ${n(height)}'><path d='${path}'${look}/></svg>`;
  return `url("data:image/svg+xml,${markup.replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}
const outline = (width: number, dash = "") =>
  ` fill='none' stroke='%23000' stroke-width='${width}'${dash && ` stroke-dasharray='${dash}'`}`;
const box = (x: number, y: number, w: number, h: number) =>
  `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
/** A circle of radius r in the middle of the square. */
const round = (r: number) =>
  `M${n(TALL / 2 - r)} ${TALL / 2}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0z`;

/** What the sheets call them, and what each is for. */
export const MASKS = {
  /** A lying bar: ticks side by side. */
  "--ticks": svg(PITCH, TALL, box(0, 0, TICK, TALL)),
  /** A standing column, and the same hollow: the part without a number. */
  "--ticks-up": svg(TALL, PITCH, box(0, PITCH - TICK, TALL, TICK)),
  "--ticks-line": svg(
    TALL,
    PITCH * 2,
    box(0.5, 1.9, TALL - 1, PITCH * 2 - 2.4),
    outline(1),
  ),
  /** A mark: whole, hollow, and broken. */
  "--dot": svg(TALL, TALL, round(5.4)),
  "--ring": svg(TALL, TALL, round(4.8), outline(1.6)),
  "--ring-dash": svg(TALL, TALL, round(4.8), outline(1.6, "2.6 1.6")),
} as const;
