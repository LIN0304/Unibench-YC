# Implementation state against all 78 research acceptance criteria

Reviewed 2026-09-20, Asia/Taipei, in `/Users/raylin/Documents/ChatGPT/Unibench-astra`. Source: [the recovered acceptance criteria](../../research/benchmark-upgrade/ACCEPTANCE_CRITERIA.md). That file describes required future acceptance tests, not results. This document maps each of its 78 IDs to current implementation and available evidence; it is **not a declaration that all 78 gates passed**.

State meanings:

- **Implemented**: the bounded local behavior is present with supporting evidence; limitations in the row still apply.
- **Partial**: useful behavior exists, but the full criterion has a stated gap.
- **Not implemented**: the required subsystem or mechanism is absent. An unreachable feature is not counted as a passed test.
- **Not yet verified**: implementation or earlier evidence exists, but the required current integration/acceptance verification remains pending.

## Current scope and evidence receipts

Current mapping: **24 implemented within the stated local scope, 34 partial, 19 not implemented, and 1 not yet verified**. These are implementation states, not an acceptance-pass percentage.

The shipped direction is a local evidence product: 527 original catalog records, 2,022 reported score observations, 75 model/configuration identities, 26 discovered releases, 190 imported research records and 15 scoped Epoch findings. The current source registry has 529 entries; this is a source-monitoring count, not 529 implemented benchmark executors. Only three newly captured research maintainer pages are activated for monitoring. Six advisory policies propose hypothetical candidates and two local review pilots inspect metadata/structured fields. Jev, paid experiments, benchmark execution and production promotion remain disabled or absent.

The inspected runtime is Python 3.14.3 / Node 25.2.1. The lockfile records React 19.2.8, Vite 6.4.3, TypeScript 5.7.3, Playwright 1.63.0 and Vitest 4.1.11. This is a React/Vite plus Python standard-library HTTP checkout; the research brief's historical FastAPI/OpenAPI-generation paths are not implemented here.

Evidence keys used below:

| Key | Evidence and verification boundary |
| --- | --- |
| **A** | [advisory implementation](../../backend/advisory.py), [contract/limits](../ADVISORY_ROUTING.md). Executed `python3 -m unittest discover -s tests -p 'test_advisory*.py' -q`: **30 passed**, comprising 24 module and six actual loopback HTTP tests. Includes 400/403/413/415/503 paths, retained service state and zero external calls. |
| **R** | [review identity logic](../../src/lib/benchmarkReviews.ts), [review audit](../REVIEW_DATA_AUDIT.md). Executed `npx vitest run tests/benchmarkReviews.test.ts`: **13 passed**. Captured-source byte hashes, exact scope, original metadata and three maintainer captures checked; this is not benchmark reproduction. |
| **F** | [source service](../../backend/service.py), [bounded fetcher](../../backend/fetcher.py), [pricing/source freshness receipt](../PULSE_FRESHNESS_2026-09-20.md), [source-service tests](../../tests/test_source_service.py). Included in the current full verification receipt below; latest-only operational cache and bounded in-memory events remain explicit limits. |
| **D** | [score contracts](../../src/lib/scoreContracts.ts), [scores](../../src/lib/modelScores.ts), [catalog](../../src/lib/catalog.ts), [comparison/scenario helpers](../../src/lib/frontierLab.ts), their unit tests and the four deterministic data checks. Included in the current full verification receipt. |
| **P** | [Pulse integration](../PULSE_REFERENCE_INTEGRATION.md): 18 generator/adapter tests and seven session workflows passed; an additional focused persisted `pagehide`/`pageshow` polling test passed. The latter tests lifecycle handling, not actual browser BFCache eligibility. Original 1,812 observations and the recovered Pulse baseline are preserved; the later unavailable Frontier deliverable is not asserted identical. |
| **U** | [review browser suite](../../tests/e2e/reviews.spec.ts), [review workspace](../../src/components/reviews/ReviewWorkspace.tsx). Initial development run was 12/16; failures led to clipping, fixture and endpoint fixes. The focused production command `ATLAS_EXPECT_PRODUCTION=1 npx playwright test tests/e2e/homepage.spec.ts tests/e2e/pulse-buttons.spec.ts tests/e2e/reviews.spec.ts --workers=2 --output=test-results-pulse-reviews-final --reporter=line,json` then passed **56/56** (16 home, 22 Pulse, 18 review; 1.7 minutes). Subsequent screenshot inspection found compressed directory text and low hover contrast; CSS was corrected, containment/contrast assertions strengthened, and **all 18 review cases passed again in 50.4 seconds** (`/tmp/unibench-reviews-final.json`): 436 pre-action surfaces, 24 screenshots, direct child-text containment for all 190 records, all 16 initial rows across six widths, and primary-hover contrast at least 4.5:1. Final 1440px/320px viewport screenshots were also visually inspected. Coverage includes all 190 research-record controls, native history, 320–1920 px/reduced motion, real-API advice, structured inspection and delayed-response handling. |
| **G** | Integrator receipt: `npm run verify` passed **234 Vitest tests/12 files, 137 Python tests, the four data checks and build**. The remaining production browser partition initially passed 182/188. After fixes, a recovery run of five affected files passed **44/44 in 1.1 minutes**. Together with U, the final union is **244 distinct browser cases passing across the partitioned and recovery runs**—not a claim of one clean 244-case run. The final production build passed after the CSS, live-fetch receipt copy and source-link height changes. Exact run/artifact details are in [the final validation report](VALIDATION_2026-09-20.md). Older September 9/12 and 181-test reports remain historical. |

