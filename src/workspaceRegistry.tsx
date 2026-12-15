import type { ReactNode } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpRight,
  Atom,
  BookOpenText,
  Database,
  GitCompareArrows,
  House,
  Layers3,
  LayoutDashboard,
  Network,
  Orbit,
  Radio,
  Scan,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import releaseRegistry from "../data/frontier/registry.json";
import { capabilityCount } from "./data/ontology";
import { scoreSources } from "./lib/modelScores";
import { dashboardViews } from "./lib/routes";
import type { View } from "./lib/routes";

/** What the dashboard shell offers a workspace's header buttons and badge. */
export interface Shell {
  /** Opens another workspace. */
  go: (view: View) => void;
  /** Opens the dialog that exports the current catalog cohort. */
  openExport: () => void;
  /** Catalog records selected for comparison. */
  compareCount: number;
}

/** The topbar's status pill: a label, then its value in bold. */
export interface Status {
  label: string;
  value: string;
}

/**
 * One dashboard workspace as the shell presents it: navigation, heading,
 * topbar and page chrome. Its code lives elsewhere: the id and the modules it
 * loads in lib/routes, their loaders in lib/workspaces, and where it mounts in
 * App. docs/EXTENDING.md walks through adding one.
 */
export interface Workspace {
  /** Navigation label, page heading and tab title. */
  label: string;
  icon: LucideIcon;
  /** What the workspace is for, beneath its heading. */
  description: string;
  /**
   * "catalog" workspaces keep the ontology sidebar and the selected record
   * (`?selected=`); "instrument" workspaces take the full width and drop it.
   */
  layout: "catalog" | "instrument";
  /** Whether the comparison tray shows while the workspace is open. */
  compareTray: boolean;
  /** Topbar status. Default: the score snapshot (instrument) or the catalog's. */
  status?: Status;
  /** Header buttons. Default: Export data and Compare. */
  actions?: (shell: Shell) => ReactNode;
  /** An extra class on `<main>`, for styles that span the workspace. */
  pageClass?: string;
  /** Stays mounted, hidden, after the first visit, so its state survives. */
  keepAlive?: boolean;
  /** The workspace renders its own heading; the shell's page header is left out. */
  ownHeading?: boolean;
  /** A count on its tab. */
  tabCount?: number;
  /** A count on its rail button, shown when above zero. */
  badge?: (shell: Shell) => number;
}

const latestScoreRetrieval = [...scoreSources]
  .map((source) => source.retrievedAt.slice(0, 10))
  .sort()
  .at(-1);
const scoreSnapshot: Status = {
  label: "Snapshot",
  value: `Through ${latestScoreRetrieval}`,
};
const catalogSnapshot: Status = { label: "Snapshot", value: "Sep 6, 2026" };

const catalogActions = ({ go, openExport, compareCount }: Shell) => (
  <>
    <button className="button" onClick={() => openExport()}>
      <ArrowDownToLine size={14} /> Export data
    </button>
    <button className="button primary" onClick={() => go("compare")}>
      <GitCompareArrows size={14} /> Compare{" "}
      <span className="button-count">{compareCount}</span>
    </button>
  </>
);
const modelActions = ({ go }: Shell) => (
  <>
    <button className="button" onClick={() => go("models")}>
      <Orbit size={16} /> Compare models
    </button>
    <button className="button primary" onClick={() => go("monitor")}>
      <Workflow size={16} /> Plan a task
    </button>
  </>
);

