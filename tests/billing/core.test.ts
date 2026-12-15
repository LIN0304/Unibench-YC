import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../billing/config.js";
import { checkAndCountRequest, computeEntitlement } from "../../billing/entitlements.js";
import { apiKeyFromHeaders, hashApiKey, issueApiKey, looksLikeApiKey } from "../../billing/keys.js";
import { API_QUOTAS, PLANS } from "../../billing/plans.js";
import { MemoryStore, type SubscriptionRecord } from "../../billing/store.js";
import { StripeGateway, normalizeSubscription } from "../../billing/stripeGateway.js";

const BASE_ENV = {
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  PUBLIC_SITE_URL: "https://unibench.example/",
  DATABASE_URL: "postgres://localhost/unibench",
  BILLING_ADMIN_TOKEN: "a".repeat(40),
  API_KEY_PEPPER: "p".repeat(40),
};

describe("plans", () => {
  it("carries the business-plan numbers and marks every one unconfirmed", () => {
    expect(PLANS.pro.amountCents).toBe(14_900);
    expect(PLANS.partner.amountCents).toBe(250_000);
    expect(PLANS.watch.amountCents).toBe(200_000);
    expect(PLANS.study.amountCents).toBe(1_500_000);
    expect(PLANS.design_partner_study.amountCents).toBe(600_000);
    expect(Object.values(PLANS).every((p) => p.confirmed === false)).toBe(true);
  });
});

describe("config", () => {
  it("loads a test-mode config and trims the site URL", () => {
    const c = loadConfig(BASE_ENV);
    expect(c.mode).toBe("test");
    expect(c.publicSiteUrl).toBe("https://unibench.example");
    expect(c.quotas.pro).toEqual(API_QUOTAS.pro);
  });

  it("refuses a live key unless go-live is switched on", () => {
    expect(() => loadConfig({ ...BASE_ENV, STRIPE_SECRET_KEY: "sk_live_123" })).toThrow(ConfigError);
    expect(loadConfig({ ...BASE_ENV, STRIPE_SECRET_KEY: "sk_live_123", BILLING_ALLOW_LIVE: "true" }).mode).toBe("live");
  });

  it("refuses short secrets and missing values", () => {
    expect(() => loadConfig({ ...BASE_ENV, API_KEY_PEPPER: "short" })).toThrow(/API_KEY_PEPPER/);
    expect(() => loadConfig({ ...BASE_ENV, STRIPE_WEBHOOK_SECRET: "" })).toThrow(/STRIPE_WEBHOOK_SECRET/);
    expect(() => loadConfig({ ...BASE_ENV, STRIPE_SECRET_KEY: "pk_test_123" })).toThrow(ConfigError);
  });

  it("lets quotas be overridden from the environment", () => {
    const c = loadConfig({ ...BASE_ENV, BILLING_QUOTA_PRO_PER_MINUTE: "5000", BILLING_QUOTA_PRO_PER_DAY: "unlimited" });
    expect(c.quotas.pro).toEqual({ perMinute: 5000, perDay: null });
  });
});

describe("API keys", () => {
  it("issues prefixed keys and stores only a keyed hash", () => {
    const k = issueApiKey("test", "pepper");
    expect(looksLikeApiKey(k.plaintext)).toBe(true);
    expect(k.prefix).toBe(k.plaintext.slice(0, 12));
    expect(k.hash).toBe(hashApiKey(k.plaintext, "pepper"));
    expect(k.hash).not.toBe(hashApiKey(k.plaintext, "other-pepper"));
    expect(issueApiKey("test", "pepper").plaintext).not.toBe(k.plaintext);
  });

  it("reads keys from Authorization or x-api-key", () => {
    expect(apiKeyFromHeaders(new Headers({ authorization: "Bearer ub_test_x" }))).toBe("ub_test_x");
    expect(apiKeyFromHeaders(new Headers({ "x-api-key": "ub_test_y" }))).toBe("ub_test_y");
    expect(apiKeyFromHeaders(new Headers())).toBeNull();
  });
});

