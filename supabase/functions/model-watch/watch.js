/*
 * One check of the model lists, and the Telegram messages it owes.
 *
 * Everything outside comes in as an argument (the database, Telegram, the
 * website, the lists), so tests/model-watch.test.ts runs the same code. The
 * order matters: a new model is stored as owed before any message is sent, and
 * is marked sent only after Telegram took it. A crash in between can repeat a
 * message; it cannot lose one.
 */
import { COMMANDS, DIGEST, keyOf, screen } from "../_shared/bot-screens.js";
import { show } from "./telegram.js";

/** Up to this many new models get a message each; more share one, by eights. */
const SEPARATE = 5;
const CLAIM = 60;
const SILENT_HOURS = 6;
/** Counts up when the menu or what Telegram should send here changes. */
const SETUP = 1;

async function sha256(text) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
const fingerprint = (models) =>
  sha256(
    models
      .flatMap((model) => model.keys)
      .sort()
      .join("\n"),
  );

/**
 * Tells Telegram where to bring messages and what is on the bot's menu. Done
 * once for each bot: `mark` says which one, without giving away its token.
 */
async function setUp({ telegram, site, db, run, chat, hook, mark }) {
  const me = await telegram("getMe");
  await telegram("setWebhook", {
    url: hook,
    secret_token: run.hook_secret,
    allowed_updates: ["message", "callback_query"],
    // Once a chat is linked, what was typed to a bot that could not answer
    // yet is out of date. Before that it may be the link itself.
    drop_pending_updates: Boolean(chat),
  });
  await telegram("setMyCommands", {
    commands: COMMANDS.map(([command, description]) => ({
      command,
      description,
    })),
  });
  await telegram("setMyDescription", {
    description:
      "Every new AI model on a public API, as it comes: who made it, what it costs, and how the newest score.",
  });
  await telegram("setMyShortDescription", {
    short_description: "New AI models, prices and test results, live.",
  });
  await db("note", {
    p_note: { hook: mark, bot_username: String(me.username) },
  });
  // The mark as its photo, unless the owner chose one. Not worth an error.
  try {
    const { total_count: photos } = await telegram("getUserProfilePhotos", {
      user_id: me.id,
      limit: 1,
    });
    if (!photos)
      await telegram(
        "setMyProfilePhoto",
        { photo: { type: "static", photo: "attach://card" } },
        await site.photo(),
      );
  } catch (error) {
    console.error("model-watch: photo:", error.message);
  }
}

/** Sends what is owed, counting in `result` as it goes. */
async function sendOwed({ telegram, site, db, run, chat, feed, result }) {
  const owed = await db("claim", { p_limit: CLAIM });
  const size = owed.length > SEPARATE ? DIGEST : 1;
  // As stored: a list may have dropped a model before its message went out.
  const ids = new Set(owed.map((model) => model.id));
  const models = [...owed, ...feed.models.filter(({ id }) => !ids.has(id))];
  let refused = null;
  for (let from = 0; from < owed.length; from += size) {
    const batch = owed.slice(from, from + size);
    const keys = batch.map((model) => keyOf(model.id));
    const p_ids = batch.map((model) => model.id);
    try {
      await show({
        telegram,
        site,
        chat,
        screen: screen(
          keys.length > 1 ? `new:${keys.join(".")}` : `model:${keys[0]}:new`,
          { feed: { ...feed, models } },
        ),
        apart: true,
        silent: run.alerts === "silent",
      });
    } catch (error) {
      await db("settle", { p_ids, p_error: error.message });
      // A message Telegram refuses must not hold up the ones behind it. Any
      // other failure is Telegram's own: what is left stays owed.
      if (error.code !== 400) throw error;
      refused ??= error;
      continue;
    }
    await db("settle", { p_ids, p_error: null });
    result.sent += batch.length;
  }
  if (refused) throw refused;
}

/**
 * One check. `telegram` is null until the owner has saved a bot token: the
 * list is watched all the same, and what is new meanwhile is owed. `hook` is
 * where Telegram should bring messages, `tokenMark` names the bot.
 */
export async function watch({
  db,
  telegram,
  site,
  load,
  memory,
  runKey,
  hook,
  tokenMark = "",
  chatId = /** @type {string | null} */ (null),
  now = Date.now,
}) {
  const run = await db("begin", { p_run_key: runKey });
  if (!run) return { ran: false };
  const chat = chatId ?? run.chat_id;
  const result = { ran: true, models: 0, added: 0, sent: 0 };
  let listsAnswered = false;
  try {
    // models.dev's list is 7 MB. Unchanged since the last stored check, it is
    // not sent again, and has nothing new in it.
    if (run.seeded && run.etag)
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
    // New models first: a menu that will not set up must not hold them back.
    if (telegram && chat && run.alerts !== "off")
      await sendOwed({ telegram, site, db, run, chat, feed, result });
    if (telegram) {
      const mark = (await sha256(`${SETUP} ${hook} ${tokenMark}`)).slice(0, 16);
      if (run.hook !== mark)
        await setUp({ telegram, site, db, run, chat, hook, mark });
    }
  } catch (error) {
    result.error = error.message.slice(0, 300);
    await db("note", { p_note: { error: result.error } });
  }
  if (!listsAnswered && telegram && chat && run.alerts !== "off")
    await warnOfSilence({ telegram, site, db, chat, run, now });
  return result;
}

/** Says once that the lists have been silent for hours: no news is not "no new models". */
async function warnOfSilence({ telegram, site, db, chat, run, now }) {
  if (run.warned_at || !run.last_ok_at) return;
  const hours = (now() - Date.parse(run.last_ok_at)) / 3600000;
  if (hours < SILENT_HOURS) return;
  try {
    await show({
      telegram,
      site,
      chat,
      screen: {
        text: `<b>The lists are quiet</b>\nThey have not fully answered for ${Math.floor(hours)} hours, so a new model could be missing. The bot keeps trying every minute.`,
        keys: [[["Which sites", "sites"]]],
      },
      apart: true,
      silent: run.alerts === "silent",
    });
    await db("note", { p_note: { warned: true } });
  } catch {
    // Telegram itself is what fails; the next check tries again.
  }
}
