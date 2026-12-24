//! Provenance and deterministic reconstruction contracts for the original Pulse UI, ported
//! from `tests/test_pulse_reference.py`.

mod common;

use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::process::Stdio;
use std::sync::LazyLock;

use common::{Scratch, at, mtime_ns, read_json, root, set_mtime};
use regex::Regex;
use unibench::fsio::read_text;
use unibench::pipeline::build_pulse::{
    Artifacts, DATA_KEYS, OBSERVATIONS, REFERENCE, REFERENCE_SHA256, Tables, build_payload, embedded_json,
    integrated_snapshot, merge_datasets, publish, serialize,
};
use unibench::pipeline::{glob_suffix, sha256_hex};
use unibench::py::Exc;
use unibench::py::json::{self, Value};
use unibench::{pydict, pylist};

/// `setUpClass`: the recovered reference, the merged project data and one build without
/// the session hooks.
struct Pulse {
    html: String,
    original: Value,
    current: Tables,
    files: Artifacts,
    summary: Value,
    integrated: String,
    snapshot: Value,
    registry: Value,
}

static PULSE: LazyLock<Pulse> = LazyLock::new(|| {
    let html = read_text(&root().join(REFERENCE)).unwrap();
    let original = embedded_json(&html, "snapshot-data").unwrap();
    let datasets: Vec<Value> =
        glob_suffix(&root().join("data/scores"), ".json").iter().map(|path| read_json(path)).collect();
    let current = merge_datasets(&datasets).unwrap();
    let (files, summary) = build_payload(false).unwrap();
    let integrated = String::from_utf8(file(&files, "pulse.html").to_vec()).unwrap();
    let snapshot = embedded_json(&integrated, "snapshot-data").unwrap();
    let registry = embedded_json(&integrated, "frontier-data").unwrap();
    Pulse { html, original, current, files, summary, integrated, snapshot, registry }
});

fn file<'a>(files: &'a Artifacts, name: &str) -> &'a [u8] {
    &files.iter().find(|(file, _)| *file == name).unwrap_or_else(|| panic!("no generated {name}")).1
}

fn list(value: &Value) -> &[Value] {
    value.as_list().unwrap()
}

fn ids<'a>(rows: impl IntoIterator<Item = &'a Value>) -> HashSet<String> {
    rows.into_iter().map(|row| at(row, "id").as_str().unwrap().to_owned()).collect()
}

/// `{key: rows}` for a merged dataset, as `merge_datasets` accepts it again.
fn dataset(tables: &Tables) -> Value {
    let mut dataset = json::Dict::new();
    for (key, table) in DATA_KEYS.iter().zip(tables) {
        dataset.insert((*key).to_owned(), Value::List(table.values().cloned().collect()));
    }
    Value::Dict(dataset)
}

fn field<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).unwrap_or(&Value::Null)
}

#[test]
fn reference_is_byte_identical_to_recovered_source() {
    let pulse = &*PULSE;
    let reference = file(&pulse.files, "reference.html");
    assert_eq!(reference, std::fs::read(root().join(REFERENCE)).unwrap());
    assert_eq!(sha256_hex(reference), REFERENCE_SHA256);
}

#[test]
fn every_original_observation_is_preserved_exactly() {
    let pulse = &*PULSE;
    let originals = list(at(&pulse.original, "observations"));
    assert_eq!(originals.len(), 1812);
    let by_id: HashMap<&str, &Value> =
        list(at(&pulse.snapshot, "observations")).iter().map(|row| (at(row, "id").as_str().unwrap(), row)).collect();
    for original in originals {
        let id = at(original, "id").as_str().unwrap();
        assert!(by_id[id] == original, "{id}");
    }
    assert!(list(at(&pulse.snapshot, "observations"))[..1812] == *originals);
}

#[test]
fn current_project_data_is_complete_and_resolves() {
    let pulse = &*PULSE;
    for (key, table) in DATA_KEYS.iter().zip(&pulse.current) {
        assert_eq!(ids(list(at(&pulse.snapshot, key))), ids(table.values()), "{key}");
    }
    let current_rows = &pulse.current[OBSERVATIONS];
    for row in list(at(&pulse.snapshot, "observations")) {
        assert!(row == &current_rows[at(row, "id").as_str().unwrap()]);
    }
    assert!(at(&pulse.summary, "observations") == &Value::Int(2022));
    assert!(at(&pulse.summary, "numeric") == &Value::Int(1664));
    assert!(at(&pulse.summary, "nonnumeric") == &Value::Int(358));
}

