import type { ScaleSpec } from "../../lib/modelCard.types";
import { DimensionHead } from "../evidence/DimensionHead";
import "./reference.css";

export const RULER_WORDS =
  "catalog records per capability · a count, not a ranking";
/** The same claim, short enough for a card's name column. */
export const CARD_WORDS = "a count, not a ranking";

/**
 * The one count scale every capability is drawn on, printed above the
 * domain grid like a dimension line (B8). The grid lays domains out in up
 * to three columns, and every leaf's count bar sits in the same lane at the
 * same place in its card; so the head is printed over that lane once per
 * column, and its extension lines drop into the gap above the first cards.
 * Only the first head shows the words. It repeats what every leaf's name
 * already says (its count), so it is aria-hidden, like every head.
 */
export function CapabilityRuler({
  scale,
  columns = 3,
}: {
  scale: ScaleSpec;
  columns?: number;
}) {
  return (
    <div className="ref-ruler" aria-hidden="true" data-scale-max={scale.max}>
      {Array.from({ length: columns }, (_, column) => (
        <div className="ref-ruler-column" key={column} data-column={column}>
          <DimensionHead
            scale={scale}
            words={RULER_WORDS}
            className="ref-ruler-head"
          />
        </div>
      ))}
    </div>
  );
}

/**
 * The same scale again at the top of a domain card's leaf list, for every
 * card below the first row: the ruler above the grid is a page or more
 * away from them, so each carries its own. Its ticks stand over the card's
 * lane, the words sit in the name column, and the zero tick's extension
 * line continues as the lane's spine. The first row reads the ruler.
 */
export function CapabilityCardHead({ scale }: { scale: ScaleSpec }) {
  return (
    <DimensionHead
      scale={scale}
      words={CARD_WORDS}
      compact
      className="ref-card-head"
    />
  );
}
