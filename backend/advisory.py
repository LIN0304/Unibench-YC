"""Read-only, deterministic advisory proposals over repository-owned evidence.

Caller policy is a hypothetical constraint set, never an authorization grant.
This module has no executor, provider client, network access, or write path.
"""
from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib
import json
import math
from pathlib import Path
from typing import Any, Literal, Mapping, Protocol, TypedDict

SCHEMA_VERSION = 1
POLICY_VERSION = "local-advisory/1"
ROUTERS = {
    "ingestion": ("source-acquisition", "Propose an acquisition adapter for known source metadata; existing fetch policy still applies."),
    "evidence-review": ("provenance-review", "Propose local review of scoped evidence; never publish or certify a finding."),
    "skill": ("task-skill", "Propose an already declared skill or an explicit no-skill baseline; never install a skill."),
    "model-config": ("model-execution", "Identify evidence-limited configurations for review; no predicted deployment quality."),
    "workflow": ("workflow-planning", "Propose a bounded workflow with a required verifier; never launch agents."),
    "recovery": ("failure-recovery", "Propose a bounded recovery candidate within the supplied remaining budget; never reset it."),
}
RUBRIC = [
    {"value": 0, "label": "No usable reference"},
    {"value": 1, "label": "Some task references available"},
    {"value": 2, "label": "All task references available"},
    {"value": 3, "label": "All task references available and minimum count met"},
]
JEV = {"enabled": False, "status": "disabled", "reason": "not-configured", "callsMade": 0}


class AdvisoryValidationError(ValueError):
    """Malformed input, not a semantic rejection or a provider failure."""


class AdvisoryEvidenceUnavailable(RuntimeError):
    """Repository evidence could not be loaded; HTTP maps this to 503."""


def _object(value: Any, required: set[str], optional: set[str], path: str) -> dict:
    if not isinstance(value, dict):
        raise AdvisoryValidationError(f"{path}: expected object")
    missing, extra = required - value.keys(), value.keys() - required - optional
    if missing or extra:
        raise AdvisoryValidationError(f"{path}: missing {sorted(missing)}; unknown {sorted(extra)}")
    return value


def _text(value: Any, path: str, limit: int = 160) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit or any(ord(c) < 32 for c in value):
        raise AdvisoryValidationError(f"{path}: expected nonempty text, at most {limit} characters")
    return value


def _enum(value: Any, options: set[str], path: str) -> str:
    if not isinstance(value, str) or value not in options:
        raise AdvisoryValidationError(f"{path}: expected one of {sorted(options)}")
    return value


def _strings(value: Any, path: str, maximum: int = 64) -> list[str]:
    if not isinstance(value, list) or len(value) > maximum:
        raise AdvisoryValidationError(f"{path}: expected list of at most {maximum} strings")
    for i, item in enumerate(value):
        _text(item, f"{path}[{i}]", 180)
    if len(set(value)) != len(value):
        raise AdvisoryValidationError(f"{path}: duplicate entries")
    return value


def _number(value: Any, path: str, *, integer: bool = False) -> int | float:
    # bool is an int in Python, but it is not a valid budget.
    if type(value) not in (int, float) or (integer and type(value) is not int):
        raise AdvisoryValidationError(f"{path}: expected {'integer' if integer else 'number'}")
    if value < 0 or value > 1_000_000_000 or not math.isfinite(value):
        raise AdvisoryValidationError(f"{path}: expected finite, nonnegative bounded number")
    return value


def _boolean(value: Any, path: str) -> bool:
    if type(value) is not bool:
        raise AdvisoryValidationError(f"{path}: expected boolean")
    return value


