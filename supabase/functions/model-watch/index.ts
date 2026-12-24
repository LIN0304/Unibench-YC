// The Telegram watcher's front door (supabase/README.md). The database calls it
// every minute with a key only it knows; anything else is turned away. It is
// deployed without JWT checking because it checks that key itself.
import { loadFeed } from "../_shared/model-feed.js";
import { telegramBot, watch } from "./watch.js";

// Kept while this instance lives, so an unchanged list is not parsed again.
const memory = {};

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

Deno.serve(async (request: Request) => {
  const runKey = request.headers.get("x-watch-key") ?? "";
  if (request.method !== "POST" || !/^[0-9a-f]{64}$/.test(runKey))
    return new Response("Not found", { status: 404 });
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN")?.trim();
  const chatId = Deno.env.get("TELEGRAM_CHAT_ID")?.trim();
  try {
    const result = await watch({
      db,
      telegram: token ? telegramBot(token) : null,
      load: loadFeed,
      memory,
      runKey,
      chatId: chatId || null,
    });
    if (result.error) console.error("model-watch:", result.error);
    return Response.json(result, { status: result.ran ? 200 : 404 });
  } catch (error) {
    console.error("model-watch:", (error as Error).message);
    return Response.json({ error: "The check failed" }, { status: 500 });
  }
});
