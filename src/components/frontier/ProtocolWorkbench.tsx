import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";
import { ArrowDownToLine, ArrowUpRight, Pin, X } from "lucide-react";
import { downloadFile, safeUrl } from "../../lib/catalog";
import {
  cellState,
  cellStateLabel,
  competitionRank,
  positionOn,
  scaleFor,
} from "../../lib/cohort";
import { SETTLING_ROWS, useFlip } from "../../lib/flip";
import {
  compareRecordedFields,
  configurationLabel,
  formatDelta,
  missingNote,
  pairWords,
  plural,
  rawScoreDelta,
  valueWithUnit,
} from "../../lib/frontierLab";
import type { ProtocolStatus } from "../../lib/frontierLab";
import type { ScaleSpec } from "../../lib/modelCard.types";
import { formatDay } from "../../lib/modelCardLayout";
import { providerColor } from "../../lib/modelScores";
import type {
  ScoreBenchmark,
  ScoreDataset,
  ScoreObservation,
} from "../../lib/modelScores";
import {
  motionMs,
  useReducedMotion,
  useSlidingIndicator,
} from "../../lib/motion";
import { defaultEvaluation } from "../../lib/overview";
import { DimensionHead } from "../evidence/DimensionHead";
import { EvidenceMark } from "../evidence/EvidenceMark";
import { ScaleTrack } from "../evidence/ScaleTrack";
import { splitIdentityName } from "../../lib/identityName";
import { useSwapIn } from "./ReleaseEvidence";

interface Props {
  dataset: ScoreDataset;
  requestedModel: { id: string; revision: number } | null;
  requestedSource: { id: string; revision: number } | null;
  onSelection: (sourceId: string, benchmarkId: string) => void;
}

type Delta = NonNullable<ReturnType<typeof rawScoreDelta>>;

const isNumeric = (row: ScoreObservation | null | undefined) =>
  Boolean(row) && row!.value !== null && Number.isFinite(row!.value);

/** SAME, DIFF and UNKNOWN stay as codes (the export uses them), with words. */
const STATUS_WORDS: Record<ProtocolStatus, [string, string]> = {
  SAME: ["matches", "match"],
  DIFF: ["differs", "differ"],
  UNKNOWN: ["not recorded", "not recorded"],
};
const ROW_WORDS: Record<ProtocolStatus, string> = {
  SAME: "Same",
  DIFF: "Differs",
  UNKNOWN: "Not recorded",
};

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
 * The A/B joint as the cohort's dimension line (break B6, drawn as B1).
 * Only when rawScoreDelta found the same report, the same evaluation and
 * two numbers: one scale for that exact cohort runs under both plates and
 * as one band under both plates, so neither plate holds the other's mark.
 * Every cell of the cohort, A's and B's included, is a ghost tick on the
 * line. B, the reader's current choice, is the amber cursor on a rail just
 * above its tick and glides along the fixed scale when it changes; A is a
 * filled dot with a pin ring on a rail above B's. Each mark keeps its own
 * height, so none covers another, even when values tie. The bracket from A
 * to B carries the delta, and it never stretches with the glide: the old
 * bracket leaves at once, and the new one, keyed by the pair, fades in only
 * once B has settled. Decorative: `.fl-delta` says the same in words.
 */
