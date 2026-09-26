Library
/
ONTOLOGY_AND_ROUTING_SPEC.md
Ontology, authority and routing contracts

Status: proposed implementation contract, not existing code. Reconcile with the current repository before implementation. The accompanying registry is a research seed, not a production ontology export.

1. Three planes
Plane	Owns	Must not own
Evidence plane	Sources, immutable snapshots, extracted observations, versions, scoped reviews	Model-generated replacements for source facts
Decision plane	Typed task features, semantic annotations, candidate retrieval, route proposals	Permissions, canonical publication or unverifiable certifications
Control plane	Eligibility, authorization, budgets, approvals, promotion and rollback	Hidden model-owned changes to its own rules

An external executor can consume an authorized handoff. Its tools, credentials and environment are not automatically made available to the semantic sidecar. Outcomes flow back through an independent verification interface.

2. Identity model

The minimum comparable measurement is not (model_name, benchmark_name, score).

It is:

ScoreObservation
  -> BenchmarkVersion -> BenchmarkFamily
  -> DatasetSplit / task subset
  -> EvaluationImplementation + scorer revision
  -> EvaluationProtocol
  -> CandidateSystem
  -> MetricDefinition
  -> SourceSnapshot + EvidenceSpan

CandidateSystem includes the model, its known revision or moving alias, reasoning effort, harness, tools, permissions, skills, memory and budget settings. The benchmark’s grading protocol remains separately versioned even where a CandidateSystem includes a runtime verifier.

Do not infer a missing version from the latest release. Use an explicit unresolved identity and keep it out of strict comparison cohorts. A time window alone is not sufficient to prove two observations used the same protocol.

Core entities and invariants
Entity	Required meaning	Invariant
Source	Identified publisher endpoint and access policy	Host appearance alone cannot establish ownership
SourceSnapshot	Immutable authorized bytes or a documented retained representation	Content hash describes those exact retained bytes
AcquisitionEvent	One fetch attempt/check, including channel and timestamps	Identical bytes can have multiple acquisition events
EvidenceSpan	Exact location in a retained representation	A claim cannot point to a nonexistent span
Claim	A scoped assertion and its origin	Publisher claim is not automatically validated fact
BenchmarkFamily	Version lineage, not a measurement	No family-level score without an explicit aggregate definition
BenchmarkVersion	Release and task/scoring scope	Audits do not transfer from ancestors automatically
DatasetSplit	Specific tasks and evaluator/agent visibility	Hidden answers cannot enter agent-visible assets
EvaluationImplementation	One implementation by one evaluator	A replication may differ from the original protocol
EvaluationProtocol	Conditions under which measurements were produced	Changes can invalidate comparability
MetricDefinition	Unit, direction, statistic, bounds and denominator semantics	“Percent” does not imply two metrics are the same
CandidateSystem	Full evaluated system configuration	Display-name identity is insufficient
ScoreObservation	Native value and supporting evidence	Missing is not zero; inferred is not observed
ReviewFinding	Attributed, dated, scoped assessment	Review target and applicable scope are explicit
CapabilityMapping	A claim or validated relation about a capability	Ontology association is not empirical transfer evidence
AggregateIndex	Defined combination and dependencies	Components must not be double-counted as independent evidence
TaskProfile	Task requirements with declared/inferred/missing fields	Inference cannot grant a permission
QuestionSpec	Versioned semantic decision instructions and criterion set	Changing it invalidates associated calibration applicability
DecisionRecord	Immutable provider output plus operational status	Provider failure is not a semantic negative
RouteProposal	Suggested configuration/workflow and alternatives	Proposal is not authorization
VerifiedOutcome	Independent test/adjudication result	Model consensus stays separately labeled
PromotionDecision	Versioned acceptance decision by an authorized actor	The candidate cannot approve its own promotion
Typed relationships

Examples:

BenchmarkVersion --VERSION_OF--> BenchmarkFamily
EvaluationImplementation --IMPLEMENTS--> BenchmarkVersion
ScoreObservation --MEASURED_ON--> BenchmarkVersion
ScoreObservation --USES_SPLIT--> DatasetSplit
ScoreObservation --USES_PROTOCOL--> EvaluationProtocol
ScoreObservation --USES_SYSTEM--> CandidateSystem
ScoreObservation --EXTRACTED_FROM--> EvidenceSpan
EvidenceSpan --PART_OF--> SourceSnapshot
ReviewFinding --REVIEWS--> BenchmarkVersion | EvaluationImplementation | Protocol
ReviewFinding --SUPPORTED_BY--> EvidenceSpan
CapabilityMapping --SUPPORTED_BY--> Claim | ExperimentManifest
AggregateIndex --CONTAINS_COMPONENT--> BenchmarkVersion | AggregateIndex
RouteProposal --SUPPORTED_BY--> ScoreObservation | VerifiedOutcome
RouteProposal --PROPOSED_BY--> DecisionRecord | DeterministicPolicyRun
AuthorizedHandoff --AUTHORIZED_BY--> PolicyDecision
VerifiedOutcome --VERIFIED_BY--> VerifierRun | HumanAdjudication
PromotionDecision --SUPPORTED_BY--> ExperimentManifest

