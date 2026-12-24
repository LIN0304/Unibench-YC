//! `unibench import-openai`: rebuild OpenAI comparison-table observations from preserved
//! primary web text (`data/scores/raw/openai-*.web.txt`) into `data/scores/openai.json`.

use crate::args::{Kind, Opt, Spec};
use crate::fsio::{decode_utf8, path_is_file, project_root, read_bounded, read_bytes, read_text, write_atomic};
use crate::py::dt::Date;
use crate::py::json::{self, Dict, Dump, Value};
use crate::py::obj::{hash_key, item, list_item, str_item};
use crate::py::text::{self, RE_SPACE};
use crate::py::{Exc, PyErr, PyResult, int_from_decimal, re_digit_class};
use crate::pydict;
use indexmap::IndexMap;
use regex::Regex;
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

const RETRIEVED_AT: &str = "2026-09-07T04:33:35Z";
const MAX_BYTES: usize = 200_000;

const SPEC: Spec = Spec {
    prog: "unibench import-openai",
    description: "Rebuild OpenAI comparison-table observations from preserved primary web text.",
    abbrev: false,
    options: &[Opt {
        flag: "--check",
        kind: Kind::Switch,
        help: Some("Verify committed JSON equals deterministic reconstruction"),
    }],
};

pub(super) struct Source {
    pub(super) id: &'static str,
    name: &'static str,
    url: &'static str,
    published_at: &'static str,
    pub(super) file: &'static str,
    rows: usize,
    cells: usize,
    columns: usize,
    notes: &'static str,
}

pub(super) const SOURCES: [Source; 2] = [
    Source {
        id: "openai-gpt-6-astra-2026-09-03",
        name: "OpenAI GPT-6 Astra release comparison",
        url: "https://openai.com/index/gpt-6-astra/",
        published_at: "2026-09-03",
        file: "openai-gpt-6-astra.web.txt",
        rows: 40,
        cells: 240,
        columns: 6,
        notes: "Publisher-reported comparison, not an independent reproduction. All 40 table rows and six column labels are retained. Scores use the best observed effort; research/API behavior can differ from ChatGPT. Publication date corroborated by OpenAI's dated launch safety overview and the related-article link on the GPT-5.6 report. Some Fable-labelled cells explicitly measure Mythos configurations with fewer safeguards; these observations use separate configuration identities.",
    },
    Source {
        id: "openai-gpt-5-6-2026-07-09",
        name: "OpenAI GPT-5.6 launch comparison",
        url: "https://openai.com/index/gpt-5-6/",
        published_at: "2026-07-09",
        file: "openai-gpt-5-6.web.txt",
        rows: 39,
        cells: 302,
        columns: 11,
        notes: "Publisher-reported comparison, not an independent reproduction. All 39 rows are retained; model headers vary between sections and contain 11 distinct model/configuration labels. The report contains later pricing updates, but observations use its original July 9 publication date rather than an invented evaluation-run date. Ultra is a four-agent configuration. Launch-table values are retained where narrative text reports a different setting or value.",
    },
];

const ASTRA_CATALOG: [&str; 40] = [
    "B0139", "B0146", "B0148", "B0138", "B0391", "B0444", "B0151", "B0493", //
    "B0494", "B0454", "B0125", "B0128", "B0129", "B0129", "B0495", "B0096", //
    "B0127", "B0455", "B0048", "B0010", "B0152", "B0496", "B0153", "B0154", //
    "B0155", "B0156", "B0497", "B0157", "B0158", "B0498", "B0499", "B0500", //
    "B0501", "B0502", "B0503", "B0150", "B0150", "B0149", "B0443", "B0442",
];

fn related(label: &str) -> Option<&'static [&'static str]> {
    Some(match label {
        "GDPval-AA v2" => &["B0070"],
        "Terminal-Bench 2.1" => &["B0451"],
        "Artificial Analysis Intelligence Index v4.1" => &["B0453"],
        "gdp.pdf" => &["B0075"],
        "RSI Index" => &["B0028"],
        "FrontierMath Tier 1-3 (v2)" => &["B0217"],
        _ => return None,
    })
}

