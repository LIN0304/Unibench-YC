/*
 * The words that stand over a picture: axis ticks and names. They are plain
 * text in the page, moved with the scene. When two want one place the lower
 * rank keeps it and the other fades out.
 */
export interface Word {
  key: string;
  text: string;
  x: number;
  y: number;
  /** -1 ends at x, -0.5 is centred on it, 0 starts there. */
  shift: number;
  tone: "tick" | "title" | "name" | "pick" | "tall" | "big";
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
/** How wide a word is in the mono, with a little air. */
export const wide = (text: string, px = 12) =>
  (text.length * 7.3 * px) / 12 + 4;

export function createWriter(host: HTMLElement) {
  const spans = new Map<string, HTMLSpanElement>();
  return {
    write(all: Word[], width: number) {
      const used = new Set<string>();
      const boxes: number[][] = [];
      for (const word of all.sort((a, b) => a.rank - b.rank)) {
        const px = word.px ?? 12;
        const w = word.tone === "tall" ? 16 : wide(word.text, px);
        const h = word.tone === "tall" ? wide(word.text) : 4 + px;
        // A word that would leave the stage stops at its edge.
        const x = Math.min(width - w - 6, Math.max(4, word.x + word.shift * w));
        const y = word.tone === "tall" ? word.y : word.y - h / 2;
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
        if (span.textContent !== word.text) span.textContent = word.text;
        if (span.dataset.tone !== word.tone) span.dataset.tone = word.tone;
        span.style.opacity = alpha.toFixed(2);
        span.style.transform = `translate(${(x - word.shift * w).toFixed(1)}px, ${word.y.toFixed(1)}px) translate(${word.shift * 100}%, ${word.tone === "tall" ? 0 : -50}%)`;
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
