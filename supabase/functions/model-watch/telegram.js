/*
 * Telegram and the website, as the bot uses them. Both come in as `get`, so
 * tests/model-watch.test.ts runs the same code.
 */
import { SITE } from "../_shared/bot-screens.js";

const TIMEOUT_MS = 10000;
const SITE_TIMEOUT_MS = 20000;

/**
 * A Telegram bot as one function. `file` is a picture that `body` names as
 * "attach://card". No error it throws ever holds the token.
 */
export function telegramBot(token, get = fetch) {
  return async (method, body = {}, file) => {
    let answer;
    try {
      const form = file && new FormData();
      for (const [key, value] of form ? Object.entries(body) : [])
        form.append(
          key,
          typeof value === "object" ? JSON.stringify(value) : String(value),
        );
      form?.append("card", file, "card.png");
      const response = await get(
        `https://api.telegram.org/bot${token}/${method}`,
        {
          method: "POST",
          ...(form
            ? { body: form }
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              }),
          signal: AbortSignal.timeout(form ? 2 * TIMEOUT_MS : TIMEOUT_MS),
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

/** What the bot reads from the website: the lists, the results, the pictures. */
export function website(get = fetch) {
  const ask = async (path) => {
    const response = await get(`${SITE}/${path}`, {
      signal: AbortSignal.timeout(SITE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`The site answered ${response.status}`);
    return response;
  };
  return {
    feed: async () => (await ask("api/new-models")).json(),
    tests: async () => (await ask("api/benchmarks")).json(),
    card: async (address) =>
      (await ask(`api/card?screen=${encodeURIComponent(address)}`)).blob(),
    photo: async () => (await ask("bot-photo.jpg")).blob(),
  };
}

/** Rows of [label, address or link] as Telegram's buttons. */
const buttons = (keys, before) => ({
  inline_keyboard: keys.map((row) =>
    row.map(([text, to]) =>
      to.startsWith("https://")
        ? { text, url: to }
        : { text, callback_data: before + to },
    ),
  ),
});

/**
 * Sends a screen: its picture with the words under it, or the words alone
 * when there is no picture to be had. `edit` turns the message with that
 * number into it instead. `apart` makes its buttons answer below the message,
 * so a new model's message stays as it is.
 */
export async function show({
  telegram,
  site,
  chat,
  screen,
  edit,
  apart,
  silent,
}) {
  const picture = screen.art
    ? await site.card(screen.address).catch(() => null)
    : null;
  const words = { parse_mode: "HTML" };
  const base = {
    chat_id: chat,
    reply_markup: buttons(screen.keys, apart ? "+" : ""),
    ...(silent ? { disable_notification: true } : {}),
  };
  const text = () =>
    telegram("sendMessage", {
      ...base,
      ...words,
      text: [screen.text, ...(screen.list ?? [])].join("\n"),
      link_preview_options: { is_disabled: true },
    });
  // A picture cannot become plain words again: those go in a new message.
  if (!picture) return text();
  try {
    if (!edit)
      return await telegram(
        "sendPhoto",
        { ...base, ...words, photo: "attach://card", caption: screen.text },
        picture,
      );
    return await telegram(
      "editMessageMedia",
      {
        ...base,
        message_id: edit,
        media: {
          type: "photo",
          media: "attach://card",
          caption: screen.text,
          ...words,
        },
      },
      picture,
    );
  } catch (error) {
    if (error.code !== 400) throw error;
    if (/not modified/i.test(error.message)) return null;
    return text();
  }
}
