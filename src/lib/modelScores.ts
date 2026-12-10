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
export const frontierModels = merged.models.sort(
  (a, b) =>
    a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name),
);
export const scoreObservations = merged.observations;
export const scoreBenchmarks = merged.benchmarks;
export const scoreSourceById = new Map(scoreSources.map((s) => [s.id, s]));
export const frontierModelById = new Map(frontierModels.map((m) => [m.id, m]));
export const scoreBenchmarkById = new Map(
  scoreBenchmarks.map((b) => [b.id, b]),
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
// Identity inks on the ember ground (docs/COSMIC.md, data palettes). Each
// is ΔE 15 or 30° of hue from every chrome stop (ember, flare, gold,
// ember text) and from the cream cursor, which marks only the current
// place, selection and primary action; each clears 4.5:1 on every surface;
// and every chart that colours by provider also prints the name. Mistral
// (was #f0d368, ΔE 4.7 from the cursor) and Xiaomi (was #c6a93b, ΔE 9.9
// from gold) were retuned, and Tencent gained a key of its own.
// tests/domain-colours.test.ts checks all of it. Frontier Pulse keeps its
// own copy of this map in public/continuum/integration.js until its
// restyle (U18).
export const providerColor = (provider: string) =>
  ({
    OpenAI: "#99eab5",
    Anthropic: "#fec7ba",
    Google: "#8ebaf3",
    DeepSeek: "#9aa8f5",
    "Moonshot AI": "#c2b0f2",
    Moonshot: "#c2b0f2",
    Meta: "#80bcd3",
    Alibaba: "#d5abd8",
    Zhipu: "#c1d394",
    "Z.ai": "#c1d394",
    NVIDIA: "#b1d788",
    Mistral: "#f5a3c7",
    "Mistral AI": "#f5a3c7",
    xAI: "#b4c0cd",
    SpaceXAI: "#b4c0cd",
    MiniMax: "#dfaaaa",
    "Thinking Machines Lab": "#abcfdb",
    Xiaomi: "#6fd4d4",
    Tencent: "#6aa5e0",
  })[provider] ||
  ["#a3b5d9", "#c3afd7", "#bdd09d", "#d5b7a0"][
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