/** Every workspace, by id. The compiler asks for an entry for each new view. */
export const workspaceRegistry: Record<View, Workspace> = {
  dashboard: {
    label: "Overview",
    icon: LayoutDashboard,
    description:
      "The newest results, every source report and where the catalog's coverage sits — all from the local snapshot.",
    layout: "instrument",
    compareTray: false,
    actions: modelActions,
    pageClass: "instrument-page",
  },
  continuum: {
    label: "Pulse studio",
    icon: House,
    description:
      "Frontier Pulse inside the dashboard: the same story, scanner and notebook, next to your workspaces.",
    layout: "instrument",
    compareTray: false,
    status: { label: "Connected story", value: "Local workspace" },
  },
  reviews: {
    label: "Benchmark intelligence",
    icon: ShieldCheck,
    description: "Versioned evidence. Scoped reviews. Inspectable decisions.",
    layout: "instrument",
    compareTray: true,
    status: { label: "Version-scoped reviews", value: "Source-linked" },
    actions: () => (
      <a className="button" href="/dashboard?view=live&sourceKind=review">
        <Radio size={16} /> Review source checks <ArrowUpRight size={16} />
      </a>
    ),
  },
  frontier: {
    label: "Frontier lab",
    icon: Atom,
    description:
      "Discover releases. Trace their evidence. Test your assumptions.",
    layout: "instrument",
    compareTray: false,
    status: {
      label: "Registry updated",
      value: releaseRegistry.verifiedAt.slice(0, 10),
    },
    actions: ({ go }) => (
      <button className="button" onClick={() => go("live")}>
        <Radio size={16} /> Fetch official data <ArrowUpRight size={16} />
      </button>
    ),
    pageClass: "frontier-page",
    keepAlive: true,
  },
  live: {
    label: "Fetch & pricing",
    icon: Radio,
    description:
      "Fixed official sources. Transparent pricing. Observable updates.",
    layout: "instrument",
    compareTray: false,
    status: { label: "Official source paths", value: "Local fetch" },
    actions: ({ go }) => (
      <button className="button" onClick={() => go("frontier")}>
        <Atom size={16} /> Explore releases
      </button>
    ),
  },
  observatory: {
    label: "Observatory",
    icon: Scan,
    description:
      "Every catalog record in motion, and every acquired score cell in publication order.",
    layout: "instrument",
    compareTray: true,
    actions: modelActions,
    pageClass: "instrument-page",
  },
  models: {
    label: "Model scores",
    icon: Orbit,
    description: "Track the frontier. Compare results. Inspect the evidence.",
    layout: "instrument",
    compareTray: false,
    actions: ({ go }) => (
      <button className="button" onClick={() => go("explore")}>
        <Network size={16} /> Benchmark atlas <ArrowUpRight size={15} />
      </button>
    ),
  },
  monitor: {
    label: "Agent monitor",
    icon: Workflow,
    description: "Plan the work. Inspect the route. Rehearse every dependency.",
    layout: "instrument",
    compareTray: false,
    status: { label: "Local simulation", value: "No executor" },
    actions: ({ go }) => (
      <button className="button" onClick={() => go("models")}>
        <Orbit size={16} /> Inspect model evidence
      </button>
    ),
    pageClass: "instrument-page",
    keepAlive: true,
  },
  explore: {
    label: "Benchmark catalog",
    icon: Network,
    description:
      "Navigate the benchmarks behind the models. Discover capabilities, trace the evidence, and compare what gets measured.",
    layout: "catalog",
    compareTray: true,
  },
  ontology: {
    label: "Ontology",
    icon: Layers3,
    description:
      "Explore a detailed, faceted ontology. Follow a capability into the exact benchmark records that evaluate it.",
    layout: "catalog",
    compareTray: true,
    tabCount: capabilityCount,
  },
  releases: {
    label: "Report coverage",
    icon: Activity,
    description:
      "Compare benchmark coverage across model reports. Keep the evaluation conditions attached to every mention.",
    layout: "catalog",
    compareTray: true,
  },
  sources: {
    label: "Sources",
    icon: Database,
    description:
      "Explore the primary references, benchmark hubs, and evaluation frameworks behind the catalog.",
    layout: "catalog",
    compareTray: true,
  },
  evidence: {
    label: "Evidence",
    icon: ShieldCheck,
    description:
      "Understand the source snapshot, classification methodology, and boundaries of every comparison.",
    layout: "catalog",
    compareTray: true,
  },
  compare: {
    label: "Comparison lab",
    icon: GitCompareArrows,
    description:
      "Compare selected benchmark records across capability, evidence, identity, and report coverage.",
    layout: "catalog",
    compareTray: false,
    actions: ({ go }) => (
      <button className="button primary" onClick={() => go("explore")}>
        <Network size={16} /> Add benchmarks <ArrowUpRight size={15} />
      </button>
    ),
    badge: ({ compareCount }) => compareCount,
  },
  journal: {
    label: "Journal",
    icon: BookOpenText,
    description:
      "Essays, a release roundup and a digest for every imported report.",
    layout: "instrument",
    compareTray: true,
    ownHeading: true,
  },
};

/** Every workspace in tab and palette order, with its id. */
export const workspaceList = dashboardViews.map((id) => ({
  id,
  ...workspaceRegistry[id],
}));

/**
 * The navigation's sections, in rail order. Each workspace belongs to exactly
 * one (tests/workspace-registry.test.ts checks).
 */
export const workspaceGroups: readonly {
  label: string;
  ids: readonly View[];
}[] = [
  {
    label: "Discover",
    ids: ["dashboard", "continuum", "frontier", "observatory", "models"],
  },
  {
    label: "Research",
    ids: ["reviews", "explore", "compare", "ontology", "releases"],
  },
  { label: "Operations", ids: ["live", "monitor", "sources", "evidence"] },
  { label: "Learn", ids: ["journal"] },
];

/** A workspace's navigation section. */
export const groupOf = (view: View) =>
  workspaceGroups.find((group) => group.ids.includes(view))?.label ||
  "Workspace";

/** The topbar status while `view` is open. */
export const statusOf = (view: View): Status => {
  const workspace = workspaceRegistry[view];
  return (
    workspace.status ??
    (workspace.layout === "instrument" ? scoreSnapshot : catalogSnapshot)
  );
};

/** The header buttons while `view` is open. */
export const actionsOf = (view: View, shell: Shell) =>
  (workspaceRegistry[view].actions ?? catalogActions)(shell);
