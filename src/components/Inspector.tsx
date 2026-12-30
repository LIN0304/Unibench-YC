import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  GitCompareArrows,
  X,
} from "lucide-react";
import type { Benchmark } from "../lib/catalog";
import {
  atlas,
  namedToday,
  domainFor,
  evidenceLabels,
  leafLabel,
  references,
  safeUrl,
} from "../lib/catalog";
import {
  catalogMappingCoverage,
  catalogScoreCohorts,
} from "../lib/catalogScores";
import type { CatalogScoreCohort } from "../lib/catalogScores";
import { formatDay } from "../lib/modelCardLayout";
import { motionMs, prefersReducedMotion } from "../lib/motion";
import { domains, ontologyFacets } from "../data/ontology";
import { domainColor } from "./CapabilityMap";
import { EvidenceMark } from "./evidence/EvidenceMark";
import { unitWords } from "./evidence/UnitGlyph";
import {
  reviewsForBenchmark,
  reviewVerdictLabels,
} from "../lib/benchmarkReviews";
import "./inspector.css";

/*
 * The record inspector: one catalog record as a sheet of facts.
 *
 * Where it lives follows the workspace grid's own breakpoint. From 1,251px
 * the grid has two columns and the inspector is the sticky rail beside the
 * catalog (inspector.css keeps it under the top bar). Below that the grid is
 * one column and the aside sits in the page; a record the reader picks there
 * by tapping the map or a catalog row also opens as a sheet (a side sheet
 * from 700px, a bottom sheet below), so the choice shows where the reader is
 * instead of somewhere down the page. A page load, a restored URL, Back, the
 * command palette and a galaxy planet never open it: only a gesture does.
 *
 * Closing the sheet keeps the selection (the map ring, its edges and the URL
 * stay); the rail's and the inline aside's Close deselect, as before. Either
 * way focus returns to what opened the record, or to the nearest control
 * that can still take it, never to the page body.
 */

/** The workspace grid's two-column threshold (readability.css is one column to 1,250px). */
const RAIL_MIN = 1251;
/** Below this the sheet rises from the bottom; from it, it slides in from the right. */
const SIDE_MIN = 700;
/** How long a press or key stays the reason for the next selection. */
const GESTURE_MS = 600;

type Focusable = HTMLElement | SVGElement;
type Gesture = {
  element: Focusable;
  /** When the page finished handling it (while `live`, when it happened). */
  at: number;
  /** Still inside the task that handled it, the render it caused included. */
  live: boolean;
  opensSheet: boolean;
};

/*
 * The gesture store. It listens from import, not from the component,
 * because the gesture that matters often comes while no inspector is
 * mounted: after Close deselects, the next row's click is what mounts it.
 * Capturing, so it runs before the control's own handler selects anything.
 */
const INVOKER_REGIONS = "#benchmark-universe, .catalog-panel, .cx";
// The galaxy's planets select without opening anything: the 3D map is the
// reader's own view, and "Record details" asks for the record explicitly.
const SHEET_REGIONS =
  "#benchmark-universe:not(.galaxy-map-panel), .catalog-panel";
const FOCUSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role="button"]';
const TEXT_ENTRY =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

let lastGesture: Gesture | null = null;
const gestureListeners = new Set<(gesture: Gesture) => void>();

function rememberGesture(event: Event) {
  if (
    event.type === "keydown" &&
    (event as KeyboardEvent).key !== "Enter" &&
    (event as KeyboardEvent).key !== " "
  )
    return;
  const target = event.target;
  if (!(target instanceof Element) || !target.closest(INVOKER_REGIONS)) return;
  // Typing in the catalog's search field (a space, Enter to submit) and
  // clicking into it choose nothing: they are never the reason a record
  // opens.
  if (target.closest(TEXT_ENTRY)) return;
  const element = (target.closest(FOCUSABLE) ?? target) as Focusable;
  const gesture: Gesture = {
    element,
    at: performance.now(),
    live: true,
    opensSheet: Boolean(target.closest(SHEET_REGIONS)),
  };
  lastGesture = gesture;
  // The 600ms run from when the page has handled the gesture, so a slow
  // render of the record it chose never outlasts its own reason: a click's
  // update commits in this task's microtasks, before this timer.
  window.setTimeout(() => {
    gesture.live = false;
    gesture.at = performance.now();
  }, 0);
  for (const listener of gestureListeners) listener(gesture);
}

