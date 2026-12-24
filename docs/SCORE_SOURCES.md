# Score sources and interpretation

The score layer is separate from the original 527-record benchmark atlas. It contains reported model results from retrieved primary publications. A publication is evidence that its publisher reported a value; it is not an independent reproduction of that value.

## Combined observatory coverage

The imported collections contain **2,022 observations from 18 source reports, across 316 benchmark/protocol identities and 72 named model/configuration identities**. Three further identities come from reviewed release metadata and have no imported observations, for **75** in total. Of the observations, **1,664 are numeric and 358 are explicitly missing or not numerically labeled**. This describes the reports imported into this snapshot, not complete coverage of all models, benchmarks, leaderboards or experiments worldwide.

| Collection                                           | Sources | Model/configuration identities within collection | Benchmark/protocol identities | Observations | Numeric | Missing |
| ---------------------------------------------------- | ------: | -----------------------------------------------: | ----------------------------: | -----------: | ------: | ------: |
| OpenAI release comparison tables                     |       2 |                                               17 |                            66 |          542 |     388 |     154 |
| Other frontier reports and GLM model-card supplement |      15 |                                               53 |                           208 |        1,270 |   1,097 |     173 |
| DeepSeek V4.1 Flash official model card              |       1 |                                               18 |                            42 |          210 |     179 |      31 |
| Combined, model identities deduplicated              |      18 |                                               72 |                           316 |        2,022 |   1,664 |     358 |

The first two collections formed the original September 7 score layer of 1,812 observations from 17 reports; those observations are preserved unchanged. The DeepSeek V4.1 Flash model card was added on September 12 by the DeepSeek importer, now `unibench import-deepseek`. Its instruct, base and eight agent-harness configurations remain separate identities.

The [frontier source manifest](FRONTIER_SCORE_SOURCES.md) documents all 14 original non-OpenAI report URLs plus one supplemental GLM-5.3-Flash model card. It includes Kimi, DeepSeek, Anthropic, Google, Meta, Z.ai, NVIDIA, MiniMax, Thinking Machines, SpaceXAI and Mistral. The Qwen3.8-Max-0902 product page was retrieved but contains no score table; that snapshot remains visible without invented performance values.

The observatory chooses one source and one evaluation/protocol for each comparison. Its model ledger uses exact model IDs, and every value retains its original display, unit, direction and conditions. Negative indices use a zero baseline; neither negative values nor missing values are clamped to zero. The timeline filters publication dates, with an explicit separate option for undated reports. A publication date is not an evaluation timestamp or a continuous model-improvement history.

The 3D stage and exact bars are views over the same observations. Keyboard-accessible value buttons and the score ledger accompany the lazy-loaded Three.js view. The stage respects reduced-motion preferences, and exact values remain available when WebGL is unavailable. See the [README](../README.md) for the complete workflow and application check commands.

Rebuild the additional-provider artifact with:

```sh
cargo run --release -p unibench -- import-frontier
cargo run --release -p unibench -- import-frontier --check
```

That command reads retained local evidence, validates pinned chart and HTML hashes, and deterministically rebuilds `data/scores/frontier.json`. It does not refresh live leaderboards. Source-specific conditions and extraction gaps are documented in [FRONTIER_SCORE_SOURCES.md](FRONTIER_SCORE_SOURCES.md).

## OpenAI comparison tables

