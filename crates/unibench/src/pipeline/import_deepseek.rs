//! `unibench import-deepseek`: rebuild the September 10 DeepSeek release from its retained
//! official model card into `data/scores/deepseek-v4-1.json`.
//!
//! No network or model execution. Source cells, HLE subsets, base checkpoints and eight
//! agent harness configurations remain separately attributable.

use super::import_frontier::{Importer, Table, TableParser, at, domain, from, provider, py_float, slug};
use super::sha256_hex;
use crate::args::{Kind, Opt, Spec};
use crate::fsio::{decode_utf8, path_exists, project_root, read_bounded, read_bytes, read_text, write_atomic};
use crate::py::json::{self, Dump, Value};
use crate::py::obj::{item, list_item};
use crate::py::text::{self, RE_SPACE};
use crate::py::{Exc, PyErr, PyResult, html, re_digit_class};
use crate::pydict;
use indexmap::IndexMap;
use regex::Regex;
use std::collections::HashSet;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::LazyLock;

const SPEC: Spec = Spec {
    prog: "unibench import-deepseek",
    description: "Rebuild the September 10 DeepSeek release from its retained official model card. No network or model execution. Source cells, HLE subsets, base checkpoints and eight agent harness configurations remain separately attributable.",
    abbrev: false,
    options: &[Opt { flag: "--check", kind: Kind::Switch, help: None }],
};

const SNAPSHOT: &str = "data/frontier/raw/2026-09-12";
const CARD: &str = "deepseek-v4-1-flash-card";
const OUT: &str = "data/scores/deepseek-v4-1.json";
const SID: &str = "deepseek-v4-1-flash-2026-09-10";
const RELEASED: &str = "2026-09-10";
/// The released model whose card this imports.
pub const MODEL: &str = "deepseek-v4-1-flash";
/// The reviewed card's SHA-256; any other bytes stop the import.
pub const CARD_SHA256: &str = "e10cd593e102280c6d796619622510a53d3a8cb34de3059371870cc913561f1e";
const SCAFFOLDS: [&str; 8] =
    ["Claude Code", "Codex", "OpenCode", "Pi", "mini-SWE", "DSH Minimal", "DSH Standard", "DSH PTC"];
const COMPARATORS: [&str; 7] =
    ["Opus-5.0", "GPT-5.6 Sol", "K3", "GLM-5.3", "DS-V4-Pro", "DS-V4-Flash", "DS-V4.1-Flash"];
const ALIASES: [(&str, &str); 5] = [
    ("Opus-5.0", "Claude Opus 5"),
    ("K3", "Kimi K3"),
    ("DS-V4-Pro", "DeepSeek V4 Pro"),
    ("DS-V4-Flash", "DeepSeek V4 Flash"),
    ("DS-V4.1-Flash", "DeepSeek V4.1 Flash"),
];
const INSTRUCT_CONDITIONS: &str = "Instruct comparison; maximum reasoning effort. DeepSeek V4.1 Flash uses reasoning_effort=100, temperature=1.0, top_p=0.95. Comparator sampling and exact checkpoints are not fully specified; published columns are not automatically equivalent to other reports. ";
const SOURCE_NOTES: &str = "Complete 19-row instruct comparison and 2-row eight-scaffold comparison: 149 original instruct cells become 150 observations because HLE full/text-only paired values are split. Also includes all 20 base-evaluation rows, 60 cells. Parameters and recommended sampling specifications excluded from scores. Original labels, row/column coordinates, missing values and paired source cells retained. Provider claims, not independent reruns. Model weights are remote; this project retains report evidence only.";

