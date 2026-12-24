//! `unibench import-release`: a declarative spec reproduces a hand-written importer's
//! records exactly, keeps every published cell as published, and refuses anything it has
//! not been told about. Fixture names are fictional.

mod common;

use std::path::Path;
use std::process::ExitCode;

use common::{Scratch, args, at, read_json, root};
use unibench::pipeline::import_deepseek::CARD_SHA256;
use unibench::pipeline::import_release::{DOMAINS, Run, execute, main_with, tables};
use unibench::pipeline::sha256_hex;
use unibench::py::json::{self, Dump, Value};

const CARD: &str = "data/frontier/raw/2026-09-12/deepseek-v4-1-flash-card.html";
const SNAPSHOT: &str = "data/frontier/raw/2026-01-02/fixture-card.html";
const SPEC: &str = "data/releases/fixture-card.json";
const DATASET: &str = "data/scores/fixture-card.json";

const FIXTURE_HTML: &str = r#"<!doctype html><html><body>
<table><tr><th>Parameter</th><th>Value</th></tr><tr><td>temperature</td><td>1.0</td></tr></table>
<table>
<tr><th>Benchmark</th><th>Shots</th><th>Aster 2</th><th>Birch 1</th><th>Δ</th></tr>
<tr><td>Reasoning</td><td></td><td></td><td></td><td></td></tr>
<tr><td>Params</td><td>—</td><td>12B</td><td>7B</td><td>+5B</td></tr>
<tr><td>Quiz Bench (EM)</td><td>5</td><td>81.5*</td><td>—</td><td>n/a</td></tr>
<tr><td>Quiz Bench (EM)</td><td>0</td><td>74.0</td><td>70.25</td><td>3.75</td></tr>
<tr><td>Puzzle Rate</td><td></td><td>42%</td><td>—*</td><td>x</td></tr>
</table>
</body></html>
"#;

const FIXTURE_SPEC: &str = r#"{
  "schema": "unibench.release-spec.v1",
  "source": {
    "id": "fixture-card-2026-01-02",
    "name": "Fixture card",
    "kind": "model-card",
    "publishedAt": "2026-01-02",
    "notes": "Fixture.",
    "snapshot": "data/frontier/raw/2026-01-02/fixture-card.html",
    "sha256": "filled in by the fixture"
  },
  "models": [
    {"column": "Aster 2", "id": "aster-2", "name": "Aster 2", "provider": "Aster Labs",
     "releasedAt": "2026-01-02", "conditions": "Aster sampling. "},
    {"column": "Birch 1", "id": "birch-1", "name": "Birch 1", "provider": "Birch AI", "releasedAt": null},
    {"column": "Δ", "skip": "Difference between the two models, not a model."}
  ],
  "tables": [
    {
      "id": "main",
      "index": 1,
      "header": ["Benchmark", "Shots", "Aster 2", "Birch 1", "Δ"],
      "labelColumns": 2,
      "conditions": "Provider-run. ",
      "footnotes": ["*"],
      "rows": [
        {"label": "Params", "skip": "Parameter count, not a score."},
        {"label": "Quiz Bench (EM)", "domain": "knowledge"},
        {"label": "Quiz Bench (EM)", "domain": "knowledge", "conditions": "Zero-shot run."},
        {"label": "Puzzle Rate", "unit": "%", "domain": "reasoning", "conditions": "Solved share."}
      ]
    }
  ]
}"#;

fn write(root: &Path, relative: &str, content: &[u8]) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

fn write_json(root: &Path, relative: &str, value: &Value) {
    write(root, relative, (Dump::new().indent(2).ensure_ascii(false).dumps(value) + "\n").as_bytes());
}