| Primary publication                                          | Publication date | Benchmark rows | Distinct column labels | Table cells | Numeric | Explicit missing |
| ------------------------------------------------------------ | ---------------- | -------------: | ---------------------: | ----------: | ------: | ---------------: |
| [GPT-6 Astra release](https://openai.com/index/gpt-6-astra/) | 2026-09-03       |             40 |                      6 |         240 |     149 |               91 |
| [GPT-5.6 launch](https://openai.com/index/gpt-5-6/)          | 2026-07-09       |             39 |                     11 |         302 |     239 |               63 |
| Combined                                                     | —                | 79 report rows |     15 distinct labels |         542 |     388 |              154 |

The generated `data/scores/openai.json` contains **2 sources, 17 model/configuration identities, 66 distinct benchmark/protocol identities, and 542 observations**. The two additional model identities represent explicitly disclosed Mythos configurations behind certain Fable-labelled table cells. A changing July table header is parsed separately for each section; missing columns are not filled with invented observations.

The JSON has four top-level collections:

- `sources`: stable identity, name, original URL, publication/retrieval dates, evidence kind, qualifications, raw snapshot path and SHA-256.
- `models`: full source model/configuration name, ASCII slug identity, provider and a supported release date or `null`.
- `benchmarks`: full version/protocol label, unit, improvement direction, existing ontology domain and related original catalog IDs.
- `observations`: source/model/benchmark relationships, publication date, numeric value or `null`, preserved display value, conditions, original column/row labels and source line.

`date` is the **report publication date**, not the date on which an evaluation ran. The July article includes later pricing edits; no unsupported evaluation timestamp is inferred from those edits. OpenAI model dates in `releasedAt` identify the documented September Astra launch or July GPT-5.6 general availability; GPT-5.6 had an earlier limited preview. Unverified competitor and configuration release dates stay `null`.

### Preservation and reproducibility

Direct HTML retrieval returned HTTP 403. Successful web retrieval provided the public primary page's extracted, numbered text. The bounded snapshots retain all table rows and accompanying footnotes; they are not claimed to be byte-identical original HTML:

- `data/scores/raw/openai-gpt-6-astra.web.txt`, SHA-256 `b8d2f080b2c553da4dd08f36f4490f05771b521737742c2a6ad0057d1eda10f6`.
- `data/scores/raw/openai-gpt-5-6.web.txt`, SHA-256 `1e05e2b398e8bef1bea401c59cc07beedfe4fad009a538d1e1f1c6e048dc0671`.
- `data/scores/raw/openai-publication-dates.web.txt` preserves the July publication heading and the [September 3 safety overview](https://openai.com/index/safety-overview-gpt-6-astra/). The July page also links the Astra article with its September 3 date.

Rebuild and verify with the `unibench` command-line tool in `crates/unibench`:

```bash
cargo run --release -p unibench -- import-openai
cargo run --release -p unibench -- import-openai --check
```

The importer reads only these bounded local snapshots and the original catalog. It validates table dimensions and changing model headers, unique identities, every observation relationship, reported units, percentage ranges and publication-date consistency. It rejects unparsed score cells instead of dropping them. `--check` also requires the committed JSON to exactly match deterministic reconstruction.

Additional validation covers selected source-cell values and column alignment, Elo comma parsing, explicit nulls versus real zeroes, disclosed model substitution, distinct BenchCAD and biology protocols, malformed cell/header rejection, and rejection of duplicate observations, unknown model IDs, invalid dates and out-of-range percentages. These checks validate transcription and relationships, not the benchmark methodologies themselves. Executed application checks and their outcomes belong in the [validation record](VALIDATION.md).

### Conditions that affect comparison

- **No missing-to-zero conversion.** All 154 dash cells remain `null`; genuine zero error rates retain numeric `0`. A model not included in a section's header has no cell for that section.
- **No universal ranking.** Percentages, Elo, index scores, generic scores and `1 - OMR-NED` have different meanings. There is no average across these units. Five Astra rows explicitly measure errors or misalignment where lower is better.
- **Model substitutions are explicit.** The Astra report says its Fable values on ScreenSpot-Pro and ExploitGym come from Mythos with fewer safeguards. Nonempty affected cells use `Claude Mythos (Fable 5, fewer safeguards)` or `Claude Mythos (Fable 5.1, fewer safeguards)`, retaining the source column in `reportedModelLabel`. These configurations are not silently merged with guarded Fable or with independently reported Mythos releases.
- **Versions remain distinct.** Astra's GeneBench Pro v13 and LifeSciBench Gold v1 are identified by its footnotes and remain separate from July's version-unspecified rows. BenchCAD with tools in Astra is distinct from July's plain and Python-tool rows. OSWorld's dated offline partial-credit protocol, MRCR context ranges, FrontierMath tiers/versions, index versions, and HealthBench's length-adjusted label are retained.
- **Row identity does not guarantee identical harnesses.** Where report rows share the same full label, each observation still carries its source and conditions. Astra/July snapshots are not a controlled longitudinal experiment. Catalog IDs are related benchmark references, not proof that the scored protocol exactly matches an original catalog record.
- **Astra qualifications.** Results use the best observed effort, research/API configurations may differ from ChatGPT, and Sol refers to the API/Work/Codex variant. Footnotes qualify the OSWorld subset, modified Claude BenchCAD evaluations, FrontierCode prompting, HealthBench grading/fallbacks, and biology refusal-related missingness.
- **Cyber time limits differ.** Astra's OpenAI ExploitGym results omit the six-hour limit. July reports a six-hour Sol setting with alpha-API latency rescaling. The Astra temporal ExploitBench table retains Sol's 5.5% under a 300-turn cap; the footnote's alternative 11.5% is a separate condition and is not substituted into the chart cell. SRE-Bench's single-attempt table is not mixed with four-attempt narrative values.
- **July qualifications.** Ultra is a four-agent configuration. Its Agents' Last Exam table gives Sol 52.7%, while narrative text reports 53.6% for another setting; the table value is preserved. HealthBench paper scoring differs from Anthropic system-card scoring. The web-extracted HealthBench/ARC superscript numbers are not consistently aligned with footnote numbering, so conditions reference the actual relevant footnote statements.

These files cover all cells in the two identified comparison-table collections. They do not claim complete coverage of all model releases, every chart-only point, every narrative score, every system-card experiment, or every existing benchmark leaderboard.