fn section_domain(section_lower: &str) -> Option<&'static str> {
    Some(match section_lower {
        "computer use" => "agents",
        "professional" => "professional",
        "coding" => "coding",
        "academic" => "knowledge",
        "science and health" => "science",
        "cybersecurity" => "safety",
        "alignment" => "safety",
        "long context" => "retrieval",
        "abstract reasoning" => "reasoning",
        "self-improvement" => "coding",
        "multimodal" => "multimodal",
        "tool use" => "agents",
        _ => return None,
    })
}

static CITATION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\x{E200}cite\x{E202}.*?\x{E201}").unwrap());
static NON_SLUG: LazyLock<Regex> = LazyLock::new(|| Regex::new("[^a-z0-9]+").unwrap());
static SOURCE_LINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!("^L([{}]+):[{RE_SPACE}]*(.*)", re_digit_class())).unwrap());
static SCORE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(r"^(?:([0-9][0-9,]*(?:\.[0-9]+)?)[{RE_SPACE}]*(%|Elo|Index score)?)\z")).unwrap()
});

/// Strip citation markers, superscript footnote digits and TeX braces, normalise (NFKC),
/// unify hyphens and apostrophes, and collapse whitespace.
pub fn clean(value: &str) -> String {
    let value = CITATION.replace_all(value, "");
    let value: String = value
        .chars()
        .filter(|c| {
            !matches!(c, '\u{2070}' | '\u{B9}' | '\u{B2}' | '\u{B3}' | '\u{2074}'..='\u{2079}' | '^' | '{' | '}')
        })
        .collect();
    let value: String = value
        .nfkc()
        .map(|c| match c {
            '\u{2010}' | '\u{2011}' | '\u{2013}' => '-',
            '\u{2019}' => '\'',
            other => other,
        })
        .collect();
    text::collapse_ws(&value)
}

/// ASCII slug of the cleaned value (`NFKD`, non-ASCII dropped).
pub fn slug(value: &str) -> String {
    let ascii: String = clean(value).nfkd().filter(char::is_ascii).collect::<String>().to_ascii_lowercase();
    NON_SLUG.replace_all(&ascii, "-").trim_matches('-').to_owned()
}

pub(super) struct Row {
    pub(super) label: String,
    section: String,
    line: Value,
    pub(super) models: Vec<String>,
    pub(super) cells: Vec<String>,
}

pub(super) fn parse_tables(source: &str) -> PyResult<Vec<Row>> {
    let mut rows: Vec<Row> = Vec::new();
    let mut columns: Vec<String> = Vec::new();
    let mut section = String::new();
    for raw in text::splitlines(source) {
        let Some(caps) = SOURCE_LINE.captures(raw) else { continue };
        let line_number = int_from_decimal(&caps[1])?;
        let line = caps.get(2).map_or("", |m| m.as_str());
        if let Some(rest) = line.strip_prefix("### ") {
            section = clean(rest);
            columns.clear();
        }
        if !line.contains("  | ") {
            continue;
        }
        let cells: Vec<String> = line.split("  | ").map(clean).collect();
        if cells.len() > 1 && cells[1].starts_with("GPT-") {
            columns = cells[1..].to_vec();
            if columns.iter().collect::<HashSet<_>>().len() != columns.len() {
                return Err(PyErr::value("Duplicate model column"));
            }
            continue;
        }
        if columns.is_empty() || cells.len() != columns.len() + 1 {
            return Err(PyErr::value(format!(
                "Missing or inconsistent model header at source line {}",
                crate::py::obj::py_str(&line_number)
            )));
        }
        if section_domain(&text::lower(&section)).is_none() {
            return Err(PyErr::value(format!("Unmapped source section: {section}")));
        }
        rows.push(Row {
            label: cells[0].clone(),
            section: section.clone(),
            line: line_number,
            models: columns.clone(),
            cells: cells[1..].to_vec(),
        });
    }
    if rows.iter().map(|r| r.label.as_str()).collect::<HashSet<_>>().len() != rows.len() {
        return Err(PyErr::value("Duplicate benchmark row"));
    }
    Ok(rows)
}

