import type { CSSProperties } from "react";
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

/** The two ends of a figure's strip, and the caveat a range scale carries. */
function ScaleEnds({ scale }: { scale: ScaleSpec }) {
  if (scale.kind === "none" || !scale.ticks.length) return null;
  const first = scale.ticks[0];
  const last = scale.ticks[scale.ticks.length - 1];
  return (
    <span className="mc-figure-scale" aria-hidden="true">
      <span>{endLabel(first)}</span>
      {scale.kind === "range" && (
        <span className="mc-figure-scale-note">range, not from zero</span>
      )}
      {scale.kind === "signed" && (
        <span className="mc-figure-scale-note">zero line</span>
      )}
      <span>{endLabel(last)}</span>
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
 * A figure grown into its full comparison: every model in the exact cohort
 * on the figure's own scale, each name a card link, this model outlined.
 */
function Specimen({
  card,
  result,
  selected,
  onSelect,
}: {
  card: ModelCard;
  result: CardResult;
  selected: boolean;
  onSelect: (observationId: string, el: HTMLElement) => void;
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
}: {
  card: ModelCard;
  selectedId: string | null;
  onSelect: (observationId: string, el: HTMLElement) => void;
}) {
  if (card.density === "registered" || card.density === "registry-only")
    return null;
  const all = card.chapters.flatMap((chapter) => chapter.results);

  if (card.density === "specimen" || card.density === "plotted") {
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
            />
          ))}
        </ol>
        <p className="mc-glance-caption">
          {plotted
            ? `This model is plotted without a number: ${
                shown.length === 1 ? "its cell is" : "its cells are"
              } shown among the models in the same report that printed one. Hollow is never zero.`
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
