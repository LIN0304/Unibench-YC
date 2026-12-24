// Ported from LIN0304/ray-blog app/cosmic-scale/CosmicProfile.tsx
// (asciiMeter) @42a3fb2 (same owner), changed to take a count and its
// total instead of a ratio.
//
// The ASCII meter "[#####-------]" is only ever a ratio of two real counts
// (T-3): 36 dated identities of 81, 18 matches of 527. It is drawn as
// pseudo-content with empty alternative text, so it never reaches the
// accessible name, and it is always followed by visible words that say the
// same thing ("36 of 81 dated"); meterWords gives the shared part.

/** Slots in a meter unless a caller asks for another width. */
export const METER_SLOTS = 18;

/**
 * "[#####-------------]" for `count` of `total`, or null when the ratio is
 * unknown (no total, or a value that is not a count): unknown never draws.
 * A count above zero always lights at least one slot and a count short of
 * its total never lights them all, so a meter cannot round a real value to
 * nothing or to everything.
 */
export function asciiMeter(
  count: number,
  total: number,
  slots = METER_SLOTS,
): string | null {
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(total) ||
    total <= 0 ||
    count < 0 ||
    count > total ||
    !Number.isInteger(slots) ||
    slots < 2
  )
    return null;
  let filled = Math.round((count / total) * slots);
  if (count > 0 && filled === 0) filled = 1;
  if (count < total && filled === slots) filled = slots - 1;
  return `[${"#".repeat(filled)}${"-".repeat(slots - filled)}]`;
}

/** The words that always follow a meter: "36 of 81". */
export function meterWords(count: number, total: number): string {
  return `${count} of ${total}`;
}