/// Python's `re.sub(r"\s*\([^)]*\)$", "", label)`. Its `$` also matches before a final
/// newline, which the capture puts back.
pub(super) static TRAILING_PARENTHETICAL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"[{RE_SPACE}]*\([^)]*\)(\n?)\z")).unwrap());
/// Python's `re.fullmatch(r"\d+(?:\.\d+)?†?", display)`.
static SCORE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!("^(?:[{d}]+(?:\\.[{d}]+)?\u{2020}?)\\z", d = re_digit_class())).unwrap());
/// Python's `re.fullmatch(r"(\d+\.\d+) \((\d+\.\d+)†\)", cell)`: an HLE full-set score
/// with its text-only subset score in parentheses.
static HLE_PAIR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!("^(?:([{d}]+\\.[{d}]+) \\(([{d}]+\\.[{d}]+)\u{2020}\\))\\z", d = re_digit_class())).unwrap()
});

/// One source cell and its coordinates in the card.
#[derive(Clone, Copy)]
struct Cell<'a> {
    label: &'a str,
    column: &'a str,
    value: &'a str,
    table: &'static str,
    row: usize,
    col: usize,
    harness: Option<&'a str>,
    subset: Option<&'static str>,
    /// The paired source cell an HLE value was split from.
    original: Option<&'a str>,
}

/// The DeepSeek V4.1 Flash harness the card names for an instruct row.
fn harness_conditions(label: &str) -> &'static str {
    let any = |needles: &[&str]| needles.iter().any(|needle| label.contains(needle));
    if label.contains("DeepSWE") {
        "Harness=mini-SWE; context=1M tokens. "
    } else if any(&["Terminal-Bench", "NL2Repo", "ProgramBench"]) {
        "Harness=DeepSeek Harness Minimal; context=1M tokens. "
    } else if label.contains("SEC-Bench") {
        "Harness=Claude Code. "
    } else if any(&["Chartography", "BabyVision", "ZeroBench"]) {
        "Harness=Claude Code; context=512k tokens. "
    } else if any(&["AutomationBench", "Agent's Last Exam"]) {
        "Harness=official scaffold. "
    } else {
        "Harness not specified for this row. "
    }
}

/// Python's `any(cells)`: some cell is non-empty.
fn any_text(cells: &[String]) -> bool {
    cells.iter().any(|cell| !cell.is_empty())
}

struct Builder {
    /// The frontier importer's helpers, for atlas catalog links.
    helpers: Importer,
    models: IndexMap<String, Value>,
    benchmarks: IndexMap<String, Value>,
    observations: Vec<Value>,
}

impl Builder {
    fn add(&mut self, cell: Cell, conditions: &str) -> PyResult<()> {
        let fallback = cell
            .column
            .replace("DeepSeek-V4.1-", "DeepSeek V4.1 ")
            .replace("DeepSeek-V4-", "DeepSeek V4 ")
            .replace("-Base", " Base");
        let mut name = ALIASES
            .iter()
            .find(|(alias, _)| *alias == cell.column)
            .map_or(fallback, |(_, canonical)| (*canonical).to_owned());
        let harness = cell.harness.filter(|h| !h.is_empty());
        let mid = match harness {
            Some(h) => format!("{MODEL}-harness-{}", slug(h)),
            None => slug(&name),
        };
        if let Some(h) = harness {
            name = format!("DeepSeek V4.1 Flash \u{b7} {h}");
        }
        if !self.models.contains_key(&mid) {
            let released = mid.starts_with(MODEL).then_some(RELEASED);
            self.models.insert(
                mid.clone(),
                pydict! { "id" => &mid, "name" => &name, "provider" => provider(&name), "releasedAt" => released },
            );
        }
        let subset = cell.subset.filter(|s| !s.is_empty());
        let variant = subset.map_or_else(|| cell.table.to_owned(), |s| format!("{}-{s}", cell.table));
        let bid = slug(&format!("{} {variant} {SID}", cell.label));
        // The card prints metric names but no percent symbol. Preserve score units
        // instead of assuming that every Pass@1 / EM number is a percentage.
        let unit = if cell.label.contains("(Rating)") { "rating" } else { "score" };
        // Python built the benchmark record, catalog lookup included, on every call.
        let catalog_ids = self.helpers.catalog_ids(&TRAILING_PARENTHETICAL.replace_all(cell.label, "${1}"))?;
        if !self.benchmarks.contains_key(&bid) {
            let shown = format!(
                "{} \u{b7} {}{}",
                cell.label,
                cell.table,
                subset.map_or_else(String::new, |s| format!(" \u{b7} {s}"))
            );
            self.benchmarks.insert(
                bid.clone(),
                pydict! {
                    "id" => &bid,
                    "name" => shown,
                    "unit" => unit,
                    "direction" => "higher",
                    "domain" => domain(cell.label),
                    "catalogIds" => catalog_ids,
                    "protocol" => format!("{SID} / {variant}"),
                },
            );
        }
        let display = text::strip(cell.value);
        let numeric = if matches!(display, "\u{2014}" | "\u{2013}" | "-") {
            Value::Null
        } else if SCORE.is_match(display) {
            Value::Float(py_float(display.trim_end_matches('\u{2020}'))?)
        } else {
            return Err(PyErr::value(format!("Unreviewed numeric syntax: {display}")));
        };
        self.observations.push(pydict! {
            "id" => slug(&format!("{SID} {bid} {mid}")),
            "modelId" => &mid,
            "benchmarkId" => &bid,
            "sourceId" => SID,
            "date" => RELEASED,
            "value" => numeric,
            "displayValue" => display,
            "conditions" => format!("Source column: {}. {conditions}", cell.column),
            "reportedModelLabel" => cell.column,
            "reportedBenchmarkLabel" => cell.label,
            "reportedCell" => cell.original.unwrap_or(cell.value),
            "sourceTable" => cell.table,
            "sourceRow" => cell.row,
            "sourceColumn" => cell.col,
        });
        Ok(())
    }

