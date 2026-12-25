/* Simple pages drawn from the catalog: the tests themselves. */
import { useMemo, useState } from "react";
import { atlas, benchmarks, byId, evidenceLabels } from "../lib/catalog";
import { capabilityCount, domains } from "../data/ontology";
import { collectionTotals, dayDate } from "../lib/overview";
import {
  benchmarkReviews,
  researchRecords,
  reviewVerdictLabels,
} from "../lib/benchmarkReviews";
import type { ReviewVerdict } from "../lib/benchmarkReviews";
import { EMBER_RAMP, MISSING } from "../lib/inks";
import { clouds, columns, helix, list, matrix, rows, skyline } from "./figures";
import type { Group } from "./figures";
import { globe, petals, rivers } from "./scenes";
import {
  domainInk,
  domainLabel,
  glow,
  groupBy,
  num,
  recordCells,
  recordIndex,
  recordsByDomain,
  top,
  words,
} from "./cells";
import { Pick } from "./results";
import type { Cell, Story, StoryGo } from "./types";

export const asOf = `Catalog as of ${dayDate(collectionTotals.catalogSnapshot)}. Every mark opens its record.`;
export const total = benchmarks.length;
const grouped = (
  key: (b: (typeof benchmarks)[number]) => string | null,
  go?: (key: string) => StoryGo,
): Group[] =>
  groupBy(benchmarks, key).map((g) => ({
    label: g.key,
    members: g.members,
    go: go?.(g.key),
  }));
const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

export const toCatalog = {
  label: "Benchmark catalog",
  line: "Search and filter every test.",
  go: { to: "page", view: "explore" },
} as const;
export const toReviews = {
  label: "Can you trust a test?",
  line: "What independent reviewers found.",
  go: { to: "page", view: "reviews" },
} as const;
export const toScores = {
  label: "Model scores",
  line: "Pick a test, compare the models.",
  go: { to: "page", view: "models" },
} as const;

export function useObservatory(): Story {
  return useMemo(
    () => ({
      cells: recordCells,
      steps: [
        {
          title: "Every AI test we know.",
          line: `${num(total)} records on one globe, a belt for each skill. Choose a dot to see its name.`,
          draw: globe(recordsByDomain.flatMap((group) => group.members)),
        },
        {
          title: "Not all are benchmarks.",
          line: "Some are copies, tracks or indexes. We keep them apart.",
          via: "tunnel",
          draw: skyline(
            top(
              grouped((b) => sentence(b.kind)),
              6,
              "Other kinds",
            ),
          ),
        },
        {
          title: "One strand per skill.",
          line: `The same ${num(total)} records, coloured by what they test.`,
          via: "vortex",
          draw: helix(),
          link: {
            label: "Browse them by skill",
            go: { to: "page", view: "explore" },
          },
        },
      ],
      asOf,
      everything: "The full instrument, with orbits, layers and filters.",
      next: [toCatalog, toScores, toReviews],
    }),
    [],
  );
}

export function useExplore(): Story {
  return useMemo(() => {
    const often = [...benchmarks]
      .filter((b) => b.release_appearances > 0)
      .sort(
        (a, b) =>
          b.release_appearances - a.release_appearances ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 12);
    const half = Math.ceil(often.length / 2);
    const item = (b: (typeof benchmarks)[number]) => ({
      index: recordIndex.get(b.id)!,
      label: b.name,
      value: words(b.release_appearances, "report"),
      go: { to: "record", id: b.id } as StoryGo,
    });
    return {
      cells: recordCells,
      steps: [
        {
          title: "What AI gets tested on.",
          line: `${num(total)} tests, grouped by skill. Choose a group to open it.`,
          draw: clouds(recordsByDomain),
        },
        {
          title: "The tests everyone reports.",
          line: "The ones that appear in the most model reports.",
          via: "gather",
          draw: list([
            { label: "Most reported", items: often.slice(0, half).map(item) },
            { label: "Close behind", items: often.slice(half).map(item) },
          ]),
        },
      ],
      asOf,
      everything: "Search, filter, save, compare and export every record.",
      next: [
        {
          label: "Benchmark graph",
          line: "How each test changed over time.",
          go: { to: "page", view: "lineage" },
        },
        toReviews,
        {
          label: "Compare two tests",
          line: "Side by side.",
          go: { to: "page", view: "compare" },
        },
      ],
    };
  }, []);
}

