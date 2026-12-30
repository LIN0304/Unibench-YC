/* The site's records as marks: one maker for each kind, shared by pages. */
import { benchmarks, byId, evidenceLabels } from "../lib/catalog";
import type { RawBenchmark } from "../lib/catalog";
import { domains } from "../data/ontology";
import type { ReviewVerdict } from "../lib/benchmarkReviews";
import { MISSING, PARTS, PART_REST } from "../lib/inks";
import { ELSE, HOMES, inkOf } from "../lib/makers";
import {
  frontierModelById,
  scoreBenchmarkById,
  scoreObservations,
  scoreSourceById,
} from "../lib/modelScores";
import type { ScoreObservation } from "../lib/modelScores";
import { cellStateLabel, cellState } from "../lib/cohort";
import { valueWithUnit } from "../lib/frontierLab";
import type { Group, Order } from "./figures";
import type { Cell, Key, StoryGo } from "./types";

export const num = (n: number) => n.toLocaleString("en-US");
export const words = (n: number, one: string, many = `${one}s`) =>
  `${num(n)} ${n === 1 ? one : many}`;

export const domainLabel = (id: string) =>
  domains.find((d) => d.id === id)?.shortLabel ?? "Unresolved";
/**
 * The parts of a whole get a colour each, in the order they are first asked
 * for; from the ninth on they share one.
 */
export const inks = () => {
  const given = new Map<string, string>();
  return (name: string) => {
    if (!given.has(name)) given.set(name, PARTS[given.size] ?? PART_REST);
    return given.get(name)!;
  };
};
/** The same groups, each in a colour of its own. */
export const parted = (groups: readonly Group[]): Group[] => {
  const ink = inks();
  return groups.map((group) => ({ ...group, ink: ink(group.label) }));
};
/** The tick and the crack say it too. */
export const VERDICT_INK: Record<ReviewVerdict, string> = {
  verified: PARTS[1],
  flawed: PARTS[0],
  "not-enough-information": MISSING,
};
const sizes = new Map<string, number>();
for (const { classification } of benchmarks)
  sizes.set(
    classification.primaryDomain,
    (sizes.get(classification.primaryDomain) ?? 0) + 1,
  );
/** The eight largest skills have a colour of their own on every page. */
const skills = domains
  .map(({ id, shortLabel }) => ({ id, name: shortLabel }))
  .sort((a, b) => (sizes.get(b.id) ?? 0) - (sizes.get(a.id) ?? 0))
  .slice(0, PARTS.length)
  .map((skill, i) => ({ ...skill, ink: PARTS[i] as string }));
export const domainInk = (id: string) =>
  skills.find((skill) => skill.id === id)?.ink ?? PART_REST;

/** What the colours say, where the names beside the cells do not. */
export const COMPANIES: Key[] = [
  ...Object.entries(HOMES).map(([name, ink]) => ({ name, ink })),
  { name: "Other companies", ink: ELSE },
];
export const SKILLS: Key[] = [
  ...skills.map(({ name, ink }) => ({ name, ink })),
  { name: "Other skills", ink: PART_REST },
];

/**
 * Cells of one colour stand together, in the order of the key; the empty ones
 * come last.
 */
export const orderOf = (cells: readonly Cell[]): Order => {
  const inks = [...new Set([...COMPANIES, ...SKILLS].map(({ ink }) => ink))];
  // The shared colours of "others" follow those with a name.
  const last = [ELSE, PART_REST] as string[];
  return (index) => {
    const { color, hollow } = cells[index];
    const at = inks.indexOf(color);
    return (
      (at < 0 ? inks.length : at) +
      (last.includes(color) ? 50 : 0) +
      (hollow ? 100 : 0)
    );
  };
};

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

/** The largest groups by name, and one group for all the others. */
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
    color: color ?? inkOf(provider),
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
  ink: domainInk(key),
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