fn parse_value(cell: &str) -> PyResult<(Option<f64>, Option<String>)> {
    if matches!(cell, "-" | "\u{2014}" | "" | "N/A") {
        return Ok((None, None));
    }
    let Some(caps) = SCORE.captures(cell) else {
        return Err(PyErr::value(format!("Unparsed score cell: {}", text::repr_str(cell))));
    };
    let number: f64 = caps[1]
        .replace(',', "")
        .parse()
        .map_err(|_| PyErr::value(format!("could not convert string to float: {}", text::repr_str(&caps[1]))))?;
    Ok((Some(number), Some(caps.get(2).map_or("score", |m| m.as_str()).to_owned())))
}

/// A row called BenchCAD uses tools in Astra, but the July report has separate plain and
/// Python-tool rows. Keep these protocols distinct.
fn benchmark_name(label: &str, astra: bool) -> String {
    match label {
        "BenchCAD" if astra => "BenchCAD (with tools; Astra report protocol)".into(),
        "GeneBench Pro" if astra => "GeneBench Pro v13".into(),
        "LifeSciBench" if astra => "LifeSciBench Gold v1".into(),
        _ => label.into(),
    }
}

fn domain_for(label: &str, section: &str) -> &'static str {
    if label.contains("FrontierMath") {
        return "mathematics";
    }
    if matches!(label, "GPQA Diamond" | "Terminal-Bench Science 0.1") {
        return "science";
    }
    if ["BenchCAD", "OpenScore", "Internal Design"].iter().any(|p| label.starts_with(p)) {
        return "creative";
    }
    if label == "BrowseComp" {
        return "retrieval";
    }
    if label.contains("Intelligence Index") {
        return "reasoning";
    }
    section_domain(&text::lower(section)).unwrap_or_default()
}