export function useOntology(): Story {
  const [domain, setDomain] = useState<string>(domains[0].id);
  return useMemo(() => {
    const chosen = domains.find((d) => d.id === domain)!;
    const leaves = chosen.children
      .map((leaf) => ({
        label: leaf.label,
        go: {
          to: "everything",
          view: "ontology",
        } as StoryGo,
        members: benchmarks.flatMap((b, i) =>
          b.classification.leaves[0] === leaf.id ||
          (b.classification.leaves.includes(leaf.id) &&
            !chosen.children.some((c) => c.id === b.classification.leaves[0]))
            ? [i]
            : [],
        ),
      }))
      .sort((a, b) => b.members.length - a.members.length);
    // A record can sit under several capabilities; here each stands once.
    const used = new Set<number>();
    for (const leaf of leaves)
      leaf.members = leaf.members.filter(
        (i) => !used.has(i) && Boolean(used.add(i)),
      );
    return {
      cells: recordCells,
      steps: [
        {
          title: "One map of AI skills.",
          line: `${domains.length} skills, split into ${capabilityCount} finer ones. A name without cells has no test yet.`,
          draw: petals([
            ...recordsByDomain,
            ...domains
              .filter(
                (d) => !recordsByDomain.some((g) => g.label === d.shortLabel),
              )
              .map((d) => ({ label: d.shortLabel, members: [] })),
          ]),
        },
        {
          title: `Inside ${chosen.shortLabel.toLowerCase()}.`,
          line: "Each test stands once, under the first ability it checks.",
          via: "wave",
          draw: rows(leaves.filter((leaf) => leaf.members.length).slice(0, 14)),
          control: (
            <Pick label="Skill" value={domain} onChange={setDomain}>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </Pick>
          ),
          link: { label: "Open these tests", go: { to: "domain", id: domain } },
        },
      ],
      asOf,
      everything: `All ${capabilityCount} abilities, with definitions and facets.`,
      next: [toCatalog, toScores, toReviews],
    };
  }, [domain]);
}

export function useSources(): Story {
  return useMemo(() => {
    const linked = groupBy(benchmarks, (b) =>
      b.verification_status === "report-only"
        ? "Only named in a report"
        : "Has a public page",
    );
    return {
      cells: recordCells,
      steps: [
        {
          title: "Everything has an origin.",
          line: `${num(total)} tests, traced back to where each one lives.`,
          draw: rivers(
            grouped(
              (b) => b.source,
              (name) => ({ to: "hub", name }),
            ),
          ),
        },
        {
          title: "Follow it to the page.",
          line: "Most tests link to a public page. An empty cell has none.",
          via: "gather",
          draw: clouds(
            linked.map((g) => ({ label: g.key, members: g.members })),
          ),
          link: { label: "How we check", go: { to: "page", view: "evidence" } },
        },
      ],
      asOf,
      everything: `All ${atlas.platforms.length} source hubs, with scope, notes and links.`,
      next: [
        {
          label: "Evidence",
          line: "How sure we are of each record.",
          go: { to: "page", view: "evidence" },
        },
        toCatalog,
        {
          label: "Report coverage",
          line: "Which reports use which tests.",
          go: { to: "page", view: "releases" },
        },
      ],
    };
  }, []);
}

const PROOF: Record<string, string> = {
  "page-retrieved": "We opened the page",
  "search-indexed-primary": "Found in search",
  "source-linked": "Linked by a source",
  "report-only": "Named in a report",
};

export function useEvidence(): Story {
  return useMemo(() => {
    const byProof = groupBy(benchmarks, (b) => b.verification_status);
    const opened = byProof[0];
    return {
      cells: recordCells,
      steps: [
        {
          title: "How sure are we?",
          line: `We opened the source page for ${num(opened.members.length)} of ${num(total)} tests.`,
          via: "rain",
          draw: columns(
            byProof.map((g) => ({
              label: PROOF[g.key] ?? evidenceLabels[g.key] ?? g.key,
              members: g.members,
            })),
          ),
        },
        {
          title: "Unsure stays unsure.",
          line: "Tests we could not place in one skill are kept apart, never guessed.",
          via: "vortex",
          draw: clouds(
            groupBy(benchmarks, (b) =>
              domains.some((d) => d.id === b.classification.primaryDomain)
                ? "Placed in a skill"
                : "Not placed",
            ).map((g) => ({ label: g.key, members: g.members })),
          ),
        },
      ],
      asOf,
      everything: `Our method, ${words(atlas.limitations.length, "stated limit")} and every rule.`,
      next: [
        {
          label: "Sources",
          line: "Where each test comes from.",
          go: { to: "page", view: "sources" },
        },
        toReviews,
        toCatalog,
      ],
    };
  }, []);
}

