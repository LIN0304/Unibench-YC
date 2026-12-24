//! Negative paths for local evidence reads and artifact publication, ported from
//! `tests/test_pipeline_io.py`.

mod common;

use common::{Scratch, entries};
use unibench::fsio::{fail_replace, read_bounded, write_atomic};
use unibench::py::Exc;

#[test]
fn input_size_is_enforced_while_reading() {
    let scratch = Scratch::new("pipeline-io");
    let source = scratch.path().join("source.txt");
    std::fs::write(&source, b"12345").unwrap();
    assert_eq!(read_bounded(&source, 5).unwrap(), b"12345");
    let error = read_bounded(&source, 4).unwrap_err();
    assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("bounded input"), "{error:?}");
}

#[test]
fn success_replaces_complete_artifact_and_removes_temporary_file() {
    let scratch = Scratch::new("pipeline-io");
    let target = scratch.path().join("data").join("output.json");
    write_atomic(&target, b"old").unwrap();
    write_atomic(&target, b"new-complete").unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), b"new-complete");
    assert_eq!(entries(target.parent().unwrap()), vec![target.clone()]);
}

#[test]
fn failed_publication_preserves_previous_artifact() {
    let scratch = Scratch::new("pipeline-io");
    let target = scratch.path().join("output.json");
    std::fs::write(&target, b"previous verified artifact").unwrap();
    {
        let _failure = fail_replace("disk error");
        let error = write_atomic(&target, b"new artifact").unwrap_err();
        assert!(error.exc.is_a(Exc::OSError) && error.msg.contains("disk error"), "{error:?}");
    }
    assert_eq!(std::fs::read(&target).unwrap(), b"previous verified artifact");
    assert_eq!(entries(scratch.path()), vec![target]);
}
