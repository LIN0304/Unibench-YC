import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { benchmarks, byId, domainFor } from "../src/lib/catalog";
import { benchmarkReviews, researchRecords } from "../src/lib/benchmarkReviews";
import { journalPosts } from "../src/lib/journal";
import { identityName } from "../src/lib/modelCardData";
import {
  frontierModels,
  scoreObservations,
  scoreSourceById,
} from "../src/lib/modelScores";
import { collectionTotals } from "../src/lib/overview";
import { recordsByDomain } from "../src/story/cells";
import {
  useEvidence,
  useExplore,
  useObservatory,
  useOntology,
  useReleases,
  useReviews,
  useSources,
} from "../src/story/catalog";
import { useLineage } from "../src/story/graph";
import type { Area, Figure } from "../src/story/figures";
import { useJournal, useLive, useMonitor } from "../src/story/operations";
import {
  useCompare,
  useFrontier,
  useModelCard,
  useModels,
  useOverview,
} from "../src/story/results";
import type { Story, StoryGo } from "../src/story/types";

/** A page's story as its first render tells it. */
function tell(hook: () => Story): Story {
  let story: Story | undefined;
  const Page = () => {
    story = hook();
    return null;
  };
  renderToStaticMarkup(createElement(Page));
  return story!;
}

const stories: Record<string, Story> = {
  dashboard: tell(useOverview),
  frontier: tell(useFrontier),
  observatory: tell(useObservatory),
  models: tell(useModels),
  reviews: tell(useReviews),
  explore: tell(useExplore),
  lineage: tell(useLineage),
  compare: tell(() => useCompare([])),
  ontology: tell(useOntology),
  releases: tell(useReleases),
  live: tell(useLive),
  monitor: tell(useMonitor),
  sources: tell(useSources),
  evidence: tell(useEvidence),
  journal: tell(useJournal),
};
for (const model of frontierModels)
  stories[`model ${model.id}`] = tell(() => useModelCard(model.id));

const area = (W: number, H: number, phone: boolean): Area => {
  const pad = phone ? 18 : 54;
  const y = phone ? 150 : 190;
  return { x: pad, y, w: W - pad * 2, h: H - y - 30, W, H, phone };
};
const stages = [
  area(1216, 838, false),
  area(820, 1100, false),
  area(390, 782, true),
  area(320, 506, true),
];
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
const placed = (figure: Figure) => {
  let n = 0;
  for (let i = 3; i < figure.spots.length; i += 4)
    if (figure.spots[i] > 0) n += 1;
  return n;
};

const places = new Set([
  ...Object.keys(stories),
  "launches",
  "continuum",
  "space",
]);
const posts = new Set(journalPosts.map((post) => post.slug));
const hubs = new Set(benchmarks.map((b) => b.source));
/** Why a link would lead nowhere, or nothing. */
function lost(go: StoryGo): string {
  const bad = (known: boolean) => (known ? "" : JSON.stringify(go));
  switch (go.to) {
    case "everything":
      return bad(!go.view || places.has(go.view));
    case "page":
      return bad(places.has(go.view));
    case "model":
      return bad(identityName(go.id) !== null);
    case "report":
      return bad(scoreSourceById.has(go.id));
    case "post":
      return bad(posts.has(go.slug));
    case "record":
      return bad(byId.has(go.id));
    case "domain":
      return bad(Boolean(domainFor(go.id)));
    case "hub":
      return bad(hubs.has(go.name));
    case "link":
      return bad(/^https:\/\//.test(go.url));
  }
}

describe("the simple pages", () => {
  it.each(Object.entries(stories))("%s says little", (page, story) => {
    expect(story.steps.length).toBeGreaterThan(0);
    // The front page has one more: the test run.
    expect(story.steps.length).toBeLessThanOrEqual(
      page === "dashboard" ? 5 : 4,
    );
    for (const step of story.steps) {
      expect(count(step.title), step.title).toBeLessThanOrEqual(7);
      expect(count(step.line), step.line).toBeLessThanOrEqual(26);
    }
    expect(story.next).toHaveLength(3);
    expect(story.everything).not.toBe("");
  });

  it.each(Object.entries(stories))(
    "%s keeps every square and name on its stage",
    (_, story) => {
      const n = story.cells.length;
      expect(n).toBeGreaterThan(0);
      for (const step of story.steps)
        for (const stage of stages) {
          const figure = step.draw(stage, n);
          const where = `${step.title} at ${stage.W}px`;
          expect(figure.spots.length, where).toBe(n * 4);
          expect(figure.spots.every(Number.isFinite), where).toBe(true);
          expect(placed(figure), where).toBeGreaterThan(0);
          for (const label of figure.labels) {
            const said = `${where}: ${label.text} ${label.value ?? ""}`;
            expect(label.x, said).toBeGreaterThanOrEqual(0);
            expect(label.x, said).toBeLessThanOrEqual(stage.W);
            expect(label.y, said).toBeGreaterThanOrEqual(0);
            expect(label.y, said).toBeLessThanOrEqual(stage.H);
            for (const index of label.members ?? [])
              expect(story.cells[index], said).toBeDefined();
          }
        }
    },
  );

  it.each(Object.entries(stories))(
    "%s names every square and leads somewhere real",
    (_, story) => {
      expect(story.cells.filter((c) => !c.name || !c.note)).toEqual([]);
      const goes = [
        ...story.cells.map((cell) => cell.go),
        ...story.next.map((door) => door.go),
        ...story.steps.map((step) => step.link?.go),
        ...story.steps.flatMap((step) =>
          step.draw(stages[0], story.cells.length).labels.map((l) => l.go),
        ),
      ].filter((go) => go !== undefined);
      expect(goes.map(lost).filter(Boolean)).toEqual([]);
    },
  );

  it("shows every record once: no sample, no invented square", () => {
    const cells = (page: string) => stories[page].cells;
    expect(cells("dashboard")).toHaveLength(scoreObservations.length);
    expect(cells("models")).toHaveLength(scoreObservations.length);
    for (const page of [
      "observatory",
      "explore",
      "lineage",
      "ontology",
      "sources",
      "evidence",
    ])
      expect(cells(page), page).toHaveLength(benchmarks.length);
    expect(cells("reviews")).toHaveLength(
      benchmarkReviews.length + researchRecords.length,
    );
    expect(cells("journal")).toHaveLength(journalPosts.length);
    expect(
      recordsByDomain.flatMap((group) => group.members).sort((a, b) => a - b),
    ).toEqual(benchmarks.map((_, i) => i));
  });

  it("draws a gap hollow and a number filled", () => {
    const cells = stories.dashboard.cells;
    expect(
      cells.every(
        (c, i) => !!c.hollow === (scoreObservations[i].value === null),
      ),
    ).toBe(true);
    expect(cells.filter((c) => !c.hollow)).toHaveLength(
      collectionTotals.numeric,
    );
  });

  it("gives every full figure all of its page's squares", () => {
    for (const [page, step] of [
      ["dashboard", 0],
      ["dashboard", 2],
      ["dashboard", 3],
      ["observatory", 0],
      ["observatory", 1],
      ["observatory", 2],
      ["explore", 0],
      ["ontology", 0],
      ["sources", 0],
      ["sources", 1],
      ["evidence", 0],
      ["evidence", 1],
      ["journal", 1],
    ] as const) {
      const story = stories[page];
      for (const stage of stages)
        expect(
          placed(story.steps[step].draw(stage, story.cells.length)),
          `${page}, step ${step + 1}, ${stage.W}px`,
        ).toBe(story.cells.length);
    }
  });
});
