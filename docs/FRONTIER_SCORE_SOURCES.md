# Frontier model score sources

`data/scores/frontier.json` contains the non-OpenAI portion of the model-score ledger. OpenAI report ingestion is documented separately in [SCORE_SOURCES.md](SCORE_SOURCES.md). The original 527-record atlas is preserved unchanged in `data/raw/atlas.json`.

This is a collection of reported results with provenance, not a newly run evaluation. It contains every model column and benchmark row from the complete main comparison tables recovered below. It does not claim that every appendix, interactive compute curve, provider-internal evaluation, or benchmark in the 527-record atlas has a public numerical score.

## Coverage manifest

All 14 original non-OpenAI report URLs were retrieved successfully on September 7, 2026. An additional official GLM-5.3-Flash model card supplies a fuller six-model comparison. The current artifact contains **53 model identities, 208 distinct benchmark/protocol objects and 1,270 observations: 1,097 numerical values and 173 null values**. Nulls include source dashes, unavailable model/context combinations, and chart points that are visible but not numerically labeled.

| Original report | Publication day used | Retrieval / extraction status | Cells | Numeric |
|---|---|---|---:|---:|
| [Claude Fable 5.1 / Mythos 5.1](https://www.anthropic.com/claude-fable-and-mythos-5-1) | Unknown; page states September 2026 | Retrieved; complete main table, including supplementary Mythos cell | 37 | 33 |
| [Muse Spark 1.3](https://research.meta.ai/blog/introducing-muse-spark-1-3) | 2026-09-02 | Retrieved; complete comparison image | 48 | 46 |
| [Gemini 3.8 Flash / Flash Cyber](https://blog.google/innovation-and-ai/models-and-research/gemini-models/3-8-flash-and-3-8-flash-cyber/) | 2026-09-02 | Retrieved; complete benchmark image, cyber charts, explicitly missing unlabeled chart values | 171 | 111 |
| [Kimi K3](https://www.kimi.ai/blog/kimi-k3) | Unknown; July 16 is explicitly a FrontierSWE snapshot date | Retrieved; all 35 rows × 6 models from embedded JSON | 210 | 192 |
| [Grok 4.6](https://x.ai/news/grok-4-6) | 2026-08-12 | Retrieved; all 10 rows × 4 models from DOM grid | 40 | 39 |
| [MiniMax M3](https://www.minimax.io/blog/minimax-m3) | 2026-06-01, displayed local date | Retrieved; all 10 panels × 4 models from main chart | 40 | 40 |
| [Inkling-Small](https://thinkingmachines.ai/news/inkling-small/) | 2026-07-30; current page modified August 31 | Retrieved; all four HTML benchmark tables, duplicate identical cells removed | 369 | 308 |
| [Qwen3.8-Max-0902](https://www.qianwenai.com/models/qwen3.8-max-0902) | Unknown | Retrieved; product page has no benchmark score table | 0 | 0 |
| [DeepSeek V4 Pro 0813](https://api-docs.deepseek.com/zh-cn/news/news260813) | 2026-08-13 | Retrieved; complete 10-row image; paired HLE row split into two | 88 | 84 |
| [DeepSeek V4 Flash Vision Exp](https://api-docs.deepseek.com/news/news260821/) | 2026-08-21 | Retrieved; complete 11-row × 3-model image | 33 | 31 |
| [GLM-5.3](https://huggingface.co/zai-org/GLM-5.3) | Unknown | Retrieved; complete 16-row table; ExploitGym budgets split | 136 | 120 |
| [GLM-5.3-Flash, AutoClaw](https://autoclaw.z.ai/blog/model/glm-5.3-flash/) | Unknown; displayed/metadata date appears request-generated | Retrieved; both HTML tables | 22 | 22 |
| [NVIDIA Nemotron 3 Ultra](https://developer.nvidia.com/blog/nvidia-nemotron-3-ultra-powers-faster-more-efficient-reasoning-for-long-running-agents/) | 2026-06-04; page modified June 25 | Retrieved; complete 7-row × 4-model table | 28 | 26 |
| [Mistral Search Toolkit](https://mistral.ai/news/agentic-search/) | 2026-08-20 | Retrieved; all four SVG charts, three retrieval configurations each | 12 | 12 |
| Supplemental: [GLM-5.3-Flash model card](https://huggingface.co/zai-org/GLM-5.3-Flash) | Unknown | Retrieved; complete six-panel graph, six model legend columns retained | 36 | 33 |

The generated JSON source counts are authoritative; the importer validates every observation against the model, source and benchmark registries. A successful HTTP fetch and a complete main table do not establish exhaustive extraction of every linked resource.

## Interpretation and comparison rules

- An observation records a source's claim. It has a numeric `value` or `null`, its original `displayValue`, an exact source ID, the source publication date when known, and evaluation conditions. The record is not an independently reproduced result.
- Benchmark IDs include the report's evaluation profile. Reports often use different harnesses, task revisions, tools, token caps, time limits, grading or fallback policies. Matching benchmark names do not establish a common protocol.
- Catalog IDs are conservative associations with original atlas labels. Missing catalog links are allowed. A link does not assert that a family, version, subset or harness is interchangeable with another.
- Percent, Elo, F1, Brier score, Brier index and tasks solved are preserved as separate units. Unlabeled numeric scales remain `score`. Values are not rescaled onto a common intelligence scale, averaged across benchmarks, or converted into an invented overall rank.
- An absent score is not zero. For unlabeled scatter plot coordinates or stacked-bar segments, the model and metric are retained with `value: null` and `displayValue: "Not numerically labeled"`. No point was estimated from a pixel coordinate.
- Paired cells are split: HLE with/without tools, CharXiv original/Python, MCP Atlas public/all, OSWorld partial/binary, and ExploitGym 2h/6h. Gray Swan ASR@1, @10 and @15 are distinct metrics; only @15 is labeled numerically in the chart.
- A source publication date is not an evaluation execution date, model release date, or retrieval date. Current pages can contain later updates. Model dates remain null unless the source explicitly introduces that model on a known date. The Qwen0902 snapshot name is not used as a page publication date.
- Exact model names are normalized through a small explicit alias map, retaining original column labels in each observation's conditions. Dated checkpoints remain distinct. Qwen3.8-Max is not silently merged with Qwen3.8-Max-0902, and DeepSeek preview/0731/0813/Vision variants remain distinct.

## Material qualifications found in the sources

**Google.** The main chart still prints Claude Opus 5's DeepSWE result as 74.0%, while the linked methodology says that value was incorrectly rounded from a public leaderboard. The retained score therefore represents the printed source claim and carries the correction caveat; no corrected number was invented. Gemini Terminal-Bench 2.1 uses Terminus 2. OSWorld uses partial scores, batched tool calls, a maximum over three runs, and environments before the August 8 patch. HLE-Verified uses the full 1,811-item verified set. LVBench's ordinary comparison is static, with 1,024 frames for Gemini/GPT and 300 for Claude; Gemini's additional agentic score remains separate. The two numerical CWE-Bench scores are given in prose; the leading Fable point is identified from the labeled chart. Other scatter coordinates remain unknown. [Google methodology](https://deepmind.google/models/evals-methodology/gemini-3-8-flash), [cyber methodology](https://deepmind.google/models/evals-methodology/gemini-3-8-flash-cyber).

**Meta.** OSWorld current-model runs use release 08.08, while Muse Spark 1.2 uses 06.24; these are separate benchmark profiles even within the same scorecard. AutomationBench uses public v3. MRCR is v2, eight needles, with 100 examples per token band and `o200k_base` token counts. The report chooses the highest comparable metric from its own evaluations, official leaderboards or provider reports, and keeps refusals in the denominator. [Meta methodology](https://research.meta.ai/static/muse-spark-1-3-multimodal-evaluation-methodology).

**Anthropic.** Fable results may include safeguard-triggered fallback models. Cyber fallback uses Opus 4.8 and bio fallback uses Opus 5. The source reports no interventions for particular OSWorld and AutomationBench cells; other cells retain the safeguard caveat. Mythos 5.1's 60.9% Terminal-Bench 4.0 score is a separate model observation, not a second value assigned to Fable.

**Kimi and GLM.** Kimi's table explicitly compares different best harnesses. Its SWE-Marathon setup uses H20-calibrated task changes, and its OfficeQA setup renders PDFs as images. GLM's ExploitGym evaluates 869 tasks with separate two-hour and six-hour budgets, with API-time normalization; those values are task counts, not percentages. The source footnotes and raw text are retained for audit.

**Inkling and MiniMax.** The Inkling page's current values cannot be assumed to be launch-day values because the source was modified after publication. MiniMax's primary benchmark chart filename identifies a June 19 asset, later than the displayed June 1 report date. The importer does not backdate those measurement runs or invent checkpoint release dates from them. MiniMax's KernelBench Hard scale describes normalized compute efficiency, and its GDPval rubrics metric is not GDPval-AA Elo.

**Dates that remain unknown.** The Anthropic page provides a month without a stable day, Kimi's extracted day is an evaluation snapshot date, Hugging Face card update timestamps are not release dates, and AutoClaw's publication timestamp matches rendering time. The original atlas's dates are retained in raw source metadata as `reportedDate` where available but are not promoted to verified score dates.

## Retained evidence and reproducibility

The `data/scores/raw/` directory contains bounded original HTML, the original chart images/SVGs, direct methodology PDFs, extracted text, embedded Kimi chart JSON, and URL/hash metadata. This is research evidence, not executable application code. The 14 original HTML responses were capped at 5 MiB each, images at 8 MiB each, with bounded request timeouts. Most raw assets are much smaller.

The importer is the `unibench import-frontier` command. It never calls a model, executes source-page JavaScript, requests API credentials, or infers a score from prose such as “better than.” Visual transcriptions in the importer record values that were read directly from the retained images. Source chart hashes are pinned in `visual-transcription-hashes.json` so changed evidence cannot silently reuse an old transcription.

```sh
cargo run --release -p unibench -- import-frontier
```

Rebuilding reads only the retained local snapshot. To refresh, fetch into a new snapshot directory, retain response metadata, inspect changed tables and images, update transcriptions/conditions deliberately, and rerun the importer plus the aggregate score tests. Do not replace images and retain an old transcription without review.

Validation includes registry references, dates, finite values, separate comparison profiles, hashes, source-specific shape checks, unknown values, and aggregate score tests in `tests/model-scores.test.ts`. Parameter counts and prices are excluded from benchmark observations; they require a separate time-sensitive specification ledger. Main-table coverage does not include every cost/compute curve or all model-card appendices. OpenAI's separately imported score source remains independently attributed.
