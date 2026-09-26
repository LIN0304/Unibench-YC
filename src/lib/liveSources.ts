export interface SourceState {
  status: string;
  checkedAt?: string | null;
  lastSuccessAt?: string | null;
  sha256?: string | null;
  contentChanged?: boolean;
  error?: string | null;
  pricingStatus?: string;
  pricingError?: string | null;
}
export interface LiveSource {
  id: string;
  kind: string;
  name: string;
  url: string;
  host: string;
  relatedIds: string[];
  state: SourceState;
}
export interface LiveStatus {
  service: string;
  registryVersion: string;
  counts: Record<string, number>;
  refresh: {
    running: boolean;
    queued: number;
    completed: number;
    total: number;
  };
  monitor: {
    enabled: boolean;
    intervalSeconds: number;
    nextRunAt: string | null;
    sourceIds?: string[];
  };
  lastEventId: number;
  events?: {
    id: number;
    type: string;
    sourceId?: string;
    message: string;
    at: string;
  }[];
}
export interface PriceTier {
  id: string;
  label: string;
  currency: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  conditions: string;
  cacheWrite5m?: number | null;
  cacheWrite1h?: number | null;
  cacheWrite?: number | null;
}
export interface ModelPrice {
  modelId: string;
  modelName: string;
  provider: string;
  currency: string;
  unit: string;
  input: number | null;
  cachedInput: number | null;
  output: number | null;
  priceStatus: "verified" | "not-published" | "unavailable";
  sourceUrl: string;
  verifiedAt: string | null;
  conditions: string;
  tiers: PriceTier[];
  pricingReferenceModelId?: string;
  conditionsSources?: {
    url: string;
    verifiedAt: string;
    sha256: string;
    scope: string;
    modelIds: string[];
  }[];
  stale?: boolean;
  freshness?: {
    status: string;
    checkedAt?: string;
    lastSuccessAt?: string;
    error?: string;
  };
}
export interface PricingSnapshot {
  schemaVersion: number;
  verifiedAt: string;
  scope: string;
  models: ModelPrice[];
}

export function priceLabel(value: number | null | undefined, currency: string) {
  if (value == null || !Number.isFinite(value)) return "Not verified";
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(value);
}
export function sourceTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not fetched";
  return new Date(value).toLocaleString("en-GB", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  });
}
export async function liveRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    signal: init?.signal || AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.error === "string"
        ? body.error
        : `Local service returned HTTP ${response.status}.`,
    );
  }
  return response.json() as Promise<T>;
}
