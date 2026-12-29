/*
 * How long a model counts as current: sixty days, its launch day the first
 * of them. Days are counted from the epoch, as everywhere on the site.
 */
export const PUBLIC_DAYS = 60;

/** The reader's own date. */
export function today(now = new Date()): number {
  return (
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000
  );
}
/** Today and the 59 days before it. */
export const windowOn = (day: number) => ({
  from: day - PUBLIC_DAYS + 1,
  to: day,
});
