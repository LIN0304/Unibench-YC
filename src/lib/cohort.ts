/*
 * Cohorts, ranks, scales and joints for reported benchmark cells.
 *
 * A cohort is one exact (sourceId, benchmarkId) pair: the models one report
 * compared on one evaluation. Nothing here averages, sums or ranks across
 * cohorts, and a cell without a number is never read as zero. Pure: no DOM,
 * no React, no app data, so every surface and the unit tests share it.
 */
import type {
  CellState,
  CohortCell,
  Direction,
  Joint,
  RankEntry,
  ScaleKind,
  ScaleSpec,
} from "./modelCard.types";
import type { ScoreBenchmark, ScoreObservation } from "./modelScores";

/*
 * The source prints one of four things in a cell. Only a finite value is a
 * number; the three missing kinds keep their own words ("—", "-", "null" and
 * the other dashes all mean the report left the cell empty).
 */
export function cellState(o: {
  value: number | null;
  displayValue: string;
}): CellState {
  if (o.value !== null && Number.isFinite(o.value)) return "numeric";
  if (o.displayValue === "Not numerically labeled")
    return "unlabeled-chart-point";
  if (o.displayValue.startsWith("N/A")) return "not-applicable";
  return "not-reported";
}

/** Words for a cell state; N/A keeps the report's own text verbatim. */
export function cellStateLabel(state: CellState, displayValue: string): string {
  if (state === "numeric") return "";
  if (state === "unlabeled-chart-point") return "Plotted without a number";
  if (state === "not-applicable") return displayValue;
  return "Not reported";
}

/** 0 (worst) … 1 (best) midrank within one cohort. */
export function relativeRank(
  value: number,
  values: number[],
  direction: Direction,
) {
  if (values.length < 2) return 0.5;
  const worse = values.filter((v) =>
    direction === "higher" ? v < value : v > value,
  ).length;
  const tied = values.filter((v) => v === value).length;
  return (worse + (tied - 1) / 2) / (values.length - 1);
}

export const cohortKey = (sourceId: string, benchmarkId: string) =>
  `${sourceId}|${benchmarkId}`;

/** Every cell grouped by its exact report + evaluation, in input order. */
export function cohortIndex(
  observations: ScoreObservation[],
): Map<string, ScoreObservation[]> {
  const index = new Map<string, ScoreObservation[]>();
  for (const o of observations) {
    const key = cohortKey(o.sourceId, o.benchmarkId);
    const list = index.get(key);
    if (list) list.push(o);
    else index.set(key, [o]);
  }
  return index;
}

const isNumeric = (
  o: ScoreObservation,
): o is ScoreObservation & { value: number } =>
  o.value !== null && Number.isFinite(o.value);

/*
 * Standard competition rank ("=1 of 9") inside the exact cohort. The cohort
 * is filtered to the target's own report and evaluation again here, so a
 * caller can never widen the comparison by passing a broader list.
 */
