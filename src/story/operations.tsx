/* Simple pages about what runs: live models, prices, a plan, the journal. */
import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import pricing from "../../data/pricing/models.json";
import sourceRegistry from "../../data/live/source-registry.json";
import {
  categoryColors,
  categoryLabels,
  journalFront,
  journalPosts,
  postDate,
} from "../lib/journal";
import type { JournalPost } from "../lib/journal";
import {
  money,
  priceWords,
  sinceWords,
  useLiveModels,
} from "../lib/liveModels";
import { providerColor } from "../lib/modelScores";
import { prefersReducedMotion } from "../lib/motion";
import { dayDate } from "../lib/overview";
import { createTaskPlan } from "../lib/taskPlan";
import { chain, columns, list, orbit, rows, swarm } from "./figures";
import type { Draw } from "./figures";
import { rivers } from "./scenes";
import { groupBy, num, top, words } from "./cells";
import type { Cell, Story, StoryGo } from "./types";

const toScores = {
  label: "Model scores",
  line: "Pick a test, compare the models.",
  go: { to: "page", view: "models" },
} as const;
const toLaunches = {
  label: "Newest models",
  line: "Every model on a public API.",
  go: { to: "page", view: "launches" },
} as const;

const nothing: Draw = (_, n) => ({
  spots: new Float32Array(n * 4),
  labels: [],
  lines: [],
});
const DOLLARS = [0.01, 0.1, 1, 10, 100, 1000];
/** Whole powers of ten that hold every price, for a log axis. */
const dollarTicks = (values: number[]) => {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const from = DOLLARS.filter((d) => d <= low).length - 1;
  const to = DOLLARS.findIndex((d) => d >= high);
  return DOLLARS.slice(Math.max(0, from), to < 0 ? undefined : to + 1).map(
    (at) => ({ at, label: `$${at}` }),
  );
};
const MONTHS_SHOWN = 12;

export function useLaunches(): Story {
  const { feed, status } = useLiveModels();
  return useMemo(() => {
    const next: Story["next"] = [
      toScores,
      {
        label: "Releases",
        line: "Which launches came with proof.",
        go: { to: "page", view: "frontier" },
      },
      {
        label: "Prices",
        line: "Checked on each maker's own page.",
        go: { to: "page", view: "live" },
      },
    ];
    const everything =
      "Every model in a table, with search, filters and prices.";
    if (!feed)
      return {
        cells: [],
        steps: [
          {
            title: "Every new AI model.",
            line:
              status === "failed"
                ? "The live list did not answer. We keep trying."
                : "Asking for the live list…",
            draw: nothing,
          },
        ],
        asOf: "Checked every minute while this page is open.",
        everything,
        next,
      };
    const models = feed.models;
    const cells: Cell[] = models.map((m) => ({
      name: m.name,
      note: `${m.company}. ${sinceWords(m.since)}. ${priceWords(m.price)}`,
      color: providerColor(m.company),
      hollow: !m.price,
      go: { to: "link", url: m.url },
    }));
    const newest = models[0];
    const monthOf = (since: string | null) => since?.slice(0, 7) ?? null;
    const months = groupBy(models, (m) => monthOf(m.since))
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-MONTHS_SHOWN);
    const monthName = (key: string) =>
      new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
    const priced = models.flatMap((m, index) =>
      m.price?.unit === "tokens" && m.price.output && m.price.output > 0
        ? [{ index, at: m.price.output }]
        : [],
    );
    const dearest = priced.reduce((a, b) => (b.at > a.at ? b : a), priced[0]);
    const cheapest = priced.reduce((a, b) => (b.at < a.at ? b : a), priced[0]);
    const name = ({ index, at }: { index: number; at: number }) => ({
      index,
      label: models[index].name,
      value: money(at),
      go: { to: "link", url: models[index].url } as StoryGo,
    });
    const steps: Story["steps"] = [
      {
        title: `New: ${newest.name}.`,
        line: `The newest of ${num(models.length)} models. ${newest.company}, ${sinceWords(newest.since)}. ${priceWords(newest.price)}.`,
        draw: orbit({ mark: 0 }),
        link: { label: "Open its page", go: { to: "link", url: newest.url } },
      },
      {
        title: "Month by month.",
        line: "When each model reached a public API. The last month is not over.",
        via: "rain",
        draw: columns(
          months.map((g) => ({ label: monthName(g.key), members: g.members })),
          { solid: 0.42 },
        ),
      },
      {
        title: "Who ships the most.",
        line: "Models per company. A count, not a ranking of quality.",
        via: "wave",
        draw: rows(
          top(
            groupBy(models, (m) => m.company).map((g) => ({
              label: g.key,
              members: g.members,
            })),
            12,
            "Other companies",
          ),
        ),
      },
    ];
    if (priced.length > 1)
      steps.push({
        title: "What they cost.",
        line: "Dollars per million output tokens. Each mark on the line is ten times more.",
        via: "tunnel",
        draw: swarm(priced, {
          ticks: dollarTicks(priced.map((p) => p.at)),
          named: [name(dearest), name(cheapest)],
        }),
      });
    return {
      cells,
      steps,
      asOf: `Last checked ${feed.checkedAt.slice(11, 16)} UTC. This page checks again every minute.`,
      everything,
      next,
    };
  }, [feed, status]);
}