def validate_request(value: Any) -> dict:
    req = _object(value, {"schemaVersion", "router", "task", "policy", "candidates"}, set(), "request")
    if type(req["schemaVersion"]) is not int or req["schemaVersion"] != SCHEMA_VERSION:
        raise AdvisoryValidationError("schemaVersion: unsupported version")
    _enum(req["router"], set(ROUTERS), "router")
    task = _object(req["task"], {"id", "goal", "privacy", "requiredCapabilities", "evidenceIds"}, set(), "task")
    _text(task["id"], "task.id"); _text(task["goal"], "task.goal", 2000)
    _enum(task["privacy"], {"public", "internal", "confidential"}, "task.privacy")
    _strings(task["requiredCapabilities"], "task.requiredCapabilities", 32)
    _strings(task["evidenceIds"], "task.evidenceIds")
    policy = _object(req["policy"], {"approvedCandidateIds", "allowedTools", "allowedSkills", "allowRemoteProcessing", "maxCostUSD", "maxDurationSeconds", "maxCalls", "minEvidenceCount"}, set(), "policy")
    for key in ("approvedCandidateIds", "allowedTools", "allowedSkills"):
        _strings(policy[key], f"policy.{key}", 32)
    _boolean(policy["allowRemoteProcessing"], "policy.allowRemoteProcessing")
    for key in ("maxCostUSD", "maxDurationSeconds", "maxCalls", "minEvidenceCount"):
        _number(policy[key], f"policy.{key}", integer=key in ("maxCalls", "minEvidenceCount"))
    if policy["minEvidenceCount"] > 64:
        raise AdvisoryValidationError("policy.minEvidenceCount: maximum is 64")
    candidates = req["candidates"]
    if not isinstance(candidates, list) or len(candidates) > 32:
        raise AdvisoryValidationError("candidates: expected list of at most 32 candidates")
    ids = []
    for i, candidate in enumerate(candidates):
        p = f"candidates[{i}]"
        _object(candidate, {"id", "label", "routers", "capabilities", "evidenceIds", "system"}, set(), p)
        ids.append(_text(candidate["id"], p + ".id")); _text(candidate["label"], p + ".label")
        _strings(candidate["routers"], p + ".routers", 6)
        for router in candidate["routers"]:
            _enum(router, set(ROUTERS), p + ".routers")
        _strings(candidate["capabilities"], p + ".capabilities", 32)
        _strings(candidate["evidenceIds"], p + ".evidenceIds")
        system = _object(candidate["system"], {"modelId", "modelVersion", "reasoning", "harness", "tools", "skills", "memory", "budget", "verifier", "processing"}, set(), p + ".system")
        for key in ("modelId", "modelVersion", "reasoning", "harness"):
            _text(system[key], p + ".system." + key)
        for key in ("tools", "skills"):
            _strings(system[key], p + ".system." + key, 32)
        _enum(system["processing"], {"local", "remote"}, p + ".system.processing")
        memory = _object(system["memory"], {"mode", "scope"}, set(), p + ".system.memory")
        _enum(memory["mode"], {"none", "session", "persistent"}, p + ".system.memory.mode")
        _enum(memory["scope"], {"local", "remote"}, p + ".system.memory.scope")
        budget = _object(system["budget"], {"costUSD", "durationSeconds", "calls"}, set(), p + ".system.budget")
        for key in budget:
            _number(budget[key], p + ".system.budget." + key, integer=key == "calls")
        verifier = _object(system["verifier"], {"id", "required"}, set(), p + ".system.verifier")
        _text(verifier["id"], p + ".system.verifier.id")
        _boolean(verifier["required"], p + ".system.verifier.required")
    if len(set(ids)) != len(ids):
        raise AdvisoryValidationError("candidates: duplicate candidate ids")
    if set(policy["approvedCandidateIds"]) - set(ids):
        raise AdvisoryValidationError("policy.approvedCandidateIds: candidate not supplied")
    return deepcopy(req)


