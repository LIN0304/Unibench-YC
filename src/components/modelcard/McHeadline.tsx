import { useLayoutEffect, useRef } from "react";
import type { CSSProperties, RefObject } from "react";
import { ArrowRight } from "lucide-react";
import type {
  CardResult,
  ModelCard,
  ScaleSpec,
} from "../../lib/modelCard.types";
import { providerColor } from "../../lib/modelScores";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { CohortChart } from "../evidence/CohortChart";
import { RankMark } from "../evidence/RankMark";
import { ScaleTrack } from "../evidence/ScaleTrack";
import { UnitGlyph } from "../evidence/UnitGlyph";
import { ModelCardLink } from "./ModelCardLink";
import {
  comparisonFor,
  dateWords,
  evaluationLabel,
  nameOf,
  providerOf,
  resultName,
} from "./McInspector";

// Scale ends print like the dimension heads: at most two decimals, grouped
// thousands and a plain hyphen for negatives, so "-9" reads as reported.
const endFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const endLabel = (value: number) => endFormat.format(value === 0 ? 0 : value);

/**
 * The widest unbreakable run among these values, in ems of the figure face
 * (digits about 0.64em, separators 0.32em, "%" 0.92em, a little over the
 * measured advances so a run that fits never wraps on rounding). The type
 * shrinks, equally for every figure, until that run fits one figure's
 * measure, so "64.6%" never breaks into "64.6" and "%". Values with spaces
 * ("46.5 Index score") still wrap at their spaces.
 */
function widestRun(results: CardResult[]) {
  let widest = 0;
  for (const result of results) {
    if (result.state !== "numeric") continue;
    for (const run of result.displayValue.split(/\s+/)) {
      let ems = 0;
      for (const ch of run)
        ems += /[.,:;'’]/.test(ch)
          ? 0.32
          : ch === "%"
            ? 0.92
            : /[MWmw@]/.test(ch)
              ? 0.94
              : 0.64;
      widest = Math.max(widest, ems);
    }
  }
  return Math.max(2.5, Math.round(widest * 100) / 100);
}

/**
 * Figures are equal (SPEC §5.3), and so are their parts. Each evaluation
 * block reserves the height of the tallest one on the card (a name that
 * takes three lines, a hanging "lower is better"), so every value starts
 * on the same line, across a row and from row to row. Specimens stand one
 * to a row beside their charts, with nothing to share a grid row with, so
 * each also takes the height of the tallest. Which label wraps depends on
 * the width and on the web font, so the heights are measured, with nothing
 * reserved, whenever the list changes size, the fonts arrive or the card
 * changes.
 */
function useEqualFigures(
  ref: RefObject<HTMLOListElement | null>,
  specimen: boolean,
  cardId: string,
) {
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    let frame = 0;
    const measure = () => {
      const figures = [
        ...list.querySelectorAll<HTMLElement>(":scope > li > .mc-figure"),
      ];
      if (!figures.length) return;
      list.style.removeProperty("--mc-fig-eval-h");
      list.style.removeProperty("--mc-fig-h");
      const evals = figures.map(
        (figure) =>
          figure.querySelector<HTMLElement>(".mc-figure-eval")?.offsetHeight ??
          0,
      );
      list.style.setProperty("--mc-fig-eval-h", `${Math.max(...evals)}px`);
      if (!specimen) return;
      const tallest = Math.max(...figures.map((figure) => figure.offsetHeight));
      list.style.setProperty("--mc-fig-h", `${tallest}px`);
    };
    measure();
    // Reserving the heights changes the list's height once more; measuring
    // again then finds the same heights, so the observer settles.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
          });
    observer?.observe(list);
    let live = true;
    document.fonts?.ready
      .then(() => {
        if (live) measure();
      })
      .catch(() => undefined);
    return () => {
      live = false;
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, specimen, cardId]);
}

/**
 * The two ends of a figure's strip, and the caveat a range scale carries.
 * The labels sit at the strip's edges, so they print the scale's own ends
 * (where the track places a value), never the first and last nice ticks: on
 * a range scale those fall inside the domain, and a dot read against them
 * would read as the wrong number.
 */
function ScaleEnds({ scale }: { scale: ScaleSpec }) {
  if (scale.kind === "none" || scale.max <= scale.min) return null;
  return (
    <span className="mc-figure-scale" aria-hidden="true">
      <span>{endLabel(scale.min)}</span>
      {scale.kind === "range" && (
        <span className="mc-figure-scale-note">range, not from zero</span>
      )}
      {scale.kind === "signed" && (
        <span className="mc-figure-scale-note">zero line</span>
      )}
      <span>{endLabel(scale.max)}</span>
    </span>
  );
}

