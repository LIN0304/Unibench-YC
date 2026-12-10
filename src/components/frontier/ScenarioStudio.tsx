import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowDownToLine, Pin, X } from "lucide-react";
import { downloadFile } from "../../lib/catalog";
import {
  cellState,
  cellStateLabel,
  positionOn,
  scaleFor,
} from "../../lib/cohort";
import {
  calculateScenario,
  normalizeScenario,
  plural,
  scenarioFormulas,
  scenarioPresets,
  thresholdStep,
  thresholdWords,
} from "../../lib/frontierLab";
import type { ScenarioAssumptions } from "../../lib/frontierLab";
import type { ScoreDataset, ScoreObservation } from "../../lib/modelScores";
import { useSlidingIndicator } from "../../lib/motion";
import { DimensionHead } from "../evidence/DimensionHead";

interface Props {
  dataset: ScoreDataset;
  sourceId: string;
  benchmarkId: string;
}
type ScenarioResult = ReturnType<typeof calculateScenario>;
interface Baseline {
  sourceId: string;
  benchmarkId: string;
  result: ScenarioResult;
}

const currency = (value: number) =>
  value.toLocaleString("en", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const duration = (seconds: number) =>
  seconds < 3600
    ? `${(seconds / 60).toLocaleString("en", { maximumFractionDigits: 1 })} min`
    : `${(seconds / 3600).toLocaleString("en", { maximumFractionDigits: 1 })} h`;
const controls: {
  key: Exclude<keyof ScenarioAssumptions, "threshold" | "requireConditions">;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}[] = [
  { key: "workItems", label: "Work items", min: 1, max: 10000, step: 1 },
  { key: "fanOut", label: "Candidate fan-out", min: 1, max: 32, step: 1 },
  {
    key: "validationCalls",
    label: "Validation calls / item",
    min: 0,
    max: 16,
    step: 1,
  },
  { key: "retryLimit", label: "Retries / call", min: 0, max: 10, step: 1 },
  {
    key: "secondsPerCall",
    label: "Assumed seconds / call",
    min: 0,
    max: 86400,
    step: 1,
  },
  {
    key: "costPerCall",
    label: "Assumed USD / call",
    min: 0,
    max: 10000,
    step: 0.001,
  },
];

function NumberInput({
  label,
  value,
  minimum,
  maximum,
  step,
  onChange,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step: number | "any";
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <input
      aria-label={label}
      type="number"
      min={minimum}
      max={maximum}
      step={step}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        if (
          event.target.value !== "" &&
          Number.isFinite(event.target.valueAsNumber)
        )
          onChange(event.target.valueAsNumber);
      }}
      onBlur={() => setDraft(String(value))}
    />
  );
}

const finite = (
  row: ScoreObservation,
): row is ScoreObservation & {
  value: number;
} => row.value !== null && Number.isFinite(row.value);

/**
 * Rows for the ruler's cells: a cell within `gap` percent of one already
 * placed in a row steps down to the next row, so no cell covers another.
 */
function dodge(points: { id: string; x: number }[], gap = 2.4) {
  const rows: number[][] = [];
  const level = new Map<string, number>();
  for (const point of [...points].sort((a, b) => a.x - b.x)) {
    let row = rows.findIndex((xs) =>
      xs.every((x) => Math.abs(x - point.x) >= gap),
    );
    if (row < 0) row = rows.push([]) - 1;
    rows[row].push(point.x);
    level.set(point.id, row);
  }
  return { level, rows: Math.max(1, rows.length) };
}