def _hash(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def load_evidence_catalog(root: str | Path) -> dict[str, dict]:
    """Fail closed on unavailable/malformed repository files, separately from input."""
    try:
        return _load_evidence_catalog(root)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        raise AdvisoryEvidenceUnavailable("Advisory evidence catalog unavailable") from error


def _load_evidence_catalog(root: str | Path) -> dict[str, dict]:
    """Project-owned fixed paths only. Research metadata is not measured evidence."""
    root = Path(root)
    result: dict[str, dict] = {}

    def add(record: dict) -> None:
        identity = record["id"]
        old = result.get(identity)
        if old is not None and old != record:
            raise AdvisoryValidationError(f"evidence identity conflict: {identity}")
        result[identity] = record

    score_files = sorted((root / "data/scores").glob("*.json"))
    if not score_files:
        raise FileNotFoundError("Score catalog is missing")
    for path in score_files:
        bundle = json.loads(path.read_text())
        sources = {source["id"]: source for source in bundle["sources"]}
        for source in sources.values():
            add({"id": source["id"], "kind": "score-source", "origin": "publisher_claim", "sourceUrl": source["url"], "publishedAt": source.get("publishedAt"), "checkedAt": source.get("retrievedAt"), "contentHash": source.get("sha256"), "contentHashBasis": "captured-source-bytes", "provenanceSourcePath": source.get("rawPath"), "checkedAtOrigin": "source-acquisition", "evidenceStatus": "source-metadata", "scope": source["id"]})
        for obs in bundle["observations"]:
            source = sources[obs["sourceId"]]
            add({"id": obs["id"], "kind": "score-observation", "origin": "publisher_claim", "sourceId": obs["sourceId"], "sourceUrl": source["url"], "modelId": obs["modelId"], "benchmarkId": obs["benchmarkId"], "value": obs["value"], "displayValue": obs["displayValue"], "conditions": obs["conditions"], "publishedAt": obs.get("date"), "checkedAt": source.get("retrievedAt"), "contentHash": source.get("sha256"), "contentHashBasis": "captured-source-bytes", "provenanceSourcePath": source.get("rawPath"), "checkedAtOrigin": "source-acquisition", "evidenceStatus": "reported-value" if obs["value"] is not None else "missing-value", "scope": obs["benchmarkId"]})
    seeds = root / "data/reviews/research-seeds.json"
    if not seeds.exists():
        seeds = root / "research/benchmark-upgrade/BENCHMARK_REGISTRY.json"
    if not seeds.exists():
        raise FileNotFoundError("Research catalog is missing")
    if seeds.exists():
        for row in json.loads(seeds.read_text())["records"]:
            add({"id": row["id"], "kind": "research-record", "origin": "reviewer_interpretation", "sourceUrl": row["url"], "publishedAt": None, "checkedAt": row.get("research_checked_on"), "contentHash": _hash(row), "contentHashBasis": "normalized-research-record", "provenanceSourcePath": str(seeds.relative_to(root)), "researchPackagePath": "research/benchmark-upgrade/BENCHMARK_REGISTRY.json", "checkedAtOrigin": "imported-research-metadata", "sourceUrlRole": "external-reference-not-captured-by-this-record", "evidenceStatus": "research-metadata-only", "scope": row.get("version_scope"), "familyId": row.get("family_id"), "capabilityMappingStatus": row.get("capability_mapping_status"), "scoreImportStatus": row.get("score_import_status"), "referenceRole": row.get("reference_role"), "entityKind": row.get("entity_kind"), "researchStatus": row.get("research_status")})
    reviews = root / "data/reviews/epoch-reviews.json"
    if not reviews.exists():
        raise FileNotFoundError("Review catalog is missing")
    if reviews.exists():
        bundle = json.loads(reviews.read_text())
        for row in bundle["reviews"]:
            add({"id": row["id"], "kind": "review-finding", "origin": "reviewer_finding", "sourceUrl": row["reviewUrl"], "publishedAt": row.get("reviewedAt"), "checkedAt": row.get("checkedAt"), "contentHash": row["evidence"].get("sha256"), "contentHashBasis": "captured-source-bytes", "provenanceSourcePath": row["evidence"].get("rawPath"), "checkedAtOrigin": "source-acquisition", "evidenceStatus": "scoped-review", "scope": row.get("benchmarkVersion"), "familyId": row.get("benchmarkFamily"), "verdict": row["verdict"], "applicability": [deepcopy(m) for m in bundle.get("researchMappings", []) if m.get("reviewId") == row["id"]]})
    return result


def _numeric_observation(row: Mapping, model_id: str) -> bool:
    value = row.get("value")
    return row.get("kind") == "score-observation" and row.get("modelId") == model_id and type(value) in (int, float) and math.isfinite(value)


def propose(request: Any, evidence_catalog: Mapping[str, Mapping] | None = None, *, now: datetime | None = None) -> dict:
    req = validate_request(request)
    catalog = evidence_catalog or {}
    task, policy, router = req["task"], req["policy"], req["router"]
    minimum = max(1, policy["minEvidenceCount"])
    required = set(task["requiredCapabilities"]) | {ROUTERS[router][0]}
    task_ids = set(task["evidenceIds"])
    unknown_task_ids = sorted(task_ids - catalog.keys())
    evaluations = []
    evidence_used: dict[str, dict] = {}
    for candidate in req["candidates"]:
        system, reasons = candidate["system"], []
        candidate_ids = set(candidate["evidenceIds"])
        known_ids = sorted(task_ids & candidate_ids & catalog.keys())
        for identity in known_ids:
            evidence_used[identity] = deepcopy(dict(catalog[identity]))
        usable_ids = [identity for identity in known_ids if router != "model-config" or _numeric_observation(catalog[identity], system["modelId"])]
        if candidate["id"] not in policy["approvedCandidateIds"]:
            reasons.append("candidate_not_in_hypothetical_allowlist")
        if router not in candidate["routers"]:
            reasons.append("router_not_supported")
        if required - set(candidate["capabilities"]):
            reasons.append("required_capability_not_declared")
        if set(system["tools"]) - set(policy["allowedTools"]):
            reasons.append("tool_not_allowed")
        if set(system["skills"]) - set(policy["allowedSkills"]):
            reasons.append("skill_not_allowed")
        remote = system["processing"] == "remote" or system["memory"]["scope"] == "remote"
        if remote and (not policy["allowRemoteProcessing"] or task["privacy"] == "confidential"):
            reasons.append("remote_processing_not_allowed")
        for field, ceiling, reason in (("costUSD", "maxCostUSD", "cost_budget_exceeded"), ("durationSeconds", "maxDurationSeconds", "duration_budget_exceeded"), ("calls", "maxCalls", "call_budget_exceeded")):
            # Decimal compares declared currency exactly; no accumulated binary floats.
            if Decimal(str(system["budget"][field])) > Decimal(str(policy[ceiling])):
                reasons.append(reason)
        if router in {"evidence-review", "model-config", "workflow", "recovery"} and not system["verifier"]["required"]:
            reasons.append("required_verifier_missing")
        if system["modelVersion"].lower().strip() in {"latest", "auto", "unknown", "default"}:
            reasons.append("model_version_not_pinned")
        if unknown_task_ids or candidate_ids - catalog.keys():
            reasons.append("unknown_evidence_reference")
        if len(usable_ids) < minimum:
            reasons.append("insufficient_evidence")
        if task_ids - set(usable_ids):
            reasons.append("task_evidence_not_covered")
        if router == "model-config" and known_ids and not usable_ids:
            reasons.append("exact_model_numeric_evidence_missing")
        if router in {"workflow", "recovery"} and system["budget"]["durationSeconds"] <= 0:
            reasons.append("positive_duration_bound_required")
        coverage = 0 if not usable_ids else 1 if task_ids - set(usable_ids) else 2 if len(usable_ids) < minimum else 3
        evaluations.append({
            "candidateId": candidate["id"], "label": candidate["label"], "eligible": not reasons,
            "reasonCodes": reasons, "knownEvidenceIds": known_ids, "usableEvidenceIds": usable_ids,
            "configuration": deepcopy(system), "configurationOrigin": "caller_declared_not_execution_verified",
            "score": {"type": "score", "origin": "derived_estimate", "mode": "local-rules", "value": coverage, "rubricVersion": "reference-coverage/1", "rubric": deepcopy(RUBRIC), "probabilities": None, "confidence": None, "meaning": "Reference coverage only; not performance, quality or probability."},
            "noul": {"type": "noul", "status": "disabled", "value": None, "reason": "Semantic provider not configured; deterministic eligibility is a separate boolean."},
            "declaredCost": {"amount": str(Decimal(str(system["budget"]["costUSD"]))), "currency": "USD", "origin": "caller_estimate", "basis": "Caller-declared ceiling; no rate-card calculation or measured usage.", "exclusions": "Completeness of infrastructure, human review, retry and verification costs is not established."},
        })
    eligible = [row for row in evaluations if row["eligible"]]
    # Only choose a configuration that dominates every other eligible one on all
    # declared resource ceilings. Otherwise surface the Pareto alternatives.
    def resources(row: dict) -> tuple[Decimal, Decimal, Decimal]:
        budget = row["configuration"]["budget"]
        return tuple(Decimal(str(budget[key])) for key in ("costUSD", "durationSeconds", "calls"))

    def dominates(left: dict, right: dict) -> bool:
        a, b = resources(left), resources(right)
        return all(x <= y for x, y in zip(a, b)) and any(x < y for x, y in zip(a, b))

    pareto = sorted((row for row in eligible if not any(dominates(other, row) for other in eligible)), key=lambda row: row["candidateId"])
    chosen = pareto[0] if len(pareto) == 1 else None
    reason_codes = ["single_resource_nondominated_review_candidate"] if chosen else ["resource_tradeoff_requires_review"] if eligible else ["no_eligible_candidates"]
    # Canonical order makes audit identities independent of client list order.
    canonical = deepcopy(req)
    canonical["candidates"].sort(key=lambda row: row["id"])
    evidence = [evidence_used[key] for key in sorted(evidence_used)]
    all_references = task_ids | {identity for candidate in req["candidates"] for identity in candidate["evidenceIds"]}
    referenced_state = {identity: dict(catalog[identity]) if identity in catalog else None for identity in sorted(all_references)}
    state_hash = _hash({"request": canonical, "referencedEvidence": referenced_state, "policyVersion": POLICY_VERSION})
    moment = now or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        raise AdvisoryValidationError("now: timezone is required")
    moment = moment.astimezone(timezone.utc)
    timestamp = lambda value: value.isoformat().replace("+00:00", "Z")
    choice_proposal: ChoiceProposal = {
        "type": "choice", "candidateId": chosen["candidateId"] if chosen else None,
        "reasonCodes": reason_codes, "probabilities": None, "confidence": None,
        "origin": "derived_estimate",
    }
    return {
        "schemaVersion": SCHEMA_VERSION, "decisionId": "advisory-" + state_hash[:24], "stateHash": state_hash,
        "policyVersion": POLICY_VERSION, "mode": "local-rules", "router": router,
        "status": "proposed" if chosen else "abstained", "createdAt": timestamp(moment), "expiresAt": timestamp(moment + timedelta(minutes=15)),
        "proposal": choice_proposal,
        "evaluations": sorted(evaluations, key=lambda row: row["candidateId"]),
        "eligibleCandidateIds": sorted(row["candidateId"] for row in eligible),
        "excludedCandidateIds": sorted(row["candidateId"] for row in evaluations if not row["eligible"]),
        "alternativeCandidateIds": [row["candidateId"] for row in pareto if row is not chosen],
        "evidence": evidence, "unknownEvidenceIds": unknown_task_ids,
        "qualityEstimate": {"state": "unknown", "reason": "No validated task-outcome or transfer estimate is supplied; benchmark scores do not establish deployment success."},
        "fallback": "Review evidence or revise the hypothetical candidate set; preserve all denials and remaining budget.",
        "approvalRequirements": ["Any acquisition, installation, provider call or workflow execution requires the independent existing control plane."],
        "authorityGranted": False, "executionPerformed": False, "externalCallsMade": 0,
        "policyScope": "Caller-supplied hypothetical constraints; no registered allowlist or permission is changed.",
        "configurationIdentity": "Exact supplied IDs and versions retained; declared configuration is not verified deployment identity.",
        "freshness": "Pinned repository evidence with recorded dates; this call does not fetch or prove present-day freshness.",
        "limitations": ["Local eligibility checks use declared capabilities and estimated resource ceilings, not measured performance.", "Research records and scoped reviews are not model score observations; review verdicts are not inherited across releases.", "Resource dominance proposes a review candidate only; no quality floor is claimed.", "Recompute after any evidence, policy, candidate or task change and after expiry."],
        "jev": deepcopy(JEV),
    }


def example_request(evidence_id: str = "weirdml-v2") -> dict:
    candidate = {"id": "manual-evidence-review", "label": "Local evidence review", "routers": ["evidence-review"], "capabilities": ["provenance-review"], "evidenceIds": [evidence_id], "system": {"modelId": "local-rules", "modelVersion": "unibench-advisory-v1", "reasoning": "deterministic", "harness": "local-evidence-review-v1", "tools": ["read-local-evidence"], "skills": [], "memory": {"mode": "none", "scope": "local"}, "budget": {"costUSD": 0, "durationSeconds": 60, "calls": 0}, "verifier": {"id": "human-evidence-review", "required": True}, "processing": "local"}}
    return {"schemaVersion": 1, "router": "evidence-review", "task": {"id": "review-" + evidence_id, "goal": "Review the exact source scope and unresolved evidence; do not execute or publish.", "privacy": "public", "requiredCapabilities": ["provenance-review"], "evidenceIds": [evidence_id]}, "policy": {"approvedCandidateIds": [candidate["id"]], "allowedTools": ["read-local-evidence"], "allowedSkills": [], "allowRemoteProcessing": False, "maxCostUSD": 0, "maxDurationSeconds": 60, "maxCalls": 0, "minEvidenceCount": 1}, "candidates": [candidate]}


def advisory_contract() -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION, "policyVersion": POLICY_VERSION, "mode": "local-rules", "jev": deepcopy(JEV),
        "routers": [{"id": key, "requiredCapability": value[0], "description": value[1]} for key, value in ROUTERS.items()],
        "limits": {"candidates": 32, "evidenceIdsPerObject": 64, "toolsOrSkillsPerObject": 32, "proposalExpirySeconds": 900},
        "proposalTypes": {"choice": "Local selected review candidate or null; no probability distribution or confidence.", "score": "Deterministic 0–3 reference-coverage rubric; not source measurements or model ability.", "noul": "Disabled binary semantic assessment; value null, no confidence field."},
        "authorityGranted": False, "executionPerformed": False,
        "policyScope": "Hypothetical caller constraints only; registered permissions are never modified.",
        "exampleRequest": example_request(),
        "questions": deepcopy(SEMANTIC_QUESTIONS),
        "semanticReviewExample": {"schemaVersion": 1, "provider": "local-rules", "question": "document_kind", "evidenceId": "weirdml-v2"},
        "officialReferences": ["https://docs.typesafe.ai/primitives/choice", "https://docs.typesafe.ai/primitives/score", "https://docs.typesafe.ai/primitives/noul", "https://docs.typesafe.ai/confidence"],
    }