const SOURCE_WORDS: Record<string, string> = {
  benchmark: "Benchmark pages",
  release: "Model releases",
  report: "Score reports",
  pricing: "Price lists",
  review: "Reviews",
  research: "Research",
};

export function useLive(): Story {
  return useMemo(() => {
    const priced = pricing.models.filter(
      (p) => p.priceStatus === "verified" && p.currency === "USD" && p.output,
    );
    const cells: Cell[] = priced.map((p) => ({
      name: `${p.modelName}: ${money(p.output)}`,
      note: `${p.provider}. ${money(p.input)} in, ${money(p.output)} out, per million tokens`,
      color: providerColor(p.provider),
      go: {
        to: "everything",
        view: "live",
        params: { liveTab: "pricing", priceModel: p.modelId },
      },
    }));
    const start = cells.length;
    cells.push(
      ...sourceRegistry.sources.map((s) => ({
        name: s.name,
        note: s.host,
        color: "#a9b7d0",
        go: { to: "link", url: s.url } as StoryGo,
      })),
    );
    // One name per price: the same model often has several set-ups.
    const seen = new Set<string>();
    const named = [...priced]
      .sort((a, b) => b.output! - a.output!)
      .filter((p) => {
        const key = `${p.provider}${p.output}`;
        return !seen.has(key) && Boolean(seen.add(key));
      });
    const shown = [
      named[0],
      named[Math.floor(named.length / 2)],
      named[named.length - 1],
    ];
    return {
      cells,
      steps: [
        {
          title: "What AI costs.",
          line: "Dollars per million output tokens. Each mark on the line is ten times more.",
          draw: swarm(
            priced.map((p, index) => ({ index, at: p.output! })),
            {
              ticks: dollarTicks(priced.map((p) => p.output!)),
              named: shown.map((p) => ({
                index: priced.indexOf(p),
                label: p.modelName,
                value: money(p.output),
                go: cells[priced.indexOf(p)].go,
              })),
            },
          ),
          link: {
            label: "Newest models and prices",
            go: { to: "page", view: "launches" },
          },
        },
        {
          title: "Every number has a page.",
          line: `${num(sourceRegistry.sources.length)} pages our tests, scores and prices link back to.`,
          via: "vortex",
          draw: rivers(
            groupBy(sourceRegistry.sources, (s) => s.kind, start).map((g) => ({
              label: SOURCE_WORDS[g.key] ?? g.key,
              members: g.members,
            })),
          ),
        },
      ],
      asOf: `Prices checked ${dayDate(pricing.verifiedAt.slice(0, 10))}.`,
      everything: "Every price, tier and condition, and the fetch controls.",
      next: [
        toLaunches,
        toScores,
        {
          label: "Sources",
          line: "Where each test comes from.",
          go: { to: "page", view: "sources" },
        },
      ],
    };
  }, []);
}

const BEAT_MS = 1100;

