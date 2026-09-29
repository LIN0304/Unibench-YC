import { useEffect, useRef } from "react";
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from "react";
import { ArrowUpRight, Link2, X } from "lucide-react";
import type {
  CardResult,
  CardSource,
  ModelCard,
  RankEntry,
  ScaleSpec,
} from "../../lib/modelCard.types";
import { cardDate } from "../../lib/modelCard";
import type { CardSourceInput } from "../../lib/modelCard";
import {
  cohortPeers,
  getModelCard,
  identityName,
} from "../../lib/modelCardData";
import { frontierModelById } from "../../lib/modelScores";
import { findCapability } from "../../data/ontology";
import { prefersReducedMotion } from "../../lib/motion";
import { CohortChart } from "../evidence/CohortChart";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { RankMark } from "../evidence/RankMark";
import { unitWords } from "../evidence/UnitGlyph";
import { ModelCardLink } from "./ModelCardLink";

/* ---- Words the card shell shares --------------------------------------- */
/* The cover, the figures, the inspector and the endmatter all say the same
   things about a result; these keep them saying it the same way. */

/** A card link's visible name, or the id when a name is not in this snapshot. */
export const nameOf = (id: string) => identityName(id) ?? id;
export const providerOf = (id: string) =>
  frontierModelById.get(id)?.provider ?? "Unknown";

/** "9 Jul 2026", or "Undated" for a report that prints no date. */
export const dateWords = (iso: string | null | undefined) =>
  iso ? cardDate(iso) : "Undated";

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

// Bundles record a protocol as "<source id>" or "<source id> / <protocol>":
// only the part after the slash is a protocol a reader would recognise.
const SLUG = /^[a-z0-9]+(?:[-.][a-z0-9]+)*$/;
export function protocolOf(result: CardResult): string | null {
  const recorded = result.evaluation.protocol?.trim();
  if (!recorded) return null;
  const slash = recorded.indexOf(" / ");
  const words = slash >= 0 ? recorded.slice(slash + 3).trim() : recorded;
  if (!words || (slash < 0 && SLUG.test(words))) return null;
  return words;
}

/** "Terminal-Bench 2.1 (Pass@1) · instruct", never naming a protocol twice. */
export function evaluationLabel(result: CardResult) {
  const name = result.evaluation.name;
  const protocol = protocolOf(result);
  return protocol && !name.toLowerCase().includes(protocol.toLowerCase())
    ? `${name} · ${protocol}`
    : name;
}

/** "58 percent", "90.6 score": the printed value with its unit spoken. */
export function spokenValue(result: CardResult) {
  if (result.state !== "numeric") return result.stateLabel;
  const unit = result.evaluation.unit;
  const shown = result.displayValue;
  if (unit === "%")
    return shown.includes("%")
      ? shown.replace(/\s*%/g, " percent")
      : `${shown} percent`;
  // The unit as the glyph speaks it ("US dollars" for USD), without the
  // direction, which the caller adds where it belongs.
  const spoken = unitWords(unit, "higher").replace(/, higher is better$/, "");
  return shown.toLowerCase().includes(unit.toLowerCase())
    ? shown
    : `${shown} ${spoken}`;
}

/** "tied, 1 of 9" / "5 of 9" / "only result in this report". */
export function rankWords(rank: RankEntry | null) {
  if (!rank) return null;
  if (!rank.rankable) return "only result in this report";
  return `${rank.tied ? "tied, " : ""}${rank.position} of ${rank.cohortSize}`;
}

/**
 * A result's full accessible name, the same sentence wherever it can be
 * selected: evaluation, the verbatim value in words, unit and direction,
 * its place in its exact cohort, and the report it came from.
 */
