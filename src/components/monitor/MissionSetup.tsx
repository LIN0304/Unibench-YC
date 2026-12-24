import { useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import type { FrontierModel, ScoreSource } from "../../lib/modelScores";
import type {
  RoutingMode,
  ScenarioRate,
  SkillKind,
  Workload,
} from "../../lib/taskPlan";
import { SKILL_LABELS } from "../../lib/taskPlan";
import { formatDay } from "../../lib/modelCardLayout";
import { useSlidingIndicator } from "../../lib/motion";
import { CompanyMark } from "../CompanyMark";
import { MonitorDialog } from "./MonitorDialog";

type Draft = { rates: Record<string, ScenarioRate>; workload: Workload };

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
  // A blank field is missing, never zero.
  const value = (raw: string) => (raw.trim() === "" ? null : Number(raw));
  const lens = useRef<HTMLDivElement>(null);
  const noteId = useId();
  // The routing lens uses the same sliding pill as the command bar.
  useSlidingIndicator(lens, '[aria-pressed="true"]', `${panel}:${mode}`);
  // Rates and workload are a draft until "Apply scenario"; Escape or the
  // close button discard it. The draft starts from what is applied each
  // time the panel opens.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftFor, setDraftFor] = useState<string | null>(null);
  if (panel !== draftFor) {
    setDraftFor(panel);
    setDraft(panel === "rates" ? { rates, workload } : null);
  }
  const edit = draft ?? { rates, workload };
  const setRate = (id: string, part: "input" | "output", raw: string) =>
    setDraft({
      ...edit,
      rates: {
        ...edit.rates,
        [id]: {
          input: edit.rates[id]?.input ?? null,
          output: edit.rates[id]?.output ?? null,
          [part]: value(raw),
        },
      },
    });
  const setTokens = (part: keyof Workload, raw: string) =>
    setDraft({ ...edit, workload: { ...edit.workload, [part]: value(raw) } });
  const apply = () => {
    if (!locked && draft) {
      onRates(draft.rates);
      onWorkload(draft.workload);
    }
    onClose();
  };
  const tokenField = (part: keyof Workload, label: string) => {
    const id = `${noteId}-${part}`;
    const missing = edit.workload[part] === null;
    return (
      <div className="workload-field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type="number"
          min="0"
          step="100"
          placeholder="Enter tokens"
          value={edit.workload[part] ?? ""}
          disabled={locked}
          aria-describedby={missing ? `${id}-missing` : undefined}
          aria-invalid={missing || undefined}
          onChange={(event) => setTokens(part, event.target.value)}
        />
        {missing && (
          <span className="workload-missing" id={`${id}-missing`}>
            Enter tokens: every cost stays unpriced until this is filled.
          </span>
        )}
      </div>
    );
  };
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
                    {source.name} ·{" "}
                    {source.publishedAt
                      ? formatDay(source.publishedAt)
                      : "Undated"}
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
                    type="button"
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
              template, and routing/1 routes each step by the first evaluation
              it declares that the chosen report holds. Generation starts a
              fresh simulation plan.
            </p>
            <button
              type="button"
              className="mission-primary"
              onClick={onGenerate}
              disabled={playing || !goal.trim()}
            >
              <Sparkles size={16} aria-hidden="true" /> Generate plan
            </button>
          </section>
        ) : (
          <section aria-label="Scenario pricing inputs">
            <p className="setup-intro">
              Your USD rates per million tokens. Blank rates stay unpriced.
              These are assumptions, not fetched provider prices. Nothing
              changes until you apply them.
            </p>
            <div className="workload-inputs">
              {tokenField("inputTokens", "Input tokens / step")}
              {tokenField("outputTokens", "Output tokens / step")}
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
                      aria-label={`Input $ / 1M · ${model.name} input rate`}
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="—"
                      value={edit.rates[model.id]?.input ?? ""}
                      disabled={locked}
                      onChange={(event) =>
                        setRate(model.id, "input", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    Output $ / 1M
                    <input
                      aria-label={`Output $ / 1M · ${model.name} output rate`}
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="—"
                      value={edit.rates[model.id]?.output ?? ""}
                      disabled={locked}
                      onChange={(event) =>
                        setRate(model.id, "output", event.target.value)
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
            <button type="button" className="mission-primary" onClick={apply}>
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
