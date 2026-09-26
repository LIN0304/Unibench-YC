Library
/
RESEARCH_GAPS_AND_PROVENANCE.md
Research scope, provenance and unresolved work

Research date: 2026-09-19. This report separates what was investigated from what still needs verification.

1. Work actually performed

Research used public web search/open/click, Firecrawl X extraction/search/site mapping, original project websites, papers, repositories, evaluator documentation and selected benchmark catalogs. The supplied Vals X thread was read and resolved to CUA-Bench. Other X results served as discovery leads at varying depth; they were not all fully expanded threads.

Private project context was read through the connected GitHub repository LIN0304/UniBench and a prior Library document, UNIBENCH_JEV_INTEGRATION_BRIEF.md, dated 2026-09-16. The repository README and selected directory listings were inspected, not every source file, test or deployed endpoint. No private repository source code is bundled here. The prompt therefore requires a fresh, implementation-level repository audit.

The current repository describes a source-first registry/ingestion/audit system, with evidence-aware dashboard surfaces and no production benchmark runner. It already describes snapshot-before-parse, provenance, public/private task separation, source-kind gates and explicit real/synthetic scenarios. These are constraints to preserve—not greenfield features to claim newly invented.

No repository was changed. No live Jev inference call, benchmark execution, model calibration, deployed UI test or routing-cost experiment was performed. No measured model scores were imported. The package’s local validation is limited to its own files and research registry structure.

2. What the registry count means

The JSON computes counts by entity kind and retrieval depth. It intentionally includes separate evaluation implementations, indexes, families and unresolved leads. A source-linked record is not necessarily an independent benchmark, a dedicated original project URL, a functioning adapter or a useful current-frontier discriminator.

Some URLs are shared methodology/catalog pages because the name was observed there but a dedicated original endpoint was not established. These records must remain discovery/metadata candidates until resolved. family_id is a proposed reconciliation/grouping hint in the research seed; it is not a claim that all foreign-key targets already exist in UniBench’s production ontology.

Categories are proposed organizational tags. They do not validate transfer from a benchmark to a user workload. Licensing, lawful retention, evaluator access and current model eligibility still require review before activation.

3. Retrieval depth labels
Label	What it establishes	What it does not establish
Primary page inspected	Original/publisher page, repository or paper content was examined	Reproduction, full method audit, data rights or latest deployment state
Primary catalog listed	Name/link or methodology entry was found on a relevant publisher surface	Dedicated page or original task protocol was fully inspected
Implementation page inspected	An evaluator’s implementation documentation was examined	Equivalence to the original benchmark
Implementation catalog listed	An evaluation is listed in an implementation catalog	Original URL, exact release, grader correctness or current headroom
Review page inspected	An audit describes the benchmark/release	Original task distribution is accessible or the audit applies universally
Retrieval incomplete	A URL was encountered but extraction was insufficient	Benchmark nonexistence or invalidity
Discovery only	Search/announcement evidence produced a lead	Verified benchmark identity or integration readiness

A successful response can be cached. A crawl timestamp and a publication timestamp are not interchangeable. “Checked on 2026-09-19” means this research considered the record on that date, not that every remote publisher updated or was freshly fetched that day.

4. Important source conflicts and corrections
WeirdML v2 versus v3

A fresh Firecrawl fetch (maxAge: 0) of https://htihle.github.io/weirdml.html returned WeirdML v3, with links to archived v2/v1 pages. A web retrieval of the same URL returned cached v2 content. Earlier page inspections in the research also returned v3. Both observations are relevant; a versionless URL is not a stable benchmark identity.

The fresh v3 page describes an agentic task set and an effective trajectory-based score; it is not simply v2 accuracy with a new name. The observed Epoch review applies to v2, not v3. The package therefore keeps these as separate records and does not attach the v2 verdict to v3.

The previous conversational answer overstated repeated runs for v2. The v2 author page describes typically five runs per model/task, with exceptions, and five submissions within each run—not a universal minimum of fifteen repeats. The prompt avoids inheriting that error.

Sources:

https://htihle.github.io/weirdml.html

https://htihle.github.io/weirdml_v2.html

https://epoch.ai/benchmarks/weirdml/review

Source verification versus benchmark audit

“Verified” can refer to a benchmark’s proper name, a reviewer verdict, source identity, a result’s provenance or an independently verified outcome. These must not share one Boolean column. An external review is an attributed, dated finding with a scope, not a universal UniBench certification.

Source:

https://epoch.ai/data/benchmark-reviews-documentation/included-benchmarks

Evaluation implementations

Original SkillsBench and Vals SkillsBench are not interchangeable score tables. AA evaluation variants similarly need their own protocol/scorer identities. The Inspect catalog lists implementations, including external implementations; its registry is not proof that each original benchmark was reproduced exactly.

Sources:

https://www.skillsbench.ai/

https://www.vals.ai/benchmarks/skillsbench

https://artificialanalysis.ai/methodology/intelligence-benchmarking

https://ukgovernmentbeis.github.io/inspect_evals/

Names can mislead routing