## Evidence and identity — 14 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| E01 | Partial | Live source bytes are saved before price parsing; a parser failure retains the body and marks prices stale. Storage is latest-only per source, not a general immutable content-addressed acquisition ledger. | F |
| E02 | Partial | Unchanged content records a new check and unchanged event. `save_snapshot` still rewrites the latest body; canonical immutable payload reuse and append-only acquisitions are absent. | F |
| E03 | Partial | Score validation, deterministic import checks and atomic replacement reject invalid data and retain prior artifacts; pricing failures retain last-known values. A universal candidate-to-canonical promotion workflow is absent. | D/F; `tests/test_pipeline_io.py` |
| E04 | Partial | Score/price nulls, genuine zeros, missing evidence and unknown advisory quality stay distinct through tested paths. The full proposed `Datum` contract, including sample size/uncertainty across all entities, is not implemented. | A/D/P |
| E05 | Partial | Retained report/chart bytes, hashes, cell identities, native units and conditions support imported values. Uniform first-class `EvidenceSpan` objects and exact locators for every numeric import are not implemented. | D/P |
| E06 | Implemented | WeirdML v2/v3 have distinct research identities and captures; Terminal-Bench variants keep distinct IDs and review scopes. Newly added research records have no fabricated score observations. | R/D |
| E07 | Implemented | `real-swe-specific` and `realswe-paper` remain different IDs/families in the byte-preserved 190-record package; normalization does not merge them. No results have been imported for either. | R; `data/reviews/research-seeds.json` |
| E08 | Partial | `skillsbench-original` and `skillsbench-vals` remain separate benchmark/implementation records. Measured cohort imports and a formal cross-implementation comparability policy are absent. | R |
| E09 | Partial | Package history preserves the reported cached-v2/fresh-v3 disagreement, and new captures independently identify WeirdML versions. Both original acquisition-channel payloads from that research incident are not available as a complete replayable acquisition history. | R; `data/reviews/research-sources.json` |
| E10 | Partial | This local slice loads fixed public repository evidence and has no benchmark task/gold loader or executor. A tested eligible-data boundary for future private assets and external agents is not implemented. | A/F |
| E11 | Implemented | Research seeds and release metadata cannot create numeric observations; model-configuration advice rejects metadata-only references as scores. | A/R/D |
| E12 | Partial | Original IDs, duplicate-cell rejection and exact cohort deduplication prevent several duplicate-count paths; no generic cross-benchmark average is introduced. Aggregate dependency DAG/cycle and constituent double-count controls are absent. | D |
| E13 | Not implemented | No general supersession entity/history exists for corrected observations. Checked-in evidence is retained, but the operational source cache replaces the latest successful body. | F/D |
| E14 | Partial | Vocabulary IDs, model/source references and curated review links validate. Full typed ontology edges, provenance DAG validation and forbidden dependency-cycle checks are absent. | R/D |

