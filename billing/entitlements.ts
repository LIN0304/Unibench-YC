import { hashApiKey } from "./keys.js";
import { ANONYMOUS_QUOTA, TIER_RANK, apiTierForPlan, type ApiQuota, type ApiTier } from "./plans.js";
import type { ApiKeyRecord, BillingStore, SubscriptionRecord } from "./store.js";

export interface Entitlement {
  accountId: string;
  apiTier: ApiTier;
  quota: ApiQuota;
  watch: boolean;
  /** True when access is kept only because a failed payment is inside the grace window. */
  inGracePeriod: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Does this subscription grant access right now?
 * - active / trialing: yes
 * - past_due: yes for `graceDays` after it first went past due (Stripe is retrying the card)
 * - anything else (canceled, unpaid, paused, incomplete…): no
 */
export function subscriptionGrantsAccess(
  s: SubscriptionRecord,
  now: Date,
  graceDays: number,
): { granted: boolean; grace: boolean } {
  if (s.status === "active" || s.status === "trialing") return { granted: true, grace: false };
  if (s.status === "past_due") {
    const since = s.pastDueSince ?? now;
    const inGrace = now.getTime() - since.getTime() <= graceDays * DAY_MS;
    return { granted: inGrace, grace: inGrace };
  }
  return { granted: false, grace: false };
}

export function computeEntitlement(
  accountId: string,
  subs: SubscriptionRecord[],
  quotas: Record<ApiTier, ApiQuota>,
  now: Date,
  graceDays: number,
): Entitlement {
  let tier: ApiTier = "free";
  let watch = false;
  let grace = false;
  for (const s of subs) {
    const { granted, grace: g } = subscriptionGrantsAccess(s, now, graceDays);
    if (!granted) continue;
    if (s.plan === "watch") watch = true;
    const t = apiTierForPlan(s.plan);
    if (t && TIER_RANK[t] > TIER_RANK[tier]) {
      tier = t;
      grace = g;
    }
  }
  return { accountId, apiTier: tier, quota: quotas[tier], watch, inGracePeriod: grace };
}

export async function entitlementForAccount(
  store: BillingStore,
  accountId: string,
  quotas: Record<ApiTier, ApiQuota>,
  now: Date,
  graceDays: number,
): Promise<Entitlement> {
  return computeEntitlement(accountId, await store.listSubscriptions(accountId), quotas, now, graceDays);
}

export async function resolveApiKey(store: BillingStore, plaintext: string, pepper: string): Promise<ApiKeyRecord | null> {
  const key = await store.findApiKeyByHash(hashApiKey(plaintext, pepper));
  return key && !key.revokedAt ? key : null;
}

export function usageWindows(now: Date): { minute: string; day: string } {
  const iso = now.toISOString(); // 2027-04-01T09:30:12.345Z
  return { minute: `m:${iso.slice(0, 16)}`, day: `d:${iso.slice(0, 10)}` };
}

export type QuotaDecision =
  | { allowed: true; tier: ApiTier | "anonymous"; remainingToday: number | null }
  | { allowed: false; reason: "per_minute" | "per_day"; tier: ApiTier; retryAfterSeconds: number };

/**
 * Counts one request against a key and says whether it is within quota.
 * Call this from the API (when it launches) before serving a keyed request.
 * Anonymous traffic (60/min per IP) belongs at the edge (Vercel Firewall rate limit), not here.
 */
export async function checkAndCountRequest(
  store: BillingStore,
  key: ApiKeyRecord,
  entitlement: Entitlement,
  now: Date,
): Promise<QuotaDecision> {
  const { minute, day } = usageWindows(now);
  const perMinute = await store.incrementUsage(key.id, minute);
  if (perMinute > entitlement.quota.perMinute) {
    return { allowed: false, reason: "per_minute", tier: entitlement.apiTier, retryAfterSeconds: 60 - now.getUTCSeconds() };
  }
  const perDay = await store.incrementUsage(key.id, day);
  const cap = entitlement.quota.perDay;
  if (cap !== null && perDay > cap) {
    const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return {
      allowed: false,
      reason: "per_day",
      tier: entitlement.apiTier,
      retryAfterSeconds: Math.ceil((tomorrow - now.getTime()) / 1000),
    };
  }
  return { allowed: true, tier: entitlement.apiTier, remainingToday: cap === null ? null : cap - perDay };
}

export { ANONYMOUS_QUOTA };