/**
 * One headline figure: the unit glyph hanging outside its frame, the
 * evaluation, the verbatim value, its place in its exact cohort, the cohort
 * strip and the report it came from. Every figure is the same size; the
 * button selects the result, like a row does.
 */
function Figure({
  card,
  result,
  selected,
  onSelect,
  describedBy,
}: {
  card: ModelCard;
  result: CardResult;
  selected: boolean;
  onSelect: (observationId: string, el: HTMLElement) => void;
  describedBy?: string;
}) {
  const numeric = result.state === "numeric";
  const ghosts =
    result.rank?.cohort
      .filter((cell) => cell.observationId !== result.observationId)
      .map((cell) => cell.value) ?? [];
  return (
    <button
      type="button"
      className="mc-figure"
      data-state={result.state}
      data-selected={selected || undefined}
      aria-expanded={selected}
      aria-controls={selected ? "mc-inspector" : undefined}
      aria-label={resultName(card, result)}
      aria-describedby={describedBy}
      data-observation={result.observationId}
      onClick={(event) => onSelect(result.observationId, event.currentTarget)}
    >
      <span className="mc-figure-eval">
        <UnitGlyph
          unit={result.evaluation.unit}
          direction={result.evaluation.direction}
          hang
        />
        {evaluationLabel(result)}
      </span>
      {numeric ? (
        <span className="mc-figure-value">{result.displayValue}</span>
      ) : (
        <span className="mc-figure-value mc-figure-missing">
          <EvidenceMark state={result.state} size={48} />
          <span className="mc-figure-missing-words">
            {result.stateLabel}
            <span className="mc-figure-missing-note">not zero</span>
          </span>
        </span>
      )}
      <span className="mc-figure-rank">
        <RankMark
          rank={result.rank}
          ownProvider={result.ownProviderReport ? card.identity.provider : null}
          compact
        />
      </span>
      {numeric && result.scale.kind !== "none" && (
        <>
          <span className="mc-figure-plot">
            <ScaleTrack
              scale={result.scale}
              value={result.value}
              ghosts={ghosts}
              ink={providerColor(card.identity.provider)}
              selected={selected}
              trueZero={result.isTrueZero}
              animate
            />
          </span>
          <ScaleEnds scale={result.scale} />
        </>
      )}
      <span className="mc-figure-source">
        <span className="mc-ref">[{result.sourceNumber}]</span> ·{" "}
        {dateWords(result.date)}
      </span>
    </button>
  );
}

/**
 * The keyboard's short way from the selected figure to its details. In the
 * rail layout the inspector comes after every result in the page's order,
 * so Tab from a selected figure would cross the rest of the card first.
 * This link follows the figure, hidden until it has focus, and moves focus
 * to the inspector (whose Close is then one Tab away); selecting keeps
 * focus on the figure, as the spec asks. Escape or Close returns focus to
 * the figure.
 */
export function ToDetails() {
  return (
    <a
      className="mc-to-details"
      href="#mc-inspector"
      onClick={(event) => {
        // Focus moves without a fragment in the URL, which the app owns.
        event.preventDefault();
        document.getElementById("mc-inspector")?.focus();
      }}
    >
      Details of this result <ArrowRight size={15} aria-hidden="true" />
    </a>
  );
}

/**
 * A figure grown into its full comparison: every model in the exact cohort
 * on the figure's own scale, each name a card link, this model outlined.
 */
