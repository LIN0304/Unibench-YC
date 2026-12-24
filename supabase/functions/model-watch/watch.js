/*
 * One check of the model lists, and the Telegram messages it owes.
 *
 * Everything outside comes in as an argument (the database, Telegram, the
 * lists), so tests/model-watch.test.ts runs the same code. The order matters:
 * a new model is stored as owed before any message is sent, and is marked sent
 * only after Telegram took it. A crash in between can repeat a message; it
 * cannot lose one.
 */
import { money, priceWords, tokens } from "../_shared/model-feed.js";

export const SITE_URL =
  "https://unibench-yc.vercel.app/dashboard?view=launches";
/** Up to this many new models get a message each; more share one, by twenties. */
const SEPARATE = 5;
const TOGETHER = 20; // twenty of the longest names still fit Telegram's 4,096
const CLAIM = 60;
const SILENT_HOURS = 6;
const TIMEOUT_MS = 10000;

/** A Telegram bot as one function. No error it throws ever holds the token. */
export function telegramBot(token, get = fetch) {
  return async (method, body = {}) => {
    let answer;
    try {
      const response = await get(
        `https://api.telegram.org/bot${token}/${method}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      answer = await response.json();
    } catch {
      // The runtime's own message can quote the address, and with it the token.
      throw new Error("Telegram did not answer");
    }
    if (answer?.ok) return answer.result;
    const words = String(answer?.description ?? "refused").replaceAll(
      token,
      "",
    );
    throw Object.assign(new Error(`Telegram: ${words.slice(0, 200)}`), {
      code: answer?.error_code,
    });
  };
}

const escape = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const day = (since) => {
  if (!since) return "";
  const words = new Date(since).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return since.includes("T") ? `${words}, ${since.slice(11, 16)} UTC` : words;
};

const whose = (model) =>
  model.price?.by === "maker"
    ? ` (${model.company}'s own price)`
    : model.price && model.price.unit !== "free"
      ? " (on OpenRouter)"
      : "";

/** One new model, as Telegram HTML. */
export function modelMessage(model) {
  const lines = [
    `<b>New model: ${escape(model.name)}</b>`,
    escape(model.company),
    "",
    `Price: ${escape(priceWords(model.price) + whose(model))}`,
  ];
  if (model.price?.tier)
    lines.push(`Higher above ${tokens(model.price.tier)} prompt tokens`);
  if (model.context) lines.push(`Context: ${tokens(model.context)} tokens`);
  if (model.kind && model.kind !== "text")
    lines.push(`Type: ${escape(model.kind)}`);
  if (model.since) lines.push(`On an API since: ${day(model.since)}`);
  lines.push(
    "",
    `<a href="${escape(model.url)}">Listing</a> · <a href="${SITE_URL}">All models</a>`,
  );
  return lines.join("\n");
}

/** Many new models in one message, each with its name, company and price. */
export function digestMessage(models) {
  const line = ({ url, name, company, price }) => {
    const words =
      price?.unit === "tokens" && price.input && price.output
        ? `${money(price.input)} / ${money(price.output)}`
        : priceWords(price);
    return `• <a href="${escape(url)}">${escape(name)}</a>, ${escape(company)}: ${escape(words)}`;
  };
  return [
    `<b>${models.length} new models</b>`,
    "",
    ...models.map(line),
    "",
    `Input / output, US dollars per 1M tokens. <a href="${SITE_URL}">All models</a>`,
  ].join("\n");
}

const send = (telegram, chat, text) =>
  telegram("sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
  });

/**
 * Finds the owner's chat: the private chat that sent "/start <code>". Only
 * reads what is waiting and never confirms it, so a bot that something else
 * also reads loses nothing.
 */
async function linkChat({ telegram, db, run, feed }) {
  if (!run.bot_username) {
    const me = await telegram("getMe");
    await db("note", { p_note: { bot_username: String(me.username) } });
  }
  const updates = await telegram("getUpdates", { timeout: 0 });
  const chat = updates
    .map((update) => update.message)
    .find(
      (message) =>
        message?.chat?.type === "private" &&
        message.text === `/start ${run.link_code}`,
    )?.chat.id;
  if (!chat) return null;
  await db("note", { p_note: { chat_id: chat } });
  const newest = feed.models.filter((model) => model.kind === "text")[0];
  await send(
    telegram,
    chat,
    [
      "<b>Connected</b>",
      `UniBench now watches ${feed.models.length} models from ${new Set(feed.models.map((m) => m.company)).size} companies and sends one message here for each new one.`,
      "",
      `Newest language model right now: ${escape(newest.name)} from ${escape(newest.company)}, ${escape(priceWords(newest.price))}.`,
      `<a href="${SITE_URL}">All models</a>`,
    ].join("\n"),
  );
  return chat;
}

/** Sends what is owed, counting in `result` as it goes. */
async function sendOwed({ telegram, db, chat, result }) {
  const owed = await db("claim", { p_limit: CLAIM });
  const size = owed.length > SEPARATE ? TOGETHER : 1;
  let refused = null;
  for (let from = 0; from < owed.length; from += size) {
    const batch = owed.slice(from, from + size);
    const ids = batch.map((model) => model.id);
    try {
      await send(
        telegram,
        chat,
        size > 1 ? digestMessage(batch) : modelMessage(batch[0]),
      );
    } catch (error) {
      await db("settle", { p_ids: ids, p_error: error.message });
      // A message Telegram refuses must not hold up the ones behind it. Any
      // other failure is Telegram's own: what is left stays owed.
      if (error.code !== 400) throw error;
      refused ??= error;
      continue;
    }
    await db("settle", { p_ids: ids, p_error: null });
    result.sent += batch.length;
  }
  if (refused) throw refused;
}

async function fingerprint(models) {
  const text = models
    .flatMap((model) => model.keys)
    .sort()
    .join("\n");
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * One check. `telegram` is null until the owner has saved a bot token: the
 * list is watched all the same, and what is new meanwhile is owed.
 */
export async function watch({
  db,
  telegram,
  load,
  memory,
  runKey,
  chatId = null,
  now = Date.now,
}) {
  const run = await db("begin", { p_run_key: runKey });
  if (!run) return { ran: false };
  let chat = chatId ?? run.chat_id;
  const result = { ran: true, models: 0, added: 0, sent: 0, linked: false };
  let listsAnswered = false;
  try {
    // models.dev's list is 7 MB. Unchanged since the last stored check, it is
    // not sent again, and has nothing new in it.
    if (run.seeded && run.etag && chat)
      memory["models.dev"] ??= { rows: [], etag: run.etag, at: now() };
    const feed = await load({ memory });
    const silent = feed.sources.filter((source) => !source.ok);
    listsAnswered = !silent.length;
    result.models = feed.models.length;
    // The first list decides what counts as old, so it has to be complete.
    if (!run.seeded && !listsAnswered)
      throw new Error("The first check needs both model lists");
    const print = await fingerprint(feed.models);
    if (print !== run.fingerprint) {
      const added = await db("record", {
        p_models: feed.models,
        p_fingerprint: print,
        p_etag: memory["models.dev"]?.etag ?? null,
      });
      if (run.seeded) result.added = added;
    }
    await db("note", {
      p_note: listsAnswered
        ? { ok: true }
        : {
            error: silent
              .map((source) => `${source.name}: ${source.error}`)
              .join("; ")
              .slice(0, 300),
          },
    });
    if (telegram && !chat) {
      chat = await linkChat({ telegram, db, run, feed });
      result.linked = Boolean(chat);
    }
    if (telegram && chat) await sendOwed({ telegram, db, chat, result });
  } catch (error) {
    result.error = error.message.slice(0, 300);
    await db("note", { p_note: { error: result.error } });
  }
  if (!listsAnswered && telegram && chat)
    await warnOfSilence({ telegram, db, chat, run, now });
  return result;
}

/** Says once that the lists have been silent for hours: no news is not "no new models". */
async function warnOfSilence({ telegram, db, chat, run, now }) {
  if (run.warned_at || !run.last_ok_at) return;
  const hours = (now() - Date.parse(run.last_ok_at)) / 3600000;
  if (hours < SILENT_HOURS) return;
  try {
    await send(
      telegram,
      chat,
      `The model lists have not fully answered for ${Math.floor(hours)} hours, so a new model could be missing. The watcher keeps trying every minute.`,
    );
    await db("note", { p_note: { warned: true } });
  } catch {
    // Telegram itself is what fails; the next check tries again.
  }
}
