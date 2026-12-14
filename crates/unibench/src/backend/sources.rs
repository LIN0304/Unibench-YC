//! Fixed source mapping assembled from repository evidence, never request URLs.
//!
//! The registry is a pure function of the committed data files: the Frontier Benchmark
//! Atlas, the score reports, the release registry, the pricing sources and the reviewed
//! review and research allowlists. Its version is the SHA-256 of the canonical JSON.

use std::path::Path;

use indexmap::IndexMap;

use crate::fsio::{path_is_file, read_text};
use crate::pipeline::{glob_suffix, sha256_hex};
use crate::py::json::{self, Dict, Dump, Value};
use crate::py::obj::{
    HashKey, KeyedDict, add_str, concat, contains, dict_get, get_or, hash_key, item, iterate, py_lt, py_str, tuple_lt,
};
use crate::py::sort::sort_by_key;
use crate::py::url::{urlsplit, urlunsplit};
use crate::py::{PyErr, PyResult, idna};
use crate::{pydict, pylist};

pub const DEFAULT_RESPONSE_BYTES: i64 = 4 * 1024 * 1024;
pub const MAX_REVIEWED_RESPONSE_BYTES: i64 = 8 * 1024 * 1024;
/// The only pages reviewed for the larger response budget.
pub const LARGE_SOURCE_URLS: [&str; 2] = ["https://www.vals.ai/benchmarks/legal_research", "https://mls-bench.com/"];

/// The response budget of a source: the default, or a reviewed override for an exact URL.
pub fn response_limit(url: &str, configured: &Value) -> PyResult<i64> {
    match configured {
        Value::Null => Ok(DEFAULT_RESPONSE_BYTES),
        Value::Int(n)
            if LARGE_SOURCE_URLS.contains(&url)
                && (DEFAULT_RESPONSE_BYTES..=MAX_REVIEWED_RESPONSE_BYTES).contains(n) =>
        {
            Ok(*n)
        }
        _ => Err(PyErr::value("Response-size overrides require an exact reviewed source URL and cannot exceed 8 MiB")),
    }
}

/// The canonical form of a fixed source URL: HTTP(S) only, no credentials, default ports
/// only, an IDNA-encoded lower-case host, a path of at least `/` and no fragment.
pub fn normalized_url(value: &Value) -> PyResult<String> {
    let invalid = || PyErr::value("Invalid source URL");
    let Value::Str(text) = value else {
        return Err(invalid());
    };
    if text.chars().count() > 4096 || text.chars().any(|c| u32::from(c) < 32) {
        return Err(invalid());
    }
    let parsed = urlsplit(text)?;
    let hostname = parsed.hostname();
    let (username, password) = parsed.userinfo();
    let present = |part: Option<&str>| part.is_some_and(|p| !p.is_empty());
    let Some(hostname) = hostname.filter(|_| matches!(parsed.scheme.as_str(), "http" | "https")) else {
        return Err(PyErr::value("Source requires an HTTP(S) URL without credentials"));
    };
    if present(username) || present(password) {
        return Err(PyErr::value("Source requires an HTTP(S) URL without credentials"));
    }
    let port = parsed.port()?;
    if !matches!(port, None | Some(80) | Some(443)) {
        return Err(PyErr::value("Source port is not allowed"));
    }
    let host = idna::encode(&hostname)?.to_ascii_lowercase();
    let port = port.map(|p| format!(":{p}")).unwrap_or_default();
    let path = if parsed.path.is_empty() { "/" } else { &parsed.path };
    Ok(urlunsplit(&parsed.scheme, &format!("{host}{port}"), path, &parsed.query, ""))
}

/// `json.loads(path.read_text())`.
fn load_json(path: &Path) -> PyResult<Value> {
    Ok(json::loads(&read_text(path)?)?)
}

/// The registry under construction: sources keyed by `{kind}-{sha256(url)[:20]}`.
struct Builder {
    sources: IndexMap<String, Dict>,
    overrides: Value,
}

/// The optional arguments of one registry addition.
struct Addition<'a> {
    reference_role: &'a str,
    notes: Value,
    pricing_source: Option<&'a Value>,
}

