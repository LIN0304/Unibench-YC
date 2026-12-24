//! The OpenAI importer preserves evidence and rejects invalid generated data, ported from
//! `tests/test_openai_importer.py`.

mod common;

use std::cell::Cell;
use std::path::PathBuf;
use std::process::ExitCode;

use common::{Scratch, args, mtime_ns, root, set_mtime};
use unibench::pipeline::import_openai::{Run, build, execute, main_with};
use unibench::py::json::{self, Value};

/// `setUp`: an output path in a scratch directory and the committed artifact's bytes.
struct Fixture {
    scratch: Scratch,
    target: PathBuf,
    expected: Vec<u8>,
}

impl Fixture {
    fn new() -> Fixture {
        let scratch = Scratch::new("openai-importer");
        let target = scratch.path().join("openai.json");
        Fixture { target, scratch, expected: std::fs::read(root().join("data/scores/openai.json")).unwrap() }
    }

    fn run(&self) -> Run<'static> {
        Run { target: self.target.clone(), build: &build }
    }

    /// The committed artifact parsed, with `change` applied.
    fn changed(&self, change: impl FnOnce(&mut Value)) -> Value {
        let mut data = json::loads_bytes(&self.expected).unwrap();
        change(&mut data);
        data
    }
}

fn first_row<'a>(data: &'a mut Value, collection: &str) -> &'a mut json::Dict {
    data.get_mut(collection).and_then(Value::as_list_mut).unwrap()[0].as_dict_mut().unwrap()
}

#[test]
fn check_is_read_only_for_identical_artifact() {
    let fixture = Fixture::new();
    std::fs::write(&fixture.target, &fixture.expected).unwrap();
    set_mtime(&fixture.target, 1_000_000_000);
    assert_eq!(main_with(&args(&["--check"]), &fixture.run()), ExitCode::SUCCESS);
    assert_eq!(mtime_ns(&fixture.target), 1_000_000_000);
    assert_eq!(std::fs::read(&fixture.target).unwrap(), fixture.expected);
}

#[test]
fn check_rejects_changed_line_endings_without_rewriting() {
    let fixture = Fixture::new();
    let changed = String::from_utf8(fixture.expected.clone()).unwrap().replace('\n', "\r\n");
    std::fs::write(&fixture.target, &changed).unwrap();
    assert_eq!(main_with(&args(&["--check"]), &fixture.run()), ExitCode::FAILURE);
    let error = execute(true, &fixture.run()).unwrap_err();
    assert!(error.msg.contains("does not match"), "{error:?}");
    assert_eq!(std::fs::read_to_string(&fixture.target).unwrap(), changed);
}

#[test]
fn check_missing_artifact_does_not_create_directories() {
    let fixture = Fixture::new();
    let target = fixture.scratch.path().join("missing").join("artifact.json");
    let run = Run { target: target.clone(), build: &build };
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::FAILURE);
    let error = execute(true, &run).unwrap_err();
    assert!(error.msg.contains("missing"), "{error:?}");
    assert!(!target.parent().unwrap().exists());
}

#[test]
fn rebuild_is_byte_identical() {
    let fixture = Fixture::new();
    assert_eq!(main_with(&args(&[]), &fixture.run()), ExitCode::SUCCESS);
    assert_eq!(std::fs::read(&fixture.target).unwrap(), fixture.expected);
}

#[test]
fn nonfinite_and_boolean_values_cannot_overwrite_existing_artifact() {
    let fixture = Fixture::new();
    for value in [Value::Float(f64::INFINITY), Value::Float(f64::NAN), Value::Bool(true)] {
        std::fs::write(&fixture.target, b"preserved").unwrap();
        let changed = fixture.changed(|data| {
            first_row(data, "observations").insert("value".to_owned(), value.clone());
        });
        let replaced = || Ok(changed.clone());
        let run = Run { target: fixture.target.clone(), build: &replaced };
        assert_eq!(main_with(&args(&[]), &run), ExitCode::FAILURE, "{value:?}");
        let error = execute(false, &run).unwrap_err();
        assert!(error.msg.contains("finite number"), "{value:?}: {error:?}");
        assert_eq!(std::fs::read(&fixture.target).unwrap(), b"preserved", "{value:?}");
    }
}

#[test]
fn invalid_calendar_date_is_rejected_before_write() {
    let fixture = Fixture::new();
    let changed = fixture.changed(|data| {
        first_row(data, "sources").insert("publishedAt".to_owned(), Value::from("2026-02-30"));
    });
    std::fs::write(&fixture.target, b"preserved").unwrap();
    let replaced = || Ok(changed.clone());
    let run = Run { target: fixture.target.clone(), build: &replaced };
    assert_eq!(main_with(&args(&[]), &run), ExitCode::FAILURE);
    assert_eq!(std::fs::read(&fixture.target).unwrap(), b"preserved");
}

#[test]
fn abbreviated_flags_are_rejected_without_building() {
    let fixture = Fixture::new();
    let built = Cell::new(false);
    let tracked = || {
        built.set(true);
        build()
    };
    let run = Run { target: fixture.target.clone(), build: &tracked };
    // argparse rejects the abbreviation and exits with status 2 before building.
    assert_eq!(main_with(&args(&["--chec"]), &run), ExitCode::from(2));
    assert!(!built.get());
    assert!(!fixture.target.exists());
}