function DimensionJoint({
  scale,
  values,
  a,
  b,
  delta,
}: {
  scale: ScaleSpec;
  values: number[];
  a: ScoreObservation & { value: number };
  b: ScoreObservation & { value: number };
  delta: Delta;
}) {
  const reduced = useReducedMotion();
  const pair = `${a.id}:${b.id}`;
  // The joint remounts on a new scale (keyed by it), so a pair first seen
  // here is already at rest; a later pair waits for B's glide to end.
  const [settled, setSettled] = useState(pair);
  useLayoutEffect(() => {
    if (settled === pair) return;
    if (reduced) {
      setSettled(pair);
      return;
    }
    const timer = window.setTimeout(
      () => setSettled(pair),
      motionMs("--motion-continuity", 340),
    );
    return () => window.clearTimeout(timer);
  }, [pair, reduced, settled]);
  const ready = settled === pair || reduced;
  const at = (value: number) => positionOn(scale, value) * 100;
  const ax = at(a.value);
  const bx = at(b.value);
  const mid = (ax + bx) / 2;
  return (
    <div
      className="fl-joint"
      data-join="continuous"
      data-scale-min={scale.min}
      data-scale-max={scale.max}
      aria-hidden="true"
    >
      <div className="fl-joint-plot">
        <span
          className="fl-joint-delta"
          key={`delta-${pair}`}
          data-ready={ready}
          data-anchor={mid < 12 ? "start" : mid > 88 ? "end" : undefined}
          style={{ "--at": `${mid}%` } as CSSProperties}
        >
          {formatDelta(delta)}
        </span>
        <span
          className="fl-joint-bracket"
          key={`bracket-${pair}`}
          data-ready={ready}
          style={{
            left: `${Math.min(ax, bx)}%`,
            width: `${Math.abs(bx - ax)}%`,
          }}
        />
        {values.map((value, index) => (
          <i
            key={index}
            className="fl-joint-ghost"
            style={{ "--at": `${at(value)}%` } as CSSProperties}
          />
        ))}
        <span
          className="fl-joint-mark-layer"
          data-mark="a"
          data-value={a.value}
          style={{ translate: `${ax}% 0` }}
        >
          <i className="fl-joint-a" />
        </span>
        <span
          className="fl-joint-mark-layer"
          data-mark="b"
          data-value={b.value}
          style={{ translate: `${bx}% 0` }}
        >
          <i className="fl-joint-b" />
        </span>
      </div>
      <DimensionHead scale={scale} placement="below" />
    </div>
  );
}

/**
 * No delta: the ends turn down like a stopped dimension line, short of each
 * plate's edge, and the seam holds "≈". Nothing crosses it: the plates are
 * not measured against each other. When A and B are one and the same cell
 * (B pinned as A, before another B is chosen), the seam holds "=": there is
 * one observation, so there is nothing to measure and no mark is drawn
 * twice.
 */
function BreakJoint({ same = false }: { same?: boolean }) {
  return (
    <div
      className="fl-joint"
      data-join={same ? "same" : "break"}
      aria-hidden="true"
    >
      <i className="fl-joint-cap">A</i>
      <i className="fl-joint-stub" data-end="a" />
      <span className="fl-joint-mark">{same ? "=" : "≈"}</span>
      <i className="fl-joint-stub" data-end="b" />
      <i className="fl-joint-cap">B</i>
    </div>
  );
}

