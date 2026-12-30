/*
 * The words that stand over a picture: axis ticks and names. They are plain
 * text in the page, moved with the scene. When two want one place the lower
 * rank keeps it and the other fades out.
 */
export interface Word {
  key: string;
  text: string;
  /** A line above it in larger letters: the number a name stands for. */
  over?: string;
  x: number;
  y: number;
  /** -1 ends at x, -0.5 is centred on it, 0 starts there. */
  shift: number;
  tone: "tick" | "title" | "name" | "pick" | "big" | "mark" | "closed" | "open";
  /** A company's mark: before the text, or alone where there is none. */
  mark?: string;
  /** The size of its letters; 12 px unless it says so. */
  px?: number;
  alpha: number;
  /** Smaller wins when two words want one place. */
  rank: number;
  /** It has its place already and never gives way. */
  firm?: boolean;
  /** It stands on the ground colour, so that no block shows through. */
  plate?: boolean;
}
let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** How wide a word is, with a little air. */
export const wide = (text: string, px = 12) => {
  pen ??=
    typeof document === "undefined"
      ? null
      : document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * 0.56 * px + 4;
  let each = widths.get(text);
  if (each === undefined) {
    const face = '500 100px "Inter Variable"';
    pen.font = `${face}, Inter, sans-serif`;
    each = pen.measureText(text).width / 100;
    // Before the face is there its stand-in is measured, and not kept.
    if (document.fonts?.check(face)) widths.set(text, each);
  }
  return each * px + 4;
};

/** How much larger the line above a name is. */
export const OVER = 1.6;

export function createWriter(host: HTMLElement) {
  const spans = new Map<string, HTMLSpanElement>();
  return {
    write(words: Word[], width: number) {
      const used = new Set<string>();
      const boxes: number[][] = [];
      for (const word of words.sort((a, b) => a.rank - b.rank)) {
        const px = word.px ?? 12;
        const w = word.text
          ? Math.max(
              wide(word.text, px) + (word.mark ? px * 1.6 : 0),
              word.over ? wide(word.over, px * OVER) : 0,
            )
          : px;
        const h = word.text ? 4 + px * (word.over ? 1.2 + OVER : 1) : px;
        // A word that would leave the stage stops at its edge.
        const x = Math.min(width - w - 6, Math.max(4, word.x + word.shift * w));
        const y = word.y - h / 2;
        let { alpha } = word;
        if (
          alpha < 0.05 ||
          (!word.firm &&
            boxes.some(
              (b) => x < b[2] && x + w > b[0] && y < b[3] && y + h > b[1],
            ))
        )
          alpha = 0;
        else if (alpha > 0.4) boxes.push([x - 3, y - 1, x + w + 3, y + h + 1]);
        let span = spans.get(word.key);
        if (!span) {
          if (!alpha) continue;
          span = document.createElement("span");
          span.dataset.tone = word.tone;
          if (word.px) span.style.fontSize = `${px}px`;
          if (word.plate) span.dataset.plate = "";
          spans.set(word.key, span);
          host.append(span);
        }
        used.add(word.key);
        const all = `${word.over ?? ""}${word.text}`;
        const { mark = "" } = word;
        if (span.textContent !== all || (span.dataset.mark ?? "") !== mark) {
          span.textContent = word.text;
          const before = (tag: string, text = "") => {
            const own = document.createElement(tag);
            own.textContent = text;
            span!.prepend(own);
          };
          if (mark) {
            before("i");
            span.dataset.mark = mark;
            span.style.setProperty("--mark-url", `url(${mark})`);
          }
          if (word.over) before("b", word.over);
        }
        if (!word.text) span.style.fontSize = `${px}px`;
        if (span.dataset.tone !== word.tone) span.dataset.tone = word.tone;
        span.style.opacity = alpha.toFixed(2);
        span.style.transform = `translate(${(x - word.shift * w).toFixed(1)}px, ${word.y.toFixed(1)}px) translate(${word.shift * 100}%, -50%)`;
      }
      for (const [key, span] of spans)
        if (!used.has(key)) {
          span.remove();
          spans.delete(key);
        }
    },
    clear() {
      for (const span of spans.values()) span.remove();
      spans.clear();
    },
  };
}