/// Sets (`Some`) or removes (`None`) the value at `path`: dict keys, or list indices, where
/// the index one past the end appends.
fn edit(value: &mut Value, path: &[&str], new: Option<Value>) {
    let (last, parents) = path.split_last().unwrap();
    let mut node = value;
    for part in parents {
        node = match part.parse::<usize>() {
            Ok(i) => &mut node.as_list_mut().unwrap()[i],
            Err(_) => node.get_mut(part).unwrap(),
        };
    }
    match (last.parse::<usize>(), new) {
        (Ok(i), Some(new)) => {
            let list = node.as_list_mut().unwrap();
            if i == list.len() { list.push(new) } else { list[i] = new }
        }
        (Ok(i), None) => {
            node.as_list_mut().unwrap().remove(i);
        }
        (Err(_), Some(new)) => {
            node.as_dict_mut().unwrap().insert((*last).to_owned(), new);
        }
        (Err(_), None) => {
            node.as_dict_mut().unwrap().shift_remove(*last);
        }
    }
}

/// A scratch project with one snapshot and one spec, written consistently on `write`.
struct Fixture {
    scratch: Scratch,
    html: String,
    spec: Value,
}

impl Fixture {
    fn new(name: &str) -> Fixture {
        Fixture { scratch: Scratch::new(name), html: FIXTURE_HTML.to_owned(), spec: json::loads(FIXTURE_SPEC).unwrap() }
    }

    fn root(&self) -> &Path {
        self.scratch.path()
    }

    fn run(&self) -> Run {
        Run { root: self.root().to_path_buf() }
    }

    /// Writes the snapshot, its metadata and the spec, pinned to the snapshot's bytes.
    fn write(&mut self) {
        let sha = sha256_hex(self.html.as_bytes());
        write(self.root(), SNAPSHOT, self.html.as_bytes());
        let meta = json::loads(&format!(
            r#"{{"url": "https://example.org/fixture-card", "retrievedAt": "2026-01-02T03:04:05+00:00", "sha256": "{sha}"}}"#
        ))
        .unwrap();
        write_json(self.root(), &SNAPSHOT.replace(".html", ".meta.json"), &meta);
        edit(&mut self.spec, &["source", "sha256"], Some(sha.into()));
        write_json(self.root(), SPEC, &self.spec);
    }

    fn import(&mut self) -> Result<Value, String> {
        self.write();
        execute(None, false, &self.run()).map_err(|error| error.msg)
    }

    fn check(&self) -> Result<Value, String> {
        execute(None, true, &self.run()).map_err(|error| error.msg)
    }

    /// The error importing the fixture gives; panics when it imports.
    fn refusal(&mut self) -> String {
        match self.import() {
            Ok(summary) => panic!("imported: {}", json::dumps(&summary)),
            Err(message) => message,
        }
    }

    fn dataset(&self) -> Value {
        read_json(&self.root().join(DATASET))
    }
}

fn assert_contains(message: &str, needles: &[&str]) {
    for needle in needles {
        assert!(message.contains(needle), "{needle:?} is not in {message:?}");
    }
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    at(value, key).as_list().unwrap()
}

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    at(row, key).as_str().unwrap_or_else(|| panic!("{key} is not a string"))
}

