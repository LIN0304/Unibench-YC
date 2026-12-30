/*
 * What a picture of cells writes over them (src/pulse/pen.ts), as boxes: a
 * canvas that only listens. Letters are about as wide as in the page's faces.
 */
import type { Picture, Room } from "../src/pulse/CellStage";
import { Pen } from "../src/pulse/pen";
import { MARKS, STRIDE } from "../src/pulse/sheet";
import type { Sheet } from "../src/pulse/sheet";

export interface Written {
  text: string;
  l: number;
  r: number;
  t: number;
  b: number;
}
const sizeOf = (font: string) => Number(/([\d.]+)px/.exec(font)?.[1] ?? 13);
const wideOf = (text: string, font: string) =>
  text.length * sizeOf(font) * (font.includes("Newsreader") ? 0.46 : 0.53);

export function written(picture: Picture, clock = 1): Written[] {
  const boxes: Written[] = [];
  const own: Record<string, unknown> = { font: "", textAlign: "left" };
  const g = new Proxy(own, {
    get(_, key: string) {
      if (key in own) return own[key];
      if (key === "measureText")
        return (text: string) => ({ width: wideOf(text, String(own.font)) });
      if (key === "fillText")
        return (text: string, x: number, y: number) => {
          const size = sizeOf(String(own.font));
          const w = wideOf(text, String(own.font));
          const l =
            own.textAlign === "right"
              ? x - w
              : own.textAlign === "center"
                ? x - w / 2
                : x;
          boxes.push({
            ...{ text, l, r: l + w },
            ...{ t: y - size * 0.72, b: y + size * 0.16 },
          });
        };
      return () => {};
    },
    set(_, key: string, value) {
      own[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const pen = new Pen(g);
  picture.under?.(pen, 1, clock, null);
  picture.over?.(pen, 1, clock, null);
  return boxes.filter(({ text }) => text.trim());
}
/** Every cell a sheet has put somewhere. */
export function cells({ data }: Sheet) {
  const list: { mark: number; x: number; y: number; r: number }[] = [];
  for (let mark = 0; mark < MARKS; mark += 1) {
    const at = mark * STRIDE;
    if (data[at + 7] > 0)
      list.push({ mark, x: data[at], y: data[at + 1], r: data[at + 2] });
  }
  return list;
}
/** Two words that cover each other, for an error that names them. */
export const covering = (words: readonly Written[], slack = 1.5) =>
  words.flatMap((a, i) =>
    words
      .slice(i + 1)
      .filter(
        (b) =>
          a.l < b.r - slack &&
          b.l < a.r - slack &&
          a.t < b.b - slack &&
          b.t < a.b - slack,
      )
      .map((b) => `${a.text} / ${b.text}`),
  );
/** Cells or words outside their picture. */
export function outside(picture: Picture, { w, h }: Room, slack = 9) {
  const out = written(picture)
    .filter(
      ({ l, r, t, b }) =>
        l < -slack || r > w + slack || t < -slack || b > h + slack,
    )
    .map(({ text }) => text);
  for (const sheet of [picture.sheet, picture.then?.sheet])
    for (const { mark, x, y, r } of sheet ? cells(sheet) : [])
      if (
        ![x, y, r].every(Number.isFinite) ||
        x - r < -slack ||
        x + r > w + slack ||
        y - r < -slack ||
        y + r > h + slack
      )
        out.push(`cell ${mark}`);
  return out;
}
export const ROOMS: (Room & { name: string })[] = [
  { name: "phone", w: 408, h: 392, wide: false },
  { name: "small phone", w: 335, h: 300, wide: false },
  { name: "smallest phone", w: 280, h: 190, wide: false },
  { name: "phone on its side", w: 400, h: 250, wide: false },
  { name: "desktop", w: 660, h: 640, wide: true },
  { name: "large desktop", w: 900, h: 780, wide: true },
  { name: "tablet", w: 760, h: 780, wide: true },
];
