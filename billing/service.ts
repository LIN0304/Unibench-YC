import { timingSafeEqual } from "node:crypto";
import type { BillingConfig } from "./config.js";
import { entitlementForAccount, resolveApiKey } from "./entitlements.js";
import type { GatewayEvent, GatewaySubscription, PaymentGateway } from "./gateway.js";
import { apiKeyFromHeaders, issueApiKey, looksLikeApiKey } from "./keys.js";
import { DESIGN_PARTNER_SLOTS, PLANS, planForPriceId, type PlanId } from "./plans.js";
import { newId, type BillingStore, type SubscriptionRecord, type SubscriptionStatus } from "./store.js";

export interface BillingDeps {
  store: BillingStore;
  gateway: PaymentGateway;
  config: BillingConfig;
  now?: () => Date;
  log?: (message: string, extra?: Record<string, unknown>) => void;
}

type SubscriptionPlan = Extract<PlanId, "pro" | "partner" | "watch">;
const SUBSCRIPTION_PLANS: SubscriptionPlan[] = ["pro", "partner", "watch"];
const KNOWN_STATUSES: SubscriptionStatus[] = [
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
];

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class BillingService {
  private readonly now: () => Date;
  private readonly log: NonNullable<BillingDeps["log"]>;

  constructor(private readonly deps: BillingDeps) {
    this.now = deps.now ?? (() => new Date());
    this.log = deps.log ?? ((message, extra) => console.log(`[billing] ${message}`, extra ?? ""));
  }

  private get store() {
    return this.deps.store;
  }
  private get gateway() {
    return this.deps.gateway;
  }
  private get config() {
    return this.deps.config;
  }

  // ---------- Plan resolution ----------

  /** Server-set metadata wins; price id is the fallback for subscriptions made in the Dashboard. */
  resolvePlan(sub: Pick<GatewaySubscription, "metadata" | "priceIds">): SubscriptionPlan | null {
    const fromMeta = sub.metadata.unibench_plan as SubscriptionPlan | undefined;
    if (fromMeta && SUBSCRIPTION_PLANS.includes(fromMeta)) return fromMeta;
    for (const priceId of sub.priceIds) {
      const plan = planForPriceId(priceId, this.config.priceIds);
      if (plan && SUBSCRIPTION_PLANS.includes(plan as SubscriptionPlan)) return plan as SubscriptionPlan;
    }
    return null;
  }

  async syncSubscription(sub: GatewaySubscription, eventCreated: Date): Promise<SubscriptionRecord | null> {
    const plan = this.resolvePlan(sub);
    if (!plan) {
      this.log("ignoring subscription with no UniBench plan", { subscription: sub.id });
      return null;
    }
    const status = (KNOWN_STATUSES.includes(sub.status as SubscriptionStatus) ? sub.status : "unpaid") as SubscriptionStatus;
    const account = await this.store.upsertAccountForCustomer(sub.customerId, null);
    const existing = await this.store.getSubscription(sub.id);
    const record: SubscriptionRecord = {
      stripeSubscriptionId: sub.id,
      accountId: account.id,
      plan,
      status,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      pastDueSince: status === "past_due" ? (existing?.pastDueSince ?? eventCreated) : null,
      stripeUpdatedAt: eventCreated,
    };
    await this.store.upsertSubscription(record);
    return record;
  }

  // ---------- Webhook ----------

  async handleWebhook(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const signature = request.headers.get("stripe-signature");
    if (!signature) return json(400, { error: "missing_signature" });
    const raw = await request.text();
    let event: GatewayEvent;
    try {
      event = await this.gateway.verifyWebhook(raw, signature);
    } catch {
      return json(400, { error: "invalid_signature" });
    }

    if (!(await this.store.recordEvent(event.id, event.type))) {
      return json(200, { received: true, duplicate: true });
    }
    try {
      await this.processEvent(event);
    } catch (error) {
      // Let Stripe retry: forget the event so the retry is not treated as a duplicate.
      await this.store.forgetEvent(event.id);
      this.log("webhook processing failed", { event: event.id, type: event.type, error: String(error) });
      return json(500, { error: "processing_failed" });
    }
    return json(200, { received: true });
  }

  async processEvent(event: GatewayEvent): Promise<void> {
    const obj = event.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        if (obj.mode !== "subscription") return;
        const customerId = typeof obj.customer === "string" ? obj.customer : null;
        const details = obj.customer_details as { email?: string | null } | null | undefined;
        if (customerId) await this.store.upsertAccountForCustomer(customerId, details?.email ?? null);
        const subId = typeof obj.subscription === "string" ? obj.subscription : null;
        if (subId) await this.syncSubscription(await this.gateway.retrieveSubscription(subId), event.created);
        return;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed": {
        const id = obj.id as string;
        // Re-fetch so out-of-order deliveries always land on Stripe's current state.
        const latest = await this.gateway.retrieveSubscription(id);
        await this.syncSubscription(latest, event.created);
        return;
      }
      case "invoice.finalized":
      case "invoice.paid":
      case "invoice.voided":
      case "invoice.marked_uncollectible": {
        const metadata = (obj.metadata ?? {}) as Record<string, string>;
        if (metadata.unibench_kind !== "study") return;
        const study = await this.store.findStudyByInvoice(obj.id as string);
        if (!study) {
          this.log("study invoice event for unknown invoice", { invoice: obj.id });
          return;
        }
        const status =
          event.type === "invoice.paid"
            ? "paid"
            : event.type === "invoice.voided"
              ? "void"
              : event.type === "invoice.marked_uncollectible"
                ? "uncollectible"
                : "open";
        if (study.status === "paid" && status !== "paid") return;
        await this.store.upsertStudy({ ...study, status, paidAt: status === "paid" ? event.created : study.paidAt });
        return;
      }
      default:
        return;
    }
  }

  // ---------- Self-serve: Pro checkout ----------

  async handleCheckout(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const body = (await readJson(request)) ?? {};
    const plan = str(body.plan) ?? "pro";
    if (plan !== "pro") return json(400, { error: "plan_not_self_serve", message: "Partner, Watch and studies are arranged with us directly." });
    const priceId = this.config.priceIds.pro;
    if (!priceId) return json(503, { error: "billing_not_configured" });
    const email = str(body.email);
    if (email && !EMAIL_RE.test(email)) return json(400, { error: "invalid_email" });

    const site = this.config.publicSiteUrl;
    const session = await this.gateway.createSubscriptionCheckout({
      plan: "pro",
      price: { id: priceId },
      customerEmail: email,
      successUrl: `${site}/billing/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${site}/billing/cancel.html`,
      automaticTax: this.config.automaticTax,
      taxCode: PLANS.pro.taxCode,
      metadata: { unibench_plan: "pro" },
    });
    return json(200, { url: session.url });
  }

  /** After Checkout, the success page trades the session id for the customer's first API key, once. */
  async handleClaimKey(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const body = (await readJson(request)) ?? {};
    const sessionId = str(body.session_id);
    if (!sessionId || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return json(400, { error: "invalid_session_id" });

    let session;
    try {
      session = await this.gateway.retrieveCheckoutSession(sessionId);
    } catch {
      return json(404, { error: "session_not_found" });
    }
    if (session.mode !== "subscription" || session.status !== "complete" || !session.customerId) {
      return json(409, { error: "checkout_not_complete" });
    }

    const account = await this.store.upsertAccountForCustomer(session.customerId, session.customerEmail);
    // Sync now so the key works even if the webhook has not arrived yet.
    if (session.subscriptionId) {
      await this.syncSubscription(await this.gateway.retrieveSubscription(session.subscriptionId), this.now());
    }
    if (!(await this.store.claimCheckoutSession(sessionId, account.id))) {
      return json(409, {
        error: "already_claimed",
        message: "A key was already issued for this checkout. Rotate it with your existing key, or contact support.",
      });
    }
    const issued = issueApiKey(this.config.mode, this.config.apiKeyPepper);
    await this.store.insertApiKey({
      id: newId("key"),
      accountId: account.id,
      prefix: issued.prefix,
      hash: issued.hash,
      mode: this.config.mode,
      createdAt: this.now(),
      revokedAt: null,
    });
    const ent = await entitlementForAccount(this.store, account.id, this.config.quotas, this.now(), this.config.pastDueGraceDays);
    return json(200, { api_key: issued.plaintext, prefix: issued.prefix, tier: ent.apiTier, quota: ent.quota });
  }

  // ---------- Keyed endpoints ----------

  private async authenticate(request: Request) {
    const plaintext = apiKeyFromHeaders(request.headers);
    if (!plaintext || !looksLikeApiKey(plaintext)) return null;
    return resolveApiKey(this.store, plaintext, this.config.apiKeyPepper);
  }

  async handleEntitlement(request: Request): Promise<Response> {
    if (request.method !== "GET") return json(405, { error: "method_not_allowed" });
    const key = await this.authenticate(request);
    if (!key) return json(401, { error: "invalid_api_key" });
    const ent = await entitlementForAccount(this.store, key.accountId, this.config.quotas, this.now(), this.config.pastDueGraceDays);
    return json(200, {
      tier: ent.apiTier,
      quota: { per_minute: ent.quota.perMinute, per_day: ent.quota.perDay },
      watch: ent.watch,
      in_grace_period: ent.inGracePeriod,
      key_prefix: key.prefix,
    });
  }

  async handlePortal(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const key = await this.authenticate(request);
    if (!key) return json(401, { error: "invalid_api_key" });
    const account = await this.store.getAccount(key.accountId);
    if (!account) return json(404, { error: "account_not_found" });
    const portal = await this.gateway.createPortalSession(account.stripeCustomerId, `${this.config.publicSiteUrl}/`);
    return json(200, { url: portal.url });
  }

  async handleRotateKey(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const key = await this.authenticate(request);
    if (!key) return json(401, { error: "invalid_api_key" });
    const issued = issueApiKey(this.config.mode, this.config.apiKeyPepper);
    await this.store.insertApiKey({
      id: newId("key"),
      accountId: key.accountId,
      prefix: issued.prefix,
      hash: issued.hash,
      mode: this.config.mode,
      createdAt: this.now(),
      revokedAt: null,
    });
    await this.store.revokeApiKey(key.id, this.now());
    return json(200, { api_key: issued.plaintext, prefix: issued.prefix, revoked_prefix: key.prefix });
  }

  // ---------- Founder-only admin actions ----------

  async handleAdmin(request: Request): Promise<Response> {
    if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
    const auth = request.headers.get("authorization") ?? "";
    const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    if (!token || !safeEqual(token, this.config.adminToken)) return json(401, { error: "unauthorized" });

    const body = await readJson(request);
    if (!body) return json(400, { error: "invalid_json" });
    switch (body.action) {
      case "study_invoice":
        return this.adminStudyInvoice(body);
      case "subscription_link":
        return this.adminSubscriptionLink(body);
      case "portal_link":
        return this.adminPortalLink(body);
      default:
        return json(400, { error: "unknown_action" });
    }
  }

  private async adminStudyInvoice(body: Record<string, unknown>): Promise<Response> {
    const email = str(body.email);
    const title = str(body.title);
    if (!email || !EMAIL_RE.test(email)) return json(400, { error: "invalid_email" });
    if (!title || title.length > 200) return json(400, { error: "invalid_title" });
    const planId = body.design_partner === true ? "design_partner_study" : "study";
    const plan = PLANS[planId];

    if (planId === "design_partner_study") {
      const used = await this.store.countStudies(planId, ["draft", "open", "paid"]);
      if (used >= DESIGN_PARTNER_SLOTS) return json(409, { error: "design_partner_slots_used", used });
    }
    const override = body.amount_cents;
    if (override !== undefined && (!Number.isInteger(override) || (override as number) <= 0)) {
      return json(400, { error: "invalid_amount" });
    }
    const amountCents = (override as number | undefined) ?? plan.amountCents;

    const customerId = await this.gateway.findOrCreateCustomer(email, str(body.name));
    const account = await this.store.upsertAccountForCustomer(customerId, email);
    const studyId = newId("study");
    const invoice = await this.gateway.createStudyInvoice({
      customerId,
      title,
      amountCents,
      daysUntilDue: this.config.studyInvoiceDaysUntilDue,
      taxCode: plan.taxCode,
      automaticTax: this.config.automaticTax,
      metadata: { unibench_kind: "study", unibench_plan: planId, unibench_study_id: studyId },
      finalize: body.finalize === true,
    });
    await this.store.upsertStudy({
      id: studyId,
      accountId: account.id,
      plan: planId,
      title,
      amountCents,
      stripeInvoiceId: invoice.id,
      status: invoice.status === "open" ? "open" : "draft",
      createdAt: this.now(),
      paidAt: null,
    });
    return json(200, {
      study_id: studyId,
      invoice_id: invoice.id,
      invoice_status: invoice.status,
      hosted_invoice_url: invoice.hostedInvoiceUrl,
      amount_cents: amountCents,
      note: "Not sent. Review and send it from the Stripe Dashboard.",
    });
  }

  private async adminSubscriptionLink(body: Record<string, unknown>): Promise<Response> {
    const plan = str(body.plan);
    const email = str(body.email);
    if (plan !== "watch" && plan !== "partner") return json(400, { error: "invalid_plan" });
    if (!email || !EMAIL_RE.test(email)) return json(400, { error: "invalid_email" });

    let price: { id: string } | { customMonthlyAmountCents: number; productName: string };
    const custom = body.monthly_amount_cents;
    if (plan === "partner" && custom !== undefined) {
      if (!Number.isInteger(custom) || (custom as number) < PLANS.partner.amountCents) {
        return json(400, { error: "below_partner_floor", floor_cents: PLANS.partner.amountCents });
      }
      price = { customMonthlyAmountCents: custom as number, productName: "UniBench Partner licence" };
    } else {
      const priceId = this.config.priceIds[plan];
      if (!priceId) return json(503, { error: "price_not_configured", env: PLANS[plan].priceEnv });
      price = { id: priceId };
    }

    const customerId = await this.gateway.findOrCreateCustomer(email, str(body.name));
    await this.store.upsertAccountForCustomer(customerId, email);
    const site = this.config.publicSiteUrl;
    const session = await this.gateway.createSubscriptionCheckout({
      plan,
      price,
      customerId,
      successUrl: `${site}/billing/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${site}/billing/cancel.html`,
      automaticTax: this.config.automaticTax,
      taxCode: PLANS[plan].taxCode,
      metadata: { unibench_plan: plan },
    });
    return json(200, { url: session.url, note: "Not sent. Send this link to the customer yourself." });
  }

  private async adminPortalLink(body: Record<string, unknown>): Promise<Response> {
    const customerId = str(body.customer_id);
    if (!customerId || !/^cus_[A-Za-z0-9]+$/.test(customerId)) return json(400, { error: "invalid_customer_id" });
    const account = await this.store.findAccountByCustomerId(customerId);
    if (!account) return json(404, { error: "account_not_found" });
    const portal = await this.gateway.createPortalSession(customerId, `${this.config.publicSiteUrl}/`);
    return json(200, { url: portal.url });
  }
}
