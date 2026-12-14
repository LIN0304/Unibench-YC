//! Source-backed release discovery must not manufacture benchmark identities.

use std::path::{Path, PathBuf};

use indexmap::IndexMap;
use unibench::backend::pricing::PriceDocument;
use unibench::backend::sources::load_sources;
use unibench::pipeline::sha256_hex;
use unibench::py::html::HtmlParser;
use unibench::py::json::{self, Value};

const NEW_MODELS: [(&str, &str, &str); 6] = [
    ("gemini-3-8-live", "2026-09-15", "Gemini 3.8 Live"),
    ("gemini-3-8-live-extended-thinking", "2026-09-15", "Gemini 3.8 Live Extended Thinking"),
    ("qwen3-8-omni-flash", "2026-09-18", "qwen3.8-omni-flash"),
    ("qwen3-8-livetranslate-flash-realtime", "2026-09-17", "qwen3.8-livetranslate-flash-realtime"),
    ("qwen-mt-uni", "2026-09-16", "qwen-mt-uni"),
    ("happyoyster-1-0-adventure", "2026-09-18", "happyoyster-1.0-adventure"),
];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn load(path: &Path) -> Value {
    json::loads(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn registry() -> Value {
    load(&root().join("data/frontier/registry.json"))
}

fn entries(registry: &Value) -> IndexMap<String, Value> {
    let rows = registry.get("models").and_then(Value::as_list).unwrap();
    rows.iter().map(|row| (row.get_str("id").unwrap().to_owned(), row.clone())).collect()
}

fn is_new(id: &str) -> bool {
    NEW_MODELS.iter().any(|(new, _, _)| *new == id)
}

fn score_datasets() -> Vec<Value> {
    let mut paths: Vec<_> = std::fs::read_dir(root().join("data/scores"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect();
    paths.sort();
    paths.iter().map(|path| load(path)).collect()
}

#[test]
fn new_releases_retain_official_capture_hashes_and_correct_source_dates() {
    let entries = entries(&registry());
    for (id, day, label) in NEW_MODELS {
        let row = &entries[id];
        let path = root().join(row.get_str("rawPath").unwrap());
        let meta = load(&path.with_extension("meta.json"));
        let content = std::fs::read(&path).unwrap();
        assert_eq!(Some(sha256_hex(&content).as_str()), row.get_str("sha256"), "{id}");
        assert_eq!(meta.get("sha256"), row.get("sha256"), "{id}");
        assert_eq!(meta.get("retrievedAt"), row.get("verifiedAt"), "{id}");
        assert_eq!(meta.get("url"), row.get("sourceUrl"), "{id}");
        assert_eq!(meta.get("httpStatus"), Some(&Value::Int(200)), "{id}");
        assert_eq!(row.get_str("releasedAt"), Some(day), "{id}");
        // The Python check fed the capture without close(): trailing data stays buffered.
        let mut document = PriceDocument::new();
        HtmlParser::new().feed(std::str::from_utf8(&content).unwrap(), &mut document).unwrap();
        let text = document.text();
        if row.get_str("provider") == Some("Google") {
            assert!(text.contains("Sep 15, 2026"), "{id}");
            assert!(text.contains("Updated September 17, 2026"), "{id}");
            assert!(text.contains(label), "{id}");
        } else {
            let marker = format!("2026年9月{}日", day[8..].parse::<u32>().unwrap());
            let (_, after) = text.split_once(&marker).unwrap_or_else(|| panic!("{id}: {marker} missing"));
            let section = after.split_once("2026年").map_or(after, |(section, _)| section);
            assert!(section.contains(label), "{id}");
        }
    }
}

#[test]
fn unimported_releases_have_no_fake_scores_or_inherited_billing() {
    let entries = entries(&registry());
    let datasets = score_datasets();
    let observations: Vec<&Value> =
        datasets.iter().flat_map(|dataset| dataset.get("observations").and_then(Value::as_list).unwrap()).collect();
    let pricing = load(&root().join("data/pricing/models.json"));
    let priced: Vec<&str> = pricing
        .get("models")
        .and_then(Value::as_list)
        .unwrap()
        .iter()
        .map(|row| row.get_str("modelId").unwrap())
        .collect();
    for (id, _, _) in NEW_MODELS {
        let row = &entries[id];
        assert_eq!(row.get("scoreModelIds"), Some(&Value::List(Vec::new())), "{id}");
        assert!(!priced.contains(&id), "{id}");
        assert!(!observations.iter().any(|observation| observation.get_str("modelId") == Some(id)), "{id}");
        assert!(row.get_str("notes").unwrap().contains("No benchmark observations or billing rates are imported"));
    }
}

#[test]
fn discovery_and_older_verification_dates_stay_separate() {
    let registry = registry();
    let models = registry.get("models").and_then(Value::as_list).unwrap();
    let older: Vec<Value> = models.iter().filter(|row| !is_new(row.get_str("id").unwrap())).cloned().collect();
    let relative = "data/frontier/raw/2026-09-12/registry-reviewed.json";
    let pinned_path = root().join(relative);
    let pinned = load(&pinned_path);
    assert_eq!(Value::List(older.clone()), *pinned.get("models").unwrap());
    let audit = load(&root().join("data/frontier/freshness-audit.json"));
    let release = audit.get("releaseRegistry").unwrap();
    assert_eq!(release.get_str("path"), Some(relative));
    assert_eq!(release.get_str("sha256"), Some(sha256_hex(&std::fs::read(&pinned_path).unwrap()).as_str()));
    let pinned_count = pinned.get("models").and_then(Value::as_list).unwrap().len();
    assert_eq!(release.get("entries").and_then(Value::as_int), Some(pinned_count as i64));
    assert!(!older.is_empty());
    assert!(older.iter().all(|row| row.get_str("verifiedAt").unwrap().starts_with("2026-09-12")));
    let latest = models.iter().map(|row| row.get_str("verifiedAt").unwrap()).max().unwrap();
    assert_eq!(registry.get_str("verifiedAt"), Some(latest));
    let scope = registry.get_str("scope").unwrap();
    assert!(scope.contains("Mixed-date"));
    assert!(scope.contains("not an exhaustive global model inventory"));
}

#[test]
fn every_discovery_entry_is_bound_to_a_registered_fixed_source() {
    let entries = entries(&registry());
    let (sources, _, _) = load_sources(&root()).unwrap();
    for (id, _, _) in NEW_MODELS {
        let matches: Vec<&Value> = sources
            .iter()
            .filter(|source| {
                source.get_str("kind") == Some("release")
                    && source
                        .get("relatedIds")
                        .and_then(Value::as_list)
                        .unwrap()
                        .iter()
                        .any(|related| related.as_str() == Some(id))
            })
            .collect();
        assert_eq!(matches.len(), 1, "{id}");
        assert_eq!(matches[0].get("url"), entries[id].get("sourceUrl"), "{id}");
    }
}