## Trust and comparison — 9 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| T01 | Implemented | Epoch's WeirdML v2 verdict cannot certify v3; exact scope controls both UI applicability and structured verdict assertions. | R/A |
| T02 | Partial | Unknown IDs, unreviewed/related records, explicit insufficient-information and flawed verdicts remain distinct. Disputed and superseded multi-review lifecycle states are not modeled. | R |
| T03 | Implemented | Epoch attribution, dates, original verdict text and capture provenance remain visible. Source retrieval and benchmark certification are explicitly separate. Imported research dates/hashes have their own origin labels. | R/A |
| T04 | Partial | Separate benchmark IDs/native units and same-report/evaluation restrictions prevent several invalid deltas; WeirdML best-of-five versus trajectory semantics remain separate. No universal typed statistic/aggregation comparability engine exists. | D/R |
| T05 | Partial | Scanner shows recorded configuration/conditions as SAME/DIFF/UNKNOWN. Budget, scorer, split and environment are not fully normalized into an operation-permission policy. | D/P |
| T06 | Partial | Score views and scenarios use exact report/evaluation cohorts and retain source identity. Full bitemporal scenario snapshots and a versioned coherent-ranking policy are absent. | D/P |
| T07 | Partial | Missing value/metric identity blocks raw deltas, and missing scanner fields remain UNKNOWN. Missing detailed protocol fields do not yet feed a complete mandatory comparability gate. | D |
| T08 | Partial | Scenario arithmetic, assumptions, source cohort and missingness are exposed; no new intelligence index is invented. General published-index transformations, weights, dependencies and sensitivity analysis are absent. | D/P |
| T09 | Implemented | Research capability mappings stay proposed/unvalidated and advisory quality remains unknown; no local transfer claim is derived from an ontology edge or public score. | R/A |

## Decision provider and Jev — 15 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| J01 | Implemented | Base product and local advice operate without a provider. Selecting Jev returns explicit disabled status, null answers and zero calls. | A/G |
| J02 | Partial | Adapter validation keeps timeout, rate-limit, provider error and budget exhaustion separate from semantic answers. Real provider transport, 429/5xx handling and timeout execution have not been implemented/exercised. | A |
| J03 | Partial | Local answer schemas/options, nonfinite data, invented probability payloads and authority/audit-field injection are rejected. Full live Jev distribution validation and durable repair/audit logging are absent. | A |
| J04 | Implemented | Missing/ambiguous evidence produces semantic abstention; disabled/failing providers remain operational states with null answers. | A/U |
| J05 | Not implemented | There is no live Jev existing-span selector. The local structured-field pilot copies an existing value without generating one; it is not a Jev experiment. | A |
| J06 | Implemented | Local probabilities/confidence are null; quality is unknown and coverage is not presented as calibrated correctness. No calibration claim is made. | A/U |
| J07 | Implemented | Noul has no confidence field and is disabled/null; local Score is labeled reference coverage, separate from official measurements. | A/U |
| J08 | Implemented | Each review call accepts exactly one question, so no answer in that call can consume another same-call answer. Multi-call dependency orchestration remains outside this slice. | A |
| J09 | Partial | Decision hashes include referenced state and question/schema/policy versions. There is no live model cache or calibration registry whose invalidation has been demonstrated. | A |
| J10 | Partial | Provider-neutral interface supports local rules and explicit disabled/Jev-off responses. Structured-output LLM and enabled Jev adapters are absent. | A |
| J11 | Implemented | Task/source text cannot change schema, allow tools, publish evidence or grant authority; unknown fields and policy overrides fail. No semantic provider owns execution. | A/F |
| J12 | Partial | No provider payload is sent; fixed public metadata is minimized and private content/credentials are not accepted by advisory schemas. Prohibited-field and telemetry tests for a real provider remain unimplemented. | A |
| J13 | Not implemented | This is a single-user loopback service with no tenant identity, tenant-scoped provider cache, or multi-tenant isolation tests. | A/F |
| J14 | Not implemented | No live provider retry/deadline controller exists. Finite candidate resource ceilings are not a tested provider retry budget. | A |
| J15 | Not implemented | No hosted-model calls or returned-model audit log exist. Null requested/returned models and explicit disabled state avoid inventing identity, but do not implement moving-alias replay evidence. | A |

