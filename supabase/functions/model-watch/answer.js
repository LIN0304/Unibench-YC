/*
 * What the bot says back. Telegram brings each message and each pressed
 * button here (index.ts); only the owner's own chat gets an answer.
 */
import {
  COMMANDS,
  keyOf,
  needsTests,
  screen as screenAt,
  search,
} from "../_shared/bot-screens.js";
import { show } from "./telegram.js";

const HOME = [["All commands", "start"]];
const squash = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
/** What a search may hold, short enough for a button (64 bytes). */
const searchable = (text) =>
  text
    .replace(/[^a-zA-Z0-9 .+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

/** Names a company no longer goes by, as people still type them. */
const FORMER = { xai: "spacexsi", spacexai: "spacexsi" };
/** A typed name: a company, the one model it fits, or a search. */
function lookUp(text, { models }) {
  const words = searchable(text);
  const typed = squash(words);
  const key = FORMER[typed] ?? typed;
  const maker = key && models.find((m) => squash(m.company) === key);
  if (maker) return `company:${keyOf(maker.company)}:0`;
  const found = search(models, words);
  const one =
    found.length === 1
      ? found[0]
      : key && models.find((m) => squash(m.name) === key);
  return one ? `model:${keyOf(one.id)}` : `find:${words}:0`;
}

/** Other words people type for the same commands. */
const ALSO = {
  start: "help",
  model: "models",
  new: "models",
  latest: "models",
  companies: "company",
  benchmark: "benchmarks",
  tests: "benchmarks",
  chart: "charts",
  site: "sites",
  sources: "sites",
  alert: "alerts",
};
const MODES = ["on", "silent", "off"];
const CHARTS = {
  releases: "weeks",
  weeks: "weeks",
  prices: "prices",
  price: "prices",
  progress: "progress",
  types: "kinds",
};

/** The address a message asks for; `ask()` gets the lists it needs for that. */
async function addressOf(text, ask) {
  const [, said, rest] = /^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/.exec(text) ?? [];
  if (!said) return lookUp(text, (await ask("find")).feed);
  const name = ALSO[said.toLowerCase()] ?? said.toLowerCase();
  const command = COMMANDS.find(([known]) => known === name);
  if (!command) return "start";
  const more = rest.trim();
  if (more && (name === "models" || name === "company")) {
    const kind = `models:${more.toLowerCase()}:0`;
    const data = await ask(kind);
    return name === "models" && screenAt(kind, data)
      ? kind
      : lookUp(more, data.feed);
  }
  if (name === "alerts" && MODES.includes(more.toLowerCase()))
    return `set:${more.toLowerCase()}`;
  if (more && name === "charts" && Object.hasOwn(CHARTS, more.toLowerCase()))
    return `chart:${CHARTS[more.toLowerCase()]}`;
  if (more && name === "benchmarks") {
    const { tests } = await ask("tests:0");
    const test = tests?.tests.find((t) =>
      squash(t.name).includes(squash(more) || "-"),
    );
    if (test) return `test:${test.id}`;
  }
  return command[2];
}

export async function answer({ update, telegram, db, site, run, chatId }) {
  const press = update.callback_query;
  const message = press?.message ?? update.message;
  const chat = message?.chat;
  if (chat?.type !== "private") return;
  const owner = chatId ?? run.chat_id;
  const linking = !owner && update.message?.text === `/start ${run.link_code}`;
  if (linking) await db("note", { p_note: { chat_id: chat.id } });
  else if (String(chat.id) !== String(owner ?? "")) return;

  // Asked for once, and only the lists the screen needs.
  let feed;
  let tests;
  const ask = async (address) => {
    [feed, tests] = await Promise.all([
      feed ?? site.feed(),
      tests ?? (needsTests(address) ? site.tests().catch(() => null) : null),
    ]);
    return { feed, tests, alerts: run.alerts };
  };
  const say = (text, keys) =>
    show({ telegram, site, chat: chat.id, screen: { text, keys } });

  // A sign of life first; whether it arrives does not matter.
  const sign = press
    ? telegram("answerCallbackQuery", { callback_query_id: press.id })
    : telegram("sendChatAction", { chat_id: chat.id, action: "upload_photo" });
  sign.catch(() => {});

  let address = "start";
  try {
    if (linking) address = "start:linked";
    else if (press) address = String(press.data ?? "").replace(/^\+/, "");
    else if (update.message.text)
      address = await addressOf(update.message.text.trim(), ask);
    const [verb, mode] = address.split(":");
    if (verb === "set" && MODES.includes(mode)) {
      await db("alerts", { p_mode: mode });
      address = `alerts:${mode}`;
    }
    const data = await ask(address);
    const screen = screenAt(address, data);
    if (screen)
      await show({
        telegram,
        site,
        chat: chat.id,
        screen,
        edit: press && !press.data.startsWith("+") ? message.message_id : null,
      });
    else if (needsTests(address) && !data.tests)
      await say(
        "<b>The benchmark results are not answering</b>\nTry again in a minute.",
        [[["Try again", address]], HOME],
      );
    else
      await say("<b>That is not on the lists any more</b>", [
        [["Newest models", "models:all:0"], ...HOME],
      ]);
  } catch (error) {
    // Telegram itself failing cannot be told through Telegram.
    if (error.message.startsWith("Telegram")) throw error;
    await say("<b>The lists are not answering</b>\nTry again in a minute.", [
      [["Try again", address], ...HOME],
    ]);
    throw error;
  }
}