/** The stored gesture if it is recent, taken so it opens at most one sheet. */
function takeGesture(): Gesture | null {
  const gesture = lastGesture;
  if (!gesture) return null;
  if (!gesture.live && performance.now() - gesture.at > GESTURE_MS) return null;
  lastGesture = null;
  return gesture;
}

type GestureWindow = Window & { __inspectorGesture?: (event: Event) => void };
if (typeof window !== "undefined") {
  // A hot reload re-imports this module: the old listener goes first.
  const w = window as GestureWindow;
  if (w.__inspectorGesture) {
    document.removeEventListener("click", w.__inspectorGesture, true);
    document.removeEventListener("keydown", w.__inspectorGesture, true);
  }
  w.__inspectorGesture = rememberGesture;
  document.addEventListener("click", rememberGesture, true);
  document.addEventListener("keydown", rememberGesture, true);
}

const sideFor = (): "side" | "bottom" =>
  window.innerWidth >= SIDE_MIN ? "side" : "bottom";

function canTakeFocus(el: Element | null | undefined): el is Focusable {
  if (!el || !el.isConnected) return false;
  if (!(el instanceof HTMLElement || el instanceof SVGElement)) return false;
  if (el.closest("[inert], dialog:not([open])")) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (
    el instanceof HTMLElement &&
    el.tabIndex < 0 &&
    !el.hasAttribute("tabindex")
  )
    return false;
  if (el instanceof SVGElement && !el.hasAttribute("tabindex")) return false;
  return typeof el.checkVisibility === "function"
    ? el.checkVisibility({ visibilityProperty: true })
    : el.getClientRects().length > 0;
}

/*
 * Focus goes back to the control that opened the record, or, when that is
 * gone (filtered out, another view), to the map's roving dot, the galaxy
 * canvas, the catalog's heading, and last the aside itself. It lands below
 * the sticky top bar, scrolled only as far as it has to be.
 */
function returnFocus(invoker: Focusable | null, aside: HTMLElement | null) {
  const chain: (Element | null)[] = [
    invoker,
    document.querySelector('.map-node[tabindex="0"]'),
    document.querySelector('.galaxy-canvas[tabindex="0"]'),
    document.querySelector(".catalog-panel .panel-title"),
    aside,
  ];
  for (const el of chain) {
    if (!canTakeFocus(el)) continue;
    el.focus({ preventScroll: true });
    if (document.activeElement !== el) continue;
    const bar = document.querySelector(".topbar")?.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    if (box.top < (bar?.bottom ?? 0) + 8 || box.bottom > window.innerHeight - 8)
      el.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      });
    return;
  }
}

/*
 * The rail's lane (from 1,251px). The aside sticks 12px under the top bar,
 * but a sticky box leaves with its grid once the grid's end rises past it:
 * at the foot of the page that would carry the heading and Close up under
 * the top bar. And the compare tray stands its own offset above the
 * viewport's foot, which its published --tray-h (its height) leaves out.
 * So the rail ends 12px above whichever comes first, the viewport's foot,
 * the tray or the grid's end, and as the grid's end rises its body
 * shortens while the heading stays put. The 12px above the grid's end also
 * absorbs a frame of scrolling the page does ahead of this listener. This
 * is layout that follows the scroll one to one, not motion.
 */
function useRailLane(panel: { current: HTMLElement | null }) {
  useEffect(() => {
    const aside = panel.current;
    const grid = aside?.parentElement;
    if (!aside || !grid?.matches(".workspace-grid")) return;
    const wide = window.matchMedia(`(min-width: ${RAIL_MIN}px)`);
    let written = "";
    let frame = 0;
    const measure = () => {
      let foot = 12;
      if (wide.matches) {
        // The tray's own place, not its rect: it rises in on a transform.
        const tray = document.querySelector<HTMLElement>(".compare-tray");
        if (tray?.offsetHeight) {
          const offset = parseFloat(getComputedStyle(tray).bottom) || 0;
          foot = Math.max(foot, offset + tray.offsetHeight + 12);
        }
        const end = grid.getBoundingClientRect().bottom;
        foot = Math.max(foot, window.innerHeight - end + 12);
      }
      const value = `${Math.ceil(foot)}px`;
      if (value === written) return;
      written = value;
      aside.style.setProperty("--inspector-foot", value);
    };
    // Scrolling measures at once, so the rail keeps pace with the page;
    // everything else waits for a frame.
    const later = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", later);
    wide.addEventListener("change", later);
    const resized =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    resized?.observe(grid);
    // The tray writes --tray-h on <html> as it arrives, resizes and leaves.
    const restyled = new MutationObserver(later);
    restyled.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style"],
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", later);
      wide.removeEventListener("change", later);
      resized?.disconnect();
      restyled.disconnect();
      aside.style.removeProperty("--inspector-foot");
    };
  }, [panel]);
}

