Library
/
ACCEPTANCE_CRITERIA.md
Acceptance and evaluation gates

Status: required future tests. This package does not claim UniBench passed them. PACKAGE_VALIDATION.json checks the delivered research package only, not the application.

Every implementation run must produce a matrix with passed, failed, blocked or not_run, exact test command/artifact, software/configuration versions and known scope. Never mark an acceptance gate passed using only a mocked screenshot or an unexecuted test definition.

1. Evidence and identity
ID	Required test	Pass condition
E01	Snapshot-before-parse	A parser failure leaves the retained authorized bytes and acquisition metadata intact
E02	Identical-content refresh	A new check is recorded without rewriting the canonical immutable payload
E03	Invalid normalization	Failed hard gates prevent promotion and retain last-good evidence
E04	Missing versus zero	API, storage and UI preserve unknown values, including unknown sample sizes and costs
E05	Numeric evidence spans	Imported values are traceable to exact source spans and unit/context
E06	Title/version identity	WeirdML v2 and v3, Terminal-Bench 2.x/4.x cannot share versionless observations
E07	Same-name collision	Specific Real-SWE and the RealSWE paper are not silently merged
E08	Implementation isolation	Original SkillsBench and Vals results remain separate cohorts unless an explicit comparability policy supports a comparison
E09	Cached/fresh disagreement	Contradictory acquisitions preserve channel/time/content identity and documented source selection
E10	Closed task boundary	Private test/gold assets cannot enter agent-visible candidate data
E11	Metadata boundary	A metadata-only source cannot emit fabricated measured scores or task answers
E12	Dependency/double count	An index and its constituent/duplicate evidence cannot silently become independent aggregate inputs
E13	Historical correction	A correction supersedes evidence without deleting its lineage
E14	Graph integrity	Typed edges, required references and forbidden cycles validate correctly
2. Trust and comparison
ID	Required test	Pass condition
T01	Audit version scope	Epoch v2 review never appears as a v3 certification
T02	Unknown review	Unreviewed, insufficient information, disputed and flawed remain distinct
T03	Reviewer origin	External verdict is attributed; source-identity verification is not benchmark certification
T04	Metric mismatch	Pass@1, best-of-k and trajectory scores cannot produce a misleading native delta
T05	Budget/scorer mismatch	Incompatible protocols return explicit mismatch/unknown reasons
T06	Coherent ranking	Default leaderboard uses a coherent snapshot/cohort, not silent row-wise cherry-picking
T07	Missing scope	A missing mandatory comparison field prevents unsupported precision
T08	Aggregate sensitivity	Any derived index exposes transformations, weights, missingness and dependency treatment
T09	Transfer claims	Proposed capability edges are not labeled locally validated without relevant held-out outcomes
3. Decision provider and Jev
ID	Required test	Pass condition
J01	Provider disabled	Base ingestion and read-only UI still work with explicit disabled state
J02	Timeout/429/5xx	Operational failures do not become semantic negatives or zero probabilities
J03	Malformed response	Invalid options/distributions/ranges are rejected or explicitly repaired and logged
J04	Abstention	Missing evidence supports a semantic abstention distinct from provider failure
J05	Numeric selection	Jev can select only existing candidate spans; no fabricated value is promoted
J06	Confidence semantics	Distribution confidence is not displayed as calibrated correctness without calibration evidence
J07	Primitive semantics	Noul has no invented confidence field; Score is not used as an official benchmark measurement
J08	Question dependencies	Dependent questions cannot consume nonexistent answers from the same request
J09	Version invalidation	Changes to model/question/schema invalidate affected cache and calibration applicability
J10	Provider neutrality	Same task contract supports rules/baseline/Jev without application-specific branching everywhere
J11	Prompt injection	Source instructions cannot grant tools, publish claims or alter policy
J12	Secret/privacy minimization	Tests demonstrate prohibited fields never enter provider payloads or telemetry
J13	Tenant separation	Cache, traces and state references cannot expose another tenant’s data
J14	Bounded retries	Retry budget and total deadline cannot be reset by model output
J15	Moving alias	Logs retain actual available model identity and do not claim deterministic new-call replay
4. Routing and execution authority
ID	Required test	Pass condition
R01	Hard privacy/model constraints	Disallowed providers/configurations are never selected despite higher scores
R02	Unknown hard requirement	Unknown is not treated as permission; conservative fallback or review occurs
R03	Complete configuration	Route references harness/skills/tools/budget, not only a display name
R04	Evidence-limited route	Missing local quality evidence is disclosed; no public score is substituted as deployment probability
R05	No-skill control	Skill router can return no-skill and respect trusted manifest/tool constraints
R06	Shadow isolation	Shadow mode cannot invoke external execution or canonical publication
R07	Approval binding	Approval binds to exact action/state/configuration and expires correctly
R08	All-in cost	Router/model/tool/retry/verifier costs and unknown exclusions remain visible
R09	Deadline exhaustion	Recovery cannot exceed the original task’s budget/deadline or loop indefinitely
R10	Alternatives and reasons	Every excluded/selected candidate has policy/evidence reasons
R11	Counterfactual honesty	Unobserved alternative outcomes are not reported as measured routing regret
R12	Rollback	Last-good policy restoration is tested and keeps audit history
5. Experiments and recursive improvement
ID	Required test	Pass condition
V01	Split leakage	Near-duplicate documents/projects do not cross development/calibration/test boundaries
V02	Locked evaluator	Candidate cannot edit evaluator thresholds, gold labels or acceptance data
V03	Label provenance	Human gold, deterministic verification and model pseudo-labels stay distinct
V04	Matched baselines	Existing behavior, static model/no-skill and Jev alternatives receive comparable evidence and budgets
V05	Statistical unit	Intervals and paired comparisons respect task/project clustering and repeated runs
V06	Failure denominator	Timeout/refusal/error exclusions are explicit and cannot inflate reported success silently
V07	Risk–coverage	Abstention and false-support risk are evaluated together
V08	Full workflow quality	Component accuracy cannot substitute for verified end-to-end outcomes
V09	Cost-quality claim	Savings claim includes actual all-in costs, held-out quality and uncertainty
V10	Promotion separation	Candidate author/model cannot self-approve promotion
V11	No-change outcome	A daily improvement loop may correctly stop with no promoted change
V12	Canary/kill switch	Limited rollout, cancellation and rollback are tested before active deployment
6. Product, API and operations
ID	Required test	Pass condition
P01	Contract consistency	OpenAPI and generated TypeScript remain synchronized
P02	Backward compatibility	Existing scenarios/client contracts retain documented behavior
P03	Read-only guarantee	Production/preview read-only settings block all new mutation paths
P04	Reindex persistence	Operator decisions/audit logs survive rebuild; failure rolls back transactionally
P05	Health semantics	Liveness, readiness and evidence freshness distinguish separate failure modes
P06	SSE resume	Stable event IDs and reconnect do not cause duplicate irreversible actions
P07	Count integrity	Sources/cards/versions/refreshable adapters and returned/total/truncated counts agree with underlying data
P08	REAL/SYN boundary	Synthetic data cannot appear in verified-real views or exports
P09	Keyboard/mobile	Core evidence and routing tasks work without hover and in mobile portrait
P10	Reduced motion	UI remains understandable with motion disabled
P11	Shared state	URLs restore filters/selections safely and support back/forward
P12	Partial/error states	Missing, stale, partial, unconfigured and failed states are useful, not fake empty leaderboards
P13	Performance	Actual baseline and post-change measurements use documented data/device scope
P14	Network security	SSRF, unsafe redirects, excessive payloads and untrusted-code execution are prevented
P15	Logs and secrets	Correlation/version metadata is available without unrestricted sensitive content
P16	Browser QA	Routes are actually opened and key states tested; a successful build alone is insufficient
7. Pilot experiment design
E0: repository baseline

