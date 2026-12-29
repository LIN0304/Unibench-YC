/*
 * Names beside marks on a chart. Each name takes the first place around its
 * mark where it covers no mark, no line and no other name; one that finds no
 * room is left out rather than set across another. Shared by the Model
 * scores chart and the simple pages' canvas.
 */
export interface Box {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
export type Side = "right" | "left" | "over" | "under";
export interface Place {
  /** Where the name's line is centred, and which end of it stands at x. */
  x: number;
  y: number;
  align: "start" | "middle" | "end";
  /** Which of the mark's widths found room: 0 is the one it would rather have. */
  fit: number;
}

const meet = (a: Box, b: Box) =>
  a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/**
 * Places for each mark's name, in the order given: the first ones choose. A
 * mark may offer several widths (name and score, then the name alone).
 */
export function placeNames(
  marks: readonly { x: number; y: number; widths: readonly number[] }[],
  {
    inside,
    lines = [],
    reach = 12,
    high = 18,
  }: {
    inside: Box;
    lines?: readonly Box[];
    /** From a mark's middle to its edge, with a little air. */
    reach?: number;
    high?: number;
  },
): (Place | null)[] {
  const taken: Box[] = marks.map(({ x, y }) => ({
    x1: x - reach + 1,
    x2: x + reach - 1,
    y1: y - reach + 1,
    y2: y + reach - 1,
  }));
  return marks.map(({ x, y, widths }) => {
    const [above, below] = [y - reach - high / 2, y + reach + high / 2];
    const around: Omit<Place, "fit">[] = [
      { x: x + reach + 2, y, align: "start" },
      { x: x - reach - 2, y, align: "end" },
      { x, y: above, align: "middle" },
      { x, y: below, align: "middle" },
      { x: x + reach, y: above, align: "end" },
      { x: x + reach, y: below, align: "end" },
      { x: x - reach, y: above, align: "start" },
      { x: x - reach, y: below, align: "start" },
    ];
    for (const [fit, width] of widths.entries())
      for (const place of around) {
        const before = { start: 0, middle: width / 2, end: width }[place.align];
        const box = {
          x1: place.x - before,
          x2: place.x - before + width,
          y1: place.y - high / 2,
          y2: place.y + high / 2,
        };
        if (
          box.x1 < inside.x1 ||
          box.x2 > inside.x2 ||
          box.y1 < inside.y1 ||
          box.y2 > inside.y2 ||
          lines.some((line) => meet(box, line)) ||
          taken.some((other) => meet(box, other))
        )
          continue;
        taken.push(box);
        return { ...place, fit };
      }
    return null;
  });
}
