import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  ArrowDownToLine,
  ArrowDown,
  ArrowRight,
  CircleAlert,
  Crosshair,
  Edit3,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import cardCuration from "../../../data/frontier/card-curation.json";
import {
  frontierModels,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "../../lib/modelScores";
import { downloadFile } from "../../lib/catalog";
import { formatDay } from "../../lib/modelCardLayout";
import { useSlidingIndicator } from "../../lib/motion";
import {
  attemptedScenarioCost,
  advanceRun,
  clampK,
  createTaskPlan,
  DEFAULT_K,
  failRunStep,
  initialRun,
  retryRunStep,
  routeRecord,
  routeStep,
  runClock,
  SKILL_LABELS,
  workloadMissing,
} from "../../lib/taskPlan";
import type {
  RoutingMode,
  ScenarioRate,
  SkillKind,
  StepRoute,
  Workload,
} from "../../lib/taskPlan";
import { LcdMeter } from "../../cosmic";
import { MissionGraph, MissionKey, PlanList } from "./MissionGraph";
import { MissionInspector, formatScenarioCost } from "./MissionInspector";
import type { InspectorTab } from "./MissionInspector";
import { MonitorDialog } from "./MonitorDialog";
import { RunLedger } from "./RunLedger";
import "./monitor.css";

const MissionSetup = lazy(() =>
  import("./MissionSetup").then((file) => ({ default: file.MissionSetup })),
);

const routingData = {
  models: frontierModels,
  benchmarks: scoreBenchmarks,
  observations: scoreObservations,
};
/** Who published each report, where it is known (card curation). */
const sourcePublishers = (
  cardCuration as { sourcePublishers: Record<string, string | null> }
).sourcePublishers;
const defaultGoal =
  "Build an interactive benchmark workspace where every chart traces back to its exact source evidence.";
/** Goals up to this length are the page's claim, set at section size. */
const CLAIM_LENGTH = 120;

type Presentation = "dock" | "inline" | "sheet";
/*
 * Where the step details sit, from the monitor's own width: beside the map
 * from 880px (a 316px dock), below it from 651px (inline, never modal, so
 * the map and its lineage stay in view), and in a bottom sheet on phones.
 * The same rule runs before first paint and on every resize, so a monitor
 * never arrives docked and then flips to a sheet.
 */
const presentationFor = (width: number): Presentation =>
  width >= 880 ? "dock" : width > 650 ? "inline" : "sheet";

export default function AgentMonitor() {
  const [goal, setGoal] = useState(defaultGoal);
  const [skill, setSkill] = useState<SkillKind>("visualization");
  const [plan, setPlan] = useState(() =>
    createTaskPlan(defaultGoal, "visualization"),
  );
  const [run, setRun] = useState(() => initialRun(plan));
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState("brief");
  const [sourceId, setSourceId] = useState("openai-gpt-6-astra-2026-09-03");
  const [mode, setMode] = useState<RoutingMode>("capability");
  const [k, setK] = useState(DEFAULT_K);
  // A reader's deciding evaluation for a step whose report holds none of
  // its declared ones, keyed by report and step.
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<Record<string, ScenarioRate>>({});
  const [workload, setWorkload] = useState<Workload>({
    inputTokens: 8000,
    outputTokens: 2000,
  });
  const [candidateId, setCandidateId] = useState("");
  const [setup, setSetup] = useState<"mission" | "rates" | null>(null);
  const [tab, setTab] = useState<InspectorTab>("step");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [presentation, setPresentation] = useState<Presentation>(() =>
    presentationFor(window.innerWidth - 64),
  );
  const [follow, setFollow] = useState(false);
  const [message, setMessage] = useState(
    "Select any step to inspect its contract and model evidence.",
  );
  const host = useRef<HTMLDivElement>(null);
  const flightRef = useRef<HTMLElement>(null);
  const modesRef = useRef<HTMLDivElement>(null);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  // One pill slides between Capability and Value.
  useSlidingIndicator(modesRef, '[aria-pressed="true"]', mode);
  const [sceneVisible, setSceneVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const previousRun = useRef(run);
  const advancing = playing && sceneVisible && pageVisible;
  const source = scoreSources.find((s) => s.id === sourceId);
  const publisher = sourcePublishers[sourceId] ?? null;
  const step = plan.steps.find((s) => s.id === selected) || plan.steps[0];
  const stepRun = run.find((s) => s.id === step.id)!;
  const routes = useMemo(
    () =>
      Object.fromEntries(
        plan.steps.map((s) => [
          s.id,
          routeStep(routingData, s, sourceId, {
            mode,
            rates,
            workload,
            k,
            choice: choices[`${sourceId}|${s.id}`] ?? null,
          }),
        ]),
      ) as Record<string, StepRoute>,
    [plan, sourceId, mode, rates, workload, k, choices],
  );
  const route = routes[step.id];
  const selectedCandidate =
    route.candidates.find((c) => c.model.id === candidateId) ||
    route.routed ||
    route.candidates[0];
  const ready = plan.steps.every((s) => routes[s.id].state === "routed");
  const unrouted = plan.steps.filter((s) => routes[s.id].state !== "routed");
  const toChoose = unrouted.filter((s) => routes[s.id].state === "choose");
  const completed = run.filter((s) => s.status === "succeeded").length;
  const clock = runClock(run);
  const failed = run.find((s) => s.status === "failed");
  const active = run.filter((s) => s.status === "running");
  const started = run.some((s) => s.attempts > 0);
  const stepCost = (id: string) => routes[id].routed?.cost ?? null;
  // Steps that carry a scenario cost: a count, so the footer can show it as
  // a meter beside the dollar words (a cost itself is never a meter).
  const priced = plan.steps.filter((s) => stepCost(s.id) !== null).length;
  const totalCost = plan.steps.every((s) => stepCost(s.id) !== null)
    ? plan.steps.reduce((sum, s) => sum + stepCost(s.id)!, 0)
    : null;
  const incurredCost = attemptedScenarioCost(
    run,
    Object.fromEntries(plan.steps.map((s) => [s.id, stepCost(s.id)])),
  );
  const phase =
    completed === plan.steps.length
      ? "Complete"
      : failed
        ? "Failure injected · paused"
        : advancing
          ? `Simulating · tick ${clock}`
          : playing
            ? "Paused out of view"
            : started
              ? "Paused"
              : "Ready to simulate";
  // Every model the report holds a cell for: worked out once per report,
  // not on every simulated tick.
  const sourceModels = useMemo(
    () =>
      frontierModels.filter((m) =>
        scoreObservations.some(
          (o) => o.sourceId === sourceId && o.modelId === m.id,
        ),
      ),
    [sourceId],
  );
  const caveat =
    publisher && sourceModels.some((m) => m.provider === publisher)
      ? `${publisher}'s own release comparison; its ranks are publisher-reported.`
      : null;
  const claim = plan.goal.length <= CLAIM_LENGTH;
  const runnable = ready && !failed && completed < plan.steps.length;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    // A hidden view measures 0: keep the last real presentation. App mounts
    // the monitor hidden a moment before it shows it, so the first real
    // width arrives with the frame that shows the view; it is applied
    // before that frame is painted, never one frame late.
    const first = el.getBoundingClientRect().width;
    if (first > 0) setPresentation(presentationFor(first));
    const size = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width > 0) flushSync(() => setPresentation(presentationFor(width)));
    });
    size.observe(el);
    return () => size.disconnect();
  }, []);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setSceneVisible(entry.isIntersecting),
    );
    if (flightRef.current) observer.observe(flightRef.current);
    const visibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (presentation !== "sheet") setInspectorOpen(false);
  }, [presentation]);
  useEffect(() => {
    if (!advancing) return;
    const timer = window.setInterval(
      () => setRun((current) => advanceRun(plan, current)),
      900,
    );
    return () => clearInterval(timer);
  }, [advancing, plan]);
  useEffect(() => {
    if (failed || completed === plan.steps.length) setPlaying(false);
  }, [failed, completed, plan.steps.length]);
  useEffect(() => {
    const changes = run.filter(
      (state) =>
        state.status !== "queued" &&
        previousRun.current.find((old) => old.id === state.id)?.status !==
          state.status,
    );
    if (changes.length)
      setMessage(
        changes
          .map(
            (state) =>
              `${plan.steps.find((s) => s.id === state.id)?.title}: ${state.status === "succeeded" ? "complete" : state.status}`,
          )
          .join(" · "),
      );
    previousRun.current = run;
  }, [run, plan]);
  useEffect(() => {
    if (!follow) return;
    const target =
      run.find((s) => s.status === "failed") ||
      run.find((s) => s.status === "running") ||
      run.filter((s) => s.status === "succeeded").at(-1);
    if (target && selected !== target.id) {
      setSelected(target.id);
      setCandidateId("");
    }
  }, [follow, run, selected]);

  // Stable handlers, so the memoised step details skip the simulation's
  // ticks that do not touch them.
  const chooseStep = useCallback(
    (id: string) => {
      setFollow(false);
      setSelected(id);
      setCandidateId("");
      setTab("step");
      if (presentation === "sheet") setInspectorOpen(true);
    },
    [presentation],
  );
  const inspectCandidate = useCallback((id: string) => {
    setCandidateId(id);
    setFollow(false);
    setTab("evidence");
  }, []);
  const stepId = step.id;
  const chooseEvaluation = useCallback(
    (benchmarkId: string) =>
      setChoices((current) => ({
        ...current,
        [`${sourceId}|${stepId}`]: benchmarkId,
      })),
    [sourceId, stepId],
  );
  const showDetails = () => {
    if (presentation === "sheet") {
      setInspectorOpen(true);
      return;
    }
    const heading = detailsHeading.current;
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  };
  const reset = () => {
    setPlaying(false);
    setFollow(false);
    setRun(initialRun(plan));
    setMessage("Simulation reset. The plan and routing inputs are retained.");
  };
  const regenerate = () => {
    if (!goal.trim()) return;
    const next = createTaskPlan(goal, skill);
    setPlan(next);
    setRun(initialRun(next));
    setPlaying(false);
    setFollow(false);
    setSelected("brief");
    setCandidateId("");
    setTab("step");
    setSetup(null);
    setMessage(
      "Eight steps generated from the selected versioned local skill template.",
    );
  };
  const start = () => {
    if (!ready || failed || completed === plan.steps.length) return;
    if (!started) setRun((current) => advanceRun(plan, current));
    setPlaying(true);
  };
  const injectFailure = () => {
    const target = active.find((s) => s.id === selected) || active[0];
    if (!target) return;
    setRun((current) => failRunStep(plan, current, target.id));
    setPlaying(false);
    setSelected(target.id);
    setCandidateId("");
    setTab("step");
  };
  const retry = () => {
    if (!failed) return;
    setRun((current) => retryRunStep(current, failed.id));
    setPlaying(true);
  };
  const exportPlan = () =>
    downloadFile(
      "atlas-mission-plan.json",
      JSON.stringify(
        {
          ...plan,
          execution: "local simulation only",
          sourceId,
          mode,
          rankWindow: mode === "value" ? k : null,
          choices: Object.fromEntries(
            Object.entries(choices)
              .filter(([key]) => key.startsWith(`${sourceId}|`))
              .map(([key, id]) => [key.slice(sourceId.length + 1), id]),
          ),
          workload,
          scenarioRates: rates,
          clock,
          run,
          assignments: plan.steps.map((s) => routeRecord(routes[s.id])),
        },
        null,
        2,
      ),
      "application/json",
    );
  const inspector = (presentationNow: Presentation) => (
    <MissionInspector
      ref={presentationNow === "sheet" ? undefined : detailsHeading}
      plan={plan}
      step={step}
      state={stepRun}
      route={route}
      selectedCandidate={selectedCandidate}
      source={source}
      publisher={publisher}
      mode={mode}
      advancing={advancing}
      tab={tab}
      presentation={presentationNow}
      locked={started}
      onTab={setTab}
      onStep={chooseStep}
      onCandidate={inspectCandidate}
      onChoose={chooseEvaluation}
    />
  );

  return (
    <div
      ref={host}
      className={`agent-monitor is-${presentation} ${presentation === "dock" ? "has-inspector-dock" : "has-inspector-sheet"}`}
      data-testid="agent-monitor"
      data-running={advancing}
      data-presentation={presentation}
    >
      <section
        className="mission-command cs-bracketed"
        aria-label="Mission summary"
        data-goal={claim ? "claim" : "long"}
      >
        <div className="mission-command-top">
          <span className="monitor-kicker mn-frame">
            Mission · {SKILL_LABELS[plan.skill]}
          </span>
          <button
            type="button"
            className="mission-edit"
            aria-label="Edit mission"
            onClick={() => setSetup("mission")}
          >
            <Edit3 size={15} aria-hidden="true" /> <span>Edit mission</span>
          </button>
        </div>
        <div className="mission-command-meta">
          <button
            type="button"
            className="mission-source"
            onClick={() => setSetup("mission")}
          >
            <span className="mission-source-label">Source report</span>
            <strong>
              {source?.name || "Unknown source"}
              <span className="mission-source-date">
                {" "}
                ·{" "}
                {source?.publishedAt
                  ? formatDay(source.publishedAt)
                  : "Undated"}
              </span>
            </strong>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
          <div
            className="routing-modes has-sliding-indicator"
            role="group"
            aria-label="Mission routing mode"
            ref={modesRef}
          >
            <button
              type="button"
              aria-pressed={mode === "capability"}
              disabled={started}
              onClick={() => setMode("capability")}
            >
              Capability
            </button>
            <button
              type="button"
              aria-pressed={mode === "value"}
              disabled={started}
              onClick={() => {
                setMode("value");
                setSetup("rates");
              }}
            >
              Value
            </button>
          </div>
          {mode === "value" && (
            <div
              className="rank-window"
              role="group"
              aria-label="Value route rank window"
            >
              <span id="rank-window-label">Rank {k} or better</span>
              <button
                type="button"
                aria-label="Narrow the rank window"
                disabled={started || k <= 1}
                onClick={() => setK((v) => clampK(v - 1))}
              >
                <Minus size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Widen the rank window"
                disabled={started || k >= 5}
                onClick={() => setK((v) => clampK(v + 1))}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            className="scenario-toggle"
            onClick={() => setSetup("rates")}
          >
            <SlidersHorizontal size={14} aria-hidden="true" /> Scenario rates
          </button>
        </div>
        <p className="mission-goal">
          <span>{plan.goal}</span>
        </p>
      </section>
      <section
        ref={flightRef}
        className="mission-flight cs-bracketed"
        aria-label="Local mission simulation"
      >
        <div className="mission-run-controls">
          <div className="run-control-buttons">
            {/* Amber marks the one action to take now: Run, Resume or
                Pause; while a failure stands, Retry. A disabled command is
                never amber. */}
            <button
              type="button"
              className={runnable ? "mission-primary" : "mission-run"}
              onClick={playing ? () => setPlaying(false) : start}
              disabled={!runnable}
            >
              {playing ? (
                <Pause size={15} aria-hidden="true" />
              ) : (
                <Play size={15} aria-hidden="true" />
              )}
              {playing
                ? "Pause simulation"
                : started
                  ? "Resume simulation"
                  : "Run simulation"}
            </button>
            <button
              type="button"
              className="follow-toggle"
              aria-pressed={follow}
              onClick={() => setFollow(!follow)}
            >
              <Crosshair size={15} aria-hidden="true" /> Follow execution
            </button>
            {failed ? (
              <button
                type="button"
                className="mission-primary retry-button"
                onClick={retry}
              >
                <RotateCcw size={15} aria-hidden="true" /> Retry failed step
              </button>
            ) : (
              <button
                type="button"
                onClick={injectFailure}
                disabled={!active.length}
              >
                <CircleAlert size={15} aria-hidden="true" /> Inject failure
              </button>
            )}
            <button type="button" onClick={reset}>
              <RotateCcw size={15} aria-hidden="true" /> Reset
            </button>
          </div>
          {/* The run's phase sits with the transport it reports on. The
              current-step lamp is lit while the run advances and re-keyed on
              every simulated tick, so it steps (one finite ignition) only
              while a simulation the reader started is playing; at rest it
              holds still. */}
          <span className={`mission-phase ${failed ? "is-failed" : ""}`}>
            <i
              aria-hidden="true"
              className="mn-lamp"
              key={advancing ? `tick-${clock}` : "rest"}
              data-lit={advancing || undefined}
              data-step={advancing || undefined}
            />
            {phase}
          </span>
          <button type="button" className="mission-export" onClick={exportPlan}>
            <ArrowDownToLine size={15} aria-hidden="true" /> Export plan
          </button>
        </div>
        {!ready && (
          <p className="mission-route-warning">
            <CircleAlert size={15} aria-hidden="true" />
            {[
              unrouted.some((s) => routes[s.id].state === "no-evidence") &&
                "This report lacks comparative evidence for one or more steps. Choose a broader source.",
              toChoose.length > 0 &&
                `It holds none of the declared evaluations for ${toChoose.length} ${toChoose.length === 1 ? "step" : "steps"}: choose one in Step details.`,
              mode === "value" &&
                unrouted.some((s) => routes[s.id].state === "no-route") &&
                `Add valid positive scenario costs for the models at rank ${k} or better to route every step.`,
            ]
              .filter(Boolean)
              .join(" ")
              .replace(/^It holds/, "This report holds")}
          </p>
        )}
        <div className="mission-instrument">
          <div className="mission-map-column">
            <header className="flight-header">
              <h2 className="monitor-heading">Dependency map</h2>
              <span className="flight-count">8 steps</span>
              {caveat && <p className="mission-caveat">{caveat}</p>}
            </header>
            <MissionGraph
              plan={plan}
              run={run}
              selected={step.id}
              routes={routes}
              advancing={advancing}
              onSelect={chooseStep}
            />
            {presentation !== "dock" && (
              <button
                type="button"
                className="open-step-sheet"
                onClick={showDetails}
              >
                <span>
                  Selected: <strong>{step.title}</strong>
                </span>
                <span>
                  {presentation === "inline" ? (
                    <>
                      Details below <ArrowDown size={14} aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      Inspect step <ArrowRight size={14} aria-hidden="true" />
                    </>
                  )}
                </span>
              </button>
            )}
          </div>
          {presentation === "dock" && (
            <aside
              className="mission-inspector-dock"
              aria-label="Mission inspector"
            >
              {inspector("dock")}
            </aside>
          )}
          {presentation === "inline" && (
            <section
              className="mission-inspector-inline"
              aria-label="Mission inspector"
            >
              {inspector("inline")}
            </section>
          )}
          <div className="mission-key">
            <MissionKey />
          </div>
          <RunLedger plan={plan} run={run} advancing={advancing} />
          <PlanList
            plan={plan}
            run={run}
            routes={routes}
            advancing={advancing}
          />
        </div>
        <footer className="flight-footer">
          {/* Counts only (T-3): steps complete, and steps that carry a
              scenario cost. The costs themselves stay words. */}
          <div className="mission-progress">
            <LcdMeter
              value={completed}
              max={plan.steps.length}
              words={`${completed} of ${plan.steps.length} complete`}
            />
          </div>
          <span className="mission-plan-cost">
            <span>
              Plan{" "}
              <strong>
                {workloadMissing(workload)
                  ? "Enter tokens"
                  : formatScenarioCost(totalCost)}
              </strong>
            </span>
            <LcdMeter
              value={priced}
              max={plan.steps.length}
              words={`${priced} of ${plan.steps.length} steps priced`}
            />
          </span>
          <span>
            Simulated attempts{" "}
            <strong>
              {started ? formatScenarioCost(incurredCost) : "No attempts yet"}
            </strong>
            <small>incl. retries</small>
          </span>
        </footer>
      </section>
      <div className="mission-status-line">
        <span className="mission-simulation-label">
          Local simulation · no executor
        </span>
        <p role="status">{message}</p>
      </div>
      <p className="mission-lifecycle-note">
        Three simulated ticks per step. Pauses offscreen and in hidden tabs.
        Scores and scenario prices are evidence inputs, not promises of task
        performance.
      </p>
      <Suspense fallback={null}>
        <MissionSetup
          panel={setup}
          onClose={() => setSetup(null)}
          goal={goal}
          onGoal={setGoal}
          skill={skill}
          onSkill={setSkill}
          onGenerate={regenerate}
          sourceId={sourceId}
          onSource={(id) => {
            setSourceId(id);
            setCandidateId("");
          }}
          sources={scoreSources}
          mode={mode}
          onMode={setMode}
          rates={rates}
          onRates={setRates}
          workload={workload}
          onWorkload={setWorkload}
          models={sourceModels}
          locked={started}
          playing={playing}
        />
      </Suspense>
      {presentation === "sheet" && (
        <MonitorDialog
          open={inspectorOpen}
          title="Step details"
          onClose={() => setInspectorOpen(false)}
          className="mission-detail-sheet"
        >
          {inspector("sheet")}
        </MonitorDialog>
      )}
    </div>
  );
}
