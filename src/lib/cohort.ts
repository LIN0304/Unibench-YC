/* Stub: the owning work unit replaces this body (docs/MODEL_CARDS.md). */
import type {
  CellState,
  Direction,
  Joint,
  RankEntry,
  ScaleSpec,
} from "./modelCard.types";
import type { ScoreBenchmark, ScoreObservation } from "./modelScores";

export function cellState(o: {
  value: number | null;
  displayValue: string;
}): CellState {
  return o.value !== null && Number.isFinite(o.value)
    ? "numeric"
    : "not-reported";
}

export function cellStateLabel(state: CellState, displayValue: string): string {
  return state === "numeric" ? "" : displayValue;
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

export function cohortIndex(
  observations: ScoreObservation[],
): Map<string, ScoreObservation[]> {
  void observations;
  return new Map();
}

export function competitionRank(
  target: ScoreObservation,
  cohort: ScoreObservation[],
  benchmark: ScoreBenchmark,
  nameOf: (modelId: string) => string,
): RankEntry | null {
  void target;
  void cohort;
  void benchmark;
  void nameOf;
  return null;
}

export function cohortConditionsNote(
  cohort: ScoreObservation[],
): string | null {
  void cohort;
  return null;
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  void count;
  return [min, max];
}

export function scaleFor(
  unit: string,
  direction: Direction,
  values: number[],
): ScaleSpec {
  void values;
  return {
    kind: "none",
    min: 0,
    max: 0,
    ticks: [],
    unit,
    direction,
    key: `none:0:0:${unit}:${direction}`,
    caption: "Only result in this report",
  };
}

export function positionOn(scale: ScaleSpec, value: number): number {
  const span = scale.max - scale.min;
  return span > 0 ? Math.min(1, Math.max(0, (value - scale.min) / span)) : 0;
}

export function jointBetween(
  prev: { scaleKey: string; sourceId: string } | null,
  next: { scaleKey: string; sourceId: string },
): Joint {
  void prev;
  void next;
  return "break";
}
