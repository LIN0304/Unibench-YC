/* Simple pages drawn from the published results: who reported what. */
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import releaseRegistry from "../lib/releaseRegistry";
import pricing from "../lib/pricingFile";
import {
  collectionTotals,
  dayDate,
  defaultEvaluation,
  evaluationsForSource,
  latestSourceId,
  modelDepth,
  resultScale,
  resultsFor,
  snapshotThrough,
  sourceSummaries,
} from "../lib/overview";
import { byId } from "../lib/catalog";
import {
  frontierModelById,
  openModels as frontierModels,
  scoreBenchmarkById,
  scoreObservations,
  scoreSourceById,
} from "../lib/modelScores";
import type { ScoreObservation } from "../lib/modelScores";
import { cohortPeers, heldBack, openCard } from "../lib/modelCardData";
import { valueWithUnit } from "../lib/frontierLab";
import { inkOf, makerOf } from "../lib/makers";
import { useReducedMotion } from "../lib/motion";
import { niceTicks } from "../lib/cohort";
import { marksIn, modelsIn, recordsOf, skillsIn } from "../lib/capability";
import {
  PRESETS,
  presetRange,
  rangeWords,
  recentWords,
} from "../lib/modelRange";
import type { Preset } from "../lib/modelRange";
import { priceLabel } from "../lib/liveSources";
import boards from "./boards.json";
import {
  alone,
  clouds,
  lanes,
  list,
  matrix,
  overTime,
  rows,
  skyline,
  stems,
} from "./figures";
import type { Group } from "./figures";
import { numeral } from "./numerals";
import { run, slopes } from "./scenes";
import {
  COMPANIES,
  domainLabel,
  groupBy,
  num,
  reportGo,
  resultCell,
  resultCells,
  resultDomain,
  words,
} from "./cells";
import type { Cell, Story, StoryGo } from "./types";

const asOf = `Results collected through ${dayDate(snapshotThrough)}. Every mark opens its source.`;
/** Numbers only: a gap has a mark of its own but is not a result. */
const filled = (members: readonly number[]) =>
  num(members.filter((i) => scoreObservations[i]?.value !== null).length);
const position = new Map(scoreObservations.map((o, i) => [o.id, i]));

export function Pick({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  );
}

/** "Score" says nothing a scale does not already say. */
const withUnit = (o: ScoreObservation) => {
  const unit = scoreBenchmarkById.get(o.benchmarkId)?.unit ?? "";
  return valueWithUnit(o.displayValue, unit === "score" ? "" : unit);
};

/** One test in one report, each model's dot standing at its own number. */
function standings(
  sourceId: string,
  testId: string,
  index: (observationId: string) => number | undefined,
  { most = 10, only }: { most?: number; only?: string } = {},
) {
  const set = resultsFor(sourceId, testId);
  const unit = set.benchmark?.unit ?? "";
  const scale = resultScale(set);
  const at = set.ranked.findIndex((r) => r.observation.modelId === only);
  // Keep the model the page is about, even when others came first.
  const kept = set.ranked.filter((_, i) => i < most || i === at).slice(-most);
  const shown = at >= most ? kept : set.ranked.slice(0, most);
  const [min, max] =
    unit === "%" ? [0, 100] : [Math.min(0, scale.min), scale.max];
  return {
    set,
    shown,
    draw: stems(
      shown.map((r) => ({
        index: index(r.observation.id)!,
        label: r.model?.name ?? r.observation.modelId,
        maker: r.model?.provider,
        at: r.value,
        value: withUnit(r.observation),
        go: reportGo(r.observation),
      })),
      {
        min,
        max,
        ticks:
          unit === "%"
            ? [0, 25, 50, 75, 100].map((n) => ({ at: n, label: `${n}%` }))
            : [],
        mark: only ? index(set.ranked[at]?.observation.id ?? "") : undefined,
        ranked: !only || at < most,
      },
    ),
  };
}

const byCapability: Group[] = groupBy(scoreObservations, resultDomain).map(
  ({ key, members }) => ({
    label: domainLabel(key),
    members,
    value: filled(members),
  }),
);

