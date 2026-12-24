//! Advisory contracts through the real loopback HTTP boundary, ported from
//! `tests/test_advisory_http.py`.

mod common;

use std::sync::Arc;

use common::{Running, Scratch, at, root};
use unibench::backend::advisory::example_request;
use unibench::backend::service::{Options, SourceService};
use unibench::py::json::{Dict, Value};
use unibench::py::{Exc, PyErr};
use unibench::pydict;

/// `setUp`: a service whose fetcher fails any call, served on a free loopback port.
struct Fixture {
    running: Running,
    cache: Scratch,
}

impl Fixture {
    fn new() -> Fixture {
        let cache = Scratch::new("advisory-http");
        let mut options = Options::new(root());
        options.cache = Some(cache.path().to_owned());
        options.fetch = Some(Arc::new(|_: &str, _: &_, _: Option<i64>| {
            Err(PyErr::new(Exc::AssertionError, "An advisory must not fetch or invoke a provider"))
        }));
        let service = SourceService::open(options).unwrap();
        Fixture { running: Running::start(service), cache }
    }

    fn service(&self) -> &Arc<SourceService> {
        self.running.service()
    }

    fn request(&self, method: &str, path: &str, body: Option<&Value>, headers: &[(&str, &str)]) -> (u16, Value) {
        let response = self.running.request(method, path, body, headers);
        (response.status, response.json())
    }

    fn states(&self) -> Vec<(String, Dict)> {
        self.service().update_states(|states| states.iter().map(|(id, state)| (id.clone(), state.clone())).collect())
    }
}

fn review_request() -> Value {
    pydict! { "schemaVersion" => 1, "provider" => "local-rules", "question" => "document_kind", "evidenceId" => "weirdml-v2" }
}

fn set(request: &mut Value, key: &str, value: Value) {
    request.as_dict_mut().unwrap().insert(key.to_owned(), value);
}

#[test]
fn contract_and_real_evidence_proposal_leave_source_service_unchanged() {
    let fixture = Fixture::new();
    let (status, contract) = fixture.request("GET", "/api/advisory/contracts", None, &[]);
    assert_eq!(status, 200);
    assert_eq!(at(&contract, "routers").py_len(), Some(6));
    assert_eq!(at(&contract, "jev").get_str("status"), Some("disabled"));
    let before = fixture.states();
    let (status, result) = fixture.request("POST", "/api/advisory/propose", Some(at(&contract, "exampleRequest")), &[]);
    assert_eq!(status, 200, "{result:?}");
    assert_eq!(result.get_str("status"), Some("proposed"));
    assert_eq!(at(&result, "evidence").as_list().unwrap()[0].get_str("id"), Some("weirdml-v2"));
    assert_eq!(at(&result, "qualityEstimate").get_str("state"), Some("unknown"));
    assert!(at(&result, "authorityGranted") == &Value::Bool(false));
    assert!(at(&result, "executionPerformed") == &Value::Bool(false));
    assert!(at(&result, "externalCallsMade") == &Value::Int(0));
    assert!(fixture.states() == before);
    assert!(!at(&fixture.service().status(), "running").truthy());
    assert_eq!(std::fs::read_dir(fixture.cache.path()).unwrap().count(), 0);
}

#[test]
fn unknown_evidence_abstains_instead_of_becoming_a_zero_score() {
    let fixture = Fixture::new();
    let (status, result) =
        fixture.request("POST", "/api/advisory/propose", Some(&example_request("missing-reference")), &[]);
    assert_eq!(status, 200, "{result:?}");
    assert_eq!(result.get_str("status"), Some("abstained"));
    assert!(at(at(&result, "proposal"), "candidateId").is_null());
    assert!(at(at(&result, "proposal"), "confidence").is_null());
    assert!(at(&result, "unknownEvidenceIds") == &Value::List(vec![Value::from("missing-reference")]));
}

#[test]
fn bad_requests_are_400_and_do_not_break_following_requests() {
    let fixture = Fixture::new();
    let changes: [(&str, Value); 4] = [
        ("schemaVersion", Value::Int(2)),
        ("router", Value::from("execute")),
        ("apiKey", Value::from("not-a-real-key")),
        // `10 ** 1000`: an integer too large for any float.
        ("maxCostUSD", Value::BigInt(format!("1{}", "0".repeat(1000)).into())),
    ];
    for (key, value) in changes {
        let mut request = example_request("weirdml-v2");
        if key == "maxCostUSD" {
            set(request.get_mut("policy").unwrap(), key, value);
        } else {
            set(&mut request, key, value);
        }
        let (status, result) = fixture.request("POST", "/api/advisory/propose", Some(&request), &[]);
        assert_eq!(status, 400, "{key}: {result:?}");
        assert!(result.get("error").is_some(), "{key}: {result:?}");
    }
    assert_eq!(fixture.request("GET", "/api/status", None, &[]).0, 200);
}

#[test]
fn same_origin_and_json_boundaries_apply_to_new_route() {
    let fixture = Fixture::new();
    let request = example_request("weirdml-v2");
    let propose = |body: &Value, headers: &[(&str, &str)]| {
        fixture.request("POST", "/api/advisory/propose", Some(body), headers).0
    };
    assert_eq!(propose(&request, &[("Origin", "https://untrusted.example")]), 403);
    assert_eq!(propose(&request, &[("Content-Type", "text/plain")]), 415);
    assert_eq!(propose(&pydict! { "large" => "x".repeat(132_000) }, &[]), 413);
    let refresh = pydict! { "router" => "evidence-review" };
    assert_eq!(fixture.request("POST", "/api/refresh", Some(&refresh), &[]).0, 400);
}

#[test]
fn semantic_pilot_and_disabled_jev_are_distinct() {
    let fixture = Fixture::new();
    let mut request = review_request();
    let (status, result) = fixture.request("POST", "/api/advisory/review", Some(&request), &[]);
    assert_eq!(status, 200, "{result:?}");
    assert_eq!(result.get_str("status"), Some("abstain"));
    assert_eq!(at(at(&result, "answers"), "document_kind").get_str("choice"), Some("insufficient_evidence"));
    set(&mut request, "provider", Value::from("jev"));
    let (status, disabled) = fixture.request("POST", "/api/advisory/review", Some(&request), &[]);
    assert_eq!(status, 200, "{disabled:?}");
    assert_eq!(disabled.get_str("status"), Some("disabled"));
    assert!(at(&disabled, "answers").is_null());
    assert!(at(&disabled, "externalCallsMade") == &Value::Int(0));
}

#[test]
fn unavailable_repository_evidence_is_an_operational_503() {
    let fixture = Fixture::new();
    fixture
        .running
        .server
        .set_evidence_loader(|_| Err(PyErr::new(Exc::AdvisoryEvidenceUnavailable, "private internal path")));
    for (path, request) in
        [("/api/advisory/propose", example_request("weirdml-v2")), ("/api/advisory/review", review_request())]
    {
        let (status, result) = fixture.request("POST", path, Some(&request), &[]);
        assert_eq!(status, 503, "{path}: {result:?}");
        assert!(result == pydict! { "error" => "Advisory evidence catalog unavailable" }, "{path}: {result:?}");
    }
    assert_eq!(fixture.request("GET", "/api/status", None, &[]).0, 200);
}
