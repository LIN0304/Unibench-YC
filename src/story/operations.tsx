/* Simple pages about what runs: live models, prices, a plan, the journal. */
import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import pricing from "../../data/pricing/models.json";
import sourceRegistry from "../../data/live/source-registry.json";
import {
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
import { prefersReducedMotion } from "../lib/motion";
import { dayDate } from "../lib/overview";
import { createTaskPlan } from "../lib/taskPlan";
import { chain, columns, list, rows, swarm } from "./figures";
import type { Draw, Group } from "./figures";
import { numeral } from "./numerals";
import { rivers, towers } from "./scenes";
import { glow, groupBy, num, top, words } from "./cells";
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

/** A model on either list: the live one, or the one we keep. */
interface Listed {
  name: string;
  company: string;
  since: string | null;
  note: string;
  /** Dollars for a million tokens written. */
  output: number | null;
  go: StoryGo;
}

/** The list we keep, read only while the live one has not answered. */
function useStored(wanted: boolean) {
  const [stored, setStored] = useState<{ models: Listed[]; readAt: string }>();
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    void import("../space/data").then(({ models, readAt }) => {
      if (gone) return;
      setStored({
        readAt,
        models: models
          .map((m) => ({
            name: m.name,
            company: m.maker,
            since: m.date,
            note: `${m.maker}. ${dayDate(m.date)}. ${m.price ? `${money(m.price[0])} per million output tokens` : "No price on its maker's page"}`,
            output: m.price?.[0] ?? null,
            go: (m.id
              ? { to: "model", id: m.id }
              : { to: "page", view: "space" }) as StoryGo,
          }))
          .sort((a, b) => b.since.localeCompare(a.since)),
      });
    });
    return () => {
      gone = true;
    };
  }, [wanted]);
  return stored;
}

export function useLaunches(): Story {
  const { feed, status } = useLiveModels();
  const stored = useStored(!feed);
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
    const quiet =
      status === "failed"
        ? "The live list is not answering. We keep trying."
        : "Asking for the live list…";
    const models: Listed[] | undefined = feed
      ? feed.models.map((m) => ({
          name: m.name,
          company: m.company,
          since: m.since,
          note: `${m.company}. ${sinceWords(m.since)}. ${priceWords(m.price)}`,
          output: (m.price?.unit === "tokens" && m.price.output) || null,
          go: { to: "link", url: m.url },
        }))
      : stored?.models;
    if (!models?.length)
      return {
        cells: [],
        steps: [{ title: "Every new AI model.", line: quiet, draw: nothing }],
        asOf: "Checked every minute while this page is open.",
        everything,
        next,
      };
    const cells: Cell[] = models.map((m) => ({
      name: m.name,
      note: m.note,
      color: glow(m.company),
      go: m.go,
    }));
    const newest = models[0];
    const months = groupBy(models, (m) => m.since?.slice(0, 7))
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-MONTHS_SHOWN);
    const monthName = (key: string) =>
      new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
    const makers: Group[] = groupBy(models, (m) => m.company).map((g) => ({
      label: g.key,
      members: g.members,
    }));
    const priced = models.flatMap((m, index) =>
      m.output && m.output > 0 ? [{ index, at: m.output }] : [],
    );
    const dearest = priced.reduce((a, b) => (b.at > a.at ? b : a), priced[0]);
    const cheapest = priced.reduce((a, b) => (b.at < a.at ? b : a), priced[0]);
    const name = ({ index, at }: { index: number; at: number }) => ({
      index,
      label: models[index].name,
      value: money(at),
      go: models[index].go,
    });
    const steps: Story["steps"] = [
      {
        title: `New: ${newest.name}.`,
        line: feed
          ? `The newest of ${num(models.length)} models. ${newest.note}.`
          : `${quiet} Until then, the ${num(models.length)} models we keep, newest first.`,
        draw: numeral(num(models.length), makers, {
          cells: true,
          call: {
            index: 0,
            text: newest.name,
            value: newest.since
              ? dayDate(newest.since.slice(0, 10))
              : undefined,
            go: newest.go,
          },
        }),
        link: { label: "Open its page", go: newest.go },
      },
      {
        title: "Month by month.",
        line: feed
          ? "When each model reached a public API. The last month is not over."
          : "When each model came out. The last month is not over.",
        via: "rain",
        draw: columns(
          months.map((g) => ({ label: monthName(g.key), members: g.members })),
        ),
      },
      {
        title: "Who ships the most.",
        line: "Models per company. A count, not a ranking of quality.",
        via: "wave",
        draw: rows(top(makers, 12, "Other companies")),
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
      asOf: feed
        ? `Last checked ${feed.checkedAt.slice(11, 16)} UTC. This page checks again every minute.`
        : `Our own list, read ${dayDate(stored!.readAt)}: the models Epoch AI tested. The live list replaces it when it answers.`,
      everything,
      next,
    };
  }, [feed, status, stored]);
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
      color: glow(p.provider),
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
        color: glow(s.kind),
        go: { to: "link", url: s.url } as StoryGo,
      })),
    );
    return {
      cells,
      steps: [
        {
          title: "What AI costs.",
          line: "One cell is one dollar, for a million tokens the model writes.",
          draw: towers(
            priced.map((p, index) => ({
              index,
              label: p.modelName,
              value: money(p.output),
              at: p.output!,
              go: cells[index].go,
            })),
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
      color: glow(post.category),
      go: go(post),
    }));
    const item = (post: JournalPost) => ({
      index: journalPosts.indexOf(post),
      label: post.title,
      more: `${categoryLabels[post.category]}. ${postDate(post)}`,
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