/** Report by report: the numbers, and the cells they left empty. */
const byReport: Group[] = groupBy(scoreObservations, (o) => o.sourceId).map(
  ({ key, members }) => ({
    label: scoreSourceById.get(key)?.name ?? key,
    maker: makerOf(key),
    members: members.filter((i) => scoreObservations[i].value !== null),
  }),
);
const emptyCells = scoreObservations.flatMap((o, i) =>
  o.value === null ? [i] : [],
);
/** A real dot with its name on: the front door's own first row. */
const example = (() => {
  const [board] = boards;
  const [row] = board.rows;
  const o = scoreObservations.find(
    (item) =>
      item.sourceId === board.reportId &&
      item.benchmarkId === board.testId &&
      item.modelId === row.modelId,
  );
  return (
    o && {
      index: position.get(o.id)!,
      text: `${row.model}, ${board.test}`,
      maker: frontierModelById.get(row.modelId)?.provider,
      value: row.value,
      go: reportGo(o),
    }
  );
})();

export function useOverview(): Story {
  const [taker, setTaker] = useState(0);
  // Pressing the button is enough to tell the picture to start over.
  const [again, setAgain] = useState(0);
  const reduced = useReducedMotion();
  return useMemo(() => {
    const { report, test } = headToHead;
    const model = exam?.takers[taker];
    const newest = standings(report, test, (id) => position.get(id), {
      most: 8,
    });
    return {
      cells: resultCells,
      unit: "result",
      keys: COMPANIES,
      steps: [
        {
          title: "AI test scores, with their sources.",
          line: `${num(collectionTotals.numeric)} results from ${collectionTotals.sources} reports. Each pixel is one of them. Tap it to see its source.`,
          draw: numeral(num(collectionTotals.numeric), byReport, {
            call: example,
            without: {
              label: "Left empty by the reports:",
              value: num(emptyCells.length),
              members: emptyCells,
            },
          }),
          link: {
            label: "See the scores",
            go: { to: "page", view: "models" },
            primary: true,
          },
        },
        ...(exam && model
          ? [
              {
                title: "How a score is made.",
                unit: "One cell is one point in a hundred",
                line: "A hundred cells go in. Those that come out full add up to the published score.",
                draw: run({
                  index: position.get(model.observation.id)!,
                  score: model.value,
                  value: valueWithUnit(model.observation.displayValue, "%"),
                  model: model.model?.name ?? model.observation.modelId,
                  maker: model.model?.provider,
                  test: exam.test,
                }),
                control: (
                  <>
                    <Pick
                      label="Model"
                      value={String(taker)}
                      onChange={(value) => setTaker(Number(value))}
                    >
                      {exam.takers.map((t, i) => (
                        <option key={t.observation.id} value={i}>
                          {t.model?.name ?? t.observation.modelId}
                        </option>
                      ))}
                    </Pick>
                    {!reduced && (
                      <button
                        className="icon-button"
                        aria-label="Run it again"
                        title="Run it again"
                        onClick={() => setAgain(again + 1)}
                      >
                        <RotateCcw size={17} aria-hidden="true" />
                      </button>
                    )}
                  </>
                ),
              },
            ]
          : []),
        {
          title: "Who reported them.",
          line: "Each row is one report, newest first.",
          draw: rows(
            sourceSummaries.map((s) => ({
              label: s.source.name,
              maker: makerOf(s.source.id),
              value: num(s.numeric),
              members: scoreObservations.flatMap((o, i) =>
                o.sourceId === s.source.id ? [i] : [],
              ),
              go: { to: "report", id: s.source.id },
            })),
            { cap: 14 },
          ),
        },
        {
          title: "What they measure.",
          line: "The same results, grouped by the skill each test looks at.",
          draw: clouds(byCapability),
          link: {
            label: "See every capability",
            go: { to: "page", view: "ontology" },
          },
        },
        {
          title: "The newest scores.",
          line: `${newest.set.benchmark?.name}, as reported by ${scoreSourceById.get(report)?.name}.`,
          draw: newest.draw,
          link: {
            label: "See the models in 3D",
            go: { to: "page", view: "space" },
            primary: true,
          },
        },
      ],
      asOf,
      everything: "The full overview, with every report, chart and gap.",
      next: [
        {
          label: "Model space",
          line: "Score, price and date at once, in one 3D room.",
          go: { to: "page", view: "space" },
        },
        {
          label: "Newest models",
          line: "Every model on a public API, checked each minute.",
          go: { to: "page", view: "launches" },
        },
        {
          label: "Can you trust a test?",
          line: "What independent reviewers found.",
          go: { to: "page", view: "reviews" },
        },
      ],
    };
  }, [taker, again, reduced]);
}