export function competitionRank(
  target: ScoreObservation,
  cohort: ScoreObservation[],
  benchmark: ScoreBenchmark,
  nameOf: (modelId: string) => string,
): RankEntry | null {
  if (!isNumeric(target)) return null;
  const exact = cohort.filter(
    (o) =>
      o.sourceId === target.sourceId && o.benchmarkId === target.benchmarkId,
  );
  if (!exact.some((o) => o.id === target.id)) exact.push(target);
  const numeric = exact.filter(isNumeric);
  const better = (a: number, b: number) =>
    benchmark.direction === "higher" ? a > b : a < b;
  const value = target.value;
  const strictlyBetter = numeric.filter((o) => better(o.value, value)).length;
  const tiedCount = numeric.filter((o) => o.value === value).length;
  const n = numeric.length;
  const position = strictlyBetter + 1;
  const tied = tiedCount > 1;
  const byName = (a: ScoreObservation, b: ScoreObservation) =>
    nameOf(a.modelId).localeCompare(nameOf(b.modelId)) ||
    a.id.localeCompare(b.id);
  const ordered: CohortCell[] = [...numeric]
    .sort(
      (a, b) =>
        (benchmark.direction === "higher"
          ? b.value - a.value
          : a.value - b.value) || byName(a, b),
    )
    .map((o) => ({
      observationId: o.id,
      modelId: o.modelId,
      value: o.value,
      displayValue: o.displayValue,
    }));
  const nonnumericPeers = exact
    .filter((o) => !isNumeric(o))
    .sort(byName)
    .map((o) => {
      const state = cellState(o);
      return {
        observationId: o.id,
        modelId: o.modelId,
        state,
        label: cellStateLabel(state, o.displayValue),
      };
    });
  return {
    observationId: target.id,
    sourceId: target.sourceId,
    benchmarkId: target.benchmarkId,
    unit: benchmark.unit,
    direction: benchmark.direction,
    cohortSize: n,
    cohortNonnumeric: exact.length - n,
    position,
    tied,
    tiedWith: tiedCount - 1,
    label:
      n < 2
        ? "Only result in this report"
        : `${tied ? "=" : ""}${position} of ${n}`,
    midrank: relativeRank(
      value,
      numeric.map((o) => o.value),
      benchmark.direction,
    ),
    rankable: n >= 2,
    cohort: ordered,
    nonnumericPeers,
    conditionsNote: cohortConditionsNote(exact),
  };
}

/*
 * A rank is only as comparable as the cells behind it. When the report marks
 * some cells with footnotes, or says one row may mix harnesses, the rank gets
 * a "Conditions differ" chip carrying this sentence.
 */
export function cohortConditionsNote(
  cohort: ScoreObservation[],
): string | null {
  if (cohort.some((o) => /[*†‡]/.test(o.displayValue)))
    return "Some results carry the report's footnote marks";
  if (
    cohort.some((o) =>
      /same row does not imply identical harness/i.test(o.conditions),
    )
  )
    return "The report notes that one row can use different harnesses";
  return null;
}

/*
 * Steps are 1, 2, 2.5 or 5 × 10^k and never finer than 0.01, so a tick label
 * has at most two decimals ("47.05" can never be printed as a tick).
 */
const MANTISSAS = [1, 2, 2.5, 5];
function stepDecimals(step: number) {
  for (let decimals = 0; decimals <= 2; decimals++)
    if (
      Math.abs(Math.round(step * 10 ** decimals) - step * 10 ** decimals) < 1e-9
    )
      return decimals;
  return 3;
}
function niceStep(span: number, count: number) {
  const raw = span / Math.max(1, count);
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  let power = 10 ** Math.floor(Math.log10(raw));
  for (;;) {
    for (const m of MANTISSAS) {
      const step = m * power;
      if (step >= raw - 1e-12 && stepDecimals(step) <= 2) return step;
    }
    power *= 10;
  }
}
const roundTo = (value: number, step: number) => {
  const rounded = Number(value.toFixed(stepDecimals(step)));
  return Object.is(rounded, -0) ? 0 : rounded;
};
const niceFloor = (value: number, step: number) =>
  roundTo(Math.floor(value / step + 1e-9) * step, step);
const niceCeil = (value: number, step: number) =>
  roundTo(Math.ceil(value / step - 1e-9) * step, step);

/** Nice ticks within [min, max]: 1/2/2.5/5 × 10^k steps, ≤2 decimals. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max < min) [min, max] = [max, min];
  if (max === min) return [roundTo(min, 0.01)];
  const step = niceStep(max - min, count);
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const ticks: number[] = [];
  for (let i = first; i <= last; i++) ticks.push(roundTo(i * step, step));
  return ticks;
}

// Elo and ratings have an arbitrary zero, so a bar from 0 would lie.
const ARBITRARY_ZERO = new Set(["Elo", "rating"]);
const QUARTERS = [0, 25, 50, 75, 100];

function spec(
  kind: ScaleKind,
  min: number,
  max: number,
  ticks: number[],
  unit: string,
  direction: Direction,
  caption: string,
): ScaleSpec {
  return {
    kind,
    min,
    max,
    ticks,
    unit,
    direction,
    key: `${kind}:${min}:${max}:${unit}:${direction}`,
    caption,
  };
}

/*
 * The scale one cohort is drawn on. Its key (kind + domain + unit +
 * direction) is the joint identity: two rows share a spine only when their
 * keys match, so a line never implies a comparability the data lacks.
 */