#[test]
fn original_manifest_provider_marks_and_provenance_are_preserved() {
    let pulse = &*PULSE;
    assert!(at(&pulse.snapshot, "providerMarks") == at(&pulse.original, "providerMarks"));
    let manifest = at(&pulse.snapshot, "manifest");
    assert!(at(manifest, "originalSnapshot") == at(&pulse.original, "manifest"));
    assert!(at(manifest, "inputArchiveSha256") == at(at(&pulse.original, "manifest"), "inputArchiveSha256"));
    let sources: HashMap<&str, &Value> = list(at(&pulse.snapshot, "sources"))
        .iter()
        .map(|source| (at(source, "id").as_str().unwrap(), source))
        .collect();
    for source in list(at(&pulse.original, "sources")) {
        let id = at(source, "id").as_str().unwrap();
        for key in ["url", "publishedAt", "rawPath", "sha256"] {
            assert!(field(sources[id], key) == field(source, key), "{id} {key}");
        }
    }
}

#[test]
fn changed_original_cell_is_rejected() {
    let pulse = &*PULSE;
    let mut changed = pulse.current.clone();
    let original_id = at(&list(at(&pulse.original, "observations"))[0], "id").as_str().unwrap();
    let row = changed[OBSERVATIONS].get_mut(original_id).unwrap();
    row.as_dict_mut().unwrap().insert("value".to_owned(), Value::Int(999));
    let error = integrated_snapshot(&pulse.original, &changed, vec![]).unwrap_err();
    assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("Original observation changed"), "{error:?}");
}

#[test]
fn missing_original_cell_and_unresolved_new_cell_are_rejected() {
    let pulse = &*PULSE;
    let mut changed = pulse.current.clone();
    let identity = at(&list(at(&pulse.original, "observations"))[0], "id").as_str().unwrap();
    changed[OBSERVATIONS].retain(|id, _| id != identity);
    let error = integrated_snapshot(&pulse.original, &changed, vec![]).unwrap_err();
    assert!(
        error.exc.is_a(Exc::ValueError) && error.msg.contains("Original observations identity is missing"),
        "{error:?}"
    );
    let first = changed[OBSERVATIONS].values_mut().next().unwrap();
    first.as_dict_mut().unwrap().insert("modelId".to_owned(), Value::from("not-a-model"));
    let error = merge_datasets(&[dataset(&changed)]).unwrap_err();
    assert!(error.exc.is_a(Exc::ValueError) && error.msg.contains("Unresolved observation modelId"), "{error:?}");
}

#[test]
fn no_unreviewed_original_specs_leak_into_current_registry() {
    let pulse = &*PULSE;
    let original_registry = embedded_json(&pulse.html, "frontier-data").unwrap();
    assert!(list(at(&original_registry, "models")).iter().any(|row| at(row, "contextTokens").truthy()));
    let count = list(at(&read_json(&root().join("data/frontier/registry.json")), "models")).len();
    let models = list(at(&pulse.registry, "models"));
    assert_eq!(models.len(), count);
    assert!(
        pulse.integrated.contains(&format!("<span>FRONTIER</span><b>{count:02}</b><small>VERIFIED RELEASES</small>"))
    );
    for model in models {
        assert!(at(model, "contextTokens").is_null());
        assert!(at(model, "maxOutputTokens").is_null());
        assert!(at(model, "modalities") == &pylist![]);
        assert!(at(model, "capabilities") == &pylist![]);
    }
    let deepseek = models.iter().find(|row| row.get_str("id") == Some("deepseek-v4-1-flash")).unwrap();
    let score_ids = list(at(deepseek, "scoreModelIds"));
    assert_eq!(score_ids.len(), 9);
    assert!(!score_ids.contains(&Value::from("deepseek-v4-1-flash-base")));
}

#[test]
fn prices_retain_exact_source_currency_conditions_and_date() {
    let pulse = &*PULSE;
    let ledger = read_json(&root().join("data/pricing/models.json"));
    let prices: HashMap<&str, &Value> =
        list(at(&ledger, "models")).iter().map(|price| (at(price, "modelId").as_str().unwrap(), price)).collect();
    for model in list(at(&pulse.registry, "models")) {
        let id = at(model, "id").as_str().unwrap();
        let Some(price) = prices.get(id).copied() else {
            assert!(at(model, "pricing").is_null(), "{id}");
            for key in ["inputUSDPerMTok", "outputUSDPerMTok", "pricingSourceUrl"] {
                assert!(at(model, key).is_null(), "{id} {key}");
            }
            continue;
        };
        assert!(at(model, "pricing") == price, "{id}");
        assert!(at(model, "pricingSourceUrl") == field(price, "sourceUrl"), "{id}");
        assert!(at(model, "pricingConditions") == field(price, "conditions"), "{id}");
        assert!(at(model, "pricingVerifiedAt") == field(price, "verifiedAt"), "{id}");
        let withheld = field(price, "priceStatus") != &Value::from("verified")
            || field(price, "currency") != &Value::from("USD")
            || field(price, "stale").truthy();
        if withheld {
            assert!(at(model, "inputUSDPerMTok").is_null() && at(model, "outputUSDPerMTok").is_null(), "{id}");
        } else {
            assert!(at(model, "inputUSDPerMTok") == field(price, "input"), "{id}");
            assert!(at(model, "outputUSDPerMTok") == field(price, "output"), "{id}");
        }
    }
}

