//! The historical catalog recovery validates without overwriting, ported from
//! `tests/test_catalog_recovery.py`.

mod common;

use common::{at, mtime_ns, root, unibench};
use unibench::fsio::read_text;
use unibench::pipeline::recover_catalog::extract;
use unibench::py::Exc;
use unibench::py::json::{self, Value};

#[test]
fn real_check_preserves_all_original_artifacts() {
    let files: Vec<_> = std::fs::read_dir(root().join("data/raw"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_file())
        .map(|path| {
            let content = std::fs::read(&path).unwrap();
            let timestamp = mtime_ns(&path);
            (path, content, timestamp)
        })
        .collect();
    let result = unibench().args(["recover-catalog", "--check"]).output().unwrap();
    assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    let summary = json::loads(&String::from_utf8(result.stdout).unwrap()).unwrap();
    assert!(at(&summary, "records") == &Value::Int(527));
    for (path, content, timestamp) in files {
        assert_eq!(std::fs::read(&path).unwrap(), content, "{}", path.display());
        assert_eq!(mtime_ns(&path), timestamp, "{}", path.display());
    }
}

#[test]
fn inert_json_only_recovery() {
    let source = read_text(&root().join("data/raw/benchmark_atlas.original.html")).unwrap();
    let recovered = extract(&source).unwrap();
    assert_eq!(at(&recovered, "benchmarks").as_list().unwrap()[0].get_str("id"), Some("B0001"));
    let error = extract(&(source.clone() + &source)).unwrap_err();
    assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("got 2"), "{error:?}");
}

#[test]
fn nonobject_json_has_a_clear_error() {
    for value in ["[]", "null", "42", "\"invalid\""] {
        let source = format!(r#"<script id="atlas-data" type="application/json">{value}</script>"#);
        let error = extract(&source).unwrap_err();
        assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("JSON object"), "{value}: {error:?}");
    }
}
