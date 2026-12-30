/*
 * One job as it was done, or as it is rehearsed: who did which step, when,
 * and every single thing they did on the way. The pictures (pictures.ts) are
 * drawn from this alone, so a rehearsal and a real run look the same.
 */
import { route, tasks, teamOf } from "./routing";
import type { Route, RouterModel, Settings, Task } from "./routing";

export const actKinds = [
  "think",
  "search",
  "read",
  "run",
  "write",
  "fail",
] as const;
export type ActKind = (typeof actKinds)[number];
export const actWords: Record<ActKind, [one: string, many: string]> = {
  think: ["Thought", "Think"],
  search: ["Searched", "Search"],
  read: ["Read", "Read"],
  run: ["Ran something", "Run"],
  write: ["Wrote", "Write"],
  fail: ["Tried, and it failed", "Fail"],
};
const letters: Record<string, ActKind> = {
  ...{ t: "think", s: "search", r: "read", x: "run", w: "write", f: "fail" },
};
export interface Act {
  at: number;
  kind: ActKind;
  text?: string;
}
export type StepState =
  | "queued"
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "stopped";
/** A model that was at a step and could not finish it. */
export interface Try {
  model?: { name: string; maker: string };
  /** When the next one took over, where it is known. */
  end?: number;
  why: string;
}
export interface Step {
  id: string;
  title: string;
  /** The place of its agent, or -1 for the reader. */
  agent: number;
  /** The kind of work, as the router names it. */
  kind?: string;
  /** The one that does it, or that took it over last. */
  model?: { name: string; maker: string };
  /** Why it went to whom, and who is next. */
  route?: Route;
  /** Those that would have had it, but cannot run on this computer. */
  skipped?: { name: string; why: string }[];
  tries: Try[];
  /** What came out of it, in a few words. */
  result?: string;
  /** Where in the list its work comes from. */
  after: number[];
  start: number;
  end: number;
  /** When the reader says yes, in a rehearsal: it stops there. */
  asks?: number;
  acts: Act[];
  state: StepState;
}
export interface Play {
  name: string;
  goal: string;
  agents: string[];
  steps: Step[];
  /** How long it takes, in its own time. */
  total: number;
  /** One second of a real run, or one thing done in a rehearsal. */
  unit: "act" | "second";
  /** The step that waits for the reader now, in a real run. */
  waits: boolean;
}
export const YOU = -1;

/** From one agent to the next, in things done. */
const WAY = 1.6;
const GATE = 2.4;
/** What the reader changes in a rehearsal, by step. */
export interface Changes {
  /** It breaks after so many things done, and the next best model has it. */
  breaks?: Record<string, number>;
  /** It goes to this model, whatever the scores say. */
  given?: Record<string, string>;
}
/** The models for a step, the one that gets it first. */
export function orderOf(settings: Settings, ranked: Route, given?: string) {
  const models = ranked.models.flatMap(({ id }) => {
    const model = settings.models.find((one) => one.id === id);
    return model ? [model] : [];
  });
  const first = settings.models.find((model) => model.on && model.id === given);
  return first ? [first, ...models.filter((model) => model !== first)] : models;
}
/** The job with nobody at work: every step as long as its list of acts. */
export function rehearse(
  task: Task,
  settings: Settings,
  { breaks = {}, given = {} }: Changes = {},
): Play {
  const steps: Step[] = [];
  const place = new Map(task.steps.map(({ id }, i) => [id, i]));
  const free = new Map<number, number>();
  const team = teamOf(settings, task);
  for (const step of task.steps) {
    const agent =
      step.agent === "you"
        ? YOU
        : task.agents.findIndex(({ id }) => id === step.agent);
    const after = step.after.map((id) => place.get(id)!);
    const start = Math.max(
      ...after.map((i) => steps[i].end + WAY),
      free.has(agent) ? free.get(agent)! + WAY : 0.6,
    );
    const whole = [...(step.acts ?? "")].map((letter, i) => ({
      ...{ kind: letters[letter], text: step.says?.[i] },
    }));
    const ranked = step.kind ? team[step.kind] : undefined;
    const order: RouterModel[] = ranked
      ? orderOf(settings, ranked, given[step.id])
      : [];
    const acts: Act[] = [];
    const tries: Try[] = [];
    let from = start;
    const broke = breaks[step.id];
    if (broke !== undefined && order.length > 1) {
      const why = "It broke off";
      const parts = [...whole.slice(0, broke), { kind: "fail", text: why }];
      for (const [i, part] of parts.entries())
        acts.push({ ...(part as Act), at: from + 0.4 + i });
      from += parts.length + WAY;
      tries.push({ model: order[0], end: from - WAY, why });
    }
    for (const [i, part] of whole.entries())
      acts.push({ ...part, at: from + 0.4 + i });
    const end = from + (agent === YOU ? GATE : whole.length + 0.6);
    free.set(agent, end);
    steps.push({
      ...{ id: step.id, title: step.title, agent, after, start, end, acts },
      ...{ model: order[tries.length], tries, state: "done" },
      ...{ kind: step.kind, result: step.result, route: ranked },
      ...(agent === YOU ? { asks: start + GATE / 2 } : {}),
    });
  }
  return {
    ...{ name: task.name, goal: task.goal, steps, unit: "act", waits: false },
    agents: task.agents.map(({ name }) => name),
    total: Math.max(...steps.map(({ end }) => end)) + 0.8,
  };
}
export const taskOf = (id: string) =>
  tasks.find((task) => task.id === id) ?? tasks[0];