export function useReviews(): Story {
  return useMemo(() => {
    const ink: Record<ReviewVerdict, string> = {
      verified: EMBER_RAMP[0],
      flawed: EMBER_RAMP[2],
      "not-enough-information": MISSING,
    };
    const cells: Cell[] = benchmarkReviews.map((r) => ({
      name: r.benchmarkName,
      note: `${reviewVerdictLabels[r.verdict]}. ${r.summary}`,
      color: ink[r.verdict],
      sign:
        r.verdict === "verified"
          ? "checked"
          : r.verdict === "flawed"
            ? "cracked"
            : undefined,
      hollow: r.verdict === "not-enough-information",
      go: { to: "everything", view: "reviews" },
    }));
    const start = cells.length;
    cells.push(
      ...researchRecords.map((r) => ({
        name: r.name,
        note: r.category,
        color: glow(r.category),
        go: { to: "everything", view: "reviews" } as StoryGo,
      })),
    );
    const of = (verdict: ReviewVerdict) =>
      benchmarkReviews.flatMap((r, i) => (r.verdict === verdict ? [i] : []));
    const flawed = of("flawed").length;
    return {
      cells,
      steps: [
        {
          title: "Can you trust the test?",
          line: `Epoch AI reviewed ${words(benchmarkReviews.length, "test")} and called ${flawed} of them flawed.`,
          draw: list(
            (["verified", "flawed", "not-enough-information"] as const).map(
              (verdict) => ({
                label: `${verdict === "not-enough-information" ? "Not enough to say" : reviewVerdictLabels[verdict]} (${of(verdict).length})`,
                items: of(verdict).map((index) => ({
                  index,
                  label: benchmarkReviews[index].benchmarkName,
                  go: { to: "everything", view: "reviews" } as StoryGo,
                })),
              }),
            ),
            "scan",
          ),
        },
        {
          title: "What we look at next.",
          via: "wave",
          line: `${num(researchRecords.length)} more tests and tools we follow, by topic.`,
          draw: rows(
            top(
              groupBy(researchRecords, (r) => r.category, start).map((g) => ({
                label: g.key,
                members: g.members,
              })),
              11,
              "Other topics",
            ),
          ),
        },
      ],
      asOf: "Verdicts are Epoch AI's own, for the exact version it reviewed.",
      everything: "Each review in full, with quotes, caveats and versions.",
      next: [
        toScores,
        toCatalog,
        {
          label: "Evidence",
          line: "How sure we are of each record.",
          go: { to: "page", view: "evidence" },
        },
      ],
    };
  }, []);
}

export function useReleases(): Story {
  return useMemo(() => {
    const mentions = atlas.crosswalk;
    const domainOf = (id: string) =>
      byId.get(id)?.classification.primaryDomain ?? "unresolved";
    const cells: Cell[] = mentions.map((m) => ({
      name: m.reported_benchmark,
      note: `In ${m.release}. ${domainLabel(domainOf(m.catalog_id))}`,
      color: domainInk(domainOf(m.catalog_id)),
      go: byId.has(m.catalog_id)
        ? { to: "record", id: m.catalog_id }
        : { to: "link", url: m.source_url },
    }));
    const reports = groupBy(mentions, (m) => m.release);
    const skills = groupBy(mentions, (m) => domainOf(m.catalog_id));
    const wide = skills.slice(0, 8);
    const often = groupBy(mentions, (m) => m.catalog_id || null)
      .filter((g) => byId.has(g.key))
      .slice(0, 12);
    const go: StoryGo = { to: "everything", view: "releases" };
    return {
      cells,
      steps: [
        {
          title: "What each report tests.",
          line: "One cell is one test named in a company's model report.",
          draw: rows(
            reports.map((g) => ({ label: g.key, members: g.members, go })),
          ),
        },
        {
          title: "What they leave out.",
          line: "Reports down, skills across. An empty space is a skill the report never names.",
          via: "fold",
          draw: matrix(
            wide.map((g) => ({ label: domainLabel(g.key) })),
            reports.map((r) => ({
              label: r.key,
              go,
              cells: wide.map((skill) => {
                const inside = new Set(skill.members);
                return r.members.filter((i) => inside.has(i));
              }),
            })),
          ),
        },
        {
          title: "The tests they share.",
          line: "Named in the most reports, so the easiest to compare.",
          via: "wave",
          draw: rows(
            often.map((g) => ({
              label: byId.get(g.key)!.name,
              members: g.members,
              go: { to: "record", id: g.key } as StoryGo,
            })),
          ),
        },
      ],
      asOf,
      everything: "The full coverage table, with test conditions.",
      next: [toScores, toCatalog, toReviews],
    };
  }, []);
}
