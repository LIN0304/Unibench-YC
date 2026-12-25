/*
 * One question, answered in one place: which models does the reader want to
 * see? A range of release dates, open on the recent ones by default
 * (src/lib/releasePace.ts says how far back that is).
 */
import dataset from "../../data/releases/model-dates.json";
import { DAY, dateNumber, dateString } from "./modelScores";
import { daysOf, middleOf, monthsBefore } from "./releasePace";

/** Both days are in the range; days count from the epoch, as elsewhere. */
export interface ModelRange {
  from: number;
  to: number;
}
export type Preset = "recent" | "half" | "all";

const dates = dataset.dates as Record<string, string>;
export const pace = dataset.recent;
export const RECENT: ModelRange = {
  from: dateNumber(pace.from),
  to: dateNumber(pace.to),
};
/** A model's confirmed release date, or null: never guessed. */
export const releasedOn = (modelId: string): string | null =>
  dates[modelId] ?? null;
export const releaseDay = (modelId: string): number | null =>
  modelId in dates ? middleOf(dates[modelId]) : null;

/** Released in the range; a date that is only a month counts if any day fits. */
export function inRange(modelId: string, range: ModelRange): boolean {
  const date = dates[modelId];
  if (!date) return false;
  const [first, last] = daysOf(date);
  return last >= range.from && first <= range.to;
}
/** Known to be out of the range. A model without a date is not called old. */
export const outOfRange = (modelId: string, range: ModelRange) =>
  modelId in dates && !inRange(modelId, range);
/** Known to be older than the recent range. */
export const isOlder = (modelId: string, range: ModelRange = RECENT) =>
  modelId in dates && daysOf(dates[modelId])[1] < range.from;

const oldest = Math.min(...Object.values(dates).map((d) => daysOf(d)[0]));
/** From the first of the month of the oldest dated model. */
export const EARLIEST = dateNumber(`${dateString(oldest).slice(0, 7)}-01`);

export const presetRange = (preset: Preset): ModelRange => {
  if (preset === "recent") return RECENT;
  if (preset === "all") return { from: EARLIEST, to: RECENT.to };
  const from = dateNumber(monthsBefore(pace.to, 6)) + 1;
  return { from: Math.max(EARLIEST, from), to: RECENT.to };
};
/** "3 months", or the exact number of days once the pace shortens it. */
const days = RECENT.to - RECENT.from + 1;
export const recentWords =
  dateNumber(monthsBefore(pace.to, 3)) + 1 === RECENT.from
    ? "three months"
    : `${days} days`;
export const PRESETS: { id: Preset; label: string }[] = [
  {
    id: "recent",
    label: recentWords === "three months" ? "3 months" : `${days} days`,
  },
  { id: "half", label: "6 months" },
  { id: "all", label: "All" },
];
export const presetOf = (range: ModelRange) =>
  PRESETS.find(({ id }) => {
    const own = presetRange(id);
    return own.from === range.from && own.to === range.to;
  })?.id;

/**
 * "2026-06-11..2026-09-10" in the address, or "all"; the default is left out,
 * so a saved link to the page still opens on the recent models later.
 */
export function rangeParam(range: ModelRange): string | null {
  const preset = presetOf(range);
  if (preset === "recent") return null;
  if (preset === "all") return "all";
  return `${dateString(range.from)}..${dateString(range.to)}`;
}
export function readRange(text: string | null): ModelRange {
  if (text === "all") return presetRange("all");
  const [from, to] = (text ?? "").split("..").map((day) => dateNumber(day));
  return Number.isFinite(from) && Number.isFinite(to) && from < to
    ? { from: Math.max(EARLIEST, from), to }
    : RECENT;
}
const MONTH = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const said = (day: number) => MONTH.format(day * DAY).replace("Sept", "Sep");
/** "11 Jun – 10 Sep 2026" */
export const rangeWords = ({ from, to }: ModelRange) => {
  const [a, b] = [from, to].map((day) => dateString(day).slice(0, 4));
  return `${said(from)}${a === b ? "" : ` ${a}`} – ${said(to)} ${b}`;
};
/** "3 Sep 2026", or "Aug 2026" when only the month is known. */
export function releaseWords(date: string) {
  const [first] = daysOf(date);
  const words = `${said(first)} ${date.slice(0, 4)}`;
  return date.length > 7 ? words : words.slice(words.indexOf(" ") + 1);
}
