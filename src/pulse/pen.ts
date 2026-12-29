/* Lines and words of the film, on a plain canvas over the marks. */
export const STRONG = "#faf7f4";
export const TEXT = "#e6e0da";
export const MUTED = "#a8a09a";
export const SUBTLE = "#968e87";
export const RULE = "#2e2721";
export const AXIS = "#7a6a5d";
export const CREAM = "#ffe0c4";
const SERIF = `"Newsreader Display", "Iowan Old Style", Georgia, serif`;
const SANS = `"Inter Variable", "Inter", system-ui, sans-serif`;

export interface Words {
  size?: number;
  weight?: number;
  ink?: string;
  align?: CanvasTextAlign;
  base?: CanvasTextBaseline;
  serif?: boolean;
  alpha?: number;
  /** A quiet plate of the ground's colour under it, so a line never cuts it. */
  plate?: boolean;
  /** An edge of the ground's colour this wide, for words on cells. */
  edge?: number;
}

export class Pen {
  /** Everything drawn is this visible. */
  seen = 1;
  constructor(readonly g: CanvasRenderingContext2D) {}

  font({ size = 13, weight = 450, serif }: Words) {
    this.g.font = serif
      ? `400 ${size}px ${SERIF}`
      : `${weight} ${size}px ${SANS}`;
  }
  wide(text: string, words: Words = {}) {
    this.font(words);
    return this.g.measureText(text).width;
  }
  say(text: string, x: number, y: number, words: Words = {}) {
    const { g } = this;
    const { ink = MUTED, align = "left", alpha = 1, size = 13 } = words;
    if (this.seen * alpha < 0.01) return;
    this.font(words);
    g.globalAlpha = this.seen * alpha;
    g.textAlign = align;
    g.textBaseline = words.base ?? "alphabetic";
    if (words.plate) {
      const w = g.measureText(text).width + 8;
      const left =
        align === "right" ? x - w + 4 : align === "center" ? x - w / 2 : x - 4;
      g.fillStyle = "#050403";
      g.fillRect(left, y - size * 0.86, w, size * 1.2);
    }
    if (words.edge) {
      g.lineJoin = "round";
      g.lineWidth = words.edge;
      g.strokeStyle = "#0a0604";
      g.strokeText(text, x, y);
    }
    g.fillStyle = ink;
    g.fillText(text, x, y);
  }
  line(
    points: readonly (readonly [number, number])[],
    ink: string,
    { width = 1, alpha = 1, dash = [] as number[], share = 1 } = {},
  ) {
    const { g } = this;
    if (points.length < 2 || share <= 0 || this.seen * alpha < 0.01) return;
    g.globalAlpha = this.seen * alpha;
    g.strokeStyle = ink;
    g.lineWidth = width;
    g.lineJoin = "round";
    g.lineCap = dash.length ? "butt" : "round";
    g.setLineDash(dash);
    g.beginPath();
    g.moveTo(...points[0]);
    if (share >= 1) for (const point of points.slice(1)) g.lineTo(...point);
    else {
      // Only so far along its own length: the line draws itself.
      const steps = points
        .slice(1)
        .map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
      let left = steps.reduce((sum, step) => sum + step, 0) * share;
      for (const [i, step] of steps.entries()) {
        const [[ax, ay], [bx, by]] = [points[i], points[i + 1]];
        const part = Math.min(1, left / (step || 1));
        g.lineTo(ax + (bx - ax) * part, ay + (by - ay) * part);
        left -= step;
        if (left <= 0) break;
      }
    }
    g.stroke();
    g.setLineDash([]);
  }
}
