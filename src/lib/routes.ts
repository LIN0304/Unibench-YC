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
