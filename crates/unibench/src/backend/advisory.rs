//! Read-only, deterministic advisory proposals over repository-owned evidence.
//!
//! Caller policy is a hypothetical constraint set, never an authorization grant. This
//! module has no executor, provider client, network access or write path. Responses keep
//! the original key order, messages and state hashes, so decision identities are stable
//! across the Python and Rust services.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use indexmap::IndexMap;

use crate::fsio;
use crate::pipeline::{glob_suffix, sha256_hex};
use crate::py::dt::DateTime;
use crate::py::json::{self, Dict, Dump, Value};
use crate::py::num::{float_repr, int_to_float};
use crate::py::obj::{KeyedDict, dict_get, hash_key, item, iterate};
use crate::py::text::{char_len, lower, repr_str_list, strip};
use crate::py::{Exc, PyErr, PyResult};
use crate::{pydict, pylist};

pub const SCHEMA_VERSION: i64 = 1;
pub const POLICY_VERSION: &str = "local-advisory/1";

/// Each router, the capability a candidate must declare for it and what it may propose.
pub const ROUTERS: [(&str, &str, &str); 6] = [
    (
        "ingestion",
        "source-acquisition",
        "Propose an acquisition adapter for known source metadata; existing fetch policy still applies.",
    ),
    (
        "evidence-review",
        "provenance-review",
        "Propose local review of scoped evidence; never publish or certify a finding.",
    ),
    (
        "skill",
        "task-skill",
        "Propose an already declared skill or an explicit no-skill baseline; never install a skill.",
    ),
    (
        "model-config",
        "model-execution",
        "Identify evidence-limited configurations for review; no predicted deployment quality.",
    ),
    ("workflow", "workflow-planning", "Propose a bounded workflow with a required verifier; never launch agents."),
    (
        "recovery",
        "failure-recovery",
        "Propose a bounded recovery candidate within the supplied remaining budget; never reset it.",
    ),
];

const DOCUMENT_KINDS: [&str; 7] = [
    "benchmark_paper_report",
    "methodology",
    "result_page",
    "announcement",
    "commentary",
    "unrelated",
    "insufficient_evidence",
];
const CLAIM_LABELS: [&str; 3] = ["supported", "contradicted", "insufficient_evidence"];
const QUESTIONS: [&str; 2] = ["document_kind", "claim_support"];
const CLAIM_FIELDS: [&str; 8] =
    ["value", "displayValue", "scope", "verdict", "modelId", "benchmarkId", "evidenceStatus", "scoreImportStatus"];
const PROVIDER_STATUSES: [&str; 8] =
    ["ok", "abstain", "disabled", "timeout", "rate_limited", "provider_error", "invalid_response", "budget_exhausted"];

/// Evidence records keyed by identity, in repository load order.
pub type Catalog = IndexMap<String, Value>;

fn rubric() -> Value {
    pylist![
        pydict! { "value" => 0, "label" => "No usable reference" },
        pydict! { "value" => 1, "label" => "Some task references available" },
        pydict! { "value" => 2, "label" => "All task references available" },
        pydict! { "value" => 3, "label" => "All task references available and minimum count met" },
    ]
}

fn jev() -> Value {
    pydict! { "enabled" => false, "status" => "disabled", "reason" => "not-configured", "callsMade" => 0 }
}

fn strings<S: AsRef<str>>(items: impl IntoIterator<Item = S>) -> Value {
    Value::List(items.into_iter().map(|s| Value::from(s.as_ref())).collect())
}

/// The questions a semantic provider may answer, with their closed choice sets.
fn semantic_questions() -> Value {
    pydict! {
        "document_kind" => pydict! {
            "version" => "metadata-document-kind/1",
            "type" => "choice",
            "choices" => strings(DOCUMENT_KINDS),
            "instructions" => "Classify only from the supplied exact source metadata. Ambiguous or missing role means insufficient evidence. This local baseline does not read or understand page text.",
        },
        "claim_support" => pydict! {
            "version" => "structured-field-support/1",
            "type" => "choice",
            "choices" => strings(CLAIM_LABELS),
            "instructions" => "Compare one explicit field assertion with the exact identified repository record. A reviewer verdict applies only to its independently recorded exact scope. This baseline does not assess free-text semantic claims.",
        },
    }
}

fn question_version(question: &str) -> &'static str {
    if question == "document_kind" { "metadata-document-kind/1" } else { "structured-field-support/1" }
}

fn question_choices(question: &str) -> &'static [&'static str] {
    if question == "document_kind" { &DOCUMENT_KINDS } else { &CLAIM_LABELS }
}

/// `AdvisoryValidationError`: malformed input, not a semantic rejection.
fn invalid(message: impl Into<String>) -> PyErr {
    PyErr::new(Exc::AdvisoryValidationError, message)
}

fn sorted_repr(items: &[&str]) -> String {
    let mut items = items.to_vec();
    items.sort_unstable();
    repr_str_list(&items)
}

/// An object with exactly the required keys plus any of the optional ones.
fn object<'a>(value: &'a Value, required: &[&str], optional: &[&str], path: &str) -> PyResult<&'a Dict> {
    let Some(fields) = value.as_dict() else {
        return Err(invalid(format!("{path}: expected object")));
    };
    let missing: Vec<&str> = required.iter().copied().filter(|key| !fields.contains_key(*key)).collect();
    let extra: Vec<&str> =
        fields.keys().map(String::as_str).filter(|key| !required.contains(key) && !optional.contains(key)).collect();
    if !missing.is_empty() || !extra.is_empty() {
        return Err(invalid(format!("{path}: missing {}; unknown {}", sorted_repr(&missing), sorted_repr(&extra))));
    }
    Ok(fields)
}

/// Nonempty text of at most `limit` code points without control characters.
fn text<'a>(value: &'a Value, path: &str, limit: usize) -> PyResult<&'a str> {
    match value.as_str() {
        Some(s) if !strip(s).is_empty() && char_len(s) <= limit && !s.chars().any(|c| u32::from(c) < 32) => Ok(s),
        _ => Err(invalid(format!("{path}: expected nonempty text, at most {limit} characters"))),
    }
}

fn one_of<'a>(value: &'a Value, options: &[&str], path: &str) -> PyResult<&'a str> {
    match value.as_str() {
        Some(s) if options.contains(&s) => Ok(s),
        _ => Err(invalid(format!("{path}: expected one of {}", sorted_repr(options)))),
    }
}