class CandidateBudget(TypedDict):
    costUSD: int | float
    durationSeconds: int | float
    calls: int


class CandidateMemory(TypedDict):
    mode: Literal["none", "session", "persistent"]
    scope: Literal["local", "remote"]


class CandidateVerifier(TypedDict):
    id: str
    required: bool


class CandidateSystem(TypedDict):
    modelId: str
    modelVersion: str
    reasoning: str
    harness: str
    tools: list[str]
    skills: list[str]
    memory: CandidateMemory
    budget: CandidateBudget
    verifier: CandidateVerifier
    processing: Literal["local", "remote"]


class ChoiceProposal(TypedDict):
    type: Literal["choice"]
    candidateId: str | None
    reasonCodes: list[str]
    probabilities: None
    confidence: None
    origin: Literal["derived_estimate"]


class ChoiceAnswer(TypedDict):
    type: Literal["choice"]
    choice: str
    probabilities: None
    confidence: None


class ScoreProposal(TypedDict):
    type: Literal["score"]
    value: int
    probabilities: None
    confidence: None


class NoulProposal(TypedDict):
    type: Literal["noul"]
    value: None
    status: Literal["disabled"]


class DecisionProvider(Protocol):
    """A semantic provider receives minimized state and cannot authorize work."""

    def evaluate(self, request: Mapping, state: Mapping | None) -> dict: ...