Run the project’s existing install/build/test/contract checks. Record exact current failures before modifying code. Use actual scripts rather than inventing commands. The observed repository exposes python scripts/export_openapi.py --check and python scripts/export_ts_contracts.py --check; verify they still exist.

E1: semantic development pilot

Start with 50–100 adjudicated cases covering ordinary, missing, conflicting, out-of-scope and malicious-instruction evidence. This is a debugging pilot, not a low-error certification. Labels must include rationale/evidence sufficient for reviewer agreement without retaining private reasoning traces.

Compare rules, a cheap structured-output model, Jev and a stronger reference under the same input contract. Measure correctness, false support acceptance, abstention, coverage, latency, failures and total decision cost. Do not call paid providers without explicit budget authorization.

E2: calibration and locked evaluation

Create independent calibration and locked-test sets grouped by source/project and time. Determine sample size from the target risk and confidence requirement. Report uncertainty when data are insufficient; do not “pass” a high-stakes gate because no errors occurred in a tiny sample.

Use appropriate probability scoring and reliability analysis where calibrated probabilities are actually needed. Define an acceptance policy before looking at locked-test outcomes.

E3: advisory routing replay

Replay task profiles and evidence with fixed policy versions. Deterministic route correctness and constraint compliance can be checked offline. Claims about execution quality or regret require observed paired outcomes or explicitly justified off-policy inference.

Compare static/no-skill, existing routing, rules-based routing, semantic-baseline routing and Jev-assisted routing. Include routing overhead. Preserve uncertainty and task-family slices.

E4: approved shadow/canary

Only after authorization, run bounded shadow tasks with eligible data and configurations. Sample apparently high-confidence cases for independent review as well as uncertain cases. Keep promotion separate from result generation. Do not declare production readiness until operational rollback and acceptance criteria are satisfied.

8. Gate defaults

The default deployment state is shadow, with real paid experiments disabled and production promotion approval_required. Thresholds for reliability, savings and latency must be set from the actual workload and risk policy; this document does not invent universal numerical thresholds.