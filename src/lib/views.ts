/** The dashboard's pages, by the name `?view=` gives them. */
export const viewIds = [
  "dashboard",
  "continuum",
  "reviews",
  "frontier",
  "launches",
  "board",
  "live",
  "observatory",
  "space",
  "since",
  "models",
  "monitor",
  "router",
  "explore",
  "lineage",
  "ontology",
  "releases",
  "sources",
  "evidence",
  "compare",
  "journal",
  // A Model Card is a view without a rail entry of its own.
  "model",
] as const;
export type View = (typeof viewIds)[number];