## Routing and execution authority — 12 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| R01 | Partial | Candidate, tool, skill, privacy and resource denials are enforced on hypothetical inputs. There is no authenticated provider/model/region eligibility registry or execution authorization. | A |
| R02 | Partial | Missing required fields, undeclared capabilities and unknown references do not grant eligibility. The complete TaskProfile hard-requirement vocabulary and verification of caller declarations are absent. | A |
| R03 | Implemented | Proposals retain supplied model/version, reasoning, harness, tools, skills, memory, budget and verifier. They explicitly identify the configuration as caller-declared rather than verified deployment identity. | A |
| R04 | Implemented | Quality/transfer estimates remain unknown and no benchmark score becomes a deployment-success probability. Insufficient evidence abstains. | A/U |
| R05 | Partial | Empty skills provide a no-skill candidate and tools/skills must fit the supplied constraints. Trusted executable manifests, manifest hashes and measured skill relevance are not implemented. | A |
| R06 | Implemented | Advisory/review paths have no network client, executor, installation or publication path. Actual HTTP tests preserve source-service state and record zero calls. | A |
| R07 | Not implemented | Proposal hashes and 15-minute expiry are informational; there is no approval object bound to an executable action/state/configuration or approval-consumption gate. | A |
| R08 | Partial | Caller-estimated USD ceilings, exact decimal comparison, basis and unmeasured exclusions are visible. Measured all-in router/model/tool/retry/verifier/infrastructure/human costs are absent. | A |
| R09 | Partial | Recovery advice cannot exceed the caller's supplied remaining ceilings and requires a positive duration. Original task deadlines, attempt lineage and bounded executor recovery are not implemented. | A |
| R10 | Implemented | All supplied candidates receive eligibility and reason codes; resource trade-offs expose alternatives and abstain instead of selecting an arbitrary winner. | A/U |
| R11 | Implemented | No measured alternative outcomes, routing regret or savings are invented. Only declared resources and unknown quality are reported. | A |
| R12 | Not implemented | There is no promoted-policy registry, tested last-good policy rollback or durable routing audit history. Atomic source-file replacement is a different mechanism. | A/F |

## Experiments and recursive improvement — 12 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| V01 | Not implemented | No grouped development/calibration/locked-test corpus or near-duplicate split-leakage evaluation exists. Unit fixtures are not that corpus. | A/R |
| V02 | Not implemented | No independently locked experimental evaluator, protected acceptance thresholds or gold-label system exists. | A |
| V03 | Partial | Publisher claims, external findings, imported metadata and local derived proposals remain distinct. Human-gold/model-pseudo-label experimental provenance is not implemented. | A/R |
| V04 | Not implemented | No matched rules/structured-model/Jev/reference or skill/no-skill experiment with equal budgets was run. | A |
| V05 | Not implemented | No clustered statistical intervals, paired task outcomes or repeated-run analysis exists. | A |
| V06 | Partial | Operational source/provider failures are preserved instead of silently becoming negative semantics or new scores. A complete experimental outcome denominator is absent. | A/F |
| V07 | Not implemented | False-support risk, selective risk versus coverage and calibrated abstention have not been measured. | A |
| V08 | Not implemented | No verified executed benchmark/workflow outcome evaluation exists. Browser completion and component unit tests are not task-quality evidence. | A/U |
| V09 | Not implemented | No savings claim supported by actual all-in cost, held-out quality and uncertainty is available. Pricing rates and local arithmetic are not such an experiment. | A/F |
| V10 | Not implemented | No independent promotion/approval subsystem exists. Absence of a promotion path is not a tested promotion-separation process. | A |
| V11 | Not implemented | No daily recursive-improvement loop or measured no-change/promotion decision workflow was introduced. | A |
| V12 | Not implemented | No model-routing canary, production cancellation/kill switch or tested policy rollback is deployed. Source monitor stop is not a routing canary control. | F |

## Product, API and operations — 16 criteria

