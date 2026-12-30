// @vitest-environment node
// Every screen of the Telegram bot: what it says, what it draws, where its
// buttons lead. The lists and the results are stand-ins.
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { companyInk, drawing, picture } from "../api/_lib/draw.js";
import { loadTests, parseCsv } from "../api/_lib/epoch.js";
import { GET as card } from "../api/card.js";
import { providerColor } from "../src/lib/modelScores";
import {
  COMMANDS,
  DIGEST,
  keyOf,
  screen,
} from "../supabase/functions/_shared/bot-screens.js";

const NOW = Date.UTC(2026, 11, 24, 18);
const ago = (days: number) =>
  `${new Date(NOW - days * 86400000).toISOString().slice(0, 16)}Z`;
const model = (id: string, more: object = {}) => ({
  id,
  name: id.split("/")[1],
  company: "OpenAI",
  kind: "text",
  context: 200000,
  open: false,
  since: ago(3),
  price: { unit: "tokens", input: 1, output: 2, by: "openrouter" },
  url: `https://openrouter.ai/${id}`,
  from: ["openrouter"],
  ...more,
});
const LONG = `${"Very Long Name & <Preview> ".repeat(4)}Final`;
/** Something of everything, with the longest words a list could hold. */
const feed = {
  checkedAt: new Date(NOW).toISOString(),
  sources: [
    { name: "openrouter", ok: true, at: NOW - 30000 },
    { name: "models.dev", ok: false, at: null, error: "503" },
  ],
  models: [
    model("openai/gpt-7", { since: ago(0), context: 1050000 }),
    ...Array.from({ length: 9 }, (_, i) =>
      model(`long/${i}`, {
        name: `${i} ${LONG}`,
        company: `The ${LONG}`,
        price: {
          unit: "tokens",
          input: 0.0123,
          output: 1234.5,
          tier: 272000,
          by: "maker",
        },
      }),
    ),
    ...["image", "video", "speech", "embeddings", "decisions"].map((kind, i) =>
      model(`k/${kind}`, {
        kind,
        company: `Lab ${i}`,
        since: i ? ago(20 * i) : null,
        price: [
          null,
          { unit: "free", by: "openrouter" },
          { unit: "request", amount: 0.04, by: "openrouter" },
          { unit: "tokens", input: 0.1, output: null, by: "openrouter" },
          { unit: "tokens", input: 1, output: 2, image: 30, by: "openrouter" },
        ][i],
        from: ["openrouter", "models.dev"],
      }),
    ),
    ...Array.from({ length: 30 }, (_, i) =>
      model(`anthropic/claude-${i}`, { company: "Anthropic", since: ago(i) }),
    ),
    // Its address is as long as a search may be.
    ...Array.from({ length: 8 }, (_, i) =>
      model(`x/${i}`, {
        name: `${"word ".repeat(8).trim()} ${i}`,
        company: `Co ${i}`,
      }),
    ),
  ],
};
const result = (i: number) => ({
  model: `Model ${i}`,
  company: "Google",
  score: 100 - 9 * i,
  out: "2026-12-01",
  ran: "2026-12-20",
  place: i + 1,
});
const tests = {
  ok: true,
  tests: Array.from({ length: 13 }, (_, i) => ({
    id: `a_test_with_a_long_file_name_${i}`,
    name: i ? `Test ${i}` : LONG,
    ran: i % 2 ? null : "2026-12-20",
    until: "2026-12-19",
    count: 40,
    rows: Array.from({ length: 10 }, (_, k) => result(k)),
    // Once among the best, once far below them.
    newest: i % 2 ? result(3) : { ...result(9), model: "Newest", place: 28 },
  })),
  index: Array.from({ length: 40 }, (_, i) => ({
    model: `Model ${i}`,
    company: "OpenAI",
    score: 60 + i,
    out: ago(1200 - 30 * i).slice(0, 10),
  })),
};
const data = { feed, tests, now: NOW };
const words = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&(lt|gt|quot|amp);/g, "x");

type Keys = [string, string][][];

/** Every screen a finger can get to, from the menu, by its address. */
function everyScreen(alerts = "on") {
  const waiting = [
    ...COMMANDS.map(([, , address]) => address as string),
    `find:${"word ".repeat(8).trim()}:0`,
    `model:${keyOf("openai/gpt-7")}:new`,
    `new:${feed.models
      .slice(1, 1 + DIGEST)
      .map(({ id }) => keyOf(id))
      .join(".")}`,
  ];
  const seen = new Map<string, NonNullable<ReturnType<typeof screen>>>();
  while (waiting.length) {
    const address = waiting.pop()!;
    if (seen.has(address) || address.startsWith("set:")) continue;
    const made = screen(address, { ...data, alerts });
    expect(made, address).not.toBeNull();
    seen.set(address, made!);
    for (const [, to] of (made!.keys as Keys).flat())
      if (!to.startsWith("https://")) waiting.push(to);
  }
  return seen;
}
const all = everyScreen();

