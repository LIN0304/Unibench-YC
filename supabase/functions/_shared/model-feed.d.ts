export type ModelKind =
  | "text"
  | "image"
  | "video"
  | "speech"
  | "audio"
  | "transcription"
  | "embeddings"
  | "rerank"
  | "decisions";
export type FeedSourceName = "openrouter" | "models.dev";
/** Dollars; "tokens" is per million. `tier`: the price rises above this many prompt tokens. */
export type ModelPrice =
  | {
      unit: "tokens";
      input: number | null;
      output: number | null;
      image?: number;
      tier?: number;
      by: "maker" | "openrouter";
    }
  | { unit: "request"; amount: number; by: "openrouter" }
  | { unit: "free"; by: "openrouter" };
export interface LiveModel {
  id: string;
  name: string;
  company: string;
  kind: ModelKind;
  context: number | null;
  open: boolean;
  /** An exact UTC minute, or a day when that is all the source gives. */
  since: string | null;
  price: ModelPrice | null;
  url: string;
  from: FeedSourceName[];
}
export interface FeedModel extends LiveModel {
  /** Every name the model goes by; never sent to the page. */
  keys: string[];
  /** The plain name of a dated version, until the two lists are merged. */
  versionOf?: string;
}
export interface FeedSource {
  name: FeedSourceName;
  ok: boolean;
  at: number | null;
  error?: string;
}
export interface Feed<Model = FeedModel> {
  checkedAt: string;
  sources: FeedSource[];
  models: Model[];
}
export type FeedMemory = Partial<
  Record<FeedSourceName, { rows: FeedModel[]; etag: string; at: number }>
>;
export const OPENROUTER_URL: string;
export const MODELS_DEV_URL: string;
/** One of the companies whose models the site shows without being asked. */
export function isMainCompany(company: string): boolean;
export const KIND_WORDS: Record<ModelKind, string>;
export function parseOpenRouter(json: unknown): FeedModel[];
export function parseModelsDev(json: unknown): FeedModel[];
export function mergeFeeds(
  openRouter?: FeedModel[],
  modelsDev?: FeedModel[],
): FeedModel[];
export function loadFeed(options?: {
  fetch?: typeof fetch;
  memory?: FeedMemory;
  now?: () => number;
}): Promise<Feed>;
export function sinceTime(since: string | null): number;
export function sinceWords(since: string | null, now?: number): string;
export function money(value: number | null | undefined): string;
export function tokens(value: number | null): string;
export function priceWords(price: ModelPrice | null): string;
