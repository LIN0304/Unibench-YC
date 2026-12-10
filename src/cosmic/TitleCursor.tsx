/**
 * The docked title cursor: a 0.55em x 0.9em ember block after an h1. It
 * blinks three cycles of 1.6s after the page arrives and then holds lit
 * (D-4: no infinite animation in chrome); remount it (a new key) to replay
 * it on the next arrival. Decoration only: aria-hidden and empty, so the
 * heading's text and name are unchanged. Reduced motion shows it lit.
 */
export function TitleCursor() {
  return (
    <span className="cs-title-cursor" data-ambient="" aria-hidden="true" />
  );
}
