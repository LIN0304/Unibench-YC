//! The frontier importer command and its output transaction, ported from
//! `tests/test_frontier_importer.py`.

mod common;

use std::cell::Cell;
use std::path::PathBuf;
use std::process::ExitCode;

use common::{Scratch, args, at, entries, mtime_ns, root, set_mtime, unibench};
use indexmap::IndexMap;
use unibench::fsio::fail_replace;
use unibench::pipeline::import_frontier::{Run, execute, main_with, validate_payload};
use unibench::py::Exc;
use unibench::py::json::{self, Dump, Value};

fn artifact() -> PathBuf {
    root().join("data/scores/frontier.json")
}

/// `setUp`: an output path in a scratch directory and the committed artifact's bytes.
struct Fixture {
    scratch: Scratch,
    target: PathBuf,
    expected: Vec<u8>,
}

impl Fixture {
    fn new() -> Fixture {
        let scratch = Scratch::new("frontier-importer");
        let target = scratch.path().join("frontier.json");
        Fixture { target, scratch, expected: std::fs::read(artifact()).unwrap() }
    }

    fn run(&self) -> Run<'static> {
        Run { target: self.target.clone(), after_import: None }
    }

    /// Write `content` with a fixed old timestamp, which detects rewriting even if the
    /// bytes remain equal.
    fn preserve_marker(&self, content: &[u8]) -> i128 {
        std::fs::write(&self.target, content).unwrap();
        set_mtime(&self.target, 1_000_000_000);
        mtime_ns(&self.target)
    }

    fn assert_unchanged(&self, content: &[u8], timestamp: i128) {
        assert_eq!(std::fs::read(&self.target).unwrap(), content);
        assert_eq!(mtime_ns(&self.target), timestamp);
    }
}

fn observations_mut(payload: &mut Value) -> &mut Vec<Value> {
    payload.get_mut("observations").and_then(Value::as_list_mut).unwrap()
}

#[test]
fn check_accepts_matching_artifact_without_rewriting() {
    let fixture = Fixture::new();
    let timestamp = fixture.preserve_marker(&fixture.expected);
    assert_eq!(main_with(&args(&["--check"]), &fixture.run()), ExitCode::SUCCESS);
    let summary = execute(true, &fixture.run()).unwrap();
    assert_eq!(summary.get_str("mode"), Some("checked"));
    fixture.assert_unchanged(&fixture.expected, timestamp);
}

#[test]
fn check_rejects_value_drift_without_rewriting() {
    let fixture = Fixture::new();
    let mut changed = json::loads_bytes(&fixture.expected).unwrap();
    let observation = observations_mut(&mut changed).iter_mut().find(|o| !at(o, "value").is_null()).unwrap();
    let drifted = at(observation, "value").as_number().unwrap() + 0.01;
    observation.as_dict_mut().unwrap().insert("value".to_owned(), Value::Float(drifted));
    let content = Dump::new().indent(2).ensure_ascii(false).dumps(&changed) + "\n";
    let timestamp = fixture.preserve_marker(content.as_bytes());
    assert_eq!(main_with(&args(&["--check"]), &fixture.run()), ExitCode::FAILURE);
    // A failed check reports the error and prints no summary.
    let error = execute(true, &fixture.run()).unwrap_err();
    assert!(error.msg.contains("differs from deterministic reconstruction"), "{error:?}");
    fixture.assert_unchanged(content.as_bytes(), timestamp);
}

#[test]
fn check_requires_exact_serialization_without_rewriting() {
    let fixture = Fixture::new();
    let content = fixture.expected.strip_suffix(b"\n").unwrap().to_vec();
    let timestamp = fixture.preserve_marker(&content);
    assert_eq!(main_with(&args(&["--check"]), &fixture.run()), ExitCode::FAILURE);
    let error = execute(true, &fixture.run()).unwrap_err();
    assert!(error.msg.contains("differs from deterministic reconstruction"), "{error:?}");
    fixture.assert_unchanged(&content, timestamp);
}

#[test]
fn check_missing_artifact_does_not_create_output_directory() {
    let fixture = Fixture::new();
    let target = fixture.scratch.path().join("not-created").join("frontier.json");
    let run = Run { target: target.clone(), after_import: None };
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::FAILURE);
    let error = execute(true, &run).unwrap_err();
    assert!(error.msg.contains("Score artifact is missing"), "{error:?}");
    assert!(!target.parent().unwrap().exists());
}

