import type {
  Account,
  ApiKeyRecord,
  BillingStore,
  StudyRecord,
  StudyStatus,
  SubscriptionRecord,
} from "./store.js";
import { newId } from "./store.js";

/** The slice of pg.Pool that PgStore needs. Keeps the store testable without pg. */
export interface Queryable {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

type Row = Record<string, any>;

const toAccount = (r: Row): Account => ({
  id: r.id,
  email: r.email,
  stripeCustomerId: r.stripe_customer_id,
  createdAt: new Date(r.created_at),
});

const toSub = (r: Row): SubscriptionRecord => ({
  stripeSubscriptionId: r.stripe_subscription_id,
  accountId: r.account_id,
  plan: r.plan,
  status: r.status,
  currentPeriodEnd: r.current_period_end ? new Date(r.current_period_end) : null,
  cancelAtPeriodEnd: r.cancel_at_period_end,
  pastDueSince: r.past_due_since ? new Date(r.past_due_since) : null,
  stripeUpdatedAt: new Date(r.stripe_updated_at),
});

const toKey = (r: Row): ApiKeyRecord => ({
  id: r.id,
  accountId: r.account_id,
  prefix: r.prefix,
  hash: r.key_hash,
  mode: r.mode,
  createdAt: new Date(r.created_at),
  revokedAt: r.revoked_at ? new Date(r.revoked_at) : null,
});

const toStudy = (r: Row): StudyRecord => ({
  id: r.id,
  accountId: r.account_id,
  plan: r.plan,
  title: r.title,
  amountCents: r.amount_cents,
  stripeInvoiceId: r.stripe_invoice_id,
  status: r.status,
  createdAt: new Date(r.created_at),
  paidAt: r.paid_at ? new Date(r.paid_at) : null,
});

export class PgStore implements BillingStore {
  constructor(private readonly db: Queryable) {}

  async getAccount(id: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM billing_accounts WHERE id = $1", [id]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async findAccountByCustomerId(customerId: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM billing_accounts WHERE stripe_customer_id = $1", [customerId]);
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async upsertAccountForCustomer(customerId: string, email: string | null) {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO billing_accounts (id, email, stripe_customer_id) VALUES ($1, $2, $3)
       ON CONFLICT (stripe_customer_id)
       DO UPDATE SET email = COALESCE(billing_accounts.email, EXCLUDED.email)
       RETURNING *`,
      [newId("acct"), email, customerId],
    );
    return toAccount(rows[0]);
  }

  async upsertSubscription(s: SubscriptionRecord) {
    const { rowCount } = await this.db.query(
      `INSERT INTO billing_subscriptions
         (stripe_subscription_id, account_id, plan, status, current_period_end, cancel_at_period_end, past_due_since, stripe_updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (stripe_subscription_id) DO UPDATE SET
         account_id = EXCLUDED.account_id, plan = EXCLUDED.plan, status = EXCLUDED.status,
         current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = EXCLUDED.cancel_at_period_end,
         past_due_since = EXCLUDED.past_due_since, stripe_updated_at = EXCLUDED.stripe_updated_at, updated_at = now()
       WHERE billing_subscriptions.stripe_updated_at <= EXCLUDED.stripe_updated_at`,
      [
        s.stripeSubscriptionId,
        s.accountId,
        s.plan,
        s.status,
        s.currentPeriodEnd,
        s.cancelAtPeriodEnd,
        s.pastDueSince,
        s.stripeUpdatedAt,
      ],
    );
    return (rowCount ?? 0) > 0;
  }

  async getSubscription(id: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM billing_subscriptions WHERE stripe_subscription_id = $1", [id]);
    return rows[0] ? toSub(rows[0]) : null;
  }

  async listSubscriptions(accountId: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM billing_subscriptions WHERE account_id = $1", [accountId]);
    return rows.map(toSub);
  }

  async insertApiKey(k: ApiKeyRecord) {
    await this.db.query(
      "INSERT INTO api_keys (id, account_id, prefix, key_hash, mode, created_at, revoked_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [k.id, k.accountId, k.prefix, k.hash, k.mode, k.createdAt, k.revokedAt],
    );
  }

  async findApiKeyByHash(hash: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM api_keys WHERE key_hash = $1", [hash]);
    return rows[0] ? toKey(rows[0]) : null;
  }

  async listApiKeys(accountId: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM api_keys WHERE account_id = $1 ORDER BY created_at", [accountId]);
    return rows.map(toKey);
  }

  async revokeApiKey(id: string, at: Date) {
    await this.db.query("UPDATE api_keys SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL", [id, at]);
  }

  async incrementUsage(keyId: string, window: string) {
    const { rows } = await this.db.query<Row>(
      `INSERT INTO api_usage (key_id, window_key, count) VALUES ($1, $2, 1)
       ON CONFLICT (key_id, window_key) DO UPDATE SET count = api_usage.count + 1
       RETURNING count`,
      [keyId, window],
    );
    return Number(rows[0].count);
  }

  async recordEvent(eventId: string, type: string) {
    const { rowCount } = await this.db.query(
      "INSERT INTO billing_events (stripe_event_id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [eventId, type],
    );
    return (rowCount ?? 0) > 0;
  }

  async forgetEvent(eventId: string) {
    await this.db.query("DELETE FROM billing_events WHERE stripe_event_id = $1", [eventId]);
  }

  async claimCheckoutSession(sessionId: string, accountId: string) {
    const { rowCount } = await this.db.query(
      "INSERT INTO checkout_claims (stripe_checkout_session_id, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [sessionId, accountId],
    );
    return (rowCount ?? 0) > 0;
  }

  async upsertStudy(s: StudyRecord) {
    await this.db.query(
      `INSERT INTO studies (id, account_id, plan, title, amount_cents, stripe_invoice_id, status, created_at, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (stripe_invoice_id) DO UPDATE SET status = EXCLUDED.status, paid_at = EXCLUDED.paid_at`,
      [s.id, s.accountId, s.plan, s.title, s.amountCents, s.stripeInvoiceId, s.status, s.createdAt, s.paidAt],
    );
  }

  async findStudyByInvoice(id: string) {
    const { rows } = await this.db.query<Row>("SELECT * FROM studies WHERE stripe_invoice_id = $1", [id]);
    return rows[0] ? toStudy(rows[0]) : null;
  }

  async countStudies(plan: StudyRecord["plan"], statuses: StudyStatus[]) {
    const { rows } = await this.db.query<Row>(
      "SELECT count(*)::int AS n FROM studies WHERE plan = $1 AND status = ANY($2::text[])",
      [plan, statuses],
    );
    return Number(rows[0].n);
  }
}
