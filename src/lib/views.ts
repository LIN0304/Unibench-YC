/** The dashboard's pages, by the name `?view=` gives them. */
export const viewIds = [
  "dashboard",
  "continuum",
  "reviews",
  "frontier",
  "launches",
  "live",
  "observatory",
  "space",
  "since",
  "models",
  "monitor",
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
