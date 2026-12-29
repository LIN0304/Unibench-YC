import {
  Suspense,
  lazy,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, FocusEvent } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Database,
  Fingerprint,
  IdCard,
  ListFilter,
  Orbit,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import { byId, downloadFile, safeUrl } from "../../lib/catalog";
import { prefersReducedMotion, useSlidingIndicator } from "../../lib/motion";
import { useFlip } from "../../lib/flip";
import type { FlipOptions } from "../../lib/flip";
import {
  openModels as frontierModels,
  frontierModelById,
  dateNumber,
  dateString,
  observationsInWindow,
  providerColor,
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreCsv,
  openObservations as scoreObservations,
  scoreSourceById,
  scoreSources,
  timelineMax,
  timelineMin,
} from "../../lib/modelScores";
import type { ScoreObservation } from "../../lib/modelScores";
import type { CellState, RankEntry } from "../../lib/modelCard.types";
import {
  cellState,
  cellStateLabel,
  cohortIndex,
  cohortKey,
  competitionRank,
  positionOn,
  scaleFor,
} from "../../lib/cohort";
import { cohortPeers, identitySummaries } from "../../lib/modelCardData";
import { splitIdentityName } from "../../lib/identityName";
import {
  inRange,
  outOfRange,
  rangeParam,
  rangeWords,
  readRange,
  releaseDay,
  releaseWords,
  releasedOn,
} from "../../lib/modelRange";
import { Timeline } from "./Timeline";
import { SourceProfiles } from "./SourceProfiles";
import { PixelValue } from "../../cosmic/PixelNumber";
import { CompanyMark } from "../CompanyMark";
import { VisualPanelBoundary } from "../VisualPanelBoundary";
import { DimensionHead } from "../evidence/DimensionHead";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ScaleTrack } from "../evidence/ScaleTrack";
import { ModelCardLink } from "../modelcard/ModelCardLink";
import "./models.css";
import "./profiles.css";
import { makerWords } from "../../lib/makerNames";
const ModelRange = lazy(() =>
  import("./ModelRange").then((m) => ({ default: m.ModelRange })),
);
const ScoreStage = lazy(() =>
  import("./ScoreStage").then((m) => ({ default: m.ScoreStage })),
);
/*
 * Score rows keep their model's identity when the ranking changes: a row
 * glides from where it is drawn to its new rank on the page's continuity
 * pace and curve, and never overshoots it; a new row fades in on the same
 * curve and a row that left is simply gone. Rows only travel vertically.
 * Above 40 rows the new order simply appears (Taste: bounded work). A new
 * order cancels all the motion of the last one.
 */
const RANK_GLIDE: FlipOptions = {
  axis: "y",
  maxItems: 40,
  enter: { easing: "--ease-standard" },
  holdChange: true,
};
const compact = (n: number) => new Intl.NumberFormat("en").format(n);
const count = (n: number, one: string, many = `${one}s`) =>
  `${compact(n)} ${n === 1 ? one : many}`;
/** The verbatim value, or the words for the kind of missing the report printed. */
const reportedLabel = (score: ScoreObservation) => {
  const state = cellState(score);
  return state === "numeric"
    ? score.displayValue
    : cellStateLabel(state, score.displayValue);
};
const modelName = (id: string) => frontierModelById.get(id)?.name ?? id;
/**
 * The ruler's unit and direction in words, for a value's accessible name:
 * the printed ruler is aria-hidden, so every value says it again. A value
 * that already prints its unit ("94.6%") is not read the unit twice.
 */
const valueWords = (
  displayValue: string,
  unit: string | undefined,
  direction: string | undefined,
) => {
  const better = direction === "lower" ? "lower is better" : "higher is better";
  const printed =
    !unit || displayValue.toLowerCase().includes(unit.toLowerCase());
  return printed ? better : `${unit === "%" ? "percent" : unit}, ${better}`;
};
/**
 * On a phone the ledger's model column is sticky, and a control that focus
 * scrolls only partly into view (or one wider than the room beside the
 * column) can start underneath it. Scroll the ledger back until the focused
 * control, ring included, starts clear of the column. Only keyboard focus
 * moves the table: a click or tap already lands where the reader aimed, and
 * scrolling on its mousedown would slide the control out from under the
 * pointer before the click completes.
 */
const keepFocusClearOfStickyColumn = (event: FocusEvent<HTMLElement>) => {
  const target = event.target as HTMLElement;
  if (!target.matches(":focus-visible")) return;
  const cell = target.closest("td, th");
  const column = cell?.parentElement?.firstElementChild;
  if (!cell || !column || cell === column) return;
  if (getComputedStyle(column).position !== "sticky") return;
  const clear = column.getBoundingClientRect().right + 4;
  const covered = clear - target.getBoundingClientRect().left;
  if (covered > 0) event.currentTarget.scrollLeft -= covered;
};
/**
 * A conditions note as its first sentence and the rest, so a ledger row
 * can show the first and keep the rest one click away, whole.
 */
const splitConditions = (text: string) => {
  const note = text.trim();
  const end = note.search(/[.;]\s/);
  return end < 0
    ? { first: note, rest: "" }
    : { first: note.slice(0, end + 1), rest: note.slice(end + 2).trim() };
};

/*
 * Every exact report + evaluation cohort in the snapshot, grouped once. A
 * row's rank is read against its whole cohort, so narrowing the comparison
 * or the date window never renumbers anyone.
 */
const cohorts = cohortIndex(scoreObservations);
const rankOf = (o: ScoreObservation): RankEntry | null => {
  const benchmark = scoreBenchmarkById.get(o.benchmarkId);
  return benchmark
    ? competitionRank(
        o,
        cohorts.get(cohortKey(o.sourceId, o.benchmarkId)) ?? [o],
        benchmark,
        modelName,
      )
    : null;
};

// Reports in the order a card numbers them: dated first, oldest to newest,
// then undated by name.
const sourceOrder = new Map(
  [...scoreSources]
    .sort(
      (a, b) =>
        Number(!a.publishedAt) - Number(!b.publishedAt) ||
        (a.publishedAt || "").localeCompare(b.publishedAt || "") ||
        a.name.localeCompare(b.name),
    )
    .map((source, index) => [source.id, index]),
);

/*
 * One report's cells for one model, drawn as one evidence mark: filled when
 * the report printed at least one number for it; otherwise the kind of
 * missing it printed, so "plotted without a number" and "not applicable"
 * never read as "not reported".
 */
const reportState = (rows: ScoreObservation[]): CellState => {
  const states = rows.map(cellState);
  if (states.includes("numeric")) return "numeric";
  if (states.includes("unlabeled-chart-point")) return "unlabeled-chart-point";
  if (states.every((state) => state === "not-applicable"))
    return "not-applicable";
  return "not-reported";
};

/** A card link that reads "Open model card" and is named "<Model> model card". */
function OpenModelCard({
  modelId,
  className,
  observationId,
}: {
  modelId: string;
  className: string;
  observationId?: string;
}) {
  return (
    <ModelCardLink
      modelId={modelId}
      variant="button"
      className={className}
      observationId={observationId}
    >
      <IdCard size={15} aria-hidden="true" />
      <span aria-hidden="true">Open model card</span>
      <span className="sr-only">{modelName(modelId)}</span>
    </ModelCardLink>
  );
}

