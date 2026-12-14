//! `unibench recover-catalog`: validate and extract the original Frontier Benchmark Atlas data.
//!
//! The source is parsed as inert HTML and JSON. Its JavaScript is never executed.
//! The checked-in HTML was recovered through visible browser source and a local form.
//! Use --html to validate and import an explicitly provided replacement HTML artifact.

use crate::args::{Kind, Opt, Spec};
use crate::fsio::{decode_utf8, display_path, path_is_file, project_root, read_bounded, read_bytes, write_atomic};
use crate::py::json::{self, Dump, Value};
use crate::py::obj::{hash_key, item, py_str};
use crate::py::text::RE_SPACE;
use crate::py::{Exc, PyErr, PyResult};
use crate::pydict;
use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::LazyLock;

const MAX_BYTES: usize = 4_000_000;

const SPEC: Spec = Spec {
    prog: "unibench recover-catalog",
    description: "Validate and extract the original Frontier Benchmark Atlas data. The source is parsed as inert HTML and JSON. Its JavaScript is never executed. The checked-in HTML was recovered through visible browser source and a local form. Use --html to validate and import an explicitly provided replacement HTML artifact.",
    abbrev: false,
    options: &[
        Opt { flag: "--html", kind: Kind::Text, help: Some("Explicit original atlas HTML artifact to import") },
        Opt {
            flag: "--check",
            kind: Kind::Switch,
            help: Some("Validate original HTML and compare extracted JSON without writing"),
        },
    ],
};

static ATLAS_BLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r#"(?s)<script[{RE_SPACE}]+id="atlas-data"[{RE_SPACE}]+type="application/json">(.*?)</script>"#
    ))
    .unwrap()
});
static HTTP_URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"^https?://[^{RE_SPACE}]+\n?\z")).unwrap());

fn html_path() -> PathBuf {
    project_root().join("data/raw/benchmark_atlas.original.html")
}

/// Validate the embedded atlas JSON block and return it.
pub fn extract(source: &str) -> PyResult<Value> {
    let matches: Vec<&str> = ATLAS_BLOCK.captures_iter(source).map(|c| c.get(1).map_or("", |m| m.as_str())).collect();
    if matches.len() != 1 {
        return Err(PyErr::value(format!("Expected one original atlas-data JSON block, got {}", matches.len())));
    }
    let data = json::loads(matches[0])?;
    let Value::Dict(top) = &data else {
        return Err(PyErr::value("Expected an atlas JSON object"));
    };
    let benchmarks = match top.get("benchmarks") {
        Some(Value::List(rows)) if rows.len() == 527 => rows,
        Some(Value::List(rows)) => {
            return Err(PyErr::value(format!("Expected all 527 original records, got {}", rows.len())));
        }
        _ => return Err(PyErr::value("Expected all 527 original records, got invalid collection")),
    };
    if !benchmarks.iter().all(|row| matches!(row, Value::Dict(d) if matches!(d.get("id"), Some(Value::Str(_))))) {
        return Err(PyErr::value("Invalid benchmark record identity"));
    }
    let ids: Vec<&str> = benchmarks.iter().map(|row| row.get_str("id").unwrap_or_default()).collect();
    let unique: HashSet<&str> = ids.iter().copied().collect();
    if unique.len() != ids.len() {
        return Err(PyErr::value("Duplicate benchmark IDs in original artifact"));
    }
    let expected: HashSet<String> = (1..=527).map(|i| format!("B{i:04}")).collect();
    if unique.len() != expected.len() || !unique.iter().all(|id| expected.contains(*id)) {
        return Err(PyErr::value("Original ID sequence is incomplete"));
    }
    for (collection, size) in [("crosswalk", 288), ("releases", 15), ("platforms", 27), ("limitations", 12)] {
        if !matches!(top.get(collection), Some(Value::List(rows)) if rows.len() == size) {
            return Err(PyErr::value(format!("Incomplete original {collection}: expected {size}")));
        }
    }
    for mention in top["crosswalk"].as_list().into_iter().flatten() {
        let catalog_id = item(mention, "catalog_id")?;
        hash_key(catalog_id)?;
        if !catalog_id.as_str().is_some_and(|id| expected.contains(id)) {
            return Err(PyErr::value(format!("Unresolved crosswalk catalog ID: {}", py_str(catalog_id))));
        }
    }
    let mut urls = HashSet::new();
    for row in benchmarks {
        let url = item(row, "canonical_url")?;
        if url.truthy() {
            urls.insert(hash_key(url)?);
        }
    }
    if urls.len() != 446 {
        return Err(PyErr::value("Expected 446 distinct original benchmark reference URLs"));
    }
    let mut report_only = 0;
    for row in benchmarks {
        if *item(row, "verification_status")? == Value::from("report-only") {
            report_only += 1;
        }
    }
    if report_only != 66 {
        return Err(PyErr::value("Expected 66 explicitly report-only records"));
    }
    for row in benchmarks {
        if !item(row, "name")?.truthy() || !item(row, "family")?.truthy() {
            return Err(PyErr::value(format!("Missing benchmark identity: {}", py_str(item(row, "id")?))));
        }
        for field in ["canonical_url", "code_url", "dataset_url", "paper_url", "evidence_url"] {
            let Some(value) = row.get(field).filter(|v| v.truthy()) else { continue };
            let Some(url) = value.as_str() else {
                return Err(crate::py::obj::expected_string(value));
            };
            if !HTTP_URL.is_match(url) {
                return Err(PyErr::value(format!("Unexpected URL in {}.{field}", py_str(item(row, "id")?))));
            }
        }
    }
    Ok(data)
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn resolve(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf()))
}