SRE Bench concerns software reverse engineering, not site-reliability engineering. Voice Code Bench concerns structured speech transcription, not code-generation quality. Specific Labs Real-SWE and the RealSWE paper must not be merged automatically. These examples justify evidence-backed identity and capability mapping.

Sources:

https://www.vals.ai/benchmarks/srebench

https://www.vals.ai/benchmarks/voice-code-bench

https://withspecific.com/benchmarks/real-swe

https://arxiv.org/abs/2608.27831

API confidence is not an empirical routing guarantee

The Jev/TypeSafe documentation describes decision primitives and distribution-derived confidence. The exact confidence formula should not be invented where it is undocumented. Calibration, selection thresholds and net routing benefit need independent, task-specific evaluation. A hosted moving model alias also limits future-call reproducibility.

Sources:

https://docs.typesafe.ai/primitives

https://docs.typesafe.ai/confidence

https://typesafe.ai/blog/introducing-system-one-models-and-jev

5. Priority unresolved queue
Priority	Gap	Concrete next action
P0	Actual implementation coverage in UniBench	Inspect current code/tests/routes; compute registry counts; reconcile existing IDs against seeds
P0	Jev API/SDK behavior and authorized access	Re-read current docs, inspect SDK types, implement disabled adapter and opt-in bounded smoke test
P0	Original benchmark URLs for catalog-only entries	Follow real catalog links and record source identity, release and methodology; never guess slugs
P0	Legal/access/task visibility	Determine allowed retrieval/retention and preserve hidden evaluator assets
P0	Local routing quality evidence	Define task families and gold/outcome criteria, then collect grouped held-out data
P1	LifeSciBench canonical webpage	Follow original OpenAI announcement; an attempted guessed page path did not resolve
P1	ExtractBench, ATLAS VIALS, OfficeQA	Resolve announcement to original paper/code/data/protocol
P1	τ-knowledge and τ³ relationship	Establish precise release/lineage before deduplication
P1	FrontierChallenge versus TRACES	Resolve whether this is a distinct benchmark, component or naming relationship
P1	RSI Benchmark website versus Vals RSI Index	Obtain original methods; keep independent identities pending evidence
P1	LiveBench, WebArena-Infinity, TheAgentCompany	Retrieve useful methodology or original repository after limited/JavaScript-heavy extraction
P1	CritPt task access and exact audit scope	Resolve original paper/repository and distinguish information insufficiency from an adverse finding
P1	Creativity benchmark judge reliability	Examine rubrics, judge identity, human agreement, bias, sampling and reproducibility
P1	Evaluator implementation revisions	Pin commits and check known scorer fixes; do not rely on project names alone
P2	More languages/modalities and changing environment tasks	Expand within explicit workload priorities rather than arbitrary benchmark-count targets
P2	Continuous discovery service	Implement finite schedules, query budgets, review queues and version-change alerts; do not auto-publish
6. Representative X-to-source trails
Announcement	Resolved or next source
https://x.com/valsai/status/2101014465781318072	https://www.vals.ai/benchmarks/cua_bench
https://x.com/tri_dao/status/2087677140410290302	https://digbench.ai/
https://x.com/OpenAI/status/2072004836674167294	https://openai.com/index/introducing-genebench-pro/
https://x.com/denisyarats/status/2097799575176433776	https://arxiv.org/abs/2609.08887
https://x.com/thomasfbloom/status/2095630765035864260	https://epoch.ai/benchmarks/frontiermath-erdos
https://x.com/meh_agarwal/status/2098105326180675844	https://withspecific.com/benchmarks/real-swe
https://x.com/OpenAI/status/2067346916929937827	LifeSciBench: canonical-page resolution pending
https://x.com/jerryjliu0/status/2087195936225108171	ExtractBench: original methodology pending
https://x.com/joinHandshake/status/2092296479159324841	ATLAS VIALS: original dataset/protocol pending

These trails do not imply that every referenced thread was fully read. See the row-level research status and scope notes.

7. Evidence-retention limitation

This bundle contains authored summaries, source URLs and structured research records. It does not contain a complete archive of the retrieved publisher pages, HTTP response headers or their raw-byte hashes. Local file hashes validate the delivered package, not remote source authenticity or live availability.

A production ingestion implementation must fetch and retain authorized source snapshots through UniBench’s existing evidence pipeline. It must not relabel this research JSON as raw publisher evidence.

8. Recommended first activation order

This is an engineering prioritization proposal, not a ranking of benchmark validity:

WeirdML v2/v3 plus the version-scoped Epoch review: exercise identity, metric differences, cache conflict and audit applicability.

CUA-Bench and OSWorld 2.0: exercise interaction/horizon/deadline constraints.

SkillsBench original/implementation and hyper-τ-bench: exercise skill benefit, harness identity and agent-building workflows.

PostTrainBench, RE-Bench and KernelBench: exercise resource-bounded improvement tasks.

LongMemEval/LoCoMo/NoLiMa and an evidence-support pilot: exercise state, memory, context and uncertainty.

Expand professional, research, security and multimodal sources only as their methods, access and workload relevance are established.

No automatic promotion should occur solely because a benchmark is recent, difficult, widely discussed or favorable to a preferred model.