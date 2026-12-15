import Stripe from "stripe";
import type {
  GatewayCheckoutSession,
  GatewayEvent,
  GatewayInvoice,
  GatewaySubscription,
  PaymentGateway,
  StudyInvoiceInput,
  SubscriptionCheckoutInput,
} from "./gateway.js";

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export class StripeGateway implements PaymentGateway {
  private readonly stripe: Stripe;

  constructor(
    secretKey: string,
    private readonly webhookSecret: string,
    client?: Stripe,
  ) {
    this.stripe = client ?? new Stripe(secretKey, { appInfo: { name: "unibench-billing" }, maxNetworkRetries: 2 });
  }

  async createSubscriptionCheckout(input: SubscriptionCheckoutInput) {
    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem =
      "id" in input.price
        ? { price: input.price.id, quantity: 1 }
        : {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: input.price.customMonthlyAmountCents,
              recurring: { interval: "month" },
              product_data: { name: input.price.productName, ...(input.taxCode ? { tax_code: input.taxCode } : {}) },
            },
          };

    const session = await this.stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [lineItem],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      ...(input.customerId ? { customer: input.customerId } : { customer_email: input.customerEmail }),
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      automatic_tax: { enabled: input.automaticTax },
      allow_promotion_codes: true,
      metadata: input.metadata,
      subscription_data: { metadata: input.metadata },
      ...(input.customerId ? { customer_update: { address: "auto", name: "auto" } } : {}),
    });
    if (!session.url) throw new Error("Stripe returned a Checkout Session without a URL");
    return { id: session.id, url: session.url };
  }

  async retrieveCheckoutSession(id: string): Promise<GatewayCheckoutSession> {
    const s = await this.stripe.checkout.sessions.retrieve(id);
    return {
      id: s.id,
      mode: s.mode,
      status: s.status,
      customerId: idOf(s.customer),
      customerEmail: s.customer_details?.email ?? s.customer_email ?? null,
      subscriptionId: idOf(s.subscription),
      metadata: (s.metadata ?? {}) as Record<string, string>,
    };
  }

  async retrieveSubscription(id: string): Promise<GatewaySubscription> {
    const sub = await this.stripe.subscriptions.retrieve(id);
    return normalizeSubscription(sub);
  }

  async createPortalSession(customerId: string, returnUrl: string) {
    const session = await this.stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
    return { url: session.url };
  }

  async findOrCreateCustomer(email: string, name?: string) {
    const existing = await this.stripe.customers.list({ email, limit: 1 });
    if (existing.data[0]) return existing.data[0].id;
    const created = await this.stripe.customers.create({ email, ...(name ? { name } : {}) });
    return created.id;
  }

  async createStudyInvoice(input: StudyInvoiceInput): Promise<GatewayInvoice> {
    // Draft invoice that is never sent automatically. The founder reviews and sends it
    // from the Stripe Dashboard. Payment methods follow the Dashboard's invoice settings
    // (turn on card and US bank transfer there).
    const invoice = await this.stripe.invoices.create({
      customer: input.customerId,
      collection_method: "send_invoice",
      days_until_due: input.daysUntilDue,
      auto_advance: false,
      automatic_tax: { enabled: input.automaticTax },
      description: input.title,
      metadata: input.metadata,
    });
    await this.stripe.invoiceItems.create({
      customer: input.customerId,
      invoice: invoice.id,
      amount: input.amountCents,
      currency: "usd",
      description: input.title,
      ...(input.taxCode ? { tax_code: input.taxCode } : {}),
      metadata: input.metadata,
    });
    const result = input.finalize
      ? await this.stripe.invoices.finalizeInvoice(invoice.id!, { auto_advance: false })
      : await this.stripe.invoices.retrieve(invoice.id!);
    return { id: result.id!, status: result.status ?? null, hostedInvoiceUrl: result.hosted_invoice_url ?? null };
  }

  async verifyWebhook(rawBody: string, signatureHeader: string): Promise<GatewayEvent> {
    const event = await this.stripe.webhooks.constructEventAsync(rawBody, signatureHeader, this.webhookSecret);
    return {
      id: event.id,
      type: event.type,
      created: new Date(event.created * 1000),
      object: event.data.object as unknown as Record<string, unknown>,
    };
  }
}

export function normalizeSubscription(sub: Stripe.Subscription): GatewaySubscription {
  const items = sub.items?.data ?? [];
  // Since API 2025-03-31 the billing period lives on each item, not the subscription.
  const ends = items.map((i) => i.current_period_end).filter((n): n is number => typeof n === "number");
  return {
    id: sub.id,
    customerId: idOf(sub.customer)!,
    status: sub.status,
    priceIds: items.map((i) => i.price.id),
    metadata: (sub.metadata ?? {}) as Record<string, string>,
    currentPeriodEnd: ends.length ? new Date(Math.max(...ends) * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  };
}