impl Builder {
    fn add(&mut self, kind: &str, title: &Value, url: &Value, related_id: &Value, extra: Addition<'_>) -> PyResult<()> {
        if !url.truthy() {
            return Ok(());
        }
        let historical = normalized_url(url)?;
        let migration = dict_get(&self.overrides, &historical)?.filter(|m| m.truthy()).cloned();
        let normalized = match &migration {
            Some(m) => normalized_url(&get_or(m, "url", Value::Str(historical.clone()))?)?,
            None => historical.clone(),
        };
        if migration.is_some() && !normalized.starts_with("https://") {
            return Err(PyErr::value("Reviewed source migrations require HTTPS"));
        }
        let key = format!("{kind}-{}", &sha256_hex(historical.as_bytes())[..20]);
        let host = Value::from(urlsplit(&normalized)?.hostname());
        let source = self.sources.entry(key.clone()).or_insert_with(|| {
            match pydict! {
                "id" => key.as_str(), "kind" => kind, "name" => title.clone(), "title" => title.clone(),
                "url" => normalized.as_str(), "host" => host, "relatedIds" => pylist![],
                "referenceRole" => extra.reference_role, "notes" => extra.notes.clone(),
            } {
                Value::Dict(d) => d,
                _ => unreachable!("pydict! builds a dict"),
            }
        });
        if let Some(m) = &migration
            && contains(m, &Value::from("maxBytes"))?
        {
            let limit = response_limit(&historical, item(m, "maxBytes")?)?;
            source.insert("maxBytes".into(), Value::Int(limit));
        }
        if related_id.truthy() {
            let related = source.get_mut("relatedIds").expect("every source has relatedIds");
            if !contains(related, related_id)? {
                related.as_list_mut().expect("relatedIds is a list").push(related_id.clone());
            }
        }
        if let Some(pricing_source) = extra.pricing_source {
            source.insert("pricingSource".into(), pricing_source.clone());
            source.insert("modelIds".into(), get_or(pricing_source, "modelIds", pylist![])?);
        }
        if let Some(m) = migration {
            source.insert("historicalUrl".into(), Value::Str(historical));
            source.insert("migration".into(), m.clone());
            let notes = concat(&add_str(&extra.notes, " ")?, item(&m, "reason")?)?;
            source.insert("notes".into(), Value::Str(notes));
        }
        Ok(())
    }
}

