# Billing

UniBench charges for the Pro API, Partner licences, Watch and decision studies through
Stripe. This document covers what is built, how money and access flow, and what still
needs a person before anything goes live.

Status: **test mode only.** Live Stripe keys are refused unless `BILLING_ALLOW_LIVE=true`.
Every price comes from the December 2026 business plan, where all prices are proposals.

## Plans

| Plan | Price (proposal) | How it is sold | What it grants |
| --- | --- | --- | --- |
| Free | $0 | Website | Anonymous API 60 req/min per IP; free key 600/min, 100,000/day; bulk snapshots |
| Pro API | $149 / month | Self-serve Stripe Checkout | Pro quota (assumed 3,000/min, 1,000,000/day), commercial terms |
| Partner licence | from $2,500 / month | Founder sends a Checkout link | Partner quota (assumed 10,000/min, no daily cap), redistribution under contract |
| Watch | $2,000 / month | Founder sends a Checkout link | `watch: true` on the entitlement |
| Decision study | $15,000 | Founder drafts a Stripe invoice | Tracked in `studies` |
| Design-partner study | $6,000 (first 3 only) | Founder drafts a Stripe invoice | Tracked in `studies`, capped at 3 |

Prices live in `billing/plans.ts` for display and checks. What a customer is charged
comes from the Stripe Price each `STRIPE_PRICE_*` env var points at, so a price change is
a new Price in Stripe plus an env var change. Pro and Partner quotas are assumptions (the
plan says only "higher" and "contracted"); override them with `BILLING_QUOTA_*` env vars.

## Flow

```
Website "Get Pro" ──POST /api/billing/checkout──▶ Stripe Checkout (hosted)
                                                       │ pays
            /billing/success.html?session_id=… ◀───────┘
                     │ POST /api/billing/claim-key  (once per session)
                     ▼
               API key shown once (only an HMAC is stored)

Stripe ──POST /api/billing/webhook──▶ verify signature ─▶ dedupe by event id
        checkout.session.completed, customer.subscription.*  ─▶ re-fetch subscription, upsert
        invoice.finalized/paid/voided/marked_uncollectible     ─▶ study status
```

Access is computed, not stored: `entitlementForAccount` looks at the account's
subscriptions and returns the highest API tier (`partner` > `pro` > `free`).

- `active`, `trialing`: granted.
- `past_due`: granted for `BILLING_PAST_DUE_GRACE_DAYS` (default 7) from the first failure,
  while Stripe retries the card. Then the key drops to Free quotas.
- `canceled`, `unpaid`, `paused`, `incomplete*`: Free quotas. Keys keep working on Free.

Webhooks are idempotent (`billing_events`), out-of-order safe (subscription state is
re-fetched from Stripe and older writes lose to newer ones), and retried by Stripe on
failure (a failed event is forgotten so the retry is processed).

## Endpoints

All are Vercel Node functions under `api/billing/`. They use web-standard
`Request`/`Response` handlers; the logic is in `billing/service.ts`.

| Route | Auth | Purpose |
| --- | --- | --- |
| `POST /api/billing/checkout` | none | Pro Checkout Session. Body `{ "email"?: string }` → `{ url }` |
| `POST /api/billing/claim-key` | Checkout session id | First API key, once per completed session |
| `GET /api/billing/entitlement` | API key | Tier, quota, Watch flag, grace flag |
| `POST /api/billing/portal` | API key | Stripe customer portal URL (card, invoices, cancel) |
| `POST /api/billing/rotate-key` | API key | New key, old one revoked |
| `POST /api/billing/webhook` | Stripe signature | Stripe events |
| `POST /api/billing/admin` | `BILLING_ADMIN_TOKEN` | Founder actions below |

Admin actions (nothing is sent to customers automatically):