DOCUMENT_KINDS = ("benchmark_paper_report", "methodology", "result_page", "announcement", "commentary", "unrelated", "insufficient_evidence")
CLAIM_LABELS = ("supported", "contradicted", "insufficient_evidence")
SEMANTIC_QUESTIONS = {
    "document_kind": {"version": "metadata-document-kind/1", "type": "choice", "choices": list(DOCUMENT_KINDS), "instructions": "Classify only from the supplied exact source metadata. Ambiguous or missing role means insufficient evidence. This local baseline does not read or understand page text."},
    "claim_support": {"version": "structured-field-support/1", "type": "choice", "choices": list(CLAIM_LABELS), "instructions": "Compare one explicit field assertion with the exact identified repository record. A reviewer verdict applies only to its independently recorded exact scope. This baseline does not assess free-text semantic claims."},
}
CLAIM_FIELDS = {"value", "displayValue", "scope", "verdict", "modelId", "benchmarkId", "evidenceStatus", "scoreImportStatus"}
PROVIDER_STATUSES = {"ok", "abstain", "disabled", "timeout", "rate_limited", "provider_error", "invalid_response", "budget_exhausted"}


class DisabledDecisionProvider:
    def __init__(self, name: str = "disabled"):
        self.name = name

    def evaluate(self, request: Mapping, state: Mapping | None) -> dict:
        return {"status": "disabled", "answers": None, "operationalError": {"code": "provider_not_configured", "retryable": False}, "reasonCodes": ["provider_not_configured"]}


