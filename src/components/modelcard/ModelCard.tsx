import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { ArrowDownToLine, ArrowUpRight } from "lucide-react";
import type { ModelCard as CardData } from "../../lib/modelCard.types";
import { getModelCard } from "../../lib/modelCardData";
import { prefersReducedMotion } from "../../lib/motion";
import {
  providerColor,
  scoreCsv,
  scoreObservations,
} from "../../lib/modelScores";
import { downloadFile } from "../../lib/catalog";
import { McChapters } from "./McChapters";
import { McCover } from "./McCover";
import { McCoverage } from "./McCoverage";
import { McEndmatter } from "./McEndmatter";
import { McFamily } from "./McFamily";
import { McHeadline } from "./McHeadline";
import {
  McInspector,
  evaluationLabel,
  plural,
  resultIndex,
  scrollToElement,
  spokenValue,
} from "./McInspector";
import type { CardSection } from "./McInspector";
import { McRateCard } from "./McRateCard";
import { McScopeNotes } from "./McScopeNotes";
import { modelCardHref } from "./ModelCardLink";
import "./modelcard.css";

type Props = {
  modelId: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenModelCard: (
    id: string,
    o?: { observationId?: string; shared?: HTMLElement | null },
  ) => void;
  onOpenScores: (modelId: string) => void;
  onOpenSource: (sourceId: string, metricId?: string, modelId?: string) => void;
};

/**
 * One identity's Model Card (docs/DESIGN.md, "Model Cards"). The route is
 * resolved once: a score identity or a registry-only release gets its card;
 * any other id gets an alert and nothing else, because showing a
 * neighbouring model's results under this id would be a substitution.
 */
export function ModelCard(p: Props) {
  const { card } = getModelCard(p.modelId);
  if (!card) return <UnknownCard id={p.modelId} titleRef={p.titleRef} />;
  return <CardView {...p} card={card} />;
}