export function ModelWorkspace() {
  const params = new URLSearchParams(location.search);
  const [requestedObservationId, setRequestedObservationId] = useState(
    () => params.get("observation") || "",
  );
  const [initialObservation] = useState(() =>
    scoreObservations.find((row) => row.id === requestedObservationId),
  );
  const initialDay = (key: string, fallback: number) => {
    const day = dateNumber(params.get(key) || "");
    return Number.isFinite(day)
      ? Math.max(timelineMin, Math.min(timelineMax, day))
      : fallback;
  };
  const [start, setStart] = useState(
    initialObservation
      ? timelineMin
      : Math.min(
          initialDay("from", timelineMin),
          initialDay("through", timelineMax),
        ),
  );
  const [end, setEnd] = useState(
    initialObservation ? timelineMax : initialDay("through", timelineMax),
  );
  const [includeUndated, setIncludeUndated] = useState(
    (Boolean(initialObservation) && !initialObservation?.date) ||
      params.get("undated") !== "false",
  );
  // Which models the page is about: the recent ones unless the reader says
  // otherwise. A model a link names is never hidden by it.
  const [models, setModels] = useState(() => readRange(params.get("released")));
  const [showOlder, setShowOlder] = useState(false);
  // Open when the address narrows the report dates, or for every score.
  const [reportDates, setReportDates] = useState(
    params.get("replay") === "1" ||
      start !== timelineMin ||
      end !== timelineMax,
  );
  const [sourceId, setSourceId] = useState(
    initialObservation?.sourceId ||
      params.get("scoreSource") ||
      scoreSources.find((s) => s.id.includes("gpt-6-astra"))?.id ||
      scoreSources.at(-1)?.id ||
      "",
  );
  const [metricId, setMetricId] = useState(
    initialObservation?.benchmarkId ||
      params.get("scoreMetric") ||
      "terminal-bench-4-0",
  );
  const [selected, setSelected] = useState(
    initialObservation?.modelId ||
      (frontierModelById.has(params.get("model") || "")
        ? params.get("model")!
        : "gpt-6-astra"),
  );
  const [compared, setCompared] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [provider, setProvider] = useState("");
  const [mode, setMode] = useState<"spatial" | "bars" | "profiles">("bars");
  const [tab, setTab] = useState<"observatory" | "models" | "ledger">(
    initialObservation
      ? "observatory"
      : params.get("scoreTab") === "ledger"
        ? "ledger"
        : params.get("scoreTab") === "models"
          ? "models"
          : "observatory",
  );
  const [modelPage, setModelPage] = useState(0);
  const [ledgerPage, setLedgerPage] = useState(0);
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [ledgerModelId, setLedgerModelId] = useState(
    !initialObservation &&
      frontierModelById.has(params.get("ledgerModel") || "")
      ? params.get("ledgerModel")!
      : "",
  );
  const [onlyReported, setOnlyReported] = useState(false);
  const [scoreDetail, setScoreDetail] = useState<ScoreObservation | null>(
    initialObservation || null,
  );
  const evidenceDialog = useRef<HTMLDialogElement>(null);
  const evidenceReturnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (scoreDetail) {
      evidenceReturnFocus.current = document.activeElement as HTMLElement;
      evidenceDialog.current?.showModal();
    } else {
      evidenceDialog.current?.close();
      evidenceReturnFocus.current?.focus();
    }
  }, [scoreDetail]);
  const windowRows = useMemo(
    () => [
      ...observationsInWindow(start, end, scoreObservations),
      ...(includeUndated ? scoreObservations.filter((o) => !o.date) : []),
    ],
    [start, end, includeUndated],
  );
  const source = scoreSourceById.get(sourceId) || scoreSources.at(-1);
  const sourceRows = useMemo(
    () => windowRows.filter((o) => o.sourceId === source?.id),
    [windowRows, source],
  );
  const metricOptions = useMemo(
    () =>
      [
        ...new Set(
          scoreObservations
            .filter((o) => o.sourceId === source?.id)
            .map((o) => o.benchmarkId),
        ),
      ]
        .map((id) => scoreBenchmarkById.get(id)!)
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [source],
  );
  const metric =
    scoreBenchmarkById.get(metricId) &&
    metricOptions.some((m) => m.id === metricId)
      ? scoreBenchmarkById.get(metricId)
      : metricOptions[0];
  const reportRows = useMemo(
    () =>
      sourceRows
        .filter(
          (o) =>
            o.benchmarkId === metric?.id &&
            (!compared.length || compared.includes(o.modelId)),
        )
        .sort((a, b) => {
          if (a.value === null) return 1;
          if (b.value === null) return -1;
          return (metric?.direction === "lower" ? 1 : -1) * (a.value - b.value);
        }),
    [sourceRows, metric, compared],
  );
  // Models known to be outside the range step back, never without a word.
  const outside = compared.length
    ? []
    : reportRows.filter(
        (o) => o.modelId !== selected && outOfRange(o.modelId, models),
      );
  const comparisonRows = showOlder
    ? reportRows
    : reportRows.filter((o) => !outside.includes(o));
  const numericRows = comparisonRows.filter(
    (o): o is ScoreObservation & { value: number } =>
      o.value !== null && Number.isFinite(o.value),
  );
  const profileRows = useMemo(
    () =>
      sourceRows.filter(
        (row) => !compared.length || compared.includes(row.modelId),
      ),
    [sourceRows, compared],
  );
  // The ruler for the rows on show, from the shared scale rules: nice ticks,
  // % from 0 to 100, Elo and ratings on their own range. A lone value is
  // scaled as a degenerate pair so it still sits on a ruler.
  const shownValues = numericRows.map((o) => o.value);
  const scale = scaleFor(
    metric?.unit || "",
    metric?.direction || "higher",
    shownValues.length === 1 ? [shownValues[0], shownValues[0]] : shownValues,
  );
  const signed = scale.kind === "signed";
  const range = scale.kind === "range";
  const at = (value: number) => positionOn(scale, value) * 100;
  // Bars start at zero (or at the ruler's edge when zero lies outside it).
  const baseline = at(Math.min(scale.max, Math.max(scale.min, 0)));
  // The 3D stage measures heights from zero; it shares the nice top when
  // the ruler starts at zero.
  const maximum =
    scale.kind === "percent" || scale.kind === "zero"
      ? scale.max
      : Math.max(1, ...shownValues);
  // Ranks come from each row's full cohort, never from the rows on show.
  const ranks = new Map(numericRows.map((o) => [o.id, rankOf(o)]));
  const cohortSize = ranks.values().next().value?.cohortSize ?? 0;
  const anyTie = [...ranks.values()].some((rank) => rank?.tied);
  // Rows without a number, grouped by what the report printed instead.
  const missing = new Map<string, { state: CellState; names: string[] }>();
  for (const o of comparisonRows) {
    const state = cellState(o);
    if (state === "numeric") continue;
    const label = cellStateLabel(state, o.displayValue);
    const group = missing.get(label) ?? { state, names: [] };
    group.names.push(modelName(o.modelId));
    missing.set(label, group);
  }
  const points = numericRows.map((o) => ({
    id: o.modelId,
    name: frontierModelById.get(o.modelId)?.name || o.modelId,
    value: o.value,
    label: o.displayValue,
    color: providerColor(frontierModelById.get(o.modelId)?.provider || ""),
  }));
  const providers = [...new Set(frontierModels.map((m) => m.provider))].sort();
  // Beside the range, the list holds its models, newest first. A search, a
  // company or the "All models" view always looks through every model.
  const [everyModel, setEveryModel] = useState(false);
  const ranged =
    tab === "observatory" && !everyModel && !provider && !deferredQuery;
  const modelRows = useMemo(
    () =>
      ranged
        ? frontierModels
            .filter((m) => inRange(m.id, models))
            .sort((a, b) => releaseDay(b.id)! - releaseDay(a.id)!)
        : frontierModels.filter(
            (m) =>
              (!provider || m.provider === provider) &&
              `${m.name} ${makerWords(m.provider)}`
                .toLowerCase()
                .includes(deferredQuery.toLowerCase()),
          ),
    [provider, deferredQuery, ranged, models],
  );
  // Each model's evidence in the window, grouped once per window so a tile
  // reads a lookup rather than filtering every cell: its numeric count, its
  // reports, and one strip mark per report in the order a card numbers them.
  const windowEvidence = useMemo(() => {
    const byModel = new Map<string, Map<string, ScoreObservation[]>>();
    for (const o of windowRows) {
      const reports = byModel.get(o.modelId) ?? new Map();
      reports.set(o.sourceId, [...(reports.get(o.sourceId) ?? []), o]);
      byModel.set(o.modelId, reports);
    }
    return new Map(
      [...byModel].map(([modelId, reports]) => {
        const strip = [...reports]
          .sort(
            ([a], [b]) => (sourceOrder.get(a) ?? 0) - (sourceOrder.get(b) ?? 0),
          )
          .map(([sourceId, cells]) => ({
            sourceId,
            state: reportState(cells),
            numeric: cells.filter((o) => cellState(o) === "numeric").length,
            cells: cells.length,
          }));
        return [
          modelId,
          {
            numeric: strip.reduce((sum, report) => sum + report.numeric, 0),
            reports: reports.size,
            strip,
          },
        ];
      }),
    );
  }, [windowRows]);
  const modelPages = Math.max(1, Math.ceil(modelRows.length / 16));
  const shownModels = modelRows.slice(
    Math.min(modelPage, modelPages - 1) * 16,
    (Math.min(modelPage, modelPages - 1) + 1) * 16,
  );
  const selectedModel = frontierModelById.get(selected);
  const selectedName = splitIdentityName(selectedModel?.name || "");
  // The whole snapshot's evidence for this identity, as its card counts it.
  const selectedSummary = identitySummaries.get(selected);
  const selectedScores = useMemo(
    () =>
      windowRows
        .filter((o) => o.modelId === selected)
        .sort(
          (a, b) =>
            (b.date || "").localeCompare(a.date || "") ||
            a.benchmarkId.localeCompare(b.benchmarkId),
        ),
    [windowRows, selected],
  );
  const selectedActiveScore = sourceRows.find(
    (o) => o.modelId === selected && o.benchmarkId === metric?.id,
  );
  const selectedReportScores = selectedScores
    .filter(
      (o) =>
        o.sourceId === source?.id &&
        o.value !== null &&
        o.benchmarkId !== metric?.id,
    )
    .slice(0, 3);
  const allNumeric = scoreObservations.filter((o) => o.value !== null).length;
  const ledgerRows = useMemo(
    () =>
      windowRows
        .filter(
          (o) =>
            (!ledgerModelId || o.modelId === ledgerModelId) &&
            (!onlyReported || o.value !== null) &&
            [
              frontierModelById.get(o.modelId)?.name,
              scoreBenchmarkById.get(o.benchmarkId)?.name,
              scoreSourceById.get(o.sourceId)?.name,
            ]
              .join(" ")
              .toLowerCase()
              .includes(ledgerQuery.toLowerCase()),
        )
        .sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [windowRows, ledgerQuery, onlyReported, ledgerModelId],
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    Object.entries({
      from: dateString(start),
      through: dateString(end),
      scoreSource: source?.id || "",
      scoreMetric: metric?.id || "",
      model: selected,
      undated: String(includeUndated),
      scoreTab: tab,
      ledgerModel: ledgerModelId,
    }).forEach(([key, value]) => url.searchParams.set(key, value));
    const released = rangeParam(models);
    if (released) url.searchParams.set("released", released);
    else url.searchParams.delete("released");
    if (reportDates) url.searchParams.set("replay", "1");
    else url.searchParams.delete("replay");
    if (scoreDetail) url.searchParams.set("observation", scoreDetail.id);
    else if (!requestedObservationId || initialObservation)
      url.searchParams.delete("observation");
    history.replaceState(
      history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [
    start,
    end,
    source,
    metric,
    selected,
    includeUndated,
    tab,
    ledgerModelId,
    scoreDetail,
    requestedObservationId,
    initialObservation,
    models,
    reportDates,
  ]);
  // Once the reader has switched views, a view that arrives fades in; the
  // first one is left to the page's scroll choreography.
  const [shownTab, setShownTab] = useState(tab);
  const [tabSwitched, setTabSwitched] = useState(false);
  if (shownTab !== tab) {
    setShownTab(tab);
    setTabSwitched(true);
  }
  // One underline and one pill travel between the choices instead of
  // each button lighting up on its own.
  const tabsRef = useRef<HTMLDivElement>(null);
  const presentationRef = useRef<HTMLDivElement>(null);
  useSlidingIndicator(tabsRef, "button.active", tab);
  useSlidingIndicator(
    presentationRef,
    'button[aria-pressed="true"]',
    `${tab}:${mode}`,
  );
  // What the bars measure. When it changes, every bar is a new mark that
  // grows from the zero baseline (the old length says nothing about the
  // new evaluation), while its row keeps the model's identity and glides
  // to its new rank. Selecting a model changes neither.
  const measureKey = `${source?.id || ""}:${metric?.id || ""}`;
  const rulerKey = `${measureKey}:${scale.min}:${scale.max}`;
  const barsRef = useRef<HTMLDivElement>(null);
  useFlip(
    barsRef,
    `${tab}:${mode}:${measureKey}:${numericRows.map((o) => o.modelId).join()}`,
    RANK_GLIDE,
  );
  const ledgerPages = Math.max(1, Math.ceil(ledgerRows.length / 24));
  const shownLedger = ledgerRows.slice(
    Math.min(ledgerPage, ledgerPages - 1) * 24,
    (Math.min(ledgerPage, ledgerPages - 1) + 1) * 24,
  );
  const toggleCompare = (id: string) =>
    setCompared((c) =>
      c.includes(id)
        ? c.filter((x) => x !== id)
        : c.length < 6
          ? [...c, id]
          : c,
    );
  const changeWindow = (a: number, b: number) => {
    setStart(a);
    setEnd(b);
    setLedgerPage(0);
  };
  const inspectScore = (o: ScoreObservation) => {
    setRequestedObservationId("");
    setScoreDetail(o);
    setSelected(o.modelId);
  };
  const openModelLedger = (id: string) => {
    setLedgerModelId(id);
    setLedgerQuery("");
    setLedgerPage(0);
    setTab("ledger");
  };
  const navigateToScore = (o: ScoreObservation) => {
    setSourceId(o.sourceId);
    setMetricId(o.benchmarkId);
    setCompared([]);
    setSelected(o.modelId);
    setTab("observatory");
    document.getElementById("model-observatory")?.scrollIntoView({
      behavior: prefersReducedMotion() ? "instant" : "smooth",
      block: "start",
    });
  };
  return (
    <div
      className={`model-workspace ${mode === "profiles" && tab === "observatory" ? "profiles-active" : ""}`}
      id="model-observatory"
    >
      {requestedObservationId && !initialObservation && (
        <div className="small-note" role="alert">
          <p>
            The requested observation is not in the retained dataset. No
            evidence cell was substituted.
          </p>
          <button
            className="text-button"
            onClick={() => setRequestedObservationId("")}
          >
            Clear unavailable observation
          </button>
        </div>
      )}
      <div className="model-scope-strip" aria-label="Imported score coverage">
        <span className="model-coverage-status">
          <i /> Source index
        </span>
        <div>
          <strong>{frontierModels.length}</strong>
          <span>models</span>
        </div>
        <div>
          <strong>{compact(allNumeric)}</strong>
          <span>reported scores</span>
        </div>
        <div>
          <strong>{scoreBenchmarks.length}</strong>
          <span>evaluation variants</span>
        </div>
        <div>
          <strong>{scoreSources.length}</strong>
          <span>source reports</span>
        </div>
      </div>
      {/* The three views are one strip that never wraps (it scrolls on a
          narrow phone); the undated switch is a setting, not a view, so it
          sits beside the strip rather than inside it. */}
      <div className="model-workspace-bar">
        <div
          className="model-workspace-tabs has-sliding-indicator"
          data-indicator-style="underline"
          role="group"
          aria-label="Model score views"
          ref={tabsRef}
        >
          <button
            className={tab === "observatory" ? "active" : ""}
            onClick={() => setTab("observatory")}
          >
            <BarChart3 size={17} /> Compare
          </button>
          <button
            className={tab === "models" ? "active" : ""}
            onClick={() => setTab("models")}
          >
            <Columns3 size={17} /> All models{" "}
            <span>{frontierModels.length}</span>
          </button>
          <button
            className={tab === "ledger" ? "active" : ""}
            onClick={() => {
              setTab("ledger");
              setLedgerModelId("");
              setLedgerQuery("");
              setLedgerPage(0);
            }}
          >
            <Database size={17} /> Every score{" "}
            <span>{scoreObservations.length}</span>
          </button>
        </div>
        <label className="model-undated-toggle">
          <input
            type="checkbox"
            checked={includeUndated}
            onChange={(e) => setIncludeUndated(e.target.checked)}
          />{" "}
          Include undated sources
        </label>
      </div>
      {tab === "observatory" && (
        <>
          <Suspense fallback={<div className="mr-wait" aria-hidden="true" />}>
            <ModelRange
              range={models}
              onRange={(next) => {
                setModels(next);
                setShowOlder(false);
                setModelPage(0);
              }}
              onInspect={inspectScore}
            />
          </Suspense>
          <div
            className={`observatory-layout ${mode === "profiles" ? "with-profiles" : ""} ${tabSwitched ? "tab-arrived" : ""}`}
            data-timeline-reserve=""
          >
            <section className="score-theater panel">
              <div className="score-theater-heading">
                {/* The evaluation's name is the panel's kicker: it rides the
                    top edge, half outside the frame, over nothing but the
                    rule and the reserved gap above. */}
                <div>
                  <h2 className="score-kicker">
                    {mode === "profiles"
                      ? "Source profiles"
                      : metric?.name || "Score evidence"}
                  </h2>
                </div>
                <div
                  className="segmented-control has-sliding-indicator"
                  data-indicator-style="pill"
                  role="group"
                  aria-label="Comparison presentation"
                  ref={presentationRef}
                >
                  <button
                    aria-pressed={mode === "bars"}
                    onClick={() => setMode("bars")}
                  >
                    <BarChart3 size={15} /> Bars
                  </button>
                  <button
                    aria-pressed={mode === "profiles"}
                    onClick={() => setMode("profiles")}
                  >
                    <Waypoints size={15} /> Profiles
                  </button>
                  <button
                    aria-pressed={mode === "spatial"}
                    onClick={() => setMode("spatial")}
                  >
                    <Box size={15} /> 3D
                  </button>
                </div>
              </div>
              <div className="score-selectors">
                <label>
                  Source report
                  <select
                    aria-label="Score source report"
                    value={source?.id || ""}
                    onChange={(e) => {
                      setSourceId(e.target.value);
                      setScoreDetail(null);
                    }}
                  >
                    {scoreSources.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {mode !== "profiles" && (
                  <label>
                    Evaluation
                    <select
                      aria-label="Score evaluation"
                      value={metric?.id || ""}
                      onChange={(e) => {
                        setMetricId(e.target.value);
                        setScoreDetail(null);
                      }}
                    >
                      {metricOptions.map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="score-source-context">
                <span>
                  <i className="status-dot" />{" "}
                  {source?.publishedAt || "Publication date unknown"}
                </span>
                {/* Bars print the unit and direction on their own ruler,
                    which is aria-hidden, so here they stay for screen
                    readers only; the 3D stage has no ruler and shows them. */}
                {mode !== "profiles" && (
                  <span
                    className={
                      mode === "spatial" && !signed ? undefined : "sr-only"
                    }
                  >
                    <span aria-hidden="true">
                      {metric?.direction === "lower" ? "↓ " : "↑ "}
                    </span>
                    {metric?.direction === "lower"
                      ? "Lower is better"
                      : "Higher is better"}{" "}
                    · {metric?.unit || "Reported unit"}
                  </span>
                )}
                {source && safeUrl(source.url) && (
                  <a href={source.url} target="_blank" rel="noreferrer">
                    Read report <ArrowUpRight size={14} />
                  </a>
                )}
              </div>
              {numericRows.length ||
              (mode === "profiles" && profileRows.length) ? (
                mode === "profiles" ? (
                  <SourceProfiles
                    key={source?.id}
                    rows={profileRows}
                    metrics={metricOptions}
                    selected={selected}
                    selectedMetric={metric?.id || ""}
                    onSelectModel={setSelected}
                    onSelectMetric={setMetricId}
                    onInspect={inspectScore}
                  />
                ) : mode === "spatial" && !signed ? (
                  // Only the 3D stage needs clipping; the frame around it
                  // stays open so the kicker can cross its edge.
                  <div className="score-theater-field">
                    <VisualPanelBoundary
                      fallbackLabel="Use score bars"
                      onFallback={() => setMode("bars")}
                      loading={{ label: "Opening the score stage" }}
                    >
                      <ScoreStage
                        points={points}
                        maximum={maximum}
                        selected={selected}
                        onSelect={(id) => {
                          const row = comparisonRows.find(
                            (o) => o.modelId === id,
                          );
                          if (row) inspectScore(row);
                        }}
                        unit={metric?.unit || ""}
                      />
                    </VisualPanelBoundary>
                  </div>
                ) : (
                  <div
                    className="exact-score-bars"
                    data-single-series=""
                    data-kind={scale.kind}
                    ref={barsRef}
                  >
                    {signed && (
                      <p className="signed-score-note">
                        This index includes negative scores. Bars extend from
                        the zero baseline in both directions.
                      </p>
                    )}
                    {/* The ruler is printed outside the plot's frame, with
                        its unit and direction in words; its extension
                        lines run down through the rows as their spine. A
                        new domain's ticks settle with the new bars. */}
                    <div className="score-plot-head">
                      <p className="score-rank-caption">
                        {cohortSize >= 2
                          ? `Rank among ${cohortSize} models in this report`
                          : "Only result in this report"}
                        {numericRows.length < cohortSize &&
                          ` · ${numericRows.length} shown`}
                        {anyTie && " · = marks a tie"}
                      </p>
                      <DimensionHead
                        key={rulerKey}
                        scale={scale}
                        className="score-bar-axis"
                      />
                    </div>
                    {numericRows.map((o, index) => {
                      const m = frontierModelById.get(o.modelId);
                      const rank = ranks.get(o.id);
                      const name = splitIdentityName(m?.name || o.modelId);
                      const end = at(o.value);
                      return (
                        <button
                          key={o.modelId}
                          data-flip={o.modelId}
                          onClick={() => inspectScore(o)}
                          className={selected === o.modelId ? "selected" : ""}
                        >
                          <span className="score-row-identity">
                            <span className="score-rank-lane">
                              {rank?.tied && (
                                <span
                                  className="score-rank-tie"
                                  aria-hidden="true"
                                >
                                  =
                                </span>
                              )}
                              <span className="score-rank">
                                {String(rank?.position ?? index + 1).padStart(
                                  2,
                                  "0",
                                )}
                              </span>
                              <span className="sr-only">
                                {rank?.rankable
                                  ? ` of ${rank.cohortSize} in this report${rank.tied ? ", tied" : ""}, `
                                  : ", only result in this report, "}
                              </span>
                            </span>
                            <CompanyMark
                              className="score-provider-mark"
                              provider={m?.provider || "Unknown"}
                              size={22}
                            />
                            {/* The exact full name is this span's text; the
                                configuration takes a second line. */}
                            <span className="score-model-name">
                              <span className="score-name-base">
                                {name.base}
                              </span>
                              {name.config !== null && (
                                <span className="score-name-config">
                                  {name.separator + name.config}
                                </span>
                              )}
                            </span>
                            <small>{m?.provider}</small>
                          </span>
                          <span className="exact-score-track">
                            {/* Keyed by the domain too: a rescaled axis is a
                                new ruler, so bars regrow on it rather than
                                gliding through lengths that belong to
                                neither scale. Elo and ratings have no true
                                zero, so they are a dot on the range. */}
                            <i
                              key={rulerKey}
                              className={`ev-ink${range ? " score-dot" : ""}`}
                              data-sign={
                                !range && end < baseline
                                  ? "negative"
                                  : undefined
                              }
                              style={
                                {
                                  left: `${range ? end : Math.min(baseline, end)}%`,
                                  width: range
                                    ? undefined
                                    : `${Math.abs(end - baseline)}%`,
                                  transformOrigin:
                                    end < baseline ? "right" : "left",
                                  animationDelay: `${90 + Math.min(index, 8) * 24}ms`,
                                } as CSSProperties
                              }
                            />
                            {signed && (
                              <span
                                className="score-zero-line"
                                style={{ left: `${baseline}%` }}
                              />
                            )}
                            <span className="score-spine" aria-hidden="true">
                              {scale.ticks.map((tick) => (
                                <span
                                  key={tick}
                                  style={{ left: `${at(tick)}%` }}
                                />
                              ))}
                            </span>
                          </span>
                          <strong className="exact-score-value">
                            {o.displayValue}
                            <span className="sr-only">
                              {`, ${valueWords(o.displayValue, metric?.unit, metric?.direction)}`}
                            </span>
                          </strong>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="score-empty">
                  <Orbit size={36} />
                  <h3>No reported values in this window</h3>
                  <p>
                    {!metricOptions.length
                      ? source?.notes ||
                        "This source contains no imported numerical score table."
                      : "Expand the timeline, change the report, or clear your model comparison."}
                  </p>
                  <button
                    className="button"
                    onClick={() => {
                      changeWindow(timelineMin, timelineMax);
                      setCompared([]);
                    }}
                  >
                    Show all available dates
                  </button>
                  {!includeUndated && !source?.publishedAt && (
                    <button
                      className="button"
                      onClick={() => setIncludeUndated(true)}
                    >
                      Include this undated source
                    </button>
                  )}
                </div>
              )}
              {outside.length > 0 && mode !== "profiles" && (
                <p className="score-outside">
                  {showOlder
                    ? `Every model in this report. ${count(outside.length, "model")} came out outside ${rangeWords(models)}.`
                    : `${count(outside.length, "model")} from outside ${rangeWords(models)} not shown.`}{" "}
                  <button
                    type="button"
                    className="text-button"
                    aria-expanded={showOlder}
                    onClick={() => setShowOlder(!showOlder)}
                  >
                    {showOlder ? "Hide" : "Show"}
                  </button>
                </p>
              )}
              {missing.size > 0 && (
                <div className="missing-score-note">
                  <p>No number in this report, so no bar (never zero):</p>
                  <ul>
                    {[...missing].map(([label, group]) => (
                      <li key={label}>
                        <EvidenceMark state={group.state} />
                        <span>
                          <strong>{label}:</strong> {group.names.join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {metric && (
                <div className="score-ontology-links">
                  <span>Capability: {metric.domain}</span>
                  {metric.catalogIds
                    .filter((id) => byId.has(id))
                    .map((id) => (
                      <a
                        key={id}
                        href={`?view=explore&selected=${encodeURIComponent(id)}`}
                      >
                        {byId.get(id)?.name} <ArrowUpRight size={13} />
                      </a>
                    ))}
                </div>
              )}
              <div className="score-qualification">
                <Fingerprint size={17} />
                <p>
                  Publisher-reported results. Select any score to inspect its
                  model configuration, evaluation conditions, and source.
                </p>
              </div>
            </section>
            <aside className="model-focus panel">
              <div className="model-focus-top">
                <span className="model-eyebrow">Model dossier</span>
                <Fingerprint size={17} />
              </div>
              {/* Cover strip: the identity as its card opens it, with the
                  whole snapshot's evidence count and the way in. */}
              <div className="model-focus-cover" key={selected}>
                <div className="model-focus-identity">
                  <span
                    className="model-provider-badge"
                    style={
                      {
                        "--provider-color": providerColor(
                          selectedModel?.provider || "",
                        ),
                      } as CSSProperties
                    }
                  >
                    <CompanyMark
                      provider={selectedModel?.provider || "Unknown"}
                      size={29}
                    />
                  </span>
                  <span className="model-provider-label">
                    {selectedModel?.provider || "Model directory"}
                  </span>
                </div>
                <h2 className="model-focus-name">
                  {selectedModel ? (
                    <>
                      {selectedName.base}
                      {selectedName.config !== null && (
                        <span className="model-focus-config">
                          {selectedName.separator + selectedName.config}
                        </span>
                      )}
                    </>
                  ) : (
                    "Choose a model"
                  )}
                </h2>
                {selectedSummary && (
                  <p className="model-focus-tally">
                    {selectedSummary.numeric
                      ? count(selectedSummary.numeric, "numeric result")
                      : "No numeric results"}{" "}
                    · {count(selectedSummary.reports, "report")}
                  </p>
                )}
                {selectedModel && (
                  <OpenModelCard
                    modelId={selected}
                    className="model-focus-cardlink"
                  />
                )}
              </div>
              <dl className="model-release-facts">
                <div>
                  <dt>Released</dt>
                  <dd>
                    {releasedOn(selected)
                      ? releaseWords(releasedOn(selected)!)
                      : "Date not disclosed"}
                  </dd>
                </div>
                <div>
                  <dt>Evidence</dt>
                  <dd>
                    {selectedScores.length
                      ? `${selectedScores.filter((o) => o.value === null).length} missing / ${selectedScores.length} cells`
                      : "No cells in window"}
                  </dd>
                </div>
              </dl>
              <button
                className="model-focus-current"
                disabled={!selectedActiveScore}
                onClick={() =>
                  selectedActiveScore && inspectScore(selectedActiveScore)
                }
              >
                <span>{metric?.name || "Selected evaluation"}</span>
                {/* A measurement swaps; it never counts through values that
                    were not reported. */}
                <strong
                  key={selectedActiveScore?.id || "none"}
                  data-missing={
                    !selectedActiveScore ||
                    cellState(selectedActiveScore) !== "numeric" ||
                    undefined
                  }
                >
                  {!selectedActiveScore ? (
                    "—"
                  ) : cellState(selectedActiveScore) === "numeric" ? (
                    <PixelValue>
                      {reportedLabel(selectedActiveScore)}
                    </PixelValue>
                  ) : (
                    reportedLabel(selectedActiveScore)
                  )}
                </strong>
                <small>
                  {selectedActiveScore
                    ? "View score evidence"
                    : "No score in this report and window"}
                  <ArrowUpRight size={14} />
                </small>
              </button>
              <div className="model-focus-count">
                <div>
                  <strong>
                    {selectedScores.filter((o) => o.value !== null).length}
                  </strong>
                  <span>scores</span>
                </div>
                <div>
                  <strong>
                    {new Set(selectedScores.map((o) => o.sourceId)).size}
                  </strong>
                  <span>reports</span>
                </div>
                <div>
                  <strong>
                    {new Set(selectedScores.map((o) => o.benchmarkId)).size}
                  </strong>
                  <span>evaluations</span>
                </div>
              </div>
              {selectedReportScores.length > 0 && (
                <div className="focus-evaluations">
                  <span className="model-eyebrow">Also in this report</span>
                  {selectedReportScores.map((row) => (
                    <button key={row.id} onClick={() => inspectScore(row)}>
                      <span>
                        {scoreBenchmarkById.get(row.benchmarkId)?.name}
                      </span>
                      <strong>{row.displayValue}</strong>
                    </button>
                  ))}
                </div>
              )}
              <button
                className={`button ${compared.includes(selected) ? "is-selected" : "primary"}`}
                disabled={
                  !selectedModel ||
                  (!compared.includes(selected) && compared.length >= 6)
                }
                onClick={() => toggleCompare(selected)}
              >
                {compared.includes(selected) ? (
                  <Check size={16} />
                ) : (
                  <Columns3 size={16} />
                )}{" "}
                {compared.includes(selected)
                  ? "In comparison"
                  : "Compare this model"}
              </button>
              <button
                className="text-button model-focus-ledger"
                onClick={() => {
                  openModelLedger(selected);
                }}
              >
                View every score <ArrowRight size={17} />
              </button>
            </aside>
          </div>
        </>
      )}
      <details
        className="report-dates"
        open={reportDates}
        onToggle={(event) => setReportDates(event.currentTarget.open)}
      >
        <summary>
          Replay by report date
          <small>When each report came out, and what it added</small>
        </summary>
        <Timeline
          start={start}
          end={end}
          onChange={changeWindow}
          includeUndated={includeUndated}
          sourceId={source?.id || ""}
          onReplayReport={(id) => {
            setSourceId(id);
            setScoreDetail(null);
          }}
          comparing={compared}
          metricId={metricId}
        />
      </details>
      {compared.length > 0 && (
        <div className="model-compare-tray">
          <Columns3 size={18} />
          <strong>{compared.length} / 6 models</strong>
          {compared.map((id) => (
            <button key={id} onClick={() => toggleCompare(id)}>
              <CompanyMark
                provider={frontierModelById.get(id)?.provider || "Unknown"}
                size={18}
              />
              {frontierModelById.get(id)?.name}
              <X size={13} />
            </button>
          ))}
          <button className="text-button" onClick={() => setCompared([])}>
            Clear comparison
          </button>
          {tab !== "observatory" && (
            <button className="button" onClick={() => setTab("observatory")}>
              View comparison <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
      {tab !== "ledger" && (
        <section
          className="panel model-directory"
          aria-label="Every model in the score sources"
        >
          <div className="model-directory-heading">
            <div>
              <span className="model-eyebrow">Model registry</span>
              <h2>
                {ranged ? "Models in this range" : "All model configurations"}
              </h2>
              <p>
                {ranged
                  ? `Released ${rangeWords(models)}, newest first.`
                  : "Browse the source index. Select a model or build a comparison."}
              </p>
            </div>
            {tab === "observatory" && !provider && !deferredQuery ? (
              <button
                type="button"
                className="button model-directory-scope"
                aria-pressed={everyModel}
                onClick={() => {
                  setEveryModel(!everyModel);
                  setModelPage(0);
                }}
              >
                {everyModel
                  ? "Only this range"
                  : `Show all ${frontierModels.length} models`}
              </button>
            ) : (
              <span className="model-directory-count">
                {modelRows.length} models
              </span>
            )}
          </div>
          <div className="model-directory-toolbar">
            <label className="model-search">
              <Search size={18} />
              <input
                aria-label="Search all models"
                placeholder="Find a model or provider…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setModelPage(0);
                }}
              />
            </label>
            <select
              aria-label="Filter models by provider"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setModelPage(0);
              }}
            >
              <option value="">All providers</option>
              {providers.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <div
            className="provider-filter-rail"
            aria-label="Quick provider filters"
          >
            {providers.map((p) => (
              <button
                key={p}
                aria-label={`Filter provider ${p}`}
                aria-pressed={provider === p}
                onClick={() => {
                  setProvider(provider === p ? "" : p);
                  setModelPage(0);
                }}
              >
                <CompanyMark provider={p} size={19} />
                <span>{p}</span>
                <small>
                  {frontierModels.filter((m) => m.provider === p).length}
                </small>
              </button>
            ))}
          </div>
          <div className="model-directory-grid">
            {shownModels.map((m) => {
              const { numeric, reports, strip } = windowEvidence.get(m.id) ?? {
                numeric: 0,
                reports: 0,
                strip: [],
              };
              const withNumbers = strip.filter((r) => r.numeric).length;
              // Numbers exist for this identity, only outside the window.
              const elsewhere =
                !numeric && (identitySummaries.get(m.id)?.numeric ?? 0) > 0;
              return (
                <article
                  className={`model-directory-card ${selected === m.id ? "selected" : ""} ${numeric ? "" : "is-empty"}`}
                  key={m.id}
                >
                  <button
                    className="model-card-main"
                    onClick={() => {
                      setSelected(m.id);
                      if (tab === "models") {
                        openModelLedger(m.id);
                      }
                    }}
                  >
                    <span
                      className="directory-provider-symbol"
                      style={
                        {
                          "--provider-color": providerColor(m.provider),
                        } as CSSProperties
                      }
                    >
                      <CompanyMark provider={m.provider} size={24} />
                    </span>
                    <span className="model-card-name">
                      <span className="model-card-name-block">
                        <h3>{m.name}</h3>
                        <span className="model-card-provider">
                          <i
                            style={{ background: providerColor(m.provider) }}
                          />
                          {m.provider}
                        </span>
                        <span
                          className={`model-card-release ${releasedOn(m.id) ? "" : "is-undated"}`}
                        >
                          {releasedOn(m.id)
                            ? `Released ${releaseWords(releasedOn(m.id)!)}`
                            : "No release date found"}
                        </span>
                      </span>
                    </span>
                    <span className="model-card-count">
                      {numeric ? (
                        <>
                          <strong>{numeric}</strong>
                          <span>published scores</span>
                        </>
                      ) : (
                        <span className="model-card-none">
                          No numeric results
                          {elsewhere ? " in this window" : ""}
                        </span>
                      )}
                    </span>
                    <span className="model-card-reports">
                      <strong>{reports}</strong>
                      <span>reports</span>
                    </span>
                    <ArrowUpRight className="model-card-open" size={17} />
                  </button>
                  <ModelCardLink
                    modelId={m.id}
                    variant="icon"
                    className="model-directory-cardlink"
                  />
                  <button
                    className={`model-card-compare ${compared.includes(m.id) ? "active" : ""}`}
                    aria-label={`Compare model ${m.name}`}
                    aria-pressed={compared.includes(m.id)}
                    disabled={!compared.includes(m.id) && compared.length >= 6}
                    onClick={() => toggleCompare(m.id)}
                  >
                    {compared.includes(m.id) ? (
                      <Check size={15} />
                    ) : (
                      <Columns3 size={15} />
                    )}
                  </button>
                  {/* One mark per report, riding the tile's bottom edge:
                      filled where the report printed a number for this
                      model, otherwise the kind of missing it printed. */}
                  {strip.length > 0 && (
                    <span className="model-directory-strip">
                      {strip.map((report) => (
                        <EvidenceMark
                          key={report.sourceId}
                          state={report.state}
                          ink={providerColor(m.provider)}
                          title={`${scoreSourceById.get(report.sourceId)?.name}: ${
                            report.numeric
                              ? `${report.numeric} of ${count(report.cells, "cell")} numeric`
                              : `no number in ${count(report.cells, "cell")}`
                          }`}
                        />
                      ))}
                      <span className="sr-only">
                        {`${count(strip.length, "report")}: ${withNumbers} with numbers, ${strip.length - withNumbers} without.`}
                      </span>
                    </span>
                  )}
                </article>
              );
            })}
          </div>
          {!modelRows.length && (
            <p className="score-empty">No model matches this search.</p>
          )}
          <div className="model-pagination">
            <span>
              {modelRows.length
                ? Math.min(modelPage, modelPages - 1) * 16 + 1
                : 0}
              –
              {Math.min(
                (Math.min(modelPage, modelPages - 1) + 1) * 16,
                modelRows.length,
              )}{" "}
              of {modelRows.length} model configurations
            </span>
            <div>
              <button
                aria-label="Previous model page"
                disabled={modelPage === 0}
                onClick={() => setModelPage((p) => p - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <span>
                {Math.min(modelPage, modelPages - 1) + 1} / {modelPages}
              </span>
              <button
                aria-label="Next model page"
                disabled={modelPage >= modelPages - 1}
                onClick={() => setModelPage((p) => p + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </section>
      )}
      {tab === "ledger" && (
        <section
          className={`panel score-ledger ${tabSwitched ? "tab-arrived" : ""}`}
          aria-label="Every published model score"
        >
          <div className="model-directory-heading">
            <div>
              <span className="model-eyebrow">Source ledger</span>
              <h2>Published score evidence</h2>
              <p>
                {compact(ledgerRows.length)} table cells in this window,
                including missing and unlabeled results.
              </p>
            </div>
            <button
              className="button"
              onClick={() =>
                downloadFile(
                  "unibench-published-model-scores.csv",
                  scoreCsv(ledgerRows),
                  "text/csv;charset=utf-8",
                )
              }
            >
              <ArrowDownToLine size={16} /> Export scores
            </button>
          </div>
          <div className="model-directory-toolbar">
            <label className="model-search">
              <Search size={18} />
              <input
                aria-label="Search every score"
                placeholder="Search model, evaluation, or report…"
                value={ledgerQuery}
                onChange={(e) => {
                  setLedgerQuery(e.target.value);
                  setLedgerPage(0);
                }}
              />
            </label>
            <label className="ledger-reported">
              <input
                type="checkbox"
                checked={onlyReported}
                onChange={(e) => {
                  setOnlyReported(e.target.checked);
                  setLedgerPage(0);
                }}
              />{" "}
              Numeric scores only
            </label>
            <span className="ledger-total">
              <ListFilter size={16} />
              {compact(ledgerRows.length)} cells
            </span>
          </div>
          {ledgerModelId && (
            <div className="ledger-model-filter">
              <Fingerprint size={16} />
              <span>Only {frontierModelById.get(ledgerModelId)?.name}</span>
              <button
                className="icon-button"
                aria-label="Clear model score filter"
                onClick={() => {
                  setLedgerModelId("");
                  setLedgerPage(0);
                }}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {/* The ledger's running head hangs in the page margin beside the
              header row, like a label on a drawer's edge. */}
          <div className="score-ledger-frame">
            <span className="score-ledger-hang" aria-hidden="true">
              Every score · {compact(ledgerRows.length)} cells
            </span>
            <div
              className="score-ledger-scroll"
              tabIndex={0}
              aria-label="Scrollable score ledger"
              onFocus={keepFocusClearOfStickyColumn}
            >
              <table>
                <caption className="sr-only">
                  Published scores with source, publication date, units and
                  model identity. Missing results are not zero.
                </caption>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Score</th>
                    <th>Evaluation</th>
                    <th>Report</th>
                    <th>Date</th>
                    <th>Conditions</th>
                  </tr>
                </thead>
                <tbody>
                  {shownLedger.map((o) => {
                    const m = frontierModelById.get(o.modelId),
                      b = scoreBenchmarkById.get(o.benchmarkId),
                      s = scoreSourceById.get(o.sourceId),
                      state = cellState(o),
                      // The magnitude is drawn on the whole cohort's ruler, so
                      // two cells from one comparison line up.
                      ruler =
                        state === "numeric"
                          ? cohortPeers(o.sourceId, o.benchmarkId)?.scale
                          : undefined,
                      conditions = splitConditions(o.conditions);
                    return (
                      <tr key={o.id}>
                        <td>
                          <button
                            onClick={() => {
                              setSelected(o.modelId);
                              setTab("observatory");
                            }}
                          >
                            <CompanyMark
                              provider={m?.provider || "Unknown"}
                              size={18}
                            />
                            {m?.name}
                          </button>
                          <ModelCardLink
                            modelId={o.modelId}
                            variant="icon"
                            className="ledger-cardlink"
                          />
                          <small>{m?.provider}</small>
                        </td>
                        <td className="ledger-score">
                          <button
                            className={`score-value-cell ${state === "numeric" ? "" : "not-reported"}`}
                            onClick={() => inspectScore(o)}
                          >
                            {state === "numeric" ? (
                              <>
                                <span className="score-value-text">
                                  {o.displayValue}
                                </span>
                                <span className="sr-only">
                                  {`, ${valueWords(o.displayValue, b?.unit, b?.direction)}`}
                                </span>
                                {ruler && ruler.kind !== "none" && (
                                  <span className="score-value-track">
                                    <ScaleTrack
                                      scale={ruler}
                                      value={o.value}
                                      ink="var(--muted)"
                                    />
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <EvidenceMark state={state} />
                                <span className="score-value-text">
                                  {cellStateLabel(state, o.displayValue)}
                                </span>
                              </>
                            )}
                          </button>
                        </td>
                        <td>
                          <button onClick={() => navigateToScore(o)}>
                            {b?.name}
                          </button>
                          <small>
                            {b?.direction === "lower"
                              ? "Lower is better"
                              : "Higher is better"}{" "}
                            · {b?.unit}
                          </small>
                        </td>
                        <td>
                          <button
                            className="score-source-button"
                            onClick={() => inspectScore(o)}
                          >
                            {s?.name}
                            <ArrowUpRight size={13} />
                          </button>
                        </td>
                        <td className="ledger-date">{o.date || "Undated"}</td>
                        <td className="ledger-conditions">
                          {conditions.rest ? (
                            <details>
                              <summary>{conditions.first}</summary>
                              <p>{conditions.rest}</p>
                            </details>
                          ) : (
                            conditions.first
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {!ledgerRows.length && (
            <div className="score-empty">
              {ledgerModelId &&
              !scoreObservations.some((row) => row.modelId === ledgerModelId)
                ? `No score observations have been imported for ${frontierModelById.get(ledgerModelId)?.name}.`
                : "No scores match this search and time window."}
            </div>
          )}
          <div className="model-pagination">
            <span>
              {ledgerRows.length
                ? Math.min(ledgerPage, ledgerPages - 1) * 24 + 1
                : 0}
              –
              {Math.min(
                (Math.min(ledgerPage, ledgerPages - 1) + 1) * 24,
                ledgerRows.length,
              )}{" "}
              of {compact(ledgerRows.length)} cells
            </span>
            <div>
              <button
                aria-label="Previous score page"
                disabled={ledgerPage === 0}
                onClick={() => setLedgerPage((p) => p - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <span>
                {Math.min(ledgerPage, ledgerPages - 1) + 1} / {ledgerPages}
              </span>
              <button
                aria-label="Next score page"
                disabled={ledgerPage >= ledgerPages - 1}
                onClick={() => setLedgerPage((p) => p + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </section>
      )}
      <dialog
        ref={evidenceDialog}
        className="score-evidence-dialog"
        aria-label="Score source evidence"
        onCancel={() => setScoreDetail(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              setScoreDetail(null);
          }
        }}
      >
        {scoreDetail && (
          <section
            className="score-evidence-detail panel"
            aria-label="Selected score evidence"
            data-observation-id={scoreDetail.id}
          >
            <div>
              <span className="model-eyebrow">Source evidence</span>
              <button
                className="icon-button"
                aria-label="Close score evidence"
                onClick={() => setScoreDetail(null)}
              >
                <X size={18} />
              </button>
            </div>
            <h2>
              {frontierModelById.get(scoreDetail.modelId)?.name}{" "}
              <span>{reportedLabel(scoreDetail)}</span>
            </h2>
            <h3>
              {scoreBenchmarkById.get(scoreDetail.benchmarkId)?.name} ·{" "}
              {scoreBenchmarkById.get(scoreDetail.benchmarkId)?.unit}
            </h3>
            <p>{scoreDetail.conditions}</p>
            <dl className="score-evidence-facts">
              <div>
                <dt>Observation ID</dt>
                <dd>
                  <code>{scoreDetail.id}</code>
                </dd>
              </div>
              <div>
                <dt>Original source cell</dt>
                <dd>{scoreDetail.displayValue}</dd>
              </div>
              <div>
                <dt>Reported model label</dt>
                <dd>
                  {scoreDetail.reportedModelLabel ||
                    frontierModelById.get(scoreDetail.modelId)?.name}
                </dd>
              </div>
            </dl>
            <details className="score-report-qualifications">
              <summary>Report coverage and qualifications</summary>
              <p>{scoreSourceById.get(scoreDetail.sourceId)?.notes}</p>
            </details>
            <footer>
              <span>
                Published {scoreDetail.date || "date not established"}
              </span>
              <OpenModelCard
                modelId={scoreDetail.modelId}
                observationId={scoreDetail.id}
                className="score-evidence-cardlink"
              />
              {safeUrl(
                scoreSourceById.get(scoreDetail.sourceId)?.url || "",
              ) && (
                <a
                  href={scoreSourceById.get(scoreDetail.sourceId)?.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open primary source <ArrowUpRight size={15} />
                </a>
              )}
            </footer>
          </section>
        )}
      </dialog>
      <div className="model-provenance-footer">
        <Fingerprint size={17} />
        <p>
          Every named model and extracted score cell from {scoreSources.length}{" "}
          imported reports. Missing values remain explicit. Timeline dates
          follow report publication; undated sources are included separately.{" "}
          <button
            onClick={() => {
              setTab("ledger");
              setLedgerModelId("");
              setLedgerQuery("");
              setLedgerPage(0);
            }}
          >
            Inspect the full ledger <ArrowRight size={15} />
          </button>
        </p>
      </div>
    </div>
  );
}