describe("the bot's screens", () => {
  it("has no button that leads nowhere, and every command opens one", () => {
    expect(all.size).toBeGreaterThan(80);
    for (const kind of ["start", "models", "model", "companies", "company"])
      expect([...all.keys()].some((a) => a.startsWith(kind))).toBe(true);
    for (const which of ["weeks", "prices", "progress", "kinds"])
      expect(all.has(`chart:${which}`)).toBe(true);
    for (const which of ["tests:1", "sites", "alerts"])
      expect(all.has(which)).toBe(true);
  });

  it("stays within what Telegram takes", () => {
    for (const [address, { text, list = [], keys }] of all) {
      expect(words(text).length, address).toBeLessThanOrEqual(1024);
      expect(words([text, ...list].join("\n")).length).toBeLessThan(4096);
      for (const row of keys as Keys) {
        expect(row.length, address).toBeLessThanOrEqual(3);
        for (const [label, to] of row) {
          expect(label.length, address).toBeLessThanOrEqual(30);
          if (!to.startsWith("https://"))
            expect(Buffer.byteLength(`+${to}`), to).toBeLessThanOrEqual(64);
        }
      }
    }
    for (const [name, description] of COMMANDS) {
      expect(name).toMatch(/^[a-z]{1,32}$/);
      expect(description.length).toBeLessThanOrEqual(256);
    }
  });

  it("closes every tag and lets no name become one", () => {
    for (const [address, made] of all) {
      const text = [made.text, ...(made.list ?? [])].join("\n");
      const open: string[] = [];
      for (const [, end, tag] of text.matchAll(/<(\/?)([a-z-]+)[^>]*>/g)) {
        if (end) expect(open.pop(), address).toBe(tag);
        else open.push(tag);
      }
      expect(open, address).toEqual([]);
      expect(text).not.toContain("<Preview");
    }
  });

  it("draws every one of them", () => {
    for (const [address, made] of all) {
      expect(made.art, address).toBeDefined();
      const svg = drawing(made, "Dec 24, 18:00 UTC");
      expect(svg, address).not.toMatch(/NaN|undefined|Infinity|null/);
      expect(svg).not.toContain("<Preview");
    }
    const png = picture(all.get("start"), "Dec 24, 18:00 UTC");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1200]);
  });

  it("uses the site's own company colours", () => {
    for (const name of [
      ..."OpenAI Anthropic Google DeepSeek Meta Alibaba NVIDIA SpaceXSI".split(
        " ",
      ),
      ..."MiniMax Xiaomi Tencent Cohere Inworld ByteDance Z.ai".split(" "),
      "Moonshot AI",
      "Mistral AI",
      "Thinking Machines Lab",
      "Resemble AI",
    ])
      expect(companyInk(name), name).toBe(providerColor(name));
  });

  it("never draws what somebody typed", () => {
    const made = screen("find:claude 1:0", data)!;
    expect(made.text).toContain("“claude 1”");
    expect(drawing(made, "")).not.toContain("claude 1:0");
    expect(`${made.title} ${made.line}`).not.toContain("claude 1");
    // Nothing found has no picture at all.
    expect(screen("find:nothing here:0", data)).not.toHaveProperty("art");
  });

  it("has nothing at an address that is not one", () => {
    for (const address of [
      "",
      "constructor",
      "toString:0",
      "models:hats:0",
      "chart:toString",
      "model:gone",
      "company:gone",
      "test:gone",
      "new:",
      "set:off",
    ])
      expect(screen(address, data), address).toBeNull();
    // A page past the end is the last page.
    expect(screen("models:all:999", data)!.text).toContain("Page 9 of 9");
  });

  it("tells a new model's price, whose it is, and when it came", () => {
    const made = screen(`model:${keyOf("long/0")}:new`, data)!;
    expect(made.place).toBe("New model");
    expect(made.text).toContain("<b>New model: 0 Very Long Name &amp; &lt;");
    expect(made.text).toContain("$0.0123 in / $1234.50 out per 1M tokens (The");
    expect(made.text).toContain("Costs more above 272K prompt tokens");
    expect(made.text).toContain(`unix="${Date.parse(ago(3)) / 1000}"`);
    expect(made.text).toContain(">Dec 21, 18:00 UTC</tg-time>");
  });

  it("still names its sites when the results do not answer", () => {
    const made = screen("sites", { ...data, tests: null })!;
    expect(made.text).toContain("The 2 sites this bot reads");
    expect(made.text).toContain("not answering now");
    expect(screen("tests:0", { ...data, tests: null })).toBeNull();
    expect(screen("chart:progress", { ...data, tests: null })).toBeNull();
  });
});