/// A list of at most `maximum` distinct texts.
fn text_list<'a>(value: &'a Value, path: &str, maximum: usize) -> PyResult<Vec<&'a str>> {
    let items = match value.as_list() {
        Some(items) if items.len() <= maximum => items,
        _ => return Err(invalid(format!("{path}: expected list of at most {maximum} strings"))),
    };
    let texts = items
        .iter()
        .enumerate()
        .map(|(i, item)| text(item, &format!("{path}[{i}]"), 180))
        .collect::<PyResult<Vec<_>>>()?;
    if texts.iter().collect::<BTreeSet<_>>().len() != texts.len() {
        return Err(invalid(format!("{path}: duplicate entries")));
    }
    Ok(texts)
}

/// A finite budget figure in `[0, 1e9]`; `bool` is not a number here, and `integer`
/// rejects floats.
fn number(value: &Value, path: &str, integer: bool) -> PyResult<()> {
    let numeric = match value {
        Value::Int(_) | Value::BigInt(_) => true,
        Value::Float(_) => !integer,
        _ => false,
    };
    if !numeric {
        return Err(invalid(format!("{path}: expected {}", if integer { "integer" } else { "number" })));
    }
    let bounded = match value {
        Value::Int(i) => (0..=1_000_000_000).contains(i),
        // Beyond the i64 range, so outside the bound whatever its sign.
        Value::BigInt(_) => false,
        // `-0.0 < 0` is false in Python too, so negative zero passes.
        Value::Float(f) => f.is_finite() && (0.0..=1e9).contains(f),
        _ => unreachable!("checked above"),
    };
    if !bounded {
        return Err(invalid(format!("{path}: expected finite, nonnegative bounded number")));
    }
    Ok(())
}

fn boolean(value: &Value, path: &str) -> PyResult<bool> {
    value
        .as_bool()
        .filter(|_| matches!(value, Value::Bool(_)))
        .ok_or_else(|| invalid(format!("{path}: expected boolean")))
}

fn schema_version(value: &Value) -> PyResult<()> {
    if matches!(value, Value::Int(SCHEMA_VERSION)) {
        Ok(())
    } else {
        Err(invalid("schemaVersion: unsupported version"))
    }
}

fn router_ids() -> Vec<&'static str> {
    ROUTERS.iter().map(|(id, _, _)| *id).collect()
}

/// Check a proposal request against the closed schema and return a copy of it.
pub fn validate_request(value: &Value) -> PyResult<Value> {
    let req = object(value, &["schemaVersion", "router", "task", "policy", "candidates"], &[], "request")?;
    schema_version(&req["schemaVersion"])?;
    let routers = router_ids();
    one_of(&req["router"], &routers, "router")?;
    let task = object(&req["task"], &["id", "goal", "privacy", "requiredCapabilities", "evidenceIds"], &[], "task")?;
    text(&task["id"], "task.id", 160)?;
    text(&task["goal"], "task.goal", 2000)?;
    one_of(&task["privacy"], &["public", "internal", "confidential"], "task.privacy")?;
    text_list(&task["requiredCapabilities"], "task.requiredCapabilities", 32)?;
    text_list(&task["evidenceIds"], "task.evidenceIds", 64)?;
    let policy_keys = [
        "approvedCandidateIds",
        "allowedTools",
        "allowedSkills",
        "allowRemoteProcessing",
        "maxCostUSD",
        "maxDurationSeconds",
        "maxCalls",
        "minEvidenceCount",
    ];
    let policy = object(&req["policy"], &policy_keys, &[], "policy")?;
    for key in ["approvedCandidateIds", "allowedTools", "allowedSkills"] {
        text_list(&policy[key], &format!("policy.{key}"), 32)?;
    }
    boolean(&policy["allowRemoteProcessing"], "policy.allowRemoteProcessing")?;
    for key in ["maxCostUSD", "maxDurationSeconds", "maxCalls", "minEvidenceCount"] {
        number(&policy[key], &format!("policy.{key}"), matches!(key, "maxCalls" | "minEvidenceCount"))?;
    }
    if policy["minEvidenceCount"].as_int().is_some_and(|count| count > 64) {
        return Err(invalid("policy.minEvidenceCount: maximum is 64"));
    }
    let candidates = match req["candidates"].as_list() {
        Some(candidates) if candidates.len() <= 32 => candidates,
        _ => return Err(invalid("candidates: expected list of at most 32 candidates")),
    };
    let mut ids = Vec::with_capacity(candidates.len());
    for (i, candidate) in candidates.iter().enumerate() {
        let p = format!("candidates[{i}]");
        let candidate =
            object(candidate, &["id", "label", "routers", "capabilities", "evidenceIds", "system"], &[], &p)?;
        ids.push(text(&candidate["id"], &format!("{p}.id"), 160)?);
        text(&candidate["label"], &format!("{p}.label"), 160)?;
        for router in text_list(&candidate["routers"], &format!("{p}.routers"), 6)? {
            one_of(&Value::from(router), &routers, &format!("{p}.routers"))?;
        }
        text_list(&candidate["capabilities"], &format!("{p}.capabilities"), 32)?;
        text_list(&candidate["evidenceIds"], &format!("{p}.evidenceIds"), 64)?;
        let system_keys = [
            "modelId",
            "modelVersion",
            "reasoning",
            "harness",
            "tools",
            "skills",
            "memory",
            "budget",
            "verifier",
            "processing",
        ];
        let system = object(&candidate["system"], &system_keys, &[], &format!("{p}.system"))?;
        for key in ["modelId", "modelVersion", "reasoning", "harness"] {
            text(&system[key], &format!("{p}.system.{key}"), 160)?;
        }
        for key in ["tools", "skills"] {
            text_list(&system[key], &format!("{p}.system.{key}"), 32)?;
        }
        one_of(&system["processing"], &["local", "remote"], &format!("{p}.system.processing"))?;
        let memory = object(&system["memory"], &["mode", "scope"], &[], &format!("{p}.system.memory"))?;
        one_of(&memory["mode"], &["none", "session", "persistent"], &format!("{p}.system.memory.mode"))?;
        one_of(&memory["scope"], &["local", "remote"], &format!("{p}.system.memory.scope"))?;
        let budget =
            object(&system["budget"], &["costUSD", "durationSeconds", "calls"], &[], &format!("{p}.system.budget"))?;
        // In the caller's key order, as the original iterates the object.
        for (key, value) in budget {
            number(value, &format!("{p}.system.budget.{key}"), key == "calls")?;
        }
        let verifier = object(&system["verifier"], &["id", "required"], &[], &format!("{p}.system.verifier"))?;
        text(&verifier["id"], &format!("{p}.system.verifier.id"), 160)?;
        boolean(&verifier["required"], &format!("{p}.system.verifier.required"))?;
    }
    if ids.iter().collect::<BTreeSet<_>>().len() != ids.len() {
        return Err(invalid("candidates: duplicate candidate ids"));
    }
    let approved = policy["approvedCandidateIds"].as_list().expect("validated list");
    if approved.iter().any(|id| !ids.contains(&id.as_str().expect("validated text"))) {
        return Err(invalid("policy.approvedCandidateIds: candidate not supplied"));
    }
    Ok(value.clone())
}