```bash
# Draft a $15,000 study invoice (add "design_partner": true for $6,000, max 3; "finalize": true for a payable link)
curl -X POST "$SITE/api/billing/admin" -H "authorization: Bearer $BILLING_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"action":"study_invoice","email":"cto@lab.example","title":"Coding agents decision study"}'

# Checkout link for Watch, or for a Partner contract at a custom amount (>= $2,500/month)
-d '{"action":"subscription_link","plan":"partner","email":"bd@lab.example","monthly_amount_cents":300000}'

# Customer portal link for a customer
-d '{"action":"portal_link","customer_id":"cus_..."}'
```

The API itself (keyed model and score endpoints) is not built yet. When it is, call
`resolveApiKey`, `entitlementForAccount` and `checkAndCountRequest` from
`billing/entitlements.ts` before serving a keyed request. Anonymous 60/min limits belong
in a Vercel Firewall rate-limit rule, not in this code.

## Data

`db/migrations/0001_billing.sql` creates seven Postgres tables: `billing_accounts`,
`billing_subscriptions`, `api_keys`, `api_usage`, `billing_events`, `checkout_claims`,
`studies`. No card data is stored. Delete old minute rows from `api_usage` daily:

```sql
DELETE FROM api_usage WHERE window_key LIKE 'm:%' AND window_key < 'm:' || to_char(now() - interval '1 day', 'YYYY-MM-DD');
```

## Configuration

See `.env.example`. Required: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`PUBLIC_SITE_URL`, `DATABASE_URL`, `BILLING_ADMIN_TOKEN` (32+ chars),
`API_KEY_PEPPER` (32+ chars). Optional: `STRIPE_PRICE_PRO`, `STRIPE_PRICE_WATCH`,
`STRIPE_PRICE_PARTNER`, `STRIPE_AUTOMATIC_TAX`, `BILLING_ALLOW_LIVE`, grace days, quota
overrides. A missing value makes the billing routes answer 503; the site is unaffected.

## Testing

```bash
npm run typecheck:billing
npm run test:billing
# Postgres store too, against a throwaway database (the test drops the billing tables):
BILLING_TEST_DATABASE_URL=postgres://localhost:5432/billing_test npm run test:billing
```

End to end in Stripe test mode (needs a Stripe account and `vercel dev`, since the local
Vite dev server proxies `/api` to the Python backend):

```bash
stripe listen --forward-to localhost:3000/api/billing/webhook   # prints the whsec_ secret
stripe trigger checkout.session.completed
```

Use card `4242 4242 4242 4242` for a successful payment and `4000 0000 0000 0341` to
test a failed renewal (past_due and the grace window).

## Tax and invoices

- `STRIPE_AUTOMATIC_TAX=true` turns on Stripe Tax in Checkout and invoices. Only turn it on
  after registering where UniBench must collect tax. Checkout always collects the billing
  address and business tax IDs, so B2B reverse charge works when Stripe Tax is on.
- Tax codes in `plans.ts` (`txcd_10103000` for API/SaaS, `txcd_20030000` for studies and
  Watch) are starting points to confirm in Stripe Tax.
- Study invoice payment methods follow the Stripe Dashboard's invoice settings. Turn on
  card and US bank transfer there.

## Going live (people, not code)

1. Choose where the company is incorporated. Stripe does not onboard Taiwan-based
   businesses directly; the plan's Stripe-first design assumes a US entity (for example
   Delaware via Stripe Atlas) or another Stripe-supported country.
2. Open the Stripe account, finish identity and bank verification.
3. Confirm prices; create the live Products and Prices; set `STRIPE_PRICE_*`.
4. Configure the customer portal (cancel, update card, invoices) in the Dashboard.
5. Provision Postgres (for example Neon or Supabase) and run the migration.
6. Add the live webhook endpoint `/api/billing/webhook` with the events above; set
   `STRIPE_WEBHOOK_SECRET`.
7. Set the remaining env vars in Vercel Production, then `BILLING_ALLOW_LIVE=true`.
8. Publish API terms, privacy policy and refund policy; link them from Checkout.
9. Register for tax where required, then set `STRIPE_AUTOMATIC_TAX=true`.
