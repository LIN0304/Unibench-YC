/*
 * What Report coverage can say about one report group, from that report's
 * own records.
 *
 * A report with no rows in the catalog crosswalk is not a report that
 * mentions zero benchmarks: its count is not known. So the state never comes
 * from a zero count alone. It comes from the report's crosswalk rows, then
 * from the score source of the same name: a page retrieved without a
 * benchmark table, a report whose cells are in Model scores but not in the
 * catalog's crosswalk, or neither. Every state that is not "captured" keeps
 * the report's own limitation text, verbatim, so the reader sees why.
 *
 * The rule is frozen for the views that read it (Report coverage owns this
 * file and adds its CSV and scope helpers; the reference views print the same
 * words in their evidence chain).
 */
import { atlas } from "./catalog";
import { formatDay } from "./modelCardLayout";
import { scoreObservations, scoreSources } from "./modelScores";

export type CaptureState =
  | { state: "captured" }
  | { state: "no-table"; words: string; limitation: string }
  | {
      state: "not-in-crosswalk";
      words: string;
      limitation: string;
      sourceId: string;
      cells: number;
    }
  | { state: "uncounted"; words: string; limitation: string };

// The snapshot is static, so each report's state is worked out once.
const known = new Map<string, CaptureState>();

/** From the release's own records, never from a zero count alone. */
export function releaseCaptureState(name: string): CaptureState {
  const cached = known.get(name);
  if (cached) return cached;
  const state = captureStateOf(name);
  known.set(name, state);
  return state;
}

function captureStateOf(name: string): CaptureState {
  // At least one crosswalk row: the report's benchmark names were captured.
  if (atlas.crosswalk.some((row) => row.release === name))
    return { state: "captured" };
  const limitation =
    atlas.releases.find((release) => release.name === name)?.limitations ?? "";
  // The score source is joined by its exact name, never by a fuzzy match.
  const source = scoreSources.find((item) => item.name === name);
  if (source?.status === "retrieved-no-scores")
    return {
      state: "no-table",
      words: "No benchmark table on the retrieved page",
      limitation,
    };
  const cells = source
    ? scoreObservations.filter((row) => row.sourceId === source.id).length
    : 0;
  if (source && cells > 0)
    return {
      state: "not-in-crosswalk",
      words: `Not in the ${formatDay(String(atlas.stats.snapshot_date))} catalog crosswalk · ${cells} cells in Model scores`,
      limitation,
      sourceId: source.id,
      cells,
    };
  return {
    state: "uncounted",
    words: "Not counted in the catalog crosswalk",
    limitation,
  };
}
