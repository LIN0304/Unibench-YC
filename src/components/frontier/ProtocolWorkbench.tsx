import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Pin, ScanLine, X } from "lucide-react";
import { downloadFile, safeUrl } from "../../lib/catalog";
import { compareRecordedFields, rawScoreDelta } from "../../lib/frontierLab";
import type { ScoreDataset, ScoreObservation } from "../../lib/modelScores";
import { useSlidingIndicator } from "../../lib/motion";

interface Props {
  dataset: ScoreDataset;
  requestedModel: { id: string; revision: number } | null;
  requestedSource: { id: string; revision: number } | null;
  onSelection: (sourceId: string, benchmarkId: string) => void;
}

type Delta = NonNullable<ReturnType<typeof rawScoreDelta>>;

const deltaText = (delta: Delta) =>
  `${delta.value > 0 ? "+" : ""}${delta.value.toLocaleString("en", { maximumFractionDigits: 6 })} ${delta.unit}`;

/**
 * Why two cells share no delta, in the reader's terms. rawScoreDelta decides
 * whether there is one; this only names the first condition it failed.
 */
function notComparableReason(
  a: ScoreObservation | null,
  b: ScoreObservation | null,
) {
  if (!a || !b) return "needs two observations — no delta is computed.";
  if (a.sourceId !== b.sourceId || a.benchmarkId !== b.benchmarkId)
    return "different report or evaluation — no delta is computed.";
  if (a.value === null || b.value === null) {
    const which =
      a.value === null && b.value === null
        ? "A and B have"
        : a.value === null
          ? "A has"
          : "B has";
    return `${which} no number, and missing is not zero — no delta is computed.`;
  }
  // A missing unit or a value that is not finite: nothing to subtract.
  return "these cells cannot be subtracted — no delta is computed.";
}

/**
 * The seam between the A and B plates (break B6). One hairline axis crosses
 * it, with the delta set on the seam, only when rawScoreDelta found the same
 * report, the same evaluation and two numbers. Otherwise the line stops at
 * each plate and the seam carries "≈": the plates are not measured against
 * each other. Decorative: the delta and its reason are read from .fl-delta.
 */
function PlateJoint({
  delta,
  pairKey,
}: {
  delta: Delta | null;
  pairKey: string;
}) {
  return (
    <div
      className="fl-joint"
      data-join={delta ? "continuous" : "break"}
      aria-hidden="true"
      // A new pair draws its axis again; the same pair keeps it still.
      key={`${delta ? "continuous" : "break"}:${pairKey}`}
    >
      <i className="fl-joint-cap">A</i>
      <i className="fl-joint-line" data-end="a" />
      <span className="fl-joint-mark">{delta ? deltaText(delta) : "≈"}</span>
      <i className="fl-joint-line" data-end="b" />
      <i className="fl-joint-cap">B</i>
    </div>
  );
}

function ObservationCard({
  label,
  row,
  dataset,
}: {
  label: string;
  row: ScoreObservation | null;
  dataset: ScoreDataset;
}) {
  const model = dataset.models.find((m) => m.id === row?.modelId);
  const source = dataset.sources.find((s) => s.id === row?.sourceId);
  const metric = dataset.benchmarks.find((m) => m.id === row?.benchmarkId);
  return (
    <article
      className="fl-observation"
      data-plate={label.toLowerCase()}
      data-testid={`frontier-observation-${label.toLowerCase()}`}
    >
      <span className="fl-kicker">
        <b>{label}</b> ORIGINAL OBSERVATION
      </span>
      {/* A different observation crossfades in, keyed by its id; the value
          is the source's exact display string, never an interpolated one.
          The conditions disclosure below keeps its open state. */}
      <h4 className="fl-swap" key={`model-${row?.id}`}>
        {model?.name || "No matching observation"}
      </h4>
      <div className="fl-original-score fl-swap" key={`value-${row?.id}`}>
        {row?.displayValue || "—"}
      </div>
      <p className="fl-metric-name fl-swap" key={`metric-${row?.id}`}>
        {metric?.name || "Choose an evaluation"}
      </p>
      <p className="fl-fine">
        {row?.value === null
          ? "Original nonnumeric cell · missing is not zero"
          : metric
            ? `${metric.unit} · ${metric.direction} is better`
            : "No numeric evidence"}
      </p>
      {row && (
        <details>
          <summary>Recorded conditions</summary>
          <p>
            {row.conditions ||
              "Conditions not recorded in the retained source."}
          </p>
          <code>{row.id}</code>
        </details>
      )}
      {source && safeUrl(source.url) && (
        <a href={source.url} target="_blank" rel="noreferrer">
          {source.name}
          <ArrowUpRight size={14} />
        </a>
      )}
    </article>
  );
}

