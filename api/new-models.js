/*
 * GET /api/new-models: every model that is on a public API right now, newest
 * first, with its company and price (supabase/functions/_shared/model-feed.js
 * says how). The page asks once a minute; Vercel's cache answers, and asks
 * this function at most once a minute, so a new model shows on an open page
 * without a deploy. It reads two public lists and has no key.
 *
 * GET /api/new-models?newest answers with the newest language model only, in
 * words, for Frontier Pulse (public/continuum/pulse/field.js).
 */
import {
  isMainCompany,
  loadFeed,
  priceWords,
  sinceWords,
} from "../supabase/functions/_shared/model-feed.js";

// The last good answer of each list, for as long as this instance lives.
const memory = {};

const reply = (body, status, cache) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cache,
    },
  });

/**
 * The newest language model of a main company that anyone can call. A model
 * on its maker's own list alone can still be for chosen partners only.
 */
const newestOf = (models) => {
  const text = models.filter((model) => model.kind === "text");
  return (
    text.find(
      (m) => isMainCompany(m.company) && m.from.includes("openrouter"),
    ) ?? text[0]
  );
};
const inWords = ({ name, company, price, since }) => ({
  name,
  company,
  price: priceWords(price),
  since: sinceWords(since),
});

export async function GET(request) {
  try {
    const { checkedAt, sources, models } = await loadFeed({ memory });
    const newest = new URL(request.url).searchParams.has("newest");
    return reply(
      newest
        ? inWords(newestOf(models))
        : {
            checkedAt,
            sources,
            models: models.map(({ keys: _keys, ...model }) => model),
          },
      200,
      "public, max-age=0, s-maxage=60, stale-while-revalidate=60",
    );
  } catch (error) {
    console.error("new-models:", error?.message);
    return reply(
      { error: "Neither model list answered. Try again in a minute." },
      502,
      "no-store",
    );
  }
}