Implementation should enumerate allowed endpoint pairs rather than allowing arbitrary untyped graph edges. Require acyclic DERIVED_FROM and index-dependency relations where appropriate. Use a relational projection with foreign keys and indexes first; a graph visualization does not require a graph database.

3. Source observation versus inference

Use distinct tagged records, not one mutable object whose provenance gets lost:

// Proposed domain contracts, not claims about current repository APIs.
type Origin =
  | "source_observation"
  | "publisher_claim"
  | "reviewer_finding"
  | "model_inference"
  | "derived_estimate"
  | "synthetic_fixture"
  | "independently_verified_outcome";

type MissingReason =
  | "not_published" | "not_fetched" | "not_parsed"
  | "ambiguous" | "access_restricted" | "source_failed"
  | "not_applicable" | "not_measured";

type Datum<T> =
  | { state: "known"; value: T; origin: Origin; evidenceIds: string[] }
  | { state: "unknown"; reason: MissingReason; evidenceIds: string[] };

Do not permit a frontend transform to change unknown to {known: 0}. Derived estimates need a method/version and their own provenance. Synthetic fixtures need a separate storage/query scenario, not merely a label on a real table.

A scalar with a confidence field is not automatically a probability. Probability objects should identify the predicted event, label space, calibration method/version, applicable population and validation evidence—or explicitly say calibration is unavailable.

4. Review applicability

A review targets an exact scope. Applicability is a separate decision:

review target matches exact version/implementation/protocol -> applicable
review names a family, but target version is unclear        -> scope_unknown
review targets an ancestor release                          -> not_inherited
review has been revised or withdrawn                        -> superseded
same release, conflicting reviewer findings                 -> disputed
no review                                                   -> unreviewed

The UI may show “Epoch: Verified, v2, reviewed 2026-08-10.” It must not show “UniBench certified” or apply the badge to v3.

Operational policy can exclude a score for a specified concern without deleting it. This supports historical analysis, multiple reviewer viewpoints and later corrections. Never erase an inconvenient finding to improve an aggregate.

5. Comparability contract

compare(a, b) returns:

type Comparability = {
  status: "comparable" | "partially_comparable" | "not_comparable" | "unknown";
  matchedDimensions: string[];
  mismatches: { field: string; left: unknown; right: unknown; reason: string }[];
  missingDimensions: string[];
  permittedOperations: ("side_by_side" | "native_delta" | "paired_test" | "aggregate")[];
  policyVersion: string;
  evidenceIds: string[];
};

Never permit a native delta merely because both values are percentages. Comparing pass@1 with best-of-five, a final score with a trajectory-area score, or a private split with a public split must return a mismatch unless a documented transformation is specifically justified. A transformation itself becomes a derived estimate, not an original observation.

A paired significance test requires paired outcome data and the correct unit of analysis; two leaderboard summaries are not enough. Source snapshots are selected coherently per scenario. Ranking movement is meaningful only within a stable comparison scope.

6. Decision provider contract

All providers implement the same domain interface. Their wire formats remain adapter-specific.

type DecisionStatus =
  | "ok" | "abstain" | "disabled" | "timeout" | "rate_limited"
  | "provider_error" | "invalid_response" | "budget_exhausted";

type DecisionRequest = {
  requestId: string;
  tenantId: string;
  stateRef: string;
  authorizedStateHash: string;
  questionSpecIds: string[];
  schemaVersion: string;
  privacyPolicyVersion: string;
  deadlineAt: string;
  maximumCost: Datum<{ amount: string; currency: string }>;
};

type DecisionRecord = {
  decisionId: string;
  requestId: string;
  status: DecisionStatus;
  provider: string;
  requestedModel: string | null;
  returnedModel: string | null;
  questionVersions: Record<string, string>;
  rawResponseRef: string | null; // only where retention policy permits
  answers: unknown | null;      // validate against exact question schemas
  operationalError: { code: string; retryable: boolean } | null;
  measuredLatencyMs: number;
  measuredCost: Datum<{ amount: string; currency: string }>;
  usageRef: string | null;
  origin: "model_inference" | "derived_estimate";
};

Use decimal-safe representations for currency, not accumulated binary floating point without a defined policy. Provider cost estimates and measured usage are different evidence types.

Jev’s Choice, Score and Noul have different documented semantics. Preserve full distributions where returned. A binary uncertainty near 0.5 is not a severity estimate. Do not infer or add a confidence field the API does not return. Check the actual SDK instead of assuming Pydantic serialization helpers exist.

7. Task and candidate contracts

TaskProfile fields:

