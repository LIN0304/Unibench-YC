import { describe, expect, it } from "vitest";
import { DROP, GLINT, ROWS, plate, plates } from "../src/cosmic/pixelAlloy";

describe("numbers in pixel alloy", () => {
  it("can write every number the pages print", () => {
    for (const text of ["0123456789", "92.6%", "2,022", "$40", "1/18", "-3.5"])
      expect(plates(text), text).not.toBeNull();
  });

  it("leaves what it cannot write to type", () => {
    for (const text of ["", "12 h", "1M", "n/a"])
      expect(plates(text), text).toBeNull();
  });

  it("gives each digit its own face, and lays no plate twice", () => {
    const faces = [..."0123456789"].map((digit) => plates(digit)!);
    const drawn = faces.map(({ at }) => at.map(String).sort().join(" "));
    expect(new Set(drawn).size).toBe(10);
    for (const { at, w, h } of faces) {
      expect(new Set(at.map(String)).size).toBe(at.length);
      expect(h).toBe(ROWS);
      for (const [x, y] of at) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(w);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(h);
      }
    }
  });

  it("makes room below the line for a comma, and only then", () => {
    expect(plates("2,022")!.h).toBe(ROWS + DROP);
    expect(plates("2022")!.h).toBe(ROWS);
  });

  /** What a plate is filled with, and where it paints. */
  const fills = (v: number, glint = -9, side = 8) => {
    const inks: string[] = [];
    const boxes: number[][] = [];
    const ink = {
      set fillStyle(value: string) {
        inks.push(value);
      },
      fillRect: (...box: number[]) => boxes.push(box),
    } as unknown as CanvasRenderingContext2D;
    plate(ink, 50, 50, side, 1, 0.5, v, 3, glint);
    return { inks, boxes };
  };
  const light = (rgb: string) =>
    rgb
      .match(/\d+/g)!
      .slice(0, 3)
      .reduce((sum, c) => sum + Number(c), 0);

  it("is lit from above, dark at the middle and lit again below", () => {
    const [top, middle, foot] = [0.02, 0.53, 0.98].map((v) =>
      light(fills(v).inks[0]),
    );
    expect(top).toBeGreaterThan(middle);
    expect(foot).toBeGreaterThan(middle);
  });

  it("never paints past its own edge: no glow", () => {
    for (const glint of [-9, 0.65]) {
      const { inks, boxes } = fills(0.5, glint);
      for (const [x, y, w, h] of boxes) {
        expect(x).toBeGreaterThanOrEqual(46);
        expect(y).toBeGreaterThanOrEqual(46);
        expect(x + w).toBeLessThanOrEqual(54);
        expect(y + h).toBeLessThanOrEqual(54);
      }
      expect(inks.length).toBeGreaterThan(1);
    }
  });

  it("catches the passing light, and rests without it", () => {
    expect(light(fills(0.5, 0.65).inks[0])).toBeGreaterThan(
      light(fills(0.5).inks[0]) + 100,
    );
    for (const end of GLINT)
      expect(fills(0.5, end).inks).toEqual(fills(0.5).inks);
  });
});
