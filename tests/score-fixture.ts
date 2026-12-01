import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ScoreDataset } from "../src/lib/modelScores";

// Read the committed payloads independently of the application loader.
const bundles: ScoreDataset[] = readdirSync(resolve("data/scores"))
  .filter((name) => name.endsWith(".json"))
  .map((name) =>
    JSON.parse(readFileSync(resolve("data/scores", name), "utf8")),
  );
export const fixtureObservations = bundles.flatMap(
  (bundle) => bundle.observations,
);
export const fixtureSources = [
  ...new Map(
    bundles
      .flatMap((bundle) => bundle.sources)
      .map((source) => [source.id, source]),
  ).values(),
];
export const fixtureModels = [
  ...new Map(
    bundles
      .flatMap((bundle) => bundle.models)
      .map((model) => [model.id, model]),
  ).values(),
];
export const fixtureNumeric = fixtureObservations.filter(
  (row) => row.value !== null,
).length;
export const fixtureMissing = fixtureObservations.length - fixtureNumeric;
export const fixtureTimelineEnd = [
  "2026-09-07",
  ...fixtureObservations.flatMap((row) => (row.date ? [row.date] : [])),
]
  .sort()
  .at(-1)!;