fn cell_conditions(label: &str, column: &str, astra: bool, missing: bool) -> String {
    let mut notes = vec![
        "Publisher-reported table cell; not independently reproduced.".to_owned(),
        "Report date is the publication date, not a verified evaluation-run date.".to_owned(),
    ];
    let mut add = |note: &str| notes.push(note.to_owned());
    if astra {
        add(
            "Best observed score across effort settings; research/API prompts and tools may differ from production ChatGPT.",
        );
        if column == "GPT-5.6 Sol" {
            add("Sol is the API/Codex/Work version, distinct from the August Chat-only update (footnote 2).");
        }
        if label.starts_with("OSWorld") {
            add(
                "OSWorld 2.0 v2026.08.08 offline subset; partial credit. Claude uses official leaderboard settings, without Fable 5.1 system-card task/grading modifications (footnote 3).",
            );
        }
        if label == "BenchCAD" {
            add(
                "With tools; geometric-overlap score. Claude results use three evaluation modifications described in its system card (footnote 5).",
            );
        }
        if label.contains("FrontierCode") && column == "GPT-6 Astra" {
            add(
                "Codex-like developer instructions encourage repository inspection, existing utilities and relevant tests; prompt was not optimized for this evaluation (footnote 8).",
            );
        }
        if label.starts_with("HealthBench") {
            add(
                "Length-adjusted, unclipped scoring. Claude models independently evaluated with GPT-5.4 grading; Fable 5.1 uses Opus 5 fallback for provider refusals (footnote 11).",
            );
        }
        if matches!(label, "GeneBench Pro" | "LifeSciBench" | "MedChemBench (Internal)") {
            add(
                "Footnote 12 names GeneBench Pro v13 and LifeSciBench Gold v1. Fable 5/5.1 omitted because they refuse most questions; blank cells are not zero performance.",
            );
        }
        if label == "ExploitGym" {
            add(
                "Astra and Sol tested without the six-hour time limit (footnote 13); cyber testing uses reduced production safeguards.",
            );
        }
        if label == "ExploitBench (June-Aug 2026)" {
            add(
                "Internal set of 20 high-severity V8 vulnerabilities across 13 stable Chrome releases; some may not allow arbitrary code execution under evaluation constraints (footnote 14).",
            );
            if column == "GPT-5.6 Sol" {
                add(
                    "Reported 5.5% is affected by a 300-turn limit; the footnote separately gives 11.5% with fewer limit hits. The table value is preserved.",
                );
            }
        }
        if label == "SRE-Bench" {
            add(
                "Single-attempt success; narrative four-attempt results are a separate protocol and are not substituted into this row.",
            );
        }
        if label.starts_with("Internal computer use safety") {
            add(
                "Generic research computer-use harness; provider safeguards/tool implementations differ. The row without AutoReview omits normal production confirmation protections (footnote 16).",
            );
        }
        if matches!(label, "ScreenSpot-Pro (no tools)" | "ExploitGym") && column.starts_with("Claude Fable") && !missing
        {
            add(&format!(
                "Column label {column}; footnote 17 states the score is from Mythos, its configuration with fewer safeguards. Model identity is separated from guarded Fable."
            ));
        }
        if label == "ARC-AGI-3" && column == "GPT-6 Astra" {
            add(
                "OpenAI Responses API harness changes two general settings for real-world behavior; not ARC-specific changes (footnote 1).",
            );
        }
    } else {
        add(
            "July launch table; effort is not uniformly specified for every cell. Preserve model/configuration labels and source conditions.",
        );
        if column == "GPT-5.6 Sol Ultra" {
            add(
                "Ultra is a four-agent configuration. Latency is measured for the root agent; cost/token totals include all agents (footnote 6).",
            );
        }
        if label == "Agents' Last Exam" && column == "GPT-5.6 Sol" {
            add(
                "Table reports 52.7%; narrative separately reports 53.6 at another setting. The table value is retained.",
            );
        }
        if label == "BenchCAD" {
            add("Plain BenchCAD row; the source separately lists a Python-tool row. Do not merge those protocols.");
        }
        if label == "BenchCAD (python tool)" {
            add("Python-tool protocol, distinct from the plain BenchCAD row.");
        }
        if matches!(label, "Capture-the-Flag Challenges" | "SEC-Bench Pro" | "ExploitBench" | "ExploitGym") {
            add("Cyber capabilities evaluated with reduced safeguards (footnote 1).");
        }
        if label == "ExploitBench" {
            add("ExploitBench API harness, five seeds and reasoning continuity (footnote 2).");
        }
        if label == "ExploitGym" {
            add(
                "Sol's 33.7% is the six-hour setting; narrative separately reports 24.9% under two hours. Alpha-API runs rescaled to public-API speed may exceed reported time limits after rescaling (footnote 3).",
            );
        }
        if label.starts_with("HealthBench") {
            add(
                "Official HealthBench Professional paper scoring; not comparable to Anthropic system-card results. Extracted superscript numbering differs from the matching footnote statement.",
            );
        }
        if label == "ARC-AGI-3" && column == "Claude Opus 4.8" {
            add("High effort, not max, because it is the only published Opus 4.8 result (footnote 8).");
        }
        if label == "GeneBench Pro" && column == "Claude Fable 5" {
            add(
                "Fable 5 omitted because most advanced biology questions are refused, according to the source explanation.",
            );
        }
    }
    if label.contains("lower is better") {
        add("Lower values are better; this is an error/misalignment rate.");
    }
    if missing {
        add("Explicit missing table cell; no numeric score reported for this column and row.");
    }
    notes.join(" ")
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// `repr(set_of_str)` with a deterministic (sorted) element order.
fn set_repr(items: &BTreeSet<String>) -> String {
    if items.is_empty() {
        return "set()".into();
    }
    format!("{{{}}}", items.iter().map(|s| text::repr_str(s)).collect::<Vec<_>>().join(", "))
}

fn released_at(column: &str) -> Value {
    match column {
        "GPT-6 Astra" => "2026-09-03".into(),
        "GPT-5.6 Sol" | "GPT-5.6 Terra" | "GPT-5.6 Luna" | "GPT-5.6 Sol Ultra" => "2026-07-09".into(),
        _ => Value::Null,
    }
}

fn provider(column: &str) -> &'static str {
    if column.starts_with("GPT") {
        "OpenAI"
    } else if column.starts_with("Claude") {
        "Anthropic"
    } else {
        "Google"
    }
}

