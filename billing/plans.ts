/**
 * UniBench commercial plans.
 *
 * Every number here comes from "UniBench business and commercial plan" (Dec 2026),
 * where all prices are proposals to test with the first customers. Nothing here is
 * confirmed: `confirmed: false` on each plan is deliberate. Change prices in Stripe
 * (Products → Prices) and point the STRIPE_PRICE_* env vars at the new price ids;
 * `amountCents` is only used for display, sanity checks and the study invoices.
 */

export type PlanId = "free" | "pro" | "partner" | "watch" | "study" | "design_partner_study";

/** Plans that grant API access. Watch and studies are services, not API tiers. */
export type ApiTier = "free" | "pro" | "partner";

export interface ApiQuota {
  /** Requests per minute for one key. */
  perMinute: number;
  /** Requests per UTC day for one key. `null` means no daily cap. */
  perDay: number | null;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  kind: "free" | "subscription" | "one_time";
  /** USD cents. For partner this is the floor ("from $2,500/month"). */
  amountCents: number;
  currency: "usd";
  interval?: "month";
  /** Env var holding the Stripe Price id for this plan (subscriptions only). */
  priceEnv?: string;
  /** Can a customer buy it from the website without talking to us? */
  selfServe: boolean;
  /** Stripe Tax product tax code. Verify in Stripe Tax before going live. */
  taxCode?: string;
  /** False until the founders confirm the number. */
  confirmed: boolean;
  /** Where the number came from or what is assumed. */
  note: string;
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free",
    kind: "free",
    amountCents: 0,
    currency: "usd",
    selfServe: true,
    confirmed: false,
    note: "Site, anonymous API, free key and bulk snapshots stay free (business plan).",
  },
  pro: {
    id: "pro",
    name: "Pro API",
    kind: "subscription",
    amountCents: 14_900,
    currency: "usd",
    interval: "month",
    priceEnv: "STRIPE_PRICE_PRO",
    selfServe: true,
    // SaaS / electronically supplied services. Verify the exact code in Stripe Tax.
    taxCode: "txcd_10103000",
    confirmed: false,
    note: "$149/month proposed in the business plan.",
  },
  partner: {
    id: "partner",
    name: "Partner licence",
    kind: "subscription",
    amountCents: 250_000,
    currency: "usd",
    interval: "month",
    priceEnv: "STRIPE_PRICE_PARTNER",
    selfServe: false,
    taxCode: "txcd_10103000",
    confirmed: false,
    note: "From $2,500/month, contracted per customer (business plan).",
  },
  watch: {
    id: "watch",
    name: "Watch",
    kind: "subscription",
    amountCents: 200_000,
    currency: "usd",
    interval: "month",
    priceEnv: "STRIPE_PRICE_WATCH",
    selfServe: false,
    // Human-run evaluation work: treat as a professional service. Verify in Stripe Tax.
    taxCode: "txcd_20030000",
    confirmed: false,
    note: "$2,000/month for a study re-run at most monthly (business plan).",
  },
  study: {
    id: "study",
    name: "Decision study",
    kind: "one_time",
    amountCents: 1_500_000,
    currency: "usd",
    selfServe: false,
    taxCode: "txcd_20030000",
    confirmed: false,
    note: "$15,000 per study, invoiced (business plan).",
  },
  design_partner_study: {
    id: "design_partner_study",
    name: "Decision study (design partner)",
    kind: "one_time",
    amountCents: 600_000,
    currency: "usd",
    selfServe: false,
    taxCode: "txcd_20030000",
    confirmed: false,
    note: "$6,000 for the first three design partners (business plan).",
  },
};

/** How many design-partner studies the plan allows at the discounted price. */
export const DESIGN_PARTNER_SLOTS = 3;

/**
 * API quotas per tier. Anonymous and Free numbers are from the business plan.
 * Pro and Partner numbers are ASSUMPTIONS: the plan only says "higher quota" and
 * "contracted quota". Override with env vars (see config.ts) without a deploy of code.
 */
export const ANONYMOUS_QUOTA: ApiQuota = { perMinute: 60, perDay: null };

export const API_QUOTAS: Record<ApiTier, ApiQuota> = {
  free: { perMinute: 600, perDay: 100_000 },
  pro: { perMinute: 3_000, perDay: 1_000_000 }, // assumption
  partner: { perMinute: 10_000, perDay: null }, // assumption, contract sets the real number
};

/** Higher wins when a customer holds more than one API subscription. */
export const TIER_RANK: Record<ApiTier, number> = { free: 0, pro: 1, partner: 2 };

export function planForPriceId(priceId: string, priceIds: Partial<Record<PlanId, string>>): PlanId | null {
  for (const [plan, id] of Object.entries(priceIds)) {
    if (id && id === priceId) return plan as PlanId;
  }
  return null;
}

export function apiTierForPlan(plan: PlanId): ApiTier | null {
  if (plan === "pro" || plan === "partner" || plan === "free") return plan;
  return null;
}

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