/// The registry entries (ordered by kind, name and id), the benchmark coverage rows and
/// the registry version.
pub fn load_sources(root: &Path) -> PyResult<(Vec<Value>, Vec<Value>, String)> {
    let overrides_file = root.join("data/live/source-overrides.json");
    let overrides = if path_is_file(&overrides_file)? {
        get_or(&load_json(&overrides_file)?, "overrides", Value::Dict(Dict::new()))?
    } else {
        Value::Dict(Dict::new())
    };
    let mut builder = Builder { sources: IndexMap::new(), overrides };
    let plain = |notes: &str| Addition { reference_role: "primary", notes: Value::from(notes), pricing_source: None };

    let atlas = load_json(&root.join("data/raw/atlas.json"))?;
    let mut coverage = Vec::new();
    for row in iterate(item(&atlas, "benchmarks")?)?.iter() {
        let mut primary = Value::Null;
        for key in ["canonical_url", "evidence_url", "paper_url", "code_url", "dataset_url"] {
            primary = get_or(row, key, Value::Null)?;
            if primary.truthy() {
                break;
            }
        }
        if !primary.truthy() {
            return Err(PyErr::value(format!("Benchmark has no fixed source path: {}", py_str(item(row, "id")?))));
        }
        let (name, id) = (item(row, "name")?, item(row, "id")?);
        let canonical = get_or(row, "canonical_url", Value::Null)?.truthy();
        builder.add("benchmark", name, &primary, id, Addition {
            reference_role: if canonical { "canonical" } else { "report-evidence" },
            ..plain("Preserved catalog reference. Source authority and benchmark availability remain the original evidence classification.")
        })?;
        let historical = normalized_url(&primary)?;
        let migration = dict_get(&builder.overrides, &historical)?.filter(|m| m.truthy()).cloned();
        let (benchmark_id, name) = (item(row, "id")?.clone(), item(row, "name")?.clone());
        let primary_url = match &migration {
            Some(m) => normalized_url(&get_or(m, "url", Value::Str(historical.clone()))?)?,
            None => historical.clone(),
        };
        let status = item(row, "verification_status")?.clone();
        let mut references = Dict::new();
        for key in ["canonical_url", "evidence_url", "paper_url", "code_url", "dataset_url"] {
            if get_or(row, key, Value::Null)?.truthy() {
                references.insert(key.into(), item(row, key)?.clone());
            }
        }
        coverage.push(pydict! {
            "benchmarkId" => benchmark_id, "name" => name, "primaryUrl" => primary_url,
            "historicalPrimaryUrl" => historical, "verificationStatus" => status, "references" => references,
        });
    }
    for path in glob_suffix(&root.join("data/scores"), ".json") {
        let dataset = load_json(&path)?;
        for source in iterate(&get_or(&dataset, "sources", pylist![])?)?.iter() {
            let (name, url, id) = (item(source, "name")?, item(source, "url")?, item(source, "id")?);
            let notes = get_or(source, "notes", Value::from(""))?;
            builder.add("report", name, url, id, Addition { notes, ..plain("") })?;
        }
    }
    let registry = root.join("data/frontier/registry.json");
    if path_is_file(&registry)? {
        for model in iterate(&get_or(&load_json(&registry)?, "models", pylist![])?)?.iter() {
            let (name, url, id) = (item(model, "name")?, item(model, "sourceUrl")?, item(model, "id")?);
            let notes = get_or(model, "notes", Value::from(""))?;
            builder.add("release", name, url, id, Addition { notes, ..plain("") })?;
        }
    }
    let pricing = root.join("data/pricing/sources.json");
    if path_is_file(&pricing)? {
        for source in iterate(&get_or(&load_json(&pricing)?, "sources", pylist![])?)?.iter() {
            let (name, url, id) = (item(source, "name")?, item(source, "url")?, item(source, "id")?);
            let notes = get_or(source, "notes", Value::from(""))?;
            builder.add("pricing", name, url, id, Addition { notes, pricing_source: Some(source), ..plain("") })?;
        }
    }
    let reviews = root.join("data/reviews/epoch-reviews.json");
    if path_is_file(&reviews)? {
        let review_data = load_json(&reviews)?;
        for (key, title) in
            [("sourceCatalog", "Epoch benchmark review catalog"), ("methodology", "Epoch benchmark review methodology")]
        {
            if get_or(&review_data, key, Value::Null)?.truthy() {
                let url = item(item(&review_data, key)?, "url")?;
                builder.add(
                    "review",
                    &Value::from(title),
                    url,
                    &Value::from(format!("epoch-{key}")),
                    Addition {
                        reference_role: if key == "methodology" { "review-methodology" } else { "review-catalog" },
                        ..plain("Primary review documentation. No benchmark execution or score import.")
                    },
                )?;
            }
        }
        for source in iterate(&get_or(&review_data, "reviews", pylist![])?)?.iter() {
            let title = Value::from(format!("Epoch review: {}", py_str(item(source, "benchmarkName")?)));
            let (url, id) = (item(source, "reviewUrl")?, item(source, "id")?);
            builder.add("review", &title, url, id, Addition {
                reference_role: "independent-benchmark-review",
                ..plain("Dated reviewer finding. Fetching checks source changes; it does not automatically change a verdict or apply it to another version.")
            })?;
        }
    }
    let research = root.join("data/reviews/research-sources.json");
    if path_is_file(&research)? {
        // This reviewed allowlist is deliberately separate from the 190 research seeds. A
        // source fetch is not adapter activation or a measured result.
        for source in iterate(&get_or(&load_json(&research)?, "sources", pylist![])?)?.iter() {
            let (name, url, id) = (item(source, "name")?, item(source, "url")?, item(source, "researchRecordId")?);
            let notes = item(source, "notes")?.clone();
            builder.add(
                "research",
                name,
                url,
                id,
                Addition { reference_role: "reviewed-primary-research-source", notes, pricing_source: None },
            )?;
        }
    }
    let entries: Vec<Value> = builder.sources.into_values().map(Value::Dict).collect();
    let entries = sort_by_key(
        entries,
        |row| Ok([item(row, "kind")?.clone(), item(row, "name")?.clone(), item(row, "id")?.clone()]),
        |a, b| tuple_lt(a, b),
    )?;
    let encoded = Dump::new().sort_keys(true).separators(",", ":").dumps(&Value::List(entries.clone()));
    Ok((entries, coverage, sha256_hex(encoded.as_bytes())))
}