export function resultName(card: ModelCard, result: CardResult) {
  const source = card.sources.find((s) => s.number === result.sourceNumber);
  const report = `report ${result.sourceNumber}${source ? `, ${source.source.name}` : ""}`;
  const date = source?.source.publishedAt
    ? `published ${cardDate(source.source.publishedAt)}`
    : "undated";
  const own = result.ownProviderReport
    ? `, report by ${card.identity.provider}`
    : "";
  if (result.state !== "numeric")
    return `${evaluationLabel(result)}: ${result.stateLabel} by ${report}, ${date}${own}. Not zero.`;
  const rank = rankWords(result.rank);
  // spokenValue already speaks the unit ("58 percent"), so only the
  // direction follows it: "58 percent, higher is better", never the unit
  // twice.
  const direction =
    result.evaluation.direction === "higher"
      ? "higher is better"
      : "lower is better";
  return `${evaluationLabel(result)}: ${spokenValue(result)}, ${direction}${
    rank ? `, ${rank}` : ""
  } in ${report}, ${date}${own}.`;
}

/** Every result on a card by observation id, with the capability it sits in. */
export function resultIndex(card: ModelCard) {
  const index = new Map<string, { result: CardResult; chapter: string }>();
  for (const chapter of card.chapters)
    for (const result of chapter.results)
      index.set(result.observationId, {
        result,
        chapter: chapter.domain.label,
      });
  return index;
}

/**
 * The exact cohort a result belongs to, as the data layer ranked it. A
 * result without a number has no rank of its own, so its cohort is read
 * from the rank of a peer that printed one: the same report and evaluation,
 * so the same cells and the same scale. Nothing is re-ranked here.
 */
export function comparisonFor(
  result: CardResult,
): { rank: RankEntry; scale: ScaleSpec } | null {
  if (result.rank) return { rank: result.rank, scale: result.scale };
  const peers = cohortPeers(result.sourceId, result.evaluation.id);
  const anchor = peers?.cells.find((cell) => cell.value !== null);
  if (!anchor) return null;
  const peerCard = getModelCard(anchor.modelId).card;
  const peer = peerCard
    ? resultIndex(peerCard).get(anchor.observationId)
    : null;
  return peer?.result.rank
    ? { rank: peer.result.rank, scale: peer.result.scale }
    : null;
}