/** A run as the local server tells it (backend/runs.py). */
export interface Run {
  id: string;
  name: string;
  goal: string;
  status: "running" | "waiting" | "done" | "failed" | "stopped";
  error: string;
  seconds: number;
  folder: string;
  agents: { id: string; name: string }[];
  steps: {
    id: string;
    title: string;
    agent: string;
    after: string[];
    status: StepState;
    kind?: string | null;
    model: string | null;
    route?: Route | null;
    skipped?: { model: string; why: string }[];
    began?: number;
    ended?: number;
    acts: { at: number; kind: string; text: string }[];
    tries: { model: string; why: string; at?: number }[];
    tokens: number;
    cost: number | null;
    output: string;
  }[];
}
export function playOf(run: Run, settings: Settings): Play {
  const { models } = settings;
  const place = new Map(run.steps.map(({ id }, i) => [id, i]));
  const now = Math.max(1, run.seconds);
  // The reader may be away for an hour: their time is not the agents' time.
  const gates = run.steps
    .filter((step) => step.agent === "you" && step.began !== undefined)
    .map((step) => [step.began!, step.ended ?? now] as const);
  const kept = Math.max(2, now * 0.04);
  const at = (seconds: number) =>
    gates.reduce((sum, [from, to]) => {
      const cut = Math.max(0, to - from - kept);
      return seconds >= to
        ? sum - cut
        : seconds > from
          ? sum - ((seconds - from) / (to - from)) * cut
          : sum;
    }, seconds);
  // A little beyond now, so that what has just begun is seen to have.
  const total = at(now) * 1.03 + 0.3;
  return {
    ...{ name: run.name, goal: run.goal, unit: "second", total },
    agents: run.agents.map(({ name }) => name),
    waits: run.status === "waiting",
    steps: run.steps.map((step) => {
      const began = step.began === undefined ? Infinity : at(step.began);
      return {
        ...{ id: step.id, title: step.title, state: step.status },
        agent:
          step.agent === "you"
            ? YOU
            : run.agents.findIndex(({ id }) => id === step.agent),
        model: models.find(({ id }) => id === step.model),
        kind: step.kind ?? undefined,
        // A run from before it was kept tells what the scores say now.
        route:
          step.route ?? (step.kind ? route(settings, step.kind) : undefined),
        skipped: step.skipped?.map(({ model, why }) => ({
          ...{
            why,
            name: models.find(({ id }) => id === model)?.name ?? model,
          },
        })),
        tries: step.tries.map(({ model, why, at: when }) => ({
          ...{ why, model: models.find(({ id }) => id === model) },
          end: when === undefined ? undefined : at(when),
        })),
        // The first line of what it wrote, without the signs of a heading.
        result: step.output.match(/[^\s#*>-].*/)?.[0].replace(/[*_`]+/g, ""),
        after: step.after.map((id) => place.get(id)!),
        start: began,
        end:
          step.ended !== undefined
            ? at(step.ended)
            : began < Infinity
              ? total
              : Infinity,
        acts: step.acts.map((act) => ({
          at: at(act.at),
          text: act.text,
          kind: actKinds.includes(act.kind as ActKind)
            ? (act.kind as ActKind)
            : "run",
        })),
      };
    }),
  };
}

/** How long it takes side by side, and one after another. */
export function savedBy({ steps }: Play) {
  const work = steps.filter(
    ({ agent, start }) => agent !== YOU && start < Infinity,
  );
  const alone = work.reduce((sum, { start, end }) => sum + end - start, 0);
  const edges = work
    .flatMap(({ start, end }) => [
      [start, 1],
      [end, -1],
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let [busy, from, together] = [0, 0, 0];
  for (const [time, by] of edges) {
    if (!busy) from = time;
    busy += by;
    if (!busy) together += time - from;
  }
  return { alone, together };
}
/** Which step is on at a moment: the last that has started. */
export const stepAt = ({ steps }: Play, time: number) =>
  Math.max(
    0,
    steps.reduce(
      (best, { start }, i) =>
        start <= time && start >= (steps[best]?.start ?? -1) ? i : best,
      0,
    ),
  );
