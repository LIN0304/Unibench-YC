// @vitest-environment node
// The Telegram bot against its real SQL (supabase/migrations), in a Postgres
// that runs inside the test. Telegram, the website and the lists are stand-ins.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadFeed } from "../supabase/functions/_shared/model-feed.js";
import { answer } from "../supabase/functions/model-watch/answer.js";
import { telegramBot } from "../supabase/functions/model-watch/telegram.js";
import { watch } from "../supabase/functions/model-watch/watch.js";
import { openRouterList, orModel, server } from "./model-lists";

// The schedule's own file needs pg_cron and pg_net, which only Supabase has.
const migration = [
  "20261224000000_model_watch.sql",
  "20261224000200_model_watch_where.sql",
  "20261224000300_model_watch_bot.sql",
]
  .map((file) =>
    readFileSync(
      new URL(`../supabase/migrations/${file}`, import.meta.url),
      "utf8",
    ),
  )
  .join("\n");
const ARGUMENTS: Record<string, string[]> = {
  begin: ["p_run_key"],
  record: ["p_models::jsonb", "p_fingerprint", "p_etag"],
  claim: ["p_limit"],
  settle: ["p_ids", "p_error"],
  note: ["p_note::jsonb"],
  hook: ["p_secret"],
  alerts: ["p_mode"],
};

let pg: PGlite;
let lists: ReturnType<typeof server>;
let memory: object;
/** Every message that reached the chat, new or edited. */
let sent: {
  chat: unknown;
  text: string;
  silent: boolean;
  picture: string | null;
  edit?: number;
  keys: { text: string; url?: string; callback_data?: string }[];
}[];
/** Every other call to Telegram. */
let calls: { method: string; body: Record<string, unknown> }[];
let refuse: ((text: string, method: string) => object | null) | null;
let siteDown: boolean;

const one = async (sql: string) =>
  Object.values((await pg.query<Record<string, unknown>>(sql)).rows[0])[0];
const db = async (name: string, args: Record<string, unknown>) => {
  const values = ARGUMENTS[name].map((argument) => {
    const [key, json] = argument.split("::");
    return json ? JSON.stringify(args[key]) : args[key];
  });
  const list = ARGUMENTS[name].map(
    (argument, index) =>
      `$${index + 1}${argument.slice(argument.search(/::|$/))}`,
  );
  const { rows } = await pg.query<{ out: unknown }>(
    `select public.model_watch_${name}(${list.join(", ")}) as out`,
    values,
  );
  return rows[0].out;
};
const site = {
  feed: () => loadFeed({ fetch: lists.fetch }),
  tests: async () => {
    throw new Error("The site answered 502");
  },
  // Its own address stands in for the picture.
  card: async (address: string) => {
    if (siteDown) throw new Error("The site answered 502");
    return new Blob([address]);
  },
  photo: async () => new Blob(["photo"]),
};
type Body = {
  chat_id?: unknown;
  text?: string;
  caption?: string;
  message_id?: number;
  disable_notification?: boolean;
  media?: { caption: string };
  reply_markup?: { inline_keyboard: (typeof sent)[number]["keys"][] };
};
const telegram = async (method: string, body: Body = {}, file?: Blob) => {
  const text = body.text ?? body.caption ?? body.media?.caption;
  const problem = refuse?.(text ?? "", method);
  if (problem) throw Object.assign(new Error("Telegram: refused"), problem);
  if (text === undefined) {
    calls.push({ method, body: body as Record<string, unknown> });
    return method === "getMe"
      ? { id: 99, username: "unibench_bot" }
      : { total_count: 0 };
  }
  sent.push({
    chat: body.chat_id,
    text,
    silent: Boolean(body.disable_notification),
    picture: file ? await file.text() : null,
    ...(body.message_id ? { edit: body.message_id } : {}),
    keys: body.reply_markup!.inline_keyboard.flat(),
  });
  return {};
};

