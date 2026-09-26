# Review data and advisory audit — 2026-09-20

This second pass examined the new review overlay, its links to the existing catalog, the actual retained primary pages, and the read-only advisory implementation. It did not rerun the underlying benchmarks or independently reproduce Epoch's task audits. It does not certify every external source in the 527-record catalog.

## Findings and fixes

**Advisory provenance ambiguity — fixed and checked.** Imported research records previously exposed a normalized-record digest next to an external page URL and the package's claimed research date without saying what had actually been hashed or checked. This could be mistaken for a captured-page digest. The advisory owner added `contentHashBasis`, `provenanceSourcePath`, `researchPackagePath`, `checkedAtOrigin`, and `sourceUrlRole`. Research metadata is now explicitly distinct from captured-source bytes. Structured field proofs carry the same qualifiers. A direct probe of the final loader confirmed these fields for WeirdML v3 and the captured-byte basis for its related v2 review.

**Unmapped catalog navigation — reported to the UI owners.** An inspector link containing `catalog=B0003` could open the first research record, CUA-bench, without explaining that there was no curated identity match. Related-version links could also lose the originating catalog ID. The workspace owner added a visible unmatched-catalog explanation and no-verdict-transfer text; the root owner is responsible for preserving catalog context from the inspector. Browser verification of these navigation changes belongs to the UI test run, not this data audit.

**Named review scopes — corrected by the UI owner.** Prefixing every scope with `v` produced misleading labels for named subsets such as Verified and Professional. The review header now uses the benchmark's full name and the separate scope field without inventing a version prefix.

## Source and identity checks

The imported research package remains an exact byte copy containing 190 records. Its original source-retrieval, license, implementation, activation, reproduction, and capability-mapping statuses are retained. Only three independently captured maintainer pages are registered as research sources for monitoring. That monitoring does not activate an evaluation adapter or import a score.

The Epoch overlay contains 15 dated findings: four Verified, nine Flawed, and two explicit insufficient-information entries. Thirteen findings have individual review pages; CritPt and FrontierCode are catalog-only findings with no published version pin. Their absence of a detailed review is not reinterpreted as Flawed. Captured headings, verdict text, review dates, URLs, and byte hashes support the normalized records.

All 38 links to existing catalog IDs have explicit relationship types. Seven are applicable identity matches; 31 are related context only. Applicability is restricted to curated exact-version or same-benchmark mappings. There is no fuzzy-name or family-level verdict inheritance. Important boundaries include:

| Reviewed scope | Scope that does not inherit the verdict |
| --- | --- |
| WeirdML v2 | WeirdML v3 |
| Terminal-Bench 4.0.0 | Versions 2.0, 2.1, 3.0, Science, and provider variants |
| Original HLE | HLE-Verified and unverified implementation/subset matches |
| SWE-bench Verified | Other subsets and scaffold-specific records |
| SWE-Bench Pro public set | Private and held-out tasks |
| SimpleQA Verified | Original SimpleQA or a combined Inspect entry |
| ExploitBench v0.1 | Unversioned catalog entries, implementation ports, and the internal June–August 2026 set |
| PostTrainBench v1.1 | Unversioned catalog entries and PostTrainBench Lite |

The independent review status is separate from existing source-retrieval labels. The catalog continues to display Page retrieved, Search indexed, Source linked, or Report only. The inspector explicitly states that a source check and a benchmark audit are different.

## Retained-page inspection

The [WeirdML v2 archive](https://htihle.github.io/weirdml_v2.html) describes 17 tasks and best-of-five iteration accuracy. The [current WeirdML page](https://htihle.github.io/weirdml.html) identifies v3, 11 agentic tasks, and a combined progress metric with 80% trajectory-area contribution and 20% final-value contribution. Its effective scores are not raw accuracy. These are distinct evaluation designs, not interchangeable versions of one score column. The v2 Epoch verdict remains related context when v3 is selected.

The [CUA-bench maintainer page](https://www.vals.ai/benchmarks/cua_bench) identifies its September 18 update, six commercial games, three undisclosed game identities, a three-hour budget per game, and pixel/keyboard/mouse interaction. It cautions that its public/held-out comparison has one trial per cell. The imported record does not claim browser-only coverage, robotics transfer, reproduced results, or an independent review verdict.

The 19 retained HTML captures have matching SHA-256 metadata: 16 Epoch pages and three maintainer pages. Their directory uses the local September 20 date; acquisition timestamps remain the actual September 19 UTC times. Review publication dates remain unchanged. The original research package's description of an earlier cached v2 response is preserved as package history; the newly captured current maintainer page independently confirms v3.

## Advisory claims and authority

The advisory catalog keeps 2,022 reported observations, 18 score-source records, 190 research records, and 15 scoped review findings as different evidence kinds. Numeric observations retain their original model identity, value, display value, conditions, date, and source. Research metadata has no numeric score value.

The proposal path checks caller-declared constraints and reference coverage. Its 0–3 rubric is explicitly not a performance score, probability, confidence estimate, or quality floor. Resource comparison uses declared budget ceilings; it does not infer provider usage or deployment success. Configuration identity is retained as supplied, with an explicit warning that it is not a verified deployment configuration. Jev remains disabled and no provider requests are made.

Structured claim support compares an explicit field with an exact repository record. It does not understand free-text claims. A verdict assertion requires an applicable mapping to the specified target research record. Direct probes confirmed that the v2 assertion is supported, the same assertion targeting v3 abstains, and research-only metadata is rejected as numeric evidence for model configuration. All probe results preserved `authorityGranted=false`, `executionPerformed=false`, and zero external calls. No review verdict is used to reweight a reported score.

## Validation and remaining limits

`npx vitest run tests/benchmarkReviews.test.ts` passes all 13 tests, including two new primary-page regressions and stronger review-title/source matching. Separate direct Python probes checked final advisory provenance, exact review scope, metadata-only rejection, and no-execution boundaries. The earlier 31 source-service tests were not repeated because this audit did not change that implementation.

This is a bounded verification of the new integration. The original 190 source-retrieval claims were not all independently re-fetched; source URLs and statuses remain research provenance. A successful fetch does not reproduce a benchmark, validate transfer to a workload, or establish that an external page is unchanged indefinitely. Changed review pages still require a new dated scope review before normalized verdicts or applicability mappings are updated.