/**
 * The newest report that sets several companies side by side, and its test
 * with the most of them: what a reader means by "the newest scores".
 */
const newestTest = (fits: (unit: string, direction?: string) => boolean) => {
  const makers = (sourceId: string, testId: string) =>
    new Set(resultsFor(sourceId, testId).ranked.map((r) => r.model?.provider))
      .size;
  for (const { source } of sourceSummaries) {
    if (!source.publishedAt) continue;
    const best = evaluationsForSource(source.id)
      .filter(({ benchmark }) => fits(benchmark.unit, benchmark.direction))
      .map(({ benchmark }) => ({
        test: benchmark.id,
        makers: makers(source.id, benchmark.id),
      }))
      .sort((a, b) => b.makers - a.makers)[0];
    if (best?.makers > 2) return { report: source.id, test: best.test };
  }
};
const headToHead = newestTest(() => true) ?? {
  report: latestSourceId,
  test: defaultEvaluation(latestSourceId)!,
};
/** The one replayed on the front page: its scores are points out of 100. */
const exam = (() => {
  const found = newestTest(
    (unit, direction) => unit === "%" && direction === "higher",
  );
  if (!found) return;
  const { ranked, benchmark } = resultsFor(found.report, found.test);
  return { takers: ranked.slice(0, 10), test: benchmark?.name ?? "" };
})();

/** Reports newest first, each with its best covered test. */
const chartable = sourceSummaries.flatMap(({ source }) =>
  evaluationsForSource(source.id)
    .filter((e) => e.numeric > 1)
    .slice(0, 6)
    .map((e) => ({
      key: `${source.id}|${e.benchmark.id}`,
      report: source.name,
      test: e.benchmark.name,
    })),
);