/** One minute later: the 20-second and next-try waits are over. */
const check = async (more: object = {}) => {
  await pg.exec(`
    update model_watch.settings set last_run_at = last_run_at - interval '1 minute';
    update model_watch.models set next_try_at = next_try_at - interval '1 minute';
  `);
  return watch({
    db,
    telegram,
    site,
    hook: "https://bot.example/model-watch",
    tokenMark: "one",
    load: ({ memory }: { memory: object }) =>
      loadFeed({ fetch: lists.fetch, memory }),
    memory,
    runKey: await one("select run_key from model_watch.settings"),
    ...more,
  } as unknown as Parameters<typeof watch>[0]);
};
const today = () => Math.floor(Date.now() / 1000) - 600;
const release = (...ids: string[]) => {
  lists.openRouter = openRouterList(
    ...ids.map((id) =>
      orModel(id, { name: `New Lab: ${id.split("/")[1]}`, created: today() }),
    ),
  );
};
/** Seeded, linked to chat 7 and set up with Telegram. */
const start = async () => {
  await pg.exec("update model_watch.settings set chat_id = 7");
  await check();
  calls = [];
};
/** Telegram brings something, with the secret it was given. */
const bring = async (update: object) => {
  const p_secret = await one("select hook_secret from model_watch.settings");
  const run = await db("hook", { p_secret });
  sent = [];
  await answer({
    update,
    telegram,
    db,
    site,
    run,
    chatId: null,
  } as unknown as Parameters<typeof answer>[0]);
  return sent;
};
const type = (text: string, id = 7) =>
  bring({ message: { chat: { type: "private", id }, text } });
const press = (data: string, id = 7) =>
  bring({
    callback_query: {
      id: "q",
      data,
      message: { message_id: 40, chat: { type: "private", id } },
    },
  });

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(
    "create role anon; create role authenticated; create role service_role;",
  );
  await pg.exec(migration);
}, 30_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await pg.exec(`
    truncate model_watch.models cascade;
    delete from model_watch.settings;
    insert into model_watch.settings default values;
  `);
  lists = server();
  memory = {};
  sent = [];
  calls = [];
  refuse = null;
  siteDown = false;
});

