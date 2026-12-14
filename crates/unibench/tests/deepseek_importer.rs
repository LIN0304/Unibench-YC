//! Current source imports cannot silently merge distinct protocols, ported from
//! `tests/test_deepseek_importer.py`.

mod common;

use std::collections::HashSet;
use std::process::ExitCode;

use common::{Scratch, args, at, mtime_ns, root};
use unibench::pipeline::import_deepseek::{CARD_SHA256, MODEL, Run, main_with, payload};
use unibench::py::json::{self, Value};

fn observations(data: &Value) -> &[Value] {
    at(data, "observations").as_list().unwrap()
}

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    at(row, key).as_str().unwrap_or_else(|| panic!("{key} is not a string"))
}

fn rows_from<'a>(data: &'a Value, table: &str) -> Vec<&'a Value> {
    observations(data).iter().filter(|o| at(o, "sourceTable").as_str() == Some(table)).collect()
}

#[test]
fn entire_card_includes_every_original_numeric_and_missing_cell() {
    let data = payload().unwrap();
    assert_eq!(observations(&data).len(), 210);
    assert_eq!(observations(&data).iter().filter(|o| at(o, "value").is_null()).count(), 31);
    let coordinates: HashSet<[String; 3]> = observations(&data)
        .iter()
        .map(|o| ["sourceTable", "sourceRow", "sourceColumn"].map(|key| json::dumps(at(o, key))))
        .collect();
    assert_eq!(coordinates.len(), 209);
    let in_table = |table: &str| coordinates.iter().filter(|c| c[0] == json::dumps(&Value::from(table))).count();
    assert_eq!(in_table("instruct"), 133);
    assert_eq!(in_table("base"), 60);
    assert_eq!(in_table("scaffolds"), 16);
}

#[test]
fn hle_paired_cell_keeps_full_and_text_only_on_distinct_protocols() {
    let data = payload().unwrap();
    let hle: Vec<&Value> = observations(&data)
        .iter()
        .filter(|o| text(o, "modelId") == MODEL && text(o, "reportedBenchmarkLabel") == "HLE (Pass@1)")
        .collect();
    assert_eq!(hle.len(), 2);
    let mut values: Vec<f64> = hle.iter().map(|o| at(o, "value").as_number().unwrap()).collect();
    values.sort_by(f64::total_cmp);
    assert_eq!(values, [36.8, 39.1]);
    assert_eq!(hle.iter().map(|o| text(o, "reportedCell")).collect::<HashSet<_>>(), HashSet::from(["36.8 (39.1†)"]));
    assert_eq!(hle.iter().map(|o| text(o, "benchmarkId")).collect::<HashSet<_>>().len(), 2);
    let text_only = hle.iter().find(|o| at(o, "value") == &Value::Float(39.1)).unwrap();
    assert!(text(text_only, "benchmarkId").contains("text-only"));
    assert!(text(text_only, "displayValue").ends_with('†'));
}

#[test]
fn all_eight_harnesses_preserve_sampling_and_network_conditions() {
    let data = payload().unwrap();
    let scaffold_rows = rows_from(&data, "scaffolds");
    assert_eq!(scaffold_rows.iter().map(|o| text(o, "modelId")).collect::<HashSet<_>>().len(), 8);
    assert_eq!(scaffold_rows.iter().map(|o| text(o, "benchmarkId")).collect::<HashSet<_>>().len(), 2);
    for o in scaffold_rows {
        let conditions = text(o, "conditions");
        assert!(conditions.contains("max_steps=500"), "{conditions}");
        assert!(conditions.contains("context=1M tokens"), "{conditions}");
        if text(o, "reportedBenchmarkLabel").contains("Terminal-Bench") {
            assert!(conditions.contains("N=3"), "{conditions}");
            assert!(conditions.contains("no network access"), "{conditions}");
        } else {
            assert!(conditions.contains("N=8"), "{conditions}");
        }
    }
}

#[test]
fn base_checkpoints_never_inherit_instruct_identity() {
    let data = payload().unwrap();
    let base = rows_from(&data, "base");
    assert!(base.iter().all(|o| text(o, "modelId").ends_with("-base")));
    assert!(base.iter().all(|o| text(o, "conditions").contains("shots=")));
    assert!(!at(&data, "benchmarks").as_list().unwrap().iter().any(|b| text(b, "name").contains("Params")));
}

#[test]
fn pinned_source_tampering_prevents_replacing_existing_output() {
    let scratch = Scratch::new("deepseek-importer");
    let target = scratch.path().join("scores.json");
    std::fs::write(&target, b"existing\n").unwrap();
    let tampered = "0".repeat(64);
    assert_ne!(tampered, CARD_SHA256);
    let run = Run { target: target.clone(), card_sha256: &tampered };
    assert_eq!(main_with(&args(&[]), &run), ExitCode::FAILURE);
    assert_eq!(std::fs::read(&target).unwrap(), b"existing\n");
}

#[test]
fn rebuild_is_deterministic_and_check_is_read_only() {
    let expected = std::fs::read(root().join("data/scores/deepseek-v4-1.json")).unwrap();
    let scratch = Scratch::new("deepseek-importer");
    let target = scratch.path().join("scores.json");
    let run = Run { target: target.clone(), card_sha256: CARD_SHA256 };
    assert_eq!(main_with(&args(&[]), &run), ExitCode::SUCCESS);
    assert_eq!(std::fs::read(&target).unwrap(), expected);
    let before = mtime_ns(&target);
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::SUCCESS);
    assert_eq!(mtime_ns(&target), before);
    std::fs::write(&target, "{}").unwrap();
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::FAILURE);
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "{}");
}