/// `sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
/// allow_nan=False))`.
fn state_hash(value: &Value) -> PyResult<String> {
    let text = Dump::new().sort_keys(true).separators(",", ":").ensure_ascii(false).dumps_strict(value)?;
    Ok(sha256_hex(text.as_bytes()))
}

/// Load the evidence catalog; any unreadable or malformed repository file is operational
/// unavailability (`AdvisoryEvidenceUnavailable`), separate from bad input.
pub fn load_evidence_catalog(root: &Path) -> PyResult<Catalog> {
    load_catalog(root).map_err(|error| {
        let caught = [Exc::OSError, Exc::ValueError, Exc::TypeError, Exc::KeyError, Exc::AttributeError];
        if caught.iter().any(|base| error.exc.is_a(*base)) {
            PyErr::new(Exc::AdvisoryEvidenceUnavailable, "Advisory evidence catalog unavailable")
        } else {
            error
        }
    })
}

fn load_json(path: &Path) -> PyResult<Value> {
    Ok(json::loads(&fsio::read_text(path)?)?)
}

fn get(value: &Value, key: &str) -> PyResult<Value> {
    Ok(dict_get(value, key)?.cloned().unwrap_or(Value::Null))
}

/// Records keyed like a Python dict: any hashable identity, the first key object kept.
struct Records(KeyedDict);

impl Records {
    fn add(&mut self, record: Value) -> PyResult<()> {
        let identity = record.get("id").expect("every record has an id").clone();
        if let Some(old) = self.0.get(&identity)?
            && *old != record
        {
            return Err(invalid(format!("evidence identity conflict: {}", crate::py::obj::py_str(&identity))));
        }
        self.0.insert(identity, record)
    }
}

/// Project-owned fixed paths only. Research metadata is not measured evidence.
fn load_catalog(root: &Path) -> PyResult<Catalog> {
    let mut records = Records(KeyedDict::default());
    let score_files = glob_suffix(&root.join("data/scores"), ".json");
    if score_files.is_empty() {
        return Err(PyErr::os("Score catalog is missing"));
    }
    for path in &score_files {
        let bundle = load_json(path)?;
        let mut sources = KeyedDict::default();
        for source in iterate(item(&bundle, "sources")?)?.iter() {
            sources.insert(item(source, "id")?.clone(), source.clone())?;
        }
        for (_, source) in sources.0.values() {
            records.add(pydict! {
                "id" => item(source, "id")?.clone(),
                "kind" => "score-source",
                "origin" => "publisher_claim",
                "sourceUrl" => item(source, "url")?.clone(),
                "publishedAt" => get(source, "publishedAt")?,
                "checkedAt" => get(source, "retrievedAt")?,
                "contentHash" => get(source, "sha256")?,
                "contentHashBasis" => "captured-source-bytes",
                "provenanceSourcePath" => get(source, "rawPath")?,
                "checkedAtOrigin" => "source-acquisition",
                "evidenceStatus" => "source-metadata",
                "scope" => item(source, "id")?.clone(),
            })?;
        }
        for obs in iterate(item(&bundle, "observations")?)?.iter() {
            let source = sources.subscript(item(obs, "sourceId")?)?;
            let value = item(obs, "value")?;
            records.add(pydict! {
                "id" => item(obs, "id")?.clone(),
                "kind" => "score-observation",
                "origin" => "publisher_claim",
                "sourceId" => item(obs, "sourceId")?.clone(),
                "sourceUrl" => item(source, "url")?.clone(),
                "modelId" => item(obs, "modelId")?.clone(),
                "benchmarkId" => item(obs, "benchmarkId")?.clone(),
                "value" => value.clone(),
                "displayValue" => item(obs, "displayValue")?.clone(),
                "conditions" => item(obs, "conditions")?.clone(),
                "publishedAt" => get(obs, "date")?,
                "checkedAt" => get(source, "retrievedAt")?,
                "contentHash" => get(source, "sha256")?,
                "contentHashBasis" => "captured-source-bytes",
                "provenanceSourcePath" => get(source, "rawPath")?,
                "checkedAtOrigin" => "source-acquisition",
                "evidenceStatus" => if value.is_null() { "missing-value" } else { "reported-value" },
                "scope" => item(obs, "benchmarkId")?.clone(),
            })?;
        }
    }
    let mut seeds_path = "data/reviews/research-seeds.json";
    if !fsio::path_exists(&root.join(seeds_path))? {
        seeds_path = "research/benchmark-upgrade/BENCHMARK_REGISTRY.json";
    }
    let seeds = root.join(seeds_path);
    if !fsio::path_exists(&seeds)? {
        return Err(PyErr::os("Research catalog is missing"));
    }
    for row in iterate(item(&load_json(&seeds)?, "records")?)?.iter() {
        records.add(pydict! {
            "id" => item(row, "id")?.clone(),
            "kind" => "research-record",
            "origin" => "reviewer_interpretation",
            "sourceUrl" => item(row, "url")?.clone(),
            "publishedAt" => Value::Null,
            "checkedAt" => get(row, "research_checked_on")?,
            "contentHash" => state_hash(row)?,
            "contentHashBasis" => "normalized-research-record",
            "provenanceSourcePath" => seeds_path,
            "researchPackagePath" => "research/benchmark-upgrade/BENCHMARK_REGISTRY.json",
            "checkedAtOrigin" => "imported-research-metadata",
            "sourceUrlRole" => "external-reference-not-captured-by-this-record",
            "evidenceStatus" => "research-metadata-only",
            "scope" => get(row, "version_scope")?,
            "familyId" => get(row, "family_id")?,
            "capabilityMappingStatus" => get(row, "capability_mapping_status")?,
            "scoreImportStatus" => get(row, "score_import_status")?,
            "referenceRole" => get(row, "reference_role")?,
            "entityKind" => get(row, "entity_kind")?,
            "researchStatus" => get(row, "research_status")?,
        })?;
    }
    let reviews = root.join("data/reviews/epoch-reviews.json");
    if !fsio::path_exists(&reviews)? {
        return Err(PyErr::os("Review catalog is missing"));
    }
    let bundle = load_json(&reviews)?;
    for row in iterate(item(&bundle, "reviews")?)?.iter() {
        let evidence = item(row, "evidence")?;
        let identity = item(row, "id")?;
        let mappings = match dict_get(&bundle, "researchMappings")? {
            Some(mappings) => iterate(mappings)?,
            None => Cow::Owned(Vec::new()),
        };
        let mut applicability = Vec::new();
        for mapping in mappings.iter() {
            if get(mapping, "reviewId")? == *identity {
                applicability.push(mapping.clone());
            }
        }
        records.add(pydict! {
            "id" => identity.clone(),
            "kind" => "review-finding",
            "origin" => "reviewer_finding",
            "sourceUrl" => item(row, "reviewUrl")?.clone(),
            "publishedAt" => get(row, "reviewedAt")?,
            "checkedAt" => get(row, "checkedAt")?,
            "contentHash" => get(evidence, "sha256")?,
            "contentHashBasis" => "captured-source-bytes",
            "provenanceSourcePath" => get(evidence, "rawPath")?,
            "checkedAtOrigin" => "source-acquisition",
            "evidenceStatus" => "scoped-review",
            "scope" => get(row, "benchmarkVersion")?,
            "familyId" => get(row, "benchmarkFamily")?,
            "verdict" => item(row, "verdict")?.clone(),
            "applicability" => Value::List(applicability),
        })?;
    }
    // Requests name evidence by text identity, so only text-keyed records are reachable.
    Ok(records.0.0.into_values().filter_map(|(key, record)| Some((key.as_str()?.to_owned(), record))).collect())
}