class LocalRulesDecisionProvider:
    def evaluate(self, request: Mapping, state: Mapping | None) -> dict:
        question = request["question"]
        choice, reasons, proof = "insufficient_evidence", [], None
        if state is None:
            reasons.append("unknown_evidence_reference")
        elif question == "document_kind":
            # A metadata role is a hint about source type, never a claim about
            # the validity of its contents. Combined/ambiguous roles abstain.
            explicit_roles = {"benchmark_paper": "benchmark_paper_report", "benchmark_report": "benchmark_paper_report", "methodology": "methodology", "implementation_documentation": "methodology", "result_page": "result_page", "announcement": "announcement", "commentary": "commentary", "review_documentation": "commentary", "unrelated": "unrelated"}
            if state.get("kind") == "score-source":
                choice = "result_page"
            elif state.get("kind") == "review-finding":
                choice = "commentary"
            else:
                choice = explicit_roles.get(state.get("referenceRole"), "insufficient_evidence")
            reasons.append("metadata_role_rule" if choice != "insufficient_evidence" else "ambiguous_or_missing_document_role")
        else:
            claim = request["claim"]
            field = claim["field"]
            if claim["subjectId"] != state.get("id"):
                reasons.append("claim_subject_mismatch")
            elif field not in state or state[field] is None:
                reasons.append("asserted_field_missing")
            elif field == "verdict" and not any(
                m.get("researchRecordId") == claim.get("targetRecordId")
                and m.get("appliesToRecord") is True
                and m.get("relation") in {"exact-version", "same-benchmark"}
                for m in state.get("applicability", [])
            ):
                reasons.append("review_scope_not_applicable")
            elif "targetRecordId" in claim and field != "verdict":
                reasons.append("cross_record_claim_not_supported")
            else:
                actual, expected = state[field], claim["expectedValue"]
                # Avoid Python's True == 1 equality turning a boolean into a score.
                number_pair = type(actual) in (int, float) and type(expected) in (int, float)
                equal = actual == expected and (number_pair or type(actual) is type(expected))
                choice = "supported" if equal else "contradicted"
                reasons.append("exact_record_field_equal" if equal else "exact_record_field_differs")
                proof = {"kind": "structured-record-field", "recordId": state["id"], "field": field, "originalValue": deepcopy(actual), "sourceUrl": state.get("sourceUrl"), "contentHash": state.get("contentHash"), "contentHashBasis": state.get("contentHashBasis"), "provenanceSourcePath": state.get("provenanceSourcePath"), "checkedAtOrigin": state.get("checkedAtOrigin"), "sourceUrlRole": state.get("sourceUrlRole"), "scope": state.get("scope"), "targetRecordId": claim.get("targetRecordId")}
        return {"status": "abstain" if choice == "insufficient_evidence" else "ok", "answers": {question: {"type": "choice", "choice": choice, "probabilities": None, "confidence": None}}, "operationalError": None, "reasonCodes": reasons, "proof": proof}


