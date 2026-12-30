/*
 * What a job costs under each way to choose: the list price of every model
 * times the things it does. So it is a comparison for the same amount of
 * work, not a bill.
 */
import { rehearse } from "./play";
import type { Rule, Settings, Task } from "./routing";

/** What one agent of the job does, and with whom. */
export interface Share {
  agent: number;
  model?: { name: string; maker: string };
  amount: number;
  cost: number;
}
export interface Bill {
  /** One for each agent, in the job's order. */
  shares: Share[];
  /** Nothing where a model has no price. */
  cost: number | null;
  /** The scores of all that is done, on average, where there are any. */
  points: number | null;
  unpriced: string[];
  /** Kinds of work that nobody has a score for. */
  unscored: string[];
}
export function billOf(
  task: Task,
  settings: Settings,
  mode: Rule["mode"],
): Bill {
  const play = rehearse(task, {
    ...settings,
    rule: { ...settings.rule, mode },
  });
  const shares: Share[] = play.agents.map((_, agent) => ({
    ...{ agent, amount: 0, cost: 0 },
  }));
  const unpriced = new Set<string>();
  const unscored = new Set<string>();
  let [points, weight] = [0, 0];
  for (const { agent, acts, model, route, kind } of play.steps) {
    const share = shares[agent];
    if (!share || !model) continue;
    const first = route!.models[0];
    const { price } = settings.models.find(({ id }) => id === first.id)!;
    if (price === null) unpriced.add(model.name);
    share.model ??= model;
    share.amount += acts.length;
    share.cost += acts.length * (price ?? 0);
    if (first.score === null) unscored.add(kind!);
    else {
      points += first.score * acts.length;
      weight += acts.length;
    }
  }
  return {
    shares,
    cost: unpriced.size
      ? null
      : shares.reduce((sum, { cost }) => sum + cost, 0),
    points: weight ? points / weight : null,
    unpriced: [...unpriced],
    unscored: [...unscored],
  };
}
/** How the second compares with the first, in a few words. */
export function versus(best: Bill, value: Bill) {
  if (!best.cost || value.cost === null)
    return { less: null, words: "Two ways to put a team together." };
  const less = Math.round((1 - value.cost / best.cost) * 100);
  const lower =
    best.points === null || value.points === null
      ? null
      : Math.round(best.points - value.points);
  const price =
    less > 0
      ? `${less}% cheaper`
      : less < 0
        ? `${-less}% dearer`
        : "no cheaper here";
  const score =
    lower === null
      ? ""
      : lower === 0
        ? ", same score"
        : `, ${Math.abs(lower)} point${Math.abs(lower) === 1 ? "" : "s"} ${lower > 0 ? "lower" : "higher"}`;
  return { less, words: `Best value: ${price}${score}.` };
}