/// A finite numeric score observation for exactly this model.
fn numeric_observation(row: &Value, model_id: &str) -> PyResult<bool> {
    let value = row.get("value").unwrap_or(&Value::Null);
    if row.get("kind").is_none_or(|kind| *kind != Value::from("score-observation"))
        || row.get("modelId").is_none_or(|id| *id != Value::from(model_id))
    {
        return Ok(false);
    }
    Ok(match value {
        Value::Int(_) => true,
        Value::Float(f) => f.is_finite(),
        // `math.isfinite` converts the integer first, which overflows past the float range.
        Value::BigInt(digits) => int_to_float(digits)?.is_finite(),
        _ => false,
    })
}

/// A validated budget figure. Python compares `Decimal(str(x))` values: a float's shortest
/// repr lies inside its own rounding interval, so those comparisons order exactly like the
/// floats, and validated integers (at most 1e9) are exact as floats.
fn amount(value: &Value) -> f64 {
    value.as_number().expect("validated budget figure")
}

/// `str(Decimal(str(x)))` for a validated int or finite float.
fn decimal_string(value: &Value) -> String {
    let literal = match value {
        Value::Float(f) => float_repr(*f),
        other => crate::py::obj::py_str(other),
    };
    let (sign, rest) = literal.strip_prefix('-').map_or(("", literal.as_str()), |rest| ("-", rest));
    let (mantissa, exponent) = match rest.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, exponent.parse::<i64>().expect("float repr exponent")),
        None => (rest, 0),
    };
    let (int_part, frac_part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = format!("{int_part}{frac_part}");
    let coefficient = match digits.trim_start_matches('0') {
        "" => "0",
        trimmed => trimmed,
    };
    let exp = exponent - frac_part.len() as i64;
    let leftdigits = exp + coefficient.len() as i64;
    let dotplace = if exp <= 0 && leftdigits > -6 { leftdigits } else { 1 };
    let (int_text, frac_text) = if dotplace <= 0 {
        ("0".to_owned(), format!(".{}{coefficient}", "0".repeat(dotplace.unsigned_abs() as usize)))
    } else if dotplace as usize >= coefficient.len() {
        (format!("{coefficient}{}", "0".repeat(dotplace as usize - coefficient.len())), String::new())
    } else {
        (coefficient[..dotplace as usize].to_owned(), format!(".{}", &coefficient[dotplace as usize..]))
    };
    let exponent_text = if leftdigits == dotplace { String::new() } else { format!("E{:+}", leftdigits - dotplace) };
    format!("{sign}{int_text}{frac_text}{exponent_text}")
}

fn texts(value: &Value) -> Vec<&str> {
    value.as_list().expect("validated list").iter().map(|item| item.as_str().expect("validated text")).collect()
}

fn text_set(value: &Value) -> BTreeSet<&str> {
    texts(value).into_iter().collect()
}

fn field<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).expect("validated field")
}

struct Evaluation<'a> {
    id: &'a str,
    eligible: bool,
    resources: [f64; 3],
    row: Value,
}

impl Evaluation<'_> {
    /// No worse on every declared resource ceiling and better on at least one.
    fn dominates(&self, other: &Self) -> bool {
        let pairs = self.resources.iter().zip(&other.resources);
        pairs.clone().all(|(a, b)| a <= b) && pairs.into_iter().any(|(a, b)| a < b)
    }
}

/// `value.isoformat()` with a `Z` suffix for UTC.
fn timestamp(moment: &DateTime) -> String {
    moment.isoformat().replace("+00:00", "Z")
}