describe("entitlements and quotas", () => {
  const sub = (plan: SubscriptionRecord["plan"], status: SubscriptionRecord["status"]): SubscriptionRecord => ({
    stripeSubscriptionId: `sub_${plan}_${status}`,
    accountId: "acct_1",
    plan,
    status,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    pastDueSince: null,
    stripeUpdatedAt: new Date(0),
  });
  const now = new Date("2027-04-01T09:30:45Z");

  it("takes the highest API tier and reports Watch separately", () => {
    const e = computeEntitlement("acct_1", [sub("pro", "active"), sub("partner", "active"), sub("watch", "trialing")], API_QUOTAS, now, 7);
    expect(e).toMatchObject({ apiTier: "partner", watch: true });
  });

  it("drops to Free for canceled, unpaid or incomplete subscriptions", () => {
    for (const status of ["canceled", "unpaid", "incomplete", "paused"] as const) {
      expect(computeEntitlement("acct_1", [sub("pro", status)], API_QUOTAS, now, 7).apiTier).toBe("free");
    }
  });

  it("enforces the per-minute and per-day caps", async () => {
    const store = new MemoryStore();
    const key = { id: "key_1", accountId: "acct_1", prefix: "ub_test_abcd", hash: "h", mode: "test" as const, createdAt: now, revokedAt: null };
    const ent = { accountId: "acct_1", apiTier: "free" as const, quota: { perMinute: 2, perDay: 3 }, watch: false, inGracePeriod: false };
    expect((await checkAndCountRequest(store, key, ent, now)).allowed).toBe(true);
    expect((await checkAndCountRequest(store, key, ent, now)).allowed).toBe(true);
    const third = await checkAndCountRequest(store, key, ent, now);
    expect(third).toMatchObject({ allowed: false, reason: "per_minute", retryAfterSeconds: 15 });

    const nextMinute = new Date("2027-04-01T09:31:10Z");
    expect(await checkAndCountRequest(store, key, ent, nextMinute)).toMatchObject({ allowed: true, remainingToday: 0 });
    expect(await checkAndCountRequest(store, key, ent, nextMinute)).toMatchObject({ allowed: false, reason: "per_day" });
  });
});

describe("Stripe gateway", () => {
  it("verifies real Stripe webhook signatures and rejects tampered bodies", async () => {
    const secret = "whsec_test_secret";
    const gateway = new StripeGateway("sk_test_unused", secret);
    const payload = JSON.stringify({
      id: "evt_123",
      object: "event",
      type: "invoice.paid",
      created: 1_800_000_000,
      data: { object: { id: "in_1", object: "invoice", metadata: { unibench_kind: "study" } } },
    });
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    const event = await gateway.verifyWebhook(payload, header);
    expect(event).toMatchObject({ id: "evt_123", type: "invoice.paid", object: { id: "in_1" } });
    expect(event.created.toISOString()).toBe("2027-01-15T08:00:00.000Z");

    await expect(gateway.verifyWebhook(payload.replace("in_1", "in_2"), header)).rejects.toThrow();
    const wrong = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_other" });
    await expect(gateway.verifyWebhook(payload, wrong)).rejects.toThrow();
  });

  it("reads the billing period from subscription items", () => {
    const normalized = normalizeSubscription({
      id: "sub_1",
      customer: { id: "cus_1" },
      status: "active",
      metadata: { unibench_plan: "pro" },
      cancel_at_period_end: false,
      items: { data: [{ price: { id: "price_pro" }, current_period_end: 1_800_000_000 }] },
    } as unknown as Stripe.Subscription);
    expect(normalized).toMatchObject({ customerId: "cus_1", priceIds: ["price_pro"], status: "active" });
    expect(normalized.currentPeriodEnd?.toISOString()).toBe("2027-01-15T08:00:00.000Z");
  });
});
