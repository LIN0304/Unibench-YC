import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PgStore } from "../../billing/pgStore.js";

// Runs only against a throwaway database: BILLING_TEST_DATABASE_URL=postgres://... npm test
// The test drops and recreates the billing tables in that database.
const url = process.env.BILLING_TEST_DATABASE_URL;

describe.skipIf(!url)("PgStore (Postgres)", () => {
  let pool: pg.Pool;
  let store: PgStore;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    await pool.query(
      "DROP TABLE IF EXISTS studies, checkout_claims, billing_events, api_usage, api_keys, billing_subscriptions, billing_accounts CASCADE",
    );
    await pool.query(readFileSync(new URL("../../db/migrations/0001_billing.sql", import.meta.url), "utf8"));
    store = new PgStore(pool);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("upserts accounts by customer and fills a missing email once", async () => {
    const a = await store.upsertAccountForCustomer("cus_pg", null);
    const b = await store.upsertAccountForCustomer("cus_pg", "first@lab.example");
    const c = await store.upsertAccountForCustomer("cus_pg", "second@lab.example");
    expect(b.id).toBe(a.id);
    expect(c.email).toBe("first@lab.example");
  });

  it("keeps the newest subscription state", async () => {
    const account = await store.upsertAccountForCustomer("cus_sub", null);
    const base = {
      stripeSubscriptionId: "sub_pg",
      accountId: account.id,
      plan: "pro" as const,
      currentPeriodEnd: new Date("2027-05-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
      pastDueSince: null,
    };
    expect(await store.upsertSubscription({ ...base, status: "canceled", stripeUpdatedAt: new Date("2027-05-02T00:00:00Z") })).toBe(true);
    expect(await store.upsertSubscription({ ...base, status: "active", stripeUpdatedAt: new Date("2027-05-01T00:00:00Z") })).toBe(false);
    expect((await store.getSubscription("sub_pg"))?.status).toBe("canceled");
    expect(await store.listSubscriptions(account.id)).toHaveLength(1);
  });

  it("stores keys, counts usage atomically and revokes", async () => {
    const account = await store.upsertAccountForCustomer("cus_key", null);
    const createdAt = new Date();
    await store.insertApiKey({ id: "key_pg", accountId: account.id, prefix: "ub_test_abcd", hash: "f".repeat(64), mode: "test", createdAt, revokedAt: null });
    expect((await store.findApiKeyByHash("f".repeat(64)))?.id).toBe("key_pg");
    const counts = await Promise.all(Array.from({ length: 20 }, () => store.incrementUsage("key_pg", "m:2027-04-01T09:30")));
    expect(Math.max(...counts)).toBe(20);
    await store.revokeApiKey("key_pg", new Date());
    expect((await store.findApiKeyByHash("f".repeat(64)))?.revokedAt).not.toBeNull();
  });

  it("deduplicates events and checkout claims", async () => {
    const account = await store.upsertAccountForCustomer("cus_claim", null);
    expect(await store.recordEvent("evt_pg", "invoice.paid")).toBe(true);
    expect(await store.recordEvent("evt_pg", "invoice.paid")).toBe(false);
    await store.forgetEvent("evt_pg");
    expect(await store.recordEvent("evt_pg", "invoice.paid")).toBe(true);
    expect(await store.claimCheckoutSession("cs_test_pg", account.id)).toBe(true);
    expect(await store.claimCheckoutSession("cs_test_pg", account.id)).toBe(false);
  });

  it("tracks studies by invoice", async () => {
    const account = await store.upsertAccountForCustomer("cus_study", null);
    const study = {
      id: "study_pg",
      accountId: account.id,
      plan: "design_partner_study" as const,
      title: "Study",
      amountCents: 600_000,
      stripeInvoiceId: "in_pg",
      status: "draft" as const,
      createdAt: new Date(),
      paidAt: null,
    };
    await store.upsertStudy(study);
    await store.upsertStudy({ ...study, status: "paid", paidAt: new Date() });
    expect((await store.findStudyByInvoice("in_pg"))?.status).toBe("paid");
    expect(await store.countStudies("design_partner_study", ["draft", "open", "paid"])).toBe(1);
  });
});