pub fn build() -> PyResult<Value> {
    let root = project_root();
    let catalog = json::loads(&read_text(&root.join("data/raw/atlas.json"))?)?;
    let mut catalog_ids = HashSet::new();
    let mut exact_catalog: HashMap<String, Vec<String>> = HashMap::new();
    for benchmark in list_item(&catalog, "benchmarks")? {
        catalog_ids.insert(str_item(benchmark, "id")?.to_owned());
    }
    for benchmark in list_item(&catalog, "benchmarks")? {
        let key = text::casefold(&clean(str_item(benchmark, "name")?));
        exact_catalog.entry(key).or_default().push(str_item(benchmark, "id")?.to_owned());
    }
    let mut sources = Vec::new();
    let mut models: IndexMap<String, Value> = IndexMap::new();
    let mut benchmarks: IndexMap<String, Value> = IndexMap::new();
    let mut observations = Vec::new();
    for spec in &SOURCES {
        let raw = read_bounded(&root.join("data/scores/raw").join(spec.file), MAX_BYTES)?;
        let digest = sha256_hex(&raw);
        let rows = parse_tables(&decode_utf8(raw)?)?;
        // Set semantics: model order is fixed later by sorting on name.
        let mut columns: Vec<&str> = Vec::new();
        let mut seen = HashSet::new();
        for row in &rows {
            for name in &row.models {
                if seen.insert(name.as_str()) {
                    columns.push(name);
                }
            }
        }
        let cell_count: usize = rows.iter().map(|r| r.cells.len()).sum();
        if (rows.len(), cell_count, columns.len()) != (spec.rows, spec.cells, spec.columns) {
            return Err(PyErr::value(format!("Unexpected table dimensions for {}", spec.id)));
        }
        let astra = spec.id.contains("astra");
        sources.push(pydict! {
            "id" => spec.id,
            "name" => spec.name,
            "url" => spec.url,
            "publishedAt" => spec.published_at,
            "notes" => spec.notes,
            "retrievedAt" => RETRIEVED_AT,
            "kind" => "provider release comparison table",
            "rawPath" => format!("data/scores/raw/{}", spec.file),
            "sha256" => digest,
        });
        for column in &columns {
            let mid = slug(column);
            models.insert(
                mid.clone(),
                pydict! {
                    "id" => mid,
                    "name" => *column,
                    "provider" => provider(column),
                    "releasedAt" => released_at(column),
                },
            );
        }
        for (index, row) in rows.iter().enumerate() {
            let label = row.label.as_str();
            let name = benchmark_name(label, astra);
            let bid = slug(&name);
            let values = row.cells.iter().map(|c| parse_value(c)).collect::<PyResult<Vec<_>>>()?;
            let mut units: BTreeSet<String> = values.iter().filter_map(|(_, unit)| unit.clone()).collect();
            if units.len() != 1 {
                return Err(PyErr::value(format!("Ambiguous units for {label}: {}", set_repr(&units))));
            }
            let mut unit = units.pop_first().unwrap_or_default();
            if label == "OpenScore String Quartets (1 - OMR-NED)" {
                unit = "1 - OMR-NED".into();
            }
            let links: Vec<String> = if astra {
                vec![ASTRA_CATALOG[index].to_owned()]
            } else if let Some(ids) = related(label) {
                ids.iter().map(|s| (*s).to_owned()).collect()
            } else {
                exact_catalog.get(&text::casefold(label)).cloned().unwrap_or_default()
            };
            if !links.iter().all(|id| catalog_ids.contains(id)) {
                return Err(PyErr::value("Unknown catalog ID"));
            }
            let direction = if label.contains("lower is better") { "lower" } else { "higher" };
            let mut catalog_links = links.clone();
            if let Some(previous) = benchmarks.get(&bid) {
                if (previous.get("unit").and_then(Value::as_str), previous.get("direction").and_then(Value::as_str))
                    != (Some(unit.as_str()), Some(direction))
                {
                    return Err(PyErr::value(format!("Conflicting benchmark identity for {bid}")));
                }
                let merged: BTreeSet<String> = previous
                    .get("catalogIds")
                    .and_then(Value::as_list)
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .chain(links.iter().cloned())
                    .collect();
                catalog_links = merged.into_iter().collect();
            }
            benchmarks.insert(
                bid.clone(),
                pydict! {
                    "id" => bid.clone(),
                    "name" => name,
                    "unit" => unit,
                    "direction" => direction,
                    "domain" => domain_for(label, &row.section),
                    "catalogIds" => catalog_links,
                },
            );
            for ((column, display), (value, _)) in row.models.iter().zip(&row.cells).zip(&values) {
                let mut model_id = slug(column);
                if astra
                    && value.is_some()
                    && column.starts_with("Claude Fable")
                    && matches!(label, "ScreenSpot-Pro (no tools)" | "ExploitGym")
                {
                    let variant = format!(
                        "Claude Mythos ({}, fewer safeguards)",
                        column.strip_prefix("Claude ").unwrap_or(column)
                    );
                    model_id = slug(&variant);
                    models.insert(
                        model_id.clone(),
                        pydict! {
                            "id" => model_id.clone(),
                            "name" => variant,
                            "provider" => "Anthropic",
                            "releasedAt" => Value::Null,
                        },
                    );
                }
                observations.push(pydict! {
                    "id" => format!("{}--{bid}--{model_id}", spec.id),
                    "modelId" => model_id,
                    "benchmarkId" => bid.clone(),
                    "sourceId" => spec.id,
                    "date" => spec.published_at,
                    "value" => value.map(Value::Float).unwrap_or(Value::Null),
                    "displayValue" => display.as_str(),
                    "conditions" => cell_conditions(label, column, astra, value.is_none()),
                    "reportedModelLabel" => column.as_str(),
                    "reportedBenchmarkLabel" => label,
                    "sourceLine" => row.line.clone(),
                });
            }
        }
    }
    let mut models: Vec<Value> = models.into_values().collect();
    models.sort_by(|a, b| a.get_str("name").cmp(&b.get_str("name")));
    let mut benchmarks: Vec<Value> = benchmarks.into_values().collect();
    benchmarks.sort_by(|a, b| a.get_str("name").cmp(&b.get_str("name")));
    let result = pydict! {
        "sources" => sources,
        "models" => models,
        "benchmarks" => benchmarks,
        "observations" => observations,
    };
    validate(&result)?;
    Ok(result)
}

