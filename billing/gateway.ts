/**
 * The payment provider as the rest of the billing code sees it. Stripe implements it
 * today (stripeGateway.ts). Keeping this narrow lets a merchant-of-record or a Taiwan
 * gateway be added later without touching the webhook, entitlement or key logic.
 */

export interface GatewaySubscription {
  id: string;
  customerId: string;
  status: string;
  priceIds: string[];
  metadata: Record<string, string>;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface GatewayCheckoutSession {
  id: string;
  /** "subscription", "payment" or "setup". */
  mode: string;
  /** "open", "complete" or "expired". */
  status: string | null;
  customerId: string | null;
  customerEmail: string | null;
  subscriptionId: string | null;
  metadata: Record<string, string>;
}

export interface GatewayEvent {
  id: string;
  type: string;
  created: Date;
  /** The event's data.object, loosely typed. */
  object: Record<string, unknown>;
}

export interface SubscriptionCheckoutInput {
  plan: "pro" | "partner" | "watch";
  /** An existing Price id, or a custom monthly amount (partner contracts). */
  price: { id: string } | { customMonthlyAmountCents: number; productName: string };
  customerEmail?: string;
  customerId?: string;
  successUrl: string;
  cancelUrl: string;
  automaticTax: boolean;
  taxCode?: string;
  metadata: Record<string, string>;
}

export interface StudyInvoiceInput {
  customerId: string;
  title: string;
  amountCents: number;
  daysUntilDue: number;
  taxCode?: string;
  automaticTax: boolean;
  metadata: Record<string, string>;
  /** Finalize so it gets an invoice number and payment page. Never sends it. */
  finalize: boolean;
}

export interface GatewayInvoice {
  id: string;
  status: string | null;
  hostedInvoiceUrl: string | null;
}

export interface PaymentGateway {
  createSubscriptionCheckout(input: SubscriptionCheckoutInput): Promise<{ id: string; url: string }>;
  retrieveCheckoutSession(id: string): Promise<GatewayCheckoutSession>;
  retrieveSubscription(id: string): Promise<GatewaySubscription>;
  createPortalSession(customerId: string, returnUrl: string): Promise<{ url: string }>;
  findOrCreateCustomer(email: string, name?: string): Promise<string>;
  createStudyInvoice(input: StudyInvoiceInput): Promise<GatewayInvoice>;
  /** Verifies the webhook signature and parses the event. Throws if invalid. */
  verifyWebhook(rawBody: string, signatureHeader: string): Promise<GatewayEvent>;
}
