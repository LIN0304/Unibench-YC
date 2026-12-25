/*
 * The simple version of a page: which story it tells, and where each of its
 * squares, names and links leads. Loaded only when a reader is on "Simple".
 *
 * To add a page: write a hook that returns its cells and steps from the
 * snapshot, using the figures in figures.ts, and list it below.
 * tests/story.test.ts then holds it to the word limits, to real destinations
 * and to a stage that no square or name leaves.
 */
import type { RefObject } from "react";
import { byId } from "../lib/catalog";
import {
  useCompare,
  useFrontier,
  useModelCard,
  useModels,
  useOverview,
} from "./results";
import {
  useEvidence,
  useExplore,
  useObservatory,
  useOntology,
  useReleases,
  useReviews,
  useSources,
} from "./catalog";
import { useLineage } from "./graph";
import { useJournal, useLaunches, useLive, useMonitor } from "./operations";
import { Stage } from "./Stage";
import type { Story, StoryGo } from "./types";
import "../quiet-shell.css";
import "./story.css";

interface StoryDoors {
  /** The same or another page: calm, or with everything on it. */
  page: (view: string, depth?: "full", params?: Record<string, string>) => void;
  model: (id: string) => void;
  report: (id: string, test?: string, model?: string) => void;
  post: (slug: string) => void;
  record: (id: string) => void;
  domain: (id: string) => void;
  hub: (name: string) => void;
}

interface Props {
  view: string;
  model: string;
  compared: readonly string[];
  titleRef: RefObject<HTMLHeadingElement | null>;
  doors: StoryDoors;
}

/** One component per page, so each keeps its own state and hooks. */
const pages: Record<string, (props: Props) => Story> = {
  dashboard: useOverview,
  frontier: useFrontier,
  launches: useLaunches,
  observatory: useObservatory,
  models: useModels,
  model: ({ model }) => useModelCard(model),
  reviews: useReviews,
  explore: useExplore,
  lineage: useLineage,
  compare: ({ compared }) => useCompare(compared),
  ontology: useOntology,
  releases: useReleases,
  live: useLive,
  monitor: useMonitor,
  sources: useSources,
  evidence: useEvidence,
  journal: useJournal,
};

function Page(props: Props) {
  const story = pages[props.view](props);
  const { doors, view } = props;
  const open = (go: StoryGo) => {
    if (go.to === "everything") doors.page(go.view ?? view, "full", go.params);
    else if (go.to === "page") doors.page(go.view);
    else if (go.to === "model") doors.model(go.id);
    else if (go.to === "report") doors.report(go.id, go.test, go.model);
    else if (go.to === "post") doors.post(go.slug);
    else if (go.to === "record") {
      if (byId.has(go.id)) doors.record(go.id);
    } else if (go.to === "domain") doors.domain(go.id);
    else if (go.to === "hub") doors.hub(go.name);
    else if (/^https:\/\//.test(go.url))
      window.open(go.url, "_blank", "noopener,noreferrer");
  };
  return <Stage story={story} titleRef={props.titleRef} open={open} />;
}

export default function StoryPage(props: Props) {
  return <Page key={`${props.view}:${props.model}`} {...props} />;
}
