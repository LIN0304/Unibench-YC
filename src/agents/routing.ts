/*
 * The score router in the page: which model gets which kind of work. The same
 * rules run on the owner's computer (backend/router.py); the two are held
 * together by tests/fixtures/router-cases.json. The scores are the owner's:
 * they stay on their computer where the local server answers, else in this
 * browser.
 */
import start from "../../data/router/start.json";
import independent from "../../data/independent/models.json";

export type RunnerId = "claude" | "codex" | "api" | "command";
export interface Kind {
  id: string;
  name: string;
  what: string;
  test?: string;
}
export interface Api {
  url: string;
  format: string;
  /** The NAME of the variable that holds the key, never the key. */
  key: string;
}
export interface RouterModel {
  id: string;
  name: string;
  maker: string;
  runner: RunnerId;
  /** What the runner calls it. */
  model: string;
  price: number | null;
  on: boolean;
  api?: Api;
  command?: string;
  extra?: string;
}
export interface Settings {
  version: 1;
  models: RouterModel[];
  scores: Record<string, Record<string, number>>;
  rule: { mode: "best" | "value"; within: number };
  lead: string;
  updatedAt?: string;
}
export interface Task {
  id: string;
  name: string;
  goal: string;
  agents: { id: string; name: string }[];
  steps: {
    id: string;
    title: string;
    agent: string;
    kind?: string;
    after: string[];
    do?: string;
    /** A rehearsal: one letter for each thing done, what it is, and the end. */
    acts?: string;
    says?: string[];
    result?: string;
  }[];
}
export type Source = "yours" | "public" | "lead";
export interface Route {
  source: Source;
  /** Best first. */
  models: { id: string; score: number | null }[];
}

export const kinds = start.kinds as Kind[];
export const tasks = start.tasks as Task[];
export const makersApi = start.api as Record<string, Api>;
export const kindOf = (id: string) => kinds.find((kind) => kind.id === id)!;

interface Measured {
  name: string;
  scores: Record<string, number[]>;
  price?: number[];
}
const measured = new Map(
  (independent.models as unknown as Measured[]).map((one) => [one.name, one]),
);
export type Numbers = Record<string, Record<string, number>>;
/** What Epoch AI measured, by model and kind of work. */
export const publicNumbers: Numbers = Object.fromEntries(
  start.models.map(({ id, name }) => {
    const { scores = {} } = measured.get(name) ?? {};
    return [
      id,
      Object.fromEntries(
        kinds.flatMap(({ id: kind, test }) =>
          test && scores[test] ? [[kind, Math.round(scores[test][0])]] : [],
        ),
      ),
    ];
  }),
);
export const startSettings = (): Settings => ({
  version: 1,
  models: start.models.map((model) => ({
    ...model,
    runner: model.runner as RunnerId,
    price: measured.get(model.name)?.price?.[0] ?? null,
    on: true,
  })),
  scores: {},
  rule: { mode: "best", within: 5 },
  lead: "",
});

