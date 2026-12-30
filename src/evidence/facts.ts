/*
 * What the Evidence page draws: how each test was checked, where one number
 * comes from, which tests have a score at all, and what could not be got.
 * Every count is taken from the records themselves.
 */
import { atlas, benchmarks } from "../lib/catalog";
import { openObservations, scoreBenchmarks } from "../lib/modelScores";
import {
  dayOf,
  dayWords,
  readAt,
  recent,
  shortName,
  tests,
} from "../space/data";
import type { SpaceModel, SpaceTest } from "../space/data";

/* ---- How sure ------------------------------------------------------------- */
export interface Proof {
  id: string;
  word: string;
  /** The same in one short word, for the key. */
  short: string;
  ink: string;
  /** Nothing public was found: its cell stays empty. */
  empty?: boolean;
}
/** The surest first. */
export const proofs: readonly Proof[] = [
  {
    id: "page-retrieved",
    word: "We opened its page",
    short: "Opened",
    ink: "#f26a1b",
  },
  {
    id: "search-indexed-primary",
    word: "Found by a search, page not opened",
    short: "Found",
    ink: "#338ced",
  },
  {
    id: "source-linked",
    word: "Another page links to it",
    short: "Linked",
    ink: "#5fdcc0",
  },
  {
    id: "report-only",
    word: "Only a report names it",
    short: "Only named",
    ink: "#8f867f",
    empty: true,
  },
];
export const proofOf = (item: (typeof benchmarks)[number]) =>
  Math.max(
    0,
    proofs.findIndex(({ id }) => id === item.verification_status),
  );
/** All tests, the surest first; a cell's number is its place here. */
export const checked = benchmarks
  .map((item) => ({ item, proof: proofOf(item) }))
  .sort((a, b) => a.proof - b.proof);
export const proofCounts = proofs.map(
  (_, i) => checked.filter(({ proof }) => proof === i).length,
);

/* ---- Which have a score ---------------------------------------------------- */
const listed = new Set(benchmarks.map(({ id }) => id));
/** A report writes its name. */
export const named = new Set(
  atlas.crosswalk
    .map(({ catalog_id }) => catalog_id)
    .filter((id) => listed.has(id)),
);
const measured = new Set(openObservations.map((row) => row.benchmarkId));
/** A number of ours is on it. */
export const scored = new Set(
  scoreBenchmarks
    .filter(({ id }) => measured.has(id))
    .flatMap(({ catalogIds }) => catalogIds)
    .filter((id) => listed.has(id)),
);
export const reports = atlas.releases.length;
/** Each test stands in one of them. */
export const heaps = [
  {
    word: "In no report",
    has: (id: string) => !named.has(id) && !scored.has(id),
  },
  {
    word: "Named, no score",
    has: (id: string) => named.has(id) && !scored.has(id),
  },
  { word: "Has a score", has: (id: string) => scored.has(id) },
].map((heap) => ({
  word: heap.word,
  marks: checked.flatMap(({ item }, i) => (heap.has(item.id) ? [i] : [])),
}));

/* ---- One number, followed to where it was measured ------------------------- */
export interface Trail {
  model: SpaceModel;
  test: SpaceTest;
  value: string;
  stops: { what: string; is: string; more?: string }[];
}
const EFFORT: Record<string, string> = {
  max: "As hard as it can think",
  xhigh: "Thinking very hard",
  high: "Thinking hard",
  medium: "Thinking a little",
  low: "Thinking briefly",
  none: "Without thinking first",
};
/** The newest models, each with another test than the one before. */
export const trails: Trail[] = [...recent].reverse().flatMap((model, turn) => {
  const has = tests.filter(({ id }) => model.scores[id]);
  if (!has.length) return [];
  const test = has[(turn * 3) % has.length];
  const [score, error, setting] = model.scores[test.id]!;
  const value = `${Math.round(score)}%`;
  return [
    {
      ...{ model, test, value },
      stops: [
        { what: "The number", is: value, more: shortName(model.name) },
        { what: "The test", is: test.name, more: test.what },
        {
          what: "How it ran",
          is: EFFORT[setting] ?? "At its usual setting",
          more: error
            ? `Give or take ${error} points`
            : "The maker's setting “" + setting + "”",
        },
        {
          what: "Who ran it",
          is: "Epoch AI",
          more: `Not ${model.maker}`,
        },
        {
          what: "When we read it",
          is: dayWords(dayOf(readAt)),
          more: "The page is open to all",
        },
      ],
    },
  ];
});

/* ---- What could not be got -------------------------------------------------- */
export interface Limit {
  /** How the catalog's own sentence begins. */
  start: string;
  short: string;
  line: string;
  why: 0 | 1 | 2;
}
export const whys = [
  { word: "Would not open", ink: "#338ced" },
  { word: "Not done here", ink: "#f26a1b" },
  { word: "Can mislead", ink: "#e24d8b" },
] as const;
/** The catalog's twelve limits in plain words; its own stand under "in full". */
export const limits: readonly Limit[] = [
  {
    start: "The complete Claude",
    short: "Claude's full card",
    line: "The PDF for Claude Fable 5.1 would not open. We kept its chart and notes.",
    why: 0,
  },
  {
    start: "The main Gemini",
    short: "Gemini's chart",
    line: "The main chart for Gemini 3.8 Flash did not load. We kept the names in the text.",
    why: 0,
  },
  {
    start: "Qwen3.8-Max",
    short: "Qwen's test list",
    line: "Qwen3.8-Max is there, but its list of tests could not be read reliably.",
    why: 0,
  },
  {
    start: "DeepSeek V4 Flash",
    short: "DeepSeek's picture",
    line: "The picture with DeepSeek V4 Flash's scores could not be read reliably.",
    why: 0,
  },
  {
    start: "Inkling-Small",
    short: "Two release days",
    line: "Inkling-Small and GLM-5.3 have no clear first day, so we left it empty.",
    why: 0,
  },
  {
    start: "Snapshot",
    short: "Not a live board",
    line: "The list of tests is from one day. It does not change by itself.",
    why: 1,
  },
  {
    start: "Every Eval Ever",
    short: "Big registries",
    line: "Every Eval Ever, MTEB, HELM and OpenCompass were not taken in whole.",
    why: 1,
  },
  {
    start: "Source status",
    short: "Not run again",
    line: "Opening a test's page is not the same as running the test again.",
    why: 1,
  },
  {
    start: "No frontier model",
    short: "No model was run",
    line: "The list of tests has no scores of its own and names no winner.",
    why: 1,
  },
  {
    start: "Internal/provider",
    short: "Makers' own tests",
    line: "A test only its maker has gets no link. We never make one up.",
    why: 2,
  },
  {
    start: "Family-level",
    short: "Same name, not same test",
    line: "Two tests of one name can differ in version, tools or scoring.",
    why: 2,
  },
  {
    start: "Source pages",
    short: "Pages change",
    line: "A page can change after we read it. We keep its address and the day.",
    why: 2,
  },
];
/** The catalog's own words for one of them. */
export const inFull = ({ start }: Limit) =>
  atlas.limitations.find((line) => line.startsWith(start)) ?? "";