| ID | State | Current behavior, remaining gap | Evidence |
| --- | --- | --- | --- |
| P01 | Not implemented | No OpenAPI export and generated TypeScript synchronization pipeline exists in this checkout. Runtime validators and a contract/example endpoint are present but are not generated contract consistency. | A/G |
| P02 | Implemented | Current unit/data checks, preserved original identities and the 244-case browser union cover existing and new workspaces, legacy navigation and scenarios. Failed old fixture/selector assumptions and the actual source-link height issue were corrected; affected files passed recovery. This is bounded regression coverage, not universal client compatibility. | G/P/U |
| P03 | Partial | New advisory paths are read-only and cannot activate execution. A general production/preview read-only feature flag that disables source-cache/monitor mutations is not implemented. | A/F |
| P04 | Not implemented | Browser preferences and source status persist, but operator approvals/audit decisions have no transactional reindex/rebuild persistence or rollback system. | F/P |
| P05 | Partial | Process status, per-source errors, retained last-success times and 24-hour price staleness are distinct; unavailable advisory catalogs return 503. Dedicated liveness/readiness/evidence-health gates are not complete. | A/F |
| P06 | Partial | The local event stream reserves cursors on disk. Completed refreshes persist the final cursor and source states together. After interruption, reconnecting clients can advance over a cursor gap. The last 250 event bodies are held in memory. Clients can read the current state on reconnect. | F |
| P07 | Implemented | Count and identity tests cover original catalog, score cells/configurations, source mappings, research records and review applicability. Bounded Pulse previews expose their limited display while full registry counts remain available. | D/R/F/P/G |
| P08 | Partial | Real score/review ledgers remain separate from test fixtures and labeled scenario assumptions. A complete REAL/SYN scenario-store isolation contract across every future experiment/export is not implemented. | A/D/P |
| P09 | Implemented | Core review/advice controls, keyboard/history and mobile portrait at 320–1920 px passed. Screenshot-discovered directory compression and hover contrast were corrected and the 18-review rerun passed strengthened containment/contrast assertions. No physical phone was tested. | U/P |
| P10 | Implemented | Production functional tests used reduced motion across six widths; final readability/containment assertions passed after the CSS corrections. Physical GPU/device paths remain outside this receipt. | U/P |
| P11 | Implemented | Pulse exact-cell/session URL and native history workflows pass; final production review tests verify URL filters, selections, native history and rejection of delayed stale responses. | P/U |
| P12 | Partial | Missing scores, research-only records, stale prices, disabled providers, invalid identities and backend failures have explicit states; final focused UI race/error cases pass. The full disputed/superseded review lifecycle remains incomplete. | A/R/F/U |
| P13 | Not yet verified | A measured server asset-burst regression exists. A complete current baseline/post-change UI performance report with documented device/data scope has not been produced; test duration is not a performance guarantee. | F; `tests/test_source_service.py` |
| P14 | Implemented | Fixed IDs, public-address DNS checks, pinned connections, redirect restrictions, byte/time caps, loopback/origin boundaries and no execution of fetched source code are implemented and tested for the local service. This is not a universal deployed security certification. | F/A/G |
| P15 | Partial | Registry versions, source job/event IDs, decision hashes and question versions are retained without provider credentials or sensitive page bodies in advisory payloads. Durable correlated decision traces and live-provider telemetry/minimization remain absent. | A/F |
| P16 | Implemented | Real browser/Computer Use work occurred, and all 244 distinct browser cases have passing receipts across the final partitions and recovery runs. The 18-review rerun includes screenshot-driven style regressions. Builds are not substituted for browser evidence; this does not certify every possible state/device. | U/P/G |

## Safe local workflow and remaining gates

No confirmed unresolved blocker remains for the tested **local evidence browsing → scoped review → hypothetical advice/export** workflow: the 30 advisory/HTTP checks pass, provider calls stay disabled, and missing/corrupt evidence produces a useful 503 instead of a dropped connection. Browser and screenshot findings were corrected, all 18 review cases passed the stronger style checks, and the broader production/recovery runs now provide passing receipts for all 244 distinct cases. The final build passed. These results close the identified local UI/backend acceptance issues; they do not complete the research/deployment requirements below. See [the final validation report](VALIDATION_2026-09-20.md) for run boundaries and artifacts.

These limitations prevent broader claims and must remain visible:

1. The latest “The frontier. In motion.” HTML/video attachment is still unavailable. The implemented fidelity target is the recovered Pulse edition, with intentional data/integration changes.
2. Fetch/monitor detects source-byte changes and updates **supported official pricing adapters**. It does not automatically normalize every changed benchmark leaderboard, audit every benchmark, or acquire model weights. “All data updates in real time” is not delivered.
3. Live source history is a bounded operational cache; it is not the research brief's immutable acquisition/supersession ledger. Do not rely on it as a complete historical audit store.
4. The six advisory policies use caller declarations and resource ceilings. They are useful for review, not a calibrated model selector, trusted skill executor, or permission-granting control plane.
5. Paid semantic pilots, locked evaluation, live Jev, multi-tenant isolation, approval binding, promotion/canary/rollback and measured cost-quality improvements remain separate future work. They must not be enabled or advertised on the strength of local UI/unit tests.

The research pilot stages E1–E4 were **not run**. E0 is partially fulfilled by repository inspection and the existing-script verification receipt; the unavailable historical OpenAPI generators cannot be claimed passed. No paid-provider budget, deployment authorization or external executor was inferred from the research package.
