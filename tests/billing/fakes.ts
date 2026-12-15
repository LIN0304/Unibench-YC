import type { BillingConfig } from "../../billing/config.js";
import type {
  GatewayCheckoutSession,
  GatewayEvent,
  GatewayInvoice,
  GatewaySubscription,
  PaymentGateway,
  StudyInvoiceInput,
  SubscriptionCheckoutInput,
} from "../../billing/gateway.js";
import { API_QUOTAS } from "../../billing/plans.js";

export const TEST_CONFIG: BillingConfig = {
  stripeSecretKey: "sk_test_fake",
  stripeWebhookSecret: "whsec_fake",
  mode: "test",
  priceIds: { pro: "price_pro", partner: "price_partner", watch: "price_watch" },
  publicSiteUrl: "https://unibench.example",
  databaseUrl: "postgres://unused",
  adminToken: "admin-token-admin-token-admin-token-0001",
  apiKeyPepper: "pepper-pepper-pepper-pepper-pepper-0001",
  automaticTax: false,
  pastDueGraceDays: 7,
  studyInvoiceDaysUntilDue: 30,
  quotas: API_QUOTAS,
};

/** In-memory stand-in for Stripe. Signature "valid" passes; anything else fails. */
export class FakeGateway implements PaymentGateway {
  subscriptions = new Map<string, GatewaySubscription>();
  sessions = new Map<string, GatewayCheckoutSession>();
  checkouts: SubscriptionCheckoutInput[] = [];
  invoices: StudyInvoiceInput[] = [];
  customers = new Map<string, string>();
  private n = 0;

  async createSubscriptionCheckout(input: SubscriptionCheckoutInput) {
    this.checkouts.push(input);
    const id = `cs_test_${++this.n}`;
    return { id, url: `https://checkout.stripe.test/${id}` };
  }
  async retrieveCheckoutSession(id: string) {
    const s = this.sessions.get(id);
    if (!s) throw new Error("No such checkout session");
    return s;
  }
  async retrieveSubscription(id: string) {
    const s = this.subscriptions.get(id);
    if (!s) throw new Error("No such subscription");
    return s;
  }
  async createPortalSession(customerId: string) {
    return { url: `https://billing.stripe.test/p/${customerId}` };
  }
  async findOrCreateCustomer(email: string) {
    if (!this.customers.has(email)) this.customers.set(email, `cus_${++this.n}`);
    return this.customers.get(email)!;
  }
  async createStudyInvoice(input: StudyInvoiceInput): Promise<GatewayInvoice> {
    this.invoices.push(input);
    const id = `in_${++this.n}`;
    return { id, status: input.finalize ? "open" : "draft", hostedInvoiceUrl: input.finalize ? `https://invoice.stripe.test/${id}` : null };
  }
  async verifyWebhook(raw: string, signature: string): Promise<GatewayEvent> {
    if (signature !== "valid") throw new Error("bad signature");
    const e = JSON.parse(raw);
    return { id: e.id, type: e.type, created: new Date(e.created * 1000), object: e.data.object };
  }
}

export function webhookRequest(event: { id: string; type: string; created: number; data: { object: unknown } }, signature = "valid") {
  return new Request("https://unibench.example/api/billing/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature, "content-type": "application/json" },
    body: JSON.stringify(event),
  });
}

export function jsonRequest(path: string, body: unknown, headers: Record<string, string> = {}, method = "POST") {
  return new Request(`https://unibench.example${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}
