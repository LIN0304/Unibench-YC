import { useRef } from "react";
import { Sparkles } from "lucide-react";
import type { FrontierModel, ScoreSource } from "../../lib/modelScores";
import type {
  RoutingMode,
  ScenarioRate,
  SkillKind,
  Workload,
} from "../../lib/taskPlan";
import { SKILL_LABELS } from "../../lib/taskPlan";
import { useSlidingIndicator } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { MonitorDialog } from "./MonitorDialog";

export function MissionSetup({
  panel,
  onClose,
  goal,
  onGoal,
  skill,
  onSkill,
  onGenerate,
  sourceId,
  onSource,
  sources,
  mode,
  onMode,
  rates,
  onRates,
  workload,
  onWorkload,
  models,
  locked,
  playing,
}: {
  panel: "mission" | "rates" | null;
  onClose: () => void;
  goal: string;
  onGoal: (goal: string) => void;
  skill: SkillKind;
  onSkill: (skill: SkillKind) => void;
  onGenerate: () => void;
  sourceId: string;
  onSource: (source: string) => void;
  sources: ScoreSource[];
  mode: RoutingMode;
  onMode: (mode: RoutingMode) => void;
  rates: Record<string, ScenarioRate>;
  onRates: (rates: Record<string, ScenarioRate>) => void;
  workload: Workload;
  onWorkload: (workload: Workload) => void;
  models: FrontierModel[];
  locked: boolean;
  playing: boolean;
}) {
  const value = (raw: string) => (raw.trim() === "" ? null : Number(raw));
  const lens = useRef<HTMLDivElement>(null);
  // The routing lens uses the same sliding pill as the command bar.
  useSlidingIndicator(lens, '[aria-pressed="true"]', `${panel}:${mode}`);
  return (
    <MonitorDialog
      open={panel !== null}
      title={panel === "rates" ? "Scenario rates" : "Mission setup"}
      onClose={onClose}
      className="mission-setup-dialog"
    >
      <div className="mission-setup-body">
        {panel === "mission" ? (
          <section
            className="mission-composer"
            aria-label="Mission configuration"
          >
            <label htmlFor="mission-goal">Mission goal</label>
            <textarea
              id="mission-goal"
              rows={4}
              value={goal}
              maxLength={2000}
              disabled={playing}
              onChange={(event) => onGoal(event.target.value)}
            />
            <label>
              Skill template
              <select
                aria-label="Mission skill template"
                value={skill}
                disabled={playing}
                onChange={(event) => onSkill(event.target.value as SkillKind)}
              >
                {Object.entries(SKILL_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Source comparison report
              <select
                aria-label="Mission source report"
                value={sourceId}
                disabled={locked}
                onChange={(event) => onSource(event.target.value)}
              >
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="setup-routing-mode">
              <legend>Routing lens</legend>
              {/* The pill measures against this row: a fieldset's legend
                  would offset it. */}
              <div
                className="setup-routing-options has-sliding-indicator"
                ref={lens}
              >
                {(["capability", "value"] as const).map((item) => (
                  <button
                    key={item}
                    aria-pressed={mode === item}
                    disabled={locked}
                    onClick={() => onMode(item)}
                  >
                    {item === "capability" ? "Capability" : "Value"}
                  </button>
                ))}
              </div>
            </fieldset>
            <p className="monitor-fine">
              atlas-skills/1.0 expands this goal into an explicit local
              template. Generation starts a fresh simulation plan.
            </p>
            <button
              className="mission-primary"
              onClick={onGenerate}
              disabled={playing || !goal.trim()}
            >
              <Sparkles size={16} /> Generate plan
            </button>
          </section>
        ) : (
          <section aria-label="Scenario pricing inputs">
            <p className="setup-intro">
              Your USD rates per million tokens. Blank rates stay unpriced.
              These are assumptions, not fetched provider prices.
            </p>
            <div className="workload-inputs">
              <label>
                Input tokens / step
                <input
                  aria-label="Scenario input tokens"
                  type="number"
                  min="0"
                  step="100"
                  value={workload.inputTokens}
                  disabled={locked}
                  onChange={(event) =>
                    onWorkload({
                      ...workload,
                      inputTokens: Number(event.target.value),
                    })
                  }
                />
              </label>
              <label>
                Output tokens / step
                <input
                  aria-label="Scenario output tokens"
                  type="number"
                  min="0"
                  step="100"
                  value={workload.outputTokens}
                  disabled={locked}
                  onChange={(event) =>
                    onWorkload({
                      ...workload,
                      outputTokens: Number(event.target.value),
                    })
                  }
                />
              </label>
            </div>
            <div className="scenario-rate-list">
              {models.map((model) => (
                <div className="scenario-rate" key={model.id}>
                  <span>
                    <CompanyMark provider={model.provider} size={22} />
                    {model.name}
                  </span>
                  <label>
                    Input $ / 1M
                    <input
                      aria-label={`${model.name} input rate`}
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="—"
                      value={rates[model.id]?.input ?? ""}
                      disabled={locked}
                      onChange={(event) =>
                        onRates({
                          ...rates,
                          [model.id]: {
                            input: value(event.target.value),
                            output: rates[model.id]?.output ?? null,
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    Output $ / 1M
                    <input
                      aria-label={`${model.name} output rate`}
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="—"
                      value={rates[model.id]?.output ?? ""}
                      disabled={locked}
                      onChange={(event) =>
                        onRates({
                          ...rates,
                          [model.id]: {
                            input: rates[model.id]?.input ?? null,
                            output: value(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                </div>
              ))}
            </div>
            <p className="monitor-fine">
              Each step uses this workload. Every started retry adds another
              scenario attempt; no provider charge is incurred.
            </p>
            <button className="mission-primary" onClick={onClose}>
              Apply scenario
            </button>
          </section>
        )}
        {locked && (
          <p className="setup-locked">
            Routing inputs are locked while the plan has attempts. Reset the
            simulation to edit them.
          </p>
        )}
      </div>
    </MonitorDialog>
  );
}