    /// The 19-row instruct comparison; HLE cells pairing a full-set and a text-only score
    /// become one observation per subset.
    fn instruct(&mut self, instruct: &Table) -> PyResult<()> {
        let header = from(at(instruct, 0)?, 1);
        let mut rows = 0;
        for (rn, values) in from(instruct, 1).iter().enumerate().map(|(i, v)| (i + 1, v)) {
            if !any_text(from(values, 1)) {
                continue;
            }
            rows += 1;
            let label = values[0].as_str();
            for (cn, (column, value)) in header.iter().zip(from(values, 1)).enumerate().map(|(i, pair)| (i + 1, pair)) {
                let mut condition = INSTRUCT_CONDITIONS.to_owned();
                if column == "DS-V4.1-Flash" {
                    condition += harness_conditions(label);
                }
                let cell = Cell {
                    label,
                    column,
                    value,
                    table: "instruct",
                    row: rn,
                    col: cn,
                    harness: None,
                    subset: None,
                    original: None,
                };
                if label != "HLE (Pass@1)" {
                    self.add(cell, &condition)?;
                } else if value.contains('(') {
                    let pair =
                        HLE_PAIR.captures(value).ok_or_else(|| PyErr::value("HLE paired cell format changed"))?;
                    let text_only = format!("{}\u{2020}", &pair[2]);
                    let full = Cell { value: &pair[1], subset: Some("full-set"), original: Some(value), ..cell };
                    self.add(full, &format!("{condition}HLE full set; paired source cell retained."))?;
                    let subset = Cell { value: &text_only, subset: Some("text-only"), original: Some(value), ..cell };
                    self.add(
                        subset,
                        &format!("{condition}HLE text-only subset; dagger marks subset; paired source cell retained."),
                    )?;
                } else if value.contains('\u{2020}') {
                    self.add(
                        Cell { subset: Some("text-only"), ..cell },
                        &format!("{condition}HLE text-only subset; dagger marks subset."),
                    )?;
                } else {
                    self.add(
                        Cell { subset: Some("full-set"), ..cell },
                        &format!("{condition}HLE full set; no text-only dagger in source."),
                    )?;
                }
            }
        }
        if rows != 19 {
            return Err(PyErr::value("Expected 19 instruct rows"));
        }
        Ok(())
    }

