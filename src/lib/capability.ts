/*
 * What the models of a time range can do, skill by skill.
 *
 * A skill is shown on one test from one report at a time: the pair that
 * covers the most of the reader's models. Its numbers were measured side by
 * side, so they compare; two reports' numbers are never drawn together, and
 * nothing is averaged. A model without a confirmed release date cannot stand
 * on a time axis, so it is counted and named, not placed.
 */
import { domains } from "../data/ontology";
import { cellState, cohortKey, positionOn, scaleFor } from "./cohort";
import { splitIdentityName } from "./identityName";
import type { ScaleSpec } from "./modelCard.types";
import {
  frontierModelById,
  scoreBenchmarkById,
  openObservations as scoreObservations,
  scoreSourceById,
} from "./modelScores";
import type {
  ScoreBenchmark,
  ScoreObservation,
  ScoreSource,
} from "./modelScores";
import { inRange, releaseDay, releasedOn } from "./modelRange";
import type { ModelRange } from "./modelRange";

export interface Mark {
  observation: ScoreObservation;
  modelId: string;
  name: string;
  provider: string;
  released: string;
  day: number;
  value: number;
  text: string;
  /** 0 to 1 on the pair's own scale. */
  at: number;
  /** The best number this report gives on this test, any model. */
  best: boolean;
}
/** One test in one report, with every number it gives. */
export interface Pair {
  key: string;
  test: ScoreBenchmark;
  report: ScoreSource;
  scale: ScaleSpec;
  /** Models with a date, oldest first. */
  marks: Mark[];
  /** Models it scores that have no confirmed release date. */
  undated: string[];
}

const numeric = scoreObservations.filter((o) => cellState(o) === "numeric");
export const baseName = (modelId: string) =>
  splitIdentityName(frontierModelById.get(modelId)?.name ?? modelId).base;

/** Every test and report that gives numbers, under the test's skill. */
const pairs = (() => {
  const cells = new Map<string, ScoreObservation[]>();
  for (const o of numeric) {
    const key = cohortKey(o.sourceId, o.benchmarkId);
    const own = cells.get(key);
    if (own) own.push(o);
    else cells.set(key, [o]);
  }
  const bySkill = new Map<string, Pair[]>();
  for (const [key, own] of cells) {
    const test = scoreBenchmarkById.get(own[0].benchmarkId);
    const report = scoreSourceById.get(own[0].sourceId);
    if (!test || !report) continue;
    const values = own.map((o) => o.value!);
    const scale = scaleFor(
      test.unit,
      test.direction,
      values.length === 1 ? [values[0], values[0]] : values,
    );
    if (scale.kind === "none") continue;
    const top =
      test.direction === "lower" ? Math.min(...values) : Math.max(...values);
    const marks = own
      .flatMap((o): Mark[] => {
        const model = frontierModelById.get(o.modelId);
        const released = releasedOn(o.modelId);
        if (!model || !released) return [];
        return [
          {
            observation: o,
            modelId: o.modelId,
            name: model.name,
            provider: model.provider,
            released,
            day: releaseDay(o.modelId)!,
            value: o.value!,
            text: o.displayValue,
            at: positionOn(scale, o.value!),
            best: o.value === top && values.length > 1,
          },
        ];
      })
      .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
    const pair: Pair = {
      key,
      test,
      report,
      scale,
      marks,
      undated: own.flatMap((o) =>
        releasedOn(o.modelId)
          ? []
          : [frontierModelById.get(o.modelId)?.name ?? o.modelId],
      ),
    };
    bySkill.set(test.domain, [...(bySkill.get(test.domain) ?? []), pair]);
  }
  return bySkill;
})();

export const marksIn = (pair: Pair, range: ModelRange) =>
  pair.marks.filter((m) => inRange(m.modelId, range));

export interface Skill {
  id: string;
  label: string;
  /** Pairs with a number for the range's models, the fullest first. */
  pairs: Pair[];
}

const known = new Map<string, Skill[]>();
/** The skills with numbers for the range, in the site's own order. */
export function skillsIn(range: ModelRange): Skill[] {
  const key = `${range.from}:${range.to}`;
  const built = known.get(key);
  if (built) return built;
  const skills = domains.flatMap((domain): Skill[] => {
    const own = (pairs.get(domain.id) ?? [])
      .map((pair) => {
        const marks = marksIn(pair, range);
        return {
          pair,
          // Ten set-ups of one model on one day say less than three models.
          models: new Set(marks.map((m) => baseName(m.modelId))).size,
          days: new Set(marks.map((m) => m.day)).size,
        };
      })
      .filter(({ models }) => models > 0)
      .sort(
        (a, b) =>
          b.models - a.models ||
          b.days - a.days ||
          (b.pair.report.publishedAt ?? "").localeCompare(
            a.pair.report.publishedAt ?? "",
          ) ||
          a.pair.test.name.localeCompare(b.pair.test.name),
      )
      .map(({ pair }) => pair);
    return own.length
      ? [{ id: domain.id, label: domain.shortLabel, pairs: own }]
      : [];
  });
  if (known.size > 40) known.clear();
  known.set(key, skills);
  return skills;
}

/** Scored models released in the range, newest first, one per model. */
const scored = [...new Set(numeric.map((o) => o.modelId))].filter(releasedOn);
export function modelsIn(range: ModelRange): string[] {
  const names = new Set<string>();
  return scored
    .filter((id) => inRange(id, range))
    .sort((a, b) => releaseDay(b)! - releaseDay(a)! || a.localeCompare(b))
    .filter((id) => {
      const name = baseName(id);
      return !names.has(name) && names.add(name);
    });
}

/**
 * The best number so far, as each model came out: a step for every model
 * that beat all the ones before it in the same report on the same test.
 */
export function recordsOf(
  marks: readonly Mark[],
  direction: "higher" | "lower",
): { day: number; value: number }[] {
  const better = direction === "lower" ? -1 : 1;
  const steps: { day: number; value: number }[] = [];
  for (const { day, value } of marks) {
    const last = steps.at(-1);
    if (last && better * (value - last.value) <= 0) continue;
    if (last?.day === day) last.value = value;
    else steps.push({ day, value });
  }
  return steps;
}
