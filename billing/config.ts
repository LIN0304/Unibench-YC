import { API_QUOTAS, type ApiQuota, type ApiTier, type PlanId } from "./plans.js";

export interface BillingConfig {
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  /** "test" unless BILLING_ALLOW_LIVE=true and a live key is set. */
  mode: "test" | "live";
  priceIds: Partial<Record<PlanId, string>>;
  publicSiteUrl: string;
  databaseUrl: string;
  adminToken: string;
  apiKeyPepper: string;
  automaticTax: boolean;
  pastDueGraceDays: number;
  studyInvoiceDaysUntilDue: number;
  quotas: Record<ApiTier, ApiQuota>;
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new ConfigError(`Missing required env var ${name}`);
  return value;
}

function intOr(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new ConfigError(`${name} must be a non-negative integer`);
  return n;
}

function quota(env: Env, tier: ApiTier): ApiQuota {
  const key = tier.toUpperCase();
  const base = API_QUOTAS[tier];
  const perDayRaw = env[`BILLING_QUOTA_${key}_PER_DAY`]?.trim();
  return {
    perMinute: intOr(env, `BILLING_QUOTA_${key}_PER_MINUTE`, base.perMinute),
    perDay: perDayRaw === "unlimited" ? null : perDayRaw ? intOr(env, `BILLING_QUOTA_${key}_PER_DAY`, 0) : base.perDay,
  };
}

/**
 * Reads billing settings from the environment. Refuses live Stripe keys unless
 * BILLING_ALLOW_LIVE=true, so a test deployment can never charge a real card by mistake.
 */
export function loadConfig(env: Env = process.env): BillingConfig {
  const stripeSecretKey = required(env, "STRIPE_SECRET_KEY");
  const isLiveKey = /^(sk|rk)_live_/.test(stripeSecretKey);
  const isTestKey = /^(sk|rk)_test_/.test(stripeSecretKey);
  if (!isLiveKey && !isTestKey) throw new ConfigError("STRIPE_SECRET_KEY is not a Stripe secret or restricted key");
  if (isLiveKey && env.BILLING_ALLOW_LIVE !== "true") {
    throw new ConfigError("Live Stripe key refused: set BILLING_ALLOW_LIVE=true only after go-live sign-off");
  }

  const pepper = required(env, "API_KEY_PEPPER");
  if (pepper.length < 32) throw new ConfigError("API_KEY_PEPPER must be at least 32 characters");
  const adminToken = required(env, "BILLING_ADMIN_TOKEN");
  if (adminToken.length < 32) throw new ConfigError("BILLING_ADMIN_TOKEN must be at least 32 characters");

  const publicSiteUrl = required(env, "PUBLIC_SITE_URL").replace(/\/+$/, "");
  if (!/^https?:\/\//.test(publicSiteUrl)) throw new ConfigError("PUBLIC_SITE_URL must start with http(s)://");

  return {
    stripeSecretKey,
    stripeWebhookSecret: required(env, "STRIPE_WEBHOOK_SECRET"),
    mode: isLiveKey ? "live" : "test",
    priceIds: {
      pro: env.STRIPE_PRICE_PRO?.trim() || undefined,
      partner: env.STRIPE_PRICE_PARTNER?.trim() || undefined,
      watch: env.STRIPE_PRICE_WATCH?.trim() || undefined,
    },
    publicSiteUrl,
    databaseUrl: required(env, "DATABASE_URL"),
    adminToken,
    apiKeyPepper: pepper,
    automaticTax: env.STRIPE_AUTOMATIC_TAX === "true",
    pastDueGraceDays: intOr(env, "BILLING_PAST_DUE_GRACE_DAYS", 7),
    studyInvoiceDaysUntilDue: intOr(env, "BILLING_STUDY_DAYS_UNTIL_DUE", 30),
    quotas: { free: quota(env, "free"), pro: quota(env, "pro"), partner: quota(env, "partner") },
  };
}
