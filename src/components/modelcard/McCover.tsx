import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent, ReactNode, RefObject } from "react";
import { ArrowUpRight } from "lucide-react";
import type {
  CardRole,
  FamilyNode,
  ModelCard,
} from "../../lib/modelCard.types";
import { cardDate } from "../../lib/modelCard";
import { longestSegment } from "../../lib/identityName";
import { useCountUp, useSlidingIndicator } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { inApp } from "../journal/FigureChip";
import { McDateline } from "./McDateline";
import { ModelCardLink } from "./ModelCardLink";
import { plural, scrollToElement } from "./McInspector";

const ROLE: Record<CardRole, string> = {
  "current-registry": "Current release",
  "historical-comparator": "Historical comparator",
  "base-checkpoint": "Base checkpoint",
  "registry-only": "Registry only",
};

/** Links shown before the rest fold into "All n configurations". */
const SWITCHER_VISIBLE = 8;

/**
 * The numeral appears only from 10 numeric results, and it counts up from
 * there too. Counting from zero would paint a display-size "0" and then
 * lone single digits for the first frames, each of which reads as a score.
 */
const NUMERAL_FLOOR = 10;

/**
 * The configurations released together: the base identity and every
 * identity the release registry records as its harness configuration.
 * Each keeps its own count; nothing moves between them.
 */
function configurations(card: ModelCard): FamilyNode[] {
  const harness = card.family.edges.filter(
    (edge) => edge.relation === "harness-configuration-of",
  );
  const id = card.identity.id;
  const root =
    harness.find((edge) => edge.from === id)?.to ??
    (harness.some((edge) => edge.to === id) ? id : null);
  if (!root) return [];
  const members = new Set([
    root,
    ...harness.filter((edge) => edge.to === root).map((edge) => edge.from),
  ]);
  const nodes = card.family.nodes.filter((node) => members.has(node.id));
  return [
    ...nodes.filter((node) => node.id === root),
    ...nodes.filter((node) => node.id !== root),
  ];
}

/** "Codex" for "DeepSeek V4.1 Flash · Codex" beside its base identity. */
const configurationLabel = (node: FamilyNode, rootName: string) =>
  node.name.startsWith(`${rootName} · `)
    ? node.name.slice(rootName.length + 3)
    : node.name;

