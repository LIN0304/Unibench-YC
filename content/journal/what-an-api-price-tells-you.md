---
title: What an API price tells you — and what it doesn’t
dek: One model can have {{fig:price.gpt-6-astra.tiers}} published rate tiers. How to read UniBench’s pricing ledger: tiers, currencies, conditions, and the difference between “no listed rate” and “not published”.
date: 2026-09-26
updated: 2026-10-22
category: data
rank: 5
points:
  - GPT-6 Astra’s input rate runs from {{fig:price.gpt-6-astra.batch-short.input}} to {{fig:price.gpt-6-astra.fast-long.input}} per million tokens, depending on tier and context length.
  - Rates keep their original currency; Qwen’s stay in yuan, with no conversion.
  - Of {{fig:prices}} ledger entries, {{fig:prices-verified}} have a verified rate, and every other entry records why it has none.
related:
  - live | Open Fetch & pricing
  - frontier | Compare recent releases
---

“How much does it cost?” sounds like a question with one answer. For a frontier model API it rarely is. The same model can be billed differently for short and long context, for batch and real-time requests, for cached and fresh input, and sometimes by the time of day.

UniBench’s pricing ledger holds {{fig:prices}} model entries. Each links to the official pricing page it came from and records when that page was checked. Here is how to read one.

## A price is a table, not a number

GPT-6 Astra’s entry carries {{fig:price.gpt-6-astra.tiers}} tiers: standard, batch, flex and fast, each split at 272K input tokens into short and long context. Its input rate runs from {{fig:price.gpt-6-astra.batch-short.input}} per million tokens for batch requests with short context to {{fig:price.gpt-6-astra.fast-long.input}} in fast mode with long context.

DeepSeek V4.1 Flash is priced by the clock: {{fig:price.deepseek-v4-1-flash.peak.input}} per million input tokens during weekday peak windows and {{fig:price.deepseek-v4-1-flash.off-peak.input}} off-peak. Claude Opus 5 adds a Batch API tier and separate rates for writing to the prompt cache.

So the ledger stores every published tier with its own conditions. The headline figure in a table is only a summary of one tier.

## Currency stays as published

Qwen’s rates are published in Chinese yuan, and the ledger keeps them that way: Qwen3.8-Max-0902’s standard input rate is {{fig:price.qwen3-8-max-0902.standard.input}} per million tokens. UniBench performs no currency conversion; the ledger uses {{fig:currencies}} currencies in all.

## Three kinds of “no price”

An empty price field can mean different things, and the ledger keeps them apart.

- **Verified** — {{fig:prices-verified}} entries. An exact rate matched to the provider’s official page, with the date it was checked.
- **No listed rate** — {{fig:prices-unavailable}} entries. No public rate could be matched to this exact identity. Many of these are benchmark configurations rather than products: DeepSeek V4.1 Flash running in the Codex harness is not a separate API product, so its entry points to the underlying model’s price instead. Base checkpoints and internal evaluation configurations are in the same position.
- **Not published** — {{fig:prices-unpublished}} entries. The provider’s official availability page lists no per-token API rate, as for Muse Spark 1.3. Third-party hosting prices are not substituted.

None of these means the model is free.

## What a price is not

- **Not a subscription.** A chat subscription is not an API token price.
- **Not a leaderboard value.** An arena or leaderboard figure is not a provider’s billing rate.
- **Not the whole bill.** Tool calls, cache writes and regional processing can add charges. Where the official source says so, the entry’s conditions say so too.

## Keeping it current

[Fetch & pricing](/dashboard?view=live) can re-check the official pages on demand, or on a schedule while the local service runs. If a page can’t be fetched or its layout has changed, the previous rate is kept and marked stale along with the error. It is never silently replaced.
