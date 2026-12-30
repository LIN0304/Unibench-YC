/*
 * The live model list on the page: one shared copy, asked for once a minute
 * while a view that shows it is open and the tab is visible. The endpoint is
 * api/new-models.js; what a row holds is decided in model-feed.js.
 */
import { useSyncExternalStore } from "react";
import {
  KIND_WORDS,
  isMainCompany,
  sinceTime,
  type Feed,
  type LiveModel,
  type ModelPrice,
} from "../../supabase/functions/_shared/model-feed.js";
import { isHeld, modelKey, today, windowOn } from "./publicModels";

export {
  KIND_WORDS,
  isMainCompany,
  money,
  priceWords,
  sinceTime,
  sinceWords,
  tokens,
} from "../../supabase/functions/_shared/model-feed.js";
import { makerWords } from "./makerNames";
export type { LiveModel, ModelPrice };

export const POLL_MS = 60_000;
const RETRY_MS = 15_000;
const NEW_DAYS = 3;
const DAY_MS = 86_400_000;

export interface LiveModels {
  /** "failed" with a feed still there means the last list, now ageing. */
  status: "loading" | "ready" | "failed";
  feed: Feed<LiveModel> | null;
  /** Models that came while this page was open, newest first. */
  arrived: string[];
}

let state: LiveModels = { status: "loading", feed: null, arrived: [] };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let asking = false;
let askedAt = 0;

const publish = (next: LiveModels) => {
  state = next;
  for (const listener of listeners) listener();
};

/** The endpoint's answer, or null when it is not one (a host without it). */
export function readFeed(json: unknown): Feed<LiveModel> | null {
  const feed = json as Feed<LiveModel> | null;
  if (!feed || !Array.isArray(feed.models) || !Array.isArray(feed.sources))
    return null;
  const models = feed.models.filter(
    (model) =>
      typeof model?.id === "string" &&
      typeof model.name === "string" &&
      typeof model.company === "string" &&
      /^https:\/\//.test(model.url) &&
      // A model on its maker's list alone may still be for a chosen few.
      (model.from?.includes("openrouter") || !isHeld(model.name, model.id)),
  );
  return models.length && Number.isFinite(Date.parse(feed.checkedAt))
    ? { ...feed, models }
    : null;
}

async function ask() {
  if (asking) return;
  asking = true;
  askedAt = Date.now();
  try {
    const response = await fetch("/api/new-models", {
      signal: AbortSignal.timeout(20_000),
    });
    const feed = response.ok ? readFeed(await response.json()) : null;
    if (!feed) throw new Error(`HTTP ${response.status}`);
    const before = state.feed && new Set(state.feed.models.map((m) => m.id));
    // A list that lost a source and got it back is not a list of new models.
    const whole = (f: Feed<LiveModel> | null) => f?.sources.every((s) => s.ok);
    const fresh =
      before && whole(state.feed) && whole(feed)
        ? feed.models.filter((m) => !before.has(m.id)).map((m) => m.id)
        : [];
    publish({
      status: "ready",
      feed,
      arrived: [...fresh, ...state.arrived],
    });
  } catch {
    publish({ ...state, status: "failed" });
  } finally {
    asking = false;
    schedule();
  }
}

function schedule() {
  clearTimeout(timer);
  if (!listeners.size || document.hidden) return;
  const wait = state.status === "failed" ? RETRY_MS : POLL_MS;
  timer = setTimeout(ask, Math.max(0, askedAt + wait - Date.now()));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", schedule);
    schedule();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    document.removeEventListener("visibilitychange", schedule);
    clearTimeout(timer);
  };
}

/** The day a model reached an API, counted from the epoch; 0 for no date. */
export const sinceDay = ({ since }: LiveModel) =>
  Math.floor(sinceTime(since) / DAY_MS);
/**
 * What a page shows without being asked: a main company's models from the
 * last sixty days, and whatever the reader added.
 */
export function currentModels(
  models: readonly LiveModel[],
  mine: readonly string[],
  day = today(),
): LiveModel[] {
  const { from } = windowOn(day);
  const own = new Set(mine);
  return models.filter(
    (model) =>
      own.has(modelKey(model.name)) ||
      (isMainCompany(model.company) && sinceDay(model) >= from),
  );
}

export const useLiveModels = () => useSyncExternalStore(subscribe, () => state);

/** On an API for less than three days. */
export const isNew = (model: LiveModel, now = Date.now()) => {
  const age = now - sinceTime(model.since);
  return age < NEW_DAYS * DAY_MS;
};

/** The whole moment, for a title: "Dec 21, 2026, 18:22 UTC". */
export function sinceExact(since: string | null): string {
  if (!since) return "Neither list gives a date";
  const day = new Date(sinceTime(since)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return since.includes("T") ? `${day}, ${since.slice(11, 16)} UTC` : day;
}

export type SortBy = "newest" | "cheapest" | "name";
export interface Filters {
  query: string;
  company: string;
  kind: string;
  sort: SortBy;
}

/** What a price sorts by: dollars per million input tokens, else last. */
const cost = (price: ModelPrice | null) =>
  price?.unit === "free"
    ? 0
    : price?.unit === "tokens"
      ? (price.input ?? price.output ?? price.image ?? Infinity)
      : Infinity;

export function pick(models: LiveModel[], filters: Filters): LiveModel[] {
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = models.filter((model) => {
    if (filters.company && model.company !== filters.company) return false;
    if (filters.kind && model.kind !== filters.kind) return false;
    const text =
      `${model.name} ${makerWords(model.company)} ${model.id}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  // The feed is newest first already.
  if (filters.sort === "newest") return rows;
  return [...rows].sort((a, b) =>
    filters.sort === "name"
      ? a.name.localeCompare(b.name, "en", { numeric: true })
      : cost(a.price) - cost(b.price) || a.name.localeCompare(b.name),
  );
}

/** A cell a spreadsheet reads as text, never as a formula. */
const cell = (value: string | number | null | undefined) => {
  if (typeof value === "number") return String(value);
  const text = value ?? "";
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function modelsCsv(models: LiveModel[]): string {
  const head =
    "model,company,type,input_usd_per_1m,output_usd_per_1m,image_output_usd_per_1m,usd_per_request,price_from,context_tokens,on_api_since,id,link";
  const rows = models.map(({ price, ...model }) => {
    const per = price?.unit === "tokens" ? price : null;
    return [
      model.name,
      model.company,
      KIND_WORDS[model.kind],
      per?.input ?? (price?.unit === "free" ? 0 : null),
      per?.output ?? (price?.unit === "free" ? 0 : null),
      per?.image,
      price?.unit === "request" ? price.amount : null,
      price ? (price.by === "maker" ? "maker" : "OpenRouter") : null,
      model.context,
      model.since,
      model.id,
      model.url,
    ]
      .map(cell)
      .join(",");
  });
  return [head, ...rows].join("\r\n") + "\r\n";
}