function Switcher({ card }: { card: ModelCard }) {
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const nodes = configurations(card);
  const currentId = card.identity.id;
  // ModelCardLink has no way to say "this page", so the current entry's
  // link is marked here, before the indicator below looks for it. Every
  // other entry loses the mark: the switcher stays mounted from card to card.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    for (const link of nav.querySelectorAll<HTMLAnchorElement>("a.mc-switch")) {
      if (link.closest<HTMLElement>(".mc-switch-item")?.dataset.current)
        link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }, [currentId]);
  useSlidingIndicator(listRef, 'a[aria-current="page"]', currentId);
  if (nodes.length < 2) return null;
  const rootName = nodes[0].name;
  // The current configuration is always among the visible links.
  const at = nodes.findIndex((node) => node.current);
  const visible =
    at < SWITCHER_VISIBLE
      ? nodes.slice(0, SWITCHER_VISIBLE)
      : [...nodes.slice(0, SWITCHER_VISIBLE - 1), nodes[at]];
  const rest = nodes.filter((node) => !visible.includes(node));
  // A plain click on the page's own entry stays put (it would only close
  // the selected result); a modified click still opens it in a new tab.
  const stay = (event: MouseEvent) => {
    if (!inApp(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  // Each link shows its own count ("Codex 2"); its accessible name stays
  // "<Name> model card" and the count follows it as its own words. No
  // shared name here: the switcher itself persists from card to card
  // (view-transition-name mc-switcher) while the rest crossfades.
  const item = (node: FamilyNode) => (
    <li
      key={node.id}
      className="mc-switch-item"
      data-current={node.current || undefined}
      onClickCapture={node.current ? stay : undefined}
    >
      <ModelCardLink modelId={node.id} className="mc-switch">
        <span className="mc-switch-name" aria-hidden="true">
          {configurationLabel(node, rootName)}
        </span>
        <span className="sr-only">{node.name}</span>
        <span className="mc-switch-count" aria-hidden="true">
          {node.numeric}
        </span>
      </ModelCardLink>
      <span className="sr-only">
        , {plural(node.numeric, "numeric result")}
      </span>
    </li>
  );
  return (
    <nav ref={navRef} className="mc-switcher" aria-label="Configurations">
      <p className="mc-switcher-title">
        {nodes.length} configurations, released together · each keeps its own
        results
      </p>
      <ul
        ref={listRef}
        className="mc-switch-list has-sliding-indicator"
        data-indicator-style="underline"
      >
        {visible.map(item)}
      </ul>
      {rest.length > 0 && (
        <details className="mc-switcher-more">
          <summary>All {nodes.length} configurations</summary>
          <ul className="mc-switch-list">{rest.map(item)}</ul>
        </details>
      )}
    </nav>
  );
}

/** The release line: verified, recorded but unverified, or not established. */
function ReleaseWords({ card }: { card: ModelCard }) {
  const { release } = card;
  if (release.state === "verified" && release.releasedAt) {
    const verified = release.verifiedAt ?? release.registry?.verifiedAt;
    const words = verified ? `verified ${cardDate(verified)}` : "verified";
    return (
      <span className="mc-release" data-state="verified">
        Released {cardDate(release.releasedAt)} ·{" "}
        {release.sourceUrl ? (
          <a href={release.sourceUrl} target="_blank" rel="noreferrer">
            {words}
            <span className="sr-only">
              {" "}
              against the release source (opens in a new tab)
            </span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        ) : (
          words
        )}
      </span>
    );
  }
  if (release.state === "recorded-unverified" && release.releasedAt)
    return (
      <span className="mc-release" data-state="recorded-unverified">
        Release date recorded as {cardDate(release.releasedAt)} in the{" "}
        {release.recordedIn ?? "score import"} · not verified
      </span>
    );
  return (
    <span className="mc-release" data-state="not-established">
      Release date not established
    </span>
  );
}

/** "17 without a number (13 not reported · 4 plotted without a number)". */
function withoutClause(card: ModelCard) {
  const c = card.coverage;
  if (!c.nonnumeric) return null;
  const kinds = [
    c.notReported && `${c.notReported.toLocaleString("en")} not reported`,
    c.unlabeled &&
      `${c.unlabeled.toLocaleString("en")} plotted without a number`,
    c.notApplicable && `${c.notApplicable.toLocaleString("en")} not applicable`,
  ].filter(Boolean);
  return `${c.nonnumeric.toLocaleString("en")} without a number (${kinds.join(" · ")})`;
}

/** The facts under the numeral (or in its place), in reading order. */
function coverageFacts(card: ModelCard, { reports = true } = {}) {
  const c = card.coverage;
  return [
    `of ${plural(c.cells, "cell")}`,
    withoutClause(card),
    // A fourth kind of missing, counted only where a report records its
    // table grid; elsewhere absences are never inferred.
    c.absentPairs !== null &&
      `${c.absentPairs.toLocaleString("en")} absent from ${
        c.reports === 1 ? "its recorded table" : "their recorded tables"
      }`,
    reports && plural(c.reports, "report"),
    plural(c.evaluations, "evaluation"),
    plural(c.domains, "capability", "capabilities"),
  ].filter((fact): fact is string => Boolean(fact));
}

/**
 * The count of numeric results at display size. It is the shared count-up
 * (useCountUp, the hook behind CountValue, with CountValue's markup), run
 * over the distance above the floor, so the figure on screen travels from
 * 10 to the count and never shows a single digit. It counts once, and on a
 * change travels from the figure shown; under reduced motion it is the
 * final count from the first paint. Assistive technology reads the exact
 * count only.
 */
function Numeral({ value }: { value: number }) {
  const target = Math.max(0, value - NUMERAL_FLOOR);
  const [ref, counted] = useCountUp(target);
  // Once the count has landed it stays. Under load the hook's fallback can
  // show the final count before its first count-up starts from the floor;
  // a count that has arrived never runs backwards.
  const [landed, setLanded] = useState<number | null>(null);
  if (counted === target && landed !== target) setLanded(target);
  const above = landed === target ? target : counted;
  const shown = Math.min(value, above + NUMERAL_FLOOR);
  return (
    <strong
      className="mc-numeral"
      data-count={shown === value ? "settled" : "counting"}
      ref={(node: HTMLElement | null) => {
        ref.current = node;
      }}
    >
      <span aria-hidden="true">{shown.toLocaleString("en")}</span>
      <span className="sr-only">{value.toLocaleString("en")}</span>
    </strong>
  );
}

/**
 * A report number in the cover's small print. It jumps to that report under
 * Sources without writing a fragment into the URL, which the app owns.
 */
function RefLink({ n }: { n: number }) {
  return (
    <a
      className="mc-ref"
      href={`#mc-source-${n}`}
      aria-label={`report ${n}`}
      onClick={(event) => {
        const target = document.getElementById(`mc-source-${n}`);
        if (!target) return;
        event.preventDefault();
        target.focus({ preventScroll: true });
        scrollToElement(target);
      }}
    >
      [{n}]
    </a>
  );
}

/**
 * Below 10 numeric results the count is not a figure: the same facts are
 * written in words. A zero is never drawn as a digit either: it would read
 * as a score, so the card says what is true instead.
 */
function CoverageWords({ card }: { card: ModelCard }) {
  const c = card.coverage;
  if (c.numeric > 0)
    return (
      <p className="mc-facts-line">
        <span className="mc-facts-lead">
          {plural(c.numeric, "numeric result")} in {plural(c.reports, "report")}
        </span>
        {coverageFacts(card, { reports: false }).map((fact) => (
          <span key={fact}> · {fact}</span>
        ))}
      </p>
    );
  let words: string;
  let caption: ReactNode;
  if (card.density === "plotted") {
    words = "No numeric results";
    caption = [
      c.unlabeled && `${plural(c.unlabeled, "cell")} plotted without a number`,
      c.notReported && `${plural(c.notReported, "cell")} not reported`,
      c.notApplicable && `${plural(c.notApplicable, "cell")} not applicable`,
      plural(c.reports, "report"),
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (card.density === "registered") {
    words = "No imported results";
    const retrieved = card.sources.filter(
      (s) => s.status === "retrieved-no-scores",
    );
    caption = (
      <>
        {card.pricing.state === "not-in-ledger"
          ? "No report in this snapshot includes it."
          : "Priced in the ledger; no report in this snapshot includes it."}
        {retrieved.map((s) => (
          <span key={s.number}>
            {" "}
            The report “{s.source.name}” <RefLink n={s.number} /> was retrieved
            and publishes no scores.
          </span>
        ))}
      </>
    );
  } else {
    words = "Registry only";
    caption =
      card.pricing.state === "not-in-ledger"
        ? "Not in the pricing ledger · no benchmark observations are imported"
        : "No benchmark observations are imported";
  }
  return (
    <div className="mc-words" data-density={card.density}>
      <p className="mc-words-figure">{words}</p>
      <p className="mc-words-caption">{caption}</p>
    </div>
  );
}

/**
 * The card's cover. A registration plate hangs in the hang lane beside the
 * kicker line; the poster name sits on the cover plate and crosses its
 * bottom seam; the count of numeric results (10 or more only) shares the
 * name's baseline. Under both runs one rule to the page edge: the caption
 * hangs from it under the numeral, and the dateline hangs from it too, so
 * the count's baseline becomes the model's timeline. Then the standfirst,
 * the names reports used, and the configurations released together.
 */
export function McCover({
  card,
  titleRef,
  actions,
}: {
  card: ModelCard;
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** Card-level actions (open in Model scores, download) under the deck. */
  actions?: ReactNode;
}) {
  const { identity } = card;
  const parts = identity.nameParts;
  const numeral = card.showNumeral;
  const lifecycle = identity.apiLifecycle;
  const hasMeta =
    identity.aliases.length > 0 ||
    Boolean(identity.auditNote) ||
    (card.route === "registry-only" && Boolean(card.release.registry));
  return (
    <header
      className="mc-cover"
      data-numeral={numeral || undefined}
      data-config={parts.config !== null || undefined}
      style={{ "--mc-chars": longestSegment(parts) } as CSSProperties}
    >
      <div className="mc-plate" aria-hidden="true" />
      <span className="mc-regplate" aria-hidden="true">
        <CompanyMark provider={identity.provider} size={26} />
      </span>
      <p className="mc-cover-kicker">
        <span className="mc-regplate-inline" aria-hidden="true">
          <CompanyMark provider={identity.provider} size={18} />
        </span>
        <span className="mc-provider">{identity.provider}</span>
        <span className="mc-role" data-role={identity.role}>
          {ROLE[identity.role]}
        </span>
        {lifecycle && (
          <span className="mc-lifecycle">
            {lifecycle.label}
            {lifecycle.sourceUrl && (
              <>
                {" "}
                <a href={lifecycle.sourceUrl} target="_blank" rel="noreferrer">
                  (API docs
                  <span className="sr-only">, opens in a new tab</span>
                  <ArrowUpRight size={12} aria-hidden="true" />)
                </a>
              </>
            )}
          </span>
        )}
        <ReleaseWords card={card} />
      </p>
      <h1
        className="page-title mc-title"
        id="mc-title"
        ref={titleRef}
        tabIndex={-1}
      >
        <span className="mc-name">{parts.base}</span>
        {parts.config !== null && (
          <span className="mc-config">
            {parts.separator}
            {parts.config}
          </span>
        )}
      </h1>
      {numeral && (
        <p className="mc-numeral-block">
          <Numeral value={card.coverage.numeric} />
        </p>
      )}
      <span className="mc-rule" aria-hidden="true" />
      {numeral ? (
        <p className="mc-numeral-caption">
          <span className="mc-numeral-label">numeric results</span>
          {coverageFacts(card).map((fact) => (
            <span key={fact}> · {fact}</span>
          ))}
        </p>
      ) : (
        <div className="mc-coverage-words">
          <CoverageWords card={card} />
        </div>
      )}
      <div className="mc-dateline-slot">
        <McDateline card={card} variant="cover" />
      </div>
      <div className="mc-cover-notes">
        <div className="mc-cover-lede">
          <p className="mc-deck">{card.deck}</p>
          {actions}
        </div>
        {(hasMeta || configurations(card).length > 1) && (
          <div className="mc-cover-aside">
            {hasMeta && (
              <dl className="mc-meta">
                {identity.aliases.length > 0 && (
                  <div className="mc-meta-row">
                    <dt>Reported as</dt>
                    <dd>
                      {identity.aliases.map((alias, i) => (
                        <span key={alias.label} className="mc-alias">
                          {i > 0 && <span aria-hidden="true"> · </span>}“
                          {alias.label}”{" "}
                          {alias.sourceNumbers.map((n) => (
                            <RefLink key={n} n={n} />
                          ))}
                        </span>
                      ))}
                    </dd>
                  </div>
                )}
                {card.route === "registry-only" && card.release.registry && (
                  <div className="mc-meta-row">
                    <dt>Release registry</dt>
                    <dd>
                      <a
                        href={card.release.registry.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {card.release.registry.sourceTitle}
                        <span className="sr-only"> (opens in a new tab)</span>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </a>{" "}
                      · verified {cardDate(card.release.registry.verifiedAt)}
                    </dd>
                  </div>
                )}
                {identity.auditNote && (
                  <div className="mc-meta-row">
                    <dt>
                      {card.route === "registry-only"
                        ? "Registry notes"
                        : "Note"}
                    </dt>
                    <dd>{identity.auditNote}</dd>
                  </div>
                )}
              </dl>
            )}
            <Switcher card={card} />
          </div>
        )}
      </div>
    </header>
  );
}