/// Evaluate every candidate against the caller's hypothetical policy and propose a review
/// candidate only when exactly one eligible configuration is resource-nondominated.
pub fn propose(request: &Value, catalog: Option<&Catalog>, now: Option<DateTime>) -> PyResult<Value> {
    let req = validate_request(request)?;
    let empty = Catalog::new();
    let catalog = catalog.unwrap_or(&empty);
    let (task, policy) = (field(&req, "task"), field(&req, "policy"));
    let router = field(&req, "router").as_str().expect("validated router");
    let minimum = field(policy, "minEvidenceCount").as_int().expect("validated count").max(1) as usize;
    let mut required = text_set(field(task, "requiredCapabilities"));
    required.insert(ROUTERS.iter().find(|(id, _, _)| *id == router).expect("validated router").1);
    let task_ids = text_set(field(task, "evidenceIds"));
    let unknown_task_ids: Vec<&str> = task_ids.iter().copied().filter(|id| !catalog.contains_key(*id)).collect();
    let approved = texts(field(policy, "approvedCandidateIds"));
    let (allowed_tools, allowed_skills) =
        (text_set(field(policy, "allowedTools")), text_set(field(policy, "allowedSkills")));
    let allow_remote = field(policy, "allowRemoteProcessing") == &Value::Bool(true);
    let confidential = field(task, "privacy").as_str() == Some("confidential");
    let candidates = field(&req, "candidates").as_list().expect("validated candidates");
    let mut evaluations = Vec::with_capacity(candidates.len());
    let mut evidence_used: BTreeMap<&str, Value> = BTreeMap::new();
    for candidate in candidates {
        let system = field(candidate, "system");
        let id = field(candidate, "id").as_str().expect("validated id");
        let candidate_ids = text_set(field(candidate, "evidenceIds"));
        let known_ids: Vec<&str> =
            task_ids.iter().copied().filter(|id| candidate_ids.contains(id) && catalog.contains_key(*id)).collect();
        for identity in &known_ids {
            evidence_used.insert(*identity, catalog[*identity].clone());
        }
        let model_id = field(system, "modelId").as_str().expect("validated model");
        let mut usable_ids = Vec::new();
        for identity in &known_ids {
            if router != "model-config" || numeric_observation(&catalog[*identity], model_id)? {
                usable_ids.push(*identity);
            }
        }
        let budget = field(system, "budget");
        let mut reasons = Vec::new();
        if !approved.contains(&id) {
            reasons.push("candidate_not_in_hypothetical_allowlist");
        }
        if !texts(field(candidate, "routers")).contains(&router) {
            reasons.push("router_not_supported");
        }
        let capabilities = text_set(field(candidate, "capabilities"));
        if !required.is_subset(&capabilities) {
            reasons.push("required_capability_not_declared");
        }
        if !text_set(field(system, "tools")).is_subset(&allowed_tools) {
            reasons.push("tool_not_allowed");
        }
        if !text_set(field(system, "skills")).is_subset(&allowed_skills) {
            reasons.push("skill_not_allowed");
        }
        let remote = field(system, "processing").as_str() == Some("remote")
            || field(field(system, "memory"), "scope").as_str() == Some("remote");
        if remote && (!allow_remote || confidential) {
            reasons.push("remote_processing_not_allowed");
        }
        for (key, ceiling, reason) in [
            ("costUSD", "maxCostUSD", "cost_budget_exceeded"),
            ("durationSeconds", "maxDurationSeconds", "duration_budget_exceeded"),
            ("calls", "maxCalls", "call_budget_exceeded"),
        ] {
            if amount(field(budget, key)) > amount(field(policy, ceiling)) {
                reasons.push(reason);
            }
        }
        let verified = field(field(system, "verifier"), "required") == &Value::Bool(true);
        if matches!(router, "evidence-review" | "model-config" | "workflow" | "recovery") && !verified {
            reasons.push("required_verifier_missing");
        }
        let version = lower(field(system, "modelVersion").as_str().expect("validated version"));
        if matches!(strip(&version), "latest" | "auto" | "unknown" | "default") {
            reasons.push("model_version_not_pinned");
        }
        if !unknown_task_ids.is_empty() || candidate_ids.iter().any(|id| !catalog.contains_key(*id)) {
            reasons.push("unknown_evidence_reference");
        }
        if usable_ids.len() < minimum {
            reasons.push("insufficient_evidence");
        }
        let uncovered = task_ids.iter().any(|id| !usable_ids.contains(id));
        if uncovered {
            reasons.push("task_evidence_not_covered");
        }
        if router == "model-config" && !known_ids.is_empty() && usable_ids.is_empty() {
            reasons.push("exact_model_numeric_evidence_missing");
        }
        if matches!(router, "workflow" | "recovery") && amount(field(budget, "durationSeconds")) <= 0.0 {
            reasons.push("positive_duration_bound_required");
        }
        let coverage = if usable_ids.is_empty() {
            0
        } else if uncovered {
            1
        } else if usable_ids.len() < minimum {
            2
        } else {
            3
        };
        let eligible = reasons.is_empty();
        let row = pydict! {
            "candidateId" => id,
            "label" => field(candidate, "label").clone(),
            "eligible" => eligible,
            "reasonCodes" => strings(&reasons),
            "knownEvidenceIds" => strings(&known_ids),
            "usableEvidenceIds" => strings(&usable_ids),
            "configuration" => system.clone(),
            "configurationOrigin" => "caller_declared_not_execution_verified",
            "score" => pydict! {
                "type" => "score",
                "origin" => "derived_estimate",
                "mode" => "local-rules",
                "value" => coverage,
                "rubricVersion" => "reference-coverage/1",
                "rubric" => rubric(),
                "probabilities" => Value::Null,
                "confidence" => Value::Null,
                "meaning" => "Reference coverage only; not performance, quality or probability.",
            },
            "noul" => pydict! {
                "type" => "noul",
                "status" => "disabled",
                "value" => Value::Null,
                "reason" => "Semantic provider not configured; deterministic eligibility is a separate boolean.",
            },
            "declaredCost" => pydict! {
                "amount" => decimal_string(field(budget, "costUSD")),
                "currency" => "USD",
                "origin" => "caller_estimate",
                "basis" => "Caller-declared ceiling; no rate-card calculation or measured usage.",
                "exclusions" => "Completeness of infrastructure, human review, retry and verification costs is not established.",
            },
        };
        let resources = ["costUSD", "durationSeconds", "calls"].map(|key| amount(field(budget, key)));
        evaluations.push(Evaluation { id, eligible, resources, row });
    }
    let eligible: Vec<&Evaluation> = evaluations.iter().filter(|row| row.eligible).collect();
    // Only choose a configuration that dominates every other eligible one on all declared
    // resource ceilings. Otherwise surface the Pareto alternatives.
    let mut pareto: Vec<&Evaluation> =
        eligible.iter().copied().filter(|row| !eligible.iter().any(|other| other.dominates(row))).collect();
    pareto.sort_by_key(|row| row.id);
    let chosen = if pareto.len() == 1 { Some(pareto[0]) } else { None };
    let reason_code = if chosen.is_some() {
        "single_resource_nondominated_review_candidate"
    } else if !eligible.is_empty() {
        "resource_tradeoff_requires_review"
    } else {
        "no_eligible_candidates"
    };
    // Canonical order makes audit identities independent of client list order.
    let mut canonical = req.clone();
    let canonical_candidates = canonical.get_mut("candidates").and_then(Value::as_list_mut).expect("validated");
    canonical_candidates.sort_by(|a, b| field(a, "id").as_str().cmp(&field(b, "id").as_str()));
    let mut references = task_ids.clone();
    for candidate in candidates {
        references.extend(texts(field(candidate, "evidenceIds")));
    }
    let referenced: Dict =
        references.iter().map(|id| ((*id).to_owned(), catalog.get(*id).cloned().unwrap_or(Value::Null))).collect();
    let digest = state_hash(&pydict! {
        "request" => canonical,
        "referencedEvidence" => Value::Dict(referenced),
        "policyVersion" => POLICY_VERSION,
    })?;
    let moment = match now {
        Some(now) => now.to_utc().ok_or_else(|| invalid("now: timezone is required"))?,
        None => DateTime::now_utc(),
    };
    let expires = DateTime::from_epoch_micros_utc(moment.epoch_micros().expect("aware") + 15 * 60 * 1_000_000);
    let mut sorted: Vec<&Evaluation> = evaluations.iter().collect();
    sorted.sort_by_key(|row| row.id);
    let mut eligible_ids: Vec<&str> = eligible.iter().map(|row| row.id).collect();
    eligible_ids.sort_unstable();
    let mut excluded_ids: Vec<&str> = evaluations.iter().filter(|row| !row.eligible).map(|row| row.id).collect();
    excluded_ids.sort_unstable();
    let alternatives: Vec<&str> = pareto
        .iter()
        .filter(|row| chosen.is_none_or(|chosen| !std::ptr::eq(**row, chosen)))
        .map(|row| row.id)
        .collect();
    Ok(pydict! {
        "schemaVersion" => SCHEMA_VERSION,
        "decisionId" => format!("advisory-{}", &digest[..24]),
        "stateHash" => digest.clone(),
        "policyVersion" => POLICY_VERSION,
        "mode" => "local-rules",
        "router" => router,
        "status" => if chosen.is_some() { "proposed" } else { "abstained" },
        "createdAt" => timestamp(&moment),
        "expiresAt" => timestamp(&expires),
        "proposal" => pydict! {
            "type" => "choice",
            "candidateId" => chosen.map_or(Value::Null, |row| Value::from(row.id)),
            "reasonCodes" => pylist![reason_code],
            "probabilities" => Value::Null,
            "confidence" => Value::Null,
            "origin" => "derived_estimate",
        },
        "evaluations" => Value::List(sorted.iter().map(|row| row.row.clone()).collect()),
        "eligibleCandidateIds" => strings(&eligible_ids),
        "excludedCandidateIds" => strings(&excluded_ids),
        "alternativeCandidateIds" => strings(&alternatives),
        "evidence" => Value::List(evidence_used.into_values().collect()),
        "unknownEvidenceIds" => strings(&unknown_task_ids),
        "qualityEstimate" => pydict! {
            "state" => "unknown",
            "reason" => "No validated task-outcome or transfer estimate is supplied; benchmark scores do not establish deployment success.",
        },
        "fallback" => "Review evidence or revise the hypothetical candidate set; preserve all denials and remaining budget.",
        "approvalRequirements" => pylist!["Any acquisition, installation, provider call or workflow execution requires the independent existing control plane."],
        "authorityGranted" => false,
        "executionPerformed" => false,
        "externalCallsMade" => 0,
        "policyScope" => "Caller-supplied hypothetical constraints; no registered allowlist or permission is changed.",
        "configurationIdentity" => "Exact supplied IDs and versions retained; declared configuration is not verified deployment identity.",
        "freshness" => "Pinned repository evidence with recorded dates; this call does not fetch or prove present-day freshness.",
        "limitations" => pylist![
            "Local eligibility checks use declared capabilities and estimated resource ceilings, not measured performance.",
            "Research records and scoped reviews are not model score observations; review verdicts are not inherited across releases.",
            "Resource dominance proposes a review candidate only; no quality floor is claimed.",
            "Recompute after any evidence, policy, candidate or task change and after expiry.",
        ],
        "jev" => jev(),
    })
}

