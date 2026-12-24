# The live model list and the Telegram bot

What is new on a public API, from every company: on the website within a minute or two, and in Telegram as one message per model. The bot also answers: models, companies, test results, charts, and the sites it reads.

```
OpenRouter  ──┐                                     ┌─ /api/new-models (Vercel) ── Model releases, Overview, Frontier Pulse
              ├─ functions/_shared/model-feed.js ───┤
models.dev  ──┘   one list, one price rule          └─ functions/model-watch (Supabase) ── Telegram
                                                          │ every minute: what is new
Epoch AI ── api/_lib/epoch.js ── /api/benchmarks ─────────┤ at once: messages and buttons
                                                          │
            functions/_shared/bot-screens.js ── /api/card ┘ the picture above the words
```

| File                                                 | What it does                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `functions/_shared/model-feed.js`                    | Reads both lists, folds them into one row per model, words the prices. Used by the site, the page and the bot, so all three agree.   |
| `functions/_shared/bot-screens.js`                   | Every screen of the bot: its words, its buttons and what its picture shows. The bot and the picture both read it, so they agree too. |
| `functions/model-watch/watch.js`                     | One check: read, store what is new, send what is owed, set the bot up with Telegram.                                                 |
| `functions/model-watch/answer.js`                    | What a command, a typed name or a button gets back.                                                                                  |
| `functions/model-watch/telegram.js`                  | Telegram and the website, as the bot uses them.                                                                                      |
| `functions/model-watch/index.ts`                     | The function's address. Turns away anyone without the run key or Telegram's secret.                                                  |
| `../api/card.js`, `../api/_lib/draw.js`              | `/api/card?screen=…`: a screen as a picture, in the site's style.                                                                    |
| `../api/benchmarks.js`, `../api/_lib/epoch.js`       | `/api/benchmarks`: the newest test results, from the file Epoch AI rebuilds every day.                                               |
| `migrations/20261224000000_model_watch.sql`          | The watcher's memory and its first five functions.                                                                                   |
| `migrations/20261224000100_model_watch_schedule.sql` | The once-a-minute schedule.                                                                                                          |
| `migrations/20261224000200_model_watch_where.sql`    | Two of the functions again: Supabase refuses an update without a `where`.                                                            |
| `migrations/20261224000300_model_watch_bot.sql`      | What the bot needs to answer: Telegram's secret, and alerts on, silent or off.                                                       |

Tests: `tests/model-feed.test.ts`, `tests/bot-screens.test.ts` (presses every button there is), `tests/model-watch.test.ts` (the real SQL, in a Postgres inside the test), `tests/e2e/live-models.spec.ts`.

## What it answers

| Command       | Shows                                                           | More                                                      |
| ------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `/models`     | The newest models with their prices, six at a time              | `/models image`, or press a name for its card             |
| `/company`    | The companies by number of models                               | `/company anthropic`                                      |
| `/benchmarks` | The newest test results: the best model on each test            | Press a test for its chart, with the newest result ringed |
| `/charts`     | New models by week                                              | Buttons: prices, progress over the years, types           |
| `/sites`      | The sites it reads, what each gives, and whether it answers now |                                                           |
| `/alerts`     | What came in the last 14 days                                   | Buttons, or `/alerts silent`: with a sound, without, off  |
| `/help`       | All of this                                                     | A typed name, such as `claude`, searches                  |

Every answer is a picture with words and buttons under it. A button changes its message in place. Buttons under a new model's message answer below it instead, so the news stays. When the picture cannot be had, the words come alone.

It answers one private chat, its owner's, and nobody else. `/api/card` and `/api/benchmarks` are public, like the data in them. A picture never shows words that somebody typed.

## What it can and cannot see

- A model appears when OpenRouter or models.dev lists it, not when its maker announces it. Of 64 models on both lists that came out from July to December 2026, 57 were on OpenRouter no later than the day after the maker's date (counted on 24 December 2026). A model that is on neither list is not seen.
- The price is the maker's own when models.dev has it. Otherwise it is OpenRouter's, marked **OR**. OpenRouter's can come from another host and be far from the maker's.
- "Not listed" is said in words. It is never shown as zero or free. Speech and transcription prices are left out because the list does not name their unit.

- Test results are Epoch AI's (CC BY 4.0, credited on every picture and message that uses them), not this website's 18 score reports. A test counts when Epoch names its score column or ran it itself, has no newer edition, and has a model of the last half year. A model counts once per test, at its best setting.

## The scheduled check

|               |                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope         | Reads two public lists. Writes only to its own schema, `model_watch`. Sends only to one Telegram chat.                                                                                    |
| Inputs        | The two lists; the secret `TELEGRAM_BOT_TOKEN`; optionally `TELEGRAM_CHAT_ID`.                                                                                                            |
| Outputs       | One message per new model. More than five at once share a message, eight to each.                                                                                                         |
| Frequency     | Every minute.                                                                                                                                                                             |
| First run     | Remembers everything that is already there and sends nothing. Needs both lists.                                                                                                           |
| Failure       | What could not be sent stays owed and is tried again, first after two minutes, later up to an hour apart, for seven days. If the lists stay silent for six hours, one message says so.    |
| Review        | `select last_run_at, last_ok_at, last_error, paused from model_watch.settings;` and `select id, state, sent_at, last_error from model_watch.models order by first_seen_at desc limit 20;` |
| Pause         | `update model_watch.settings set paused = true;` (`false` to go on; what came meanwhile is then sent). `/alerts off` stops the messages only, and what came meanwhile is not sent         |
| Stop for good | `select cron.unschedule('model-watch');`                                                                                                                                                  |

A model whose own date is more than 30 days back is stored without a message: it is an old model that was listed late. A crash between sending and noting it can repeat a message. It cannot lose one.

## Setting it up

1. Create a Supabase project and run the migrations in order.
2. Deploy `functions/model-watch` with its two shared files, with JWT checking off. It checks its run key and Telegram's secret itself.
3. Save the bot token as the function secret `TELEGRAM_BOT_TOKEN`, in Supabase's own form. It belongs nowhere else: not in the repository, not in a chat.
4. Switch it on: `update model_watch.settings set function_url = 'https://<project>.supabase.co/functions/v1/model-watch';`
5. The next check tells Telegram where to bring messages, and gives the bot its menu, its description and, if it has none, its photo.
6. Link the chat. `select 'https://t.me/' || bot_username || '?start=' || link_code from model_watch.settings;` gives a link. Open it on the phone that should get the messages and press **Start**. The bot answers "Connected".

The bot must be this project's own: step 5 takes its messages away from any other program. To do step 5 again, `update model_watch.settings set hook = null;`. A new token does that by itself.

The website's side needs no setup: `api/` deploys with the site and has no key.