/** "percent", "Elo", "US dollars": the unit as words, without its direction. */
const spokenUnit = (cohort: CatalogScoreCohort) =>
  unitWords(cohort.unit, cohort.direction).replace(
    /, (higher|lower) is better$/,
    "",
  );

/** The cohort's own cells, each kind in its own words: "7 numeric · 1 not reported". */
function cohortCounts(cohort: CatalogScoreCohort) {
  const { numeric, notReported, plottedWithoutNumber, notApplicable } =
    cohort.counts;
  return [
    { state: "numeric" as const, n: numeric, words: "numeric" },
    { state: "not-reported" as const, n: notReported, words: "not reported" },
    {
      state: "unlabeled-chart-point" as const,
      n: plottedWithoutNumber,
      words: "plotted without a number",
    },
    {
      state: "not-applicable" as const,
      n: notApplicable,
      words: "not applicable",
    },
  ].filter((part) => part.state === "numeric" || part.n > 0);
}

/*
 * A note's own words, with each ISO day in it printed the page's way
 * ("OSWorld uses 8 Aug 2026 offline tasks"); the machine-readable day stays
 * on the <time>. split() with a capturing group puts the days at odd places.
 */
function withDays(text: string) {
  return text.split(/\b(20\d\d-\d\d-\d\d)\b/).map((part, i) =>
    i % 2 ? (
      <time key={i} dateTime={part}>
        {formatDay(part)}
      </time>
    ) : (
      part
    ),
  );
}

/*
 * A rationale line with the source catalog's own words in it (its category,
 * in curly quotes) marks those words as verbatim: "Composite indices" there
 * is the source's label for a kind of record, not a figure.
 */
