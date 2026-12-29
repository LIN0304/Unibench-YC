import { isHeld } from "./publicModels";
export interface ScoreSource {
  id: string;
  name: string;
  url: string;
  publishedAt: string | null;
  retrievedAt: string;
  kind: string;
  notes: string;
  status?: string;
}
export interface FrontierModel {
  id: string;
  name: string;
  provider: string;
  releasedAt: string | null;
  releaseSourceUrl?: string;
  verifiedAt?: string;
}
export interface ScoreBenchmark {
  id: string;
  name: string;
  unit: string;
  direction: "higher" | "lower";
  domain: string;
  catalogIds: string[];
}
export interface ScoreObservation {
  id: string;
  modelId: string;
  benchmarkId: string;
  sourceId: string;
  date: string | null;
  value: number | null;
  displayValue: string;
  conditions: string;
  reportedModelLabel?: string;
}
export interface ScoreDataset {
  sources: ScoreSource[];
  models: FrontierModel[];
  benchmarks: ScoreBenchmark[];
  observations: ScoreObservation[];
}
const imported = import.meta.glob("../../data/scores/*.json", {
  eager: true,
  import: "default",
}) as Record<string, ScoreDataset>;
const bundles = Object.entries(imported).map(([path, bundle]) => {
  validateScoreDataset(bundle, path);
  return bundle;
});
export function mergeScoreDatasets(datasets: ScoreDataset[]): ScoreDataset {
  const models = new Map<string, FrontierModel>(),
    benchmarks = new Map<string, ScoreBenchmark>(),
    sources = new Map<string, ScoreSource>(),
    observations = new Map<string, ScoreObservation>();
  for (const dataset of datasets) {
    validateScoreDataset(dataset);
    for (const source of dataset.sources) {
      const old = sources.get(source.id);
      if (
        old &&
        (old.url !== source.url || old.publishedAt !== source.publishedAt)
      )
        throw new Error(`Source identity conflict: ${source.id}`);
      sources.set(source.id, source);
    }
    for (const model of dataset.models) {
      const old = models.get(model.id);
      if (old && (old.name !== model.name || old.provider !== model.provider))
        throw new Error(`Model identity conflict: ${model.id}`);
      if (
        old?.releasedAt &&
        model.releasedAt &&
        old.releasedAt !== model.releasedAt
      )
        throw new Error(`Model release date conflict: ${model.id}`);
      models.set(model.id, {
        ...old,
        ...model,
        releasedAt: model.releasedAt || old?.releasedAt || null,
      });
    }
    for (const benchmark of dataset.benchmarks) {
      const old = benchmarks.get(benchmark.id);
      if (
        old &&
        (old.name !== benchmark.name ||
          old.unit !== benchmark.unit ||
          old.domain !== benchmark.domain ||
          old.direction !== benchmark.direction)
      )
        throw new Error(`Benchmark protocol conflict: ${benchmark.id}`);
      benchmarks.set(benchmark.id, {
        ...benchmark,
        catalogIds: [
          ...new Set([...(old?.catalogIds || []), ...benchmark.catalogIds]),
        ],
      });
    }
    for (const observation of dataset.observations) {
      if (observations.has(observation.id))
        throw new Error(`Duplicate score observation: ${observation.id}`);
      observations.set(observation.id, observation);
    }
  }
  const merged = {
    models: [...models.values()],
    benchmarks: [...benchmarks.values()],
    sources: [...sources.values()],
    observations: [...observations.values()],
  };
  validateScoreRelationships(merged);
  return merged;
}
const merged = mergeScoreDatasets(bundles);
export const scoreSources = merged.sources.sort((a, b) =>
  (a.publishedAt || "").localeCompare(b.publishedAt || ""),
);
/*
 * A report can hold numbers for a model only its maker's partners can use
 * (publicModels.ts). The record keeps every number, so its counts stay whole,
 * and the model goes without its name: "Not public yet (Anthropic A)".
 * Whatever ranks, lists or offers models takes openModels and
 * openObservations instead, which leave it out.
 */
const heldIds = new Set<string>();
const letters = new Map<string, number>();
for (const model of merged.models) {
  if (!isHeld(model.id, model.name)) continue;
  heldIds.add(model.id);
  const nth = letters.get(model.provider) ?? 0;
  letters.set(model.provider, nth + 1);
  model.name = `Not public yet (${model.provider} ${String.fromCharCode(65 + nth)})`;
}
export const isHeldModel = (modelId: string) => heldIds.has(modelId);

