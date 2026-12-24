/*
 * GET /api/benchmarks: the newest benchmark results, test by test, from the
 * file Epoch AI rebuilds every day (api/_lib/epoch.js; CC BY 4.0). The
 * Telegram bot reads it. No key.
 */
import { loadTests } from "./_lib/epoch.js";

const memory = {};

const reply = (body, status, cache) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cache,
    },
  });

export async function GET() {
  try {
    return reply(
      await loadTests({ memory }),
      200,
      "public, max-age=0, s-maxage=600, stale-while-revalidate=3600",
    );
  } catch (error) {
    console.error("benchmarks:", error?.message);
    return reply(
      { error: "The benchmark results did not answer. Try again later." },
      502,
      "no-store",
    );
  }
}
