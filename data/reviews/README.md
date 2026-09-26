# Benchmark review overlay

This layer preserves the original 190-record research package separately from the 527-record benchmark catalog and the measured score snapshot. `research-seeds.json` is an exact byte copy of `research/benchmark-upgrade/BENCHMARK_REGISTRY.json`; its original research, implementation, license, activation, and reproduction statuses remain unchanged. Importing a research seed does not execute a benchmark, validate a capability mapping, implement an adapter, or import a model score.

`epoch-reviews.json` contains 15 dated review findings independently checked against Epoch AI's primary catalog and 13 individual review pages. The other two findings, CritPt and FrontierCode, are explicit “Not enough info” catalog entries without a linked individual review. They must not be confused with an absent review.

The capture directory includes all 16 HTTP 200 responses (catalog, methodology, overview, and 13 reviews), response metadata, retrieval timestamps, and SHA-256 hashes. Retrieval used the repository's bounded HTTPS fetcher with only `epoch.ai` allowed. The capture date reflects source retrieval, while each review retains its original publication date. Retrieval alone does not independently reproduce Epoch's audit.

## Applicability

Every mapping has an explicit relation, explanation, and applicability flag. Only `exact-version` and `same-benchmark` mappings can apply a verdict. A related family, different version, implementation variant, or unresolved version remains context only. There is no fuzzy name matching, inherited family verdict, or inference from “Verified” in a dataset's name.

The seven current safe catalog matches are B0007 (SWE-Bench Pro public), B0010 (original HLE Full), B0125 (Terminal-Bench 4.0.0), B0128 (DeepSWE v1.1), B0154 (HealthBench Professional), B0392 (BFCL v4), and B0394 (SWE-bench Verified). Other catalog relationships are explicitly non-applicable. In particular, WeirdML v2 does not certify v3, HLE does not determine HLE-Verified, the public SWE-Bench Pro audit does not cover private tasks, and unversioned ExploitBench and PostTrainBench catalog entries are not silently pinned to reviewed versions.

Review verdicts describe the reviewed benchmark scope. They are not UniBench certifications, model capabilities, or multipliers for raw scores. The 20% default rubric threshold is a review rule, not an error correction formula. All reviewer summaries are attributed to Epoch AI; full evidence remains linked at its original URLs.

## Updating

Source monitoring may detect content changes at fixed primary URLs. A changed page requires a new dated capture and scope review before the normalized verdict or mappings change. Preserve prior raw captures and review dates. Do not update a historical review date merely because its source was fetched again. Add a new version-specific review when appropriate, and leave unmapped or ambiguous identities unresolved.

`research-sources.json` activates only three independently captured maintainer pages for fixed-source monitoring: WeirdML v2, WeirdML v3, and CUA-bench. Their captures and hashes are in the separate `research-discovery-manifest.json`. The current WeirdML page confirms v3 while the archive identifies v2. CUA-bench's source displays its 2026-09-18 update. These page checks do not import any leaderboard values or establish independent review verdicts. All 190 original research statuses remain intact. The capture folder uses the local 2026-09-20 date; precise retrieval timestamps are recorded in UTC.

Run `npx vitest run tests/benchmarkReviews.test.ts` to verify source hashes, original-package preservation, primary-text support, mapping integrity, version boundaries, and unknown/unreviewed behavior.