export function useMonitor(): Story {
  const plan = useMemo(
    () =>
      createTaskPlan("Compare the newest models with evidence", "research")
        .steps,
    [],
  );
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (at >= plan.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setAt(at + 1), BEAT_MS);
    return () => clearTimeout(timer);
  }, [playing, at, plan]);
  return useMemo(() => {
    const go: StoryGo = { to: "everything", view: "monitor" };
    const cells: Cell[] = plan.map((step, i) => ({
      name: step.title,
      note: step.output,
      color: i <= at ? "#ff8a22" : "#a35a22",
      hollow: i > at,
      go,
    }));
    const index = new Map(plan.map((step, i) => [step.id, i]));
    const last = at === plan.length - 1;
    return {
      cells,
      steps: [
        {
          title: "From question to answer.",
          line: `Step ${at + 1} of ${plan.length}: ${plan[at].title}. It hands over: ${plan[at].output.toLowerCase()}.`,
          draw: (area, n) => ({
            ...chain(
              plan.map((step, i) => ({
                index: i,
                label: step.title,
                column: step.column,
                lane: step.lane,
                from: step.dependsOn.map((id) => index.get(id)!),
              })),
              { at },
            )(area, n),
            mark: at,
          }),
          control: (
            <button
              className="cs-button primary"
              onClick={() => {
                if (prefersReducedMotion()) setAt(last ? 0 : at + 1);
                else {
                  if (last) setAt(0);
                  setPlaying(!playing);
                }
              }}
            >
              {playing ? (
                <Pause size={16} aria-hidden="true" />
              ) : (
                <Play size={16} aria-hidden="true" />
              )}
              {playing ? "Pause" : last ? "Play again" : "Play the plan"}
            </button>
          ),
          link: { label: "Plan your own task", go },
        },
        {
          title: "Each step proves itself.",
          line: "Nothing moves on until its result is written down.",
          via: "fold",
          draw: list([
            {
              label: "First",
              items: plan
                .slice(0, 4)
                .map((step, i) => ({ index: i, label: step.output })),
            },
            {
              label: "Then",
              items: plan
                .slice(4)
                .map((step, i) => ({ index: i + 4, label: step.output })),
            },
          ]),
        },
      ],
      asOf: "This is a rehearsal. No model is called and nothing is spent.",
      everything: "Write a goal, pick the models, set a budget and run it.",
      next: [
        toScores,
        toLaunches,
        {
          label: "Prices",
          line: "What each model costs to use.",
          go: { to: "page", view: "live" },
        },
      ],
    };
  }, [plan, at, playing]);
}

export function useJournal(): Story {
  return useMemo(() => {
    const front = journalFront();
    const go = (post: JournalPost): StoryGo => ({
      to: "post",
      slug: post.slug,
    });
    const cells: Cell[] = journalPosts.map((post) => ({
      name: post.title,
      note: `${categoryLabels[post.category]}. ${postDate(post)}`,
      color: categoryColors[post.category],
      go: go(post),
    }));
    const item = (post: JournalPost) => ({
      index: journalPosts.indexOf(post),
      label: post.title,
      go: go(post),
    });
    return {
      cells,
      steps: [
        {
          title: "Read the thinking.",
          line: "Four posts to start with, then what came out last.",
          draw: list([
            { label: "New here", items: front.path.map(item) },
            { label: "Latest", items: [front.lead, ...front.briefs].map(item) },
          ]),
        },
        {
          title: `${words(journalPosts.length, "post")}, by kind.`,
          line: "Every report we collect gets its own short digest.",
          via: "gather",
          draw: rows(
            groupBy(journalPosts, (p) => p.category).map((g) => ({
              label: categoryLabels[g.key as keyof typeof categoryLabels],
              members: g.members,
            })),
          ),
        },
      ],
      asOf: "Written from the same records the site shows.",
      everything: "The full index, with search and topics.",
      next: [
        toLaunches,
        toScores,
        {
          label: "Can you trust a test?",
          line: "What independent reviewers found.",
          go: { to: "page", view: "reviews" },
        },
      ],
    };
  }, []);
}
