/*
 * What the Agent monitor says of one job (agents/play.ts) at one moment: how
 * far each step is, who is at work, what has been said and handed over, and
 * the plan as a file. The pictures draw the same moment by themselves; this
 * is for the words round them, which change far less often than a frame.
 */
import { YOU } from "../agents/play";
import type { Act, ActKind, Play, Step } from "../agents/play";

export type StepIs =
  | "queued"
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "stopped";
export interface StepNow {
  is: StepIs;
  /** Things done, tries that broke included. */
  acts: number;
  /** The last of them. */
  act?: Act;
  /** How many models have given up on it. */
  broke: number;
  /** The one that has it now. */
  model?: Step["model"];
}
export interface Moment {
  /** Two moments with the same key say the same. */
  key: string;
  steps: StepNow[];
  /** The steps that are being worked on, in the order they began. */
  busy: number[];
  /** The step to look at: the last one that began. */
  last: number;
  finished: number;
  acts: number;
  over: boolean;
}
/** Things done up to a moment; they stand in the order they were done. */
export function countAt(acts: readonly { at: number }[], now: number) {
  let [from, to] = [0, acts.length];
  while (from < to) {
    const middle = (from + to) >> 1;
    if (acts[middle].at <= now) from = middle + 1;
    else to = middle;
  }
  return from;
}
export function stepNow(step: Step, now: number): StepNow {
  if (now < step.start)
    return { is: "queued", acts: 0, broke: 0, model: firstModel(step) };
  const acts = countAt(step.acts, now);
  const broke = step.tries.filter(({ end = 0 }) => end <= now).length;
  return {
    is:
      now >= step.end
        ? step.state
        : step.agent !== YOU
          ? "running"
          : now > (step.asks ?? Infinity)
            ? "done"
            : "waiting",
    ...{ acts, act: step.acts[acts - 1], broke },
    model: broke < step.tries.length ? step.tries[broke].model : step.model,
  };
}
const firstModel = ({ tries, model }: Step) => tries[0]?.model ?? model;

export function momentOf(play: Play, now: number): Moment {
  const steps = play.steps.map((step) => stepNow(step, now));
  const at = play.steps.map(({ start }, i) => ({ start, i }));
  const begun = at
    .filter(({ start }) => start <= now)
    .sort((a, b) => a.start - b.start || a.i - b.i)
    .map(({ i }) => i);
  const busy = begun.filter((i) =>
    ["running", "waiting"].includes(steps[i].is),
  );
  return {
    ...{ steps, busy, last: busy.at(-1) ?? begun.at(-1) ?? 0 },
    finished: steps.filter(({ is }) => is === "done").length,
    acts: steps.reduce((sum, { acts }) => sum + acts, 0),
    over: steps.every(({ is }) => is === "done"),
    key: steps
      .map(
        ({ is, acts, broke, model }) => `${is}${acts}.${broke}${model?.name}`,
      )
      .join(),
  };
}

/** A name in the middle of a line. */
const low = (title: string) => title[0].toLowerCase() + title.slice(1);
export const nameOf = (play: Play, agent: number) =>
  agent === YOU ? "You" : (play.agents[agent] ?? "");
export function listOf(names: readonly string[]) {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
/** The one line over the picture: what goes on now. */
export function headlineOf(play: Play, moment: Moment) {
  const { steps } = play;
  const broken = moment.steps.findIndex(({ is }) => is === "failed");
  if (broken >= 0) return `It failed: ${low(steps[broken].title)}.`;
  if (moment.steps.some(({ is }) => is === "stopped")) return "Stopped.";
  if (moment.over)
    return `Done: ${low((steps.at(-1)!.result ?? play.name).replace(/[.!?…\s]+$/, ""))}.`;
  const { busy } = moment;
  if (busy.some((i) => steps[i].agent === YOU)) return "Your word is next.";
  const names = [...new Set(busy.map((i) => nameOf(play, steps[i].agent)))];
  if (names.length > 1) return `${listOf(names)}, side by side.`;
  if (names.length) return `${names[0]}: ${low(steps[busy[0]].title)}.`;
  if (!moment.finished) return "It begins.";
  // On its way from one to the next.
  const next = moment.steps.findIndex(({ is }) => is === "queued");
  return next < 0 ? "" : `On its way to ${nameOf(play, steps[next].agent)}.`;
}

/** Something that was said in the room, and when. */
export interface Said {
  at: number;
  id: string;
  step: number;
  /** Work that changes hands, words of an agent, or a model that gave up. */
  is: "hand" | "word" | "broke" | "ask";
  /** Who hands it over; only for a hand-over. */
  from: number[];
  who: number;
  text: string;
}
export function saidIn(play: Play): Said[] {
  const { steps } = play;
  return steps
    .flatMap((step, i): Said[] => {
      if (step.start === Infinity) return [];
      const base = { step: i, from: [], who: step.agent };
      const given = Math.max(0, ...step.after.map((j) => steps[j].end));
      const from = [...new Set(step.after.map((j) => steps[j].agent))];
      const ended = step.end < play.total || step.state === "done";
      return [
        ...(from.length
          ? [
              {
                ...{ ...base, from, at: Math.min(given, step.start) },
                ...{ id: `hand-${step.id}`, is: "hand" as const },
                text: step.title,
              },
            ]
          : []),
        ...(step.agent === YOU
          ? [
              {
                ...{ ...base, at: step.start, id: `ask-${step.id}` },
                ...{ is: "ask" as const, text: step.title },
              },
            ]
          : step.tries.map(({ model, end = step.start, why }, n) => ({
              ...{ ...base, at: end, id: `broke-${step.id}-${n}` },
              ...{ is: "broke" as const },
              text: `${model?.name ?? "The first model"} gave up: ${low(why)}.`,
            }))),
        ...(ended && step.result && step.agent !== YOU
          ? [
              {
                ...{ ...base, at: step.end, id: `word-${step.id}` },
                ...{ is: "word" as const, text: step.result },
              },
            ]
          : []),
      ];
    })
    .sort((a, b) => a.at - b.at);
}

/** What the agents do, most of it first. */
export function mostDone(play: Play, now = Infinity) {
  const counts = new Map<ActKind, number>();
  for (const { acts } of play.steps)
    for (const { at, kind } of acts)
      if (at <= now) {
        const one = kind === "fail" ? "run" : kind;
        counts.set(one, (counts.get(one) ?? 0) + 1);
      }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** The plan as a file: who gets which step, and why it may start. */
export function planFile(play: Play, moment: Moment, real: boolean) {
  return {
    version: "unibench-plan/2",
    ...{ name: play.name, goal: play.goal },
    // Nobody may take a rehearsal for something that was done.
    is: real ? "a real run" : "a rehearsal: no model was called",
    steps: play.steps.map((step, i) => ({
      ...{ id: step.id, title: step.title, kind: step.kind ?? null },
      agent: nameOf(play, step.agent),
      model: step.model?.name ?? null,
      after: step.after.map((j) => play.steps[j].id),
      gaveUp: step.tries.map(({ model, why }) => ({
        ...{ model: model?.name ?? null, why },
      })),
      ...{ state: moment.steps[i].is, thingsDone: moment.steps[i].acts },
    })),
  };
}