#[test]
fn dates_remain_source_verified_not_build_time() {
    let pulse = &*PULSE;
    let releases = read_json(&root().join("data/frontier/registry.json"));
    assert!(at(&pulse.registry, "verifiedAt") == at(&releases, "verifiedAt"));
    let by_id: HashMap<&str, &Value> =
        list(at(&pulse.registry, "models")).iter().map(|model| (at(model, "id").as_str().unwrap(), model)).collect();
    for entry in list(at(&releases, "models")) {
        let model = by_id[at(entry, "id").as_str().unwrap()];
        let released = at(entry, "releasedAt");
        let expected = if released.truthy() { released.clone() } else { Value::from("") };
        assert!(at(model, "releaseDate") == &expected);
        assert!(at(model, "verifiedAt") == at(entry, "verifiedAt"));
    }
}

#[test]
fn release_update_links_use_exact_fixed_registry_sources() {
    let pulse = &*PULSE;
    let path = root().join("data/live/source-registry.json");
    let live = read_json(&path);
    let sources: HashMap<&str, &Value> =
        list(at(&live, "sources")).iter().map(|source| (at(source, "id").as_str().unwrap(), source)).collect();
    for release in list(at(&pulse.registry, "models")) {
        let source = sources[at(release, "liveSourceId").as_str().unwrap()];
        assert_eq!(source.get_str("kind"), Some("release"));
        assert!(at(source, "url") == at(release, "sourceUrl"));
        assert!(list(at(source, "relatedIds")).contains(at(release, "id")));
    }
    let inputs = list(at(at(at(&pulse.snapshot, "manifest"), "integration"), "inputFiles"));
    let expected = pydict! {
        "path" => "data/live/source-registry.json",
        "sha256" => sha256_hex(&std::fs::read(&path).unwrap()),
    };
    assert!(inputs.contains(&expected));
}

fn captures(pattern: &str, html: &str) -> Vec<String> {
    Regex::new(pattern).unwrap().captures_iter(html).map(|found| found[1].to_owned()).collect()
}

