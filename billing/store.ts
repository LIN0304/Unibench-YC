import type { PlanId } from "./plans.js";

export interface Account {
  id: string;
  email: string | null;
  stripeCustomerId: string;
  createdAt: Date;
}

/** Mirrors Stripe subscription statuses we care about. */
export type SubscriptionStatus =
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";

export interface SubscriptionRecord {
  stripeSubscriptionId: string;
  accountId: string;
  plan: PlanId;
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** When the subscription first went past_due in the current dunning cycle. */
  pastDueSince: Date | null;
  /** Stripe's event.created for the event that last wrote this row; older events are ignored. */
  stripeUpdatedAt: Date;
}

export interface ApiKeyRecord {
  id: string;
  accountId: string;
  prefix: string;
  hash: string;
  mode: "test" | "live";
  createdAt: Date;
  revokedAt: Date | null;
}

export type StudyStatus = "draft" | "open" | "paid" | "void" | "uncollectible";

export interface StudyRecord {
  id: string;
  accountId: string;
  plan: Extract<PlanId, "study" | "design_partner_study">;
  title: string;
  amountCents: number;
  stripeInvoiceId: string;
  status: StudyStatus;
  createdAt: Date;
  paidAt: Date | null;
}

/**
 * Persistence used by the billing handlers. Two implementations:
 * MemoryStore (tests, local experiments) and PgStore (production, Postgres).
 */
export interface BillingStore {
  getAccount(id: string): Promise<Account | null>;
  findAccountByCustomerId(customerId: string): Promise<Account | null>;
  /** Creates the account for a Stripe customer, or fills in a missing email. */
  upsertAccountForCustomer(customerId: string, email: string | null): Promise<Account>;

  /** Writes the row unless a newer event already wrote it. Returns true if written. */
  upsertSubscription(record: SubscriptionRecord): Promise<boolean>;
  getSubscription(stripeSubscriptionId: string): Promise<SubscriptionRecord | null>;
  listSubscriptions(accountId: string): Promise<SubscriptionRecord[]>;

  insertApiKey(record: ApiKeyRecord): Promise<void>;
  findApiKeyByHash(hash: string): Promise<ApiKeyRecord | null>;
  listApiKeys(accountId: string): Promise<ApiKeyRecord[]>;
  revokeApiKey(id: string, at: Date): Promise<void>;

  /** Adds one request to a usage window and returns the new count. */
  incrementUsage(keyId: string, window: string): Promise<number>;

  /** Records a Stripe event id. Returns false if it was already processed. */
  recordEvent(eventId: string, type: string): Promise<boolean>;
  /** Forgets an event so Stripe's retry can process it again after a failure. */
  forgetEvent(eventId: string): Promise<void>;

  /** First caller for a Checkout Session wins; later callers get false. */
  claimCheckoutSession(sessionId: string, accountId: string): Promise<boolean>;

  upsertStudy(record: StudyRecord): Promise<void>;
  findStudyByInvoice(stripeInvoiceId: string): Promise<StudyRecord | null>;
  countStudies(plan: StudyRecord["plan"], statuses: StudyStatus[]): Promise<number>;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

export class MemoryStore implements BillingStore {
  accounts = new Map<string, Account>();
  subscriptions = new Map<string, SubscriptionRecord>();
  keys = new Map<string, ApiKeyRecord>();
  usage = new Map<string, number>();
  events = new Map<string, string>();
  claims = new Map<string, string>();
  studies = new Map<string, StudyRecord>();

  async getAccount(id: string) {
    return this.accounts.get(id) ?? null;
  }

  async findAccountByCustomerId(customerId: string) {
    for (const a of this.accounts.values()) if (a.stripeCustomerId === customerId) return a;
    return null;
  }

  async upsertAccountForCustomer(customerId: string, email: string | null) {
    const existing = await this.findAccountByCustomerId(customerId);
    if (existing) {
      if (!existing.email && email) existing.email = email;
      return existing;
    }
    const account: Account = { id: newId("acct"), email, stripeCustomerId: customerId, createdAt: new Date() };
    this.accounts.set(account.id, account);
    return account;
  }

  async upsertSubscription(record: SubscriptionRecord) {
    const existing = this.subscriptions.get(record.stripeSubscriptionId);
    if (existing && existing.stripeUpdatedAt > record.stripeUpdatedAt) return false;
    this.subscriptions.set(record.stripeSubscriptionId, { ...record });
    return true;
  }

  async getSubscription(id: string) {
    return this.subscriptions.get(id) ?? null;
  }

  async listSubscriptions(accountId: string) {
    return [...this.subscriptions.values()].filter((s) => s.accountId === accountId);
  }

  async insertApiKey(record: ApiKeyRecord) {
    this.keys.set(record.id, { ...record });
  }

  async findApiKeyByHash(hash: string) {
    for (const k of this.keys.values()) if (k.hash === hash) return k;
    return null;
  }

  async listApiKeys(accountId: string) {
    return [...this.keys.values()].filter((k) => k.accountId === accountId);
  }

  async revokeApiKey(id: string, at: Date) {
    const k = this.keys.get(id);
    if (k && !k.revokedAt) k.revokedAt = at;
  }

  async incrementUsage(keyId: string, window: string) {
    const k = `${keyId}|${window}`;
    const n = (this.usage.get(k) ?? 0) + 1;
    this.usage.set(k, n);
    return n;
  }

  async recordEvent(eventId: string, type: string) {
    if (this.events.has(eventId)) return false;
    this.events.set(eventId, type);
    return true;
  }

  async forgetEvent(eventId: string) {
    this.events.delete(eventId);
  }

  async claimCheckoutSession(sessionId: string, accountId: string) {
    if (this.claims.has(sessionId)) return false;
    this.claims.set(sessionId, accountId);
    return true;
  }

  async upsertStudy(record: StudyRecord) {
    this.studies.set(record.stripeInvoiceId, { ...record });
  }

  async findStudyByInvoice(id: string) {
    return this.studies.get(id) ?? null;
  }

  async countStudies(plan: StudyRecord["plan"], statuses: StudyStatus[]) {
    return [...this.studies.values()].filter((s) => s.plan === plan && statuses.includes(s.status)).length;
  }
}