function Specimen({
  card,
  result,
  selected,
  onSelect,
  details,
}: {
  card: ModelCard;
  result: CardResult;
  selected: boolean;
  onSelect: (observationId: string, el: HTMLElement) => void;
  /** The inspector stands beside the figure (the rail layout). */
  details: boolean;
}) {
  const comparison = comparisonFor(result);
  const summaryId = `mc-specimen-${result.observationId}`;
  return (
    <li className="mc-specimen" data-state={result.state}>
      <Figure
        card={card}
        result={result}
        selected={selected}
        onSelect={onSelect}
        describedBy={comparison ? summaryId : undefined}
      />
      {details && selected && <ToDetails />}
      <div className="mc-specimen-chart">
        {comparison ? (
          <CohortChart
            rank={comparison.rank}
            scale={comparison.scale}
            currentModelId={card.identity.id}
            providerOf={providerOf}
            nameOf={nameOf}
            summaryId={summaryId}
            renderName={(modelId, name) =>
              modelId === card.identity.id ? (
                name
              ) : (
                <ModelCardLink modelId={modelId}>{name}</ModelCardLink>
              )
            }
          />
        ) : (
          <p className="mc-specimen-none">
            No model printed a number for this evaluation in this report.
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * The plotted card's caption says only what its specimens show: a cell is
 * shown among its peers only where a model in the same report printed a
 * number; where none did, the specimen says so, and so does this.
 */
function plottedCaption(cells: CardResult[]) {
  const amongPeers = cells.filter((cell) => comparisonFor(cell)).length;
  const alone = cells.length - amongPeers;
  const lead = "This model is plotted without a number";
  const tail = " Hollow is never zero.";
  if (!alone)
    return `${lead}: ${
      cells.length === 1 ? "its cell is" : "its cells are"
    } shown among the models in the same report that printed one.${tail}`;
  if (!amongPeers)
    return `${lead}, and ${
      cells.length === 1
        ? "no model in that report printed a number for this evaluation"
        : "for each of its cells, no model in the same report printed a number"
    }.${tail}`;
  return `${lead}: ${amongPeers} of its ${cells.length} cells ${
    amongPeers === 1 ? "is" : "are"
  } shown among the models in the same report that printed one; for the other${
    alone === 1 ? "" : ` ${alone.toLocaleString("en")}`
  }, no model in the same report printed a number.${tail}`;
}

/**
 * "At a glance": up to five results chosen by a declared rule that is not
 * performance (the comparison size), all at the same size. A card with one
 * to three numeric results shows every one of them already promoted into
 * its cohort chart; a card plotted without numbers shows its hollow cells
 * among the peers that did print one.
 */
export function McHeadline({
  card,
  selectedId,
  onSelect,
  railDetails = false,
}: {
  card: ModelCard;
  selectedId: string | null;
  onSelect: (observationId: string, el: HTMLElement) => void;
  /**
   * The inspector lives in the rail beside the figures (not in a sheet,
   * which takes focus itself): the selected figure is followed by a link
   * to it.
   */
  railDetails?: boolean;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const specimens = card.density === "specimen" || card.density === "plotted";
  useEqualFigures(listRef, specimens, card.identity.id);
  if (card.density === "registered" || card.density === "registry-only")
    return null;
  const all = card.chapters.flatMap((chapter) => chapter.results);

  if (specimens) {
    const plotted = card.density === "plotted";
    const shown = plotted ? all : all.filter((r) => r.state === "numeric");
    return (
      <section
        className="mc-section mc-glance"
        id="mc-glance"
        data-variant={plotted ? "plotted" : "specimen"}
        aria-labelledby="mc-h-glance"
      >
        <h2 className="mc-section-head" id="mc-h-glance">
          {plotted ? "At a glance" : "Every numeric result"}
        </h2>
        <ol
          ref={listRef}
          className="mc-figures"
          data-variant="specimen"
          style={{ "--mc-figure-ems": widestRun(shown) } as CSSProperties}
        >
          {shown.map((result) => (
            <Specimen
              key={result.observationId}
              card={card}
              result={result}
              selected={selectedId === result.observationId}
              onSelect={onSelect}
              details={railDetails}
            />
          ))}
        </ol>
        <p className="mc-glance-caption">
          {plotted
            ? plottedCaption(shown)
            : "Each result with every model in its own report and evaluation, on that comparison’s scale. Results from different reports are never compared."}
        </p>
      </section>
    );
  }

  const picks = card.headline.picks;
  return (
    <section
      className="mc-section mc-glance"
      id="mc-glance"
      data-variant="figures"
      aria-labelledby="mc-h-glance"
    >
      <h2 className="mc-section-head" id="mc-h-glance">
        At a glance
      </h2>
      {picks.length > 0 ? (
        <ol
          ref={listRef}
          className="mc-figures"
          style={{ "--mc-figure-ems": widestRun(picks) } as CSSProperties}
        >
          {picks.map((result) => (
            <li key={result.observationId}>
              <Figure
                card={card}
                result={result}
                selected={selectedId === result.observationId}
                onSelect={onSelect}
              />
              {railDetails && selectedId === result.observationId && (
                <ToDetails />
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mc-glance-caption">
          No result on this card shares its report and evaluation with another
          model, so none is compared here.
        </p>
      )}
      {picks.length > 0 && (
        <p className="mc-glance-caption">{card.headline.caption}</p>
      )}
    </section>
  );
}