#[test]
fn unknown_argument_is_rejected_before_building() {
    let fixture = Fixture::new();
    let timestamp = fixture.preserve_marker(b"existing artifact\n");
    for argument in ["--chek", "--chec"] {
        let built = Cell::new(false);
        let tracked = |_: &mut IndexMap<String, Value>| built.set(true);
        let run = Run { target: fixture.target.clone(), after_import: Some(&tracked) };
        assert_eq!(main_with(&args(&[argument]), &run), ExitCode::from(2), "{argument}");
        assert!(!built.get(), "{argument} started a build");
    }
    fixture.assert_unchanged(b"existing artifact\n", timestamp);
}

#[test]
fn invalid_generated_date_cannot_overwrite_artifact() {
    let fixture = Fixture::new();
    let timestamp = fixture.preserve_marker(b"existing artifact\n");
    let introduce_invalid_date = |observations: &mut IndexMap<String, Value>| {
        let observation = observations.values_mut().next().unwrap();
        observation.as_dict_mut().unwrap().insert("date".to_owned(), Value::from("1900-01-01"));
    };
    let run = Run { target: fixture.target.clone(), after_import: Some(&introduce_invalid_date) };
    assert_eq!(main_with(&args(&[]), &run), ExitCode::FAILURE);
    let error = execute(false, &run).unwrap_err();
    assert!(error.msg.contains("Publication date mismatch"), "{error:?}");
    fixture.assert_unchanged(b"existing artifact\n", timestamp);
}

#[test]
fn normal_rebuild_reproduces_all_preserved_artifact_bytes() {
    let fixture = Fixture::new();
    assert_eq!(main_with(&args(&[]), &fixture.run()), ExitCode::SUCCESS);
    assert_eq!(std::fs::read(&fixture.target).unwrap(), fixture.expected);
    let summary = execute(false, &fixture.run()).unwrap();
    assert_eq!(summary.get_str("mode"), Some("rebuilt"));
    assert_eq!(std::fs::read(&fixture.target).unwrap(), fixture.expected);
}

#[test]
fn invalid_matching_calendar_dates_are_rejected() {
    let fixture = Fixture::new();
    let mut payload = json::loads_bytes(&fixture.expected).unwrap();
    let source = payload.get_mut("sources").and_then(Value::as_list_mut).unwrap()[0].as_dict_mut().unwrap();
    source.insert("publishedAt".to_owned(), Value::from("2026-02-30"));
    let source_id = source["id"].clone();
    for observation in observations_mut(&mut payload) {
        if at(observation, "sourceId") == &source_id {
            observation.as_dict_mut().unwrap().insert("date".to_owned(), Value::from("2026-02-30"));
        }
    }
    let error = validate_payload(&payload).unwrap_err();
    assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("Invalid calendar date"), "{error:?}");
}

#[test]
fn failed_atomic_replace_preserves_previous_artifact() {
    let fixture = Fixture::new();
    let timestamp = fixture.preserve_marker(b"existing artifact\n");
    {
        let _failure = fail_replace("simulated replace failure");
        assert_eq!(main_with(&args(&[]), &fixture.run()), ExitCode::FAILURE);
        let error = execute(false, &fixture.run()).unwrap_err();
        assert!(error.msg.contains("simulated replace failure"), "{error:?}");
    }
    fixture.assert_unchanged(b"existing artifact\n", timestamp);
    assert_eq!(entries(fixture.scratch.path()), vec![fixture.target.clone()]);
}

#[test]
fn real_cli_check_and_unknown_argument_preserve_repository_artifact() {
    let fixture = Fixture::new();
    let before = mtime_ns(&artifact());
    let checked = unibench().args(["import-frontier", "--check"]).output().unwrap();
    assert!(checked.status.success(), "{}", String::from_utf8_lossy(&checked.stderr));
    let summary = json::loads(&String::from_utf8(checked.stdout).unwrap()).unwrap();
    assert_eq!(summary.get_str("mode"), Some("checked"));
    let rejected = unibench().args(["import-frontier", "--unknown-argument"]).output().unwrap();
    assert_eq!(rejected.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&rejected.stderr).contains("unrecognized arguments"));
    assert_eq!(std::fs::read(artifact()).unwrap(), fixture.expected);
    assert_eq!(mtime_ns(&artifact()), before);
}
