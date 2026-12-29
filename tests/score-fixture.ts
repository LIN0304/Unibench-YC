import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ScoreDataset } from "../src/lib/modelScores";

// Read the committed payloads independently of the application loader.
const bundles: ScoreDataset[] = readdirSync(resolve("data/scores"))
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(resolve("data/scores", name), "utf8")));
export const fixtureObservations = bundles.flatMap((bundle) => bundle.observations);
export const fixtureSources = [...new Map(bundles.flatMap((bundle) => bundle.sources).map((source) => [source.id, source])).values()];
export const fixtureModels = [...new Map(bundles.flatMap((bundle) => bundle.models).map((model) => [model.id, model])).values()];
export const fixtureNumeric = fixtureObservations.filter((row) => row.value !== null).length;
export const fixtureMissing = fixtureObservations.length - fixtureNumeric;
export const fixtureTimelineEnd = ["2026-09-07", ...fixtureObservations.flatMap((row) => row.date ? [row.date] : [])].sort().at(-1)!;

// Models nobody outside can use (data/availability/held.json): their numbers
// stay in the record, and no list, ranking or card offers them.
const plainModel = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]+/g, "");
const heldNames = new Set<string>(
  JSON.parse(readFileSync(resolve("data/availability/held.json"), "utf8"))
    .held.flatMap((one: { name: string; ids: string[] }) => [one.name, ...one.ids].map(plainModel)),
);
export const fixtureHeld = new Set(
  fixtureModels.filter((model) => heldNames.has(plainModel(model.name)) || heldNames.has(plainModel(model.id))).map((model) => model.id),
);
export const fixtureOpenModels = fixtureModels.filter((model) => !fixtureHeld.has(model.id));
export const fixtureOpenObservations = fixtureObservations.filter((row) => !fixtureHeld.has(row.modelId));
/** A registry entry the site lists. */
export const isOpenRelease = (entry: { id: string; name: string }) =>
  !heldNames.has(plainModel(entry.id)) && !heldNames.has(plainModel(entry.name));