pub fn validate(data: &Value) -> PyResult<()> {
    let tables = data.as_dict().ok_or_else(|| PyErr::type_error("expected an object"))?;
    for table in tables.values() {
        let rows = table.as_list().ok_or_else(|| PyErr::type_error("expected a list"))?;
        let ids: HashSet<_> = rows.iter().map(|r| item(r, "id").and_then(hash_key)).collect::<PyResult<_>>()?;
        if ids.len() != rows.len() {
            return Err(PyErr::value("Duplicate output identity"));
        }
    }
    let lookup = |key: &str| -> PyResult<HashMap<String, &Value>> {
        list_item(data, key)?.iter().map(|r| Ok((str_item(r, "id")?.to_owned(), r))).collect()
    };
    let (sources, models, benchmarks) = (lookup("sources")?, lookup("models")?, lookup("benchmarks")?);
    for source in list_item(data, "sources")? {
        let published = str_item(source, "publishedAt")?;
        if Date::fromisoformat(published)?.isoformat() != published {
            return Err(PyErr::value("Invalid source publication date"));
        }
    }
    let observations = list_item(data, "observations")?;
    for row in observations {
        let (model, benchmark, source) =
            (str_item(row, "modelId")?, str_item(row, "benchmarkId")?, str_item(row, "sourceId")?);
        if !models.contains_key(model) || !benchmarks.contains_key(benchmark) || !sources.contains_key(source) {
            return Err(PyErr::value("Unresolved observation relationship"));
        }
        if item(row, "date")? != item(sources[source], "publishedAt")? {
            return Err(PyErr::value("Observation date must be source publication date"));
        }
        let value = item(row, "value")?;
        if !value.is_null() {
            let finite =
                matches!(value, Value::Int(_) | Value::BigInt(_)) || matches!(value, Value::Float(x) if x.is_finite());
            if !finite {
                return Err(PyErr::value("Observation value must be a finite number or null"));
            }
            let percent = item(benchmarks[benchmark], "unit")? == &Value::from("%");
            if percent && !value.as_number().is_some_and(|x| (0.0..=100.0).contains(&x)) {
                return Err(PyErr::value("Percentage outside declared scale"));
            }
        }
    }
    if observations.len() != 542 || list_item(data, "models")?.len() != 17 {
        return Err(PyErr::value("Incomplete table/model coverage"));
    }
    Ok(())
}

