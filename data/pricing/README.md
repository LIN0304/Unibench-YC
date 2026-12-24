# Official API token-price ledger

The September 12, 2026 review covers every **75 exact model/configuration IDs** in
the local score catalog. **32 IDs have published token rates**, **39 remain
unavailable or unreconciled**, and **4 current releases have no published
first-party token rate in the reviewed source**. Missing prices are `null`, never
zero. A price record is not evidence that every account can access that model.

`models.json` is the immutable reviewed baseline. `sources.json` contains 16
fixed official URLs across 15 model providers. Its `modelIds` cover every linked
catalog identity; `pricedModelIds` identify only the exact API SKUs a normalized
adapter may update. Runtime fetches and monitors write an independent operational
cache; they do not overwrite the baseline or benchmark score snapshots.

Six fixed supplemental documents are required when their associated pricing
sources refresh: four exact OpenAI model pages, the Claude context-window guide,
and the Qwen billing guide. The service fetches these through its bounded public
source fetcher; a missing, stale or changed billing condition marks the associated
pricing stale. Successful model rows expose each dependency's current URL,
SHA-256 and retrieval time in `conditionsSources`.
The guarded billing paragraphs retain a reviewed semantic hash after HTML and
whitespace normalization. An added exception therefore requires review even
when the old sentence still appears. Numeric rate changes remain parseable when
the billing rules are unchanged; OpenAI additionally requires the model page
and pricing table to agree. Dependency evidence must have been fetched within
three minutes of the price check.

## Reproduce the validation

From the repository root:

```sh
cargo test -p unibench --test pricing_parser
cargo run --release -p unibench -- import-deepseek --check
cargo run --release -p unibench -- audit-freshness --check
```

The price tests reproduce all rates and billing tiers from the retained official
HTML. They validate SHA-256 provenance, all catalog identities, real price
changes, billing-denominator changes, API-alias changes, stale-error recovery,
missingness, input bounds and isolation of training costs from inference costs.

## Live updates

`crates/unibench/src/backend/pricing.rs` has 14 source-specific adapters covering all 32 priced IDs:
OpenAI, Anthropic, Google, DeepSeek, two Qwen pages, Moonshot, Z.ai, xAI, Tinker,
MiniMax, Xiaomi, Tencent and Mistral. They validate exact names, source-specific
tables or structured fields, currency, token denominator and relevant billing
conditions before updating rates. Unsupported identities, missing rows, changed
checkpoints and unrecognized layouts fail with a visible error. The prior rate
is retained and marked stale by the backend service.

NVIDIA and Meta availability pages have no normalized token-price adapter. A
byte-identical SHA-256 match can confirm the reviewed absence; changed content
requires review. Deliberately unpriced historical or harness rows can show
`freshness.status = "source-checked"`: the provider page was retrieved, but no
price has been assigned and the original `verifiedAt` is preserved.

## Billing boundaries

- USD and CNY are separate. No foreign-exchange rate is assumed. Xiaomi publishes
  distinct regional USD/CNY tables; Qwen's published CNY rates remain CNY.
- GPT-6 Astra and GPT-5.6 use separate short/long-context and
  Standard/Batch/Flex/Fast tables. The 272K breakpoint comes from the separately
  fetched exact model-documentation source in `conditionsSources`. Every pricing
  refresh validates that breakpoint, the long-context and cache-write rules,
  and agreement between the model-page and pricing-page Standard rates. A
  changed threshold or disagreement requires review before rates become fresh.
- DeepSeek V4.1 Flash and V4 Pro 0813 use separate peak/off-peak rates and exact
  UTC weekday windows. Historical V4 Flash scores are not renamed when legacy
  API aliases route to V4.1 Flash.
- Gemini 3.8 Flash's published 2026 and 2027 prices remain separate effective-date
  tiers. The live adapter selects the 2027 Standard rate only from January 1,
  2027. Cache storage and grounding are separate billing items.
- Qwen implicit caching, explicit caching and batch are separate. MiniMax keeps
  input-context tiers, permanent discounts and Priority rates separate.
  Qwen's batch/cache exclusion is rechecked in its billing guide; new or changed
  promotion end dates on its model page require review. Claude's 1M context at
  standard rates is rechecked in the current context-window guide.
- Tinker rates are the 256K `sampling-nvfp4` **serverless inference beta** rates,
  not the training prefill/sample/train table. Provider production limitations
  are retained.
- Eight DeepSeek harness IDs link to `pricingReferenceModelId`; they have no
  independent token rate. Base checkpoints and reduced-safeguard evaluation
  configurations do not inherit a public instruct API price.
- Taxes, account-specific discounts, non-token tools, deployment infrastructure,
  training and third-party hosting are not included in a model's input/output
  token rate. No cost per task or API call is fabricated from token pricing.

## Evidence and limitations

`raw/2026-09-12/*.html` retains bounded official responses. Adjacent metadata
records the request/final URL, retrieval time, byte count and SHA-256. Every price
row links to its exact document. The catalog is a reviewed selection of model
identities; it is not a complete global inventory of downloadable weights or
commercial API SKUs. Unreconciled historical prices remain explicitly unavailable
even when a provider offers similarly named products.

The original benchmark freshness audit is separate:
`data/frontier/freshness-audit.json` covers 18 reports, 75 model/configuration IDs,
2,022 observations and 23 checked chart/methodology assets. A reachable source
page or refreshed price does not automatically validate or rewrite its benchmark
scores. DeepSeek V4 Pro lifecycle notes preserve the discrepancy between the
September 10 release announcement and the later pricing documentation that
continues service after September 14.