    /// The eight-scaffold comparison: one synthetic model per agent harness.
    fn scaffolds(&mut self, scaffolds: &Table) -> PyResult<()> {
        for (rn, values) in from(scaffolds, 1).iter().enumerate().map(|(i, v)| (i + 1, v)) {
            for (cn, (harness, value)) in
                SCAFFOLDS.iter().copied().zip(from(values, 1)).enumerate().map(|(i, pair)| (i + 1, pair))
            {
                let label = values[0].as_str();
                let mut conditions = format!(
                    "Harness={harness}; reasoning_effort=100; temperature=1.0; top_p=0.95; context=1M tokens; max_steps=500; Linux containers. "
                );
                conditions += if label.contains("DeepSWE") {
                    "N=8 samples per task; metric=Resolved."
                } else {
                    "N=3 samples per task; metric=Pass@1; no network access."
                };
                let cell = Cell {
                    label,
                    column: harness,
                    value,
                    table: "scaffolds",
                    row: rn,
                    col: cn,
                    harness: Some(harness),
                    subset: None,
                    original: None,
                };
                self.add(cell, &conditions)?;
            }
        }
        Ok(())
    }

    /// The base-checkpoint evaluation, skipping architecture and section rows.
    fn base(&mut self, base: &Table) -> PyResult<()> {
        let mut rows = 0;
        for (rn, values) in from(base, 1).iter().enumerate().map(|(i, v)| (i + 1, v)) {
            if !any_text(from(values, 2)) || values[0] == "Architecture" || values[0].starts_with('#') {
                continue;
            }
            rows += 1;
            for (cn, (column, value)) in
                from(at(base, 0)?, 2).iter().zip(from(values, 2)).enumerate().map(|(i, pair)| (i + 2, pair))
            {
                let conditions = format!(
                    "Base checkpoint; shots={}; provider internal framework, shared base-model evaluation settings. Scores within 0.3 are treated as equivalent by the source. Do not compare as instruct-model results.",
                    values[1]
                );
                let cell = Cell {
                    label: &values[0],
                    column,
                    value,
                    table: "base",
                    row: rn,
                    col: cn,
                    harness: None,
                    subset: None,
                    original: None,
                };
                self.add(cell, &conditions)?;
            }
        }
        if rows != 20 || self.observations.len() != 210 {
            return Err(PyErr::value("Expected 60 base cells plus 150 instruct observations"));
        }
        Ok(())
    }
}

fn numeric_count(observations: &[Value]) -> usize {
    observations.iter().filter(|o| !o.get("value").is_none_or(Value::is_null)).count()
}

/// The payload the importer writes, built from the retained card.
pub fn payload() -> PyResult<Value> {
    build_payload(Importer::new()?, CARD_SHA256)
}