/// A valid request that asks for local review of one evidence record.
pub fn example_request(evidence_id: &str) -> Value {
    let candidate = pydict! {
        "id" => "manual-evidence-review",
        "label" => "Local evidence review",
        "routers" => pylist!["evidence-review"],
        "capabilities" => pylist!["provenance-review"],
        "evidenceIds" => pylist![evidence_id],
        "system" => pydict! {
            "modelId" => "local-rules",
            "modelVersion" => "unibench-advisory-v1",
            "reasoning" => "deterministic",
            "harness" => "local-evidence-review-v1",
            "tools" => pylist!["read-local-evidence"],
            "skills" => pylist![],
            "memory" => pydict! { "mode" => "none", "scope" => "local" },
            "budget" => pydict! { "costUSD" => 0, "durationSeconds" => 60, "calls" => 0 },
            "verifier" => pydict! { "id" => "human-evidence-review", "required" => true },
            "processing" => "local",
        },
    };
    pydict! {
        "schemaVersion" => 1,
        "router" => "evidence-review",
        "task" => pydict! {
            "id" => format!("review-{evidence_id}"),
            "goal" => "Review the exact source scope and unresolved evidence; do not execute or publish.",
            "privacy" => "public",
            "requiredCapabilities" => pylist!["provenance-review"],
            "evidenceIds" => pylist![evidence_id],
        },
        "policy" => pydict! {
            "approvedCandidateIds" => pylist!["manual-evidence-review"],
            "allowedTools" => pylist!["read-local-evidence"],
            "allowedSkills" => pylist![],
            "allowRemoteProcessing" => false,
            "maxCostUSD" => 0,
            "maxDurationSeconds" => 60,
            "maxCalls" => 0,
            "minEvidenceCount" => 1,
        },
        "candidates" => pylist![candidate],
    }
}

/// The published advisory contract: routers, limits, proposal types and examples.
pub fn advisory_contract() -> Value {
    let routers = ROUTERS
        .iter()
        .map(|(id, capability, description)| {
            pydict! { "id" => *id, "requiredCapability" => *capability, "description" => *description }
        })
        .collect();
    pydict! {
        "schemaVersion" => SCHEMA_VERSION,
        "policyVersion" => POLICY_VERSION,
        "mode" => "local-rules",
        "jev" => jev(),
        "routers" => Value::List(routers),
        "limits" => pydict! {
            "candidates" => 32,
            "evidenceIdsPerObject" => 64,
            "toolsOrSkillsPerObject" => 32,
            "proposalExpirySeconds" => 900,
        },
        "proposalTypes" => pydict! {
            "choice" => "Local selected review candidate or null; no probability distribution or confidence.",
            "score" => "Deterministic 0–3 reference-coverage rubric; not source measurements or model ability.",
            "noul" => "Disabled binary semantic assessment; value null, no confidence field.",
        },
        "authorityGranted" => false,
        "executionPerformed" => false,
        "policyScope" => "Hypothetical caller constraints only; registered permissions are never modified.",
        "exampleRequest" => example_request("weirdml-v2"),
        "questions" => semantic_questions(),
        "semanticReviewExample" => pydict! {
            "schemaVersion" => 1,
            "provider" => "local-rules",
            "question" => "document_kind",
            "evidenceId" => "weirdml-v2",
        },
        "officialReferences" => pylist![
            "https://docs.typesafe.ai/primitives/choice",
            "https://docs.typesafe.ai/primitives/score",
            "https://docs.typesafe.ai/primitives/noul",
            "https://docs.typesafe.ai/confidence",
        ],
    }
}

