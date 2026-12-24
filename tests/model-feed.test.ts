import { describe, expect, it } from "vitest";
import {
  loadFeed,
  mergeFeeds,
  money,
  parseModelsDev,
  parseOpenRouter,
  priceWords,
  type FeedMemory,
} from "../supabase/functions/_shared/model-feed.js";
import { modelsDevList, openRouterList, orModel, server } from "./model-lists";

const read = (...models: object[]) =>
  parseOpenRouter(openRouterList(...models));
const both = (or: object[], dev: Parameters<typeof modelsDevList>[0]) =>
  mergeFeeds(read(...or), parseModelsDev(modelsDevList(dev)));

describe("OpenRouter's list", () => {
  it("reads the name, company, price per million and exact listing time", () => {
    const [row] = read(
      orModel("openai/gpt-6.3-astra", {
        name: "OpenAI: GPT-6.3 Astra",
        created: Date.UTC(2026, 11, 11, 18, 22) / 1000,
        pricing: {
          prompt: "0.000008",
          completion: "0.00004",
          overrides: [{ min_prompt_tokens: 272000 }],
        },
      }),
    );
    expect(row).toMatchObject({
      id: "openai/gpt-6.3-astra",
      name: "GPT-6.3 Astra",
      company: "OpenAI",
      since: "2026-12-11T18:22Z",
      price: { unit: "tokens", input: 8, output: 40, tier: 272000 },
      url: "https://openrouter.ai/openai/gpt-6.3-astra",
    });
  });

  it("names a company it has never seen from the listing itself", () => {
    const [row] = read(orModel("newlab/one", { name: "New Lab: One" }));
    expect(row).toMatchObject({ company: "New Lab", name: "One" });
  });

  it("makes one row of a model and its variants, and drops routers", () => {
    const rows = read(
      orModel("a/x:free", { name: "A: X (free)" }),
      orModel("a/x", { name: "A: X" }),
      orModel("a/x:batch", { name: "A: X (batch)" }),
      orModel("~a/x-latest", { name: "A: X latest" }),
      orModel("openrouter/auto", { pricing: { prompt: "-1" } }),
    ).filter((row) => !row.id.startsWith("filler/"));
    expect(rows.map((row) => row.id)).toEqual(["a/x"]);
    expect(rows[0].price).toMatchObject({ unit: "tokens" });
  });

  it("never calls a missing price free", () => {
    const zero = { prompt: "0", completion: "0" };
    const [free, unlisted, speech] = read(
      orModel("a/x:free", { pricing: zero }),
      orModel("a/y", { pricing: zero }),
      orModel("a/z", { architecture: { output_modalities: ["speech"] } }),
    );
    expect(free.price).toEqual({ unit: "free", by: "openrouter" });
    expect(unlisted.price).toBeNull();
    expect(speech.price).toBeNull();
  });

  it("strips control characters and refuses a broken list", () => {
    const [row] = read(orModel("a/x", { name: "A: Bad\u202e\nname" }));
    expect(row.name).toBe("Bad name");
    expect(() => parseOpenRouter({ data: [] })).toThrow("too short");
    expect(() => parseOpenRouter("<html>")).toThrow("missing");
  });
});