fn output_path() -> PathBuf {
    project_root().join("data/scores/openai.json")
}

/// Where an import writes and how it builds its data: what the Python tests replaced with
/// `main(args, output_path=...)` and `mock.patch.object(importer, "build")`.
pub struct Run<'a> {
    pub target: PathBuf,
    pub build: &'a dyn Fn() -> PyResult<Value>,
}

impl Default for Run<'_> {
    fn default() -> Self {
        Run { target: output_path(), build: &build }
    }
}

/// Rebuild the artifact, or with `check` compare it without writing; returns the summary
/// the command prints.
pub fn execute(check: bool, run: &Run) -> PyResult<Value> {
    let target = &run.target;
    let result = (run.build)()?;
    validate(&result)?;
    let encoded = Dump::new().indent(2).ensure_ascii(false).dumps_strict(&result)? + "\n";
    if check {
        if !path_is_file(target)? {
            return Err(PyErr::value(format!("Score artifact is missing: {}", target.display())));
        }
        if read_bytes(target)? != encoded.as_bytes() {
            return Err(PyErr::value("Committed OpenAI score data does not match source snapshots"));
        }
    } else {
        write_atomic(target, encoded.as_bytes())?;
    }
    let mut counts = Dict::new();
    for (key, value) in result.as_dict().into_iter().flatten() {
        counts.insert(key.clone(), Value::from(value.py_len().unwrap_or_default()));
    }
    let observations = list_item(&result, "observations")?;
    let numeric = observations.iter().filter(|o| !o.get("value").is_none_or(Value::is_null)).count();
    counts.insert("numeric".into(), Value::from(numeric));
    counts.insert("missing".into(), Value::from(observations.len() - numeric));
    counts.insert(
        "bySource".into(),
        Value::from(super::counter(observations.iter().map(|o| o.get_str("sourceId").unwrap_or_default().to_owned()))),
    );
    Ok(Value::from(counts))
}

pub fn main(argv: &[String]) -> ExitCode {
    main_with(argv, &Run::default())
}

/// [`main`] for a chosen [`Run`].
pub fn main_with(argv: &[String], run: &Run) -> ExitCode {
    let parsed = match SPEC.parse(argv) {
        Ok(p) => p,
        Err(code) => return code,
    };
    let result = execute(parsed.flag("--check"), run).map(|summary| println!("{}", json::dumps(&summary)));
    super::finish(result, "OpenAI score import failed: ", &[Exc::OSError, Exc::ValueError])
}