identity: task_id, task_family, schema_version
requirements: capabilities, language, modality, output_artifact
context: token/input-size estimate, authorized evidence references
environment: required tools, environment interface, stateful/interactive regime
policy: data_classification, eligible_providers, permitted_regions, approvals
budget: maximum_money, deadline, maximum_steps, maximum_retries
quality: outcome_definition, verifier_type, acceptable_risk, quality_floor
features: source of each declared/inferred feature; unresolved requirements

Candidate eligibility is a deterministic conjunction over mandatory conditions. Each condition returns allowed, denied or unknown. Only known-allowed conditions satisfy a hard requirement. Record exclusions rather than removing them invisibly.

Never use inferred relevance, model confidence or benchmark rank to override a deny. A model cannot request a bigger budget by changing the task profile it inferred.

8. Routing optimization

A possible policy for a binary-success workload is:

[
\min_{c \in E(x)} \widehat{C}_{\mathrm{all-in}}(c,x)
]

subject to a validated quality floor and deadline condition. Here E(x) is the deterministic eligible set, not all models in the registry.

A lower confidence bound on deployment success can be used only when there is suitable outcome data, a defined statistical estimator and a justified target population. Jev confidence and public leaderboard scores are not substitutes. With no valid quality estimate, the policy must return an evidence-limited alternative or abstain; it cannot invent a lower bound.

Alternative policies can maximize verified rubric utility within a budget. Keep objective, trade-offs and acceptance thresholds versioned. Display a Pareto set when no single trade-off is specified. A recommendation can be useful without pretending it is globally optimal.

All-in cost includes decision overhead, model calls, tool execution, retries, verification and other measured/estimated costs with exclusions shown. For an interactive game or desktop task, track action latency separately from total episode duration.

RouteProposal output

Required fields:

Task/profile hash and declared/inferred requirements.

Policy and ontology versions.

Complete candidate configuration IDs, not only model names.

Eligible and excluded sets with reason codes.

Recommendation and bounded alternatives, or abstain.

Evidence references, freshness and applicability.

Quality/cost/latency estimates with origin and uncertainty, or explicit unknowns.

Required approval and expiry.

Retry/escalation/abort plan and remaining budget.

Shadow/active mode, with execution authority separate.

9. State machines
Source candidate
discovered -> identity_resolved -> access_reviewed -> snapshotted
 -> parsed -> quality_checked -> metadata_ready | evidence_ready
 -> activation_approved -> active

At each stage, blocked, failed, needs_review and superseded are distinct side states. HTTP success cannot skip parsing or quality gates. A metadata-ready source is a valid endpoint of the pipeline.

Semantic decision
requested -> state_authorized -> dispatched -> validated
 -> proposal_recorded -> policy_checked -> review_pending | advisory_complete

Provider errors terminate as operational errors. Retrying creates linked attempts under one bounded request; it does not erase the first error.

Routing / execution boundary
profiled -> eligible_candidates -> proposed -> policy_checked
 -> shadow_recorded
 OR -> approval_pending -> authorized_handoff -> externally_executed
 -> outcome_verified -> recorded

A shadow proposal cannot call an execution endpoint. An expired approval cannot authorize a later, different configuration or state hash.

Improvement
hypothesis -> candidate_patch -> local_tests -> development_eval
 -> locked_acceptance_eval -> approved_promotion -> canary -> monitored

Failure or lack of statistically adequate evidence returns to review or rejects the candidate. Rollback restores the last-good version and preserves the failed experiment. There is no “self-approved” edge.

10. Minimal vertical slice

The first slice should make one chain work end to end:

Ingest authorized WeirdML v2 and v3 metadata with distinct identities.

Attach the observed Epoch v2 finding only to v2.

Surface the fresh/cached homepage disagreement as acquisition provenance.

Produce a deterministic not_comparable result for v2/v3 headline metrics.

Run an optional semantic claim-support proposal in shadow mode over minimized evidence.

Record a route proposal that uses the correct ML-engineering evidence without claiming calibrated deployment success.

Show source, version, review scope, missingness and proposal in existing dashboard views.

Demonstrate provider-off and provider-timeout paths without losing ingested evidence.

Repeat with CUA-Bench to show that real-time action constraints and GUI/game environments cannot be silently treated as generic text completion.

11. Source references

The proposed architecture is our design, not a claim made by these sources. They support the specific benchmark/provider distinctions being handled:

WeirdML current page: https://htihle.github.io/weirdml.html

WeirdML v2: https://htihle.github.io/weirdml_v2.html

Epoch review catalog: https://epoch.ai/data/benchmark-reviews-documentation/included-benchmarks

CUA-Bench: https://www.vals.ai/benchmarks/cua_bench

SkillsBench: https://www.skillsbench.ai/

Vals SkillsBench: https://www.vals.ai/benchmarks/skillsbench

TypeSafe primitives: https://docs.typesafe.ai/primitives

TypeSafe confidence: https://docs.typesafe.ai/confidence

RouterBench: https://arxiv.org/abs/2403.12031

RouteLLM: https://arxiv.org/abs/2406.18665