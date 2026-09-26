import type { ScoreDataset } from "./modelScores";

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

function object(value: unknown, context: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid score data: ${context} must be an object`);
  return value as Record<string, unknown>;
}

function string(value: unknown, context: string, allowEmpty = false) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()))
    throw new Error(`Invalid score data: ${context} must be a string`);
}

function date(value: unknown, context: string) {
  if (value !== null && !isCalendarDate(value))
    throw new Error(`Invalid score date: ${context}`);
}

function httpUrl(value: unknown, context: string) {
  string(value, context);
  let url: URL;
  try {
    url = new URL(value as string);
  } catch {
    throw new Error(`Invalid score source URL: ${context}`);
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password)
    throw new Error(`Invalid score source URL: ${context}`);
}

function timestamp(value: unknown, context: string) {
  string(value, context);
  const text = value as string;
  if (!isCalendarDate(text.slice(0, 10)) || !Number.isFinite(Date.parse(text)))
    throw new Error(`Invalid score verification/retrieval date: ${context}`);
}

/** Validate JSON at ingestion; extra source provenance fields are preserved. */
export function validateScoreDataset(
  value: unknown,
  context = "bundle",
): asserts value is ScoreDataset {
  const dataset = object(value, context);
  for (const table of [
    "sources",
    "models",
    "benchmarks",
    "observations",
  ] as const) {
    const rows = dataset[table];
    if (!Array.isArray(rows))
      throw new Error(
        `Invalid score data: ${context}.${table} must be an array`,
      );
    const seen = new Set<string>();
    for (const [index, value] of rows.entries()) {
      const location = `${context}.${table}[${index}]`;
      const row = object(value, location);
      string(row.id, `${location}.id`);
      const id = row.id as string;
      if (seen.has(id))
        throw new Error(`Duplicate score ${table} identity: ${id}`);
      seen.add(id);
      if (table === "sources") {
        for (const key of ["name", "url", "retrievedAt", "kind"])
          string(row[key], `${location}.${key}`);
        string(row.notes, `${location}.notes`, true);
        date(row.publishedAt, `${location}.publishedAt`);
        httpUrl(row.url, `${location}.url`);
        timestamp(row.retrievedAt, `${location}.retrievedAt`);
      } else if (table === "models") {
        string(row.name, `${location}.name`);
        string(row.provider, `${location}.provider`);
        date(row.releasedAt, `${location}.releasedAt`);
        if (row.releaseSourceUrl !== undefined)
          httpUrl(row.releaseSourceUrl, `${location}.releaseSourceUrl`);
        if (row.verifiedAt !== undefined)
          timestamp(row.verifiedAt, `${location}.verifiedAt`);
      } else if (table === "benchmarks") {
        for (const key of ["name", "unit", "domain"])
          string(row[key], `${location}.${key}`);
        if (row.direction !== "higher" && row.direction !== "lower")
          throw new Error(`Invalid score direction: ${id}`);
        if (!Array.isArray(row.catalogIds))
          throw new Error(`Invalid score catalog references: ${id}`);
        for (const link of row.catalogIds)
          string(link, `${location}.catalogIds`);
      } else {
        for (const key of ["modelId", "benchmarkId", "sourceId"])
          string(row[key], `${location}.${key}`);
        for (const key of ["displayValue", "conditions"])
          string(row[key], `${location}.${key}`, true);
        date(row.date, `${location}.date`);
        if (
          row.value !== null &&
          (typeof row.value !== "number" || !Number.isFinite(row.value))
        )
          throw new Error(`Invalid numeric score: ${id}`);
      }
    }
  }
}

export function validateScoreRelationships(dataset: ScoreDataset) {
  const models = new Set(dataset.models.map((row) => row.id));
  const sources = new Map(dataset.sources.map((row) => [row.id, row]));
  const benchmarks = new Map(dataset.benchmarks.map((row) => [row.id, row]));
  for (const row of dataset.observations) {
    const source = sources.get(row.sourceId);
    const benchmark = benchmarks.get(row.benchmarkId);
    if (!models.has(row.modelId) || !source || !benchmark)
      throw new Error(`Unresolved score observation relationship: ${row.id}`);
    if (row.date !== source.publishedAt)
      throw new Error(
        `Score publication date conflicts with source: ${row.id}`,
      );
    if (
      benchmark.unit === "%" &&
      row.value !== null &&
      (row.value < 0 || row.value > 100)
    )
      throw new Error(`Score percentage outside declared scale: ${row.id}`);
  }
}
