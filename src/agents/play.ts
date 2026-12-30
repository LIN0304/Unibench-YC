/*
 * One job as it was done, or as it is rehearsed: who did which step, when,
 * and every single thing they did on the way. The pictures (pictures.ts) are
 * drawn from this alone, so a rehearsal and a real run look the same.
 */
import { tasks, winnerOf } from "./routing";
import type { RouterModel, Settings, Task } from "./routing";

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
export interface Step {
  id: string;
  title: string;
  /** The place of its agent, or -1 for the reader. */
  agent: number;
  model?: { name: string; maker: string };
  /** Where in the list its work comes from. */
  after: number[];
  start: number;
  end: number;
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
/** The job with nobody at work: every step as long as its list of acts. */
export function rehearse(task: Task, settings: Settings): Play {
  const steps: Step[] = [];
  const place = new Map(task.steps.map(({ id }, i) => [id, i]));
  const free = new Map<number, number>();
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
    const acts = [...(step.acts ?? "")].map((letter, i) => ({
      ...{ at: start + 0.4 + i, kind: letters[letter] },
    }));
    const end = start + (agent === YOU ? GATE : acts.length + 0.6);
    free.set(agent, end);
    const model: RouterModel | undefined = step.kind
      ? winnerOf(settings, step.kind)
      : undefined;
    steps.push({
      ...{ id: step.id, title: step.title, agent, after, start, end, acts },
      ...{ model, state: "done" },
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
    model: string | null;
    began?: number;
    ended?: number;
    acts: { at: number; kind: string; text: string }[];
    tries: { model: string; why: string }[];
    tokens: number;
    cost: number | null;
    output: string;
  }[];
}
export function playOf(run: Run, models: readonly RouterModel[]): Play {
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
