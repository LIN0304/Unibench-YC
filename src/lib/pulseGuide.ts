import type { FigureDestination, FigureView } from "./journalFigures";

/**
 * Pulse studio's chapter guide: what each chapter shows, how to read it, the
 * live figures behind it, one-click things to try in the story, and where to
 * read and work further. Every sentence describes the story as it renders;
 * numbers come from live figures, never from this file.
 */

/** Story tools the guide may open (the journal's own dialog kinds). */
export type PulseTool =
  | "frontier"
  | "notebook"
  | "search"
  | "ledger"
  | "sources"
  | "paired"
  | "inspect";

/** Named story controls the guide may press; integration.js maps each to one fixed control. */
export type PulseControl =
  | "lens-sphere"
  | "origins-landscape"
  | "absence-missing"
  | "absence-numeric"
  | "context-scanner"
  | "compare-spectrum"
  | "compare-distribution"
  | "lineage-follow"
  | "workflow-play"
  | "workflow-break"
  | "scenario-lean"
  | "scenario-redundant";

export type PulseAction =
  | { tool: PulseTool; press?: never }
  | { press: PulseControl; tool?: never };

export interface ChapterGuide {
  /** Chapter index, 0–7. */
  act: number;
  summary: string;
  read: string[];
  /** Live figure keys (journalFigures). */
  figures: string[];
  tryThis: { label: string; action: PulseAction }[];
  /** Journal post slugs. */
  articles: string[];
  /**
   * Where the chapter continues in the dashboard, as the chapter heading's
   * own link does: `scope` carries the story's report or cell along.
   */
  workspace: {
    label: string;
    view: FigureView;
    name: string;
    scope?: "report" | "ledger" | "cell";
  };
}

