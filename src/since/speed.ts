/*
 * How fast models come out: the releases of sinceChatGPT.ts by month, by year
 * and by company. No drawing here, so the tests can hold it to the data.
 */
import { FIRST_DAY, dayOf } from "../lib/sinceChatGPT";
import type { Release } from "../lib/sinceChatGPT";

export interface Month {
  /** "2026-07". */
  id: string;
  year: number;
  /** 0 to 11. */
  month: number;
  models: Release[];
}
export interface Year {
  year: number;
  count: number;
  /** Days of it that are over. */
  days: number;
  /** Days from one model to the next, on average. */
  every: number;
}
const START = dayOf(FIRST_DAY);
const yearAt = (day: number) => new Date(day * 86_400_000).getUTCFullYear();

/** Every month from ChatGPT to today, empty ones too. */
export function monthsOf(list: readonly Release[], now: number): Month[] {
  const by = new Map<string, Release[]>();
  for (const one of list) {
    const id = one.date.slice(0, 7);
    by.set(id, [...(by.get(id) ?? []), one]);
  }
  const last = new Date(now * 86_400_000);
  const months: Month[] = [];
  for (
    let [year, month] = [2022, 10];
    year < last.getUTCFullYear() ||
    (year === last.getUTCFullYear() && month <= last.getUTCMonth());
    [year, month] = month < 11 ? [year, month + 1] : [year + 1, 0]
  ) {
    const id = `${year}-${String(month + 1).padStart(2, "0")}`;
    months.push({ id, year, month, models: by.get(id) ?? [] });
  }
  return months;
}
/** Whole years, and this one as far as it has come; 2022 had one month. */
export function yearsOf(list: readonly Release[], now: number): Year[] {
  const years: Year[] = [];
  for (let year = 2023; year <= yearAt(now); year += 1) {
    const count = list.filter(({ day }) => yearAt(day) === year).length;
    const from = Math.max(START, dayOf(`${year}-01-01`));
    const days = Math.min(now, dayOf(`${year}-12-31`)) - from + 1;
    years.push({ year, count, days, every: count ? days / count : Infinity });
  }
  return years;
}
export interface Pace {
  maker: string;
  count: number;
  every: number;
  /** Where in the last twelve months each came out, 0 to 1. */
  at: number[];
}
/** The companies with the most releases in the last twelve months. */
export function pacesOf(list: readonly Release[], now: number): Pace[] {
  const by = new Map<string, number[]>();
  for (const { maker, day } of list)
    if (day > now - 365 && day <= now)
      by.set(maker, [...(by.get(maker) ?? []), (day - now + 365) / 365]);
  return [...by]
    .map(([maker, at]) => ({
      ...{ maker, at, count: at.length, every: 365 / at.length },
    }))
    .sort((a, b) => b.count - a.count || a.maker.localeCompare(b.maker));
}
/** "1.8", "13", "120": one figure after the point where it still says something. */
export const daysWord = (every: number) =>
  every < 9.95
    ? every.toFixed(1).replace(/\.0$/, "")
    : String(Math.round(every));