export const frontierModels = merged.models.sort(
  (a, b) =>
    a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name),
);
export const frontierModelById = new Map(frontierModels.map((m) => [m.id, m]));
export const scoreObservations = merged.observations.map((o) =>
  heldIds.has(o.modelId) && o.reportedModelLabel
    ? { ...o, reportedModelLabel: frontierModelById.get(o.modelId)!.name }
    : o,
);
export const scoreBenchmarks = merged.benchmarks;
export const scoreSourceById = new Map(scoreSources.map((s) => [s.id, s]));
export const scoreBenchmarkById = new Map(
  scoreBenchmarks.map((b) => [b.id, b]),
);
export const openModels = frontierModels.filter((m) => !heldIds.has(m.id));
export const openObservations = scoreObservations.filter(
  (o) => !heldIds.has(o.modelId),
);

export const DAY = 86_400_000;
export const dateNumber = (date: string) =>
  isCalendarDate(date) ? Date.parse(`${date}T00:00:00Z`) / DAY : NaN;
export const dateString = (day: number) =>
  new Date(day * DAY).toISOString().slice(0, 10);
const validDates = scoreObservations
  .map((o) => o.date)
  .filter((d): d is string => Boolean(d) && Number.isFinite(dateNumber(d!)));
export const timelineMin = Math.min(
  ...validDates.map(dateNumber),
  dateNumber("2026-07-09"),
);
export const timelineMax = Math.max(
  ...validDates.map(dateNumber),
  dateNumber("2026-09-07"),
);
// Identity inks (docs/COSMIC.md, data palettes): the company's own family of
// cream, sand, copper and clay. Each stays clear of the ember chrome and of
// the cream cursor, each clears 4.5:1 on every surface, and every chart that
// colours by provider also prints the name, so no reader has to tell two
// shades apart. tests/domain-colours.test.ts checks all of it. Frontier
// Pulse keeps its own copy of this map in public/continuum/integration.js.
export const providerColor = (provider: string) =>
  ({
    OpenAI: "#f8f0ed",
    Anthropic: "#bb6a51",
    Google: "#b5853f",
    DeepSeek: "#c4ad93",
    "Moonshot AI": "#dbb8ab",
    Moonshot: "#dbb8ab",
    Meta: "#aca4a2",
    Alibaba: "#bd6c01",
    Zhipu: "#b47a53",
    "Z.ai": "#b47a53",
    NVIDIA: "#a27c71",
    Mistral: "#d5cdca",
    "Mistral AI": "#d5cdca",
    xAI: "#efdac2",
    SpaceXAI: "#efdac2",
    MiniMax: "#bb8271",
    "Thinking Machines Lab": "#847f7a",
    Xiaomi: "#b49873",
    Tencent: "#98918d",
  })[provider] ||
  ["#b49873", "#beb8b3", "#ddc7ab", "#9d7b4d"][
    [...provider].reduce((a, c) => a + c.charCodeAt(0), 0) % 4
  ];
export function observationsInWindow(
  start: number,
  end: number,
  items = scoreObservations,
) {
  return items.filter(
    (o) =>
      o.date !== null &&
      Number.isFinite(dateNumber(o.date)) &&
      dateNumber(o.date) >= start &&
      dateNumber(o.date) <= end,
  );
}
export function observationsFor(modelId: string, items = scoreObservations) {
  return items.filter((o) => o.modelId === modelId);
}
export function scoreCsv(items: ScoreObservation[]) {
  const cell = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) return `"${v}"`;
    const s = String(v ?? "");
    return `"${(/^[\s\u0000-\u001f]*[=+@-]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
  };
  return [
    [
      "model",
      "provider",
      "benchmark",
      "value",
      "unit",
      "direction",
      "published",
      "source",
      "conditions",
      "reported_value",
      "reported_model_label",
    ],
    ...items.map((o) => [
      frontierModelById.get(o.modelId)?.name,
      frontierModelById.get(o.modelId)?.provider,
      scoreBenchmarkById.get(o.benchmarkId)?.name,
      o.value,
      scoreBenchmarkById.get(o.benchmarkId)?.unit,
      scoreBenchmarkById.get(o.benchmarkId)?.direction,
      o.date,
      scoreSourceById.get(o.sourceId)?.url,
      o.conditions,
      o.displayValue,
      o.reportedModelLabel,
    ]),
  ]
    .map((r) => r.map(cell).join(","))
    .join("\r\n");
}
import {
  isCalendarDate,
  validateScoreDataset,
  validateScoreRelationships,
} from "./scoreContracts";
