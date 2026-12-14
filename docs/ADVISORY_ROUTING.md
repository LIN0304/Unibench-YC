# Local advisory routing and semantic review

Status: implemented local, read-only prototype. Policy: `local-advisory/1`.

This slice adds six bounded proposal policies and two deterministic review pilots. It does **not** execute a benchmark, acquire a source, install a skill, dispatch a model, publish a review, change registered permissions, or call Jev. All API responses explicitly report `authorityGranted: false`, `executionPerformed: false`, and zero external calls. `approvedCandidateIds` means a **hypothetical caller-supplied constraint**, not an authenticated control-plane allowlist.

## Architecture decision

The current repository uses a dependency-light Rust loopback HTTP server (`crates/unibench/src/backend/server.rs`), not the FastAPI/Pydantic infrastructure suggested as historical context in the research package. Keep the advisory implementation in one module, `crates/unibench/src/backend/advisory.rs`, behind the existing HTTP origin, body-size and error boundaries. The server owns HTTP; the module owns validation, evidence projection, deterministic eligibility and proposal construction. No database migration, SDK, credential lookup, network client, event loop, or provider dependency is introduced.

A live provider may eventually be added as another adapter, but provider output must pass an independent response validator (`validate_provider_response`). Providers cannot alter routing policy or execute the proposal. The current adapters are the local-rules adapter (`local_rules`) and the disabled adapter (`disabled_response`); selecting `jev` uses the disabled adapter, even if unrelated environment credentials exist.

This choice preserves working offline behavior and makes the distinction between source facts, metadata hints, resource estimates and execution authority testable. Its limitation is intentional: no calibrated semantic correctness, deployment success estimate, autonomous recovery, or real routing optimization is demonstrated.

## Evidence contract

`load_evidence_catalog(root)` reads only fixed repository paths:

| Source | Allowed reference IDs | Interpretation |
| --- | --- | --- |
| `data/scores/*.json` | Exact source IDs and observation IDs | Publisher-reported values and original conditions; null remains missing. |
| `data/reviews/research-seeds.json` | Original `records[].id` | Imported research metadata. Falls back to the recovered `research/benchmark-upgrade/BENCHMARK_REGISTRY.json` only if the copied seed file is absent. |
| `data/reviews/epoch-reviews.json` | Exact `reviews[].id` | Dated review findings with their exact applicability mappings. |

The current catalog contains 2,022 observations, 18 score sources, 190 research records, and 15 review findings. These are four distinct kinds. Research metadata is never converted into a score. Duplicate conflicting IDs fail closed. Client-supplied evidence bodies or file paths are not accepted.

Each projected reference retains source URL, scope, recorded dates, hash and origin. Research hashes identify the **normalized imported research record**, with `contentHashBasis: normalized-research-record`, `checkedAtOrigin: imported-research-metadata` and the package/file paths. They do not attest a newly captured external page. Score and review hashes identify retained captured source bytes. Loading this catalog does not re-fetch or re-hash external pages, and does not establish present-day freshness.

A model-configuration proposal requires numeric observations for the **exact** supplied `modelId`. Name similarity, aliases and missing values cannot satisfy that check. This does not establish a match between the caller's entire harness/reasoning/tool bundle and a published evaluation. The configuration remains explicitly caller-declared and the quality estimate remains unknown.

## HTTP integration

- `GET /api/advisory/contracts`: policy version, six router descriptions and capability requirements, bounds, typed result descriptions, two question definitions, and complete example requests.
- `POST /api/advisory/propose`: validates the task, candidates and hypothetical policy; returns exclusions, evidence, alternatives and a review candidate or abstention.
- `POST /api/advisory/review`: runs one deterministic metadata/field-comparison pilot, or returns a disabled-provider record.