function ObservationCard({
  label,
  row,
  dataset,
  pinned,
}: {
  label: "A" | "B";
  row: ScoreObservation | null;
  dataset: ScoreDataset;
  pinned?: boolean;
}) {
  const model = dataset.models.find((m) => m.id === row?.modelId);
  const source = dataset.sources.find((s) => s.id === row?.sourceId);
  const metric = dataset.benchmarks.find((m) => m.id === row?.benchmarkId);
  const state = row ? cellState(row) : null;
  const plate = useRef<HTMLElement>(null);
  useSwapIn(plate, row?.id ?? "");
  return (
    <article
      ref={plate}
      className="fl-observation"
      data-plate={label.toLowerCase()}
      data-empty={row ? undefined : ""}
      data-testid={`frontier-observation-${label.toLowerCase()}`}
    >
      <p className="fl-plate-kicker">
        <b className="fl-plate-letter">{label}</b>
        {label === "A"
          ? pinned
            ? "Pinned observation"
            : "Previewed observation"
          : "Your choice"}
      </p>
      {row ? (
        <>
          {/* A different observation crossfades in, keyed by its id; the
              value is the source's exact display string, never an
              interpolated one. The conditions disclosure keeps its state. */}
          <p className="fl-plate-name" data-swap key={`model-${row.id}`}>
            {model?.name || row.modelId}
          </p>
          {state === "numeric" ? (
            <p className="fl-value" data-swap key={`value-${row.id}`}>
              {row.displayValue}
            </p>
          ) : (
            <p
              className="fl-value"
              data-swap
              data-state={state}
              key={`value-${row.id}`}
            >
              <EvidenceMark state={state!} />
              <span>{cellStateLabel(state!, row.displayValue)}</span>
              {row.displayValue === "—" && (
                <span className="fl-value-printed" aria-hidden="true">
                  —
                </span>
              )}
            </p>
          )}
          <p
            className="fl-metric-name"
            data-swap
            data-verbatim=""
            key={`metric-${row.id}`}
          >
            {metric?.name || row.benchmarkId}
          </p>
          <p className="fl-fine">
            {state === "numeric"
              ? metric
                ? `${metric.unit} · ${metric.direction} is better`
                : "Unit not recorded"
              : missingNote(row)}
          </p>
          <details>
            <summary>Recorded conditions</summary>
            {/* The report's own words ("avg@3"), never the lab's. */}
            {row.conditions ? (
              <p data-verbatim="">{row.conditions}</p>
            ) : (
              <p>Conditions not recorded in the retained source.</p>
            )}
            <code>{row.id}</code>
          </details>
          {source && safeUrl(source.url) && (
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.name}
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
        </>
      ) : (
        <p className="fl-plate-empty">No matching observation</p>
      )}
    </article>
  );
}

/**
 * One harness row: its scaffold, its place, its cell on the cohort's one
 * scale and its value. Memoised, so a new B renders only the row it leaves
 * and the row it lands on; every prop is a string, a flag or an object that
 * keeps its identity while the evaluation stays the same.
 */
const HarnessRow = memo(function HarnessRow({
  row,
  cohort,
  scale,
  metricId,
  label,
  name,
  place,
  ink,
  selected,
  regrow,
  onPick,
}: {
  row: ScoreObservation;
  cohort: ScoreObservation[];
  scale: ScaleSpec;
  metricId: string;
  label: string;
  name: string;
  place: string;
  ink: string;
  selected: boolean;
  regrow: boolean;
  onPick: (modelId: string) => void;
}) {
  const numeric = isNumeric(row);
  const ghosts = useMemo(
    () =>
      cohort
        .filter((peer) => peer.id !== row.id && isNumeric(peer))
        .map((peer) => peer.value as number),
    [cohort, row],
  );
  return (
    <button
      data-flip={row.modelId}
      className="fl-harness-row"
      aria-pressed={selected}
      aria-label={name}
      onClick={() => onPick(row.modelId)}
    >
      <span className="fl-harness-name">{label}</span>
      <span className="fl-harness-place">{place}</span>
      <ScaleTrack
        key={metricId}
        scale={scale}
        value={numeric ? (row.value as number) : null}
        ghosts={ghosts}
        ink={ink}
        selected={selected}
        trueZero={numeric && row.value === 0}
        animate={regrow}
      />
      <strong className="fl-harness-value">
        {numeric ? (
          row.displayValue
        ) : (
          <>
            <EvidenceMark state={cellState(row)} />{" "}
            {cellStateLabel(cellState(row), row.displayValue)}
          </>
        )}
      </strong>
    </button>
  );
});

/** "DeepSeek V4.1 Flash with Codex" from "DeepSeek V4.1 Flash · Codex". */
function withConfiguration(name: string) {
  const parts = splitIdentityName(name);
  return parts.config && parts.separator === " · "
    ? `${parts.base} with ${parts.config}`
    : name;
}

export function ProtocolWorkbench({
  dataset,
  requestedModel,
  requestedSource,
  onSelection,
}: Props) {
  // The newest dated report; an undated report is never read as the newest.
  const initialSource =
    [...dataset.sources]
      .filter((source) => source.publishedAt)
      .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))[0]?.id ||
    dataset.sources[0]?.id ||
    "";
  const [sourceId, setSourceId] = useState(initialSource);
  const [benchmarkId, setBenchmarkId] = useState("");
  const [modelId, setModelId] = useState("");
  const [pinnedA, setPinnedA] = useState<ScoreObservation | null>(null);
  const harnessChips = useRef<HTMLDivElement>(null);
  const harnessGrid = useRef<HTMLDivElement>(null);
  const sourceRows = useMemo(
    () => dataset.observations.filter((row) => row.sourceId === sourceId),
    [dataset, sourceId],
  );
  // Derived once per report, evaluation or cohort, not on every new B: the
  // scale and the cohort keep their identity, so rows that did not change
  // do not render again.
  const metricOptions = useMemo(() => {
    const present = new Set(sourceRows.map((row) => row.benchmarkId));
    return dataset.benchmarks.filter((metric) => present.has(metric.id));
  }, [dataset, sourceRows]);
  // With no evaluation chosen, a report opens on its best-covered one (the
  // Overview's rule), never on whichever happens to be listed first.
  const fallbackMetric = sourceId ? defaultEvaluation(sourceId) : undefined;
  const activeMetric: ScoreBenchmark | undefined =
    metricOptions.find((metric) => metric.id === benchmarkId) ||
    metricOptions.find((metric) => metric.id === fallbackMetric) ||
    metricOptions[0];
  const cohort = useMemo(
    () => sourceRows.filter((row) => row.benchmarkId === activeMetric?.id),
    [sourceRows, activeMetric],
  );
  const currentB =
    cohort.find((row) => row.modelId === modelId) || cohort[0] || null;
  const currentA =
    pinnedA || cohort.find((row) => row.id !== currentB?.id) || null;
  const fields = compareRecordedFields(currentA, currentB, dataset);
  // Right after "Pin B as A", A and B are one cell. A cell minus itself is
  // not a measurement between two cells, so there is no delta to draw or
  // print until another B is chosen.
  const sameCell = Boolean(currentA && currentB && currentA.id === currentB.id);
  const delta = sameCell
    ? null
    : rawScoreDelta(currentA, currentB, dataset.benchmarks);
  const statusCounts = { SAME: 0, DIFF: 0, UNKNOWN: 0 };
  fields.forEach((field) => statusCounts[field.status]++);
  const harnessMetrics = useMemo(() => {
    const scaffolded = new Set(
      sourceRows
        .filter((row) => row.modelId.includes("-harness-"))
        .map((row) => row.benchmarkId),
    );
    return metricOptions.filter((metric) => scaffolded.has(metric.id));
  }, [metricOptions, sourceRows]);
  const cohortValues = useMemo(
    () =>
      cohort.filter((row) => isNumeric(row)).map((row) => row.value as number),
    [cohort],
  );
  const scale = useMemo(
    () =>
      activeMetric
        ? scaleFor(activeMetric.unit, activeMetric.direction, cohortValues)
        : null,
    [activeMetric, cohortValues],
  );
  const nameOf = (id: string) =>
    dataset.models.find((model) => model.id === id)?.name || id;
  useSlidingIndicator(
    harnessChips,
    'button[aria-pressed="true"]',
    `${sourceId}:${harnessMetrics.length}:${activeMetric?.id}`,
  );

  // Harness rows: the same model under different scaffolds, in competition
  // order on the cohort's one scale. Other models in the cohort are peers,
  // listed apart and never offered as a scaffold.
  const harnessRows = cohort.filter((row) => row.modelId.includes("-harness-"));
  const peerRows = cohort.filter((row) => !row.modelId.includes("-harness-"));
  const ranks = new Map(
    activeMetric
      ? cohort.map((row) => [
          row.id,
          competitionRank(row, cohort, activeMetric, nameOf),
        ])
      : [],
  );
  const byPlace = (a: ScoreObservation, b: ScoreObservation) => {
    const ra = ranks.get(a.id);
    const rb = ranks.get(b.id);
    if (ra && rb)
      return (
        ra.position - rb.position ||
        nameOf(a.modelId).localeCompare(nameOf(b.modelId))
      );
    if (ra) return -1;
    if (rb) return 1;
    return nameOf(a.modelId).localeCompare(nameOf(b.modelId));
  };
  const orderedHarness = [...harnessRows].sort(byPlace);
  // Bars grow again only when the evaluation changes, never on arrival or
  // on a new B: the rows glide to their new places while they do. Once the
  // reader has changed it, every later change regrows, including a return
  // to the first evaluation (the tracks remount keyed by it; a new B on the
  // same evaluation remounts nothing, so nothing replays).
  const firstMetric = useRef(activeMetric?.id);
  const metricMoved = useRef(false);
  if (activeMetric?.id !== firstMetric.current) metricMoved.current = true;
  const regrow = metricMoved.current;
  useFlip(harnessGrid, activeMetric?.id ?? "", SETTLING_ROWS);
  // A new scale (or a pair that stops or starts sharing one) crossfades the
  // joint; a new B on the same scale glides instead.
  const pair = useRef<HTMLDivElement>(null);
  const join = delta ? "continuous" : sameCell ? "same" : "break";
  useSwapIn(pair, `${join}:${scale?.key ?? ""}`, ".fl-joint");

  // Protocol rows whose status changed with A or B acknowledge it once;
  // the rest stay still, and open disclosures keep their state.
  // The acknowledgement is worked out while the new pair renders (state
  // from the previous render), so a new B renders the scanner once, not
  // once more from an effect.
  const pairKey = `${currentA?.id ?? ""}:${currentB?.id ?? ""}`;
  const [ack, setAck] = useState<{
    pair: string;
    statuses: ProtocolStatus[];
    round: number;
    keys: string[];
  }>(() => ({
    pair: pairKey,
    statuses: fields.map((field) => field.status),
    round: 0,
    keys: [],
  }));
  if (ack.pair !== pairKey)
    setAck({
      pair: pairKey,
      statuses: fields.map((field) => field.status),
      round: ack.round + 1,
      keys: fields
        .filter((field, index) => ack.statuses[index] !== field.status)
        .map((field) => field.key),
    });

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

  const source = dataset.sources.find((item) => item.id === sourceId);
  const shortName = (row: ScoreObservation) =>
    configurationLabel(nameOf(row.modelId));
  const harnessName = (row: ScoreObservation) => {
    const rank = ranks.get(row.id);
    const label = shortName(row);
    const value = isNumeric(row)
      ? `${valueWithUnit(row.displayValue, activeMetric?.unit ?? "")}, ${activeMetric?.direction ?? "higher"} is better${
          rank && rank.rankable
            ? `, place ${rank.tied ? "tied " : ""}${rank.position} of ${rank.cohortSize}`
            : ""
        }`
      : `${cellStateLabel(cellState(row), row.displayValue).toLowerCase()}, not zero`;
    return `${label} harness: ${value}. ${withConfiguration(nameOf(row.modelId))}, ${activeMetric?.name ?? ""}, ${source?.name ?? ""}. Show as B`;
  };

  return (
    <section
      className="fl-section fl-protocol fl-reveal"
      id="frontier-protocol"
      tabIndex={-1}
      aria-labelledby="frontier-protocol-heading"
    >
      <div className="fl-section-head">
        <span className="fl-chapter-n" aria-hidden="true">
          2
        </span>
        <h2 id="frontier-protocol-heading">Protocol scanner</h2>
      </div>
      <div className="fl-section-deck">
        <p>
          The score needs context. Pin an observation, change the evidence and
          see exactly which recorded fields match.
        </p>
      </div>
      <div className="fl-workbench-controls">
        <label>
          <span>Source report</span>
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
            {dataset.sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Evaluation</span>
          <select
            aria-label="Protocol evaluation"
            data-verbatim=""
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
          <span>Observation B</span>
          <select
            aria-label="Protocol observation B"
            disabled={!cohort.length}
            value={currentB?.modelId || ""}
            onChange={(event) => setModelId(event.target.value)}
          >
            {cohort.map((row) => (
              <option key={row.id} value={row.modelId}>
                {nameOf(row.modelId)} · {row.displayValue}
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
          <p className="fl-kicker">
            Harness lab · the same model, different scaffolds
          </p>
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
                data-verbatim=""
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
      {orderedHarness.length > 0 && scale && activeMetric && (
        <div className="fl-harness-chart">
          <span className="fl-harness-bracket" aria-hidden="true">
            <span>Same model · different scaffolds</span>
          </span>
          <div className="fl-harness-head">
            <DimensionHead scale={scale} />
          </div>
          <div
            className="fl-harness-grid"
            ref={harnessGrid}
            role="group"
            aria-label="Harness configurations"
          >
            {orderedHarness.map((row) => {
              const rank = ranks.get(row.id);
              return (
                <HarnessRow
                  key={row.modelId}
                  row={row}
                  cohort={cohort}
                  scale={scale}
                  metricId={activeMetric.id}
                  label={shortName(row)}
                  name={harnessName(row)}
                  place={
                    rank && rank.rankable
                      ? `${rank.tied ? "=" : ""}${rank.position}`
                      : ""
                  }
                  ink={providerColor(
                    dataset.models.find((m) => m.id === row.modelId)
                      ?.provider ?? "",
                  )}
                  selected={row.id === currentB?.id}
                  regrow={regrow}
                  onPick={setModelId}
                />
              );
            })}
          </div>
          {peerRows.length > 0 && (
            <ol
              className="fl-harness-peers"
              aria-label="Other models in this report and evaluation"
            >
              {[...peerRows].sort(byPlace).map((row) => (
                <li key={row.id}>
                  <span>{nameOf(row.modelId)}</span>
                  <span>
                    {isNumeric(row)
                      ? valueWithUnit(row.displayValue, activeMetric.unit)
                      : cellStateLabel(cellState(row), row.displayValue)}
                  </span>
                </li>
              ))}
            </ol>
          )}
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
            <Pin size={15} aria-hidden="true" />
            Pin B as A
          </button>
          {pinnedA && (
            <button className="fl-button" onClick={() => setPinnedA(null)}>
              <X size={15} aria-hidden="true" />
              Unpin A
            </button>
          )}
        </div>
      </div>
      <div className="fl-observation-pair" ref={pair} data-join={join}>
        <ObservationCard
          label="A"
          row={currentA}
          dataset={dataset}
          pinned={Boolean(pinnedA)}
        />
        <ObservationCard label="B" row={currentB} dataset={dataset} />
        {delta &&
        scale &&
        scale.kind !== "none" &&
        isNumeric(currentA) &&
        isNumeric(currentB) ? (
          <DimensionJoint
            key={scale.key}
            scale={scale}
            values={cohortValues}
            a={currentA as ScoreObservation & { value: number }}
            b={currentB as ScoreObservation & { value: number }}
            delta={delta}
          />
        ) : (
          <BreakJoint same={sameCell} />
        )}
      </div>
      <div className="fl-delta" aria-live="polite">
        <span>Raw delta, B − A</span>
        <strong>
          {delta ? (
            formatDelta(delta)
          ) : sameCell ? (
            <>
              Same cell
              <span className="fl-delta-reason">
                : A and B are one observation — no delta is computed.
              </span>
            </>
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
          {delta && currentA && currentB
            ? `${pairWords(
                {
                  name: nameOf(currentA.modelId),
                  displayValue: currentA.displayValue,
                },
                {
                  name: nameOf(currentB.modelId),
                  displayValue: currentB.displayValue,
                },
              )}, two of the ${plural(cohort.length, "cell")} in this report and evaluation. Conditions below may differ; this is a raw difference, not a causal estimate.`
            : sameCell && currentB
              ? `A is pinned to the cell B shows: ${nameOf(currentB.modelId)}, ${currentB.displayValue}. Choose another B in this evaluation to measure a raw difference.`
              : "A numeric delta requires two numeric cells from the same source report and exact evaluation identity."}
        </p>
      </div>
      <div className="fl-scan-heading">
        <p className="fl-scan-legend">
          {(Object.keys(statusCounts) as ProtocolStatus[]).map((status) => (
            <span key={status} data-status={status}>
              <b>{status}</b> {plural(statusCounts[status], "field")}{" "}
              {STATUS_WORDS[status][statusCounts[status] === 1 ? 0 : 1]}
            </span>
          ))}
        </p>
        <button
          className="fl-button"
          disabled={!currentA || !currentB}
          onClick={exportScan}
        >
          <ArrowDownToLine size={15} aria-hidden="true" />
          Export scan
        </button>
      </div>
      <div
        className="fl-protocol-table"
        role="group"
        aria-label="Recorded protocol fields"
      >
        {fields.map((field) => {
          const shown = (value: string | null) =>
            value
              ? field.key === "date"
                ? formatDay(value)
                : value
              : "Not recorded";
          return (
            <details
              className="fl-protocol-row"
              key={field.key}
              data-ack={
                ack.keys.includes(field.key)
                  ? ack.round % 2
                    ? "odd"
                    : "even"
                  : undefined
              }
            >
              <summary>
                <span className="fl-protocol-label">{field.label}</span>
                <span className="fl-protocol-status">
                  <b data-status={field.status}>{field.status}</b>{" "}
                  <small>{ROW_WORDS[field.status]}</small>
                </span>
              </summary>
              {/* Recorded values are the records' own words: names and
                  conditions print verbatim ("avg@3"), dates as days. */}
              <div>
                <p
                  data-verbatim={
                    field.a && field.key !== "date" ? "" : undefined
                  }
                >
                  <b>A</b>
                  {shown(field.a)}
                </p>
                <p
                  data-verbatim={
                    field.b && field.key !== "date" ? "" : undefined
                  }
                >
                  <b>B</b>
                  {shown(field.b)}
                </p>
              </div>
            </details>
          );
        })}
      </div>
      <p className="fl-fine">
        SAME means the recorded identity or text matches. Evaluation-run dates,
        hardware, and unrecorded settings remain unknown. Matching fields do not
        certify experimental equivalence.
      </p>
    </section>
  );
}
