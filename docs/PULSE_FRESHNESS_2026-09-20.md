# Pulse source and pricing review — September 20, 2026

This review is dated in Asia/Taipei. Its captured HTTP responses were retrieved on September 19 UTC. Discovery, retained benchmark evidence, and operational prices remain separate datasets.

## New release discovery

Six releases were added after reviewing two current official sources. The prior 20 registry records retain their original September 12 verification timestamps. The registry's overall timestamp means the latest discovery update; each entry still carries its own verification date.

| Release | Source publication date | Scope |
| --- | --- | --- |
| Gemini 3.8 Live | September 15 | Voice and visual dialogue |
| Gemini 3.8 Live Extended Thinking | September 15 | Voice agents with extended reasoning |
| Qwen3.8-Omni-Flash | September 18 | Native multimodal agent workflows |
| Qwen3.8-LiveTranslate-Flash-Realtime | September 17 | Real-time audio and visual translation |
| Qwen-MT-Uni | September 16 | Multimodal translation |
| HappyOyster 1.0 Adventure | September 18 | Interactive world generation |

Google's [official announcement](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-8-live-gemini-3-8-live-extended-thinking/) is dated September 15 and updated September 17. The update date is retained in the notes rather than being treated as another launch. Qwen's [official model changelog](https://platform.qianwenai.com/docs/changelog/models) establishes its four platform-release dates.

The new records have empty `scoreModelIds`. No scores, older model identities, token rates, or cost assumptions have been transferred into them. Source-reported Google benchmark claims need a separate protocol and cell import. The registry is a reviewed discovery list, not an exhaustive worldwide model inventory.

The two complete bounded responses and their URL, retrieval time, byte count and SHA-256 are retained in `data/frontier/raw/2026-09-20/`. Regenerating the fixed-source registry adds two official release URLs, taking it from 509 to 511 entries without changing the 527 original benchmark records or 2,022 retained score observations.

## Current billing review

A complete 509-source acquisition before the discovery expansion ran from 22:56:32 to 22:58:19 UTC. Three OpenAI requests initially returned HTTP 403; focused retries recovered all three. These were acquisition failures, not invented missing scores. The recorded `postAdapterRefresh` result has 509 checked sources, zero acquisition errors and all 32 previously priced model identities fresh. The operational report preserves the initial result and retry history. The two new release URLs require a subsequent check after the registry reload.

The DeepSeek adapter detected a real billing-condition change on the [fixed official pricing page](https://api-docs.deepseek.com/quick_start/pricing/): Chinese public holidays are now explicitly excluded from weekday peak windows. The two exact model identities and numeric rates remained unchanged in the captured table. The revised adapter accepts the two fully reviewed historical/current schedules and rejects altered or appended exceptions. The September 12 fixture and immutable price baseline remain intact; the new complete response and metadata are retained under `data/pricing/raw/2026-09-20/`.

Verified token rates expire after 24 hours without a successful verification. The backend and offline UI retain the recorded rates and verification status while marking freshness as stale. Invalid or implausibly future verification timestamps are also stale. A successful current source parse restores freshness. Failure messages remain visible instead of being replaced by a generic age warning.

Meta and NVIDIA availability-only records still have no assigned token prices. Changes to their source bytes require manual review; an acquired page alone does not establish a rate.

## Research integration recheck

The completed follow-up acquisition includes both new release URLs and the review/research sources. At 23:41:16 UTC on September 19, the running service reported **529 fixed sources checked, zero acquisition errors**, across 504 distinct URLs. The final 20-source job completed at 23:38:58 UTC. See `afterResearchIntegration` in `artifacts/pulse/freshness-2026-09-20.json` for the complete source ledger and receipt. There are 457 benchmark, 20 release, 18 report, 16 pricing, 15 review and three research source entries; distinct entries may share a URL.

Successful acquisition verifies retrieval, not every claim or score on a page. The 190 imported research records retain their original research depth and unresolved status. Nineteen primary-source captures support the current review/identity work; arbitrary new leaderboard cells still require an explicit import and review.

## Earlier focused validation

- 20 destination and live-source browser tests passed, including exact numeric/nonnumeric/undated observation links, conflict resolution, invalid IDs, clear filters, native browser back, stale-to-fresh recovery, and the existing 320–1920px live UI cases.
- 30 backend source/service tests passed, including 24-hour boundary checks, invalid timestamps, preservation of older rates and acquisition errors, and successful recent-cache recovery.
- 25 pricing parser tests passed against retained official fixtures, including the newly captured holiday exception and rejection of unreviewed variants.
- Four release-registry tests passed, checking capture hashes, source dates, fixed source mappings, mixed verification dates, and absence of invented scores or prices.
- The historical September 12 freshness audit rebuild and read-only check passed. It now pins the original 20-entry registry bytes in `data/frontier/raw/2026-09-12/registry-reviewed.json`; later discovery changes cannot silently rewrite its provenance.

`artifacts/pulse/freshness-2026-09-20.json` records the operational acquisition, full source ledger, runtime pricing and original benchmark/model coverage. Its initial result predates the two new release URLs; use the final result, when present, for the final service state. Fetch updates supported prices and detects source changes. It does not automatically validate new leaderboard measurements, download model weights, or promise instantaneous publisher updates.