#[test]
fn a_spec_reproduces_the_deepseek_scaffold_records_exactly() {
    let scratch = Scratch::new("release-parity");
    let project = root();
    for path in [CARD.to_owned(), CARD.replace(".html", ".meta.json")] {
        write(scratch.path(), &path, &std::fs::read(project.join(&path)).unwrap());
    }
    let harnesses = ["Claude Code", "Codex", "OpenCode", "Pi", "mini-SWE", "DSH Minimal", "DSH Standard", "DSH PTC"];
    let mut spec = json::loads(
        r#"{
          "schema": "unibench.release-spec.v1",
          "source": {"id": "deepseek-v4-1-flash-2026-09-10", "name": "DeepSeek V4.1 Flash model card",
                     "kind": "model-card", "publishedAt": "2026-09-10",
                     "snapshot": "data/frontier/raw/2026-09-12/deepseek-v4-1-flash-card.html", "sha256": ""},
          "models": [],
          "tables": [{
            "id": "scaffolds", "index": 2,
            "header": ["Benchmark (Metric)"],
            "conditions": "reasoning_effort=100; temperature=1.0; top_p=0.95; context=1M tokens; max_steps=500; Linux containers. ",
            "rows": [
              {"label": "DeepSWE v1.1 (Resolved)", "conditions": "N=8 samples per task; metric=Resolved."},
              {"label": "Terminal-Bench 2.1 (Pass@1)", "conditions": "N=3 samples per task; metric=Pass@1; no network access."}
            ]
          }]
        }"#,
    )
    .unwrap();
    edit(&mut spec, &["source", "sha256"], Some(CARD_SHA256.into()));
    for (i, harness) in harnesses.iter().enumerate() {
        let model = json::loads(&format!(
            r#"{{"column": "{harness}", "id": "deepseek-v4-1-flash-harness-{}", "name": "DeepSeek V4.1 Flash · {harness}",
                "provider": "DeepSeek", "releasedAt": "2026-09-10", "conditions": "Harness={harness}; "}}"#,
            harness.to_lowercase().replace(' ', "-")
        ))
        .unwrap();
        edit(&mut spec, &["models", &i.to_string()], Some(model));
        edit(&mut spec, &["tables", "0", "header", &(i + 1).to_string()], Some((*harness).into()));
    }
    write_json(scratch.path(), "data/releases/deepseek-v4-1-flash-scaffolds.json", &spec);

    let run = Run { root: scratch.path().to_path_buf() };
    assert_eq!(main_with(&args(&[]), &run), ExitCode::SUCCESS);
    let built = read_json(&scratch.path().join("data/scores/deepseek-v4-1-flash-scaffolds.json"));
    let committed = read_json(&project.join("data/scores/deepseek-v4-1.json"));

    let dumped = |rows: Vec<&Value>| rows.into_iter().map(json::dumps).collect::<Vec<_>>();
    let ours = |table: &str| dumped(list(&built, table).iter().collect());
    let theirs = |table: &str, keep: &dyn Fn(&Value) -> bool| {
        let mut rows = dumped(list(&committed, table).iter().filter(|row| keep(row)).collect());
        if table != "observations" {
            rows.sort();
        }
        rows
    };
    let scaffolds = |o: &Value| text(o, "sourceTable") == "scaffolds";
    let observations = list(&committed, "observations").iter().filter(|o| scaffolds(o)).collect::<Vec<_>>();
    let ids = |key: &str| observations.iter().map(|o| text(o, key).to_owned()).collect::<Vec<_>>();
    let (models, benchmarks) = (ids("modelId"), ids("benchmarkId"));

    assert_eq!(ours("observations"), theirs("observations", &scaffolds));
    assert_eq!(ours("observations").len(), 16);
    assert_eq!(ours("models"), theirs("models", &|m| models.contains(&text(m, "id").to_owned())));
    assert_eq!(ours("models").len(), 8);
    assert_eq!(ours("benchmarks"), theirs("benchmarks", &|b| benchmarks.contains(&text(b, "id").to_owned())));
    assert_eq!(ours("benchmarks").len(), 2);

    let source = &list(&built, "sources")[0];
    assert_eq!(text(source, "url"), "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash");
    assert_eq!(text(source, "spec"), "data/releases/deepseek-v4-1-flash-scaffolds.json");
    assert_eq!(at(source, "observationCount").as_int(), Some(16));
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::SUCCESS);
}