/** One skill of the range's models, on its fullest test, by release date. */
function skillOverTime(preset: Preset, wanted: string) {
  const range = presetRange(preset);
  const skills = skillsIn(range);
  const skill = skills.find((s) => s.id === wanted) ?? skills[0];
  const [pair] = skill.pairs;
  const marks = marksIn(pair, range);
  const values = marks.map((m) => m.value);
  let [low, high] = [Math.min(...values), Math.max(...values)];
  if (low === high) [low, high] = [low - 1, high + 1];
  const [one, two] = niceTicks(low, high, 4);
  const step = two === undefined ? high - low : two - one;
  low = Math.floor(low / step + 1e-6) * step;
  high = Math.ceil(high / step - 1e-6) * step;
  const unit = pair.test.unit === "%" ? "%" : "";
  const steps = recordsOf(marks, pair.test.direction).map((s) => ({
    day: s.day,
    at: s.value,
  }));
  const months: { at: number; label: string }[] = [];
  const cursor = new Date(range.from * 86_400_000);
  cursor.setUTCDate(1);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  for (; day(cursor.toISOString()) <= range.to; ) {
    months.push({
      at: day(cursor.toISOString()),
      label: month.format(cursor),
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return {
    skills,
    skill,
    pair,
    count: modelsIn(range).length,
    words:
      preset === "recent"
        ? `the last ${recentWords} of these reports`
        : rangeWords(range),
    draw: overTime(
      marks.map((m) => ({
        index: position.get(m.observation.id)!,
        label: m.name,
        maker: frontierModelById.get(m.observation.modelId)?.provider,
        value: unit ? valueWithUnit(m.text, unit) : m.text,
        day: m.day,
        at: m.value,
        go: reportGo(m.observation),
      })),
      {
        from: range.from,
        to: range.to,
        low,
        high,
        ticks: niceTicks(low, high, 5).map((at) => ({
          at,
          label: `${at.toLocaleString("en-US")}${unit}`,
        })),
        months: months.filter((_, i) => i % Math.ceil(months.length / 6) === 0),
        steps,
      },
    ),
  };
}

export function useModels(): Story {
  const [key, setKey] = useState(
    () => `${headToHead.report}|${headToHead.test}`,
  );
  const [preset, setPreset] = useState<Preset>("recent");
  const [skill, setSkill] = useState("coding");
  return useMemo(() => {
    const fresh = skillOverTime(preset, skill);
    const [sourceId, testId] = key.split("|");
    const now = standings(sourceId, testId, (id) => position.get(id));
    const rowsOf = (id: string) =>
      scoreObservations.flatMap((o, i) => (o.modelId === id ? [i] : []));
    const companies = groupBy(
      scoreObservations,
      (o) => frontierModels.find((m) => m.id === o.modelId)?.provider,
    ).map(({ key: label, members }) => ({
      label,
      maker: label,
      members,
      value: filled(members),
    }));
    const better =
      now.set.benchmark?.direction === "lower" ? "Lower" : "Higher";
    return {
      cells: resultCells,
      unit: "result",
      keys: COMPANIES,
      steps: [
        {
          title: `What ${preset === "recent" ? "new" : "these"} models can do.`,
          line: `${words(fresh.count, "model")} from ${fresh.words}. The test: ${fresh.pair.test.name}. ${fresh.pair.test.direction === "lower" ? "Lower" : "Higher"} is better.`,
          draw: fresh.draw,
          control: (
            <>
              <Pick
                label="Released"
                value={preset}
                onChange={(value) => setPreset(value as Preset)}
              >
                {PRESETS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {id === "all" ? "All dates" : `Last ${label}`}
                  </option>
                ))}
              </Pick>
              <Pick label="Skill" value={fresh.skill.id} onChange={setSkill}>
                {fresh.skills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Pick>
            </>
          ),
          link: {
            label: "Choose any dates",
            go: { to: "everything" },
            primary: true,
          },
        },
        {
          title: "One test at a time.",
          line: `${better} is better. All numbers come from the same report.`,
          draw: now.draw,
          control: (
            <Pick label="Test" value={key} onChange={setKey}>
              {[...new Set(chartable.map((c) => c.report))].map((report) => (
                <optgroup key={report} label={report}>
                  {chartable
                    .filter((c) => c.report === report)
                    .map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.test}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Pick>
          ),
          link: {
            label: "Open this report",
            go: { to: "report", id: sourceId, test: testId },
          },
        },
        {
          title: "How much we know.",
          line: "Results per model. More cells mean more evidence, not a better model.",
          draw: rows(
            modelDepth.slice(0, 14).map(({ model, numeric }) => ({
              label: model.name,
              maker: model.provider,
              value: num(numeric),
              members: rowsOf(model.id),
              go: { to: "model", id: model.id },
            })),
          ),
        },
        {
          title: "Who makes them.",
          line: `${words(frontierModels.length, "model")} from ${words(companies.length, "company", "companies")}, by published results.`,
          draw: clouds(companies),
        },
      ],
      asOf,
      everything: "All reports, tests, filters, gaps and side-by-side scores.",
      next: [
        {
          label: "Model space",
          line: "The same question in 3D, with prices.",
          go: { to: "page", view: "space" },
        },
        {
          label: "Newest models",
          line: "Out now, with prices.",
          go: { to: "page", view: "launches" },
        },
        {
          label: "Can you trust a test?",
          line: "What independent reviewers found.",
          go: { to: "page", view: "reviews" },
        },
      ],
    };
  }, [key, preset, skill]);
}

const releases = [...releaseRegistry.models].sort((a, b) =>
  (b.releasedAt ?? "").localeCompare(a.releasedAt ?? ""),
);
const day = (iso: string) => Date.parse(iso) / 86_400_000;
const month = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

export function useFrontier(): Story {
  return useMemo(() => {
    const results = releases.map((release) => {
      const ids = new Set<string>(release.scoreModelIds);
      return scoreObservations.filter(
        (o) => ids.has(o.modelId) && o.value !== null,
      );
    });
    const go = (release: (typeof releases)[number]): StoryGo => ({
      to: "model",
      id: release.scoreModelIds[0] ?? release.id,
    });
    const dated = releases.filter((r) => r.releasedAt);
    const days = dated.map((r) => day(r.releasedAt!));
    const [first, last] = [Math.min(...days), Math.max(...days)];
    const ticks: { at: number; label: string }[] = [];
    const cursor = new Date(first * 86_400_000);
    cursor.setUTCDate(1);
    for (
      ;
      day(cursor.toISOString()) <= last;
      cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    )
      ticks.push({
        at: Math.max(first, day(cursor.toISOString())),
        label: month.format(cursor),
      });
    // Marks: the releases, then every number published for one of them.
    const cells: Cell[] = releases.map((release, i) => ({
      name: release.name,
      note: `${release.provider}. ${release.releasedAt ? dayDate(release.releasedAt) : "No day given"}. ${words(results[i].length, "result")}`,
      color: inkOf(release.provider),
      hollow: !results[i].length,
      go: go(release),
    }));
    const members = results.map((own) =>
      own.map((o) => cells.push(resultCell(o)) - 1),
    );
    const proven = releases
      .map((release, i) => ({
        label: release.name,
        maker: release.provider,
        members: members[i],
        go: go(release),
      }))
      .filter((g) => g.members.length)
      .sort((a, b) => b.members.length - a.members.length);
    const bare = releases.filter((_, i) => !results[i].length);
    return {
      cells,
      unit: "release",
      keys: COMPANIES,
      steps: [
        {
          title: "The latest releases.",
          line: `${words(releases.length, "release")} we checked at the source. A full cell came with published results.`,
          draw: lanes(
            groupBy(releases, (r) => (r.releasedAt ? r.provider : null)).map(
              ({ key, members: own }) => ({
                label: key,
                maker: key,
                items: own.map((index) => ({
                  index,
                  label: releases[index].name,
                  at: day(releases[index].releasedAt!),
                  go: go(releases[index]),
                })),
              }),
            ),
            { min: first, max: last, ticks },
          ),
        },
        {
          title: "Launched with proof.",
          line: `${words(proven.length, "release")} have numbers you can check. One cell is one result.`,
          unit: "One cell is one result",
          draw: skyline(proven, { cap: 20 }),
        },
        {
          title: "Still waiting for numbers.",
          line: `${words(bare.length, "release")} came out with no result we could collect.`,
          draw: list([
            {
              label: "No published results yet",
              items: bare.map((release) => ({
                index: releases.indexOf(release),
                label: release.name,
                maker: release.provider,
                value: release.provider,
                go: go(release),
              })),
            },
          ]),
        },
      ],
      asOf: `Releases checked ${dayDate(releaseRegistry.verifiedAt.slice(0, 10))}.`,
      everything: "Test conditions, version checks and the cost calculator.",
      next: [
        {
          label: "Newest models",
          line: "Live, from every company.",
          go: { to: "page", view: "launches" },
        },
        {
          label: "Model scores",
          line: "Pick a test, compare the models.",
          go: { to: "page", view: "models" },
        },
        {
          label: "Prices",
          line: "What each model costs to use.",
          go: { to: "page", view: "live" },
        },
      ],
    };
  }, []);
}

export function useModelCard(id: string): Story {
  return useMemo(() => {
    const open = openCard(id);
    const own = scoreObservations.filter((o) => o.modelId === id);
    const next: Story["next"] = [
      {
        label: "All models",
        line: "Compare them on one test.",
        go: { to: "page", view: "models" },
      },
      {
        label: "Newest models",
        line: "Out now, with prices.",
        go: { to: "page", view: "launches" },
      },
      {
        label: "Can you trust a test?",
        line: "What independent reviewers found.",
        go: { to: "page", view: "reviews" },
      },
    ];
    if (!open)
      return {
        cells: [],
        steps: [
          {
            title: "Model not found.",
            line: heldBack(id)
              ? "It is announced, but not open to the public yet."
              : "This link does not match a model we know.",
            draw: (_, n) => ({
              spots: new Float32Array(n * 4),
              labels: [],
              lines: [],
            }),
            link: {
              label: "See all models",
              go: { to: "page", view: "models" },
            },
          },
        ],
        asOf,
        everything: "The full model list.",
        next,
      };
    const { name } = open;
    const reports = new Set(own.map((o) => o.sourceId));
    const price = pricing.models.find(
      (p) => p.modelId === id && p.priceStatus === "verified" && p.output,
    );
    const cost = price
      ? ` ${priceLabel(price.output, price.currency)} per million output tokens.`
      : "";
    // The best filled comparison: the test most models share with this one.
    const best = own
      .filter((o) => o.value !== null)
      .map((o) => ({
        o,
        peers: cohortPeers(o.sourceId, o.benchmarkId)?.cells.length ?? 0,
      }))
      .sort(
        (a, b) =>
          b.peers - a.peers || (b.o.date ?? "").localeCompare(a.o.date ?? ""),
      )[0]?.o;
    const peers = best
      ? resultsFor(best.sourceId, best.benchmarkId).ranked.filter(
          (r) => r.observation.modelId !== id,
        )
      : [];
    const waiting = "No published results yet";
    const cells: Story["cells"] = own.length
      ? [...own, ...peers.map((r) => r.observation)].map((o) => resultCell(o))
      : [
          {
            name,
            note: waiting,
            color: inkOf(open.card.identity.provider),
            hollow: true,
          },
        ];
    const index = new Map(own.map((o, i) => [o.id, i]));
    peers.forEach((r, i) => index.set(r.observation.id, own.length + i));
    const numeric = own.filter((o) => o.value !== null).length;
    const byTheirReport: Group[] = groupBy(own, (o) => o.sourceId).map(
      ({ key, members }) => ({
        label: scoreSourceById.get(key)?.name ?? key,
        maker: makerOf(key),
        members,
        go: { to: "report", id: key },
      }),
    );
    const steps: Story["steps"] = [
      {
        title: name,
        line: own.length
          ? `${words(numeric, "result")} from ${words(reports.size, "report")}.${cost}`
          : "Out now. We add its first results as soon as a report has them.",
        draw: own.length ? rows(byTheirReport) : alone(waiting),
      },
    ];
    if (own.length)
      steps.push({
        title: "Where it was tested.",
        line: "Results by skill. An empty cell is a gap in the report.",
        draw: clouds(
          groupBy(own, resultDomain).map(({ key, members }) => ({
            label: domainLabel(key),
            members,
          })),
        ),
      });
    if (best && peers.length) {
      const place = standings(
        best.sourceId,
        best.benchmarkId,
        (o) => index.get(o),
        { most: 9, only: id },
      );
      steps.push({
        title: "Where it stands.",
        line: `${scoreBenchmarkById.get(best.benchmarkId)?.name}, in ${scoreSourceById.get(best.sourceId)?.name}. One test, not a verdict.`,
        draw: place.draw,
        link: { label: "Open this report", go: reportGo(best) },
      });
    }
    return {
      cells,
      unit: "result",
      steps,
      asOf,
      everything: `Every result for ${name}, with units, conditions and sources.`,
      next,
    };
  }, [id]);
}

/** Two records with results in the most reports: a fair pair to start from. */
const reported = [...byId.values()]
  .map((record) => ({
    record,
    results: scoreObservations.filter((o) =>
      scoreBenchmarkById.get(o.benchmarkId)?.catalogIds.includes(record.id),
    ),
  }))
  .filter((r) => new Set(r.results.map((o) => o.sourceId)).size > 1)
  .sort((a, b) => b.results.length - a.results.length);

/** A model's own name, without the set-up it ran in. */
const plainName = (o: ScoreObservation) =>
  (frontierModelById.get(o.modelId)?.name ?? o.modelId).split(" · ")[0];
type Both = [ScoreObservation, ScoreObservation][];
const variety = (pairs: Both) => new Set(pairs.map(([o]) => plainName(o))).size;
/**
 * The report that scored the most different models on both: only its own pairs
 * make a line, because two reports may have run the same test differently.
 */
function inBoth(
  one: readonly ScoreObservation[],
  two: readonly ScoreObservation[],
) {
  const sets = new Map<string, Both>();
  for (const a of one)
    for (const b of two) {
      if (a.value === null || b.value === null) continue;
      if (a.sourceId !== b.sourceId || a.modelId !== b.modelId) continue;
      const key = [a.sourceId, a.benchmarkId, b.benchmarkId].join("|");
      const pairs = sets.get(key) ?? [];
      if (!sets.has(key)) sets.set(key, pairs);
      if (!pairs.some(([known]) => known.modelId === a.modelId))
        pairs.push([a, b]);
    }
  return (
    [...sets.values()].sort(
      (a, b) => variety(b) - variety(a) || b.length - a.length,
    )[0] ?? []
  );
}
/** How far up its own test's scale each result stands, best at the top. */
function heights(results: readonly ScoreObservation[]) {
  const values = results.map((o) => o.value!);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const lower =
    scoreBenchmarkById.get(results[0].benchmarkId)?.direction === "lower";
  return values.map((v) => {
    const at = high > low ? (v - low) / (high - low) : 0.5;
    return lower ? 1 - at : at;
  });
}

export function useCompare(chosen: readonly string[]): Story {
  const [pair, setPair] = useState(() =>
    [0, 1].map((i) => {
      const own = chosen.find(
        (id, at) => at === i && reported.some((r) => r.record.id === id),
      );
      return own ?? reported[i].record.id;
    }),
  );
  return useMemo(() => {
    const two = pair.map((id) => reported.find((r) => r.record.id === id)!);
    const cells = two.flatMap(({ results }) =>
      results.map((o) => resultCell(o)),
    );
    const starts = [0, two[0].results.length];
    const groups = two.map(({ record, results }, i) => ({
      record,
      results,
      label: record.name,
      go: { to: "record", id: record.id } as StoryGo,
      members: results.map((_, k) => starts[i] + k),
    }));
    const inReport = (o: { sourceId: string }) => o.sourceId;
    const pairs = inBoth(two[0].results, two[1].results);
    const where = pairs.length
      ? scoreSourceById.get(pairs[0][0].sourceId)?.name
      : undefined;
    const different = variety(pairs);
    const took =
      different === pairs.length
        ? words(different, "model")
        : `${words(pairs.length, "set-up")} of ${words(different, "model")}`;
    const lines = () => {
      const up = [0, 1].map((s) => heights(pairs.map((p) => p[s])));
      return slopes(
        [two[0].record.name, two[1].record.name],
        pairs.map((ends, i) => ({
          label:
            frontierModelById.get(ends[0].modelId)?.name ?? ends[0].modelId,
          maker: frontierModelById.get(ends[0].modelId)?.provider,
          go: reportGo(ends[1]),
          ends: ends.map((o, s) => ({
            index: starts[s] + two[s].results.indexOf(o),
            at: up[s][i],
            value: withUnit(o),
          })),
        })),
      );
    };
    const shared = groupBy(
      two.flatMap((t) => t.results),
      inReport,
    );
    const control = (
      <>
        {two.map(({ record }, i) => (
          <Pick
            key={i}
            label={i ? "Second benchmark" : "First benchmark"}
            value={record.id}
            onChange={(id) =>
              setPair((old) => old.map((o, k) => (k === i ? id : o)))
            }
          >
            {reported.map((r) => (
              <option
                key={r.record.id}
                value={r.record.id}
                disabled={
                  pair.includes(r.record.id) && r.record.id !== record.id
                }
              >
                {r.record.name}
              </option>
            ))}
          </Pick>
        ))}
      </>
    );
    return {
      cells,
      unit: "result",
      keys: COMPANIES,
      steps: [
        {
          title: "Two tests, side by side.",
          line:
            pairs.length > 1
              ? `${took} took both, in one report: ${where}. Where lines cross, the tests disagree.`
              : "No report gives several models both tests, so there is no line to draw. Each cell is one result.",
          draw: pairs.length > 1 ? lines() : clouds(groups),
          control,
        },
        {
          title: "Who reports each one.",
          line: "The same two tests, report by report.",
          draw: matrix(
            groups.map((g) => ({ label: g.label })),
            shared.map(({ key }) => ({
              label: scoreSourceById.get(key)?.name ?? key,
              maker: makerOf(key),
              go: { to: "report", id: key } as StoryGo,
              cells: groups.map((g) =>
                g.members.filter((_, k) => g.results[k].sourceId === key),
              ),
            })),
          ),
        },
      ],
      asOf,
      everything: "Up to six records, compared field by field.",
      next: [
        {
          label: "Benchmark catalog",
          line: "Find more tests to compare.",
          go: { to: "page", view: "explore" },
        },
        {
          label: "Can you trust a test?",
          line: "What independent reviewers found.",
          go: { to: "page", view: "reviews" },
        },
        {
          label: "Model scores",
          line: "Pick a test, compare the models.",
          go: { to: "page", view: "models" },
        },
      ],
    };
  }, [pair]);
}