describe("the picture's address", () => {
  it("answers 404 to what it does not know, before it reads any list", async () => {
    const long = `https://x/api/card?screen=${"a".repeat(201)}`;
    expect((await card(new Request(long))).status).toBe(404);
  });
});

describe("Epoch AI's results", () => {
  const recent = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
  const files = (more: Record<string, string> = {}) => ({
    "model_metadata.csv": [
      "model_version,model_group,display_name,organization,date",
      "a_high,A,A (high),OpenAI,2026-01-01",
      "a_max,A,A (max),OpenAI,2026-01-01",
      `b,B,B,"Google DeepMind,Google",${recent}`,
      "c,C,C,,2025-01-01",
    ].join("\n"),
    "benchmark_metadata.csv": [
      "benchmark,source_file,score_column,scale,superseded_by",
      ...Array.from(
        { length: 11 },
        (_, i) => `Test ${i},t${i}.csv,Score,${i ? 1 : 0.01},`,
      ),
      "Old one,old.csv,Score,1,Test 1",
      "FrontierMath-Tier-4-v2-Private,,,,",
    ].join("\n"),
    ...Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => [
        `t${i}.csv`,
        [
          "Model version,Score,Release date,Organization,Started at",
          `a_high,${i ? 0.5 : 50},2026-01-01,OpenAI,2026-02-01T00:00:00Z`,
          `a_max,${i ? 0.7 : 70},2026-01-01,OpenAI,2026-02-02T00:00:00Z`,
          `b,${i ? 0.612 : 61.2},${recent},,${recent}T01:00:00Z`,
          `c,${i ? 0.1 : 10},2025-01-01,,`,
          "unknown,1,2026-01-01,,",
          "a_max,,2026-01-01,,",
        ].join("\n"),
      ]),
    ),
    "old.csv": "Model version,Score\na_max,1\nb,1\nc,1",
    "epoch_capabilities_index/eci_scores.csv": `Display name,Organization,eci,date\nA,OpenAI,151.6,2026-01-01\nB,Google DeepMind,,${recent}`,
    ...more,
  });
  const serve = (content: Record<string, string>) => {
    const zip = zipSync(
      Object.fromEntries(
        Object.entries(content).map(([name, text]) => [name, strToU8(text)]),
      ),
    );
    return (async (_: string, init?: RequestInit) =>
      new Headers(init?.headers).get("if-none-match") === '"1"'
        ? new Response(null, { status: 304 })
        : new Response(zip, {
            headers: { etag: '"1"' },
          })) as unknown as typeof fetch;
  };

  it("keeps one row per model, at its best setting, and knows the newest", async () => {
    const own = "Best score (across scorers)";
    const read = await loadTests({
      fetch: serve(
        files({
          "frontiermath_tier_4_v2_private.csv": `Model version,${own},Release date\na_max,1,2026-01-01\nb,0.5,${recent}\nc,0,2025-01-01`,
        }),
      ),
    });
    expect(read.tests).toHaveLength(12);
    const first = read.tests.find(({ id }) => id === "t0")!;
    expect(first.rows).toEqual([
      expect.objectContaining({
        model: "A",
        company: "OpenAI",
        score: 70,
        place: 1,
      }),
      expect.objectContaining({
        model: "B",
        company: "Google",
        score: 61.2,
        place: 2,
      }),
      expect.objectContaining({
        model: "C",
        company: "Unknown",
        score: 10,
        place: 3,
      }),
    ]);
    expect(first).toMatchObject({ count: 3, ran: recent });
    expect(first.newest).toMatchObject({ model: "B", place: 2 });
    expect(read.tests.map(({ name }) => name)).toContain(
      "FrontierMath Tier 4 v2",
    );
    expect(read.tests.some(({ id }) => id === "old")).toBe(false);
    expect(read.index).toEqual([
      { model: "A", company: "OpenAI", score: 152, out: "2026-01-01" },
    ]);
  });

  it("keeps the last good answer, and says that it is that", async () => {
    const memory = {};
    const good = serve(files());
    expect(await loadTests({ fetch: good, memory })).toMatchObject({
      ok: true,
    });
    expect(await loadTests({ fetch: good, memory })).toMatchObject({
      ok: true,
    });
    const down = (async () =>
      new Response("", { status: 503 })) as unknown as typeof fetch;
    const kept = await loadTests({ fetch: down, memory });
    expect(kept.ok).toBe(false);
    expect(kept.tests).toHaveLength(11);
    await expect(loadTests({ fetch: down })).rejects.toThrow("503");
  });

  it("reads quoted fields", () => {
    expect(parseCsv('a,b\r\n"x, ""y""","1\n2"\n')).toEqual([
      { a: 'x, "y"', b: "1\n2" },
    ]);
  });
});