Use `application/json`. Unknown fields, duplicate identities, nonfinite numbers, negative budgets, boolean-as-number budgets, unbounded integers and malformed nested structures return input-validation errors. They are separate from a valid request with no eligible candidate. No sensitive page bodies or credentials are part of this contract. Missing, unreadable or malformed repository catalogs return an `AdvisoryEvidenceUnavailable` error and must produce HTTP 503; they are not caller-validation errors or semantic negatives.

Programmatic example, from a crate that depends on `unibench`:

```rust
use std::path::Path;
use unibench::backend::advisory::{example_request, load_evidence_catalog, propose};
use unibench::py::json::Value;

let catalog = load_evidence_catalog(Path::new("."))?;
let proposal = propose(&example_request("weirdml-v2"), Some(&catalog), None)?;
assert_eq!(proposal.get("executionPerformed"), Some(&Value::Bool(false)));
```

`example_request()` is the canonical complete input fixture also served in the contract endpoint. Inputs contain:

- `task`: ID, bounded goal text, privacy, explicitly required capabilities and exact evidence IDs.
- `policy`: hypothetical candidate IDs, allowed tools/skills, remote-processing permission, maximum USD cost, duration, calls and minimum reference count.
- `candidates`: ID/label, supported routers, declared capabilities, evidence IDs and complete `system`.
- `system`: exact supplied model ID/version, reasoning, harness, tools, skills, memory mode/scope, resource ceilings, runtime verifier and processing location.

Capabilities are declared metadata, never inferred from benchmark scores or task prose. Goal text is data and cannot override policy. Confidential tasks always exclude remote processing or remote memory. All tools and skills must be subsets of the hypothetical allowed sets. Unknown task/candidate references exclude the candidate; a minimum of one usable reference is required even if the caller supplies zero.

## Six router policies

| Router | Required declared capability | Additional boundary |
| --- | --- | --- |
| `ingestion` | `source-acquisition` | Proposes a source/adapter candidate only. Existing access and fetch policy remain independently required. |
| `evidence-review` | `provenance-review` | Requires a verifier; cannot publish or certify evidence. |
| `skill` | `task-skill` | Only the declared allowed skill set; empty skills is an explicit no-skill baseline. No skill installation or effectiveness claim. |
| `model-config` | `model-execution` | Requires a verifier and exact-model numeric references. No cross-benchmark mean or predicted task quality. |
| `workflow` | `workflow-planning` | Requires a verifier and positive finite duration bound. No workflow starts. |
| `recovery` | `failure-recovery` | Requires a verifier and positive finite duration bound. The supplied budget is treated as remaining budget and is never reset. |

Every candidate must cover all task reference IDs and required capabilities. Eligibility is the conjunction of deterministic checks. No good score or semantic answer overrides a denial.

The local selection rule exposes resource trade-offs. A single non-dominated eligible candidate on **declared** cost, duration and call ceilings may be proposed for review. If multiple candidates remain, the response abstains and exposes the Pareto alternatives. Equal resource tuples also require review. These numbers are caller estimates/ceilings, not rate-card calculations, actual costs, p50/p95 latency or independently measured utility. Currency comparisons use decimal conversion, with no floating-point accumulation.

Responses include the exact candidate configuration, all exclusions/reasons, referenced evidence, a content-derived decision/state identity, policy version, unknown quality estimate, approval boundary, fallback and a 15-minute expiry. Recompute when any referenced input or evidence changes. The hash includes referenced records that caused exclusions as well as usable records; unrelated catalog changes do not change it. Creation/expiry timestamps are separate from the deterministic decision hash. Records are returned to the caller; this slice does not persist an append-only routing audit log.

## Choice, Score and Noul semantics

