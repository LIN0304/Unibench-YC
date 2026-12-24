# The live model list and its Telegram watcher

What is new on a public API, from every company: on the website within a minute or two, and as one Telegram message per model.

```
OpenRouter  ──┐                                     ┌─ /api/new-models (Vercel) ── Model releases, Overview, Frontier Pulse
              ├─ functions/_shared/model-feed.js ───┤
models.dev  ──┘   one list, one price rule          └─ functions/model-watch (Supabase, every minute) ── Telegram
```

| File                                                 | What it does                                                                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `functions/_shared/model-feed.js`                    | Reads both lists, folds them into one row per model, words the prices. Used by the site, the page and the watcher, so all three agree. |
| `functions/model-watch/watch.js`                     | One check: read, store what is new, send what is owed.                                                                                 |
| `functions/model-watch/index.ts`                     | The function's address. Turns away anyone without the run key.                                                                         |
| `migrations/20261224000000_model_watch.sql`          | The watcher's memory and its five functions.                                                                                           |
| `migrations/20261224000100_model_watch_schedule.sql` | The once-a-minute schedule.                                                                                                            |
| `migrations/20261224000200_model_watch_where.sql`    | Two of the functions again: Supabase refuses an update without a `where`.                                                              |

Tests: `tests/model-feed.test.ts` and `tests/model-watch.test.ts` (the real SQL, in a Postgres inside the test), `tests/e2e/live-models.spec.ts`.

## What it can and cannot see

- A model appears when OpenRouter or models.dev lists it, not when its maker announces it. Of 64 models on both lists that came out from July to December 2026, 57 were on OpenRouter no later than the day after the maker's date (counted on 24 December 2026). A model that is on neither list is not seen.
- The price is the maker's own when models.dev has it. Otherwise it is OpenRouter's, marked **OR**. OpenRouter's can come from another host and be far from the maker's.
- "Price not listed" is said in words. It is never shown as zero or free. Speech and transcription prices are left out because the list does not name their unit.

## The scheduled check

|               |                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope         | Reads two public lists. Writes only to its own schema, `model_watch`. Sends only to one Telegram chat.                                                                                    |
| Inputs        | The two lists; the secret `TELEGRAM_BOT_TOKEN`; optionally `TELEGRAM_CHAT_ID`.                                                                                                            |
| Outputs       | One message per new model. More than five at once share a message, twenty to each.                                                                                                        |
| Frequency     | Every minute.                                                                                                                                                                             |
| First run     | Remembers everything that is already there and sends nothing. Needs both lists.                                                                                                           |
| Failure       | What could not be sent stays owed and is tried again, first after two minutes, later up to an hour apart, for seven days. If the lists stay silent for six hours, one message says so.    |
| Review        | `select last_run_at, last_ok_at, last_error, paused from model_watch.settings;` and `select id, state, sent_at, last_error from model_watch.models order by first_seen_at desc limit 20;` |
| Pause         | `update model_watch.settings set paused = true;` (`false` to go on; what came meanwhile is then sent)                                                                                     |
| Stop for good | `select cron.unschedule('model-watch');`                                                                                                                                                  |

A model whose own date is more than 30 days back is stored without a message: it is an old model that was listed late. A crash between sending and noting it can repeat a message. It cannot lose one.

## Setting it up

1. Create a Supabase project and run the three migrations in order.
2. Deploy `functions/model-watch` with its shared file, with JWT checking off. It checks its own run key.
3. Save the bot token as the function secret `TELEGRAM_BOT_TOKEN`, in Supabase's own form. It belongs nowhere else: not in the repository, not in a chat.
4. Switch it on: `update model_watch.settings set function_url = 'https://<project>.supabase.co/functions/v1/model-watch';`
5. Link the chat. After the next check, `select 'https://t.me/' || bot_username || '?start=' || link_code from model_watch.settings;` gives a link. Open it on the phone that should get the messages and press **Start**. The bot answers "Connected".

If the bot already has a webhook, or another program reads its messages, Telegram refuses step 5. Then save the chat's number as the secret `TELEGRAM_CHAT_ID` instead.

The website's side needs no setup: `api/new-models.js` deploys with the site and has no key.