export function ProtocolWorkbench({
  dataset,
  requestedModel,
  requestedSource,
  onSelection,
}: Props) {
  const initialSource =
    [...dataset.sources].sort((a, b) =>
      (b.publishedAt || "").localeCompare(a.publishedAt || ""),
    )[0]?.id || "";
  const [sourceId, setSourceId] = useState(initialSource);
  const [benchmarkId, setBenchmarkId] = useState("");
  const [modelId, setModelId] = useState("");
  const [pinnedA, setPinnedA] = useState<ScoreObservation | null>(null);
  const [scanRevision, setScanRevision] = useState(0);
  const harnessChips = useRef<HTMLDivElement>(null);
  const sourceRows = useMemo(
    () => dataset.observations.filter((row) => row.sourceId === sourceId),
    [dataset, sourceId],
  );
  const metricOptions = dataset.benchmarks.filter((metric) =>
    sourceRows.some((row) => row.benchmarkId === metric.id),
  );
  const activeMetric =
    metricOptions.find((metric) => metric.id === benchmarkId) ||
    metricOptions[0];
  const cohort = sourceRows.filter(
    (row) => row.benchmarkId === activeMetric?.id,
  );
  const currentB =
    cohort.find((row) => row.modelId === modelId) || cohort[0] || null;
  const currentA =
    pinnedA || cohort.find((row) => row.id !== currentB?.id) || null;
  const fields = compareRecordedFields(currentA, currentB, dataset);
  const delta = rawScoreDelta(currentA, currentB, dataset.benchmarks);
  const statusCounts = { SAME: 0, DIFF: 0, UNKNOWN: 0 };
  fields.forEach((field) => statusCounts[field.status]++);
  const harnessMetrics = metricOptions.filter((metric) =>
    sourceRows.some(
      (row) =>
        row.benchmarkId === metric.id && row.modelId.includes("-harness-"),
    ),
  );
  useSlidingIndicator(
    harnessChips,
    'button[aria-pressed="true"]',
    `${sourceId}:${harnessMetrics.length}:${activeMetric?.id}`,
  );

  useEffect(() => {
    if (!requestedModel) return;
    const rows = dataset.observations
      .filter((row) => row.modelId === requestedModel.id)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    if (rows[0]) {
      setSourceId(rows[0].sourceId);
      setBenchmarkId(rows[0].benchmarkId);
      setModelId(requestedModel.id);
    } else {
      setSourceId("");
      setBenchmarkId("");
      setModelId(requestedModel.id);
    }
  }, [requestedModel, dataset]);
  useEffect(() => {
    if (
      requestedSource &&
      dataset.sources.some((source) => source.id === requestedSource.id)
    ) {
      setSourceId(requestedSource.id);
      setBenchmarkId("");
      setModelId("");
    }
  }, [requestedSource, dataset]);
  useEffect(() => {
    onSelection(sourceId, activeMetric?.id || "");
  }, [sourceId, activeMetric, onSelection]);

  const exportScan = () =>
    downloadFile(
      "unibench-protocol-scan.json",
      JSON.stringify(
        {
          schemaVersion: "unibench-protocol-scan/1",
          exportedAt: new Date().toISOString(),
          notice:
            "SAME means an exact match of recorded identities or text. It does not certify experimental equivalence. Raw delta requires the same report and evaluation; differing configurations and conditions remain visible.",
          a: currentA,
          b: currentB,
          fields,
          rawDeltaBMinusA: delta,
          sources: dataset.sources.filter(
            (s) => s.id === currentA?.sourceId || s.id === currentB?.sourceId,
          ),
          benchmarks: dataset.benchmarks.filter(
            (m) =>
              m.id === currentA?.benchmarkId || m.id === currentB?.benchmarkId,
          ),
        },
        null,
        2,
      ),
    );

  return (
    <section
      className="fl-section fl-protocol fl-reveal"
      id="frontier-protocol"
      tabIndex={-1}
      aria-labelledby="frontier-protocol-heading"
    >
      <div className="fl-section-heading">
        <div>
          <span className="fl-kicker">02 / PROTOCOL SCANNER</span>
          <h3 id="frontier-protocol-heading">The score needs context.</h3>
          <p>
            Pin an observation. Change the evidence. See exactly what matches.
          </p>
        </div>
        <span className="fl-section-glyph" aria-hidden="true">
          [ A : B ]
        </span>
      </div>
      <div className="fl-workbench-controls">
        <label>
          Source report
          <select
            aria-label="Protocol source report"
            value={sourceId}
            onChange={(event) => {
              setSourceId(event.target.value);
              setBenchmarkId("");
              setModelId("");
            }}
          >
            {!sourceId && (
              <option value="">
                Selected release has no imported score report
              </option>
            )}
            {dataset.sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Evaluation
          <select
            aria-label="Protocol evaluation"
            disabled={!metricOptions.length}
            value={activeMetric?.id || ""}
            onChange={(event) => setBenchmarkId(event.target.value)}
          >
            {metricOptions.map((metric) => (
              <option key={metric.id} value={metric.id}>
                {metric.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Observation B
          <select
            aria-label="Protocol observation B"
            disabled={!cohort.length}
            value={currentB?.modelId || ""}
            onChange={(event) => setModelId(event.target.value)}
          >
            {cohort.map((row) => (
              <option key={row.id} value={row.modelId}>
                {dataset.models.find((m) => m.id === row.modelId)?.name ||
                  row.modelId}{" "}
                · {row.displayValue}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!sourceRows.length && (
        <p className="fl-empty" role="status">
          No original score cells are retained for this selection. The scenario
          is blocked until a report with evidence is selected.
        </p>
      )}
      {harnessMetrics.length > 0 && (
        <div className="fl-harness-entry">
          <span className="fl-kicker">
            HARNESS LAB / SAME MODEL, DIFFERENT SCAFFOLDS
          </span>
          <div
            className="fl-button-row fl-chip-group has-sliding-indicator"
            ref={harnessChips}
          >
            {harnessMetrics.map((metric) => (
              <button
                key={metric.id}
                className={
                  activeMetric?.id === metric.id
                    ? "fl-chip is-active"
                    : "fl-chip"
                }
                aria-pressed={activeMetric?.id === metric.id}
                onClick={() => {
                  setBenchmarkId(metric.id);
                  setModelId("");
                }}
              >
                {metric.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {cohort.some((row) => row.modelId.includes("-harness-")) && (
        <div className="fl-harness-grid" aria-label="Harness configurations">
          {cohort.map((row) => (
            <button
              key={row.id}
              aria-pressed={row.id === currentB?.id}
              onClick={() => setModelId(row.modelId)}
            >
              <span>
                {(
                  dataset.models.find((m) => m.id === row.modelId)?.name ||
                  row.modelId
                )
                  .split(" · ")
                  .at(-1)}
              </span>
              <strong>{row.displayValue}</strong>
            </button>
          ))}
        </div>
      )}
      <div className="fl-pin-bar">
        <span aria-live="polite">
          {pinnedA
            ? "A is pinned. B follows your selection."
            : "A previews another cell in this evaluation."}
        </span>
        <div className="fl-button-row">
          <button
            className="fl-button"
            disabled={!currentB}
            onClick={() => setPinnedA(currentB)}
          >
            <Pin size={15} />
            Pin B as A
          </button>
          {pinnedA && (
            <button className="fl-button" onClick={() => setPinnedA(null)}>
              <X size={15} />
              Unpin A
            </button>
          )}
        </div>
      </div>
      <div className="fl-observation-pair">
        <ObservationCard label="A" row={currentA} dataset={dataset} />
        <ObservationCard label="B" row={currentB} dataset={dataset} />
        <PlateJoint
          delta={delta}
          pairKey={`${currentA?.id ?? ""}:${currentB?.id ?? ""}`}
        />
      </div>
      <div className="fl-delta" aria-live="polite">
        <span>RAW DELTA / B − A</span>
        <strong>
          {delta ? (
            deltaText(delta)
          ) : (
            <>
              Not comparable
              <span className="fl-delta-reason">
                : {notComparableReason(currentA, currentB)}
              </span>
            </>
          )}
        </strong>
        <p>
          {delta
            ? "Same report and evaluation. Conditions below may differ; this is a raw difference, not a causal estimate."
            : "A numeric delta requires two numeric cells from the same source report and exact evaluation identity."}
        </p>
      </div>
      <div className="fl-scan-heading">
        <div className="fl-scan-legend">
          {Object.entries(statusCounts).map(([status, count]) => (
            <span key={status} data-status={status}>
              {status} <b>{count}</b>
            </span>
          ))}
        </div>
        <div className="fl-button-row">
          <button
            className="fl-button"
            onClick={() => setScanRevision((value) => value + 1)}
          >
            <ScanLine size={15} />
            Replay scan
          </button>
          <button
            className="fl-button"
            disabled={!currentA || !currentB}
            onClick={exportScan}
          >
            <ArrowDownToLine size={15} />
            Export scan
          </button>
        </div>
      </div>
      <div
        className="fl-protocol-table"
        key={scanRevision}
        aria-label="Recorded protocol fields"
      >
        {fields.map((field, index) => (
          <details
            className="fl-protocol-row"
            key={field.key}
            // Capped, so a long field list still finishes its scan quickly.
            style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
          >
            <summary>
              <span>{field.label}</span>
              <b data-status={field.status}>{field.status}</b>
            </summary>
            <div>
              <p>
                <b>A</b>
                {field.a || "Not recorded"}
              </p>
              <p>
                <b>B</b>
                {field.b || "Not recorded"}
              </p>
            </div>
          </details>
        ))}
      </div>
      <p className="fl-fine">
        SAME means the recorded identity or text matches. Evaluation-run dates,
        hardware, and unrecorded settings remain unknown. Matching fields do not
        certify experimental equivalence.
      </p>
    </section>
  );
}