/** Scrolls to an element, instantly when motion is reduced. */
export function scrollToElement(element: Element | null) {
  element?.scrollIntoView({
    block: "start",
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}

const sha12 = (source: CardSource) =>
  (source.source as CardSourceInput).sha256?.slice(0, 12) ?? null;

function coordinates(result: CardResult) {
  const at = result.sourceCoordinates;
  if (!at) return null;
  const parts = [
    at.table && `table “${at.table}”`,
    at.row !== undefined && `row ${at.row}`,
    at.column !== undefined && `column ${at.column}`,
    at.line !== undefined && `line ${at.line}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/* ---- The inspector ----------------------------------------------------- */

/** A section of the card the "In this card" list can jump to. */
export type CardSection = { id: string; label: string };

type Props = {
  card: ModelCard;
  result: CardResult | null;
  mode: "rail" | "sheet";
  onClose: () => void;
  onOpenSource: (sourceId: string, metricId?: string, modelId?: string) => void;
  /** Moves the selection to another result on this card ("Also reported in"). */
  onSelect?: (observationId: string, el: HTMLElement) => void;
  /** An mcObs that names no result on this card. */
  missing?: string | null;
  /** Where a sheet enters from: the right edge, or the bottom on phones. */
  sheet?: "side" | "bottom";
  /** Copies the card's link; the shell announces the outcome. */
  onCopyLink?: () => void;
  /** Jumps to a chapter or section named in the "In this card" list. */
  onJump?: (target: string) => void;
  /** The sections this card shows, in page order (the shell decides). */
  sections?: CardSection[];
};

/**
 * The selected result as an exploded provenance chain: four offset planes
 * (claim, evaluation, report, conditions), then the full cohort with card
 * links. On a wide card it lives in the sticky rail and, with nothing
 * selected, lists what the card holds; below that it is a modal sheet.
 */
export function McInspector(props: Props) {
  if (props.mode === "sheet") return <InspectorSheet {...props} />;
  const { card, result, missing } = props;
  if (!result && !missing)
    return (
      <InThisCard card={card} onJump={props.onJump} sections={props.sections} />
    );
  return (
    <aside
      key={result?.observationId ?? missing ?? ""}
      id="mc-inspector"
      className="mc-inspector"
      data-mode="rail"
      aria-label="Selected result"
      // The "Details of this result" link after a selected figure moves
      // focus here; Close is then the next Tab.
      tabIndex={-1}
    >
      <div className="mc-inspector-bar">
        <p className="mc-inspector-kicker">Selected result</p>
        <button
          type="button"
          className="mc-inspector-close"
          onClick={props.onClose}
          aria-label="Close selected result"
          title="Close (Esc)"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {result ? <Chain {...props} result={result} /> : <NotOnCard />}
    </aside>
  );
}

function NotOnCard() {
  return (
    <p className="mc-inspector-empty" role="status">
      That result is not on this card. The link may name a result from another
      model or an older snapshot.
    </p>
  );
}

/** A modal side or bottom sheet holding the same chain. */
function InspectorSheet(props: Props) {
  const { result, missing, onClose, sheet = "side" } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const open = Boolean(result || missing);
  // While the sheet slides away it keeps showing what it showed.
  const shown = useRef<{ result: CardResult | null; missing: string | null }>({
    result: null,
    missing: null,
  });
  if (open) shown.current = { result, missing: missing ?? null };
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  // Unmounting (a resize into the rail, or leaving the card) must not
  // leave a modal behind.
  useEffect(
    () => () => {
      if (ref.current?.open) ref.current.close();
    },
    [],
  );

  const current = shown.current.result;
  return (
    <dialog
      ref={ref}
      id="mc-inspector"
      className="mc-sheet"
      data-side={sheet}
      aria-labelledby="mc-sheet-title"
      // Escape closes a modal dialog natively; the card then clears the
      // selection and returns focus to what opened it.
      onClose={() => {
        if (openRef.current) onCloseRef.current();
      }}
      onClick={(event: ReactMouseEvent<HTMLDialogElement>) => {
        // A click on the backdrop lands on the dialog itself.
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div className="mc-sheet-bar">
        <h2 className="mc-sheet-title" id="mc-sheet-title">
          {current ? evaluationLabel(current) : "Selected result"}
        </h2>
        <button
          type="button"
          className="mc-inspector-close"
          onClick={onClose}
          aria-label="Close selected result"
          title="Close (Esc)"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="mc-sheet-body">
        {current ? (
          <Chain {...props} result={current} inSheet />
        ) : shown.current.missing ? (
          <NotOnCard />
        ) : null}
      </div>
    </dialog>
  );
}

/** One plane of the exploded chain. */
function Plane({
  step,
  title,
  children,
}: {
  step: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mc-plane" data-step={step}>
      <h3 className="mc-plane-title">
        <span className="mc-plane-step" aria-hidden="true">
          {step}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Chain({
  card,
  result,
  onOpenSource,
  onSelect,
  onCopyLink,
  inSheet = false,
}: Props & { result: CardResult; inSheet?: boolean }) {
  const source = card.sources.find((s) => s.number === result.sourceNumber);
  const chapter = card.chapters.find((c) =>
    c.results.some((r) => r.observationId === result.observationId),
  );
  const comparison = comparisonFor(result);
  const where = coordinates(result);
  const sha = source ? sha12(source) : null;
  const protocol = protocolOf(result);
  const numeric = result.state === "numeric";
  const direction =
    result.evaluation.direction === "higher"
      ? "Higher is better"
      : "Lower is better";
  const reviews = result.review.applicable;
  const summaryId = `mc-inspector-summary-${result.observationId}`;
  return (
    <div className="mc-chain" data-state={result.state}>
      {!inSheet && <h2 className="mc-chain-name">{evaluationLabel(result)}</h2>}
      <ol className="mc-planes">
        <li>
          <Plane step={1} title="Claim">
            <p className="mc-claim-value">
              {numeric ? (
                result.displayValue
              ) : (
                <>
                  <EvidenceMark state={result.state} size={12} />
                  <span>{result.stateLabel}</span>
                </>
              )}
            </p>
            <p className="mc-claim-unit">
              Unit “{result.evaluation.unit}” · {direction}
            </p>
            {numeric ? (
              <p className="mc-claim-rank">
                <RankMark
                  rank={result.rank}
                  ownProvider={
                    result.ownProviderReport ? card.identity.provider : null
                  }
                />
              </p>
            ) : (
              <p className="mc-claim-note">
                No number was printed for {card.identity.name} here. This is not
                zero, and it has no rank.
              </p>
            )}
            {result.isTrueZero && (
              <p className="mc-claim-note">
                The report printed a zero: a measured 0, not a missing value.
              </p>
            )}
          </Plane>
        </li>
        <li>
          <Plane step={2} title="Evaluation">
            <dl className="mc-facts">
              <dt>Evaluation</dt>
              <dd>{result.evaluation.name}</dd>
              {protocol && (
                <>
                  <dt>Protocol</dt>
                  <dd>{protocol}</dd>
                </>
              )}
              <dt>Capability</dt>
              <dd>{chapter?.domain.label ?? result.evaluation.domain}</dd>
              {result.catalogLeaves.length > 0 && (
                <>
                  <dt>Catalog</dt>
                  <dd className="mc-leaves">
                    {result.catalogLeaves.map((leaf) => (
                      <span key={leaf} className="mc-leaf">
                        {findCapability(leaf)?.label ?? leaf}
                      </span>
                    ))}
                  </dd>
                </>
              )}
            </dl>
            {result.domainAgreesWithCatalog === false && (
              <p className="mc-plane-note">
                The benchmark catalog files this evaluation under another
                capability; the card keeps the report’s own grouping.
              </p>
            )}
            {reviews.map((review) => (
              <div key={review.id} className="mc-scope-note">
                <p>
                  <span className="mc-scope-verdict">
                    Scope note · {review.verdict.replace(/-/g, " ")}
                  </span>{" "}
                  Epoch reviewed {review.benchmarkName}
                  {review.benchmarkVersion &&
                  !review.benchmarkName.includes(review.benchmarkVersion)
                    ? ` ${review.benchmarkVersion}`
                    : ""}{" "}
                  on {cardDate(review.reviewedAt)}.
                </p>
                <p>{review.summary}</p>
                <p className="mc-plane-note">
                  This verdict describes the benchmark’s scope, not{" "}
                  {card.identity.name}’s result.{" "}
                  <a href={review.reviewUrl} target="_blank" rel="noreferrer">
                    Review
                    <span className="sr-only"> (opens in a new tab)</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </a>
                </p>
              </div>
            ))}
          </Plane>
        </li>
        <li>
          <Plane step={3} title="Report">
            <p className="mc-report-line">
              <span className="mc-ref" aria-hidden="true">
                [{result.sourceNumber}]
              </span>
              <span className="sr-only">Report {result.sourceNumber}: </span>
              <span className="mc-report-name">
                {source?.source.name ?? result.sourceId}
              </span>
            </p>
            <dl className="mc-facts">
              <dt>Publisher</dt>
              <dd>{source?.publisher ?? "Not recorded"}</dd>
              <dt>Published</dt>
              <dd>{dateWords(source?.source.publishedAt)}</dd>
              {source && (
                <>
                  <dt>Retrieved</dt>
                  <dd>{cardDate(source.source.retrievedAt)}</dd>
                </>
              )}
              <dt>sha256</dt>
              <dd className="mc-code">{sha ?? "Not recorded"}</dd>
              <dt>Coordinates</dt>
              <dd>{where ?? "Not recorded in the import"}</dd>
            </dl>
            {source?.source.url && (
              <a
                className="mc-out"
                href={source.source.url}
                target="_blank"
                rel="noreferrer"
              >
                {hostOf(source.source.url)}
                <span className="sr-only">
                  , report {result.sourceNumber} (opens in a new tab)
                </span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </Plane>
        </li>
        <li>
          <Plane step={4} title="Conditions">
            <p className="mc-conditions">
              {result.conditions || "The report states no conditions."}
            </p>
            <dl className="mc-facts">
              <dt>Reported model</dt>
              <dd>{result.reportedModelLabel ?? "Not recorded"}</dd>
              <dt>Reported benchmark</dt>
              <dd>{result.reportedBenchmarkLabel ?? "Not recorded"}</dd>
            </dl>
          </Plane>
        </li>
      </ol>

      <section className="mc-inspector-cohort" aria-label="Full cohort">
        <h3 className="mc-inspector-sub">
          Everyone in this report and evaluation
        </h3>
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
          <p className="mc-plane-note">
            No model printed a number for this evaluation in this report.
          </p>
        )}
      </section>

      {result.alsoReportedIn.length > 0 && (
        <section className="mc-inspector-also" aria-label="Also reported in">
          <h3 className="mc-inspector-sub">Also reported in</h3>
          <ul>
            {result.alsoReportedIn.map((also) => (
              <li key={also.observationId}>
                <button
                  type="button"
                  className="mc-also"
                  onClick={(event) =>
                    onSelect?.(also.observationId, event.currentTarget)
                  }
                >
                  <span className="mc-ref">[{also.sourceNumber}]</span>{" "}
                  {also.displayValue}
                  <span className="mc-also-note">
                    {" "}
                    ·{" "}
                    {card.sources.find((s) => s.number === also.sourceNumber)
                      ?.source.name ?? also.sourceId}
                  </span>
                  <span className="sr-only">
                    , select this result from report {also.sourceNumber}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mc-plane-note">
            A separate comparison: a different report is never joined to this
            one.
          </p>
        </section>
      )}

      <div className="mc-inspector-actions">
        <button
          type="button"
          className="button"
          onClick={() =>
            onOpenSource(
              result.sourceId,
              result.evaluation.id,
              card.identity.id,
            )
          }
        >
          Compare in Model scores
        </button>
        {onCopyLink && (
          <button type="button" className="button" onClick={onCopyLink}>
            <Link2 size={15} aria-hidden="true" /> Copy link
          </button>
        )}
      </div>
    </div>
  );
}

/** The rail with nothing selected: what the card holds, and its sources. */
function InThisCard({
  card,
  onJump,
  sections = [],
}: {
  card: ModelCard;
  onJump?: (target: string) => void;
  sections?: CardSection[];
}) {
  const jump =
    (target: string) => (event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (!onJump) return;
      event.preventDefault();
      onJump(target);
    };
  return (
    <nav className="mc-toc" aria-label="In this card">
      <p className="mc-toc-title">In this card</p>
      <ul className="mc-toc-sections">
        {sections.map(({ id, label }) => (
          <li key={id}>
            <a href={`#${id}`} onClick={jump(id)}>
              {label}
            </a>
            {/* The capabilities nest under "Results by capability". */}
            {id === "mc-results" &&
              (card.density === "instrument" || card.density === "compact") && (
                <ol className="mc-toc-chapters">
                  {card.chapters.map((chapter) => (
                    <li key={chapter.domain.id}>
                      <a
                        href={`#mc-kicker-${chapter.domain.id}`}
                        onClick={jump(`chapter:${chapter.domain.id}`)}
                        style={
                          {
                            "--mc-domain": chapter.domain.color,
                          } as CSSProperties
                        }
                      >
                        <span className="mc-toc-name">
                          {chapter.domain.label}
                        </span>
                        <span className="mc-toc-count">
                          {chapter.results.length}
                          <span className="sr-only">
                            {" "}
                            {chapter.results.length === 1
                              ? "result"
                              : "results"}
                            , {chapter.numeric} numeric
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ol>
              )}
          </li>
        ))}
      </ul>
      {card.sources.length > 0 && (
        <>
          <p className="mc-toc-title">Reports</p>
          <ol className="mc-toc-sources">
            {card.sources.map((source) => (
              <li key={source.number}>
                <a
                  href={`#mc-source-${source.number}`}
                  onClick={jump(`mc-source-${source.number}`)}
                >
                  <span className="mc-ref">[{source.number}]</span>
                  <span className="mc-toc-name">{source.source.name}</span>
                  <span className="mc-toc-date">
                    {dateWords(source.source.publishedAt)}
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </>
      )}
      {card.coverage.cells > 0 && (
        <p className="mc-toc-hint">
          Select a result to see its value, report, conditions and full cohort
          here.
        </p>
      )}
    </nav>
  );
}