describe("finding new models", () => {
  it("remembers the first list without a word, then reports only what is new", async () => {
    await start();
    expect(await one("select count(*)::int from model_watch.models")).toBe(140);
    expect(sent).toEqual([]);

    release("newlab/one");
    expect(await check()).toMatchObject({ added: 1, sent: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chat: 7 });
    expect(sent[0].text).toContain("New model: one");
    expect(sent[0].text).toContain("$1 in / $2 out per 1M tokens");

    // The same list again, and a restarted function: nothing more.
    memory = {};
    expect(await check()).toMatchObject({ added: 0, sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it("does not take the other list's name for a second model", async () => {
    await start();
    release("openai/gpt-7");
    await check();
    lists.modelsDev = {
      ...(lists.modelsDev as object),
      openai: { models: { a: { id: "gpt-7", release_date: "2026-12-24" } } },
    };
    expect(await check()).toMatchObject({ added: 0, sent: 0 });
    // And when OpenRouter drops it, its maker's listing is still the same one.
    lists.openRouter = openRouterList();
    expect(await check()).toMatchObject({ added: 0, sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it("reports a new version of a known model, once, whichever list has it first", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const plain = orModel("deepseek/deepseek-v4", {
      canonical_slug: "deepseek/deepseek-v4-20260423",
      name: "DeepSeek: DeepSeek V4",
      created: Date.UTC(2026, 3, 23) / 1000,
    });
    const next = orModel("deepseek/deepseek-v4-0115", {
      canonical_slug: `deepseek/deepseek-v4-${day.replaceAll("-", "")}`,
      name: "DeepSeek: DeepSeek V4 0115",
      created: today(),
    });
    lists.openRouter = openRouterList(plain);
    await start();
    lists.openRouter = openRouterList(plain, next);
    expect(await check()).toMatchObject({ added: 1, sent: 1 });
    expect(sent[0].text).toContain("DeepSeek V4 0115");

    // The maker lists another first, under its plain name; the version follows.
    const openai = { models: { a: { id: "gpt-7", release_date: day } } };
    lists.modelsDev = { ...(lists.modelsDev as object), openai };
    expect(await check()).toMatchObject({ added: 1, sent: 1 });
    const dated = orModel(`openai/gpt-7-${day}`, { created: today() });
    lists.openRouter = openRouterList(plain, next, dated);
    expect(await check()).toMatchObject({ added: 0, sent: 0 });
    // With either list gone, still nothing is taken for new.
    lists.openRouter = 503;
    memory = {};
    expect(await check()).toMatchObject({ added: 0, sent: 0 });
    expect(sent).toHaveLength(2);
  });

  it("stays quiet about an old model that is only newly listed", async () => {
    await start();
    lists.openRouter = openRouterList(
      orModel("oldlab/classic", { created: Date.UTC(2024, 0, 1) / 1000 }),
    );
    expect(await check()).toMatchObject({ added: 1, sent: 0 });
  });

  it("does not start from half a list", async () => {
    lists.modelsDev = 503;
    expect(await check()).toMatchObject({
      error: "The first check needs both model lists",
    });
    expect(await one("select count(*)::int from model_watch.models")).toBe(0);
  });
});

describe("sending", () => {
  it("owes a message that failed and sends it once Telegram is back", async () => {
    await start();
    release("newlab/one");
    refuse = () => ({ code: 429 });
    expect(await check()).toMatchObject({
      sent: 0,
      error: "Telegram: refused",
    });
    refuse = null;
    await pg.exec("update model_watch.models set next_try_at = now()");
    expect(await check()).toMatchObject({ added: 0, sent: 1 });
    expect(await check()).toMatchObject({ sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it("does not let one refused message hold up the others", async () => {
    await start();
    release("newlab/bad", "newlab/good");
    refuse = (text) => (text.includes("bad") ? { code: 400 } : null);
    expect(await check()).toMatchObject({
      sent: 1,
      error: "Telegram: refused",
    });
    expect(sent[0].text).toContain("New model: good");
  });

  it("shows a new model with its picture and buttons that leave it be", async () => {
    await start();
    release("newlab/one");
    await check();
    expect(sent[0].picture).toMatch(/^model:[a-z0-9]+:new$/);
    expect(sent[0].silent).toBe(false);
    expect(sent[0].keys[0]).toEqual({
      text: "Open listing",
      url: "https://openrouter.ai/newlab/one",
    });
    for (const { callback_data } of sent[0].keys.slice(1))
      expect(callback_data).toMatch(/^\+/);
  });

  it("sends the words alone when there is no picture", async () => {
    await start();
    release("newlab/one");
    siteDown = true;
    expect(await check()).toMatchObject({ sent: 1 });
    expect(sent[0]).toMatchObject({ picture: null });
    expect(sent[0].text).toContain("New model: one");
    // Or when Telegram will not have it.
    siteDown = false;
    release("newlab/two");
    refuse = (_, method) => (method === "sendPhoto" ? { code: 400 } : null);
    expect(await check()).toMatchObject({ sent: 1 });
    expect(sent[1]).toMatchObject({ picture: null });
  });

  it("puts a big day into shared messages, and names every model", async () => {
    await start();
    const ids = Array.from({ length: 23 }, (_, index) => `newlab/m${index}x`);
    release(...ids);
    expect(await check()).toMatchObject({ sent: 23 });
    expect(sent.map(({ text }) => text.split("\n")[0])).toEqual([
      "<b>8 new models</b>",
      "<b>8 new models</b>",
      "<b>7 new models</b>",
    ]);
    const all = sent.map(({ text }) => text).join();
    for (const id of ids) expect(all).toContain(id.slice(7));
  });

  it("keeps what is new until there is a bot and a chat", async () => {
    await check({ telegram: null });
    release("newlab/one");
    expect(await check({ telegram: null })).toMatchObject({
      added: 1,
      sent: 0,
    });
    await check();
    expect(sent).toEqual([]);
    const code = await one("select link_code from model_watch.settings");
    expect(await type("/start", 1)).toEqual([]);
    expect(await type(`/start ${code}x`, 1)).toEqual([]);
    const group = { chat: { type: "group", id: 2 }, text: `/start ${code}` };
    expect(await bring({ message: group })).toEqual([]);
    expect((await type(`/start ${code}`, 3))[0]).toMatchObject({ chat: 3 });
    expect(sent[0].text).toContain("Connected");
    // The first chat stays the only one.
    expect(await type(`/start ${code}`, 4)).toEqual([]);
    expect(await check()).toMatchObject({ sent: 1 });
    expect(sent[0]).toMatchObject({ chat: 3 });
    expect(sent[0].text).toContain("New model: one");
  });

  it("says once that the lists have been silent for hours", async () => {
    await start();
    lists.openRouter = 500;
    await check();
    expect(sent).toEqual([]);
    await pg.exec(
      "update model_watch.settings set last_ok_at = now() - interval '7 hours'",
    );
    await check();
    await check();
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("for 7 hours");
  });
});

describe("setting up with Telegram", () => {
  const methods = () => calls.map(({ method }) => method);

  it("does it once for each bot, and drops nothing that may be the link", async () => {
    await check();
    expect(methods()).toEqual([
      "getMe",
      "setWebhook",
      "setMyCommands",
      "setMyDescription",
      "setMyShortDescription",
      "getUserProfilePhotos",
      "setMyProfilePhoto",
    ]);
    expect(calls[1].body).toMatchObject({
      url: "https://bot.example/model-watch",
      secret_token: expect.stringMatching(/^[0-9a-f]{64}$/),
      drop_pending_updates: false,
    });
    expect(calls[2].body.commands).toContainEqual({
      command: "benchmarks",
      description: "The latest test results",
    });
    expect(await one("select bot_username from model_watch.settings")).toBe(
      "unibench_bot",
    );
    await check();
    expect(calls).toHaveLength(7);
    // Another bot is set up anew; its token is not what is remembered.
    await pg.exec("update model_watch.settings set chat_id = 7");
    await check({ tokenMark: "two" });
    expect(calls[8].body).toMatchObject({ drop_pending_updates: true });
    expect(await one("select hook from model_watch.settings")).toMatch(
      /^[0-9a-f]{16}$/,
    );
  });

  it("sends what is new even if that fails, and tries again", async () => {
    await start();
    release("newlab/one");
    refuse = (_, method) => (method === "setWebhook" ? { code: 400 } : null);
    expect(await check({ tokenMark: "two" })).toMatchObject({
      sent: 1,
      error: "Telegram: refused",
    });
    refuse = null;
    expect(await check({ tokenMark: "two" })).not.toHaveProperty("error");
  });
});

describe("answering", () => {
  beforeEach(start);

  it("opens a screen for each command, in a new message with its picture", async () => {
    release("openai/gpt-7", "newlab/one");
    const opens: Record<string, RegExp> = {
      "/start": /^start$/,
      "/help": /^start$/,
      "/nonsense": /^start$/,
      "/models": /^models:all:0$/,
      "/models@unibench_bot": /^models:all:0$/,
      "/models text": /^models:text:0$/,
      "/models gpt-7": /^model:/,
      "/company": /^companies:0$/,
      "/company openai": /^company:.+:0$/,
      "/Charts": /^chart:weeks$/,
      "/charts prices": /^chart:prices$/,
      "/sites": /^sites$/,
      "/alerts": /^alerts:on$/,
      OpenAI: /^company:.+:0$/,
      "gpt 7": /^model:/,
      gpt: /^model:/,
      old: /^find:old:0$/,
    };
    for (const [text, address] of Object.entries(opens)) {
      expect(await type(text), text).toHaveLength(1);
      expect(sent[0].picture, text).toMatch(address);
      expect(sent[0]).not.toHaveProperty("edit");
    }
    expect(calls[0]).toMatchObject({ method: "sendChatAction" });
  });

  it("turns the page in place, and leaves a new model's message as it is", async () => {
    await press("models:all:1");
    expect(calls).toEqual([
      { method: "answerCallbackQuery", body: { callback_query_id: "q" } },
    ]);
    expect(sent).toMatchObject([{ edit: 40, picture: "models:all:1" }]);
    await press("+models:all:0");
    expect(sent).toMatchObject([{ picture: "models:all:0" }]);
    expect(sent[0]).not.toHaveProperty("edit");
    // The same button twice is no error and no second message.
    refuse = (_, method) => {
      if (method !== "editMessageMedia") return null;
      return { code: 400, message: "Telegram: message is not modified" };
    };
    expect(await press("models:all:0")).toEqual([]);
  });

  it("sends new models silently, or not at all, as the owner chose", async () => {
    expect((await press("set:silent"))[0]).toMatchObject({
      edit: 40,
      picture: "alerts:silent",
    });
    release("newlab/one");
    await check();
    expect(sent[1]).toMatchObject({ silent: true });

    expect((await type("/alerts off"))[0].text).toContain("No messages");
    release("newlab/one", "newlab/two");
    expect(await check()).toMatchObject({ added: 1, sent: 0 });
    // Back on: what came meanwhile is not sent afterwards, what comes is.
    await press("set:on");
    release("newlab/one", "newlab/two", "newlab/three");
    sent = [];
    expect(await check()).toMatchObject({ added: 1, sent: 1 });
    expect(sent[0].text).toContain("New model: three");
  });

  it("does not lose a waiting model when the sound is changed", async () => {
    release("newlab/one");
    refuse = () => ({ code: 500 });
    await check();
    refuse = null;
    await press("set:silent");
    await pg.exec("update model_watch.models set next_try_at = now()");
    expect(await check()).toMatchObject({ sent: 1 });
  });

  it("says so when something is gone or does not answer", async () => {
    expect((await press("model:gone"))[0].text).toContain("not on the lists");
    expect((await type("zzz"))[0]).toMatchObject({ picture: null });
    expect(sent[0].text).toContain("No model called “zzz”");
    expect((await type("/benchmarks"))[0].text).toContain("not answering");
    expect(sent[0].keys[0]).toEqual({
      text: "Try again",
      callback_data: "tests:0",
    });
    lists.openRouter = 500;
    lists.modelsDev = 500;
    await expect(type("/models")).rejects.toThrow();
    expect(sent[0].text).toContain("The lists are not answering");
  });

  it("answers nobody but its owner", async () => {
    expect(await type("/models", 8)).toEqual([]);
    expect(await press("set:off", 8)).toEqual([]);
    expect(await bring({ edited_message: { text: "/models" } })).toEqual([]);
    expect(await one("select alerts from model_watch.settings")).toBe("on");
    expect(await db("hook", { p_secret: "0".repeat(64) })).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("who may run it", () => {
  it("gives every update a where clause: Supabase's API refuses one without", async () => {
    const { rows } = await pg.query<{ name: string; body: string }>(
      `select proname as name, regexp_replace(prosrc, '--[^\\n]*', '', 'g') as body
         from pg_proc where proname like 'model\\_watch\\_%'`,
    );
    expect(rows).toHaveLength(7);
    const bare = rows.flatMap(({ name, body }) =>
      body
        .split(";")
        .filter(
          (statement) =>
            /\b(update\s+model_watch|delete\s+from)\b/i.test(statement) &&
            !/\bwhere\b/i.test(statement),
        )
        .map(() => name),
    );
    expect(bare).toEqual([]);
  });

  it("turns away a wrong key, a second check at once and a paused watcher", async () => {
    const key = await one("select run_key from model_watch.settings");
    expect(await check({ runKey: "0".repeat(64) })).toEqual({ ran: false });
    expect(await db("begin", { p_run_key: key })).not.toBeNull();
    expect(await db("begin", { p_run_key: key })).toBeNull();
    await pg.exec("update model_watch.settings set paused = true");
    expect(await check()).toEqual({ ran: false });
  });

  it("gives a browser's role nothing", async () => {
    for (const role of ["anon", "authenticated"]) {
      await pg.exec(`set role ${role}`);
      await expect(db("claim", { p_limit: 1 })).rejects.toThrow("denied");
      await expect(db("hook", { p_secret: "x" })).rejects.toThrow("denied");
      await expect(db("alerts", { p_mode: "off" })).rejects.toThrow("denied");
      await expect(
        pg.query("select * from model_watch.settings"),
      ).rejects.toThrow("denied");
      await pg.exec("reset role");
    }
    await pg.exec("set role service_role");
    expect(await db("claim", { p_limit: 1 })).toEqual([]);
    await pg.exec("reset role");
  });

  it("never puts the bot token in an error", async () => {
    const token = "123:not-a-real-token";
    const failing = [
      async () => Promise.reject(new Error(`cannot reach /bot${token}/x`)),
      async () =>
        Response.json({ ok: false, error_code: 401, description: token }),
    ];
    for (const get of failing) {
      const error = await telegramBot(
        token,
        get as typeof fetch,
      )("getMe").then(
        () => null,
        (problem: Error) => problem,
      );
      expect(error).toBeInstanceOf(Error);
      expect(`${error}${error!.stack}`).not.toContain(token);
    }
  });
});
