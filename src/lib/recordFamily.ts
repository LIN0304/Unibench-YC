import recordFamilies from "../../data/benchmarks/record-families.json";

/**
 * Which benchmark family a catalog record belongs to, for the views that are
 * loaded on every page (the catalog inspector, Benchmark intelligence).
 *
 * It reads only the small generated map `data/benchmarks/record-families.json`
 * (`{recordId: [familyId, label]}`, written and `--check`ed by
 * scripts/build-benchmark-families.py). The full family graph,
 * `benchmarkGraph.ts`, is loaded only by the Benchmark graph view and the
 * command palette through dynamic `import()` (SPEC §4.2), so a page that only
 * needs a record's family never pulls the derivation into its bundle.
 *
 * Frozen after wave 1 of the cosmic redesign: later units read it, none edit it.
 */

export interface RecordFamily {
  familyId: string;
  label: string;
}

const map = recordFamilies as unknown as Record<string, [string, string]>;

/** The family of one catalog record, or null when the id is unknown. */
export function familyOfRecord(recordId: string): RecordFamily | null {
  const entry = map[recordId];
  return entry ? { familyId: entry[0], label: entry[1] } : null;
}

/** Every catalog record id of one family, in id order. */
export function recordsOfFamily(familyId: string): string[] {
  return Object.keys(map)
    .filter((id) => map[id][0] === familyId)
    .sort();
}