export const chapterGuides: ChapterGuide[] = [
  {
    act: 0,
    summary:
      "Every mark is one original score cell from the snapshot. The field maps what was recorded; it does not rank models.",
    read: [
      "Lenses rearrange the marks. The arrangement is schematic, not a measure of capability.",
      "The rail lists the newest verified releases, each with its evidence cells or ‘registry only’.",
      "A provider chip selects one of that provider’s cells, in the current report when it has one.",
    ],
    figures: ["observations", "reports", "releases"],
    tryThis: [
      { label: "Switch to the Sphere lens", action: { press: "lens-sphere" } },
      { label: "Open the frontier registry", action: { tool: "frontier" } },
      { label: "Find evidence", action: { tool: "search" } },
    ],
    articles: [
      "the-field-chapter",
      "a-guided-tour-of-frontier-pulse",
      "a-glossary-of-the-evidence",
      "start-here",
    ],
    workspace: {
      label: "Open the Overview",
      view: "dashboard",
      name: "Overview",
    },
  },
  {
    act: 1,
    summary:
      "One column per source report, one honeycomb cell per original score. Every value starts in a publication, so the story starts with the publications.",
    read: [
      "A column’s height is the number of original cells captured from its report.",
      "Choose a report to follow its cells through the rest of the story.",
      "The coverage landscape places each report by how many model configurations and evaluations it covers.",
    ],
    figures: ["reports", "dated-reports", "observations"],
    tryThis: [
      {
        label: "Show the coverage landscape",
        action: { press: "origins-landscape" },
      },
      { label: "Browse every source report", action: { tool: "sources" } },
    ],
    articles: [
      "the-origins-chapter",
      "how-to-read-a-benchmark-score",
      "frontier-release-roundup",
    ],
    workspace: {
      label: "Open this report in Model scores",
      view: "models",
      name: "Model scores",
      scope: "ledger",
    },
  },
  {
    act: 2,
    summary:
      "Some cells carry a number; the rest record that a report printed none. Both are evidence, and neither is a zero.",
    read: [
      "Numeric cells fill the left field; original cells without a number fill the right.",
      "The kind filter highlights numeric or nonnumeric cells and dims the rest.",
      "Combinations no report captured stay separate and are never filled in.",
    ],
    figures: ["numeric", "missing"],
    tryThis: [
      {
        label: "Highlight nonnumeric cells",
        action: { press: "absence-missing" },
      },
      {
        label: "Highlight numeric cells",
        action: { press: "absence-numeric" },
      },
    ],
    articles: ["the-absence-chapter", "missing-is-a-value"],
    workspace: {
      label: "Open coverage in the Observatory",
      view: "observatory",
      name: "Observatory",
    },
  },
  {
    act: 3,
    summary:
      "One report’s original matrix: models across, evaluations down, and every cell with its source, configuration and conditions.",
    read: [
      "Cell tint compares values within a row only, never across evaluations.",
      "Select a cell to make it the story’s selected evidence.",
      "The protocol scanner compares two cells’ recorded fields before you compare their numbers.",
    ],
    figures: ["models", "evaluations"],
    tryThis: [
      {
        label: "Open the protocol scanner",
        action: { press: "context-scanner" },
      },
      { label: "Inspect the selected cell", action: { tool: "inspect" } },
      { label: "Open the exact ledger", action: { tool: "ledger" } },
    ],
    articles: ["the-context-chapter", "how-to-read-a-benchmark-score"],
    workspace: {
      label: "Open this cell in Model scores",
      view: "models",
      name: "Model scores",
      scope: "cell",
    },
  },
  {
    act: 4,
    summary:
      "One evaluation, original values, three views. The facts stay fixed while the view changes.",
    read: [
      "Bars keep every value on the evaluation’s own scale and unit.",
      "Spectrum places the values on one line; Distribution groups them into bins.",
      "Pair two evaluations to see how the same models fare on both.",
    ],
    figures: ["evaluations", "lower-better", "units"],
    tryThis: [
      { label: "Draw it as a spectrum", action: { press: "compare-spectrum" } },
      {
        label: "Draw it as a distribution",
        action: { press: "compare-distribution" },
      },
      { label: "Pair two evaluations", action: { tool: "paired" } },
    ],
    articles: ["the-compare-chapter", "never-average-across-benchmarks"],
    workspace: {
      label: "Compare in Model scores",
      view: "models",
      name: "Model scores",
      scope: "report",
    },
  },
  {
    act: 5,
    summary:
      "The selected cell traced back through four stages: publication, configuration, evaluation and the original value.",
    read: [
      "Open any stage to read its record.",
      "A capture hash identifies the page that was read; it does not reproduce the result.",
      "Values are publisher-reported, with their conditions attached.",
    ],
    figures: ["reports", "models", "evaluations"],
    tryThis: [
      { label: "Follow the evidence", action: { press: "lineage-follow" } },
      { label: "Inspect the selected cell", action: { tool: "inspect" } },
    ],
    articles: ["trace-a-number-to-its-source", "a-review-has-a-version"],
    workspace: {
      label: "Trace in the evidence ledger",
      view: "models",
      name: "Model scores",
      scope: "cell",
    },
  },
  {
    act: 6,
    summary:
      "A six-step task played as a local simulation. No model is called; the point is where authority sits.",
    read: [
      "Verify is the only independent step, and a failed gate blocks Commit.",
      "Select a stage to read its responsibility.",
      "The event trace records every simulated transition.",
    ],
    figures: [],
    tryThis: [
      { label: "Play the simulation", action: { press: "workflow-play" } },
      { label: "Break the verifier", action: { press: "workflow-break" } },
    ],
    articles: ["the-workflow-chapter"],
    workspace: {
      label: "Open Agent monitor",
      view: "monitor",
      name: "Agent monitor",
    },
  },
  {
    act: 7,
    summary:
      "A what-if over one report’s recorded scores: a score cutoff, the calls a plan needs, and its time and cost at your numbers.",
    read: [
      "The cutoff is a position within one cohort’s range, not a success probability.",
      "Calls, seconds and dollars are your assumptions multiplied out.",
      "Pin a baseline, change one input, and compare.",
    ],
    figures: ["prices-verified"],
    tryThis: [
      { label: "Try the Lean preset", action: { press: "scenario-lean" } },
      {
        label: "Try the Redundant preset",
        action: { press: "scenario-redundant" },
      },
      { label: "Open your notebook", action: { tool: "notebook" } },
    ],
    articles: ["what-a-scenario-can-tell-you", "what-an-api-price-tells-you"],
    workspace: {
      label: "Open Frontier lab",
      view: "frontier",
      name: "Frontier lab",
    },
  },
];

/** The dashboard place a chapter continues in, on the story's report or cell. */
export function workspaceFor(
  guide: ChapterGuide,
  place: { report: string | null; cell: string | null } | null,
): FigureDestination {
  const { view, name, scope } = guide.workspace;
  const report = place?.report;
  const cell = place?.cell;
  let params: Record<string, string> | undefined;
  if (scope === "ledger" && report)
    params = { scoreSource: report, scoreTab: "ledger" };
  else if (scope === "cell" && cell) params = { observation: cell };
  else if (scope && report) params = { scoreSource: report };
  return { view, label: name, ...(params ? { params } : {}) };
}
