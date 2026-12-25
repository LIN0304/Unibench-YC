/*
 * How far back "recent" reaches. Old models cost more for less, so every
 * list of models opens on the recent ones: the last three months, or the time
 * the last 65 releases took when that is shorter. As models arrive faster the
 * span shortens by itself.
 *
 * Pure functions over the release ledger. scripts/build-model-dates.mjs runs
 * them and writes data/releases/model-dates.json, which is all the app loads.
 */
export const MOST_MONTHS = 3;
export const MOST_RELEASES = 65;
/** However fast releases come, a month is the least that says anything. */
const FEWEST_DAYS = 30;

const DAY = 86_400_000;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
const dateOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/** The first and last day a date can mean: "2026-08" is all of August. */
export function daysOf(date: string): [number, number] {
  if (date.length > 7) return [dayOf(date), dayOf(date)];
  const [year, month] = date.split("-").map(Number);
  return [Date.UTC(year, month - 1, 1) / DAY, Date.UTC(year, month, 0) / DAY];
}
/** Where a date stands on a time axis; a month stands at its middle. */
export const middleOf = (date: string) => {
  const [first, last] = daysOf(date);
  return Math.round((first + last) / 2);
};

export function monthsBefore(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const length = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return dateOf(
    Date.UTC(year, month - 1 - months, Math.min(day, length)) / DAY,
  );
}

export interface RecentRange {
  from: string;
  to: string;
  /** Releases in the range, and in the same length of time before it. */
  releases: number;
  before: number;
}

/** The recent range that ends on `to`, both days included. */
export function recentRange(dates: readonly string[], to: string): RecentRange {
  const end = dayOf(to);
  const days = dates
    .map(middleOf)
    .filter((day) => day <= end)
    .sort((a, b) => b - a);
  const longest = dayOf(monthsBefore(to, MOST_MONTHS)) + 1;
  // The day after the 66th newest: at most 65 stand in the range.
  const pace = (days[MOST_RELEASES] ?? -Infinity) + 1;
  const start = Math.min(Math.max(longest, pace), end - FEWEST_DAYS + 1);
  const within = (from: number, through: number) =>
    days.filter((day) => day >= from && day <= through).length;
  return {
    from: dateOf(start),
    to,
    releases: within(start, end),
    before: within(start - (end - start) - 1, start - 1),
  };
}