// Memoised: it renders again only when the scanner's report or evaluation
// changes, not when the scanner picks another B.
export const ScenarioStudio = memo(function ScenarioStudio({
  dataset,
  sourceId,
  benchmarkId,
}: Props) {
  const benchmark = dataset.benchmarks.find((item) => item.id === benchmarkId);
  const source = dataset.sources.find((item) => item.id === sourceId);
  const [assumptions, setAssumptions] = useState<ScenarioAssumptions>({
    ...scenarioPresets.Verified,
    threshold: 0,
  });
  const [preset, setPreset] = useState("Verified");
  // One indicator marks the chosen preset; editing any value leaves no
  // preset chosen, and the indicator fades rather than pointing at one.
  const presets = useRef<HTMLDivElement>(null);
  useSlidingIndicator(presets, 'button[aria-pressed="true"]', preset);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const cohortRows = useMemo(
    () =>
      dataset.observations.filter(
        (row) => row.sourceId === sourceId && row.benchmarkId === benchmarkId,
      ),
    [dataset, sourceId, benchmarkId],
  );
  const numericRows = cohortRows.filter(finite);
  const values = numericRows.map((row) => row.value);
  const direction = benchmark?.direction ?? "higher";
  // The default threshold is derived during render, never stored: until the
  // reader moves it, every numeric cell of this report and evaluation
  // qualifies. A threshold the reader set belongs to its own evidence
  // context, so choosing another evaluation starts from that one's default.
  const context = `${sourceId}|${benchmarkId}`;
  const [override, setOverride] = useState<{
    context: string;
    value: number;
  } | null>(null);
  const derived = values.length
    ? direction === "lower"
      ? Math.max(...values)
      : Math.min(...values)
    : 0;
  const threshold = override?.context === context ? override.value : derived;
  const effective = useMemo(
    () => ({ ...assumptions, threshold }),
    [assumptions, threshold],
  );
  const result = useMemo(
    () =>
      calculateScenario(dataset.observations, benchmark, sourceId, effective),
    [dataset, benchmark, sourceId, effective],
  );
  const scale = benchmark ? scaleFor(benchmark.unit, direction, values) : null;
  const qualified = new Set(result.qualified.map((row) => row.id));
  const withoutNumber = cohortRows.filter((row) => !finite(row));
  const summary =
    benchmark && values.length
      ? thresholdWords(
          direction,
          result.assumptions.threshold,
          benchmark.unit,
          result.qualified.length,
          values.length,
        )
      : null;
  const at = (value: number) => (scale ? positionOn(scale, value) * 100 : 0);
  const placed = dodge(
    numericRows.map((row) => ({ id: row.id, x: at(row.value) })),
  );
  const inRange =
    scale !== null &&
    result.assumptions.threshold >= scale.min &&
    result.assumptions.threshold <= scale.max;

  // The status is announced once the reader pauses, not on every step of a
  // slider or keystroke; the visible status follows at once.
  const statusWords = result.blocked
    ? "Blocked. No qualifying evidence."
    : `${plural(result.candidates.length, "candidate configuration")}. ${summary ?? ""}`;
  const [announced, setAnnounced] = useState(statusWords);
  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(statusWords), 400);
    return () => window.clearTimeout(timer);
  }, [statusWords]);

  const change = (key: keyof ScenarioAssumptions, value: number | boolean) => {
    if (key === "threshold") {
      setOverride({
        context,
        value: normalizeScenario({ ...assumptions, threshold: Number(value) })
          .threshold,
      });
      return;
    }
    setPreset("");
    setAssumptions((current) =>
      normalizeScenario({ ...current, [key]: value }),
    );
  };
  const exportScenario = () =>
    downloadFile(
      "unibench-scenario.json",
      JSON.stringify(
        {
          schemaVersion: "unibench-scenario/1",
          exportedAt: new Date().toISOString(),
          notice:
            "Local arithmetic sandbox. All cost and duration values are user assumptions. No real API calls, provider prices, latency measurements, or success-rate predictions. Qualified configurations are candidates, not a recommendation or actual allocation.",
          source,
          benchmark,
          assumptions: result.assumptions,
          formulas: scenarioFormulas,
          result,
          baseline,
        },
        null,
        2,
      ),
    );
  const slotChange =
    baseline && !result.blocked && !baseline.result.blocked
      ? result.maximumCalls - baseline.result.maximumCalls
      : 0;

  return (
    <section
      className="fl-section fl-scenario fl-reveal"
      id="frontier-scenario"
      tabIndex={-1}
      aria-labelledby="frontier-scenario-heading"
    >
      <div className="fl-section-head">
        <span className="fl-chapter-n" aria-hidden="true">
          3
        </span>
        <h2 id="frontier-scenario-heading">Scenario studio</h2>
      </div>
      <div className="fl-section-deck">
        <p>
          Change the assumptions and follow the consequences: filter one
          evaluation, then explore a hypothetical workload. Every formula is
          inspectable.
        </p>
      </div>
      <div className="fl-scenario-context">
        <p className="fl-kicker">Follows the protocol scanner</p>
        {benchmark ? (
          <strong data-verbatim="">{benchmark.name}</strong>
        ) : (
          <strong>Select an evaluation above</strong>
        )}
        <span>{source?.name || "No report selected"}</span>
        <span>
          {benchmark
            ? `${benchmark.direction} is better · ${benchmark.unit}`
            : "No evidence available"}
        </span>
      </div>
      <div className="fl-scenario-layout">
        <div className="fl-scenario-inputs">
          <div
            className="fl-button-row fl-chip-group has-sliding-indicator"
            ref={presets}
            role="group"
            aria-label="Scenario presets"
          >
            {Object.entries(scenarioPresets).map(([name, values]) => (
              <button
                key={name}
                className={`fl-chip ${preset === name ? "is-active" : ""}`}
                aria-pressed={preset === name}
                onClick={() => {
                  setPreset(name);
                  setAssumptions((current) => ({ ...current, ...values }));
                }}
              >
                {name}
              </button>
            ))}
          </div>
          {scale && scale.kind !== "none" && benchmark && (
            <div className="fl-ruler" data-testid="frontier-threshold-ruler">
              <DimensionHead scale={scale} />
              <div
                className="fl-ruler-lane"
                aria-hidden="true"
                style={{ "--levels": placed.rows } as CSSProperties}
              >
                {inRange && (
                  <i
                    className="fl-threshold-rule"
                    style={
                      {
                        "--at": `${at(result.assumptions.threshold)}%`,
                      } as CSSProperties
                    }
                  />
                )}
                {numericRows.map((row) => (
                  <i
                    key={row.id}
                    className="fl-ruler-cell"
                    data-qualifies={qualified.has(row.id)}
                    style={
                      {
                        "--at": `${at(row.value)}%`,
                        "--level": placed.level.get(row.id) ?? 0,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
              <input
                className="fl-ruler-input"
                type="range"
                aria-label="Threshold on this report's scale"
                aria-valuetext={summary ?? undefined}
                min={scale.min}
                max={scale.max}
                step={thresholdStep(values)}
                value={Math.min(
                  scale.max,
                  Math.max(scale.min, result.assumptions.threshold),
                )}
                onChange={(event) =>
                  change("threshold", event.target.valueAsNumber)
                }
              />
              <p className="fl-ruler-words">
                <span>{summary}</span>
                {!inRange && (
                  <span> · the threshold lies outside this report’s range</span>
                )}
              </p>
              {withoutNumber.length > 0 && (
                <p className="fl-ruler-missing">
                  Not placed, no number:{" "}
                  {withoutNumber
                    .map(
                      (row) =>
                        `${dataset.models.find((m) => m.id === row.modelId)?.name || row.modelId} (${cellStateLabel(cellState(row), row.displayValue).toLowerCase()})`,
                    )
                    .join("; ")}
                </p>
              )}
            </div>
          )}
          <label className="fl-threshold">
            Evidence threshold{" "}
            <span>
              {direction === "lower" ? "at most" : "at least"} ·{" "}
              {benchmark?.unit || "native units"}
            </span>
            <NumberInput
              label="Scenario evidence threshold"
              minimum={-1e9}
              maximum={1e9}
              step="any"
              value={result.assumptions.threshold}
              onChange={(value) => change("threshold", value)}
            />
          </label>
          <label className="fl-checkbox">
            <input
              type="checkbox"
              checked={assumptions.requireConditions}
              onChange={(event) =>
                change("requireConditions", event.target.checked)
              }
            />
            <span>
              Require recorded conditions
              <small>
                Presence of source text; not proof of complete protocol detail.
              </small>
            </span>
          </label>
          <div className="fl-number-grid">
            {controls.map((control) => (
              <label key={control.key}>
                {control.label}
                <NumberInput
                  label={control.label}
                  minimum={control.min}
                  maximum={control.max}
                  step={control.step}
                  value={assumptions[control.key]}
                  onChange={(value) => change(control.key, value)}
                />
              </label>
            ))}
          </div>
        </div>
        <div
          className="fl-scenario-output"
          data-testid="frontier-scenario-result"
          data-blocked={result.blocked}
        >
          <p className="sr-only" role="status">
            {announced}
          </p>
          <div className="fl-output-status">
            <p className="fl-kicker">
              {result.blocked ? "Blocked" : "Hypothetical workload"}
            </p>
            <strong>
              {result.blocked
                ? "No qualifying evidence."
                : plural(result.candidates.length, "candidate configuration")}
            </strong>
            <p>
              {result.blocked
                ? "Adjust the threshold or select another source / evaluation. No candidates or call slots have been invented."
                : `Fan-out uses ${result.activeFanOut} of ${plural(assumptions.fanOut, "requested slot")}, capped by the evidence pool. Candidate ranking and validation-model assignment are unspecified.`}
            </p>
          </div>
          <div
            className="fl-packet-path"
            role="img"
            aria-label={
              result.blocked
                ? "Workload blocked because no candidates qualify"
                : `${plural(assumptions.workItems, "work item")}, ${plural(result.activeFanOut, "branch", "branches")}, ${plural(assumptions.validationCalls, "validation")} per item, up to ${plural(assumptions.retryLimit, "retry", "retries")} per call`
            }
          >
            <span>
              <b>{assumptions.workItems.toLocaleString("en")}</b>items
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <b>{result.activeFanOut}</b>fan-out
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <b>{assumptions.validationCalls}</b>checks
            </span>
            <i aria-hidden="true">↻</i>
            <span>
              <b>{assumptions.retryLimit}</b>retries
            </span>
          </div>
          <dl className="fl-scenario-totals">
            <div>
              <dt>Base → maximum call slots</dt>
              <dd>
                {result.blocked
                  ? "Blocked"
                  : `${result.baseCalls.toLocaleString("en")} → ${result.maximumCalls.toLocaleString("en")}`}
              </dd>
            </div>
            <div>
              <dt>Assumed serial time</dt>
              <dd>
                {result.blocked
                  ? "Not allocated"
                  : `${duration(result.serialSeconds[0])} – ${duration(result.serialSeconds[1])}`}
              </dd>
            </div>
            <div>
              <dt>Hypothetical cost / USD</dt>
              <dd>
                {result.blocked
                  ? "Not allocated"
                  : `${currency(result.hypotheticalCost[0])} – ${currency(result.hypotheticalCost[1])}`}
              </dd>
            </div>
          </dl>
          <p className="fl-fine">
            No API calls are made. Cost and time are your assumptions. These
            calculations do not predict model success.
          </p>
          <div className="fl-button-row">
            <button
              className="fl-button"
              onClick={() => setBaseline({ sourceId, benchmarkId, result })}
            >
              <Pin size={15} aria-hidden="true" />
              Pin baseline
            </button>
            <button className="fl-button" onClick={exportScenario}>
              <ArrowDownToLine size={15} aria-hidden="true" />
              Export scenario
            </button>
          </div>
          {baseline && (
            <div className="fl-baseline" aria-live="polite">
              <div>
                <p className="fl-kicker">Pinned baseline</p>
                <button
                  className="fl-button"
                  aria-label="Remove scenario baseline"
                  onClick={() => setBaseline(null)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              <p>
                {baseline.result.blocked
                  ? "Baseline was blocked."
                  : `${baseline.result.baseCalls}–${baseline.result.maximumCalls} call slots · ${currency(baseline.result.hypotheticalCost[0])}–${currency(baseline.result.hypotheticalCost[1])}`}
              </p>
              <p>
                {baseline.sourceId !== sourceId ||
                baseline.benchmarkId !== benchmarkId
                  ? "Different evidence context; workload totals are not like-for-like."
                  : result.blocked || baseline.result.blocked
                    ? "No workload delta while either scenario is blocked."
                    : `Maximum call-slot change: ${slotChange > 0 ? "+" : slotChange < 0 ? "\u2212" : ""}${Math.abs(slotChange).toLocaleString("en")}.`}
              </p>
            </div>
          )}
        </div>
      </div>
      <details className="fl-formulas">
        <summary>
          Inspect formulas and qualifying evidence (
          {plural(result.qualified.length, "retained observation")})
        </summary>
        <dl>
          {Object.entries(scenarioFormulas).map(([name, formula]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{formula}</dd>
            </div>
          ))}
        </dl>
        <div className="fl-candidate-list">
          {result.qualified.map((row) => (
            <div key={row.id}>
              <span>
                {dataset.models.find((model) => model.id === row.modelId)
                  ?.name || row.modelId}
              </span>
              <b>{row.displayValue}</b>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
});
