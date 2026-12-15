import { beforeEach, describe, expect, it } from "vitest";
import { BillingService } from "../../billing/service.js";
import { MemoryStore } from "../../billing/store.js";
import { FakeGateway, TEST_CONFIG, jsonRequest, webhookRequest } from "./fakes.js";

const T0 = new Date("2027-04-01T09:00:00Z");
const secs = (d: Date) => Math.floor(d.getTime() / 1000);

describe("BillingService", () => {
  let store: MemoryStore;
  let gateway: FakeGateway;
  let now: Date;
  let service: BillingService;

  beforeEach(() => {
    store = new MemoryStore();
    gateway = new FakeGateway();
    now = T0;
    service = new BillingService({ store, gateway, config: TEST_CONFIG, now: () => now, log: () => {} });
  });

  function completeProCheckout(sessionId = "cs_test_abc", subId = "sub_1", customerId = "cus_1") {
    gateway.subscriptions.set(subId, {
      id: subId,
      customerId,
      status: "active",
      priceIds: ["price_pro"],
      metadata: { unibench_plan: "pro" },
      currentPeriodEnd: new Date("2027-05-01T09:00:00Z"),
      cancelAtPeriodEnd: false,
    });
    gateway.sessions.set(sessionId, {
      id: sessionId,
      mode: "subscription",
      status: "complete",
      customerId,
      customerEmail: "buyer@lab.example",
      subscriptionId: subId,
      metadata: { unibench_plan: "pro" },
    });
  }

  async function claimKey(sessionId = "cs_test_abc") {
    const res = await service.handleClaimKey(jsonRequest("/api/billing/claim-key", { session_id: sessionId }));
    return { res, body: (await res.json()) as Record<string, any> };
  }

  async function entitlement(key: string) {
    const res = await service.handleEntitlement(jsonRequest("/api/billing/entitlement", null, { authorization: `Bearer ${key}` }, "GET"));
    return { res, body: (await res.json()) as Record<string, any> };
  }

  describe("checkout", () => {
    it("creates a Pro checkout session from the configured price with server-set metadata", async () => {
      const res = await service.handleCheckout(jsonRequest("/api/billing/checkout", { email: "buyer@lab.example" }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/cs_test_1" });
      const input = gateway.checkouts[0];
      expect(input.price).toEqual({ id: "price_pro" });
      expect(input.metadata).toEqual({ unibench_plan: "pro" });
      expect(input.successUrl).toBe("https://unibench.example/billing/success.html?session_id={CHECKOUT_SESSION_ID}");
    });

    it("refuses plans that are sold by us directly", async () => {
      for (const plan of ["partner", "watch", "study"]) {
        const res = await service.handleCheckout(jsonRequest("/api/billing/checkout", { plan }));
        expect(res.status).toBe(400);
      }
      expect(gateway.checkouts).toHaveLength(0);
    });

    it("answers 503 when the Pro price is not configured", async () => {
      const s = new BillingService({ store, gateway, config: { ...TEST_CONFIG, priceIds: {} }, log: () => {} });
      expect((await s.handleCheckout(jsonRequest("/api/billing/checkout", {}))).status).toBe(503);
    });

    it("rejects a malformed email", async () => {
      expect((await service.handleCheckout(jsonRequest("/api/billing/checkout", { email: "nope" }))).status).toBe(400);
    });
  });

  describe("claiming the first API key", () => {
    it("issues one key per completed checkout and grants Pro straight away", async () => {
      completeProCheckout();
      const { res, body } = await claimKey();
      expect(res.status).toBe(200);
      expect(body.api_key).toMatch(/^ub_test_[0-9A-Za-z]{32}$/);
      expect(body.tier).toBe("pro");
      // Only the hash is stored.
      const stored = [...store.keys.values()][0];
      expect(stored.hash).not.toContain(body.api_key);
      expect(JSON.stringify([...store.keys.values()])).not.toContain(body.api_key);

      const again = await claimKey();
      expect(again.res.status).toBe(409);
      expect(again.body.error).toBe("already_claimed");
    });

    it("refuses sessions that are not complete", async () => {
      completeProCheckout();
      gateway.sessions.get("cs_test_abc")!.status = "open";
      expect((await claimKey()).res.status).toBe(409);
    });

    it("rejects ids that are not Checkout Session ids", async () => {
      expect((await claimKey("../../etc")).res.status).toBe(400);
    });
  });

  describe("webhooks", () => {
    it("rejects a bad signature without touching the store", async () => {
      const res = await service.handleWebhook(
        webhookRequest({ id: "evt_1", type: "customer.subscription.updated", created: secs(T0), data: { object: { id: "sub_1" } } }, "forged"),
      );
      expect(res.status).toBe(400);
      expect(store.events.size).toBe(0);
    });

    it("processes each event once", async () => {
      completeProCheckout();
      const evt = { id: "evt_1", type: "customer.subscription.created", created: secs(T0), data: { object: { id: "sub_1" } } };
      expect((await service.handleWebhook(webhookRequest(evt))).status).toBe(200);
      const dup = await service.handleWebhook(webhookRequest(evt));
      expect(await dup.json()).toEqual({ received: true, duplicate: true });
      expect(store.subscriptions.get("sub_1")?.plan).toBe("pro");
    });

    it("lets Stripe retry when processing fails", async () => {
      const evt = { id: "evt_x", type: "customer.subscription.updated", created: secs(T0), data: { object: { id: "sub_missing" } } };
      expect((await service.handleWebhook(webhookRequest(evt))).status).toBe(500);
      expect(store.events.has("evt_x")).toBe(false);
    });

    it("follows a subscription through past_due grace and cancellation", async () => {
      completeProCheckout();
      const { body } = await claimKey();
      const key = body.api_key as string;
      expect((await entitlement(key)).body.tier).toBe("pro");

      // Card fails: Stripe marks it past_due and retries. Access stays during the grace window.
      gateway.subscriptions.get("sub_1")!.status = "past_due";
      now = new Date("2027-05-01T10:00:00Z");
      await service.handleWebhook(
        webhookRequest({ id: "evt_2", type: "customer.subscription.updated", created: secs(now), data: { object: { id: "sub_1" } } }),
      );
      let e = await entitlement(key);
      expect(e.body).toMatchObject({ tier: "pro", in_grace_period: true });

      // Eight days later and still unpaid: back to Free quotas (the key keeps working).
      now = new Date("2027-05-09T11:00:00Z");
      e = await entitlement(key);
      expect(e.body).toMatchObject({ tier: "free", in_grace_period: false });
      expect(e.body.quota).toEqual({ per_minute: 600, per_day: 100_000 });

      // Customer cancels.
      gateway.subscriptions.get("sub_1")!.status = "canceled";
      await service.handleWebhook(
        webhookRequest({ id: "evt_3", type: "customer.subscription.deleted", created: secs(now), data: { object: { id: "sub_1" } } }),
      );
      expect(store.subscriptions.get("sub_1")?.status).toBe("canceled");
      expect((await entitlement(key)).body.tier).toBe("free");
    });

    it("keeps the first past_due date across repeated failures", async () => {
      completeProCheckout();
      gateway.subscriptions.get("sub_1")!.status = "past_due";
      const first = new Date("2027-05-01T10:00:00Z");
      await service.syncSubscription(gateway.subscriptions.get("sub_1")!, first);
      await service.syncSubscription(gateway.subscriptions.get("sub_1")!, new Date("2027-05-04T10:00:00Z"));
      expect(store.subscriptions.get("sub_1")?.pastDueSince).toEqual(first);
    });

    it("ignores an older event that arrives after a newer one", async () => {
      completeProCheckout();
      const sub = gateway.subscriptions.get("sub_1")!;
      await service.syncSubscription({ ...sub, status: "canceled" }, new Date("2027-05-02T00:00:00Z"));
      await service.syncSubscription({ ...sub, status: "active" }, new Date("2027-05-01T00:00:00Z"));
      expect(store.subscriptions.get("sub_1")?.status).toBe("canceled");
    });

    it("maps Dashboard-made subscriptions by price id and ignores unrelated ones", async () => {
      gateway.subscriptions.set("sub_w", {
        id: "sub_w",
        customerId: "cus_9",
        status: "active",
        priceIds: ["price_watch"],
        metadata: {},
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      });
      gateway.subscriptions.set("sub_other", { ...gateway.subscriptions.get("sub_w")!, id: "sub_other", priceIds: ["price_unrelated"] });
      await service.handleWebhook(webhookRequest({ id: "e1", type: "customer.subscription.created", created: secs(T0), data: { object: { id: "sub_w" } } }));
      await service.handleWebhook(webhookRequest({ id: "e2", type: "customer.subscription.created", created: secs(T0), data: { object: { id: "sub_other" } } }));
      expect(store.subscriptions.get("sub_w")?.plan).toBe("watch");
      expect(store.subscriptions.has("sub_other")).toBe(false);
    });

    it("records the buyer's email from checkout.session.completed", async () => {
      completeProCheckout();
      await service.handleWebhook(
        webhookRequest({
          id: "evt_cs",
          type: "checkout.session.completed",
          created: secs(T0),
          data: { object: { id: "cs_test_abc", mode: "subscription", customer: "cus_1", subscription: "sub_1", customer_details: { email: "buyer@lab.example" } } },
        }),
      );
      const account = await store.findAccountByCustomerId("cus_1");
      expect(account?.email).toBe("buyer@lab.example");
      expect(store.subscriptions.get("sub_1")?.accountId).toBe(account?.id);
    });
  });

  describe("keyed endpoints", () => {
    it("rejects missing, malformed and unknown keys", async () => {
      expect((await entitlement("")).res.status).toBe(401);
      expect((await entitlement("ub_test_short")).res.status).toBe(401);
      expect((await entitlement(`ub_test_${"A".repeat(32)}`)).res.status).toBe(401);
    });

    it("rotates a key and revokes the old one", async () => {
      completeProCheckout();
      const old = (await claimKey()).body.api_key as string;
      const res = await service.handleRotateKey(jsonRequest("/api/billing/rotate-key", {}, { authorization: `Bearer ${old}` }));
      const body = (await res.json()) as Record<string, string>;
      expect(res.status).toBe(200);
      expect((await entitlement(old)).res.status).toBe(401);
      expect((await entitlement(body.api_key)).body.tier).toBe("pro");
    });

    it("opens the customer portal for the key's account", async () => {
      completeProCheckout();
      const key = (await claimKey()).body.api_key as string;
      const res = await service.handlePortal(jsonRequest("/api/billing/portal", {}, { "x-api-key": key }));
      expect(await res.json()).toEqual({ url: "https://billing.stripe.test/p/cus_1" });
    });
  });

  describe("admin", () => {
    const admin = (body: unknown, token = TEST_CONFIG.adminToken) =>
      service.handleAdmin(jsonRequest("/api/billing/admin", body, { authorization: `Bearer ${token}` }));

    it("needs the admin token", async () => {
      expect((await admin({ action: "study_invoice" }, "wrong")).status).toBe(401);
    });

    it("drafts a $15,000 study invoice without sending it", async () => {
      const res = await admin({ action: "study_invoice", email: "cto@lab.example", title: "Coding agents study, Q2" });
      const body = (await res.json()) as Record<string, unknown>;
      expect(res.status).toBe(200);
      expect(body).toMatchObject({ amount_cents: 1_500_000, invoice_status: "draft" });
      expect(gateway.invoices[0]).toMatchObject({ amountCents: 1_500_000, finalize: false, daysUntilDue: 30 });
      expect(gateway.invoices[0].metadata.unibench_kind).toBe("study");
    });

    it("marks a study paid from invoice.paid", async () => {
      const body = (await (await admin({ action: "study_invoice", email: "cto@lab.example", title: "Study", finalize: true })).json()) as Record<string, string>;
      await service.handleWebhook(
        webhookRequest({ id: "evt_inv", type: "invoice.paid", created: secs(T0), data: { object: { id: body.invoice_id, metadata: { unibench_kind: "study" } } } }),
      );
      expect((await store.findStudyByInvoice(body.invoice_id))?.status).toBe("paid");
    });

    it("allows only three design-partner studies at $6,000", async () => {
      for (let i = 0; i < 3; i++) {
        const r = await admin({ action: "study_invoice", email: `p${i}@lab.example`, title: "Design partner study", design_partner: true });
        expect(((await r.json()) as Record<string, number>).amount_cents).toBe(600_000);
      }
      const fourth = await admin({ action: "study_invoice", email: "p4@lab.example", title: "Design partner study", design_partner: true });
      expect(fourth.status).toBe(409);
    });

    it("makes partner links at or above the $2,500 floor only", async () => {
      const low = await admin({ action: "subscription_link", plan: "partner", email: "bd@lab.example", monthly_amount_cents: 100_000 });
      expect(low.status).toBe(400);
      const ok = await admin({ action: "subscription_link", plan: "partner", email: "bd@lab.example", monthly_amount_cents: 300_000 });
      expect(ok.status).toBe(200);
      expect(gateway.checkouts.at(-1)?.price).toEqual({ customMonthlyAmountCents: 300_000, productName: "UniBench Partner licence" });
      expect(gateway.checkouts.at(-1)?.metadata).toEqual({ unibench_plan: "partner" });
    });

    it("makes a Watch link from the Watch price", async () => {
      const res = await admin({ action: "subscription_link", plan: "watch", email: "ops@lab.example" });
      expect(res.status).toBe(200);
      expect(gateway.checkouts.at(-1)?.price).toEqual({ id: "price_watch" });
    });
  });
});
