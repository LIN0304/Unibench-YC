# UniBench benchmark ontology

Version: `1.0.0`. Authored 2026-09-07. The executable vocabulary is `src/data/ontology.ts`.

The ontology answers three independent questions: **what task is assessed, under what conditions, and what evidence supports the record?** Its navigation vocabulary is an authored classification system. It is not an official universal benchmark taxonomy, a model ranking, or a claim that every task type has a public benchmark.

## Scope and foundations

The catalog keeps the source atlas intact and adds a separate classification layer. A benchmark may test several capabilities at once. For example, a screenshot-driven repository task can involve software engineering, visual perception, and agentic execution. A single-folder taxonomy would discard part of its meaning, so domain and capability memberships permit overlap.

The concept scheme follows the distinction between labeled concepts, hierarchical relations, associative relations, and cross-scheme mappings in [W3C SKOS](https://www.w3.org/TR/skos-reference/). This is a practical, typed concept graph; the application does not claim to implement an RDF store, OWL reasoner, or complete SKOS conformance.

The separation of task scenarios, metrics, and evaluation adaptation is informed by [Stanford HELM](https://crfm.stanford.edu/2022/11/17/helm.html). HELM also motivates making missing coverage visible rather than implying that a broad catalog measures every important capability.

Evidence entities, evaluations as activities, and source derivation are informed by [W3C PROV-O](https://www.w3.org/TR/prov-o/). A source link establishes a trail; it does not establish reproduction of a reported result.

## Domain map

There are 14 top-level domains and 122 detailed capability concepts. Stable IDs are independent of display labels. Each domain contains 8–10 leaves. A record can have zero or more detailed leaves, and its primary domain is a navigation choice rather than a claim of exclusivity.

| Domain ID | Scope and deliberate boundaries |
|---|---|
| `coding` | Front end, back end, UI design, repository engineering, algorithms, ML engineering, testing, systems, data engineering, and secure coding. A code artifact belongs here even when produced by an agent. |
| `agents` | Tool use, browsing, desktop use, shell tasks, planning, research, business workflows, multi-agent systems, memory, and games. Agentic interaction is also an independent facet, so it can describe tasks in other domains. |
| `reasoning` | Abstract, deductive, commonsense, causal, spatial, temporal, compositional, and metacognitive reasoning. Domain-specific mathematical or scientific tasks retain those domains too. |
| `knowledge` | General facts, academic subjects, expert knowledge, temporal facts, culture, humanities, factual precision, and broad capability suites. Answering a medical knowledge question does not by itself establish clinical-workflow competence. |
| `science` | Physics, chemistry, biology, medicine, earth science, experimentation, scientific analysis, literature, and discovery. Risk evaluations can also carry safety memberships. |
| `multimodal` | Image understanding, visual questions, OCR and documents, charts, video, speech, audio, grounding, 3D perception, and cross-modal integration. This describes perception tasks; input/output signal types are separate facets. |
| `language` | Instructions, dialogue, multilingual ability, translation, summarization, comprehension, structured extraction, and pragmatics. Long input length alone does not prove long-context reasoning. |
| `safety` | Harmful content, jailbreaks, prompt injection, honesty, fairness, privacy, cybersecurity, biological risk, robustness, and control. A risk-relevant capability score is not automatically a safeguard score. |
| `professional` | Finance, legal work, healthcare practice, business operations, office artifacts, education, customer service, engineering, and expert work products. The publisher or aggregator hosting a benchmark does not determine its domain. |
| `retrieval` | Search, web research, retrieval-augmented answers, long context, exact retrieval, multi-hop evidence, citation, and memory recall. Retrieval quality and answer quality remain distinguishable. |
| `efficiency` | Latency, throughput, cost, compute, energy, test-time scaling, serving reliability, and quality-resource tradeoffs. Measurements require workload and resource conditions. |
| `robotics` | Manipulation, navigation, embodied planning, grounding, perception, control, transfer, and human-robot collaboration. Computer GUI use is not physical embodiment. |
| `mathematics` | Arithmetic, competition problems, advanced mathematics, formal proof, symbolic manipulation, geometry, statistics, and numerical methods. Mathematical correctness and code execution can be co-assessed. |
| `creative` | Writing, images, video, audio, design, ideation, human preference, and 3D generation. Human preference is a judged outcome; it is not an objective universal capability score. |

The vocabulary is intentionally broad enough to expose empty areas. Empty leaves are a catalog coverage gap, not evidence that a capability or benchmark does not exist. New leaves should have a clear task boundary and a stable ID; label changes do not require reidentification.

## Faceted classification

The 12 facets in `ontologyFacets` carry separate dimensions:

| Facet | Meaning | Cardinality |
|---|---|---|
| `interaction` | Static response, dialogue, tools, agentic execution, computer use, multi-agent, or embodied action | Multiple |
| `inputModality` | Text, code, image, audio, video, spatial, or sensor/state inputs | Multiple |
| `outputModality` | Text, code, structured data, image, audio, video, actions, or spatial output | Multiple |
| `environment` | Dataset, repository, terminal, browser, desktop, API, simulation, physical, or mixed | Multiple |
| `horizon` | Single response, bounded multi-step, extended, cross-session, continuous, or mixed | One |
| `evaluation` | Reference match, execution, formal check, human preference/rubric, model judge, instrumented, or hybrid | Multiple |
| `metric` | Accuracy, success, pass@k, reliability, preference, similarity, ranking, resources, or defined composite | Multiple |
| `evidence` | Primary source, report only, secondary, unresolved, unavailable, deprecated, or unspecified | One |
| `entityType` | Family, benchmark, version, track, protocol, dataset, implementation, suite, index, leaderboard, report evaluation, or unknown | One |
| `knowledgeAccess` | Closed book, provided context, fixed retrieval corpus, open web, mixed, or unspecified | One |
| `access` | Linked dataset/code sources, held-out, hosted, restricted, or unspecified | Multiple |
| `languageCoverage` | English, another specified language, multilingual, cross-lingual, language-independent, or unspecified | One |

Every facet includes an explicit unspecified value. Unknown is not false, zero, closed book, static, or English. Do not assign a facet merely because it is common in the corresponding domain. For example, an evaluation of tool-call argument generation can be static and need not run an agent.

Exact languages, time limits, action limits, resource budgets, hardware, and metric parameters belong to record or observation metadata. Qualitative horizon labels must not invent numerical duration thresholds.

## Identity and graph relations

| Relation | Meaning | Constraint |
|---|---|---|
| `broader` | Capability concept to a broader capability concept | Navigation graph must be acyclic. |
| `related` | Associated concepts without inheritance | Does not imply equivalence or score comparability. |
| `version-of` | Released benchmark revision to its family | Preserve the publisher's explicit revision identity. |
| `track-of` | Track to its containing benchmark | Do not assume that a track is an identical distribution. |
| `subset-of` | Task subset to its source collection | Require an explicit source relationship. |
| `implements` | Harness or port to the protocol it implements | An implementation name alone does not establish equivalence. |
| `evaluates` | Evaluation activity to the evaluated object or benchmark | The evaluated object can be a bare model or a full agent system. |
| `aggregates` | Suite or index to its components | Only defined indices imply aggregation; preserve weights and formula. |
| `reports` | Source report to a catalog record or observation | A mention is not a replicated evaluation. |
| `derived-from` | Extracted or transformed artifact to its source | Preserve original identity and extraction provenance. |

[SWE-bench's dataset documentation](https://github.com/SWE-bench/SWE-bench/blob/main/docs/guides/datasets.md) illustrates why Full, Lite, Verified, and Multimodal cannot be treated as interchangeable names for a score. The catalog should retain its source's entity distinctions and add relations only where supported.

[OSWorld](https://arxiv.org/abs/2404.07972) motivates separate environment, grounding, and interaction dimensions: task execution depends on desktop state and actions as well as model understanding. A benchmark's primary domain therefore cannot encode its entire protocol.

## Assignment and uncertainty contract

Each capability assignment supports a primary or secondary role, classification method, rationale, source URLs, and ontology version. Methods are `source-explicit`, `curator-inferred`, `rule-inferred`, or `unresolved`. The dashboard's deterministic classification is an authored inference layer, not a substitute for reading every underlying task definition.

Classification precedence is specific benchmark identity, then specific semantic task indicators, then source-category fallback. Source categories remain available for audit. Broad aggregator labels do not override a clear task identity: AIME is mathematical even if discovered on a professional-evaluation hub. A benchmark containing the word “agent” does not automatically establish tool access, action budget, or memory.

An unresolved record remains visible and searchable, with no invented leaf. A broad category fallback may provide a domain while leaving leaves unresolved. Classification confidence and source-evidence status are independent: a well-known task can have inferred ontology labels and still be report-only in the source catalog.

## Performance comparison contract

The atlas can always compare **catalog structure**: memberships, source collections, report mentions, public artifact availability, and evidence gaps. These are descriptive counts. Polyhierarchical memberships may sum to more than the number of unique records; charts must label their counting basis.

Performance comparison requires actual observations and matching conditions. `EvaluationConditions` explicitly records benchmark identity, version, track, split, data revision, metric, scorer, protocol, system boundary, scaffold, allowed tools and knowledge, inference budget, sampling, environment, and collection population/time window. Unspecified conditions do not compare equal merely because both are null.

Three comparison states are appropriate:

1. **Comparable:** the applicable conditions are documented and match, or a documented standardization establishes equivalence.
2. **Conditional:** relevant differences are explicit and visible; values may be inspected side by side but do not establish an unconditional ranking.
3. **Blocked:** a critical condition is unknown or incompatible. Show the reason and source, and retain the original values.

Metric families are navigation conveniences. Percentages from unrelated tests cannot be placed on a shared “intelligence” scale. `pass@k` measures at-least-one success among samples; repeated-success measures such as `pass^k` describe a different event. The [τ-bench authors' repository](https://github.com/sierra-research/tau-bench) provides the repeated-run reliability context.

Preserve score unit, direction, definition, sampling parameter, aggregation rule, sample size, and confidence interval when available. Human preference ratings also require their population and time window. A published index may be displayed with its publisher-defined components and formula; the application must not invent a cross-benchmark average or silently normalize missing values to zero.

## Provenance and lifecycle

`EvidenceProvenance` separates the source URL and record identity from a snapshot ID, publication time, check time, ingestion time, content hash, and locator. A timestamp inherited from the original catalog remains an inherited timestamp. Opening a catalog attachment does not freshly verify every link contained in it.

Keep raw imported records immutable. Classification should be reproducible from the raw record plus versioned rules and vocabulary. If a source is inaccessible or a record is report-only, retain that condition. Do not convert an unresolved URL into a plausible invented URL. Do not infer that an absent score is zero or that a provider-reported evaluation was independently reproduced.

## Validation requirements

The ontology must have unique domain, capability, facet, and per-facet value IDs. Capability IDs must be prefixed by a valid parent domain. Every classification membership must resolve to a vocabulary node; the primary domain must be among the record's domains unless unresolved. Domain and leaf memberships must be deduplicated, and a leaf's parent domain must also be present.

Single-valued facets must contain exactly one value. Unknown must not coexist with known values in the same facet. Rule classification must leave the input record unchanged, return a rationale, and never promote rule inference to reviewed classification. Family/version/track counts and unique-record counts must remain distinguishable. Tests should exercise misleading source categories and ambiguous names as well as familiar benchmarks.

This ontology does not establish catalog completeness, scientific validity of a benchmark, absence of contamination, statistical significance, or current model rankings. Those require additional task-level evidence and evaluation records.
