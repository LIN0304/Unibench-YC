import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Columns3,
  Database,
  Fingerprint,
  ListFilter,
  Orbit,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import { byId, downloadFile, safeUrl } from "../../lib/catalog";
import { prefersReducedMotion, useSlidingIndicator } from "../../lib/motion";
import {
  frontierModels,
  frontierModelById,
  dateNumber,
  dateString,
  observationsInWindow,
  providerColor,
  scoreBenchmarkById,
  scoreBenchmarks,
  scoreCsv,
  scoreObservations,
  scoreSourceById,
  scoreSources,
  timelineMax,
  timelineMin,
} from "../../lib/modelScores";
import type { ScoreObservation } from "../../lib/modelScores";
import { Timeline } from "./Timeline";
import { SourceProfiles } from "./SourceProfiles";
import { CompanyMark } from "../CompanyMark";
import { VisualPanelBoundary } from "../VisualPanelBoundary";
import { useRankGlide } from "./useRankGlide";
import "./models.css";
import "./profiles.css";
const ScoreStage = lazy(() =>
  import("./ScoreStage").then((m) => ({ default: m.ScoreStage })),
);
const compact = (n: number) => new Intl.NumberFormat("en").format(n);
const reportedLabel = (score: ScoreObservation) =>
  score.value !== null
    ? score.displayValue
    : score.displayValue === "Not numerically labeled"
      ? "Unlabeled in chart"
      : score.displayValue.startsWith("N/A")
        ? score.displayValue
        : "Not reported";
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
      ...observationsInWindow(start, end),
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
  const comparisonRows = useMemo(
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
  const maximum =
    metric?.unit === "%"
      ? Math.max(100, ...numericRows.map((o) => o.value))
      : Math.max(1, ...numericRows.map((o) => o.value));
  const minimum = Math.min(0, ...numericRows.map((o) => o.value));
  const signed = minimum < 0;
  const scorePosition = (value: number) =>
    ((value - minimum) / (maximum - minimum)) * 100;
  const points = numericRows.map((o) => ({
    id: o.modelId,
    name: frontierModelById.get(o.modelId)?.name || o.modelId,
    value: o.value,
    label: o.displayValue,
    color: providerColor(frontierModelById.get(o.modelId)?.provider || ""),
  }));
  const providers = [...new Set(frontierModels.map((m) => m.provider))].sort();
  const modelRows = useMemo(
    () =>
      frontierModels.filter(
        (m) =>
          (!provider || m.provider === provider) &&
          `${m.name} ${m.provider}`
            .toLowerCase()
            .includes(deferredQuery.toLowerCase()),
      ),
    [provider, deferredQuery],
  );
  const modelPages = Math.max(1, Math.ceil(modelRows.length / 16));
  const shownModels = modelRows.slice(
    Math.min(modelPage, modelPages - 1) * 16,
    (Math.min(modelPage, modelPages - 1) + 1) * 16,
  );
  const selectedModel = frontierModelById.get(selected);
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
  const barsRef = useRef<HTMLDivElement>(null);
  useRankGlide(
    barsRef,
    `${tab}:${mode}:${measureKey}:${numericRows.map((o) => o.modelId).join()}`,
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
      <div
        className="model-workspace-tabs has-sliding-indicator"
        data-indicator-style="underline"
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
          <Columns3 size={17} /> All models <span>{frontierModels.length}</span>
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
        <label>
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
          <div
            className={`observatory-layout ${mode === "profiles" ? "with-profiles" : ""} ${tabSwitched ? "tab-arrived" : ""}`}
          >
            <section className="score-theater panel">
              <div className="score-theater-heading">
                <div>
                  <span className="model-eyebrow">
                    <i className="signal-mark" /> PERFORMANCE COMPARISON
                  </span>
                  <h2>
                    {mode === "profiles"
                      ? "Source profiles"
                      : metric?.name || "Score evidence"}
                  </h2>
                  <p>
                    {numericRows.length} configurations ·{" "}
                    {metric?.direction === "lower"
                      ? "Lower is better"
                      : "Higher is better"}
                  </p>
                </div>
                <div
                  className="segmented-control has-sliding-indicator"
                  data-indicator-style="pill"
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
                {mode !== "profiles" && (
                  <span>
                    {metric?.direction === "lower"
                      ? "↓ Lower is better"
                      : "↑ Higher is better"}{" "}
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
                  <VisualPanelBoundary fallbackLabel="Use score bars" onFallback={() => setMode("bars")}>
                  <Suspense
                    fallback={
                      <div className="score-stage-loading">
                        <Orbit size={30} />
                        <p>Opening the score stage…</p>
                      </div>
                    }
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
                  </Suspense>
                  </VisualPanelBoundary>
                ) : (
                  <div className="exact-score-bars" ref={barsRef}>
                    {signed && (
                      <p className="signed-score-note">
                        This index includes negative scores. Bars extend from
                        the zero baseline in both directions.
                      </p>
                    )}
                    {/* A new domain's ticks settle with the new bars. */}
                    <div
                      className="score-bar-axis"
                      key={`${measureKey}:${minimum}:${maximum}`}
                    >
                      <span>{minimum}</span>
                      <span>{signed ? "Signed index" : maximum / 2}</span>
                      <span>
                        {maximum}
                        {metric?.unit === "%" ? "%" : ""}
                      </span>
                    </div>
                    {numericRows.map((o, rank) => {
                      const m = frontierModelById.get(o.modelId);
                      return (
                        <button
                          key={o.modelId}
                          data-flip={o.modelId}
                          onClick={() => inspectScore(o)}
                          className={selected === o.modelId ? "selected" : ""}
                        >
                          <span className="score-row-identity">
                            <span className="score-rank">
                              {String(rank + 1).padStart(2, "0")}
                            </span>
                            <CompanyMark
                              className="score-provider-mark"
                              provider={m?.provider || "Unknown"}
                              size={22}
                            />
                            <span className="score-model-name">{m?.name}</span>
                            <small>{m?.provider}</small>
                          </span>
                          <div className="exact-score-track">
                            {signed && (
                              <span
                                className="score-zero-line"
                                style={{ left: `${scorePosition(0)}%` }}
                              />
                            )}
                            {/* Keyed by the domain too: a rescaled axis is a
                                new ruler, so bars regrow on it rather than
                                gliding through lengths that belong to
                                neither scale. */}
                            <i
                              key={`${measureKey}:${minimum}:${maximum}`}
                              style={{
                                left: `${scorePosition(Math.min(0, o.value))}%`,
                                width: `${(Math.abs(o.value) / (maximum - minimum)) * 100}%`,
                                background: providerColor(m?.provider || ""),
                                transformOrigin: o.value < 0 ? "right" : "left",
                                animationDelay: `${90 + Math.min(rank, 8) * 24}ms`,
                              }}
                            />
                          </div>
                          <strong className="exact-score-value">
                            {o.displayValue}
                            <ArrowUpRight size={13} />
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
              {comparisonRows.some((o) => o.value === null) && (
                <div className="missing-score-note">
                  <CircleHelp size={15} />
                  <span>
                    No numeric value available in this source:{" "}
                    {comparisonRows
                      .filter((o) => o.value === null)
                      .map((o) => frontierModelById.get(o.modelId)?.name)
                      .join(" · ")}
                  </span>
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
                <span className="model-eyebrow">MODEL DOSSIER</span>
                <Fingerprint size={17} />
              </div>
              <div className="model-focus-identity" key={selected}>
                <span
                  className="model-provider-badge"
                  style={
                    {
                      "--provider-color": providerColor(
                        selectedModel?.provider || "",
                      ),
                    } as React.CSSProperties
                  }
                >
                  <CompanyMark
                    provider={selectedModel?.provider || "Unknown"}
                    size={29}
                  />
                </span>
                <div>
                  <span className="model-provider-label">
                    {selectedModel?.provider || "MODEL DIRECTORY"}
                  </span>
                  <h2>{selectedModel?.name || "Choose a model"}</h2>
                </div>
              </div>
              <dl className="model-release-facts">
                <div>
                  <dt>Released</dt>
                  <dd>{selectedModel?.releasedAt || "Date not disclosed"}</dd>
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
                <strong key={selectedActiveScore?.id || "none"}>
                  {selectedActiveScore
                    ? reportedLabel(selectedActiveScore)
                    : "—"}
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
                  <span className="model-eyebrow">ALSO IN THIS REPORT</span>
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
      <Timeline start={start} end={end} onChange={changeWindow} />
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
              <span className="model-eyebrow">MODEL REGISTRY</span>
              <h2>All model configurations</h2>
              <p>
                Browse the source index. Select a model or build a comparison.
              </p>
            </div>
            <span className="model-directory-count">
              {modelRows.length} models
            </span>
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
              const rows = windowRows.filter((o) => o.modelId === m.id),
                numeric = rows.filter((o) => o.value !== null).length;
              return (
                <article
                  className={`model-directory-card ${selected === m.id ? "selected" : ""}`}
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
                        } as React.CSSProperties
                      }
                    >
                      <CompanyMark provider={m.provider} size={24} />
                    </span>
                    <span className="model-card-name">
                      <h3>{m.name}</h3>
                      <span className="model-card-provider">
                        <i style={{ background: providerColor(m.provider) }} />
                        {m.provider}
                      </span>
                      <span
                        className={`model-card-release ${m.releasedAt ? "" : "is-undated"}`}
                      >
                        {m.releasedAt ? `Released ${m.releasedAt}` : "Undated"}
                      </span>
                    </span>
                    <span className="model-card-count">
                      <strong>{numeric}</strong>
                      <span>published scores</span>
                    </span>
                    <span className="model-card-reports">
                      <strong>
                        {new Set(rows.map((o) => o.sourceId)).size}
                      </strong>
                      <span>reports</span>
                    </span>
                    <ArrowUpRight className="model-card-open" size={17} />
                  </button>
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
              <span className="model-eyebrow">SOURCE LEDGER</span>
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
          <div
            className="score-ledger-scroll"
            tabIndex={0}
            aria-label="Scrollable score ledger"
          >
            <table>
              <caption className="sr-only">
                Published scores with source, publication date, units and model
                identity. Missing results are not zero.
              </caption>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Evaluation / protocol</th>
                  <th>Score</th>
                  <th>Published</th>
                  <th>Source / conditions</th>
                </tr>
              </thead>
              <tbody>
                {shownLedger.map((o) => {
                  const m = frontierModelById.get(o.modelId),
                    b = scoreBenchmarkById.get(o.benchmarkId),
                    s = scoreSourceById.get(o.sourceId);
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
                        <small>{m?.provider}</small>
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
                          className={`score-value-cell ${o.value === null ? "not-reported" : ""}`}
                          onClick={() => inspectScore(o)}
                        >
                          {reportedLabel(o)}
                          <ArrowUpRight size={12} />
                        </button>
                      </td>
                      <td>{o.date || "Undated"}</td>
                      <td>
                        <button
                          className="score-source-button"
                          onClick={() => inspectScore(o)}
                        >
                          {s?.name}
                          <ArrowUpRight size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
              <span className="model-eyebrow">SOURCE EVIDENCE</span>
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
