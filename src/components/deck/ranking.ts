/*
 * What a model board shows and in which order: best first by one number, two
 * with the same number on the same place, and whoever has none at the end.
 * Pure, so a test can check it.
 */
import { stretch } from "./stretch";

export interface DeckItem {
  key: string;
  name: string;
  maker: string;
  /** Said under the name when it is chosen. */
  note?: string;
  /** Added by the reader: it carries a mark and can be taken out again. */
  mine?: boolean;
  /** By measure; a missing number is null, never a zero. */
  values: Record<string, number | null>;
  /** What to say where there is no number, by measure. */
  words?: Record<string, string>;
  /** Its own page, offered once it is chosen. */
  url?: string;
  /** Its camp, and with it the colour of its cells; orange without one. */
  tone?: "closed" | "open";
}
export interface DeckMeasure {
  id: string;
  label: string;
  /** What it measures, in one line. */
  what: string;
  say: (value: number) => string;
  /** Its place on the axis, 0 to 1. */
  share: (value: number) => number;
  /** The numbers the axis names. */
  marks: readonly number[];
  /** The smallest number comes first. */
  low?: boolean;
  /** It counts from zero, so a rule may be drawn as long as it is large. */
  counts?: boolean;
  /** What a full bar stands for; without it, the largest number there is. */
  full?: number;
  /** What to say when nobody published a number. */
  none?: string;
}

export interface Ranking {
  /** Best first; whoever has no number stands at the end, without a rank. */
  order: { item: DeckItem; value: number | null; rank: number | null }[];
  /** How many have a number. */
  of: number;
  axis: ReturnType<typeof stretch>;
}
export function rankingOf(
  items: readonly DeckItem[],
  measure: DeckMeasure,
): Ranking {
  const sorted = items
    .map((item, i) => ({ item, i, value: item.values[measure.id] ?? null }))
    .sort((a, b) =>
      a.value === null || b.value === null
        ? Number(a.value === null) - Number(b.value === null) || a.i - b.i
        : (measure.low ? a.value - b.value : b.value - a.value) || a.i - b.i,
    );
  const values = sorted.flatMap(({ value }) => (value === null ? [] : value));
  return {
    // Two with one number share a rank.
    order: sorted.map(({ item, value }) => ({
      item,
      value,
      rank: value === null ? null : values.indexOf(value) + 1,
    })),
    of: values.length,
    axis: stretch(values.map(measure.share), measure.marks.map(measure.share)),
  };
}