fn build_payload(helpers: Importer, card_sha256: &str) -> PyResult<Value> {
    let card = project_root().join(SNAPSHOT).join(format!("{CARD}.html"));
    let raw = read_bounded(&card, 5 * 1024 * 1024)?;
    let meta = json::loads(&read_text(&card.with_extension("meta.json"))?)?;
    if sha256_hex(&raw) != card_sha256 || item(&meta, "sha256")?.as_str() != Some(card_sha256) {
        return Err(PyErr::value("Official model card changed; review its tables and pinned hash"));
    }
    let mut parser = TableParser::default();
    html::HtmlParser::new().feed(&decode_utf8(raw)?, &mut parser)?;
    let [base, instruct, scaffolds, ..] = parser.tables.as_slice() else {
        return Err(PyErr::value(format!(
            "not enough values to unpack (expected at least 3, got {})",
            parser.tables.len()
        )));
    };
    if !from(at(instruct, 0)?, 1).iter().eq(COMPARATORS.iter()) {
        return Err(PyErr::value("Frontier comparison header changed"));
    }
    if !from(at(scaffolds, 0)?, 1).iter().eq(SCAFFOLDS.iter()) {
        return Err(PyErr::value("Agent scaffold header changed"));
    }
    let mut builder =
        Builder { helpers, models: IndexMap::new(), benchmarks: IndexMap::new(), observations: Vec::new() };
    builder.instruct(instruct)?;
    builder.scaffolds(scaffolds)?;
    builder.base(base)?;
    let Builder { mut models, mut benchmarks, observations, .. } = builder;
    let ids: HashSet<&str> = observations.iter().filter_map(|o| o.get_str("id")).collect();
    if ids.len() != observations.len() {
        return Err(PyErr::value("Observation identity collision"));
    }
    let source = pydict! {
        "id" => SID,
        "name" => "DeepSeek V4.1 Flash official model card",
        "url" => item(&meta, "url")?.clone(),
        "publishedAt" => RELEASED,
        "retrievedAt" => item(&meta, "retrievedAt")?.clone(),
        "kind" => "official-model-card",
        "status" => "retrieved",
        "rawPath" => format!("{SNAPSHOT}/{CARD}.html"),
        "sha256" => card_sha256,
        "releaseSourceUrl" => "https://www.deepseek.com/en/news/deepseek-v4-1-flash/",
        "notes" => SOURCE_NOTES,
        "observationCount" => observations.len(),
        "numericObservationCount" => numeric_count(&observations),
    };
    // Records are keyed by their ids, so ordering by key orders by id.
    models.sort_unstable_keys();
    benchmarks.sort_unstable_keys();
    Ok(pydict! {
        "sources" => vec![source],
        "models" => models.into_values().collect::<Vec<_>>(),
        "benchmarks" => benchmarks.into_values().collect::<Vec<_>>(),
        "observations" => observations,
    })
}

/// Where an import writes and the card hash it trusts: what the Python tests replaced with
/// `main(args, output_path=...)` and `mock.patch.object(importer, "CARD_SHA256", ...)`.
pub struct Run<'a> {
    pub target: PathBuf,
    pub card_sha256: &'a str,
}

impl Default for Run<'_> {
    fn default() -> Self {
        Run { target: project_root().join(OUT), card_sha256: CARD_SHA256 }
    }
}

/// Rebuild the artifact, or with `check` compare it without writing; returns the summary
/// the command prints.
pub fn execute(check: bool, run: &Run) -> PyResult<Value> {
    execute_with(Importer::new()?, check, run)
}

fn execute_with(helpers: Importer, check: bool, run: &Run) -> PyResult<Value> {
    let target = &run.target;
    let payload = build_payload(helpers, run.card_sha256)?;
    let content = Dump::new().indent(2).ensure_ascii(false).dumps(&payload) + "\n";
    if check {
        if !path_exists(target)? || read_bytes(target)? != content.as_bytes() {
            return Err(PyErr::value("Score artifact differs from deterministic reconstruction"));
        }
    } else {
        write_atomic(target, content.as_bytes())?;
    }
    let observations = list_item(&payload, "observations")?;
    Ok(pydict! {
        "mode" => if check { "checked" } else { "rebuilt" },
        "observations" => observations.len(),
        "sourceCells" => 209,
        "numeric" => numeric_count(observations),
    })
}

pub fn main(argv: &[String]) -> ExitCode {
    main_with(argv, &Run::default())
}

/// [`main`] for a chosen [`Run`].
pub fn main_with(argv: &[String], run: &Run) -> ExitCode {
    // The Python script loaded the frontier importer as a helper module. Loading it read
    // the atlas and every frontier report's metadata before argument parsing, outside the
    // handled-error block, so those failures surface as uncaught exceptions.
    let helpers = match Importer::new() {
        Ok(helpers) => helpers,
        Err(error) => return super::finish(Err(error), "", &[]),
    };
    let parsed = match SPEC.parse(argv) {
        Ok(p) => p,
        Err(code) => return code,
    };
    let result =
        execute_with(helpers, parsed.flag("--check"), run).map(|summary| println!("{}", Dump::new().dumps(&summary)));
    super::finish(result, "", &[Exc::ValueError, Exc::OSError, Exc::AssertionError, Exc::KeyError])
}