describe("the two lists as one", () => {
  const since = Date.UTC(2026, 11, 3, 2, 0) / 1000;

  it("prefers the maker's own price and keeps the exact time", () => {
    const models = both(
      [
        orModel("minimax/minimax-m4", {
          name: "MiniMax: MiniMax M4",
          created: since,
          pricing: { prompt: "0.0000005", completion: "0.000002" },
        }),
      ],
      {
        minimax: [
          {
            id: "MiniMax-M4",
            name: "MiniMax-M4",
            release_date: "2026-12-03",
            cost: { input: 0.8, output: 3.1 },
          },
        ],
      },
    );
    const m4 = models.filter((model) => /m4/i.test(model.name));
    expect(m4).toHaveLength(1);
    expect(m4[0]).toMatchObject({
      since: "2026-12-03T02:00Z",
      price: { input: 0.8, output: 3.1, by: "maker" },
    });
  });

  it("lists a model only its maker has, and not what a maker resells", () => {
    const models = both([], {
      minimax: [
        { id: "MiniMax-M4-Highspeed", release_date: "2026-12-03" },
        { id: "gpt-6.3-astra", release_date: "2026-12-11" },
      ],
    });
    const named = models.filter((model) => model.company === "MiniMax");
    expect(named.map((model) => model.name)).toEqual(["MiniMax-M4-Highspeed"]);
  });

  /** "deepseek-v4-pro-0813", which OpenRouter files as "deepseek-v4-pro-20260813". */
  const version = (model: string, day: string, id = model) =>
    orModel(`deepseek/${id}`, {
      canonical_slug: `deepseek/${model}-${day.replaceAll("-", "")}`,
      name: `DeepSeek: ${id}`,
      created: Date.parse(day) / 1000,
    });
  const cost = { input: 0.66, output: 1.98 };

  it("gives a plain name's price to the version it means that day", () => {
    const models = both(
      [
        version("deepseek-v4-pro", "2026-04-23"),
        version("deepseek-v4-pro", "2026-08-12", "deepseek-v4-pro-0813"),
      ],
      {
        deepseek: [{ id: "deepseek-v4-pro", release_date: "2026-08-13", cost }],
      },
    ).filter((model) => model.company === "DeepSeek");
    expect(models).toMatchObject([
      { name: "deepseek-v4-pro-0813", price: { ...cost, by: "maker" } },
      { name: "deepseek-v4-pro", price: { input: 1, by: "openrouter" } },
    ]);
    // Neither answers to a name of the other, or its release would go unsaid.
    expect(
      models[0].keys.filter((key) => models[1].keys.includes(key)),
    ).toEqual([]);
  });

  it("gives no version a price that is dated like none of them", () => {
    const models = both(
      [
        version("deepseek-v4-flash", "2026-04-23"),
        version("deepseek-v4-flash", "2026-07-31", "deepseek-v4-flash-0731"),
      ],
      {
        deepseek: [
          { id: "deepseek-v4-flash", release_date: "2026-12-14", cost },
        ],
      },
    ).filter((model) => model.company === "DeepSeek");
    expect(models.map((model) => model.price)).toMatchObject([
      { by: "openrouter" },
      { by: "openrouter" },
    ]);
  });

  it("keeps apart models whose names differ by a letter or a plus", () => {
    const rows = read(
      orModel("z-ai/glm-4.6"),
      orModel("z-ai/glm-4.6v", { canonical_slug: "z-ai/glm-4.6-20251208" }),
      orModel("cohere/command-a", { name: "Cohere: Command A" }),
      orModel("cohere/command-a-plus", { name: "Cohere: Command A+" }),
    ).filter((row) => !row.id.startsWith("filler/"));
    const keys = rows.flatMap((row) => row.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lists a new model that took over an old one's name", () => {
    const models = both(
      [
        orModel("sakana/fugu-max", {
          name: "Sakana: Fugu Max",
          created: Date.UTC(2026, 8, 11) / 1000,
        }),
      ],
      {
        sakana: [
          { id: "fugu-max", name: "Fugu Max v2", release_date: "2026-12-15" },
          {
            id: "fugu-max-v2.0",
            name: "Fugu Max v2",
            release_date: "2026-12-15",
          },
        ],
      },
    ).filter((model) => model.company === "Sakana AI");
    expect(models.map((model) => model.name)).toEqual([
      "Fugu Max v2",
      "Fugu Max",
    ]);
    expect(models[0].id).not.toBe(models[1].id);
  });

  it("leaves out a date that does not exist", () => {
    const rows = parseModelsDev(
      modelsDevList({ openai: [{ id: "gpt-7", release_date: "2026-02-30" }] }),
    );
    expect(rows.find((row) => row.name === "gpt-7")?.since).toBeNull();
  });
});

describe("loading", () => {
  it("serves the last good list of a source that fails, and says so", async () => {
    const memory: FeedMemory = {};
    const lists = server();
    const first = await loadFeed({ fetch: lists.fetch, memory });
    expect(first.sources.every((source) => source.ok)).toBe(true);

    lists.openRouter = 503;
    const second = await loadFeed({ fetch: lists.fetch, memory });
    expect(second.models).toHaveLength(first.models.length);
    expect(second.sources[0]).toMatchObject({
      ok: false,
      error: "answered 503",
    });
  });

  it("asks for models.dev's 7 MB only when it has changed", async () => {
    const memory: FeedMemory = {};
    const lists = server();
    await loadFeed({ fetch: lists.fetch, memory });
    await loadFeed({ fetch: lists.fetch, memory });
    expect(lists.bodies).toBe(1);
  });

  it("fails when neither answers and nothing is remembered", async () => {
    const lists = server();
    lists.openRouter = 500;
    lists.modelsDev = 500;
    await expect(loadFeed({ fetch: lists.fetch })).rejects.toThrow(
      "openrouter: answered 500; models.dev: answered 500",
    );
  });
});

describe("prices in words", () => {
  it.each([
    [8, "$8"],
    [3.1, "$3.10"],
    [0.8, "$0.80"],
    [0.035, "$0.035"],
    [null, "—"],
  ])("money(%s) is %s", (value, words) => expect(money(value)).toBe(words));

  it("says when a price is not listed", () => {
    expect(priceWords(null)).toBe("Price not listed");
    expect(
      priceWords({ unit: "tokens", input: 8, output: 40, by: "maker" }),
    ).toBe("$8 in / $40 out per 1M tokens");
  });
});
