import { useId, useRef } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  FileText,
  GitBranch,
  ListChecks,
} from "lucide-react";
import type {
  Candidate,
  PlanStep,
  RoutingMode,
  StepRun,
  TaskPlan,
} from "../../lib/taskPlan";
import type { ScoreSource } from "../../lib/modelScores";
import { scoreBenchmarkById } from "../../lib/modelScores";
import { useSlidingIndicator } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";

export type InspectorTab = "step" | "routing" | "evidence";
export const formatScenarioCost = (value: number | null) =>
  value === null ? "Unpriced" : `$${value.toFixed(value < 0.01 ? 5 : 3)}`;
const indexLabel = (value: number | null) =>
  value === null ? "—" : value.toFixed(1);

export function MissionInspector({
  plan,
  step,
  state,
  candidates,
  selectedCandidate,
  assigned,
  source,
  mode,
  tab,
  onTab,
  onStep,
  onCandidate,
}: {
  plan: TaskPlan;
  step: PlanStep;
  state: StepRun;
  candidates: Candidate[];
  selectedCandidate?: Candidate;
  assigned?: Candidate;
  source?: ScoreSource;
  mode: RoutingMode;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  onStep: (id: string) => void;
  onCandidate: (id: string) => void;
}) {
  const scope = useId();
  const tabList = useRef<HTMLDivElement>(null);
  // One underline slides between the inspector views.
  useSlidingIndicator(tabList, '[aria-selected="true"]', tab);
  // The same lineage the graph highlights, in words: what this step waits
  // on (Depends on) and what waits on it (Unblocks).
  const dependents = plan.steps.filter((s) => s.dependsOn.includes(step.id));
  const tabs: { id: InspectorTab; label: string; icon: typeof ListChecks }[] = [
    { id: "step", label: "Step", icon: ListChecks },
    { id: "routing", label: "Routing", icon: GitBranch },
    { id: "evidence", label: "Evidence", icon: FileText },
  ];
  return (
    <div className="mission-inspector">
      <header className="mission-inspector-heading">
        <span className="monitor-eyebrow">
          STEP {String(plan.steps.indexOf(step) + 1).padStart(2, "0")} /{" "}
          {plan.steps.length}
        </span>
        <span className={`step-status ${state.status}`}>{state.status}</span>
        <h3>{step.title}</h3>
      </header>
      <div
        className="inspector-tabs has-sliding-indicator"
        data-indicator-style="underline"
        role="tablist"
        aria-label="Mission inspector views"
        ref={tabList}
      >
        {tabs.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id}
            id={`${scope}-${id}-tab`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`${scope}-${id}-panel`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onTab(id)}
            onKeyDown={(event) => {
              const target =
                event.key === "ArrowRight"
                  ? (index + 1) % tabs.length
                  : event.key === "ArrowLeft"
                    ? (index + tabs.length - 1) % tabs.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tabs.length - 1
                        : null;
              if (target !== null) {
                event.preventDefault();
                onTab(tabs[target].id);
                document
                  .getElementById(`${scope}-${tabs[target].id}-tab`)
                  ?.focus();
              }
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
      <section
        id={`${scope}-step-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-step-tab`}
        aria-label="Selected mission step"
        className="inspector-panel mission-step-inspector"
        hidden={tab !== "step"}
        tabIndex={0}
      >
        <p className="step-task">{step.task}</p>
        <dl className="step-contract">
          <div>
            <dt>Deliverable</dt>
            <dd>{step.output}</dd>
          </div>
          <div>
            <dt>Acceptance</dt>
            <dd>{step.acceptance}</dd>
          </div>
          <div>
            <dt>Depends on</dt>
            <dd>
              {step.dependsOn.length
                ? step.dependsOn.map((id) => (
                    <button
                      className="dependency-link"
                      key={id}
                      onClick={() => onStep(id)}
                    >
                      {plan.steps.find((s) => s.id === id)?.title}
                      <ArrowUpRight size={12} />
                    </button>
                  ))
                : "Entry point · no dependencies"}
            </dd>
          </div>
          <div>
            <dt>Unblocks</dt>
            <dd>
              {dependents.length
                ? dependents.map((dependent) => (
                    <button
                      className="dependency-link"
                      key={dependent.id}
                      onClick={() => onStep(dependent.id)}
                    >
                      {dependent.title}
                      <ArrowDownRight size={12} />
                    </button>
                  ))
                : "Final step · nothing depends on it"}
            </dd>
          </div>
          <div>
            <dt>Simulated attempts</dt>
            <dd>
              {state.attempts}
              <span>
                {state.status === "running"
                  ? ` · Tick ${state.ticks} of 3`
                  : ""}
              </span>
            </dd>
          </div>
        </dl>
        <div className="step-route-card">
          <span className="monitor-eyebrow">ASSIGNED FROM EVIDENCE</span>
          {assigned ? (
            <>
              <div>
                <CompanyMark provider={assigned.model.provider} size={24} />
                <strong>{assigned.model.name}</strong>
              </div>
              <p>
                {assigned.measured}/{assigned.total} comparative evaluations ·
                index {indexLabel(assigned.conservativeScore)}
              </p>
            </>
          ) : (
            <p>
              No eligible candidate in the current source and cost scenario.
            </p>
          )}
          <button onClick={() => onTab("routing")}>
            Why this model? <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="step-domain-tags" aria-label="Routing domains">
          {step.domains.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
      </section>
      <section
        id={`${scope}-routing-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-routing-tab`}
        aria-label="Model routing candidates"
        className="inspector-panel mission-candidates"
        hidden={tab !== "routing"}
        tabIndex={0}
      >
        <div className="inspector-section-meta">
          <strong>
            {candidates.filter((c) => c.eligible).length} eligible
          </strong>
          <span>{candidates.length} candidates</span>
        </div>
        <details className="routing-method">
          <summary>How routing is scored</summary>
          <p>
            Rank each evaluation within this source report, respecting score
            direction. Average its ranks and multiply by coverage; missing
            results earn no evidence credit.{" "}
            {mode === "value"
              ? "Value divides this routing index by your scenario cost."
              : "Capability orders candidates by this routing index."}{" "}
            This is a heuristic, not measured task success.
          </p>
          <p>
            Ranks range 0–100. Ties share ranks. Singleton comparisons and
            ambiguous duplicate cells are excluded. Native units are never
            averaged.
          </p>
        </details>
        <div className="candidate-list">
          {candidates.map((candidate, index) => (
            <button
              className={`candidate-row ${selectedCandidate?.model.id === candidate.model.id ? "selected" : ""}`}
              key={candidate.model.id}
              onClick={() => onCandidate(candidate.model.id)}
              aria-label={`Inspect evidence for ${candidate.model.name}`}
            >
              <span className="candidate-row-main">
                <span className="candidate-rank">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <CompanyMark provider={candidate.model.provider} size={20} />
                <span className="candidate-name">{candidate.model.name}</span>
                <ArrowUpRight size={14} />
              </span>
              <span className="candidate-row-values">
                <span>
                  Rank <strong>{indexLabel(candidate.capability)}</strong>
                </span>
                <span>
                  Coverage{" "}
                  <strong>
                    {candidate.measured}/{candidate.total}
                  </strong>
                </span>
                <span>
                  {mode === "value" ? "Index / $" : "Index"}{" "}
                  <strong>
                    {indexLabel(
                      mode === "value"
                        ? candidate.value
                        : candidate.conservativeScore,
                    )}
                  </strong>
                </span>
              </span>
              <span className="candidate-row-footer">
                <span>
                  {!candidate.eligible
                    ? candidate.capability === null
                      ? "NO COMPARATIVE EVIDENCE"
                      : "UNPRICED SCENARIO"
                    : assigned?.model.id === candidate.model.id
                      ? "SELECTED ROUTE"
                      : candidate.model.provider}
                </span>
                <span>{formatScenarioCost(candidate.cost)} / step</span>
              </span>
            </button>
          ))}
        </div>
        <p className="monitor-fine">
          Select a candidate to inspect every original source cell.
        </p>
      </section>
      <section
        id={`${scope}-evidence-panel`}
        role="tabpanel"
        aria-labelledby={`${scope}-evidence-tab`}
        aria-label="Routing source observations"
        className="inspector-panel mission-evidence"
        hidden={tab !== "evidence"}
        tabIndex={0}
      >
        {selectedCandidate && (
          <>
            <div className="evidence-model">
              <CompanyMark
                provider={selectedCandidate.model.provider}
                size={24}
              />
              <strong>{selectedCandidate.model.name}</strong>
            </div>
            <div className="inspector-section-meta">
              <span>{selectedCandidate.evidence.length} source cells</span>
              {source && (
                <a href={source.url} target="_blank" rel="noreferrer">
                  Source report <ArrowUpRight size={12} />
                </a>
              )}
            </div>
            <p className="monitor-fine">
              Original units and publisher conditions. Configuration differences
              can limit comparisons within one report.
            </p>
            <div className="evidence-cell-list">
              {selectedCandidate.evidence.length ? (
                selectedCandidate.evidence.map((observation) => {
                  const benchmark = scoreBenchmarkById.get(
                    observation.benchmarkId,
                  );
                  return (
                    <article key={observation.id} className="evidence-cell">
                      <h4>{benchmark?.name || observation.benchmarkId}</h4>
                      <div className="evidence-cell-value">
                        <strong>{observation.displayValue}</strong>
                        <span>
                          {observation.value === null
                            ? "No numeric value"
                            : benchmark?.unit}
                        </span>
                      </div>
                      <p>
                        {benchmark?.direction === "lower"
                          ? "↓ Lower is better"
                          : "↑ Higher is better"}{" "}
                        · {observation.date || "Publication unknown"}
                      </p>
                      <details>
                        <summary>Inspect source conditions</summary>
                        <p>{observation.conditions}</p>
                        <dl>
                          <div>
                            <dt>Source model label</dt>
                            <dd>
                              {observation.reportedModelLabel ||
                                selectedCandidate.model.name}
                            </dd>
                          </div>
                          <div>
                            <dt>Observation ID</dt>
                            <dd>{observation.id}</dd>
                          </div>
                        </dl>
                      </details>
                    </article>
                  );
                })
              ) : (
                <p className="monitor-fine">
                  No source observations in this step’s routing domains.
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