/** The model that plans, and gets what nobody has a score for. */
export function leadOf({ models, scores, lead }: Settings) {
  const on = models.filter((model) => model.on);
  if (on.some((model) => model.id === lead)) return lead;
  const plan = kinds[0].id;
  const best = (numbers: Numbers) => {
    let first: { id: string; score: number } | null = null;
    for (const { id } of on) {
      const score = numbers[id]?.[plan];
      if (score !== undefined && (!first || score > first.score))
        first = { id, score };
    }
    return first?.id;
  };
  return best(scores) ?? best(publicNumbers) ?? on[0]?.id ?? "";
}
export function route(settings: Settings, kind: string): Route {
  const on = settings.models.filter((model) => model.on);
  const of = (numbers: Numbers) =>
    on.flatMap((model, place) => {
      const score = numbers[model.id]?.[kind];
      return score === undefined ? [] : [{ model, place, score }];
    });
  const own = of(settings.scores);
  const scored = own.length ? own : of(publicNumbers);
  if (!scored.length) {
    const lead = leadOf(settings);
    return {
      source: "lead",
      models: [...on]
        .sort((a, b) => Number(b.id === lead) - Number(a.id === lead))
        .map(({ id }) => ({ id, score: null })),
    };
  }
  type One = (typeof scored)[number];
  const cost = ({ model }: One) => model.price ?? Infinity;
  /** Infinity less itself is no number. */
  const cheaper = (a: One, b: One) =>
    cost(a) === cost(b) ? 0 : cost(a) < cost(b) ? -1 : 1;
  scored.sort(
    (a, b) => b.score - a.score || cheaper(a, b) || a.place - b.place,
  );
  const { mode, within } = settings.rule;
  const floor = mode === "value" ? scored[0].score - within : Infinity;
  const good = scored
    .filter(({ score }) => score >= floor)
    .sort((a, b) => cheaper(a, b) || b.score - a.score || a.place - b.place);
  const ranked = [...good, ...scored.filter((one) => !good.includes(one))];
  return {
    source: own.length ? "yours" : "public",
    models: ranked.map(({ model, score }) => ({ id: model.id, score })),
  };
}
/** The model that gets a kind of work now. */
export function winnerOf(settings: Settings, kind: string) {
  const id = route(settings, kind).models[0]?.id;
  return settings.models.find((model) => model.id === id);
}

/* ---- Where the settings live --------------------------------------------- */
/** What the local server tells about this computer (backend/local.py). */
export interface Local {
  saved: boolean;
  settings: Settings;
  states: Record<string, { ready: boolean; why: string }>;
  found: { claude: string | null; codex: string | null };
  keys: Record<string, boolean>;
}
const KEPT = "unibench-router-v1";
/** Something that may be settings: the page never trusts what it kept. */
export function readSettings(text: string | null): Settings | null {
  if (!text) return null;
  try {
    const data = JSON.parse(text) as Partial<Settings>;
    if (data.version !== 1 || !Array.isArray(data.models)) return null;
    const models = data.models.filter(
      (model) =>
        typeof model?.id === "string" &&
        typeof model.name === "string" &&
        typeof model.maker === "string" &&
        ["claude", "codex", "api", "command"].includes(model.runner),
    );
    if (!models.length) return null;
    const known = new Set(kinds.map(({ id }) => id));
    const scores: Settings["scores"] = {};
    for (const { id } of models) {
      const own = Object.entries(data.scores?.[id] ?? {}).filter(
        ([kind, score]) =>
          known.has(kind) &&
          Number.isInteger(score) &&
          score >= 0 &&
          score <= 100,
      );
      if (own.length) scores[id] = Object.fromEntries(own);
    }
    const within = data.rule?.within;
    return {
      version: 1,
      models: models.map((model) => ({
        ...model,
        model: typeof model.model === "string" ? model.model : "",
        price: typeof model.price === "number" ? model.price : null,
        on: model.on !== false,
      })),
      scores,
      rule: {
        mode: data.rule?.mode === "value" ? "value" : "best",
        within: Number.isInteger(within)
          ? Math.min(50, Math.max(0, within!))
          : 5,
      },
      lead: typeof data.lead === "string" ? data.lead : "",
    };
  } catch {
    return null;
  }
}
export function keptSettings(): Settings {
  try {
    return readSettings(localStorage.getItem(KEPT)) ?? startSettings();
  } catch {
    return startSettings();
  }
}
export function keepSettings(settings: Settings) {
  try {
    localStorage.setItem(KEPT, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
/** Only a page this computer serves has a local server behind it. */
export const mayBeLocal = () =>
  ["127.0.0.1", "localhost"].includes(window.location.hostname);
export async function ask<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    cache: "no-store",
  });
  const told = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(told.error ?? `Answer ${response.status}`);
  return told;
}
export async function readLocal(): Promise<Local | null> {
  if (!mayBeLocal()) return null;
  try {
    return await ask<Local>("/api/router");
  } catch {
    return null;
  }
}
