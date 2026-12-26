/**
 * The end of a page's title: one honeycomb cell. A title that ends in a full
 * stop gives the cell the stop's place (`stop`), so it never reads as two.
 * It grows in once as the page arrives; remount it (a new key) to replay it.
 * Decoration only: the heading's text keeps its full stop.
 */
export function TitleCursor({ stop = false }: { stop?: boolean }) {
  return (
    <>
      {stop && <span className="cs-title-stop">.</span>}
      <span className="cs-title-cursor" data-ambient="" aria-hidden="true" />
    </>
  );
}

/** A title without the full stop that its cell stands in for. */
export const titleWords = (title: string) => title.replace(/\.$/, "");