function UnknownCard({
  id,
  titleRef,
}: {
  id: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <article className="mc mc-unknown" aria-labelledby="mc-title">
      <header className="mc-cover" data-route="unknown">
        <h1
          className="page-title mc-title"
          id="mc-title"
          ref={titleRef}
          tabIndex={-1}
        >
          <span className="mc-name">Model not found</span>
        </h1>
      </header>
      <div role="alert" className="mc-alert">
        <p>
          {id
            ? `No model with the id “${id}” is in this snapshot.`
            : "No model id was given."}{" "}
          No other model was substituted.
        </p>
        {/* A plain link: Model scores opens on its own default, not on a
            model this card would have had to guess. */}
        <a className="button" href="/dashboard?view=models">
          Browse Model scores <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}

/** Where the inspector lives: the sticky rail, a side sheet or a bottom sheet. */
type Layout = "rail" | "side" | "bottom";
// Measured on the card's own box (it spans the page gutters), so the
// thresholds are the ones in the spec: rail at 1180, bottom sheet below 700.
const layoutFor = (width: number): Layout =>
  width >= 1180 ? "rail" : width >= 700 ? "side" : "bottom";

const readObservation = () =>
  typeof window === "undefined"
    ? null
    : new URLSearchParams(window.location.search).get("mcObs");

/** Moves focus to a section's heading (or the section), then scrolls to it. */
function focusSection(target: HTMLElement | null) {
  if (!target) return;
  const heading =
    target.matches("h1, h2, h3")
      ? target
      : target.querySelector<HTMLElement>("h2, h3");
  const focusable = heading ?? target;
  if (!focusable.hasAttribute("tabindex")) focusable.tabIndex = -1;
  focusable.focus({ preventScroll: true });
  scrollToElement(target);
}

function CardView({
  card,
  titleRef,
  onOpenScores,
  onOpenSource,
}: Props & { card: CardData }) {
  const rootRef = useRef<HTMLElement>(null);
  const id = card.identity.id;
  const index = useMemo(() => resultIndex(card), [card]);

  /* ---- Where the inspector lives, from the card's own width ---- */
  // Unknown until measured, so a sheet never opens (and steals focus) for a
  // layout the first paint would not have used.
  const [layout, setLayout] = useState<Layout | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const width = root.getBoundingClientRect().width;
      if (width > 0) setLayout(layoutFor(width));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  /* ---- One polite live region for the card ---- */
  const [live, setLive] = useState("");
  const announce = useCallback(
    // A repeated message still gets read: it differs by a no-break space.
    (text: string) =>
      setLive((current) => (current === text ? `${text} ` : text)),
    [],
  );

  /* ---- The selected result, mirrored to mcObs ---- */
  const [selectedId, setSelectedId] = useState<string | null>(readObservation);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  // What opened the inspector, so closing it returns focus there.
  const origin = useRef<HTMLElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const selected = selectedId ? (index.get(selectedId)?.result ?? null) : null;
  const missing = selectedId && !selected ? selectedId : null;

  useEffect(() => {
    // The selection lives in the URL with replaceState, so it can be shared
    // and survives a reload, without a history entry per click.
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") !== "model" || params.get("model") !== id) return;
    if (params.get("mcObs") === selectedId) return;
    if (selectedId) params.set("mcObs", selectedId);
    else params.delete("mcObs");
    history.replaceState(
      history.state,
      "",
      `${location.pathname}?${params}${location.hash}`,
    );
  }, [id, selectedId]);

  useEffect(() => {
    // Back and Forward within this card, and a card link naming a result
    // on this very card (the app keeps the card mounted for those).
    const fromHistory = () => setSelectedId(readObservation());
    const fromLink = (event: Event) => {
      const detail = (event as CustomEvent<{
        modelId?: string;
        observationId?: string;
      }>).detail;
      if (detail?.modelId !== id) return;
      if (document.activeElement instanceof HTMLElement)
        origin.current = document.activeElement;
      setSelectedId(detail.observationId ?? null);
    };
    window.addEventListener("popstate", fromHistory);
    window.addEventListener("unibench:open-model-card", fromLink);
    return () => {
      window.removeEventListener("popstate", fromHistory);
      window.removeEventListener("unibench:open-model-card", fromLink);
    };
  }, [id]);

  const close = useCallback(() => {
    const current = selectedRef.current;
    if (!current) return;
    const root = rootRef.current;
    const back =
      origin.current?.isConnected
        ? origin.current
        : root?.querySelector<HTMLElement>(
            `[data-observation-id="${CSS.escape(current)}"], [data-observation="${CSS.escape(current)}"]`,
          );
    origin.current = null;
    returnFocus.current = back ?? null;
    setSelectedId(null);
    announce("Closed the selected result.");
  }, [announce]);

  // Focus returns once the sheet (if any) has closed: a modal dialog makes
  // everything behind it inert until then.
  useEffect(() => {
    if (selectedId || !returnFocus.current) return;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target.isConnected) target.focus();
  }, [selectedId]);

  const select = useCallback(
    (observationId: string, el: HTMLElement) => {
      // Activating the selected result again closes it, like a disclosure.
      if (selectedRef.current === observationId) {
        origin.current = el;
        close();
        return;
      }
      origin.current = el;
      setSelectedId(observationId);
      const entry = index.get(observationId);
      if (entry)
        announce(
          `Selected: ${evaluationLabel(entry.result)}, ${spokenValue(
            entry.result,
          )}, report ${entry.result.sourceNumber}.`,
        );
    },
    [announce, close, index],
  );

  // Selecting a figure above the fold, before the rail has stuck, would
  // open the chain below the viewport: bring the rail up to its sticky
  // place, as far as the selected figure stays on screen.
  useEffect(() => {
    if (!selectedId || layout !== "rail") return;
    const inner = rootRef.current?.querySelector<HTMLElement>(".mc-rail-inner");
    const from = origin.current;
    if (!inner || !from?.isConnected) return;
    const stick = parseFloat(getComputedStyle(inner).top) || 0;
    const top = inner.getBoundingClientRect().top;
    if (top <= stick + 1 || top < window.innerHeight * 0.4) return;
    const by = Math.min(top - stick, from.getBoundingClientRect().top - stick);
    if (by > 8)
      window.scrollBy({
        top: by,
        behavior: prefersReducedMotion() ? "instant" : "smooth",
      });
  }, [selectedId, layout]);

  // In the rail, Escape closes the selection from anywhere on the page. A
  // sheet is a modal dialog and handles Escape itself.
  useEffect(() => {
    if (!selectedId || layout !== "rail") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedId, layout, close]);

  // A deep link (mcObs in the URL) names a result: once the card is laid
  // out, bring its row beside the rail and let Escape return focus to it.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !layout) return;
    arrived.current = true;
    const first = selectedRef.current;
    if (!first || !index.has(first)) return;
    const row = rootRef.current?.querySelector<HTMLElement>(
      `[data-observation-id="${CSS.escape(first)}"]`,
    );
    if (!row) return;
    origin.current = row;
    if (layout === "rail") row.scrollIntoView({ block: "center" });
  }, [layout, index]);

  /* ---- Report filter, set by the coverage map ---- */
  const [reportFilter, setReportFilter] = useState<number | null>(null);
  const filterByReport = useCallback(
    (n: number | null) => {
      setReportFilter(n);
      if (n === null) {
        announce("Showing every report.");
        return;
      }
      const source = card.sources.find((s) => s.number === n);
      const count = card.chapters.reduce(
        (sum, chapter) =>
          sum + chapter.results.filter((r) => r.sourceNumber === n).length,
        0,
      );
      announce(
        `Showing only report ${n}${source ? `, ${source.source.name}` : ""}: ${plural(count, "result")}.`,
      );
      // The rows it filters are above the map: take the reader (and the
      // keyboard) to them.
      focusSection(document.getElementById("mc-results"));
    },
    [announce, card],
  );

  /* ---- Section order, by density ---- */
  const d = card.density;
  const hasCells = card.coverage.cells > 0;
  const showCoverage =
    d === "instrument" ||
    ((d === "compact" || d === "specimen") && card.coverage.reports >= 2);
  // With one to three results the family explains the identity better than
  // anything below it, so it moves up under the figures.
  const familyEarly = d === "specimen" || d === "plotted";
  const showScope = card.reviews.length > 0;
  const hasChapters =
    d === "instrument" ||
    d === "compact" ||
    (d === "specimen" && card.coverage.nonnumeric > 0);

  const slot = (sectionId: string, children: ReactNode) => (
    <div className="mc-slot" id={sectionId} key={sectionId}>
      {children}
    </div>
  );
  const family = slot("mc-sec-family", <McFamily card={card} />);
  const headline = (
    <McHeadline
      key="glance"
      card={card}
      selectedId={selectedId}
      onSelect={select}
    />
  );
  // Five equal figures need the card's full measure, so they span the rail
  // lane and the rail begins beside what follows. Specimens and hollow
  // figures are the results themselves: they stay in the flow, beside the
  // rail their selection opens.
  const wideGlance = d === "instrument" || d === "compact";
  const flow: ReactNode[] = [
    !wideGlance && headline,
    familyEarly && family,
    hasChapters && (
      <McChapters
        key="chapters"
        card={card}
        selectedId={selectedId}
        reportFilter={reportFilter}
        onClearReportFilter={() => filterByReport(null)}
        onSelect={select}
      />
    ),
    showCoverage &&
      slot(
        "mc-sec-coverage",
        <McCoverage
          card={card}
          reportFilter={reportFilter}
          onReportFilter={filterByReport}
        />,
      ),
    !familyEarly && family,
    slot("mc-sec-price", <McRateCard card={card} />),
    showScope &&
      slot("mc-sec-scope", <McScopeNotes card={card} onSelect={select} />),
  ];
  const glance =
    d === "specimen"
      ? "Every numeric result"
      : d === "registered" || d === "registry-only"
        ? null
        : "At a glance";
  const sections: CardSection[] = [
    glance && { id: "mc-glance", label: glance },
    familyEarly && { id: "mc-sec-family", label: "Family" },
    (d === "instrument" || d === "compact") && {
      id: "mc-results",
      label: "Results by capability",
    },
    d === "specimen" &&
      hasChapters && { id: "mc-results", label: "Other cells in these reports" },
    showCoverage && {
      id: "mc-sec-coverage",
      label: "Where the evidence comes from",
    },
    !familyEarly && { id: "mc-sec-family", label: "Family" },
    { id: "mc-sec-price", label: "Price" },
    showScope && { id: "mc-sec-scope", label: "Scope notes" },
    card.sources.length > 0 && { id: "mc-sec-sources", label: "Sources" },
  ].filter((section): section is CardSection => Boolean(section));

  const jump = useCallback((target: string) => {
    const chapter = target.startsWith("chapter:")
      ? document.getElementById(`mc-kicker-${target.slice(8)}`)
      : null;
    focusSection(chapter ?? document.getElementById(target));
  }, []);

  const skipTarget = hasChapters
    ? "mc-results"
    : d === "specimen" || d === "plotted"
      ? "mc-glance"
      : null;

  const copyLink = useCallback(() => {
    const url = `${location.origin}${modelCardHref(id, selectedRef.current ?? undefined)}`;
    const done = () => announce("Link copied.");
    const failed = () =>
      announce("The link could not be copied; it is in the address bar.");
    if (navigator.clipboard?.writeText)
      navigator.clipboard.writeText(url).then(done, failed);
    else failed();
  }, [announce, id]);

  const actions =
    card.route === "identity" && hasCells ? (
      <div className="mc-actions">
        <button
          type="button"
          className="button"
          onClick={() => onOpenScores(id)}
        >
          Open in Model scores <ArrowUpRight size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="button"
          onClick={() =>
            downloadFile(
              `unibench-${id}-model-card.csv`,
              scoreCsv(scoreObservations.filter((o) => o.modelId === id)),
              "text/csv;charset=utf-8",
            )
          }
        >
          <ArrowDownToLine size={15} aria-hidden="true" /> Download CSV
          <span className="sr-only">
            {" "}
            of {plural(card.coverage.cells, "cell")} for {card.identity.name}
          </span>
        </button>
      </div>
    ) : null;

  const rail = layout === "rail" && hasCells;
  const inspector = {
    card,
    result: selected,
    missing,
    onClose: close,
    onOpenSource,
    onSelect: select,
    onCopyLink: copyLink,
  };

  return (
    <article
      ref={rootRef}
      className="mc"
      aria-labelledby="mc-title"
      data-model-card={id}
      data-density={d}
      data-route={card.route}
      data-layout={layout ?? undefined}
      // Cohort charts draw this identity in its provider's ink.
      style={
        {
          "--ev-cohort-current-ink": providerColor(card.identity.provider),
        } as CSSProperties
      }
    >
      {skipTarget && (
        <a
          className="mc-skip"
          href={`#${skipTarget}`}
          onClick={(event) => {
            // Focus moves without a fragment in the URL, which the app owns.
            event.preventDefault();
            focusSection(document.getElementById(skipTarget));
          }}
        >
          Skip to results
        </a>
      )}
      <McCover card={card} titleRef={titleRef} actions={actions} />
      <div className="mc-body" data-rail={rail || undefined}>
        {wideGlance && headline}
        <div className="mc-flow">{flow}</div>
        {rail && (
          <div className="mc-rail">
            <div className="mc-rail-inner">
              <McInspector
                {...inspector}
                mode="rail"
                sections={sections}
                onJump={jump}
              />
            </div>
          </div>
        )}
      </div>
      <McEndmatter card={card} onOpenSource={onOpenSource} />
      {layout && layout !== "rail" && hasCells && (
        <McInspector
          {...inspector}
          mode="sheet"
          sheet={layout === "bottom" ? "bottom" : "side"}
        />
      )}
      <p id="mc-live" className="sr-only" role="status" aria-live="polite">
        {live}
      </p>
    </article>
  );
}