export function scaleFor(
  unit: string,
  direction: Direction,
  values: number[],
): ScaleSpec {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2)
    return spec(
      "none",
      0,
      0,
      [],
      unit,
      direction,
      finite.length
        ? "Only result in this report"
        : "No number to place on a scale",
    );
  const low = Math.min(...finite);
  const high = Math.max(...finite);
  if (unit === "%" && low >= 0) {
    const max = Math.max(100, high);
    return spec(
      "percent",
      0,
      max,
      max <= 100 ? QUARTERS : niceTicks(0, max),
      unit,
      direction,
      `0–${max} %`,
    );
  }
  if (ARBITRARY_ZERO.has(unit)) {
    const span = high - low;
    const pad = span > 0 ? span * 0.05 : Math.max(1, Math.abs(high) * 0.01);
    const step = niceStep(span + 2 * pad, 5);
    const min = niceFloor(low - pad, step);
    const max = niceCeil(high + pad, step);
    return spec(
      "range",
      min,
      max,
      niceTicks(min, max),
      unit,
      direction,
      "this report's range, not from zero",
    );
  }
  if (low < 0) {
    const top = Math.max(0, high);
    const step = niceStep(top - low, 5);
    const min = niceFloor(low, step);
    const max = niceCeil(top, step);
    return spec(
      "signed",
      min,
      max,
      niceTicks(min, max),
      unit,
      direction,
      "signed · zero line",
    );
  }
  const max = high > 0 ? niceCeil(high, niceStep(high, 5)) : 1;
  return spec(
    "zero",
    0,
    max,
    niceTicks(0, max),
    unit,
    direction,
    `0–${max} ${unit}`,
  );
}

/**
 * A zero-based count scale whose last tick is at least maxCount. Integer steps of 1, 2 or 5 × 10^k.
 *
 * For counts of records, reports or cells, never values. Its last tick
 * always contains the largest count, so a bar never clamps at the scale's
 * end, and every tick is a whole number: a 2.5 step would print fractional
 * records. At most six ticks (the step is at least a fifth of the top).
 */
export function countScale(maxCount: number): ScaleSpec {
  const top = Math.max(1, Math.ceil(maxCount));
  const raw = top / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 5, 10]
      .map((m) => m * power)
      .find((s) => s >= raw && Number.isInteger(s) && s >= 1) ?? 1;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  return {
    kind: "zero",
    min: 0,
    max,
    ticks,
    unit: "",
    direction: "higher",
    key: `count:0:${max}`,
    caption: "",
  };
}

/** Where a value sits on a scale, 0…1, clamped. */
export function positionOn(scale: ScaleSpec, value: number): number {
  const span = scale.max - scale.min;
  return span > 0 ? Math.min(1, Math.max(0, (value - scale.min) / span)) : 0;
}

/*
 * How a row meets the row above it: one spine when the scale and the report
 * both match, a visible splice when only the scale matches, a break
 * otherwise. A row without a scale always breaks.
 */
export function jointBetween(
  prev: { scaleKey: string; sourceId: string } | null,
  next: { scaleKey: string; sourceId: string },
): Joint {
  if (!prev) return "break";
  if (prev.scaleKey.startsWith("none:") || next.scaleKey.startsWith("none:"))
    return "break";
  if (prev.scaleKey !== next.scaleKey) return "break";
  return prev.sourceId === next.sourceId ? "continuous" : "splice";
}