function withQuotes(text: string) {
  return text.split(/(“[^”]*”)/).map((part, i) =>
    i % 2 ? (
      <span key={i} data-verbatim="">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

const sentence = (text: string) =>
  text ? text[0].toUpperCase() + text.slice(1) : text;

type Props = {
  item: Benchmark;
  outsideCohort: boolean;
  onShow: () => void;
  compared: boolean;
  saved: boolean;
  onCompare: () => void;
  onSave: () => void;
  onClose: () => void;
  onLeaf: (id: string) => void;
  onRelease: (name: string) => void;
  /** Opens one report's cohort for this record in Model scores. */
  onOpenScores?: (sourceId: string, benchmarkId: string) => void;
};

type SheetState = "closed" | "open" | "leaving";

export function Inspector(props: Props) {
  const { item: b, onClose } = props;
  const panel = useRef<HTMLElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);
  // What opened the current record: the element focus returns to.
  const invoker = useRef<Focusable | null>(null);
  const [sheet, setSheetState] = useState<SheetState>("closed");
  const sheetState = useRef<SheetState>("closed");
  const setSheet = (next: SheetState) => {
    sheetState.current = next;
    setSheetState(next);
  };
  const [side, setSide] = useState<"side" | "bottom">("side");
  const leaveTimer = useRef(0);
  // A record shown in the sheet is already on screen when the sheet closes:
  // the aside shows it at rest instead of disclosing it a second time.
  const [restingId, setRestingId] = useState<string | null>(null);
  useRailLane(panel);

  const openSheet = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    setSide(sideFor());
    setSheet("open");
  }, []);

  /* The sheet closes to the selection it showed: nothing is deselected. */
  const finishSheet = useCallback((id: string) => {
    window.clearTimeout(leaveTimer.current);
    const dialog = sheetRef.current;
    if (dialog?.open) dialog.close();
    if (sheetState.current === "closed") return;
    setSheet("closed");
    setRestingId(id);
    returnFocus(invoker.current, panel.current);
  }, []);

  const closeSheet = useCallback(() => {
    if (sheetState.current !== "open") return;
    setSheet("leaving");
    // An exit never waits for animationend: the kill rules for reduced
    // motion remove the animation, so the timer (0 then) closes it.
    const ms = motionMs("--motion-disclose", 200);
    const id = b.id;
    if (ms <= 0) finishSheet(id);
    else leaveTimer.current = window.setTimeout(() => finishSheet(id), ms);
  }, [b.id, finishSheet]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // Opened: the dialog enters the top layer, and the record's name takes
  // focus so a screen reader starts at the record, not at Close.
  useLayoutEffect(() => {
    const dialog = sheetRef.current;
    if (sheet !== "open" || !dialog || dialog.open) return;
    dialog.showModal();
    dialog
      .querySelector<HTMLElement>("#inspector-title")
      ?.focus({ preventScroll: true });
  }, [sheet]);

  // While it is open the sheet follows the window: past the rail threshold
  // the record belongs in the rail, and the sheet's side follows 700px.
  useEffect(() => {
    if (sheet === "closed") return;
    const onResize = () => {
      if (window.innerWidth >= RAIL_MIN) finishSheet(b.id);
      else setSide(sideFor());
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [sheet, b.id, finishSheet]);

  // A record chosen by a gesture (a dot, a tile, a catalog row) names its
  // invoker, and below the rail threshold opens the sheet. Runs at mount
  // too, so the row that brings the inspector back opens it.
  const shownFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (shownFor.current === b.id) return;
    shownFor.current = b.id;
    const gesture = takeGesture();
    invoker.current = gesture?.element ?? null;
    if (gesture?.opensSheet && window.innerWidth < RAIL_MIN) openSheet();
  }, [b.id, openSheet]);

  // Tapping the record that is already selected changes nothing in the
  // page, so below the rail it opens the sheet for that record.
  const current = useRef({ id: b.id, name: b.name });
  current.current = { id: b.id, name: b.name };
  useEffect(() => {
    const onGesture = (gesture: Gesture) => {
      window.setTimeout(() => {
        // Taken by a change of record: that change decides.
        if (lastGesture !== gesture || !gesture.opensSheet) return;
        if (window.innerWidth >= RAIL_MIN || sheetState.current !== "closed")
          return;
        const { id, name } = current.current;
        const el = gesture.element;
        const label = el.getAttribute("aria-label") ?? "";
        const row = el
          .closest("[data-record-id]")
          ?.getAttribute("data-record-id");
        const names =
          label === `Inspect ${name}` ||
          label === `Inspect details for ${name}` ||
          (row === id && el.matches(".benchmark-name"));
        if (!names) return;
        lastGesture = null;
        invoker.current = el;
        openSheet();
      }, 0);
    };
    gestureListeners.add(onGesture);
    return () => {
      gestureListeners.delete(onGesture);
    };
  }, [openSheet]);

  // "View record" on the map's plate and "Record details" in the galaxy ask
  // for the record explicitly: the sheet below the rail threshold, the rail
  // (scrolled to and focused) from it.
  useLayoutEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ invoker?: Focusable } | null>)
        .detail;
      if (detail?.invoker) invoker.current = detail.invoker;
      if (window.innerWidth < RAIL_MIN) {
        openSheet();
        return;
      }
      const aside = panel.current;
      if (!aside) return;
      aside.scrollIntoView({
        block: "start",
        behavior: prefersReducedMotion() ? "instant" : "smooth",
      });
      aside.focus({ preventScroll: true });
    };
    window.addEventListener("unibench:open-inspector", onOpen);
    return () => window.removeEventListener("unibench:open-inspector", onOpen);
  }, [openSheet]);

  // The rail's and the inline aside's Close deselect; the inspector is gone
  // after this render, so focus moves on in the same task, never via body.
  const closeRecord = () => {
    const target = invoker.current;
    flushSync(() => onClose());
    returnFocus(target, null);
  };
  const onAsideKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    closeRecord();
  };
  const onSheetKey = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Escape") return;
    // Handled here, so the browser's own cancel never closes it abruptly.
    event.preventDefault();
    event.stopPropagation();
    closeSheet();
  };
  const onSheetCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    closeSheet();
  };
  // A click on the backdrop lands on the dialog itself, outside its box.
  const onSheetClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) closeSheet();
  };
  // The browser closed it itself (a forced close): keep the state in step.
  const onSheetClosed = () => {
    if (sheetState.current !== "closed") finishSheet(b.id);
  };

  const inSheet = sheet !== "closed";
  const recordProps = { ...props, onClose: closeRecord };
  return (
    <>
      <aside
        className="inspector panel"
        aria-label="Benchmark inspector"
        tabIndex={-1}
        ref={panel}
        onKeyDown={onAsideKey}
        data-sheet={inSheet ? "open" : undefined}
      >
        {inSheet ? (
          <>
            <div className="inspector-heading">
              <span className="inspector-kicker">Record</span>
            </div>
            <p className="inspector-placeholder">Record open in a sheet</p>
          </>
        ) : (
          <RecordSheet
            {...recordProps}
            scroller={panel}
            arrival={restingId === b.id ? "rest" : undefined}
            onDismiss={closeRecord}
          />
        )}
      </aside>
      {inSheet && (
        <dialog
          ref={sheetRef}
          className="inspector-sheet"
          aria-labelledby="inspector-title"
          data-side={side}
          data-leaving={sheet === "leaving" || undefined}
          onKeyDown={onSheetKey}
          onCancel={onSheetCancel}
          onClick={onSheetClick}
          onClose={onSheetClosed}
        >
          <RecordSheet
            {...recordProps}
            arrival="sheet"
            onDismiss={closeSheet}
            // A leaf, a report or "Show in catalog" changes the catalog
            // behind the sheet: the sheet steps aside so the reader sees
            // the result, and the selection stays.
            onLeaf={(id) => {
              closeSheet();
              props.onLeaf(id);
            }}
            onRelease={(name) => {
              closeSheet();
              props.onRelease(name);
            }}
            onShow={() => {
              closeSheet();
              props.onShow();
            }}
            onOpenScores={
              props.onOpenScores &&
              ((sourceId, benchmarkId) => {
                // The page is about to change: the sheet leaves the top
                // layer first, so the view transition carries the page.
                window.clearTimeout(leaveTimer.current);
                sheetState.current = "closed";
                sheetRef.current?.close();
                props.onOpenScores?.(sourceId, benchmarkId);
              })
            }
          />
        </dialog>
      )}
    </>
  );
}

