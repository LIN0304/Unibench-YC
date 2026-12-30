/*
 * The score router in the page: which model gets which kind of work. The same
 * rules run on the owner's computer (backend/router.py); the two are held
 * together by tests/fixtures/router-cases.json. The scores are the owner's:
 * they stay on their computer where the local server answers, else in this
 * browser.
 *
 * Two ways to choose. By score: the best one gets the work, and where several
 * are too close to call, companies share it. By value: whoever is good enough
 * counts, and the cheapest of them gets it.
 */
import start from "../../data/router/start.json";
import independent from "../../data/independent/models.json";

export type RunnerId = "claude" | "codex" | "api" | "command";
export interface Kind {
  id: string;
  name: string;
  what: string;
  /** The public test that stands in for the owner's score. */
  test?: string;
  /** The kinds whose work it looks at: nobody should check their own. */
  checks?: string[];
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
export interface Rule {
  mode: "best" | "value";
  /** By value, so many points below the best are good enough. */
  within: number;
}
export interface Settings {
  version: 1;
  models: RouterModel[];
  scores: Record<string, Record<string, number>>;
  rule: Rule;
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
/** Why the first one is first: it is the best; the scores are too close, and
    its company has the least to do; it did not make what it checks; it is the
    cheapest good one; nobody has a score. */
export type Why = "best" | "close" | "eyes" | "cheap" | "lead";
export interface Route {
  source: Source;
  why: Why;
  /** Those that were good enough to get it. */
  good: string[];
  /** Who gets it, then who takes over from them. */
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
const publicly = (take: (score: number[]) => number): Numbers =>
  Object.fromEntries(
    start.models.map(({ id, name }) => {
      const { scores = {} } = measured.get(name) ?? {};
      return [
        id,
        Object.fromEntries(
          kinds.flatMap(({ id: kind, test }) =>
            test && scores[test] ? [[kind, take(scores[test])]] : [],
          ),
        ),
      ];
    }),
  );
/** What Epoch AI measured, by model and kind of work. */
export const publicNumbers = publicly(([score]) => Math.round(score));
/** The standard error of each. */
const publicErrors = publicly(([, error]) => error ?? 0);
/** 95 in 100 times the true difference lies this many errors around. */
const SURE = 1.96;
/** A test of few questions is unsure of much: this far apart is no tie. */
const APART = 10;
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

/** The kinds whose work is looked at in a job. */
export function checkedIn({ steps }: Task) {
  const kindIn = (id: string) => steps.find((step) => step.id === id)?.kind;
  return steps
    .filter(({ kind }) => kind && kindOf(kind).checks)
    .flatMap(({ after }) => after.flatMap((id) => kindIn(id) ?? []));
}
/** Who gets which kind of work. One team for all of them, because who gets
    one kind depends on who has the others. In a job the checker is another
    than who made what is checked there; else than whoever builds or writes. */
export function teamOf(settings: Settings, task?: Task): Record<string, Route> {
  const checked = task ? checkedIn(task) : [];
  const { mode, within } = settings.rule;
  const on = settings.models.filter((model) => model.on);
  const jobs = kinds.map((kind) => {
    const of = (numbers: Numbers) =>
      on.flatMap((model, place) => {
        const score = numbers[model.id]?.[kind.id];
        return score === undefined ? [] : [{ model, place, score }];
      });
    const own = of(settings.scores);
    const scored = (own.length ? own : of(publicNumbers)).sort(
      (a, b) => b.score - a.score || cheaper(a, b) || a.place - b.place,
    );
    const error = ({ model }: One) =>
      own.length ? 0 : (publicErrors[model.id]?.[kind.id] ?? 0);
    const good = scored.filter((one) => {
      const behind = scored[0].score - one.score;
      if (mode === "value") return behind <= within;
      const [a, b] = [error(scored[0]), error(one)];
      return behind <= Math.min(APART, SURE * Math.sqrt(a * a + b * b));
    });
    return { kind, mine: own.length > 0, scored, good };
  });
  // First what only one can do, then what is left to share, then what
  // nobody has a score for; the check comes last, when it is known whose
  // work it looks at.
  const turn = ({ kind, scored, good }: (typeof jobs)[number]) =>
    !scored.length ? 2 : kind.checks ? 3 : good.length > 1 ? 1 : 0;
  const team: Record<string, Route> = {};
  const work = new Map<string, number>();
  const companyOf = ({ maker, id }: RouterModel) => maker || id;
  for (const { kind, mine, scored, good } of [...jobs].sort(
    (a, b) => turn(a) - turn(b),
  )) {
    let route: Route;
    if (!scored.length) {
      const lead = leadIn(on, settings.lead, team);
      route = {
        ...{ source: "lead", why: "lead", good: [] },
        models: [...on]
          .sort((a, b) => Number(b.id === lead) - Number(a.id === lead))
          .map(({ id }) => ({ id, score: null })),
      };
    } else {
      const looksAt = checked.length ? checked : (kind.checks ?? []);
      const makers = (kind.checks ? looksAt : []).flatMap((id) => {
        const first = team[id]?.models[0]?.id;
        return on.filter((model) => model.id === first).map(companyOf);
      });
      const made = ({ model }: One) =>
        Number(makers.includes(companyOf(model)));
      const load = ({ model }: One) => work.get(companyOf(model)) ?? 0;
      const ranked = [...good].sort((a, b) =>
        mode === "value"
          ? cheaper(a, b) ||
            made(a) - made(b) ||
            b.score - a.score ||
            a.place - b.place
          : made(a) - made(b) ||
            load(a) - load(b) ||
            b.score - a.score ||
            cheaper(a, b) ||
            a.place - b.place,
      );
      const [first] = ranked;
      // By value the next one is the next cheapest, by score the next best.
      const order =
        mode === "value"
          ? [...ranked, ...scored.filter((one) => !good.includes(one))]
          : [first, ...scored.filter((one) => one !== first)];
      route = {
        source: mine ? "yours" : "public",
        why:
          mode === "value"
            ? cheaper(first, scored[0]) < 0
              ? "cheap"
              : "best"
            : good.length < 2
              ? "best"
              : !made(first) && good.some(made)
                ? "eyes"
                : "close",
        good: good.map(({ model }) => model.id),
        models: order.map(({ model, score }) => ({ id: model.id, score })),
      };
    }
    team[kind.id] = route;
    const got = on.find(({ id }) => id === route.models[0]?.id);
    if (got) work.set(companyOf(got), (work.get(companyOf(got)) ?? 0) + 1);
  }
  return team;
}
interface One {
  model: RouterModel;
  place: number;
  score: number;
}
const costOf = ({ model }: One) => model.price ?? Infinity;
/** Infinity less itself is no number. */
const cheaper = (a: One, b: One) =>
  costOf(a) === costOf(b) ? 0 : costOf(a) < costOf(b) ? -1 : 1;
/** The one the owner named, else the one that plans. */
const leadIn = (
  on: readonly RouterModel[],
  named: string,
  team: Record<string, Route>,
) =>
  on.find(({ id }) => id === named)?.id ??
  team[kinds[0].id]?.models[0]?.id ??
  on[0]?.id ??
  "";
/** The model that plans, and gets what nobody has a score for. */
export const leadOf = (settings: Settings) =>
  leadIn(
    settings.models.filter((model) => model.on),
    settings.lead,
    teamOf(settings),
  );
export const route = (settings: Settings, kind: string): Route =>
  teamOf(settings)[kind];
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
const KEPT_RULE = "unibench-router-rule-v1";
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
    return {
      version: 1,
      models: models.map((model) => ({
        ...model,
        model: typeof model.model === "string" ? model.model : "",
        price: typeof model.price === "number" ? model.price : null,
        on: model.on !== false,
      })),
      scores,
      rule: ruleOf(data.rule),
      lead: typeof data.lead === "string" ? data.lead : "",
    };
  } catch {
    return null;
  }
}
const ruleOf = (rule: unknown): Rule => {
  const { mode, within } = (rule ?? {}) as Partial<Rule>;
  return {
    mode: mode === "value" ? "value" : "best",
    within: Number.isInteger(within)
      ? Math.min(50, Math.max(0, within!))
      : startSettings().rule.within,
  };
};
export function keptSettings(): Settings {
  try {
    const kept = readSettings(localStorage.getItem(KEPT));
    if (kept) return kept;
    const rule = localStorage.getItem(KEPT_RULE);
    return {
      ...startSettings(),
      ...(rule ? { rule: ruleOf(JSON.parse(rule)) } : {}),
    };
  } catch {
    return startSettings();
  }
}
/** Only the way to choose: a reader who has set nothing else goes on with the
    site's own list of models, which is kept up to date. */
export function keepRule(rule: Rule) {
  try {
    const kept = readSettings(localStorage.getItem(KEPT));
    if (kept) return keepSettings({ ...kept, rule });
    localStorage.setItem(KEPT_RULE, JSON.stringify(rule));
    return true;
  } catch {
    return false;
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
