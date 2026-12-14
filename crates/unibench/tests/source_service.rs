//! Fixed-source registry contracts and the loopback service over real HTTP, ported from
//! `tests/test_source_service.py`. (The fetcher's network-boundary cases live in
//! `tests/fetcher.rs`.)

mod common;

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Barrier, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use common::{Running, Scratch, at, root};
use unibench::backend::fetcher::Fetched;
use unibench::backend::pricing::{self, ConditionDocuments};
use unibench::backend::server::Server;
use unibench::backend::service::{Options, SourceService};
use unibench::backend::sources::{
    DEFAULT_RESPONSE_BYTES, MAX_REVIEWED_RESPONSE_BYTES, load_model_coverage, load_sources, normalized_url,
    response_limit,
};
use unibench::fsio;
use unibench::pipeline::sha256_hex;
use unibench::py::dt::DateTime;
use unibench::py::json::{self, Dict, Value};
use unibench::py::{Exc, PyErr, PyResult};
use unibench::{pydict, pylist};

fn read_json(path: &std::path::Path) -> Value {
    json::loads(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn strings(values: impl IntoIterator<Item = Value>) -> HashSet<String> {
    values.into_iter().map(|value| value.as_str().unwrap().to_owned()).collect()
}

fn list(value: &Value) -> &[Value] {
    value.as_list().unwrap()
}

fn now() -> String {
    DateTime::now_utc().isoformat()
}

// ---- FixedSourcesTests ----

#[test]
fn review_and_research_sources_use_explicit_fixed_paths_not_all_seeds() {
    let (sources, _, _) = load_sources(&root()).unwrap();
    let review_data = read_json(&root().join("data/reviews/epoch-reviews.json"));
    let research_data = read_json(&root().join("data/reviews/research-sources.json"));
    let reviews: Vec<&Value> = sources.iter().filter(|source| source.get_str("kind") == Some("review")).collect();
    let research: Vec<&Value> = sources.iter().filter(|source| source.get_str("kind") == Some("research")).collect();
    let mut expected = strings(list(at(&review_data, "reviews")).iter().map(|row| at(row, "reviewUrl").clone()));
    for key in ["sourceCatalog", "methodology"] {
        expected.insert(at(at(&review_data, key), "url").as_str().unwrap().to_owned());
    }
    assert_eq!(strings(reviews.iter().map(|source| at(source, "url").clone())), expected);
    assert_eq!(reviews.len(), 15);
    assert_eq!(
        strings(research.iter().map(|source| at(source, "url").clone())),
        strings(list(at(&research_data, "sources")).iter().map(|row| at(row, "url").clone()))
    );
    let related = strings(research.iter().flat_map(|source| list(at(source, "relatedIds")).to_vec()));
    assert_eq!(related, strings(["weirdml-v2", "weirdml-v3", "cua-bench"].map(Value::from)));
    assert_eq!(research.len(), 3);
    for source in reviews.iter().chain(&research) {
        let url = source.get_str("url").unwrap();
        let expected_id = format!("{}-{}", source.get_str("kind").unwrap(), &sha256_hex(url.as_bytes())[..20]);
        assert_eq!(source.get_str("id"), Some(expected_id.as_str()));
        assert!(source.get("pricingSource").is_none());
    }
    for review in list(at(&review_data, "reviews")) {
        assert!(reviews.iter().any(|source| list(at(source, "relatedIds")).contains(at(review, "id"))));
    }
}

#[test]
fn generated_registry_matches_current_fixed_paths() {
    let stored = read_json(&root().join("data/live/source-registry.json"));
    let (sources, coverage, version) = load_sources(&root()).unwrap();
    assert_eq!(stored.get_str("registryVersion"), Some(version.as_str()));
    assert!(at(&stored, "sources") == &Value::List(sources));
    assert!(at(&stored, "benchmarks") == &Value::List(coverage));
    assert!(at(&stored, "models") == &Value::List(load_model_coverage(&root()).unwrap()));
}

#[test]
fn every_exact_model_has_inspectable_source_paths() {
    let coverage = load_model_coverage(&root()).unwrap();
    let mut known = HashSet::new();
    for entry in std::fs::read_dir(root().join("data/scores")).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|extension| extension == "json") {
            let document = read_json(&path);
            for model in document.get("models").and_then(Value::as_list).map(Vec::as_slice).unwrap_or_default() {
                known.insert(model.get_str("id").unwrap().to_owned());
            }
        }
    }
    assert_eq!(strings(coverage.iter().map(|model| at(model, "modelId").clone())), known);
    assert!(coverage.iter().all(|model| {
        at(model, "releaseSourceUrl").truthy()
            || at(model, "reports").truthy()
            || at(model, "pricingSourceUrl").truthy()
    }));
}

