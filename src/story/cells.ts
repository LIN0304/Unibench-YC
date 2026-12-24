/* The site's records as squares: one maker for each kind, shared by pages. */
import { benchmarks, byId, evidenceLabels } from "../lib/catalog";
import type { RawBenchmark } from "../lib/catalog";
import { domains } from "../data/ontology";
import { MISSING } from "../lib/inks";
import {
  frontierModelById,
  providerColor,
  scoreBenchmarkById,
  scoreObservations,
  scoreSourceById,
} from "../lib/modelScores";
import type { ScoreObservation } from "../lib/modelScores";
import { cellStateLabel, cellState } from "../lib/cohort";
import { valueWithUnit } from "../lib/frontierLab";
import type { Group } from "./figures";
import type { Cell, StoryGo } from "./types";

export const num = (n: number) => n.toLocaleString("en-US");
export const words = (n: number, one: string, many = `${one}s`) =>
  `${num(n)} ${n === 1 ? one : many}`;

export const domainLabel = (id: string) =>
  domains.find((d) => d.id === id)?.shortLabel ?? "Unresolved";
export const domainInk = (id: string) =>
  domains.find((d) => d.id === id)?.color ?? MISSING;

/** Members by key, largest group first; the key names the group. */
export function groupBy<T>(
  items: readonly T[],
  key: (item: T) => string | null | undefined,
  offset = 0,
): { key: string; members: number[] }[] {
  const groups = new Map<string, number[]>();
  items.forEach((item, i) => {
    const name = key(item);
    if (!name) return;
    const list = groups.get(name);
    if (list) list.push(i + offset);
    else groups.set(name, [i + offset]);
  });
  return [...groups]
    .map(([name, members]) => ({ key: name, members }))
    .sort(
      (a, b) =>
        b.members.length - a.members.length || a.key.localeCompare(b.key),
    );
}

/** The largest groups by name, and one square block for all the others. */
export function top(groups: Group[], most: number, rest = "Others"): Group[] {
  if (groups.length <= most + 1) return groups;
  return [
    ...groups.slice(0, most),
    {
      label: `${rest} (${groups.length - most})`,
      members: groups.slice(most).flatMap((group) => group.members),
    },
  ];
}

const resultText = (o: ScoreObservation) =>
  o.value === null
    ? cellStateLabel(cellState(o), o.displayValue)
    : valueWithUnit(
        o.displayValue,
        scoreBenchmarkById.get(o.benchmarkId)?.unit ?? "",
      );

export const reportGo = (o: ScoreObservation): StoryGo => ({
  to: "report",
  id: o.sourceId,
  test: o.benchmarkId,
  model: o.modelId,
});

export const resultCell = (o: ScoreObservation, color?: string): Cell => {
  const model = frontierModelById.get(o.modelId);
  const provider = model?.provider ?? "Unknown";
  return {
    name: `${model?.name ?? o.modelId}: ${resultText(o)}`,
    note: `${scoreBenchmarkById.get(o.benchmarkId)?.name}, in ${scoreSourceById.get(o.sourceId)?.name}`,
    color: color ?? providerColor(provider),
    hollow: o.value === null,
    go: reportGo(o),
  };
};
export const resultCells = scoreObservations.map((o) => resultCell(o));

const recordCell = (
  b: RawBenchmark & { classification: { primaryDomain: string } },
): Cell => ({
  name: b.name,
  note: `${domainLabel(b.classification.primaryDomain)}. ${evidenceLabels[b.verification_status] ?? b.verification_status}`,
  color: domainInk(b.classification.primaryDomain),
  hollow: b.verification_status === "report-only",
  go: { to: "record", id: b.id },
});
export const recordCells = benchmarks.map(recordCell);
export const recordIndex = new Map(benchmarks.map((b, i) => [b.id, i]));

export const recordsByDomain: Group[] = groupBy(benchmarks, (b) =>
  domains.some((d) => d.id === b.classification.primaryDomain)
    ? b.classification.primaryDomain
    : "unresolved",
).map(({ key, members }) => ({
  label: domainLabel(key),
  members,
  go:
    key === "unresolved"
      ? { to: "everything", view: "explore" }
      : { to: "domain", id: key },
}));

/** The capability a result's test belongs to, from its catalog record. */
export const resultDomain = (o: ScoreObservation) => {
  const test = scoreBenchmarkById.get(o.benchmarkId);
  const record = test?.catalogIds.map((id) => byId.get(id)).find(Boolean);
  return test?.domain ?? record?.classification.primaryDomain ?? "unresolved";
};
