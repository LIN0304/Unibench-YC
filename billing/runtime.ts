import pg from "pg";
import { ConfigError, loadConfig } from "./config.js";
import { PgStore } from "./pgStore.js";
import { BillingService, json } from "./service.js";
import { StripeGateway } from "./stripeGateway.js";

let cached: BillingService | null = null;

/** One service per warm serverless instance; the pg pool is reused across requests. */
export function getBillingService(): BillingService {
  if (cached) return cached;
  const config = loadConfig();
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 3 });
  cached = new BillingService({
    config,
    store: new PgStore(pool),
    gateway: new StripeGateway(config.stripeSecretKey, config.stripeWebhookSecret),
  });
  return cached;
}

type Handler = (service: BillingService, request: Request) => Promise<Response>;

/** Wraps a route so config problems answer 503 and nothing leaks in error bodies. */
export function route(handler: Handler): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      return await handler(getBillingService(), request);
    } catch (error) {
      if (error instanceof ConfigError) {
        console.error(`[billing] config: ${error.message}`);
        return json(503, { error: "billing_not_configured" });
      }
      console.error("[billing] unhandled", error);
      return json(500, { error: "internal_error" });
    }
  };
}