/*
 * One record: the heading (kicker and Close) and the record's facts. The
 * aside and the sheet render the same sheet of facts, never both at once,
 * so the title's id and the headings are never duplicated.
 */
function RecordSheet({
  item: b,
  outsideCohort,
  onShow,
  compared,
  saved,
  onCompare,
  onSave,
  onLeaf,
  onRelease,
  onOpenScores,
  onDismiss,
  arrival,
  scroller,
}: Props & {
  onDismiss: () => void;
  /** "sheet": the sheet's slide is the arrival; "rest": already seen. */
  arrival?: "sheet" | "rest";
  scroller?: { current: HTMLElement | null };
}) {
  const mentions = atlas.crosswalk.filter((c) => c.catalog_id === b.id);
  const reviewScope = reviewsForBenchmark(b.id);
  const linkedReview = reviewScope.applicable[0];
  const researchId = linkedReview?.researchRecordIds[0];
  const cohorts = catalogScoreCohorts(b.id);
  const mapping = catalogMappingCoverage();
  const primary = b.classification.primaryDomain;
  const primaryDomain = domainFor(primary);
  const leafDomain = (id: string) =>
    domains.find((d) => d.children.some((c) => c.id === id))?.id ??
    id.split(".")[0];
  const primaryLeaves = b.classification.leaves.filter(
    (id) => leafDomain(id) === primary,
  );
  const alsoAssigned = b.classification.domains.filter((d) => d !== primary);
  const record = useRef<HTMLDivElement>(null);
  // The record the inspector opened with discloses from the heading's
  // seam; every later record crossfades in its place (see inspector.css).
  // Once another record has been shown, the rest are all swaps.
  const openedWith = useRef(b.id);
  const swapped = useRef(false);
  if (b.id !== openedWith.current) swapped.current = true;
  // A different record starts at its own name, not partway down the last
  // record's sections.
  const shownId = useRef(b.id);
  useLayoutEffect(() => {
    if (shownId.current === b.id) return;
    shownId.current = b.id;
    if (scroller?.current) scroller.current.scrollTop = 0;
    record.current?.closest(".inspector-sheet-body")?.scrollTo({ top: 0 });
  }, [b.id, scroller]);
  // Compare and Save acknowledge a change of their own state on this
  // record, not the arrival of a record that happens to be saved.
  const committed = useRef({ id: b.id, compared, saved });
  const sameRecord = committed.current.id === b.id;
  const comparedAck = sameRecord && committed.current.compared !== compared;
  const savedAck = sameRecord && committed.current.saved !== saved;
  useEffect(() => {
    committed.current = { id: b.id, compared, saved };
  });
  const ink = (id: string) =>
    ({ "--ev-ink": domainColor(id) }) as CSSProperties;
  const leafButton = (id: string) => (
    <button
      key={id}
      className="inspector-leaf"
      onClick={() => onLeaf(id)}
      aria-label={`${leafLabel(id)}: show catalog records`}
    >
      {leafLabel(id)}
      <ArrowUpRight size={12} aria-hidden="true" />
    </button>
  );
  const body = (
    <>
      {outsideCohort && (
        <div className="inspector-scope-note" role="status">
          <span>This record is outside the current filters.</span>
          <button className="text-button" onClick={onShow}>
            Show in catalog <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="inspector-identity">
        <p className="inspector-id">
          <span className="inspector-id-number">{b.id}</span>
          <span className="inspector-id-kind">{sentence(b.kind)}</span>
          <span
            className="entity-glyph ev-ink"
            style={ink(primary)}
            aria-hidden="true"
          >
            <svg width="28" height="28" viewBox="0 0 40 40" focusable="false">
              <path
                d="M20 3 35 12v17l-15 8L5 29V12zM5 12l15 9 15-9M20 21v16M20 3v18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
            </svg>
          </span>
        </p>
        <h2 className="inspector-title" id="inspector-title" tabIndex={-1}>
          {b.name}
        </h2>
        <p className="inspector-subtitle">{b.source}</p>
        <div className="inspector-actions">
          <button
            className={`button small ${compared ? "is-selected" : ""}`}
            onClick={onCompare}
          >
            {/* Keyed so the new icon acknowledges the change as it lands. */}
            <span
              className="inspector-ack"
              key={String(compared)}
              data-ack={comparedAck || undefined}
            >
              {compared ? (
                <Check size={13} aria-hidden="true" />
              ) : (
                <GitCompareArrows size={13} aria-hidden="true" />
              )}
            </span>{" "}
            {compared ? "In comparison" : "Compare"}
          </button>
          <button
            className="icon-button inspector-save"
            onClick={onSave}
            aria-label={saved ? "Remove from watchlist" : "Save to watchlist"}
            aria-pressed={saved}
          >
            <span
              className="inspector-ack"
              key={String(saved)}
              data-ack={savedAck || undefined}
            >
              <Bookmark
                size={14}
                fill={saved ? "currentColor" : "none"}
                aria-hidden="true"
              />
            </span>
          </button>
        </div>
      </div>

      <section className="inspector-section" aria-labelledby="inspector-h-path">
        <div className="inspector-section-head">
          <h3 className="inspector-h3" id="inspector-h-path">
            Ontology path
          </h3>
          <span className="inspector-chip">
            {sentence(b.classification.confidence)}
          </span>
        </div>
        {/* A list diagram: the root, the primary capability and its leaves,
            with other assignments on a dashed branch. Static structure: it
            arrives with the record and never draws itself. */}
        <ol className="inspector-path" aria-label="Ontology path">
          <li data-level="1">
            <span className="inspector-path-node">
              <span className="inspector-path-root" aria-hidden="true" />
              Capabilities
            </span>
            <ol>
              <li data-level="2">
                <span className="inspector-path-elbow" aria-hidden="true" />
                {alsoAssigned.length > 0 && (
                  // The root's line runs on past the primary capability only
                  // to reach the branch, so it is dashed like the branch.
                  <span
                    className="inspector-path-rail"
                    data-to="branch"
                    aria-hidden="true"
                  />
                )}
                <span className="inspector-path-node">
                  <span
                    className="inspector-path-square ev-ink"
                    style={ink(primary)}
                    aria-hidden="true"
                  />
                  <span className="sr-only">Primary capability: </span>
                  {primaryDomain?.shortLabel || "Unresolved"}
                </span>
                <ol>
                  <li data-level="3">
                    <span className="inspector-path-elbow" aria-hidden="true" />
                    {primaryLeaves.length ? (
                      <span className="inspector-leaves">
                        {primaryLeaves.map(leafButton)}
                      </span>
                    ) : (
                      <span className="inspector-path-none">
                        No detailed capability under{" "}
                        {primaryDomain?.shortLabel || "Unresolved"}
                      </span>
                    )}
                  </li>
                </ol>
              </li>
              {alsoAssigned.length > 0 && (
                <li data-branch="">
                  <span className="inspector-path-elbow" aria-hidden="true" />
                  <span className="inspector-path-also">Also assigned:</span>
                  <span className="inspector-also-list">
                    {alsoAssigned.map((d) => {
                      const leaves = b.classification.leaves.filter(
                        (id) => leafDomain(id) === d,
                      );
                      return (
                        <span className="inspector-also" key={d}>
                          <span className="inspector-path-node">
                            <span
                              className="inspector-path-square ev-ink"
                              style={ink(d)}
                              aria-hidden="true"
                            />
                            {domainFor(d)?.shortLabel || d}
                          </span>
                          {leaves.length > 0 && (
                            <span className="inspector-leaves">
                              {leaves.map(leafButton)}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </span>
                </li>
              )}
            </ol>
          </li>
        </ol>
        <details className="classification-rationale inspector-why">
          <summary>Why this classification?</summary>
          <ul>
            {b.classification.rationale.map((r, i) => (
              <li key={i}>{withQuotes(r)}</li>
            ))}
          </ul>
          <p className="small-note">
            Specific benchmark identity rules take precedence over broad
            source-category labels.
          </p>
        </details>
      </section>

      <section
        className="inspector-section"
        aria-labelledby="inspector-h-identity"
      >
        <h3 className="inspector-h3" id="inspector-h-identity">
          Evidence and identity
        </h3>
        <dl className="detail-grid">
          {/* The source catalog's category is its own label, printed as
              it wrote it ("Composite indices" names a kind of record). */}
          {(
            [
              ["Family", b.family],
              ["Version / track", b.version_or_track || "Not specified"],
              ["Source category", b.category, true],
              [
                "Evidence",
                evidenceLabels[b.verification_status] || b.verification_status,
              ],
              ["Source checked", formatDay(b.checked_on) || "Undated"],
              [
                "Numeric scores",
                "Not in the source catalog; see Reported results below",
              ],
            ] as [string, string, boolean?][]
          ).map(([label, value, verbatim]) => (
            <div className="detail-pair" key={label}>
              <dt>{label}</dt>
              <dd data-verbatim={verbatim ? "" : undefined}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        className="inspector-section inspector-results"
        aria-labelledby="inspector-h-results"
      >
        <h3 className="inspector-h3" id="inspector-h-results">
          Reported results in this snapshot
        </h3>
        {cohorts.length ? (
          <>
            <p className="inspector-caption">
              Linked through the score dataset's catalog mapping; results belong
              to each report.
            </p>
            {/* One row per report and evaluation. Each is its own cohort:
                its counts are its own cells, and nothing adds them up. */}
            <ul className="inspector-cohorts">
              {cohorts.map((c) => (
                <li key={`${c.sourceId}|${c.benchmarkId}`}>
                  <button
                    className="inspector-cohort"
                    onClick={() => onOpenScores?.(c.sourceId, c.benchmarkId)}
                  >
                    <span className="sr-only">Open in Model scores: </span>
                    <span className="inspector-cohort-report">
                      {c.sourceName}
                    </span>
                    {/* Its own column, level with the report's first line:
                        a long report name wraps beside it, never under it. */}
                    <span className="inspector-cohort-date">
                      <span className="sr-only">, </span>
                      {c.publishedAt ? formatDay(c.publishedAt) : "Undated"}
                    </span>
                    <span
                      className="inspector-cohort-evaluation"
                      data-verbatim=""
                    >
                      {c.benchmarkName}
                    </span>
                    <span className="inspector-cohort-unit">
                      <span data-verbatim="">{spokenUnit(c)}</span>
                      {` · ${c.direction} is better`}
                    </span>
                    <span className="inspector-cohort-counts">
                      {cohortCounts(c).map((part, i, parts) => (
                        <span
                          className="inspector-cohort-count"
                          key={part.state}
                        >
                          <EvidenceMark state={part.state} size={12} />
                          {`${part.n} ${part.words}`}
                          {i < parts.length - 1 && (
                            <span className="sr-only">,</span>
                          )}
                        </span>
                      ))}
                    </span>
                    <ArrowUpRight
                      className="inspector-cohort-go"
                      size={14}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="inspector-mapping-note">
            No score evaluation is mapped to this record. The catalog mapping
            links {mapping.linked} of {mapping.total} evaluations in the Model
            scores snapshot.
          </p>
        )}
      </section>

      <section
        className="inspector-section"
        aria-labelledby="inspector-h-review"
      >
        <h3 className="inspector-h3" id="inspector-h-review">
          Benchmark review
        </h3>
        {reviewScope.applicable.length ? (
          reviewScope.applicable.map((review) => (
            <p key={review.id} className="small-note inspector-review">
              <strong>
                {review.reviewer} · {reviewVerdictLabels[review.verdict]}
              </strong>
              <br />
              {review.benchmarkName} · reviewed{" "}
              {formatDay(review.reviewedAt) || "Undated"}
              <br />
              {review.summary}
            </p>
          ))
        ) : (
          <p className="small-note">
            {reviewScope.related.length
              ? "A related review exists, but its verdict does not apply to this record's exact version or implementation."
              : "No applicable external review is recorded. Source verification and a benchmark audit are separate."}
          </p>
        )}
        <a
          className="button small inspector-review-link"
          href={`/dashboard?view=reviews&catalog=${encodeURIComponent(b.id)}${researchId ? `&review=${encodeURIComponent(researchId)}` : ""}`}
        >
          Inspect review scope <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      </section>

      {Object.keys(b.classification.facets).length > 0 && (
        <section
          className="inspector-section"
          aria-labelledby="inspector-h-facets"
        >
          <h3 className="inspector-h3" id="inspector-h-facets">
            Evaluation facets
          </h3>
          <div className="facet-list">
            {Object.entries(b.classification.facets).map(([key, values]) => {
              const f = ontologyFacets.find((f) => f.id === key);
              return (
                <div key={key}>
                  <span>{f?.label || key}</span>
                  <strong>
                    {values
                      .map((v) => f?.values.find((x) => x.id === v)?.label || v)
                      .join(", ")}
                  </strong>
                </div>
              );
            })}
          </div>
          <p className="small-note">
            Inferred navigation metadata. Verify task and protocol details at
            the source.
          </p>
        </section>
      )}

      <section className="inspector-section" aria-labelledby="inspector-h-refs">
        <h3 className="inspector-h3" id="inspector-h-refs">
          Source references
        </h3>
        {references(b).map(([label, url]) => (
          <a
            className="source-link"
            key={label}
            href={safeUrl(url)!}
            target="_blank"
            rel="noreferrer"
          >
            <span>
              <strong>{label}</strong>
              <small>{new URL(url).hostname.replace("www.", "")}</small>
            </span>
            <span className="sr-only"> (opens in a new tab)</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        ))}
      </section>

      {b.notes && (
        <section
          className="inspector-section"
          aria-labelledby="inspector-h-notes"
        >
          <h3 className="inspector-h3" id="inspector-h-notes">
            Source qualifications
          </h3>
          {/* The source catalog's own qualification, as it wrote it. */}
          <p className="inspector-note" data-verbatim="">
            {b.notes}
          </p>
        </section>
      )}

      <section
        className="inspector-section"
        aria-labelledby="inspector-h-mentions"
      >
        <div className="inspector-section-head">
          <h3 className="inspector-h3" id="inspector-h-mentions">
            Report mentions
          </h3>
          <span className="inspector-chip">{mentions.length}</span>
        </div>
        {mentions.length ? (
          mentions.map((c, i) => (
            <details className="mention-detail" key={`${c.release}-${i}`}>
              <summary>
                {c.release}
                <ChevronRight size={14} aria-hidden="true" />
              </summary>
              <p>{namedToday(c.reported_benchmark)}</p>
              <p className="small-note">{c.link_relation}</p>
              <p className="small-note">{withDays(c.conditions_or_notes)}</p>
              <button
                className="text-button"
                onClick={() => onRelease(c.release)}
              >
                Explore report <ArrowUpRight size={12} aria-hidden="true" />
              </button>
            </details>
          ))
        ) : (
          <p className="small-note">
            Discovered through a source collection. No mention captured in the
            selected release reports.
          </p>
        )}
      </section>
    </>
  );
  return (
    <>
      <div className="inspector-heading">
        <span className="inspector-kicker">Record</span>
        <button
          className="icon-button inspector-close"
          aria-label="Close inspector"
          onClick={onDismiss}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {/* Everything below the heading belongs to one record and is keyed by
          its id: another record replaces it with a crossfade (unrelated
          records never morph into each other), while the heading and its
          close button stay still under the pointer. */}
      {arrival === "sheet" ? (
        <div className="inspector-sheet-body">
          <div
            className="inspector-record"
            key={b.id}
            data-arrival="sheet"
            ref={record}
          >
            {body}
          </div>
        </div>
      ) : (
        <div
          className="inspector-record"
          key={b.id}
          ref={record}
          data-arrival={arrival ?? (swapped.current ? "swap" : "open")}
        >
          {body}
        </div>
      )}
    </>
  );
}