/// Every exact model in the score reports with its release, report and pricing paths.
pub fn load_model_coverage(root: &Path) -> PyResult<Vec<Value>> {
    let (mut models, mut report_urls) = (KeyedDict::default(), KeyedDict::default());
    // `modelId -> set(sourceId)`, each set in first-seen order.
    let mut reports: IndexMap<HashKey, IndexMap<HashKey, Value>> = IndexMap::new();
    for path in glob_suffix(&root.join("data/scores"), ".json") {
        let dataset = load_json(&path)?;
        let mut urls = KeyedDict::default();
        for source in iterate(&get_or(&dataset, "sources", pylist![])?)?.iter() {
            urls.insert(item(source, "id")?.clone(), item(source, "url")?.clone())?;
        }
        for (_, (key, value)) in urls.0 {
            report_urls.insert(key, value)?;
        }
        for model in iterate(&get_or(&dataset, "models", pylist![])?)?.iter() {
            let previous = models.get(item(model, "id")?)?.cloned().unwrap_or_else(|| Value::Dict(Dict::new()));
            let Some(model_fields) = model.as_dict() else {
                return Err(PyErr::type_error(format!("'{}' object is not a mapping", model.type_name())));
            };
            let mut merged = previous.as_dict().cloned().unwrap_or_default();
            for (key, value) in model_fields {
                merged.insert(key.clone(), value.clone());
            }
            let released = match get_or(model, "releasedAt", Value::Null)? {
                value if value.truthy() => value,
                _ => get_or(&previous, "releasedAt", Value::Null)?,
            };
            merged.insert("releasedAt".into(), released);
            models.insert(item(model, "id")?.clone(), Value::Dict(merged))?;
        }
        for observation in iterate(&get_or(&dataset, "observations", pylist![])?)?.iter() {
            let model_key = hash_key(item(observation, "modelId")?)?;
            let source_id = item(observation, "sourceId")?;
            let members = reports.entry(model_key).or_default();
            members.entry(hash_key(source_id)?).or_insert_with(|| source_id.clone());
        }
    }
    let pricing = root.join("data/pricing/models.json");
    let mut prices = KeyedDict::default();
    if path_is_file(&pricing)? {
        for row in iterate(&get_or(&load_json(&pricing)?, "models", pylist![])?)?.iter() {
            prices.insert(item(row, "modelId")?.clone(), row.clone())?;
        }
    }
    let entries: Vec<(Value, Value)> = models.0.into_values().collect();
    let entries = sort_by_key(entries, |(key, _)| Ok(key.clone()), py_lt)?;
    let mut result = Vec::new();
    for (model_id, model) in entries {
        let source_ids: Vec<Value> =
            reports.get(&hash_key(&model_id)?).map(|members| members.values().cloned().collect()).unwrap_or_default();
        let mut report_paths = Vec::new();
        for source_id in sort_by_key(source_ids, |v| Ok(v.clone()), py_lt)? {
            let url = report_urls.subscript(&source_id)?.clone();
            report_paths.push(pydict! { "sourceId" => source_id, "url" => url });
        }
        let (name, provider) = (item(&model, "name")?.clone(), item(&model, "provider")?.clone());
        let release = get_or(&model, "releaseSourceUrl", Value::Null)?;
        let price = prices.get(&model_id)?.cloned().unwrap_or_else(|| Value::Dict(Dict::new()));
        result.push(pydict! {
            "modelId" => model_id, "name" => name, "provider" => provider, "releaseSourceUrl" => release,
            "reports" => report_paths, "pricingSourceUrl" => get_or(&price, "sourceUrl", Value::Null)?,
            "priceStatus" => get_or(&price, "priceStatus", Value::from("not-verified"))?,
        });
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fsio::project_root;

    #[test]
    fn registry_reproduces_the_committed_file_byte_for_byte() {
        let root = project_root();
        let (sources, coverage, version) = load_sources(root).unwrap();
        let models = load_model_coverage(root).unwrap();
        let document = pydict! {
            "schemaVersion" => 1, "registryVersion" => version, "benchmarkCount" => coverage.len(),
            "sources" => sources, "benchmarks" => coverage, "models" => models,
        };
        let text = Dump::new().indent(2).ensure_ascii(false).dumps(&document) + "\n";
        let stored = std::fs::read_to_string(root.join("data/live/source-registry.json")).unwrap();
        assert!(text == stored, "the generated registry differs from data/live/source-registry.json");
    }

    #[test]
    fn rejects_dangerous_schemes_credentials_and_ports() {
        for url in [
            "file:///etc/passwd",
            "http://secret@domain.com",
            "https://domain.com:9000",
            "https://domain.com/\nheader",
            "javascript:alert(1)",
        ] {
            assert!(normalized_url(&Value::from(url)).unwrap_err().is_value_error(), "{url}");
        }
        assert_eq!(normalized_url(&Value::from("HTTPS://Example.COM")).unwrap(), "https://example.com/");
        assert_eq!(
            normalized_url(&Value::from("http://@b\u{FC}cher.de:80/a?b#c")).unwrap(),
            "http://xn--bcher-kva.de:80/a?b"
        );
    }

    #[test]
    fn larger_budgets_apply_only_to_exact_reviewed_sources() {
        assert_eq!(response_limit("https://example.com/", &Value::Null).unwrap(), DEFAULT_RESPONSE_BYTES);
        assert_eq!(
            response_limit("https://mls-bench.com/", &Value::Int(MAX_REVIEWED_RESPONSE_BYTES)).unwrap(),
            MAX_REVIEWED_RESPONSE_BYTES
        );
        for (url, limit) in [
            ("https://other.example/", Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
            ("https://mls-bench.com/other", Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
            ("https://mls-bench.com/", Value::Int(MAX_REVIEWED_RESPONSE_BYTES + 1)),
            ("https://mls-bench.com/", Value::Bool(true)),
        ] {
            assert!(response_limit(url, &limit).is_err(), "{url}");
        }
    }
}
