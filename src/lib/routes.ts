/** Every dashboard workspace, as `?view=` names it. */
export const dashboardViews = [
  "dashboard",
  "continuum",
  "reviews",
  "frontier",
  "live",
  "observatory",
  "models",
  "monitor",
  "explore",
  "ontology",
  "releases",
  "sources",
  "evidence",
  "compare",
  "journal",
] as const;

export type View = (typeof dashboardViews)[number];

/**
 * The code each workspace renders beyond the dashboard bundle, as paths under
 * src/. lib/workspaces loads it on demand, and the build preloads the first
 * view's with the page (vite.config.ts). Explore is the dashboard bundle.
 */
export const viewModules = {
  dashboard: ["components/overview/Overview.tsx"],
  continuum: ["components/home/PulseGuide.tsx"],
  reviews: ["components/reviews/ReviewWorkspace.tsx"],
  frontier: ["components/frontier/FrontierLab.tsx"],
  live: ["components/live/LiveSources.tsx"],
  observatory: [
    "components/observatory/KineticObservatory.tsx",
    "components/observatory/EvidenceStrata.tsx",
  ],
  models: ["components/models/ModelWorkspace.tsx"],
  monitor: ["components/monitor/AgentMonitor.tsx"],
  explore: [],
  ontology: ["components/ReferenceViews.tsx"],
  releases: ["components/ComparisonView.tsx"],
  sources: ["components/ReferenceViews.tsx"],
  evidence: ["components/ReferenceViews.tsx"],
  compare: ["components/ComparisonView.tsx"],
  journal: ["components/journal/Journal.tsx"],
} as const satisfies Record<View, readonly string[]>;

export type ViewModule = (typeof viewModules)[View][number];

export function isView(value: string | null): value is View {
  return (dashboardViews as readonly string[]).includes(value ?? "");
}

/**
 * `/dashboard` and any `?view=` workspace open the dashboard; everything else
 * is Frontier Pulse, the story home.
 */
export function isDashboardLocation({
  pathname,
  search,
}: Pick<Location, "pathname" | "search">) {
  return (
    pathname.replace(/\/$/, "") === "/dashboard" ||
    isView(new URLSearchParams(search).get("view"))
  );
}