def validate_provider_response(response: Any, question: str) -> dict:
    """Validate the local adapter boundary; never repair a malformed answer.

    The current adapter interface deliberately rejects probability payloads.
    A future live provider must use a separate documented distribution adapter.
    """
    def invalid() -> dict:
        return {"status": "invalid_response", "answers": None, "operationalError": {"code": "invalid_provider_response", "retryable": False}, "reasonCodes": ["invalid_provider_response"]}
    if not isinstance(question, str) or question not in SEMANTIC_QUESTIONS or not isinstance(response, dict) or not isinstance(response.get("status"), str) or response.get("status") not in PROVIDER_STATUSES:
        return invalid()
    allowed_fields = {"status", "answers", "operationalError", "reasonCodes", "proof"}
    if set(response) - allowed_fields or not {"status", "answers", "operationalError"} <= set(response):
        return invalid()
    reasons = response.get("reasonCodes", [])
    if not isinstance(reasons, list) or len(reasons) > 16 or any(not isinstance(code, str) or len(code) > 180 for code in reasons):
        return invalid()
    try:
        json.dumps(response, allow_nan=False)
    except (TypeError, ValueError, OverflowError):
        return invalid()
    status, answers = response["status"], response.get("answers")
    if status not in {"ok", "abstain"}:
        if answers is not None:
            return invalid()
        error = response.get("operationalError")
        if not isinstance(error, dict) or not isinstance(error.get("code"), str) or type(error.get("retryable")) is not bool:
            return invalid()
        return deepcopy(response)
    if not isinstance(answers, dict) or set(answers) != {question}:
        return invalid()
    answer = answers[question]
    if not isinstance(answer, dict) or set(answer) != {"type", "choice", "probabilities", "confidence"}:
        return invalid()
    if answer["type"] != "choice" or answer["choice"] not in SEMANTIC_QUESTIONS[question]["choices"] or answer["probabilities"] is not None or answer["confidence"] is not None:
        return invalid()
    if (status == "abstain") != (answer["choice"] == "insufficient_evidence") or response.get("operationalError") is not None:
        return invalid()
    return deepcopy(response)