fn disabled_response() -> Value {
    pydict! {
        "status" => "disabled",
        "answers" => Value::Null,
        "operationalError" => pydict! { "code" => "provider_not_configured", "retryable" => false },
        "reasonCodes" => pylist!["provider_not_configured"],
    }
}

/// `explicit_roles.get(role, "insufficient_evidence")`: a role names a source type, never
/// the validity of its contents. Lists and objects are unhashable, as in a dict lookup.
fn document_role(role: Option<&Value>) -> PyResult<&'static str> {
    let Some(role) = role else {
        return Ok("insufficient_evidence");
    };
    hash_key(role)?;
    Ok(match role.as_str() {
        Some("benchmark_paper" | "benchmark_report") => "benchmark_paper_report",
        Some("methodology" | "implementation_documentation") => "methodology",
        Some("result_page") => "result_page",
        Some("announcement") => "announcement",
        Some("commentary" | "review_documentation") => "commentary",
        Some("unrelated") => "unrelated",
        _ => "insufficient_evidence",
    })
}

/// Whether a review verdict was recorded as applying to the claimed target record.
fn review_applies(state: &Value, claim: &Value) -> PyResult<bool> {
    let target = claim.get("targetRecordId").cloned().unwrap_or(Value::Null);
    let mappings = match state.get("applicability") {
        Some(mappings) => iterate(mappings)?,
        None => Cow::Owned(Vec::new()),
    };
    for mapping in mappings.iter() {
        if get(mapping, "researchRecordId")? != target {
            continue;
        }
        if !matches!(dict_get(mapping, "appliesToRecord")?, Some(Value::Bool(true))) {
            continue;
        }
        let relation = get(mapping, "relation")?;
        hash_key(&relation)?;
        if matches!(relation.as_str(), Some("exact-version" | "same-benchmark")) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn is_number(value: &Value) -> bool {
    matches!(value, Value::Int(_) | Value::BigInt(_) | Value::Float(_))
}

/// The local metadata and structured-field baseline. It reads only the identified record.
fn local_rules(request: &Value, state: Option<&Value>) -> PyResult<Value> {
    let question = request.get_str("question").expect("validated question");
    let mut choice = "insufficient_evidence";
    let mut reasons = Vec::new();
    let mut proof = Value::Null;
    match state {
        None => reasons.push("unknown_evidence_reference"),
        Some(state) if question == "document_kind" => {
            let kind = state.get("kind");
            choice = if kind == Some(&Value::from("score-source")) {
                "result_page"
            } else if kind == Some(&Value::from("review-finding")) {
                "commentary"
            } else {
                document_role(state.get("referenceRole"))?
            };
            reasons.push(if choice != "insufficient_evidence" {
                "metadata_role_rule"
            } else {
                "ambiguous_or_missing_document_role"
            });
        }
        Some(state) => {
            let claim = request.get("claim").expect("validated claim");
            let name = claim.get_str("field").expect("validated field");
            if state.get("id").is_none_or(|id| id != field(claim, "subjectId")) {
                reasons.push("claim_subject_mismatch");
            } else if state.get(name).is_none_or(Value::is_null) {
                reasons.push("asserted_field_missing");
            } else if name == "verdict" && !review_applies(state, claim)? {
                reasons.push("review_scope_not_applicable");
            } else if claim.get("targetRecordId").is_some() && name != "verdict" {
                reasons.push("cross_record_claim_not_supported");
            } else {
                let (actual, expected) = (field(state, name), field(claim, "expectedValue"));
                // Python's True == 1 must not turn a boolean into a score.
                let number_pair = is_number(actual) && is_number(expected);
                let equal = actual == expected && (number_pair || actual.type_name() == expected.type_name());
                choice = if equal { "supported" } else { "contradicted" };
                reasons.push(if equal { "exact_record_field_equal" } else { "exact_record_field_differs" });
                let copy = |key: &str| state.get(key).cloned().unwrap_or(Value::Null);
                proof = pydict! {
                    "kind" => "structured-record-field",
                    "recordId" => field(state, "id").clone(),
                    "field" => name,
                    "originalValue" => actual.clone(),
                    "sourceUrl" => copy("sourceUrl"),
                    "contentHash" => copy("contentHash"),
                    "contentHashBasis" => copy("contentHashBasis"),
                    "provenanceSourcePath" => copy("provenanceSourcePath"),
                    "checkedAtOrigin" => copy("checkedAtOrigin"),
                    "sourceUrlRole" => copy("sourceUrlRole"),
                    "scope" => copy("scope"),
                    "targetRecordId" => claim.get("targetRecordId").cloned().unwrap_or(Value::Null),
                };
            }
        }
    }
    let answer =
        pydict! { "type" => "choice", "choice" => choice, "probabilities" => Value::Null, "confidence" => Value::Null };
    let mut answers = Dict::new();
    answers.insert(question.to_owned(), answer);
    Ok(pydict! {
        "status" => if choice == "insufficient_evidence" { "abstain" } else { "ok" },
        "answers" => Value::Dict(answers),
        "operationalError" => Value::Null,
        "reasonCodes" => strings(&reasons),
        "proof" => proof,
    })
}

/// Validate a provider response at the adapter boundary; a malformed answer is never
/// repaired. Probability payloads are rejected outright.
pub fn validate_provider_response(response: &Value, question: &str) -> Value {
    let rejected = || {
        pydict! {
            "status" => "invalid_response",
            "answers" => Value::Null,
            "operationalError" => pydict! { "code" => "invalid_provider_response", "retryable" => false },
            "reasonCodes" => pylist!["invalid_provider_response"],
        }
    };
    let Some(fields) = response.as_dict() else {
        return rejected();
    };
    let status = match fields.get("status") {
        Some(Value::Str(status)) if QUESTIONS.contains(&question) && PROVIDER_STATUSES.contains(&status.as_str()) => {
            status.as_str()
        }
        _ => return rejected(),
    };
    let allowed = ["status", "answers", "operationalError", "reasonCodes", "proof"];
    if fields.keys().any(|key| !allowed.contains(&key.as_str()))
        || ["status", "answers", "operationalError"].iter().any(|key| !fields.contains_key(*key))
    {
        return rejected();
    }
    match fields.get("reasonCodes") {
        None => {}
        Some(Value::List(codes))
            if codes.len() <= 16
                && codes.iter().all(|code| code.as_str().is_some_and(|code| char_len(code) <= 180)) => {}
        Some(_) => return rejected(),
    }
    if Dump::new().dumps_strict(response).is_err() {
        return rejected();
    }
    let answers = &fields["answers"];
    if status != "ok" && status != "abstain" {
        let error_ok = fields["operationalError"].as_dict().is_some_and(|error| {
            matches!(error.get("code"), Some(Value::Str(_))) && matches!(error.get("retryable"), Some(Value::Bool(_)))
        });
        return if answers.is_null() && error_ok { response.clone() } else { rejected() };
    }
    let Some(answers) = answers.as_dict() else {
        return rejected();
    };
    if answers.len() != 1 || !answers.contains_key(question) {
        return rejected();
    }
    let Some(answer) = answers[question].as_dict() else {
        return rejected();
    };
    if answer.len() != 4
        || ["type", "choice", "probabilities", "confidence"].iter().any(|key| !answer.contains_key(*key))
    {
        return rejected();
    }
    let choice = &answer["choice"];
    if answer["type"] != Value::from("choice")
        || !question_choices(question).iter().any(|option| *choice == Value::from(*option))
        || !answer["probabilities"].is_null()
        || !answer["confidence"].is_null()
    {
        return rejected();
    }
    let insufficient = *choice == Value::from("insufficient_evidence");
    if (status == "abstain") != insufficient || !fields["operationalError"].is_null() {
        return rejected();
    }
    response.clone()
}

/// Answer one closed semantic question about one exact evidence record.
pub fn semantic_review(request: &Value, catalog: Option<&Catalog>) -> PyResult<Value> {
    let req = object(request, &["schemaVersion", "provider", "question", "evidenceId"], &["claim"], "request")?;
    schema_version(&req["schemaVersion"])?;
    let provider = one_of(&req["provider"], &["local-rules", "disabled", "jev"], "provider")?;
    let question = one_of(&req["question"], &QUESTIONS, "question")?;
    let evidence_id = text(&req["evidenceId"], "evidenceId", 180)?;
    if question == "claim_support" {
        let claim = object(
            req.get("claim").unwrap_or(&Value::Null),
            &["subjectId", "field", "expectedValue"],
            &["targetRecordId"],
            "claim",
        )?;
        text(&claim["subjectId"], "claim.subjectId", 180)?;
        one_of(&claim["field"], &CLAIM_FIELDS, "claim.field")?;
        let expected = &claim["expectedValue"];
        match expected {
            Value::Int(_) | Value::BigInt(_) | Value::Float(_) => {
                let bounded = match expected {
                    Value::Int(i) => i.unsigned_abs() <= 1_000_000_000,
                    Value::Float(f) => f.is_finite() && f.abs() <= 1e9,
                    _ => false,
                };
                if !bounded {
                    return Err(invalid("claim.expectedValue: finite bounded scalar required"));
                }
            }
            Value::Str(_) => {
                text(expected, "claim.expectedValue", 1000)?;
            }
            Value::Null | Value::Bool(_) => {}
            _ => return Err(invalid("claim.expectedValue: scalar required")),
        }
        if let Some(target) = claim.get("targetRecordId") {
            text(target, "claim.targetRecordId", 180)?;
        }
    } else if req.contains_key("claim") {
        return Err(invalid("claim: not applicable to document_kind"));
    }
    let state = catalog.and_then(|catalog| catalog.get(evidence_id)).cloned();
    let response = if provider == "local-rules" { local_rules(request, state.as_ref())? } else { disabled_response() };
    let response = validate_provider_response(&response, question);
    let digest = state_hash(&pydict! {
        "request" => request.clone(),
        "state" => state.clone().unwrap_or(Value::Null),
        "questionVersion" => question_version(question),
    })?;
    let mut out = pydict! {
        "schemaVersion" => SCHEMA_VERSION,
        "decisionId" => format!("review-{}", &digest[..24]),
        "stateHash" => digest.clone(),
        "provider" => provider,
        "mode" => if provider == "local-rules" { "local-rules" } else { "disabled" },
        "requestedModel" => Value::Null,
        "returnedModel" => Value::Null,
        "question" => question,
        "questionVersion" => question_version(question),
    };
    let fields = out.as_dict_mut().expect("dict");
    for (key, value) in response.as_dict().expect("validated response").clone() {
        fields.insert(key, value);
    }
    let tail = pydict! {
        "evidenceIds" => if state.is_some() { pylist![evidence_id] } else { pylist![] },
        "origin" => "derived_estimate",
        "authorityGranted" => false,
        "executionPerformed" => false,
        "externalCallsMade" => 0,
        "measuredProviderCost" => pydict! {
            "amount" => "0",
            "currency" => "USD",
            "basis" => "No provider requests were made; excludes local infrastructure.",
        },
        "jev" => jev(),
        "limitations" => pylist![
            "Local metadata and structured-field baseline only; no free-text semantic understanding.",
            "Supported means the specified field agrees with this exact repository record; it does not certify the original benchmark or claim calibrated correctness.",
            "No source evidence, review verdict, permission or approved configuration is changed.",
        ],
    };
    fields.extend(tail.as_dict().expect("dict").clone());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decimal_strings_match_python() {
        // str(Decimal(str(x))) from CPython 3.13.
        let cases: [(Value, &str); 10] = [
            (Value::Int(0), "0"),
            (Value::Int(1_000_000_000), "1000000000"),
            (Value::Float(0.0), "0.0"),
            (Value::Float(-0.0), "-0.0"),
            (Value::Float(1e-05), "0.00001"),
            (Value::Float(1.5e-07), "1.5E-7"),
            (Value::Float(1e16), "1E+16"),
            (Value::Float(123456789.0), "123456789.0"),
            (Value::Float(0.1), "0.1"),
            (Value::Float(5e-324), "5E-324"),
        ];
        for (value, expected) in cases {
            assert_eq!(decimal_string(&value), expected, "{value:?}");
        }
    }
}
