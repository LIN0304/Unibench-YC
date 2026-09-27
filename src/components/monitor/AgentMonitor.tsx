import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  CircleAlert,
  Crosshair,
  Edit3,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import {
  frontierModels,
  scoreBenchmarks,
  scoreObservations,
  scoreSources,
} from "../../lib/modelScores";
import { downloadFile } from "../../lib/catalog";
import { useSlidingIndicator } from "../../lib/motion";
import {
  attemptedScenarioCost,
  advanceRun,
  createTaskPlan,
  failRunStep,
  initialRun,
  rankCandidates,
  retryRunStep,
  SKILL_LABELS,
} from "../../lib/taskPlan";
import type {
  RoutingMode,
  ScenarioRate,
  SkillKind,
  Workload,
} from "../../lib/taskPlan";
import { MissionGraph } from "./MissionGraph";
import { MissionInspector, formatScenarioCost } from "./MissionInspector";
import type { InspectorTab } from "./MissionInspector";
import { MissionSetup } from "./MissionSetup";
import { MonitorDialog } from "./MonitorDialog";
import "./monitor.css";

const routingData = {
  models: frontierModels,
  benchmarks: scoreBenchmarks,
  observations: scoreObservations,
};
const defaultGoal =
  "Build an interactive benchmark workspace where every chart traces back to its exact source evidence.";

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
  const [rates, setRates] = useState<Record<string, ScenarioRate>>({});
  const [workload, setWorkload] = useState<Workload>({
    inputTokens: 8000,
    outputTokens: 2000,
  });
  const [candidateId, setCandidateId] = useState("");
  const [setup, setSetup] = useState<"mission" | "rates" | null>(null);
  const [tab, setTab] = useState<InspectorTab>("step");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [isDocked, setIsDocked] = useState(window.innerWidth >= 1280);
  const [follow, setFollow] = useState(false);
  const [message, setMessage] = useState(
    "Select any step to inspect its contract and model evidence.",
  );
  const host = useRef<HTMLDivElement>(null);
  const flightRef = useRef<HTMLElement>(null);
  const modesRef = useRef<HTMLDivElement>(null);
  // One pill slides between Capability and Value.
  useSlidingIndicator(modesRef, '[aria-pressed="true"]', mode);
  const [sceneVisible, setSceneVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const previousRun = useRef(run);
  const advancing = playing && sceneVisible && pageVisible;
  const source = scoreSources.find((s) => s.id === sourceId);
  const step = plan.steps.find((s) => s.id === selected) || plan.steps[0];
  const stepRun = run.find((s) => s.id === step.id)!;
  const routes = useMemo(
    () =>
      Object.fromEntries(
        plan.steps.map((s) => [
          s.id,
          rankCandidates(
            routingData,
            sourceId,
            s.domains,
            mode,
            rates,
            workload,
          ),
        ]),
      ),
    [plan, sourceId, mode, rates, workload],
  );
  const assignments = useMemo(
    () =>
      Object.fromEntries(
        plan.steps.map((s) => [s.id, routes[s.id].find((c) => c.eligible)]),
      ),
    [plan, routes],
  );
  const candidates = routes[step.id];
  const selectedCandidate =
    candidates.find((c) => c.model.id === candidateId) || candidates[0];
  const ready = plan.steps.every((s) => Boolean(assignments[s.id]));
  const completed = run.filter((s) => s.status === "succeeded").length;
  const failed = run.find((s) => s.status === "failed");
  const active = run.filter((s) => s.status === "running");
  const started = run.some((s) => s.attempts > 0);
  const totalCost = plan.steps.every(
    (s) =>
      assignments[s.id]?.cost !== null && assignments[s.id]?.cost !== undefined,
  )
    ? plan.steps.reduce((sum, s) => sum + assignments[s.id]!.cost!, 0)
    : null;
  const incurredCost = attemptedScenarioCost(
    run,
    Object.fromEntries(
      plan.steps.map((s) => [s.id, assignments[s.id]?.cost ?? null]),
    ),
  );
  const phase =
    completed === plan.steps.length
      ? "Complete"
      : failed
        ? "Failure injected"
        : advancing
          ? "Simulating"
          : playing
            ? "Paused out of view"
            : started
              ? "Paused"
              : "Ready to simulate";
  const sourceModels = frontierModels.filter((m) =>
    scoreObservations.some(
      (o) => o.sourceId === sourceId && o.modelId === m.id,
    ),
  );

  useEffect(() => {
    const size = new ResizeObserver(([entry]) =>
      setIsDocked(entry.contentRect.width >= 1050),
    );
    if (host.current) size.observe(host.current);
    const observer = new IntersectionObserver(([entry]) =>
      setSceneVisible(entry.isIntersecting),
    );
    if (flightRef.current) observer.observe(flightRef.current);
    const visibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      size.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (isDocked) setInspectorOpen(false);
  }, [isDocked]);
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
              `${plan.steps.find((s) => s.id === state.id)?.title}: ${state.status}`,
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

  const chooseStep = (id: string) => {
    setFollow(false);
    setSelected(id);
    setCandidateId("");
    setTab("step");
    if (!isDocked) setInspectorOpen(true);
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
          workload,
          scenarioRates: rates,
          run,
          assignments: plan.steps.map((s) => ({
            stepId: s.id,
            modelId: assignments[s.id]?.model.id || null,
            capability: assignments[s.id]?.capability ?? null,
            coverage: assignments[s.id]?.coverage ?? null,
            scenarioCost: assignments[s.id]?.cost ?? null,
          })),
        },
        null,
        2,
      ),
      "application/json",
    );
  const inspect = (
    <MissionInspector
      plan={plan}
      step={step}
      state={stepRun}
      candidates={candidates}
      selectedCandidate={selectedCandidate}
      assigned={assignments[step.id]}
      source={source}
      mode={mode}
      tab={tab}
      onTab={setTab}
      onStep={chooseStep}
      onCandidate={(id) => {
        setCandidateId(id);
        setFollow(false);
        setTab("evidence");
      }}
    />
  );

  return (
    <div
      ref={host}
      className={`agent-monitor ${isDocked ? "has-inspector-dock" : "has-inspector-sheet"}`}
      data-testid="agent-monitor"
      data-running={advancing}
    >
      <section className="mission-command" aria-label="Mission summary">
        <div className="mission-command-main">
          <div>
            <span className="monitor-eyebrow">
              MISSION / {SKILL_LABELS[plan.skill]}
            </span>
            <p title={plan.goal}>{plan.goal}</p>
          </div>
          <button
            className="mission-edit"
            aria-label="Edit mission"
            onClick={() => setSetup("mission")}
          >
            <Edit3 size={15} /> <span>Edit mission</span>
          </button>
        </div>
        <div className="mission-command-meta">
          <button
            className="mission-source"
            onClick={() => setSetup("mission")}
            title={source?.name}
          >
            <span>SOURCE</span>
            <strong>{source?.name || "Unknown source"}</strong>
            <ArrowRight size={14} />
          </button>
          <div
            className="routing-modes has-sliding-indicator"
            role="group"
            aria-label="Mission routing mode"
            ref={modesRef}
          >
            <button
              aria-pressed={mode === "capability"}
              disabled={started}
              onClick={() => setMode("capability")}
            >
              Capability
            </button>
            <button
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
          <button className="scenario-toggle" onClick={() => setSetup("rates")}>
            <SlidersHorizontal size={14} /> Scenario rates
          </button>
        </div>
      </section>
      <section
        ref={flightRef}
        className="mission-flight"
        aria-label="Local mission simulation"
      >
        <div className="mission-run-controls">
          <div className="run-control-buttons">
            <button
              className="mission-primary"
              onClick={playing ? () => setPlaying(false) : start}
              disabled={
                !ready || Boolean(failed) || completed === plan.steps.length
              }
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
              {playing
                ? "Pause simulation"
                : started
                  ? "Resume simulation"
                  : "Run simulation"}
            </button>
            <button
              className="follow-toggle"
              aria-pressed={follow}
              onClick={() => setFollow(!follow)}
            >
              <Crosshair size={15} /> Follow execution
            </button>
            {failed ? (
              <button className="retry-button" onClick={retry}>
                <RotateCcw size={15} /> Retry failed step
              </button>
            ) : (
              <button onClick={injectFailure} disabled={!active.length}>
                <CircleAlert size={15} /> Inject failure
              </button>
            )}
            <button onClick={reset}>
              <RotateCcw size={15} /> Reset
            </button>
          </div>
          <button className="mission-export" onClick={exportPlan}>
            <ArrowDownToLine size={15} /> Export plan
          </button>
        </div>
        {!ready && (
          <p className="mission-route-warning">
            <CircleAlert size={15} />
            {mode === "value"
              ? "Add valid positive scenario costs for candidates with evidence to route every step."
              : "This report lacks comparative evidence for one or more steps. Choose a broader source."}
          </p>
        )}
        <div className="mission-instrument">
          <div className="mission-map-column">
            <header className="flight-header">
              <span className="monitor-eyebrow">DEPENDENCY MAP / 08 STEPS</span>
              <span
                className={`mission-phase ${failed ? "is-failed" : ""}`}
                role="status"
              >
                <i />
                {phase}
              </span>
            </header>
            <MissionGraph
              plan={plan}
              run={run}
              selected={step.id}
              assignments={assignments}
              onSelect={chooseStep}
            />
            {!isDocked && (
              <button
                className="open-step-sheet"
                onClick={() => setInspectorOpen(true)}
              >
                <span>
                  Selected: <strong>{step.title}</strong>
                </span>
                <span>
                  Inspect step <ArrowRight size={14} />
                </span>
              </button>
            )}
          </div>
          {isDocked && (
            <aside
              className="mission-inspector-dock"
              aria-label="Mission inspector"
            >
              {inspect}
            </aside>
          )}
        </div>
        <footer className="flight-footer">
          <div className="mission-progress">
            <strong>
              {completed}/{plan.steps.length}
            </strong>
            <span>complete</span>
            <div aria-hidden="true">
              {run.map((state) => (
                <i key={state.id} className={state.status} />
              ))}
            </div>
          </div>
          <span>
            Plan <strong>{formatScenarioCost(totalCost)}</strong>
          </span>
          <span>
            Simulated attempts{" "}
            <strong>{formatScenarioCost(incurredCost)}</strong>
            <small>incl. retries</small>
          </span>
        </footer>
      </section>
      <div className="mission-status-line">
        <span className="mission-simulation-label">
          LOCAL SIMULATION · NO EXECUTOR
        </span>
        <p role="status">{message}</p>
      </div>
      <p className="mission-lifecycle-note">
        Three simulated ticks per step. Pauses offscreen and in hidden tabs.
        Scores and scenario prices are evidence inputs, not promises of task
        performance.
      </p>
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
      {!isDocked && (
        <MonitorDialog
          open={inspectorOpen}
          title="Step details"
          onClose={() => setInspectorOpen(false)}
          className="mission-detail-sheet"
        >
          {inspect}
        </MonitorDialog>
      )}
    </div>
  );
}
