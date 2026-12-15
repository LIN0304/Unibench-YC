-- UniBench billing schema (Postgres 14+).
-- Apply once per database: psql "$DATABASE_URL" -f db/migrations/0001_billing.sql
-- Card data never touches this database; Stripe holds it.

BEGIN;

CREATE TABLE IF NOT EXISTS billing_accounts (
  id                 text PRIMARY KEY,
  email              text,
  stripe_customer_id text NOT NULL UNIQUE,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing_subscriptions (
  stripe_subscription_id text PRIMARY KEY,
  account_id             text NOT NULL REFERENCES billing_accounts(id),
  plan                   text NOT NULL CHECK (plan IN ('pro', 'partner', 'watch')),
  status                 text NOT NULL,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean NOT NULL DEFAULT false,
  past_due_since         timestamptz,
  stripe_updated_at      timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS billing_subscriptions_account_idx ON billing_subscriptions (account_id);

-- Only an HMAC of each key is stored. The plaintext is shown to the customer once.
CREATE TABLE IF NOT EXISTS api_keys (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES billing_accounts(id),
  prefix     text NOT NULL,
  key_hash   text NOT NULL UNIQUE,
  mode       text NOT NULL CHECK (mode IN ('test', 'live')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS api_keys_account_idx ON api_keys (account_id);

-- One row per key per window. Windows look like 'd:2027-04-01' or 'm:2027-04-01T09:30'.
-- Delete minute rows older than a day with a scheduled job (see docs/billing/BILLING.md).
CREATE TABLE IF NOT EXISTS api_usage (
  key_id     text NOT NULL REFERENCES api_keys(id),
  window_key text NOT NULL,
  count      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key_id, window_key)
);

-- Stripe webhook idempotency.
CREATE TABLE IF NOT EXISTS billing_events (
  stripe_event_id text PRIMARY KEY,
  type            text NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now()
);

-- One API key per completed Checkout Session.
CREATE TABLE IF NOT EXISTS checkout_claims (
  stripe_checkout_session_id text PRIMARY KEY,
  account_id                 text NOT NULL REFERENCES billing_accounts(id),
  claimed_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS studies (
  id                text PRIMARY KEY,
  account_id        text NOT NULL REFERENCES billing_accounts(id),
  plan              text NOT NULL CHECK (plan IN ('study', 'design_partner_study')),
  title             text NOT NULL,
  amount_cents      integer NOT NULL CHECK (amount_cents > 0),
  stripe_invoice_id text NOT NULL UNIQUE,
  status            text NOT NULL CHECK (status IN ('draft', 'open', 'paid', 'void', 'uncollectible')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  paid_at           timestamptz
);

COMMIT;