#[test]
fn original_style_changes_are_only_factual_counts() {
    let pulse = &*PULSE;
    let style = |html: &str| captures(r"(?s)<style[^>]*>(.*?)</style>", html);
    let expected: Vec<String> = style(&pulse.html)
        .into_iter()
        .map(|s| {
            s.replace("repeat(17,1fr)", "repeat(18,1fr)").replace(
                "Numeric 1,485 / Nonnumeric 327 / Total original cells 1,812",
                "Numeric 1,664 / Nonnumeric 358 / Total original cells 2,022",
            )
        })
        .collect();
    assert_eq!(style(&pulse.integrated), expected);
    assert!(pulse.integrated.contains(r#"<link rel="stylesheet" href="/continuum/integration.css">"#));
    assert!(pulse.integrated.contains(r#"<script defer src="/continuum/integration.js"></script>"#));
}

#[test]
fn renderer_and_interaction_code_is_preserved_before_owned_hooks() {
    let pulse = &*PULSE;
    let scripts = |html: &str| captures(r"(?s)<script>(.*?)</script>", html);
    let original = scripts(&pulse.html);
    assert_eq!(original.len(), 1);
    let expected = original[0]
        .replace("Seventeen reports. Many contexts.", "18 reports. Many contexts.")
        .replace("Seventeen sources.", "18 sources.");
    assert_eq!(scripts(&pulse.integrated), vec![expected]);
}

#[test]
fn embedded_json_cannot_terminate_script_element() {
    let payload = pydict! { "label" => "</script><script>alert(1)</script>" };
    let serialized = serialize(&payload).unwrap();
    assert!(!serialized.contains('<'));
    assert!(json::loads(&serialized).unwrap() == payload);
}

#[test]
fn check_is_read_only_and_detects_artifact_drift() {
    let pulse = &*PULSE;
    let scratch = Scratch::new("pulse-output");
    let output = scratch.path();
    publish(false, output, &pulse.files, &pulse.summary).unwrap();
    let target = output.join("pulse.html");
    set_mtime(&target, 1_000_000_000);
    publish(true, output, &pulse.files, &pulse.summary).unwrap();
    assert_eq!(mtime_ns(&target), 1_000_000_000);
    std::fs::write(&target, "changed").unwrap();
    let error = publish(true, output, &pulse.files, &pulse.summary).unwrap_err();
    assert!(error.msg.contains("differs from deterministic reconstruction"), "{error:?}");
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "changed");
}

#[test]
fn check_missing_artifact_does_not_create_directory() {
    let pulse = &*PULSE;
    let scratch = Scratch::new("pulse-output");
    let output = scratch.path().join("missing");
    let error = publish(true, &output, &pulse.files, &pulse.summary).unwrap_err();
    assert!(error.msg.contains("Pulse artifact is missing"), "{error:?}");
    assert!(!output.exists());
}

// ---- PulseIntegrationSemanticTests: the generated page's own renderer, run by Node ----

const SEMANTIC_PROBE: &str = r#"
const fs = require('node:fs'), h = fs.readFileSync(0, 'utf8');
const start = h.indexOf('const C=(()=>');
const {C,L,F,X} = new Function(h.slice(start,h.indexOf('const Semantic=(()=>',start))+';return {C,L,F,X};')();
const data = JSON.parse(h.match(/<script type="application\/json" id="snapshot-data">([\s\S]*?)<\/script>/)[1]);
const registry = JSON.parse(h.match(/<script type="application\/json" id="frontier-data">([\s\S]*?)<\/script>/)[1]);
const index = X.makeSceneIndex(C.makeIndex(data)), count = data.sources.length;
const source = data.sources.at(-1), row = index.bySource.get(source.id)[0], i = index.ord.get(row.id);
const point = X.scenePoint(index,row,i,0), f = .5/index.bySource.get(source.id).length;
const angle = (count-1)/count*Math.PI*2+f*1.4, radius=.19+f*.28;
const model=registry.models.find(m=>m.id==='deepseek-v4-1-flash');
const annotated=F.annotateRegistry(index,registry).models.find(m=>m.id===model.id);
const negative=F.annotateRegistry(index,{...registry,models:[{...model,scoreModelIds:[]}]}).models[0];
const fmtPrice=new Function('n',h.match(/function fmtPrice\(n\)\{(.+)\}/)[1]);
console.log(JSON.stringify({
 angleError:Math.abs(point.x-(.5+Math.cos(angle)*radius*1.55)),
 stackRight:Math.max(...index.bySource.get(source.id).map(o=>X.scenePoint(index,o,index.ord.get(o.id),1).x)),
 prices:[1.2,4.5,.006,10].map(fmtPrice),
 actualCells:annotated.observationCount,
 expectedCells:data.observations.filter(o=>model.scoreModelIds.includes(o.modelId)).length,
 negativeCells:negative.observationCount,
 negativeIdentity:negative.snapshotModelId,
 counts:{numeric:index.numeric.length,missing:index.missing.length},
}));
"#;

/// The probe's findings for the page as published (session hooks applied).
static SEMANTICS: LazyLock<Value> = LazyLock::new(|| {
    let (files, _) = build_payload(true).unwrap();
    let mut node = std::process::Command::new("node")
        .args(["-e", SEMANTIC_PROBE])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("node is required for the Pulse renderer checks");
    node.stdin.take().unwrap().write_all(file(&files, "pulse.html")).unwrap();
    let result = node.wait_with_output().unwrap();
    assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    json::loads(&String::from_utf8(result.stdout).unwrap()).unwrap()
});

#[test]
fn added_report_geometry_uses_actual_source_count() {
    assert!(at(&SEMANTICS, "angleError").as_number().unwrap() < 1e-12);
    assert!(at(&SEMANTICS, "stackRight").as_number().unwrap() < 1.0);
}

#[test]
fn price_formatter_retains_real_fractional_rates() {
    assert!(at(&SEMANTICS, "prices") == &pylist!["$1.2/MTok", "$4.5/MTok", "$0.006/MTok", "$10/MTok"]);
}

#[test]
fn registry_matches_only_explicit_ids_and_preserves_missingness() {
    assert!(at(&SEMANTICS, "actualCells") == at(&SEMANTICS, "expectedCells"));
    assert!(at(&SEMANTICS, "negativeCells") == &Value::Int(0));
    assert!(at(&SEMANTICS, "negativeIdentity").is_null());
    assert!(at(&SEMANTICS, "counts") == &pydict! { "numeric" => 1664, "missing" => 358 });
}
