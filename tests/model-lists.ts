/** Small stand-ins for the two public model lists (model-feed.js). */

/** One OpenRouter row; anything not given is ordinary. */
export const orModel = (id: string, more: object = {}) => ({
  id,
  canonical_slug: id.replace(/^~|:.*$/g, ""),
  name: id,
  created: Date.UTC(2026, 11, 1) / 1000,
  context_length: 200000,
  architecture: { output_modalities: ["text"] },
  pricing: { prompt: "0.000001", completion: "0.000002" },
  ...more,
});

/** The rows given, then enough old ones to be a whole list. */
export const openRouterList = (...models: object[]) => ({
  data: [
    ...models,
    ...Array.from({ length: 100 }, (_, index) =>
      orModel(`filler/old-${index}`, { created: Date.UTC(2025, 0, 1) / 1000 }),
    ),
  ],
});

export const modelsDevList = (
  makers: Record<string, ({ id: string } & Record<string, unknown>)[]> = {},
) => {
  const list: Record<string, { doc: string; models: object }> = {};
  const all = {
    ...makers,
    anthropic: Array.from({ length: 40 }, (_, index) => ({
      id: `old-${index}`,
      release_date: "2025-01-01",
    })),
  };
  for (const [maker, models] of Object.entries(all))
    list[maker] = {
      doc: `https://${maker}.example/models`,
      models: Object.fromEntries(models.map((model) => [model.id, model])),
    };
  return list;
};

/** Both lists behind one fetch. Set a list to a status to make it fail. */
export function server() {
  const lists = {
    openRouter: openRouterList() as object | number,
    modelsDev: modelsDevList() as object | number,
    /** How many times models.dev's list was sent in full. */
    bodies: 0,
    fetch: (async (url: string, init?: RequestInit) => {
      const own = String(url).includes("openrouter.ai");
      const list = own ? lists.openRouter : lists.modelsDev;
      if (typeof list === "number") return new Response("", { status: list });
      if (own) return Response.json(list);
      const body = JSON.stringify(list);
      const etag = `"${body.length}"`;
      if (new Headers(init?.headers).get("if-none-match") === etag)
        return new Response(null, { status: 304 });
      lists.bodies += 1;
      return new Response(body, { headers: { etag } });
    }) as typeof fetch,
  };
  return lists;
}