#[test]
fn every_cell_keeps_its_published_text_labels_and_coordinates() {
    let mut fixture = Fixture::new("release-golden");
    let summary = fixture.import().unwrap();
    assert_eq!(json::dumps(&summary), r#"{"mode": "rebuilt", "releases": 1, "observations": 6, "numeric": 4}"#);
    let data = fixture.dataset();

    let benchmarks: Vec<[&str; 2]> =
        list(&data, "benchmarks").iter().map(|b| [text(b, "id"), text(b, "name")]).collect();
    assert_eq!(
        benchmarks,
        [
            ["puzzle-rate-main-fixture-card-2026-01-02", "Puzzle Rate · main"],
            ["quiz-bench-em-0-main-fixture-card-2026-01-02", "Quiz Bench (EM) · 0 · main"],
            ["quiz-bench-em-5-main-fixture-card-2026-01-02", "Quiz Bench (EM) · 5 · main"],
        ]
    );
    let puzzle = &list(&data, "benchmarks")[0];
    assert!(json::dumps(puzzle).contains(r#""unit": "%", "direction": "higher", "domain": "reasoning""#));
    assert_eq!(text(puzzle, "protocol"), "fixture-card-2026-01-02 / main");

    let models: Vec<String> = list(&data, "models").iter().map(json::dumps).collect();
    assert_eq!(
        models,
        [
            r#"{"id": "aster-2", "name": "Aster 2", "provider": "Aster Labs", "releasedAt": "2026-01-02"}"#,
            r#"{"id": "birch-1", "name": "Birch 1", "provider": "Birch AI", "releasedAt": null}"#,
        ]
    );

    let cells: Vec<(String, &str, String, &str, &str, i64, i64)> = list(&data, "observations")
        .iter()
        .map(|o| {
            (
                text(o, "benchmarkId").replace("-main-fixture-card-2026-01-02", ""),
                text(o, "modelId"),
                json::dumps(at(o, "value")),
                text(o, "displayValue"),
                text(o, "conditions"),
                at(o, "sourceRow").as_int().unwrap(),
                at(o, "sourceColumn").as_int().unwrap(),
            )
        })
        .collect();
    let expected = [
        (
            "quiz-bench-em-5",
            "aster-2",
            "81.5",
            "81.5*",
            "Source column: Aster 2. Aster sampling. Provider-run. Shots: 5.",
            3,
            2,
        ),
        ("quiz-bench-em-5", "birch-1", "null", "—", "Source column: Birch 1. Provider-run. Shots: 5.", 3, 3),
        (
            "quiz-bench-em-0",
            "aster-2",
            "74.0",
            "74.0",
            "Source column: Aster 2. Aster sampling. Provider-run. Shots: 0. Zero-shot run.",
            4,
            2,
        ),
        (
            "quiz-bench-em-0",
            "birch-1",
            "70.25",
            "70.25",
            "Source column: Birch 1. Provider-run. Shots: 0. Zero-shot run.",
            4,
            3,
        ),
        (
            "puzzle-rate",
            "aster-2",
            "42.0",
            "42%",
            "Source column: Aster 2. Aster sampling. Provider-run. Solved share.",
            5,
            2,
        ),
        ("puzzle-rate", "birch-1", "null", "—*", "Source column: Birch 1. Provider-run. Solved share.", 5, 3),
    ];
    assert_eq!(cells.len(), expected.len());
    for (cell, want) in cells.iter().zip(expected) {
        assert_eq!((cell.0.as_str(), cell.1, cell.2.as_str(), cell.3, cell.4, cell.5, cell.6), want);
    }
    let first = &list(&data, "observations")[0];
    assert_eq!(text(first, "id"), "fixture-card-2026-01-02-quiz-bench-em-5-main-fixture-card-2026-01-02-aster-2");
    assert_eq!(
        [text(first, "reportedModelLabel"), text(first, "reportedBenchmarkLabel"), text(first, "reportedCell")],
        ["Aster 2", "Quiz Bench (EM)", "81.5*"]
    );
    assert_eq!([text(first, "date"), text(first, "sourceTable")], ["2026-01-02", "main"]);

    let source = &list(&data, "sources")[0];
    assert_eq!(
        json::dumps(source),
        format!(
            r#"{{"id": "fixture-card-2026-01-02", "name": "Fixture card", "url": "https://example.org/fixture-card", "publishedAt": "2026-01-02", "retrievedAt": "2026-01-02T03:04:05+00:00", "kind": "model-card", "status": "retrieved", "rawPath": "{SNAPSHOT}", "sha256": "{}", "notes": "Fixture.", "spec": "{SPEC}", "observationCount": 6, "numericObservationCount": 4}}"#,
            sha256_hex(FIXTURE_HTML.as_bytes())
        )
    );
}

#[test]
fn output_is_deterministic_and_check_mode_compares_bytes() {
    let mut fixture = Fixture::new("release-check");
    fixture.write();
    assert_contains(&fixture.check().unwrap_err(), &[SPEC, DATASET, "does not exist"]);

    fixture.import().unwrap();
    let first = std::fs::read(fixture.root().join(DATASET)).unwrap();
    fixture.import().unwrap();
    assert_eq!(std::fs::read(fixture.root().join(DATASET)).unwrap(), first);
    assert_eq!(
        json::dumps(&fixture.check().unwrap()),
        r#"{"mode": "checked", "releases": 1, "observations": 6, "numeric": 4}"#
    );

    let tampered = String::from_utf8(first.clone()).unwrap().replace("\"81.5*\"", "\"81.6*\"");
    write(fixture.root(), DATASET, tampered.as_bytes());
    assert_contains(&fixture.check().unwrap_err(), &[DATASET, "differs from what the spec builds"]);
    assert_eq!(std::fs::read(fixture.root().join(DATASET)).unwrap(), tampered.as_bytes(), "check mode never writes");
}

#[test]
fn no_specs_check_cleanly_and_a_dataset_without_its_spec_is_an_orphan() {
    let scratch = Scratch::new("release-empty");
    let run = Run { root: scratch.path().to_path_buf() };
    assert_eq!(main_with(&args(&["--check"]), &run), ExitCode::SUCCESS);
    write(scratch.path(), "data/scores/curated.json", br#"{"sources": [{"id": "curated"}]}"#);
    assert_eq!(
        json::dumps(&execute(None, true, &run).unwrap()),
        r#"{"mode": "checked", "releases": 0, "observations": 0, "numeric": 0}"#
    );

    let mut fixture = Fixture::new("release-orphan");
    fixture.import().unwrap();
    std::fs::remove_file(fixture.root().join(SPEC)).unwrap();
    assert_contains(
        &fixture.check().unwrap_err(),
        &[DATASET, "was built from data/releases/fixture-card.json, which is gone"],
    );
}

#[test]
fn changed_snapshot_bytes_stop_the_import() {
    let mut fixture = Fixture::new("release-sha");
    fixture.write();
    write(fixture.root(), SNAPSHOT, fixture.html.replace("81.5*", "91.5*").as_bytes());
    let message = execute(None, false, &fixture.run()).unwrap_err().msg;
    assert_contains(&message, &[SPEC, "is not the snapshot this spec was reviewed against"]);
    assert!(!fixture.root().join(DATASET).exists());

    let mut fixture = Fixture::new("release-meta");
    fixture.write();
    write(
        fixture.root(),
        &SNAPSHOT.replace(".html", ".meta.json"),
        br#"{"url": "https://example.org/x", "retrievedAt": "2026-01-02", "sha256": "0"}"#,
    );
    assert_contains(&execute(None, false, &fixture.run()).unwrap_err().msg, &["its metadata records '0'"]);
}

#[test]
fn values_outside_the_grammar_or_the_unit_need_review() {
    let cases = [
        (
            "<td>74.0</td>",
            "<td>74.0 (73.1)</td>",
            vec!["row 4 ('Quiz Bench (EM)'), column 2 ('Aster 2'): '74.0 (73.1)' is not a value"],
        ),
        ("<td>74.0</td>", "<td></td>", vec!["column 2 ('Aster 2'): '' is not a value"]),
        ("<td>70.25</td>", "<td>70.25%</td>", vec!["'70.25%' has a percent sign, but its row's unit is 'score'"]),
        ("<td>42%</td>", "<td>142%</td>", vec!["'142%' is outside 0 to 100"]),
        ("<td>81.5*</td>", "<td>81.5†</td>", vec!["'81.5†' is not a value"]),
    ];
    for (i, (from, to, needles)) in cases.into_iter().enumerate() {
        let mut fixture = Fixture::new(&format!("release-cell-{i}"));
        assert_eq!(fixture.html.matches(from).count(), 1, "{from}");
        fixture.html = fixture.html.replace(from, to);
        assert_contains(&fixture.refusal(), &needles);
    }
}

#[test]
fn the_table_must_be_the_one_reviewed() {
    type Change = fn(&mut Fixture);
    let cases: [(Change, &[&str]); 7] = [
        (
            |f| edit(&mut f.spec, &["tables", "0", "header", "1"], Some("# Shots".into())),
            &["the header row is", "not the reviewed"],
        ),
        (
            |f| edit(&mut f.spec, &["tables", "0", "index"], Some(Value::from(5))),
            &["the snapshot has 2 tables; index 5 is not one"],
        ),
        (
            |f| edit(&mut f.spec, &["tables", "0", "rows", "3", "label"], Some("Puzzle".into())),
            &["row 5 is 'Puzzle Rate', not the reviewed 'Puzzle'"],
        ),
        (|f| edit(&mut f.spec, &["tables", "0", "rows", "3"], None), &["row 5, 'Puzzle Rate', is not in the spec"]),
        (
            |f| edit(&mut f.spec, &["tables", "0", "rows", "4"], Some(json::loads(r#"{"label": "Extra"}"#).unwrap())),
            &["the spec's row 'Extra' is not in the table"],
        ),
        (|f| f.html = f.html.replace("<td>x</td>", ""), &["row 5 has 4 cells and the header 5"]),
        (
            |f| f.html = f.html.replace("<td>Quiz Bench (EM)</td><td>0</td>", "<td>Quiz Bench (EM)</td><td>5</td>"),
            &["row 4 repeats the benchmark 'Quiz Bench (EM) · 5 · main'"],
        ),
    ];
    for (i, (change, needles)) in cases.into_iter().enumerate() {
        let mut fixture = Fixture::new(&format!("release-table-{i}"));
        change(&mut fixture);
        assert_contains(&fixture.refusal(), needles);
    }
}

#[test]
fn every_column_must_be_a_model_or_reviewed_and_skipped() {
    type Change = fn(&mut Fixture);
    let cases: [(Change, &[&str]); 4] = [
        (|f| edit(&mut f.spec, &["models", "2"], None), &["column 'Δ' has no entry in the spec's models"]),
        (
            |f| {
                edit(
                    &mut f.spec,
                    &["models", "3"],
                    Some(json::loads(r#"{"column": "Cedar", "skip": "Not in this card."}"#).unwrap()),
                )
            },
            &["models: column 'Cedar' appears in no table"],
        ),
        (
            |f| edit(&mut f.spec, &["models", "2", "id"], Some("delta".into())),
            &["models[2].id does not apply to a skipped entry"],
        ),
        (
            |f| edit(&mut f.spec, &["models", "1", "column"], Some("Aster 2".into())),
            &["models[1].column names a column another entry already names"],
        ),
    ];
    for (i, (change, needles)) in cases.into_iter().enumerate() {
        let mut fixture = Fixture::new(&format!("release-column-{i}"));
        change(&mut fixture);
        assert_contains(&fixture.refusal(), needles);
    }
}

#[test]
fn the_spec_is_read_strictly() {
    type Change = fn(&mut Fixture);
    let cases: [(Change, &[&str]); 9] = [
        (
            |f| edit(&mut f.spec, &["tables", "0", "colour"], Some("red".into())),
            &["tables[0] has unknown key 'colour'"],
        ),
        (
            |f| edit(&mut f.spec, &["schema"], Some("unibench.release-spec.v2".into())),
            &["spec.schema must be 'unibench.release-spec.v1'"],
        ),
        (|f| edit(&mut f.spec, &["models", "1", "releasedAt"], None), &["models[1].releasedAt is required"]),
        (
            |f| edit(&mut f.spec, &["models", "0", "releasedAt"], Some("2026-02-30".into())),
            &["models[0].releasedAt must be a calendar date"],
        ),
        (
            |f| edit(&mut f.spec, &["models", "0", "id"], Some("Aster 2".into())),
            &["models[0].id must be lowercase letters and digits"],
        ),
        (
            |f| edit(&mut f.spec, &["tables", "0", "rows", "1", "domain"], Some("trivia".into())),
            &["tables[0].rows[1].domain must be one of coding"],
        ),
        (
            |f| edit(&mut f.spec, &["tables", "0", "rows", "1", "direction"], Some("up".into())),
            &["direction must be \"higher\" or \"lower\""],
        ),
        (
            |f| edit(&mut f.spec, &["source", "snapshot"], Some("../card.html".into())),
            &["source.snapshot must be a path under data/"],
        ),
        (
            |f| edit(&mut f.spec, &["tables", "0", "footnotes"], Some(Value::from(vec![""]))),
            &["tables[0].footnotes must not contain an empty marker"],
        ),
    ];
    for (i, (change, needles)) in cases.into_iter().enumerate() {
        let mut fixture = Fixture::new(&format!("release-strict-{i}"));
        change(&mut fixture);
        assert_contains(&fixture.refusal(), needles);
        assert!(!fixture.root().join(DATASET).exists());
    }
}

#[test]
fn a_spec_lives_in_data_releases_under_a_slug_name() {
    let mut fixture = Fixture::new("release-location");
    fixture.write();
    let run = fixture.run();
    let outside = fixture.root().join("data/fixture-card.json");
    std::fs::copy(fixture.root().join(SPEC), &outside).unwrap();
    assert_contains(
        &execute(Some(&outside), false, &run).unwrap_err().msg,
        &["a release spec must be a file in data/releases"],
    );
    let badly_named = fixture.root().join("data/releases/Fixture_Card.json");
    std::fs::rename(fixture.root().join(SPEC), &badly_named).unwrap();
    assert_contains(
        &execute(Some(&badly_named), false, &run).unwrap_err().msg,
        &["a spec's file name names its dataset"],
    );

    std::fs::rename(&badly_named, fixture.root().join(SPEC)).unwrap();
    let spec = fixture.root().join(SPEC);
    assert_eq!(main_with(&args(&["--spec", spec.to_str().unwrap()]), &run), ExitCode::SUCCESS);
    assert!(fixture.root().join(DATASET).exists());
}

#[test]
fn a_dataset_not_built_from_the_spec_is_never_overwritten() {
    let mut fixture = Fixture::new("release-guard");
    write(
        fixture.root(),
        DATASET,
        br#"{"sources": [{"id": "curated"}], "models": [], "benchmarks": [], "observations": []}"#,
    );
    assert_contains(&fixture.refusal(), &[DATASET, "was not built from this spec; give the spec another file name"]);
    assert_eq!(read_json(&fixture.root().join(DATASET)).get("sources").unwrap().as_list().unwrap().len(), 1);
}

#[test]
fn datasets_must_agree_on_sources_and_model_identity() {
    let mut fixture = Fixture::new("release-identity-source");
    write(
        fixture.root(),
        "data/scores/other.json",
        br#"{"sources": [{"id": "fixture-card-2026-01-02"}], "models": []}"#,
    );
    assert_contains(
        &fixture.refusal(),
        &["source.id 'fixture-card-2026-01-02' is already a source in data/scores/other.json"],
    );

    let mut fixture = Fixture::new("release-identity-name");
    write(
        fixture.root(),
        "data/scores/other.json",
        br#"{"sources": [], "models": [{"id": "aster-2", "name": "Aster Two", "provider": "Aster Labs"}]}"#,
    );
    assert_contains(
        &fixture.refusal(),
        &[r#"model 'aster-2' has name "Aster 2" here and "Aster Two" in data/scores/other.json"#],
    );

    let mut fixture = Fixture::new("release-identity-date");
    write(
        fixture.root(),
        "data/scores/other.json",
        br#"{"sources": [], "models": [{"id": "aster-2", "name": "Aster 2", "provider": "Aster Labs", "releasedAt": "2025-12-01"}]}"#,
    );
    assert_contains(
        &fixture.refusal(),
        &["model 'aster-2' is released 2026-01-02 here and 2025-12-01 in data/scores/other.json"],
    );

    // An unknown release date agrees with any.
    let mut fixture = Fixture::new("release-identity-null");
    write(
        fixture.root(),
        "data/scores/other.json",
        br#"{"sources": [], "models": [{"id": "birch-1", "name": "Birch 1", "provider": "Birch AI", "releasedAt": "2025-12-01"}]}"#,
    );
    fixture.import().unwrap();
}

#[test]
fn specs_are_checked_against_each_other_before_anything_is_written() {
    let mut fixture = Fixture::new("release-pair");
    fixture.write();
    let mut other = fixture.spec.clone();
    edit(&mut other, &["source", "id"], Some("fixture-card-reprint".into()));
    edit(&mut other, &["models", "0", "provider"], Some("Aster Holdings".into()));
    write_json(fixture.root(), "data/releases/fixture-card-reprint.json", &other);
    let message = execute(None, false, &fixture.run()).unwrap_err().msg;
    // Specs are read in name order: the reprint comes first and meets the other's new dataset.
    assert_contains(
        &message,
        &[
            "data/releases/fixture-card-reprint.json",
            r#"model 'aster-2' has provider "Aster Holdings" here and "Aster Labs" in data/scores/fixture-card.json"#,
        ],
    );
    assert!(std::fs::read_dir(fixture.root().join("data/scores")).map_or(true, |mut entries| entries.next().is_none()));
}

#[test]
fn row_domains_are_the_ontology_domains() {
    let ontology = std::fs::read_to_string(root().join("src/data/ontology.ts")).unwrap();
    let start = ontology.find("export const domains: OntologyDomain[] = [").expect("the domains list");
    let end = start + ontology[start..].find("\n];").expect("the end of the domains list");
    let ids: Vec<&str> =
        ontology[start..end].lines().filter_map(|line| line.strip_prefix("    id: \"")?.strip_suffix("\",")).collect();
    assert_eq!(ids, DOMAINS);
}

#[test]
fn tables_lists_each_row_as_the_importer_reads_it() {
    let mut fixture = Fixture::new("release-tables");
    fixture.write();
    let listing = tables(&fixture.root().join(SNAPSHOT)).unwrap();
    let lines: Vec<&str> = listing.lines().collect();
    assert_eq!(lines[0], "table 0: 2 rows");
    assert_eq!(lines[3], "table 1: 6 rows");
    assert_eq!(lines[4], r#"  0: ["Benchmark", "Shots", "Aster 2", "Birch 1", "Δ"]"#);
    assert_eq!(lines[7], r#"  3: ["Quiz Bench (EM)", "5", "81.5*", "—", "n/a"]"#);
    assert_eq!(lines.len(), 10);

    let run = fixture.run();
    let snapshot = fixture.root().join(SNAPSHOT);
    let listing = args(&["--tables", snapshot.to_str().unwrap()]);
    assert_eq!(main_with(&listing, &run), ExitCode::SUCCESS);
    let combined = args(&["--tables", snapshot.to_str().unwrap(), "--check"]);
    assert_eq!(main_with(&combined, &run), ExitCode::FAILURE);
    assert!(!fixture.root().join(DATASET).exists(), "listing tables imports nothing");
}

#[test]
fn snapshot_metadata_must_say_where_and_when_it_was_fetched() {
    let cases: [(&str, &str); 3] = [
        (r#""url": "ftp://example.org/card""#, "url must be the http(s) address the snapshot was fetched from"),
        (r#""retrievedAt": "2026-01-02""#, "retrievedAt must be the retrieval time with its time zone"),
        (r#""retrievedAt": "2026-02-30T03:04:05Z""#, "retrievedAt must be the retrieval time with its time zone"),
    ];
    for (i, (field, needle)) in cases.into_iter().enumerate() {
        let mut fixture = Fixture::new(&format!("release-meta-{i}"));
        fixture.write();
        let path = fixture.root().join(SNAPSHOT.replace(".html", ".meta.json"));
        let meta = std::fs::read_to_string(&path).unwrap();
        let key = field.split(':').next().unwrap();
        let start = meta.find(key).unwrap();
        let end = start + meta[start..].find(',').unwrap();
        std::fs::write(&path, format!("{}{field}{}", &meta[..start], &meta[end..])).unwrap();
        let message = execute(None, false, &fixture.run()).unwrap_err().msg;
        assert_contains(&message, &["data/frontier/raw/2026-01-02/fixture-card.meta.json", needle]);
    }
}

#[test]
fn an_unknown_publication_date_stays_unknown() {
    let mut fixture = Fixture::new("release-undated");
    edit(&mut fixture.spec, &["source", "publishedAt"], Some(Value::Null));
    fixture.import().unwrap();
    let data = fixture.dataset();
    assert!(at(&list(&data, "sources")[0], "publishedAt").is_null());
    assert!(list(&data, "observations").iter().all(|o| at(o, "date").is_null()));

    let mut fixture = Fixture::new("release-dateless");
    edit(&mut fixture.spec, &["source", "publishedAt"], None);
    assert_contains(
        &fixture.refusal(),
        &["source.publishedAt is required: a calendar date, or null when the source gives none"],
    );
}