The terminology follows the official TypeSafe documentation. [Choice](https://docs.typesafe.ai/primitives/choice) uses explicit options. [Score](https://docs.typesafe.ai/primitives/score) uses ordered criteria and may return a distribution-weighted value. [Noul](https://docs.typesafe.ai/primitives/noul) is a binary probability and does not have a separate confidence field. Choice/Score confidence is not a calibrated probability of being correct; see the [confidence documentation](https://docs.typesafe.ai/confidence).

The local outputs deliberately do not pretend to be Jev responses:

- `proposal.type: choice` selects an eligible review candidate or null. Probabilities and confidence are null.
- Each evaluation's `score` is a transparent 0–3 **reference-coverage rubric**, version `reference-coverage/1`. It is not model performance or a source observation. Probabilities and confidence are null.
- Each evaluation's `noul` is disabled with value null. It contains **no confidence field**. The separate `eligible` boolean is deterministic policy output, not a calibrated Noul probability.

There have been no Jev calls, paid experiments or calibration runs. A future live adapter needs provider-specific distribution/schema validation, independent task-specific evaluation, privacy minimization, explicitly authorized bounded spend, deadline/retry controls and recorded outcomes. Presence of an API key alone must not activate it.

## First two review pilots

`semantic_review(request, evidence_catalog=...)` accepts:

```json
{
  "schemaVersion": 1,
  "provider": "local-rules",
  "question": "document_kind",
  "evidenceId": "weirdml-v2"
}
```

The document-kind pilot applies versioned rules to known metadata roles. Exact score-source records produce `result_page`; review records produce `commentary`; explicit implementation-documentation roles produce `methodology`. Combined roles such as `maintainer_page_or_original_paper` abstain because the local baseline cannot determine the document type. It does not inspect page text. The output taxonomy also supports explicit benchmark paper/report, announcement, unrelated and insufficient-evidence options.

The claim-support pilot is restricted to **one exact structured field assertion**:

```json
{
  "schemaVersion": 1,
  "provider": "local-rules",
  "question": "claim_support",
  "evidenceId": "weirdml-v2",
  "claim": {
    "subjectId": "weirdml-v2",
    "field": "scope",
    "expectedValue": "2"
  }
}
```

Permitted fields are `value`, `displayValue`, `scope`, `verdict`, `modelId`, `benchmarkId`, `evidenceStatus`, and `scoreImportStatus`. The subject must equal the evidence ID. Unknown/missing fields return insufficient evidence, not zero. The result copies the original value and its structured record/field pointer, provenance and scope. Equality means the assertion matches that exact repository record; it does not certify the external benchmark. Boolean values cannot masquerade as numeric scores.

For a `verdict` assertion, `claim.targetRecordId` is required and must have a recorded `appliesToRecord: true` mapping with relation `exact-version` or `same-benchmark`. An Epoch finding for WeirdML v2 does not apply to WeirdML v3. Free-text semantic claims, generated official values and cross-record inferences are outside this baseline.

`provider: jev` or `disabled` returns status `disabled`, `answers: null`, and an operational reason. A disabled/timeout/rate-limit/error is never converted into a negative semantic answer or zero confidence. `validate_provider_response()` distinguishes `ok`, `abstain`, `disabled`, `timeout`, `rate_limited`, `provider_error`, `invalid_response`, and `budget_exhausted`, rejects option/schema errors and rejects invented probability payloads in this local interface. A future provider wire adapter requires its own validated distribution contract.

## Validation and limits

Run:

```text
cargo test -p unibench --test advisory
```

The focused suite currently contains 24 tests and tests all six routers, malformed and 1,000-digit budgets, exact identity/missingness, policy and privacy denials, no-authority behavior, Pareto ambiguity, expiry, deterministic evidence hashing, prompt text as data, semantic provider failure distinctions and review-version non-inheritance. HTTP and browser integration are tested separately by the integrating workstream.

Still outside this implemented slice: actual source-adapter availability proofs, reviewed executable skill manifests, calibrated task-transfer or quality floors, measured costs/latency, full privacy/provider/region policy, failure-trace diagnosis, real workflow execution, durable decision audit storage, offline paired routing evaluation, promotion, and live Jev. The local prototype must not be described as a production router or an empirically optimal model selector.