#[test]
fn every_original_benchmark_has_fixed_path_and_preserved_references() {
    let (sources, coverage, version) = load_sources(&root()).unwrap();
    assert_eq!(coverage.len(), 527);
    let ids = strings(coverage.iter().map(|row| at(row, "benchmarkId").clone()));
    assert_eq!(ids, (1..528).map(|index| format!("B{index:04}")).collect());
    assert!(coverage.iter().all(|row| {
        let url = row.get_str("primaryUrl").unwrap();
        url.starts_with("https://") || url.starts_with("http://")
    }));
    assert_eq!(strings(sources.iter().map(|row| at(row, "id").clone())).len(), sources.len());
    assert_eq!(version.len(), 64);
    let covered = strings(
        sources
            .iter()
            .filter(|source| source.get_str("kind") == Some("benchmark"))
            .flat_map(|source| list(at(source, "relatedIds")).to_vec()),
    );
    assert_eq!(covered, ids);
}

#[test]
fn dangerous_url_schemes_credentials_and_ports_rejected() {
    for url in [
        "file:///etc/passwd",
        "http://secret@domain.com",
        "https://domain.com:9000",
        "https://domain.com/\nheader",
        "javascript:alert(1)",
    ] {
        let error = normalized_url(&Value::from(url)).expect_err(url);
        assert!(error.exc.is_a(Exc::ValueError), "{url}: {error:?}");
    }
}

#[test]
fn reviewed_source_migrations_preserve_historical_urls_and_versions() {
    let (sources, coverage, _) = load_sources(&root()).unwrap();
    let osworld = coverage.iter().find(|row| row.get_str("benchmarkId") == Some("B0147")).unwrap();
    assert_eq!(osworld.get_str("primaryUrl"), Some("https://osworld-v1.xlang.ai/"));
    assert_eq!(osworld.get_str("historicalPrimaryUrl"), Some("https://os-world.github.io/"));
    assert_eq!(at(osworld, "references").get_str("canonical_url"), Some("https://os-world.github.io/"));
    let source = sources.iter().find(|source| list(at(source, "relatedIds")).contains(&Value::from("B0147"))).unwrap();
    assert!(at(source, "historicalUrl") == at(osworld, "historicalPrimaryUrl"));
    assert!(at(source, "migration").get_str("reason").unwrap().contains("separate catalog record"));
    let partbench = coverage.iter().find(|row| row.get_str("benchmarkId") == Some("B0164")).unwrap();
    assert_eq!(partbench.get_str("primaryUrl"), Some("https://normal.ai/"));
}