fn run(check: bool, html_arg: Option<&str>) -> PyResult<()> {
    let default_html = html_path();
    let source_path = html_arg.map(|arg| PathBuf::from(display_path(arg))).unwrap_or_else(|| default_html.clone());
    let source_display = html_arg.map(display_path).unwrap_or_else(|| default_html.display().to_string());
    let source = decode_utf8(read_bounded(&source_path, MAX_BYTES)?)?;
    let data = extract(&source)?;
    let encoded = Dump::new().indent(2).ensure_ascii(false).dumps_strict(&data)? + "\n";
    let raw = project_root().join("data/raw");
    let target = raw.join("atlas.json");
    let benchmarks = data.get("benchmarks").and_then(Value::as_list).cloned().unwrap_or_default();
    if check {
        if !path_is_file(&target)? || read_bytes(&target)? != encoded.as_bytes() {
            return Err(PyErr::value("Catalog artifact does not match original HTML"));
        }
        println!(
            "{}",
            json::dumps(&pydict! { "mode" => "checked", "records" => benchmarks.len(), "source" => source_display })
        );
        return Ok(());
    }
    std::fs::create_dir_all(&raw).map_err(|e| crate::fsio::os_error(&e, &raw))?;
    if resolve(&source_path) != resolve(&default_html) {
        write_atomic(&default_html, source.as_bytes())?;
    }
    write_atomic(&target, encoded.as_bytes())?;
    let html_bytes = read_bytes(&default_html)?;
    let column =
        |key: &str| -> PyResult<Vec<String>> { benchmarks.iter().map(|row| item(row, key).map(py_str)).collect() };
    let top = data.as_dict().cloned().unwrap_or_default();
    let mut collection_counts = json::Dict::new();
    for (key, value) in &top {
        if let Value::List(rows) = value {
            collection_counts.insert(key.clone(), Value::from(rows.len()));
        }
    }
    let summary = pydict! {
        "schemaVersion" => 1,
        "status" => "complete-original-artifact-recovered",
        "sourceConversationId" => "6a9ce0e4-ecf8-83ee-afbe-f020329a0463",
        "sourceConversationTitle" => "Browse Frontier Benchmarks",
        "sourceSnapshotDate" => "2026-09-06",
        "recoveredOn" => "2026-09-07",
        "originalHtml" => format!("data/raw/{}", default_html.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()),
        "originalHtmlSha256" => sha256_hex(&html_bytes),
        "originalHtmlBytes" => html_bytes.len(),
        "extractedJson" => "data/raw/atlas.json",
        "extractedJsonSha256" => sha256_hex(&read_bytes(&target)?),
        "benchmarkRecords" => benchmarks.len(),
        "categories" => super::counter(column("category")?),
        "kinds" => super::counter(column("kind")?),
        "verificationStatuses" => super::counter(column("verification_status")?),
        "topLevelKeys" => top.keys().cloned().collect::<Vec<String>>(),
        "collectionCounts" => collection_counts.clone(),
        "modelScoresReproduced" => false,
        "liveBenchmarkUrlsReverified" => false,
        "integrityChecks" => pydict! {
            "original527RecordSequenceComplete" => true,
            "benchmarkIdsUnique" => true,
            "crosswalk288RowsComplete" => true,
            "allCrosswalkCatalogIdsResolved" => true,
            "all15ReleasesAnd27PlatformsPresent" => true,
            "all12OriginalLimitationsRetained" => true,
            "allOriginalReferenceUrlsUseHttpOrHttps" => true,
            "distinctReferenceUrlsMatch446" => true,
            "reportOnlyCountMatches66" => true,
        },
        "method" => "complete visible browser source transferred through a local-only form; embedded atlas-data parsed as JSON",
        "htmlLineEndingNote" => "Browser form transfer and text loading may normalize line endings; embedded JSON values are preserved.",
    };
    let proof = raw.join("source-recovery-verification.json");
    write_atomic(&proof, (Dump::new().indent(2).ensure_ascii(false).dumps(&summary) + "\n").as_bytes())?;
    println!(
        "{}",
        json::dumps(&pydict! {
            "output" => target.display().to_string(),
            "records" => benchmarks.len(),
            "collections" => collection_counts,
            "originalHtmlSha256" => summary.get_str("originalHtmlSha256").unwrap_or_default(),
        })
    );
    Ok(())
}

pub fn main(argv: &[String]) -> ExitCode {
    let parsed = match SPEC.parse(argv) {
        Ok(p) => p,
        Err(code) => return code,
    };
    super::finish(
        run(parsed.flag("--check"), parsed.value("--html")),
        "Catalog recovery failed: ",
        &[Exc::OSError, Exc::ValueError, Exc::KeyError, Exc::TypeError],
    )
}