def semantic_review(request: Any, evidence_catalog: Mapping[str, Mapping] | None = None) -> dict:
    req = _object(request, {"schemaVersion", "provider", "question", "evidenceId"}, {"claim"}, "request")
    if type(req["schemaVersion"]) is not int or req["schemaVersion"] != SCHEMA_VERSION:
        raise AdvisoryValidationError("schemaVersion: unsupported version")
    provider = _enum(req["provider"], {"local-rules", "disabled", "jev"}, "provider")
    question = _enum(req["question"], set(SEMANTIC_QUESTIONS), "question")
    _text(req["evidenceId"], "evidenceId", 180)
    if question == "claim_support":
        claim = _object(req.get("claim"), {"subjectId", "field", "expectedValue"}, {"targetRecordId"}, "claim")
        _text(claim["subjectId"], "claim.subjectId", 180)
        _enum(claim["field"], CLAIM_FIELDS, "claim.field")
        expected = claim["expectedValue"]
        if type(expected) in (int, float):
            if abs(expected) > 1_000_000_000 or not math.isfinite(expected):
                raise AdvisoryValidationError("claim.expectedValue: finite bounded scalar required")
        elif isinstance(expected, str):
            _text(expected, "claim.expectedValue", 1000)
        elif expected is not None and type(expected) is not bool:
            raise AdvisoryValidationError("claim.expectedValue: scalar required")
        if "targetRecordId" in claim:
            _text(claim["targetRecordId"], "claim.targetRecordId", 180)
    elif "claim" in req:
        raise AdvisoryValidationError("claim: not applicable to document_kind")
    state = deepcopy(dict((evidence_catalog or {})[req["evidenceId"]])) if req["evidenceId"] in (evidence_catalog or {}) else None
    adapter: DecisionProvider = LocalRulesDecisionProvider() if provider == "local-rules" else DisabledDecisionProvider(provider)
    response = validate_provider_response(adapter.evaluate(req, state), question)
    digest = _hash({"request": req, "state": state, "questionVersion": SEMANTIC_QUESTIONS[question]["version"]})
    return {
        "schemaVersion": SCHEMA_VERSION, "decisionId": "review-" + digest[:24], "stateHash": digest,
        "provider": provider, "mode": "local-rules" if provider == "local-rules" else "disabled",
        "requestedModel": None, "returnedModel": None,
        "question": question, "questionVersion": SEMANTIC_QUESTIONS[question]["version"],
        **response,
        "evidenceIds": [req["evidenceId"]] if state is not None else [],
        "origin": "derived_estimate", "authorityGranted": False, "executionPerformed": False,
        "externalCallsMade": 0, "measuredProviderCost": {"amount": "0", "currency": "USD", "basis": "No provider requests were made; excludes local infrastructure."},
        "jev": deepcopy(JEV),
        "limitations": ["Local metadata and structured-field baseline only; no free-text semantic understanding.", "Supported means the specified field agrees with this exact repository record; it does not certify the original benchmark or claim calibrated correctness.", "No source evidence, review verdict, permission or approved configuration is changed."],
    }
