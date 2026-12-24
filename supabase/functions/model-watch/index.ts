// The Telegram bot's front door (supabase/README.md). Two may come in: the
// database, every minute, with a key only it knows, and Telegram, with each
// message and pressed button and the secret it was given. Anything else is
// turned away. It is deployed without JWT checking because it checks both
// itself.
import { loadFeed } from "../_shared/model-feed.js";
import { answer } from "./answer.js";
import { telegramBot, website } from "./telegram.js";
import { watch } from "./watch.js";

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

// Kept while this instance lives, so an unchanged list is not parsed again.
const memory = {};
const spare = {};

const token = () => Deno.env.get("TELEGRAM_BOT_TOKEN")?.trim();
const chatId = () => Deno.env.get("TELEGRAM_CHAT_ID")?.trim() || null;

const pages = website();
const site = {
  ...pages,
  // The lists themselves, should the website not answer.
  feed: () => pages.feed().catch(() => loadFeed({ memory: spare })),
};

/** The project's own server key; Supabase puts it here, nobody types it in. */
function serverKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (
    (keys && JSON.parse(keys).default) ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    ""
  );
}

async function db(name: string, args: Record<string, unknown>) {
  const key = serverKey();
  const response = await fetch(
    `${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/model_watch_${name}`,
    {
      method: "POST",
      headers: {
        apikey: key,
        // The older service_role key is a JWT and is wanted here as well.
        ...(key.startsWith("eyJ") ? { authorization: `Bearer ${key}` } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(20000),
    },
  );
  const text = await response.text();
  if (!response.ok)
    throw new Error(
      `Database ${name}: ${response.status} ${text.slice(0, 200)}`,
    );
  return text ? JSON.parse(text) : null;
}

/** The minute check. */
async function check(runKey: string) {
  try {
    const bot = token();
    const result: { ran: boolean; error?: string } = await watch({
      db,
      telegram: bot ? telegramBot(bot) : null,
      site,
      load: loadFeed,
      memory,
      runKey,
      hook: `${Deno.env.get("SUPABASE_URL")}/functions/v1/model-watch`,
      tokenMark: bot ?? "",
      chatId: chatId(),
    });
    if (result.error) console.error("model-watch:", result.error);
    return Response.json(result, { status: result.ran ? 200 : 404 });
  } catch (error) {
    console.error("model-watch:", (error as Error).message);
    return Response.json({ error: "The check failed" }, { status: 500 });
  }
}

/**
 * A message or a pressed button. Telegram gets its 200 at once and brings the
 * same one again for anything else, so the answer is made after that.
 */
async function hear(secret: string, request: Request) {
  const run = await db("hook", { p_secret: secret }).catch(() => null);
  const bot = token();
  if (!run || !bot) return new Response("Not found", { status: 404 });
  const update = await request.json().catch(() => null);
  if (update)
    EdgeRuntime.waitUntil(
      answer({
        update,
        telegram: telegramBot(bot),
        db,
        site,
        run,
        chatId: chatId(),
      }).catch((error: Error) =>
        console.error("model-watch: answer:", error.message),
      ),
    );
  return new Response("ok");
}

Deno.serve((request: Request) => {
  const runKey = request.headers.get("x-watch-key") ?? "";
  const secret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (request.method === "POST" && /^[0-9a-f]{64}$/.test(runKey))
    return check(runKey);
  if (request.method === "POST" && /^[0-9a-f]{64}$/.test(secret))
    return hear(secret, request);
  return new Response("Not found", { status: 404 });
});