#[test]
fn larger_response_budgets_apply_only_to_exact_reviewed_sources() {
    let (sources, _, _) = load_sources(&root()).unwrap();
    let exceptions: Vec<(String, Value)> = sources
        .iter()
        .filter_map(|source| {
            source.get("maxBytes").map(|limit| (source.get_str("url").unwrap().to_owned(), limit.clone()))
        })
        .collect();
    let mut expected = vec![
        ("https://www.vals.ai/benchmarks/legal_research".to_owned(), Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
        ("https://mls-bench.com/".to_owned(), Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
    ];
    let mut actual = exceptions;
    actual.sort_by(|a, b| a.0.cmp(&b.0));
    expected.sort_by(|a, b| a.0.cmp(&b.0));
    assert!(actual == expected, "{actual:?}");
    assert_eq!(response_limit("https://example.com/", &Value::Null).unwrap(), DEFAULT_RESPONSE_BYTES);
    for (url, limit) in [
        ("https://other.example/", Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
        ("https://mls-bench.com/other", Value::Int(MAX_REVIEWED_RESPONSE_BYTES)),
        ("https://mls-bench.com/", Value::Int(MAX_REVIEWED_RESPONSE_BYTES + 1)),
        ("https://mls-bench.com/", Value::Bool(true)),
    ] {
        let error = response_limit(url, &limit).expect_err(url);
        assert!(error.exc.is_a(Exc::ValueError), "{url} {limit:?}: {error:?}");
    }
}

// ---- SourceHTTPTests ----

/// What the fake `retrieve` returns or raises, and the URLs it was asked for.
struct Fake {
    body: Vec<u8>,
    failure: Option<String>,
    calls: Vec<String>,
}

fn fetched(url: &str, body: Vec<u8>) -> Fetched {
    Fetched {
        body,
        final_url: url.to_owned(),
        http_status: 200,
        content_type: "text/html".to_owned(),
        etag: String::new(),
        last_modified: String::new(),
    }
}

fn fake_fetch(
    fake: Arc<Mutex<Fake>>,
) -> impl Fn(&str, &HashSet<String>, Option<i64>) -> PyResult<Fetched> + Send + Sync {
    move |url, _hosts, _max_bytes| {
        let mut fake = fake.lock().unwrap();
        fake.calls.push(url.to_owned());
        if let Some(failure) = &fake.failure {
            return Err(PyErr::value(failure.clone()));
        }
        Ok(fetched(url, fake.body.clone()))
    }
}

/// `setUp`: a service over the repository with a fake fetcher and its own cache, served
/// on a free loopback port. Fields drop in order: the server stops before the cache goes.
struct Fixture {
    running: Running,
    fake: Arc<Mutex<Fake>>,
    source_id: String,
    cache: Scratch,
}

impl Fixture {
    fn new() -> Fixture {
        let cache = Scratch::new("source-service");
        let fake =
            Arc::new(Mutex::new(Fake { body: b"first verified source body".to_vec(), failure: None, calls: vec![] }));
        let service = open(cache.path(), Arc::new(fake_fetch(Arc::clone(&fake))));
        let source_id = service
            .sources()
            .iter()
            .find(|row| row.get_str("kind") == Some("benchmark"))
            .and_then(|row| row.get_str("id"))
            .unwrap()
            .to_owned();
        Fixture { running: Running::start(service), fake, source_id, cache }
    }

    fn service(&self) -> &Arc<SourceService> {
        self.running.service()
    }

    fn request(&self, method: &str, path: &str, body: Option<&Value>, headers: &[(&str, &str)]) -> (u16, Value) {
        let response = self.running.request(method, path, body, headers);
        (response.status, response.json())
    }

    fn set_body(&self, body: &[u8]) {
        self.fake.lock().unwrap().body = body.to_vec();
    }

    fn set_failure(&self, failure: &str) {
        self.fake.lock().unwrap().failure = Some(failure.to_owned());
    }

    fn calls(&self) -> Vec<String> {
        self.fake.lock().unwrap().calls.clone()
    }

    /// Refresh one source over HTTP and wait for the job to finish.
    fn refresh(&self, source_id: &str) -> Dict {
        let (status, result) =
            self.request("POST", "/api/refresh", Some(&pydict! { "sourceIds" => pylist![source_id] }), &[]);
        assert_eq!(status, 202, "{result:?}");
        let deadline = Instant::now() + Duration::from_secs(5);
        while at(&self.service().status(), "running").truthy() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(!at(&self.service().status(), "running").truthy());
        self.service().state_of(source_id).unwrap()
    }

    fn snapshot(&self, source_id: &str) -> Vec<u8> {
        std::fs::read(self.cache.path().join("snapshots").join(format!("{source_id}.body"))).unwrap()
    }
}

fn open(cache: &std::path::Path, fetch: Arc<unibench::backend::service::FetchFn>) -> Arc<SourceService> {
    let mut options = Options::new(root());
    options.cache = Some(cache.to_owned());
    options.fetch = Some(fetch);
    options.workers = 2;
    SourceService::open(options).unwrap()
}

fn field<'a>(state: &'a Dict, key: &str) -> &'a Value {
    state.get(key).unwrap_or_else(|| panic!("missing state field {key:?}"))
}

#[test]
fn status_registry_pagination_and_coverage() {
    let fixture = Fixture::new();
    let (status, result) = fixture.request("GET", "/api/status", None, &[]);
    assert_eq!(status, 200);
    assert!(!at(at(&result, "monitor"), "enabled").truthy());
    assert!(at(at(&result, "coverage"), "withFixedSource") == &Value::Int(527));
    let (status, result) = fixture.request("GET", "/api/sources?kind=benchmark&limit=5&offset=2", None, &[]);
    assert_eq!(status, 200);
    let rows = list(at(&result, "sources"));
    assert_eq!(rows.len(), 5);
    assert!(rows.iter().all(|row| at(row, "state").get_str("status") == Some("pending")));
    assert_eq!(fixture.request("GET", "/api/sources?limit=not-number", None, &[]).0, 400);
    let (_, pricing) = fixture.request("GET", "/api/sources?kind=price&limit=100", None, &[]);
    assert!(at(&pricing, "total").as_int().unwrap() > 0);
    assert!(list(at(&pricing, "sources")).iter().all(|row| row.get_str("kind") == Some("pricing")));
}

#[test]
fn first_check_change_unchanged_and_failure_preserve_last_good_snapshot() {
    let fixture = Fixture::new();
    let id = fixture.source_id.clone();
    let first = fixture.refresh(&id);
    assert!(field(&first, "firstCheck").truthy());
    assert!(!field(&first, "contentChanged").truthy());
    assert_eq!(field(&first, "status").as_str(), Some("unchanged"));
    let second = fixture.refresh(&id);
    assert!(!field(&second, "firstCheck").truthy());
    assert!(!field(&second, "contentChanged").truthy());
    fixture.set_body(b"changed official body");
    let changed = fixture.refresh(&id);
    assert!(field(&changed, "contentChanged").truthy());
    assert!(field(&changed, "changeCount") == &Value::Int(1));
    fixture.set_failure("Source returned HTTP 403");
    let failed = fixture.refresh(&id);
    assert_eq!(field(&failed, "status").as_str(), Some("error"));
    assert!(field(&failed, "contentChanged").is_null());
    assert!(field(&failed, "sha256") == field(&changed, "sha256"));
    assert!(field(&failed, "lastSuccessAt") == field(&changed, "lastSuccessAt"));
    assert_eq!(fixture.snapshot(&id), b"changed official body");
}

#[test]
fn unknown_ids_and_arbitrary_url_cannot_trigger_network() {
    let fixture = Fixture::new();
    for data in [
        pydict! { "sourceIds" => pylist!["https://127.0.0.1/"] },
        pydict! { "url" => "https://source.example" },
        pydict! { "sourceIds" => "all" },
        pydict! { "scope" => "unknown" },
    ] {
        assert_eq!(fixture.request("POST", "/api/refresh", Some(&data), &[]).0, 400, "{data:?}");
    }
    assert!(fixture.calls().is_empty());
}

#[test]
fn csrf_and_dns_rebinding_host_headers_are_rejected() {
    let fixture = Fixture::new();
    let data = pydict! { "sourceIds" => pylist![fixture.source_id.as_str()] };
    for header in [("Origin", "https://evil.example"), ("Host", "evil.example"), ("Sec-Fetch-Site", "cross-site")] {
        assert_eq!(fixture.request("POST", "/api/refresh", Some(&data), &[header]).0, 403, "{header:?}");
    }
    assert!(fixture.calls().is_empty());
}

#[test]
fn monitor_requires_reasonable_intervals_and_explicit_boolean() {
    let fixture = Fixture::new();
    for data in [
        pydict! { "enabled" => "true" },
        pydict! { "enabled" => true, "intervalSeconds" => 1 },
        pydict! { "enabled" => true, "intervalSeconds" => 60 },
        pydict! { "enabled" => true, "intervalSeconds" => f64::NAN },
    ] {
        assert_eq!(fixture.request("POST", "/api/monitor", Some(&data), &[]).0, 400, "{data:?}");
    }
    let data =
        pydict! { "enabled" => true, "intervalSeconds" => 60, "sourceIds" => pylist![fixture.source_id.as_str()] };
    let (status, result) = fixture.request("POST", "/api/monitor", Some(&data), &[]);
    assert_eq!(status, 200);
    assert!(at(&result, "enabled").truthy());
    assert_eq!(fixture.request("POST", "/api/monitor", Some(&pydict! { "enabled" => false }), &[]).0, 200);
    assert!(!at(at(&fixture.service().status(), "monitor"), "enabled").truthy());
}

#[test]
fn static_traversal_and_unknown_api_are_not_served() {
    let fixture = Fixture::new();
    for path in ["/%2e%2e/package.json", "/.git/config", "/api/not-real"] {
        assert_eq!(fixture.request("GET", path, None, &[]).0, 404, "{path}");
    }
}

#[test]
fn concurrent_static_asset_burst_survives_a_busy_accept_loop() {
    let fixture = Fixture::new();
    let project = fixture.cache.path().join("burst-project");
    std::fs::create_dir_all(project.join("dist/assets")).unwrap();
    let body = b"verified-static-asset".repeat(8192);
    std::fs::write(project.join("dist/assets/test.js"), &body).unwrap();
    let scratch = Scratch::new("burst-cache");
    let service = open(scratch.path(), Arc::new(fake_fetch(Arc::clone(&fixture.fake))));
    service.set_root(&project);
    let server = Arc::new(Server::bind(0, Arc::clone(&service)).unwrap());
    let port = server.port();
    let gate = Arc::new(Barrier::new(49));
    let clients: Vec<_> = (0..48)
        .map(|_| {
            let gate = Arc::clone(&gate);
            thread::spawn(move || {
                gate.wait();
                let response = common::send_within(port, "GET", "/assets/test.js", None, &[], Duration::from_secs(2));
                (response.status, response.body)
            })
        })
        .collect();
    gate.wait();
    // Reproduce a browser's connection burst while the accept loop is not yet running.
    thread::sleep(Duration::from_millis(100));
    let serving = Arc::clone(&server);
    let accept_loop = thread::spawn(move || serving.serve_forever(Duration::from_millis(10)));
    for client in clients {
        let (status, received) = client.join().unwrap();
        assert_eq!(status, 200);
        assert!(received == body);
    }
    server.shutdown();
    accept_loop.join().unwrap();
    service.close();
}

#[test]
fn saved_states_restore_without_promoting_interrupted_work_to_success() {
    let fixture = Fixture::new();
    let id = fixture.source_id.clone();
    fixture.refresh(&id);
    fixture.service().update_states(|states| {
        states.get_mut(&id).unwrap().insert("status".to_owned(), Value::from("checking"));
    });
    fixture.service().save_state_now().unwrap();
    let restored = open(fixture.cache.path(), fixture.service().fetch_hook());
    let state = restored.state_of(&id).unwrap();
    assert_eq!(field(&state, "status").as_str(), Some("error"));
    assert!(field(&state, "lastSuccessAt").truthy());
    restored.close();
}

#[test]
fn malformed_saved_state_does_not_prevent_startup_or_override_fixed_source_identity() {
    let fixture = Fixture::new();
    let id = fixture.source_id.clone();
    let payloads = [
        "[]".to_owned(),
        r#"{"states": []}"#.to_owned(),
        format!(
            r#"{{"states": {{"{id}": {{"status": "wrong", "url": "https://evil.example", "changeCount": "invalid"}}}}}}"#
        ),
    ];
    for payload in payloads {
        std::fs::write(fixture.cache.path().join("state.json"), &payload).unwrap();
        let restored = open(fixture.cache.path(), fixture.service().fetch_hook());
        let listing = restored.listing("benchmark", "", 5000, &Value::Int(0));
        let public = list(at(&listing, "sources")).iter().find(|row| row.get_str("id") == Some(id.as_str())).unwrap();
        assert!(at(public, "url") == at(restored.source(&id).unwrap(), "url"), "{payload}");
        assert!(matches!(at(at(&restored.status(), "counts"), "changed"), Value::Int(_)), "{payload}");
        restored.close();
    }
}

#[test]
fn disk_and_cache_limits_preserve_previous_snapshot() {
    let fixture = Fixture::new();
    let id = fixture.source_id.clone();
    fixture.refresh(&id);
    let before = fixture.snapshot(&id);
    fixture.service().set_disk_free(|_| Ok(0));
    let state = fixture.refresh(&id);
    assert_eq!(field(&state, "status").as_str(), Some("error"));
    assert!(field(&state, "error").as_str().unwrap().contains("disk space"));
    assert_eq!(fixture.snapshot(&id), before);
    fixture.service().set_disk_free(fsio::disk_free);
    fixture.service().set_max_cache_bytes(1);
    let state = fixture.refresh(&id);
    assert_eq!(field(&state, "status").as_str(), Some("error"));
    assert!(field(&state, "error").as_str().unwrap().contains("cache reached"));
    assert_eq!(fixture.snapshot(&id), before);
}

#[test]
fn reviewed_large_page_fetch_uses_its_budget_without_relaxing_other_sources() {
    let fixture = Fixture::new();
    let source =
        fixture.service().sources().iter().find(|row| row.get_str("url") == Some("https://mls-bench.com/")).unwrap();
    let (large_id, large_url) = (source.get_str("id").unwrap().to_owned(), source.get_str("url").unwrap().to_owned());
    let body = vec![b'x'; DEFAULT_RESPONSE_BYTES as usize + 1];
    let calls = Arc::new(Mutex::new(Vec::new()));
    let (recorded, returned) = (Arc::clone(&calls), body.clone());
    fixture.service().set_fetch(move |url, _hosts, max_bytes| {
        recorded.lock().unwrap().push((url.to_owned(), max_bytes.unwrap_or(DEFAULT_RESPONSE_BYTES)));
        Ok(fetched(url, returned.clone()))
    });
    let state = fixture.refresh(&large_id);
    assert_eq!(field(&state, "status").as_str(), Some("unchanged"));
    assert!(field(&state, "bytes") == &Value::Int(body.len() as i64));
    assert_eq!(*calls.lock().unwrap(), vec![(large_url, MAX_REVIEWED_RESPONSE_BYTES)]);
    let other = fixture
        .service()
        .sources()
        .iter()
        .find(|row| row.get_str("kind") == Some("benchmark") && row.get("maxBytes").is_none())
        .and_then(|row| row.get_str("id"))
        .unwrap()
        .to_owned();
    let state = fixture.refresh(&other);
    assert_eq!(field(&state, "status").as_str(), Some("error"));
    assert!(field(&state, "error").as_str().unwrap().contains("byte limit"));
    assert_eq!(calls.lock().unwrap().last().unwrap().1, DEFAULT_RESPONSE_BYTES);
}

#[test]
fn event_history_is_bounded() {
    let fixture = Fixture::new();
    for _ in 0..300 {
        fixture.service().emit_event("test");
    }
    assert_eq!(fixture.service().event_count(), 250);
}

/// A project root holding only `data/pricing/models.json`, served by the fixture's service.
fn pricing_project(fixture: &Fixture, ledger: &Value) -> std::path::PathBuf {
    let project = fixture.cache.path().join("project");
    std::fs::create_dir_all(project.join("data/pricing")).unwrap();
    std::fs::write(project.join("data/pricing/models.json"), json::dumps(ledger)).unwrap();
    fixture.service().set_root(&project);
    project
}

fn write_cache(fixture: &Fixture, ledger: &Value) {
    std::fs::write(fixture.cache.path().join("prices.json"), json::dumps(ledger)).unwrap();
}

fn models(fixture: &Fixture) -> Vec<Value> {
    list(at(&fixture.service().prices().unwrap(), "models")).to_vec()
}

fn with(base: &Value, changes: Value) -> Value {
    let mut merged = base.as_dict().unwrap().clone();
    for (key, value) in changes.as_dict().unwrap() {
        merged.insert(key.clone(), value.clone());
    }
    Value::Dict(merged)
}

#[test]
fn empty_and_old_price_caches_cannot_hide_new_official_ledger_identities() {
    let fixture = Fixture::new();
    let first = pydict! { "modelId" => "a", "provider" => "A", "sourceUrl" => "https://a.example/pricing", "input" => 2, "verifiedAt" => "2026-09-12T10:00:00Z" };
    let second = pydict! { "modelId" => "b", "provider" => "B", "sourceUrl" => "https://b.example/pricing", "input" => Value::Null, "verifiedAt" => Value::Null };
    let base = pydict! { "asOf" => "2026-09-12", "models" => pylist![first.clone(), second.clone()] };
    pricing_project(&fixture, &base);
    write_cache(&fixture, &pydict! { "asOf" => Value::Null, "models" => pylist![] });
    assert!(models(&fixture) == vec![first.clone(), second.clone()]);
    let older = with(&first, pydict! { "input" => 1, "verifiedAt" => "2026-09-12T09:00:00Z" });
    write_cache(&fixture, &pydict! { "models" => pylist![older.clone()] });
    assert!(models(&fixture) == vec![first.clone(), second.clone()]);
    let wrong_source = with(
        &older,
        pydict! { "input" => 9, "sourceUrl" => "https://old.example/pricing", "verifiedAt" => "2026-09-12T11:00:00Z" },
    );
    write_cache(&fixture, &pydict! { "models" => pylist![wrong_source] });
    assert!(models(&fixture) == vec![first.clone(), second.clone()]);
    let newer = with(&first, pydict! { "input" => 3, "verifiedAt" => "2026-09-12T11:00:00Z" });
    write_cache(&fixture, &pydict! { "models" => pylist![newer.clone()] });
    assert!(models(&fixture) == vec![newer, second]);
}

/// The first pricing source that lists models.
fn pricing_source(fixture: &Fixture) -> Value {
    fixture
        .service()
        .sources()
        .iter()
        .find(|row| row.get_str("kind") == Some("pricing") && row.get("modelIds").is_some_and(Value::truthy))
        .unwrap()
        .clone()
}

fn model_in(models: &Value, model_id: &str) -> Value {
    list(at(models, "models")).iter().find(|model| model.get_str("modelId") == Some(model_id)).unwrap().clone()
}

#[test]
fn pricing_parse_updates_values_and_failure_marks_retained_values_stale() {
    let fixture = Fixture::new();
    let source = pricing_source(&fixture);
    let id = source.get_str("id").unwrap().to_owned();
    let model_id = list(at(&source, "modelIds"))[0].as_str().unwrap().to_owned();
    let initial = pydict! {
        "asOf" => "2026-09-12",
        "models" => pylist![pydict! {
            "modelId" => model_id.as_str(), "sourceUrl" => at(&source, "url").clone(),
            "provider" => at(at(&source, "pricingSource"), "provider").clone(),
            "input" => 1.0, "output" => 2.0, "cachedInput" => Value::Null,
            "verifiedAt" => "2026-09-12T23:00:00Z", "freshness" => pydict! { "status" => "snapshot" },
        }],
    };
    write_cache(&fixture, &initial);
    let target = model_id.clone();
    fixture.service().set_parse_prices(move |_source, _body, _content_type, ledger, _conditions| {
        let mut updated = ledger.clone();
        for model in updated.get_mut("models").and_then(Value::as_list_mut).unwrap() {
            if model.get_str("modelId") == Some(target.as_str()) {
                let model = model.as_dict_mut().unwrap();
                model.insert("input".to_owned(), Value::Float(3.0));
                model.insert("stale".to_owned(), Value::Bool(false));
                model.insert(
                    "freshness".to_owned(),
                    pydict! { "status" => "fresh", "checkedAt" => now(), "lastSuccessAt" => now() },
                );
            }
        }
        Ok(updated)
    });
    fixture.refresh(&id);
    fixture.service().set_parse_prices(pricing::parse_prices);
    let (_, payload) = fixture.request("GET", "/api/prices", None, &[]);
    let updated = model_in(&payload, &model_id);
    assert!(at(&updated, "input") == &Value::Float(3.0));
    assert_eq!(at(&updated, "freshness").get_str("status"), Some("fresh"));
    fixture.set_failure("Source returned HTTP 429");
    fixture.refresh(&id);
    let (_, payload) = fixture.request("GET", "/api/prices", None, &[]);
    let stale = model_in(&payload, &model_id);
    assert!(at(&stale, "input") == &Value::Float(3.0));
    assert!(at(&stale, "stale").truthy());
    assert_eq!(at(&stale, "freshness").get_str("status"), Some("stale"));
    assert!(at(&stale, "freshness").get_str("error").unwrap().contains("429"));
}

#[test]
fn previous_adapter_cache_needs_current_billing_condition_verification() {
    let fixture = Fixture::new();
    let source = fixture
        .service()
        .sources()
        .iter()
        .find(|row| row.get("pricingSource").and_then(|pricing| pricing.get_str("id")) == Some("openai-api-pricing"))
        .unwrap()
        .clone();
    let ledger = read_json(&root().join("data/pricing/models.json"));
    let base = model_in(&ledger, "gpt-6-astra");
    let previous = with(
        &base,
        pydict! { "input" => 99.0, "adapterVersion" => 1, "verifiedAt" => now(), "freshness" => pydict! { "status" => "fresh", "lastSuccessAt" => now() } },
    );
    write_cache(&fixture, &pydict! { "models" => pylist![previous.clone()] });
    let retained = model_in(&fixture.service().prices().unwrap(), "gpt-6-astra");
    assert!(at(&retained, "input") == &Value::Float(99.0));
    assert!(at(&retained, "stale").truthy());
    assert!(at(&retained, "freshness").get_str("error").unwrap().contains("billing conditions"));
    let conditions: Vec<Value> = fixture
        .service()
        .pricing_dependencies(source.get_str("id").unwrap())
        .iter()
        .map(|dependency| pydict! { "url" => at(dependency, "url").clone(), "modelIds" => at(dependency, "modelIds").clone() })
        .collect();
    let current = with(
        &previous,
        pydict! { "adapterVersion" => 2, "stale" => false, "conditionsSources" => Value::List(conditions) },
    );
    write_cache(&fixture, &pydict! { "models" => pylist![current] });
    let updated = model_in(&fixture.service().prices().unwrap(), "gpt-6-astra");
    assert!(at(&updated, "input") == &Value::Float(99.0));
    assert!(!at(&updated, "stale").truthy());
    assert_eq!(at(&updated, "freshness").get_str("status"), Some("fresh"));
}

#[test]
fn price_verification_expires_without_discarding_verified_values() {
    let fixture = Fixture::new();
    let model = pydict! {
        "modelId" => "ttl-fixture", "provider" => "Fixture", "sourceUrl" => "https://example.com/pricing",
        "priceStatus" => "verified", "input" => 2.0, "output" => 10.0, "verifiedAt" => "2026-09-19T12:00:00Z",
    };
    let project = pricing_project(&fixture, &pydict! { "models" => pylist![model.clone()] });
    fixture.service().set_clock(|| "2026-09-20T12:00:00+00:00".to_owned());
    assert!(models(&fixture)[0] == model);
    fixture.service().set_clock(|| "2026-09-20T12:00:01+00:00".to_owned());
    let expired = models(&fixture)[0].clone();
    assert!(at(&expired, "stale").truthy());
    assert_eq!(expired.get_str("priceStatus"), Some("verified"));
    assert!(at(&expired, "verifiedAt") == at(&model, "verifiedAt"));
    assert!(at(&expired, "input") == &Value::Float(2.0) && at(&expired, "output") == &Value::Float(10.0));
    assert_eq!(at(&expired, "freshness").get_str("reason"), Some("verification-age"));
    assert!(list(at(&read_json(&project.join("data/pricing/models.json")), "models"))[0] == model);
    let recent = with(
        &model,
        pydict! { "input" => 3.0, "verifiedAt" => "2026-09-20T11:00:00Z", "stale" => false, "freshness" => pydict! { "status" => "fresh", "lastSuccessAt" => "2026-09-20T11:00:00Z" } },
    );
    write_cache(&fixture, &pydict! { "models" => pylist![recent.clone()] });
    assert!(models(&fixture)[0] == recent);
}

#[test]
fn invalid_price_times_are_stale_and_acquisition_errors_remain_visible() {
    let fixture = Fixture::new();
    fixture.service().set_clock(|| "2026-09-20T12:00:00+00:00".to_owned());
    let mut model = Value::Null;
    for verified_at in
        [Value::Null, Value::from("invalid"), Value::from("2026-09-20T11:00:00"), Value::from("2026-09-21T00:00:00Z")]
    {
        model = pydict! { "modelId" => "ttl-fixture", "priceStatus" => "verified", "input" => 2.0, "verifiedAt" => verified_at.clone() };
        pricing_project(&fixture, &pydict! { "models" => pylist![model.clone()] });
        let result = models(&fixture)[0].clone();
        assert!(at(&result, "stale").truthy(), "{verified_at:?}");
        assert!(
            at(&result, "freshness").get_str("error").unwrap().contains("no valid verification time"),
            "{verified_at:?}"
        );
    }
    fixture.service().set_clock(|| DateTime::now_utc().isoformat());
    let failed = with(
        &model,
        pydict! { "verifiedAt" => "2026-09-12T00:00:00Z", "stale" => true, "freshness" => pydict! { "status" => "stale", "error" => "Official source returned HTTP 429" } },
    );
    let unpriced = pydict! { "modelId" => "no-rate", "priceStatus" => "unavailable", "verifiedAt" => Value::Null, "input" => Value::Null };
    pricing_project(&fixture, &pydict! { "models" => pylist![failed.clone(), unpriced.clone()] });
    assert!(models(&fixture) == vec![failed, unpriced]);
}

#[test]
fn billing_dependencies_are_fetched_outside_lock_and_required_for_fresh_prices() {
    let fixture = Fixture::new();
    let source = pricing_source(&fixture);
    let id = source.get_str("id").unwrap().to_owned();
    let source_url = source.get_str("url").unwrap().to_owned();
    let dependency_url = "https://www.openai.com/fixed-conditions";
    let dependency = pydict! { "id" => "pricing-condition-regression", "url" => dependency_url, "modelIds" => at(&source, "modelIds").clone() };
    fixture.service().set_pricing_dependencies(&id, vec![dependency]);
    let dependency_body = b"fresh billing conditions".to_vec();
    let dependency_failure = Arc::new(AtomicBool::new(false));
    let lock_held = Arc::new(AtomicBool::new(false));
    let calls = Arc::new(Mutex::new(Vec::new()));
    let service = Arc::downgrade(fixture.service());
    let (failing, held, recorded, body, page) = (
        Arc::clone(&dependency_failure),
        Arc::clone(&lock_held),
        Arc::clone(&calls),
        dependency_body.clone(),
        fixture.fake.lock().unwrap().body.clone(),
    );
    fixture.service().set_fetch(move |url, _hosts, _max_bytes| {
        if service.upgrade().is_some_and(|service| service.lock_is_owned()) {
            held.store(true, Ordering::SeqCst);
        }
        recorded.lock().unwrap().push(url.to_owned());
        if url == dependency_url && failing.load(Ordering::SeqCst) {
            return Err(PyErr::value("condition page unavailable"));
        }
        Ok(fetched(url, if url == dependency_url { body.clone() } else { page.clone() }))
    });
    let parses = Arc::new(AtomicUsize::new(0));
    let problems = Arc::new(Mutex::new(Vec::<String>::new()));
    let (counted, noted, expected_body) = (Arc::clone(&parses), Arc::clone(&problems), dependency_body.clone());
    fixture.service().set_parse_prices(
        move |_original, _body, _content_type, ledger, conditions: Option<&ConditionDocuments>| {
            counted.fetch_add(1, Ordering::SeqCst);
            let conditions = conditions.cloned().unwrap_or_default();
            let mut noted = noted.lock().unwrap();
            if conditions.keys().collect::<Vec<_>>() != vec![dependency_url] {
                noted.push(format!("condition documents {:?}", conditions.keys().collect::<Vec<_>>()));
            }
            if let Some(document) = conditions.get(dependency_url) {
                if document.body != expected_body
                    || document.checked_at.is_empty()
                    || document.final_url != dependency_url
                {
                    noted.push("condition document contents".to_owned());
                }
            }
            Ok(ledger.clone())
        },
    );
    let first = fixture.refresh(&id);
    assert_eq!(field(&first, "pricingStatus").as_str(), Some("fresh"));
    assert_eq!(fixture.snapshot("pricing-condition-regression"), dependency_body);
    dependency_failure.store(true, Ordering::SeqCst);
    let second = fixture.refresh(&id);
    assert_eq!(
        *calls.lock().unwrap(),
        vec![source_url.clone(), dependency_url.to_owned(), source_url, dependency_url.to_owned()]
    );
    assert_eq!(parses.load(Ordering::SeqCst), 1);
    assert!(problems.lock().unwrap().is_empty(), "{:?}", problems.lock().unwrap());
    assert!(!lock_held.load(Ordering::SeqCst), "a fetch ran while the service lock was held");
    assert_eq!(field(&second, "status").as_str(), Some("unchanged"));
    assert_eq!(field(&second, "pricingStatus").as_str(), Some("stale"));
    assert!(field(&second, "pricingError").as_str().unwrap().contains("Required billing-condition source"));
    assert_eq!(fixture.snapshot("pricing-condition-regression"), dependency_body);
    assert!(field(&first, "sha256") == field(&second, "sha256"));
}

#[test]
fn unsupported_price_layout_does_not_invent_numeric_values() {
    let fixture = Fixture::new();
    let source = pricing_source(&fixture);
    let id = source.get_str("id").unwrap().to_owned();
    let model_id = list(at(&source, "modelIds"))[0].as_str().unwrap().to_owned();
    let ledger = pydict! {
        "models" => pylist![pydict! {
            "modelId" => model_id.as_str(), "sourceUrl" => at(&source, "url").clone(),
            "provider" => at(at(&source, "pricingSource"), "provider").clone(),
            "verifiedAt" => "2026-09-12T23:00:00Z", "input" => Value::Null, "output" => Value::Null,
        }],
    };
    write_cache(&fixture, &ledger);
    fixture.service().set_parse_prices(|_, _, _, _, _| Err(PyErr::value("Official price table layout changed")));
    let state = fixture.refresh(&id);
    assert_eq!(field(&state, "status").as_str(), Some("unchanged"));
    assert_eq!(field(&state, "pricingStatus").as_str(), Some("stale"));
    let stale = model_in(&fixture.service().prices().unwrap(), &model_id);
    assert!(at(&stale, "input").is_null());
    assert_eq!(at(&stale, "freshness").get_str("status"), Some("stale"));
}

/// The committed ledger never repeats a model identity, so the service's per-row copies
/// (Python shared one cached row between repeats) cannot diverge.
#[test]
fn committed_pricing_ledger_has_unique_model_identities() {
    let ledger = read_json(&root().join("data/pricing/models.json"));
    let rows = list(at(&ledger, "models"));
    let identities: HashSet<String> = rows.iter().map(|row| json::dumps(at(row, "modelId"))).collect();
    assert_eq!(identities.len(), rows.len());
}

#[test]
fn a_failed_fetch_hook_error_is_recorded_not_raised() {
    let fixture = Fixture::new();
    let id = fixture.source_id.clone();
    fixture.service().set_fetch(|_, _, _| Err(PyErr::new(Exc::TimeoutError, "timed out")));
    let state = fixture.refresh(&id);
    assert_eq!(field(&state, "status").as_str(), Some("error"));
    assert_eq!(fixture.request("GET", "/api/status", None, &[]).0, 200);
}
